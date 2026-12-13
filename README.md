# LexAPI - Contract-Driven Security Platform for Microservices

**Live Demo:** https://lexapi.onrender.com/ *(Hosted on Render Free Tier — allow ~30–50s for initial wake-up if idle)*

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
├── gateway/           # Node.js + Express Contract-Enforcing Reverse Proxy (Port 4000) & Static UI Host
├── target-service/    # Node.js + Express Mock Microservice (Port 4001)
├── dashboard/         # React + Vite + Tailwind Security Operations Dashboard
├── shared/            # OpenAPI 3.0 specs, Security Contracts, and Mock JWTs
├── tests/             # End-to-End Automated Exploit & Policy Demo Runner
├── package.json       # Unified build and start scripts
├── start.js           # Single-process launcher for target-service + gateway
├── render.yaml        # Free-tier Render Blueprint deployment config
├── docker-compose.yml # MongoDB (27017) and Redis (6379) Orchestration
└── README.md
```

---

## 🚀 Quick Start Guide

### Prerequisites
- Node.js 18+ & npm
- Python 3.11+ *(optional, only needed for the Python scanner and exploit runner)*
- Docker & Docker Compose *(optional, for MongoDB persistence — falls back to in-memory storage automatically)*

### Option A: Single-Command Local Run (Production Mode)
Build the dashboard and run the Target Service + Gateway together on one port:
```bash
npm run build
npm start
```
Open **http://localhost:4000** in your browser to access the live Security Operations Dashboard (served directly by the Gateway).

### Option B: Multi-Terminal Development Mode

1. **Start Infrastructure (Optional):**
```bash
docker compose up -d
```

2. **Launch Target Microservice (Port 4001):**
```bash
cd target-service
npm install
npm start
```

3. **Launch API Gateway (Port 4000):**
```bash
cd gateway
npm install
npm start
```

4. **Launch Security Dashboard (Port 3000):**
```bash
cd dashboard
npm install
npm run dev
```
Open **http://localhost:3000** in your browser to access the live Security Operations Dashboard.

---

## ☁️ Free Cloud Deployment (Render)

LexAPI is ready for one-click free deployment on **Render** using [render.yaml](render.yaml) as a single free Web Service (serving the built React dashboard, API Gateway, and internal Target Service together with zero CORS or cross-service cold-start issues):

1. Push this repository to GitHub.
2. In the [Render Dashboard](https://dashboard.render.com/), click **New +** → **Blueprint** and select your repository.
3. Leave `MONGO_URI` blank to use the built-in **in-memory incident store** (or provide a free MongoDB Atlas connection string for persistent logs).
4. Click **Apply** — Render runs `npm run build`, starts `npm start`, and monitors `GET /health`.

> **Note:** Render's free tier spins down services after 15 minutes of inactivity, so the first request after idle time may take ~30–50 seconds to wake up.

---

## 🛡️ Live Demonstration & Evaluation

### 1. Interactive Browser Demo (No Setup Required)
Open the live dashboard at **https://lexapi.onrender.com/** (or `http://localhost:4000` locally), click any of the built-in simulation controls in the header, and watch the live SSE incident feed update in real time:
- **Test Authorized Request** (`usr_1001` -> `/api/users/usr_1001/profile` -> `200 OK`)
- **Sim BOLA Attack** (`usr_2002` -> `/api/users/usr_1001/profile` -> `403 BOLA_VIOLATION`)
- **Sim Admin Attack** (`usr_1001` -> `/api/admin/system-logs` -> `403 FORBIDDEN_ROLE`)
- **Sim Rate Limit Burst** (rapid requests to `/api/admin/system-logs` -> `429 RATE_LIMIT_EXCEEDED`)

### 2. Run Automated End-to-End Exploit & Gateway Tests
Execute the Gateway verification tests (Node.js) or full Python exploit suite:
```bash
npm test
```
Or run the Python exploit suite:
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

### 3. Run Pre-Deployment CI Security Scanner
```bash
python scanner/scanner.py --repo-path target-service --openapi shared/openapi.json --sync-gateway http://localhost:4000
```
- Scans target code for leaked secrets & vulnerable dependencies via Google OSV API.
- Generates `shared/security-contract.json` from OpenAPI spec.
- Hot-reloads active security rules on the running Gateway (`POST /admin/update-contract`).

### 4. Run Automated Scanner Tests
```bash
python scanner/test-scanner.py
```
- Verifies that leaked AWS keys trigger **Exit Code 1** (Build Gate failure).
- Verifies that clean repos pass with **Exit Code 0** and sync contract to Gateway.
