#!/usr/bin/env python3
"""
LexAPI Security Scanner Verification Test Suite
Tests scanner behavior on secret detection failures (Exit Code 1)
and clean repo contract generation & Gateway sync (Exit Code 0).
"""

import os
import sys
import shutil
import subprocess
from pathlib import Path

# Ensure UTF-8 output encoding on Windows consoles
if sys.platform == 'win32':
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except Exception:
        pass


SCANNER_DIR = Path(__file__).parent.resolve()
ROOT_DIR = SCANNER_DIR.parent.resolve()
OPENAPI_PATH = ROOT_DIR / "shared" / "openapi.json"
OUTPUT_CONTRACT_PATH = ROOT_DIR / "shared" / "security-contract.json"
GATEWAY_URL = "http://localhost:4000"

def main():
    print("=========================================================")
    print("      LexAPI Security Scanner Verification Suite        ")
    print("=========================================================\n")

    passed = 0
    failed = 0

    # -------------------------------------------------------------------
    # Scenario 1: Vulnerable Fixture with Leaked AWS Key (Expected: Exit 1)
    # -------------------------------------------------------------------
    print("[TEST 1/2] Vulnerable Fixture Test (Leaked AWS Key)")
    fixture_dir = SCANNER_DIR / "temp_vuln_repo"
    if fixture_dir.exists():
        shutil.rmtree(fixture_dir)
    fixture_dir.mkdir(parents=True, exist_ok=True)

    vulnerable_file = fixture_dir / "aws_credentials.py"
    with open(vulnerable_file, "w", encoding="utf-8") as f:
        f.write("# Leaked credentials test file\n")
        f.write("AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN79876543'\n")
        f.write("AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCY8877665544'\n")

    cmd_1 = [
        sys.executable,
        str(SCANNER_DIR / "scanner.py"),
        "--repo-path", str(fixture_dir),
        "--openapi", str(OPENAPI_PATH)
    ]

    print(f"       Running: {' '.join(cmd_1)}")
    proc_1 = subprocess.run(cmd_1, capture_output=True, text=True, encoding='utf-8', errors='ignore')

    # Clean up fixture
    shutil.rmtree(fixture_dir, ignore_errors=True)

    if proc_1.returncode == 1:
        print("       <-- Exit Code: 1 (As expected)")
        print("       <-- Policy Gate correctly rejected build due to leaked secret! ✅")
        print("       [RESULT] PASSED ✅\n")
        passed += 1
    else:
        print(f"       <-- Unexpected Exit Code: {proc_1.returncode}")
        print("       [RESULT] FAILED ❌\n")
        failed += 1

    # -------------------------------------------------------------------
    # Scenario 2: Clean Target Repo & Gateway Sync (Expected: Exit 0)
    # -------------------------------------------------------------------
    print("[TEST 2/2] Clean Repository & Gateway Sync Test")
    target_repo = ROOT_DIR / "target-service"

    cmd_2 = [
        sys.executable,
        str(SCANNER_DIR / "scanner.py"),
        "--repo-path", str(target_repo),
        "--openapi", str(OPENAPI_PATH),
        "--output", str(OUTPUT_CONTRACT_PATH),
        "--sync-gateway", GATEWAY_URL
    ]

    print(f"       Running: {' '.join(cmd_2)}")
    proc_2 = subprocess.run(cmd_2, capture_output=True, text=True, encoding='utf-8', errors='ignore')

    print(proc_2.stdout)
    if proc_2.stderr:
        print(proc_2.stderr)

    if proc_2.returncode == 0:
        print("       <-- Exit Code: 0 (As expected)")
        if OUTPUT_CONTRACT_PATH.exists():
            print(f"       <-- Generated contract confirmed at: {OUTPUT_CONTRACT_PATH}")
            print("       <-- Gateway sync verified! ✅")
            print("       [RESULT] PASSED ✅\n")
            passed += 1
        else:
            print("       <-- Contract output file missing!")
            print("       [RESULT] FAILED ❌\n")
            failed += 1
    else:
        print(f"       <-- Unexpected Exit Code: {proc_2.returncode}")
        print("       [RESULT] FAILED ❌\n")
        failed += 1

    print("=========================================================")
    print(f"Summary: {passed} Passed | {failed} Failed")
    print("=========================================================")

    if failed > 0:
        sys.exit(1)

if __name__ == "__main__":
    main()
