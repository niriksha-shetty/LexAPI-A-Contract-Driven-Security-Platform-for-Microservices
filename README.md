# LexAPI - Contract-Driven Security Platform for Microservices

**LexAPI** is a contract-driven security platform for microservice architectures. It automatically scans codebases, generates security contracts from OpenAPI specifications, enforces real-time policy rules (RBAC, BOLA/IDOR protection, and Rate Limiting) at the API Gateway level, and visualizes live security incidents on a unified dashboard.

---

## 🏗️ Architecture Overview

```
                        ┌─────────────────────────────────────┐
                        │        Security Scanner (CI)        │
                        │  - Secret Scanner (Regex/Entropy)   │
                        │  - Dependency Checker (OSV API)     │
                        │  - OpenAPI -> Contract Generator    │
                        └──────────────────┬──────────────────┘
                                           │ Hot-Reload Sync (POST /admin/update-contract)
                                           ▼
┌──────────────────┐    Bearer JWT  ┌─────────────────────────────────────┐  Proxy Request  ┌──────────────────┐
│   Client App /   ├───────────────►│         LexAPI Gateway (4000)       ├───────────────►│  Target Service  │
│   Exploit Suite  │                │  - Rate Limiter (Sliding Window)   │  (Port 4001)    │   (Port 4001)    │
└──────────────────┘                │  - Auth & RBAC Token Validator      │                 └──────────────────┘
                                    │  - BOLA / IDOR Claim Matcher        │
                                    └──────────────────┬──────────────────┘
                                                       │ Live Incident Stream (SSE / Mongo)
                                                       ▼
                                    ┌─────────────────────────────────────┐
                                    │      Unified Security Dashboard     │
                                    │       (React + Vite - Port 3000)    │
                                    └─────────────────────────────────────┘
```

---

## 📁 Monorepo Layout

```
LexiAPI/
├── scanner/           # Python 3.11+ CI CLI & Security Policy Gate
├── gateway/           # Node.js + Express Contract-Enforcing Reverse Proxy (Port 4000)
├── target-service/    # Node.js + Express Mock Microservice (Port 4001)
├── dashboard/         # React + Vite + Tailwind Security Operations Dashboard (Port 3000)
├── shared/            # OpenAPI 3.0 specs, Security Contracts, and Mock JWTs
├── tests/             # End-to-End Automated Exploit & Policy Demo Runner
├── docker-compose.yml # MongoDB (27017) and Redis (6379) Orchestration
└── README.md
```

---

## 🚀 Quick Start Guide

### Prerequisites
- Node.js 18+ & npm
- Python 3.11+
- Docker & Docker Compose (Optional, for MongoDB persistence)

### Step 1: Start Infrastructure (Optional)
```bash
docker compose up -d
```

### Step 2: Launch Target Microservice (Port 4001)
```bash
cd target-service
npm install
npm start
```

### Step 3: Launch API Gateway (Port 4000)
```bash
cd gateway
npm install
npm start
```

### Step 4: Launch Security Dashboard (Port 3000)
```bash
cd dashboard
npm install
npm run dev
```
Open **http://localhost:3000** in your browser to access the live Security Operations Dashboard.

---

## 🛡️ Live Demonstration & Evaluation

### 1. Run Automated End-to-End Exploit Suite
Execute the full attack & policy enforcement test suite:
```bash
python tests/demo-exploit-runner.py
```
This script demonstrates:
- ✅ Public Endpoint Access (`GET /api/public/health` -> `200 OK`)
- ✅ Authorized Profile Request (`usr_1001` -> `/api/users/usr_1001/profile` -> `200 OK`)
- 🛡️ BOLA Attack Block (`usr_2002` attempting to access `/api/users/usr_1001/profile` -> `403 BOLA_VIOLATION`)
- 🛡️ Role Escalation Block (`usr_1001` attempting to access `/api/admin/system-logs` -> `403 FORBIDDEN_ROLE`)
- 🛡️ Rate Limit Enforcement (15 rapid requests burst -> `429 RATE_LIMIT_EXCEEDED`)
- 📊 Incident Log Persistence (`/admin/incidents`)

### 2. Run Pre-Deployment CI Security Scanner
```bash
python scanner/scanner.py --repo-path target-service --openapi shared/openapi.json --sync-gateway http://localhost:4000
```
- Scans target code for leaked secrets & vulnerable dependencies via Google OSV API.
- Generates `shared/security-contract.json` from OpenAPI spec.
- Hot-reloads active security rules on the running Gateway (`POST /admin/update-contract`).

### 3. Run Automated Scanner Tests
```bash
python scanner/test-scanner.py
```
- Verifies that leaked AWS keys trigger **Exit Code 1** (Build Gate failure).
- Verifies that clean repos pass with **Exit Code 0** and sync contract to Gateway.
