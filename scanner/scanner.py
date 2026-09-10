#!/usr/bin/env python3
"""
LexAPI CI Security Scanner & Policy Gate CLI
Scans repository for secrets and vulnerable dependencies (SCA),
generates contract from OpenAPI specs, and enforces CI/CD build gates.
"""

import os
import sys
import re
import json
import math
import argparse
import datetime
from pathlib import Path
import requests
import yaml

# Ensure UTF-8 output encoding on Windows consoles
if sys.platform == 'win32':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass

# ---------------------------------------------------------------------------
# 1. Secret Detection Engine
# ---------------------------------------------------------------------------
IGNORE_DIRS = {'.git', 'node_modules', 'venv', '.venv', '__pycache__', 'dist', 'build', 'fixtures', 'fixture'}
IGNORE_FILES = {'mock-jwts.json', 'package-lock.json', 'yarn.lock', '.gitkeep', 'security-contract.json', 'openapi.json'}

SECRET_PATTERNS = [
    ('AWS_ACCESS_KEY', re.compile(r'\b(AKIA[0-9A-Z]{16})\b')),
    ('AWS_SECRET_KEY', re.compile(r'(?i)aws_(?:secret|access|key)[^\n=]*[=:]\s*[\'"]?([A-Za-z0-9/+=]{40})[\'"]?')),
    ('PRIVATE_KEY', re.compile(r'-----BEGIN (?:RSA|OPENSSH|EC|PGP)? PRIVATE KEY-----')),
    ('DATABASE_URL', re.compile(r'\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql):\/\/[^:]+:[^@]+@[^\s\'"]+')),
    ('GENERIC_SECRET_ASSIGNMENT', re.compile(r'(?i)(?:api[_-]?key|jwt[_-]?secret|auth[_-]?token|password|secret[_-]?key)\s*[:=]\s*[\'"]([^\'"]{8,})[\'"]'))
]

def calculate_shannon_entropy(data: str) -> float:
    if not data:
        return 0.0
    entropy = 0.0
    length = len(data)
    occ = {}
    for char in data:
        occ[char] = occ.get(char, 0) + 1
    for count in occ.values():
        p = count / length
        entropy -= p * math.log2(p)
    return entropy

def is_ignored_path(path: Path) -> bool:
    parts = path.parts
    for part in parts:
        if part in IGNORE_DIRS or 'fixture' in part.lower():
            return True
    if path.name in IGNORE_FILES:
        return True
    return False

def mask_secret(secret_str: str) -> str:
    if len(secret_str) <= 6:
        return '*' * len(secret_str)
    return secret_str[:3] + '*' * (len(secret_str) - 6) + secret_str[-3:]

def scan_secrets(repo_path: Path):
    findings = []
    if not repo_path.exists():
        return findings

    for root, dirs, files in os.walk(repo_path):
        # Prune ignored directories in place
        dirs[:] = [d for d in dirs if d not in IGNORE_DIRS and 'fixture' not in d.lower()]

        for file in files:
            file_path = Path(root) / file
            if is_ignored_path(file_path):
                continue

            try:
                with open(file_path, 'r', encoding='utf-8', errors='ignore') as f:
                    for line_idx, line in enumerate(f, 1):
                        # Pattern regex match check
                        for secret_type, regex in SECRET_PATTERNS:
                            match = regex.search(line)
                            if match:
                                matched_val = match.group(0)
                                # Avoid false positives on code comments or imports
                                if 'mock' in matched_val.lower() or 'example' in matched_val.lower() or 'placeholder' in matched_val.lower():
                                    continue
                                rel_file = os.path.relpath(file_path, repo_path)
                                findings.append({
                                    'file': rel_file,
                                    'line': line_idx,
                                    'type': secret_type,
                                    'match': mask_secret(matched_val)
                                })
                                break

                        # High entropy check for strings in non-code assignments
                        words = re.findall(r'[\'"]([A-Za-z0-9/+=]{24,})[\'"]', line)
                        for word in words:
                            if any(k in word.lower() for k in ['example', 'test', 'mock', 'placeholder', 'node_modules']):
                                continue
                            entropy = calculate_shannon_entropy(word)
                            if entropy > 4.5:
                                rel_file = os.path.relpath(file_path, repo_path)
                                findings.append({
                                    'file': rel_file,
                                    'line': line_idx,
                                    'type': 'HIGH_ENTROPY_SECRET',
                                    'match': mask_secret(word)
                                })
            except Exception as e:
                pass

    return findings


# ---------------------------------------------------------------------------
# 2. Dependency Vulnerability Checker (SCA - OSV API)
# ---------------------------------------------------------------------------
OSV_API_URL = "https://api.osv.dev/v1/query"

def clean_version(ver_str: str) -> str:
    # Strip NPM semver ranges ^, ~, >=, =
    return re.sub(r'^[^\d]*', '', ver_str).strip()

def check_package_osv(name: str, version: str, ecosystem: str = "npm"):
    clean_ver = clean_version(version)
    if not clean_ver:
        return []

    payload = {
        "package": {
            "name": name,
            "ecosystem": ecosystem
        },
        "version": clean_ver
    }

    try:
        res = requests.post(OSV_API_URL, json=payload, timeout=5)
        if res.status_code == 200:
            data = res.json()
            vulns = data.get('vulnerabilities', [])
            high_vulns = []

            for v in vulns:
                vuln_id = v.get('id', 'UNKNOWN')
                summary = v.get('summary') or v.get('details') or 'Security vulnerability detected'
                
                # Check severity
                severities = v.get('severity', [])
                db_specific = v.get('database_specific', {})
                severity_str = db_specific.get('severity', '').upper()

                is_high_or_critical = 'CRITICAL' in severity_str or 'HIGH' in severity_str

                if not is_high_or_critical:
                    for s in severities:
                        score = str(s.get('score', '')).upper()
                        if 'HIGH' in score or 'CRITICAL' in score:
                            is_high_or_critical = True
                            break

                # If OSV lists vulnerability, default treat as high risk finding
                if is_high_or_critical or len(vulns) > 0:
                    high_vulns.append({
                        'package': name,
                        'version': clean_ver,
                        'id': vuln_id,
                        'summary': summary[:100],
                        'severity': severity_str if severity_str else 'HIGH'
                    })

            return high_vulns
    except requests.exceptions.RequestException as e:
        print(f"[SCANNER WARN] OSV API request timeout/error for {name}@{clean_ver}: {e}")
    except Exception as e:
        pass

    return []

def scan_dependencies(repo_path: Path):
    vuln_findings = []

    # Check package.json (NPM)
    pkg_json_path = repo_path / 'package.json'
    if pkg_json_path.exists():
        try:
            with open(pkg_json_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                deps = {**data.get('dependencies', {}), **data.get('devDependencies', {})}
                for pkg_name, ver in deps.items():
                    vulns = check_package_osv(pkg_name, ver, ecosystem="npm")
                    vuln_findings.extend(vulns)
        except Exception as e:
            print(f"[SCANNER WARN] Error reading package.json: {e}")

    # Check requirements.txt (PyPI)
    req_txt_path = repo_path / 'requirements.txt'
    if req_txt_path.exists():
        try:
            with open(req_txt_path, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith('#') and '==' in line:
                        parts = line.split('==')
                        if len(parts) == 2:
                            pkg_name, ver = parts[0].strip(), parts[1].strip()
                            vulns = check_package_osv(pkg_name, ver, ecosystem="PyPI")
                            vuln_findings.extend(vulns)
        except Exception as e:
            print(f"[SCANNER WARN] Error reading requirements.txt: {e}")

    return vuln_findings


# ---------------------------------------------------------------------------
# 3. OpenAPI Security Contract Generator
# ---------------------------------------------------------------------------
def generate_security_contract(openapi_path: Path):
    if not openapi_path.exists():
        raise FileNotFoundError(f"OpenAPI specification not found at {openapi_path}")

    with open(openapi_path, 'r', encoding='utf-8') as f:
        content = f.read()
        if openapi_path.suffix.lower() in ['.yaml', '.yml']:
            spec = yaml.safe_load(content)
        else:
            spec = json.loads(content)

    routes = []
    global_security = spec.get('security', [])
    paths = spec.get('paths', {})

    for path_pattern, methods in paths.items():
        for method_name, op_details in methods.items():
            if method_name.lower() not in ['get', 'post', 'put', 'delete', 'patch']:
                continue

            method_name_upper = method_name.upper()
            op_security = op_details.get('security', global_security)
            auth_required = bool(op_security and len(op_security) > 0)

            # Determine roles
            roles = []
            if auth_required:
                if '/admin' in path_pattern.lower():
                    roles = ['admin']
                else:
                    roles = ['user', 'admin']

            # Ownership Validation (BOLA check rule)
            ownership_validation = None
            if auth_required and '{userId}' in path_pattern:
                ownership_validation = {
                    "tokenClaim": "uid",
                    "matchParam": "userId"
                }

            # Rate Limit rule inference
            if '/admin' in path_pattern.lower():
                rate_limit = {"windowMs": 60000, "maxRequests": 10}
            elif auth_required:
                rate_limit = {"windowMs": 60000, "maxRequests": 30}
            else:
                rate_limit = {"windowMs": 60000, "maxRequests": 100}

            routes.append({
                "path": path_pattern,
                "method": method_name_upper,
                "authRequired": auth_required,
                "roles": roles,
                "ownershipValidation": ownership_validation,
                "rateLimit": rate_limit
            })

    contract = {
        "version": spec.get('info', {}).get('version', '1.0.0'),
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "routes": routes
    }
    return contract


# ---------------------------------------------------------------------------
# 4. CLI Driver & Build Gate Policy Enforcement
# ---------------------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(description="LexAPI CI Security Scanner & Policy Gate")
    parser.add_argument("--repo-path", required=True, help="Path to target repository to scan")
    parser.add_argument("--openapi", required=True, help="Path to input OpenAPI specification (JSON/YAML)")
    parser.add_argument("--output", default="shared/security-contract.json", help="Path to write output security contract JSON")
    parser.add_argument("--sync-gateway", help="API Gateway URL to hot-reload (e.g., http://localhost:4000)")

    args = parser.parse_args()

    repo_path = Path(args.repo_path).resolve()
    openapi_path = Path(args.openapi).resolve()
    output_path = Path(args.output).resolve()

    print("=========================================================")
    print("      LexAPI Security Scanner & CI Policy Gate          ")
    print("=========================================================")
    print(f"Scanning Repository: {repo_path}")
    print(f"OpenAPI Spec Source: {openapi_path}\n")

    # Step A: Scan for Leaked Secrets
    print("[1/3] Scanning codebase for leaked secrets & credentials...")
    secret_findings = scan_secrets(repo_path)
    if secret_findings:
        print(f"  ❌ FOUND {len(secret_findings)} LEAKED SECRET(S)!")
        for sf in secret_findings:
            print(f"     - [{sf['type']}] {sf['file']}:{sf['line']} -> {sf['match']}")
    else:
        print("  ✅ No leaked secrets detected.")

    # Step B: Scan for Vulnerable Dependencies (SCA)
    print("\n[2/3] Querying Google OSV for dependency vulnerabilities (SCA)...")
    vuln_findings = scan_dependencies(repo_path)
    if vuln_findings:
        print(f"  ❌ FOUND {len(vuln_findings)} VULNERABLE DEPENDENCY(IES)!")
        for vf in vuln_findings:
            print(f"     - [{vf['severity']}] {vf['package']}@{vf['version']} ({vf['id']}): {vf['summary']}")
    else:
        print("  ✅ No High/Critical vulnerabilities detected.")

    # Step C: Policy Gate Decision
    total_findings = len(secret_findings) + len(vuln_findings)

    if total_findings > 0:
        print("\n=========================================================")
        print(" 🚫 BUILD GATE FAILED: Security violations detected!")
        print("    Contract deployment aborted.")
        print("=========================================================")
        sys.exit(1)

    print("\n[3/3] Generating Security Contract from OpenAPI spec...")
    try:
        contract = generate_security_contract(openapi_path)
        
        # Write output contract file
        output_path.parent.mkdir(parents=True, exist_ok=True)
        with open(output_path, 'w', encoding='utf-8') as f:
            json.dump(contract, f, indent=2)
        print(f"  ✅ Security contract generated successfully: {output_path}")

        # Optional Gateway Sync
        if args.sync_gateway:
            gateway_url = args.sync_gateway.rstrip('/')
            update_endpoint = f"{gateway_url}/admin/update-contract"
            print(f"\n[GATEWAY SYNC] Hot-reloading gateway contract at {update_endpoint}...")
            
            res = requests.post(update_endpoint, json=contract, timeout=5)
            if res.status_code == 200:
                print(f"  ✅ Gateway successfully updated! ({res.json().get('message', '')})")
            else:
                print(f"  ⚠️ Gateway sync returned status {res.status_code}: {res.text}")

        print("\n=========================================================")
        print(" ✅ BUILD GATE PASSED: All security checks clean!")
        print("=========================================================")
        sys.exit(0)

    except Exception as e:
        print(f"\n❌ Error generating security contract: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()
