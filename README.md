<div align="center">

# Corporate HR, Attendance & Payroll Management System

[![React 19](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF.svg)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-38B2AC.svg)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-22.5%2B-green.svg)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-node:sqlite-003B57.svg)](https://www.sqlite.org/)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![GitHub Repo](https://img.shields.io/badge/GitHub-tufaful%2FPayrollMS-informational?logo=github)](https://github.com/tufaful/PayrollMS)

An enterprise full-stack HR, attendance, and payroll management platform built with React, TypeScript, Express, and native Node.js SQLite. Engineered for end-to-end workforce operations—from biometric punch ingestion (ZKTeco USB `attlog.dat`, AttendGate, and Excel/CSV) and shift rostering to automated overtime, bonus distribution, 14-view compliance reporting, multi-sheet Excel exports, and granular Role-Based Access Control (RBAC).

</div>

---

## Table of Contents

- [1. Core Capabilities](#1-core-capabilities)
- [2. Application Screenshots](#2-application-screenshots)
- [3. Project Architecture & Structure](#3-project-architecture--structure)
- [4. Local Development](#4-local-development)
- [5. Production Deployment](#5-production-deployment)
  - [Deployment Matrix](#deployment-matrix)
  - [5.1 Docker & Docker Compose (Recommended)](#51-docker--docker-compose-recommended)
  - [5.2 Linux VPS with PM2 & Nginx (Custom Domain + TLS)](#52-linux-vps-with-pm2--nginx-custom-domain--tls)
  - [5.3 On-Premise / Office LAN (Direct Node.js)](#53-on-premise--office-lan-direct-nodejs)
  - [5.4 Managed PaaS (Railway, Render, Fly.io)](#54-managed-paas-railway-render-flyio)
- [6. Environment Configuration (.env)](#6-environment-configuration-env)
- [7. Database Backup, Restore & Maintenance](#7-database-backup-restore--maintenance)
- [8. API Reference](#8-api-reference)
- [9. License](#9-license)

---

## 1. Core Capabilities

### 1.1 Executive Dashboard & Attendance Intelligence
- **Dual-Mode Workspace:** Instant switching between **Daily Overview** and **Monthly Payroll** summaries.
- **Operational Visibility:** Defaults to the current date (or latest recorded day in the active month) with date navigation, attendance KPI progress indicators, workforce distribution, department/shift breakdowns, and interactive late/absent alerts.

### 1.2 Employee Lifecycle & Workforce Directory
- **Multi-Division CRUD:** Manage **Workers**, **Staff**, and **Officers** across switchable **Table** and responsive **Card** layouts.
- **Comprehensive Profiles:** Capture NID, contact numbers, bank/MFS disbursement details, addresses, emergency contacts, nominee records, biometric punch IDs, joining dates, and **auto-compressed profile photos**.
- **Global Profile Overlay:** Slide-over employee dossier accessible directly from any table row, alert, or roster view.
- **Organizational Master Data:** Configurable **Departments**, **Designations**, **Shifts & Schedules**, and **Salary Grades**.

### 1.3 Attendance, Shift Rosters & Biometric Ingestion
- **Interactive Attendance Matrix:** Monthly calendar supporting `Present (P)`, `Absent (A)`, `Half-Day (H)`, `Weekly Off (W)`, `Leave (L)`, and `Holiday (G)`.
- **Shift Scheduling:** Custom start/end times, break durations, late grace windows, and night-shift allowance rates.
- **Biometric & Spreadsheet Parsers:** Native ingestion for **ZKTeco USB `1_attlog.dat` / `.txt` / `.log`**, **AttendGate Daily & ERP Punches CSV** (auto-filtering superseded/ineffective entries), and **ZKBioTime / ZKTime.Net / Excel (`.xlsx`, `.xls`, `.csv`)** with automated late-minute, regular OT, and holiday OT calculations.

### 1.4 Overtime, Bonuses & Payroll Engine
- **Configurable OT Formulas:** Supports both **Fixed OT Rate** and **Basic-Based (`Basic ÷ 208 × 2`)** rules alongside holiday OT multipliers or fixed holiday rates.
- **Payable-Day Policies:** Supports `Fixed 30 Days`, `Calendar Days`, `Working Days`, and `Custom` day counts with absence deduction controls.
- **Adjustments & Disbursements:** Bulk and individual adjustments for extra regular/holiday OT, automated full-attendance bonuses, festival/production bonuses, night allowances, and itemized deductions.
- **Payroll Artifacts:** Automated monthly **Salary Sheet** with month-locking integrity hashes and printable individual **Payslips**.

### 1.5 Reporting & Multi-Sheet Exports
- **14 Specialized Reports:** Executive summaries, payroll registers, bank/MFS disbursement sheets, department cost breakdowns, and compliance audits.
- **Unified Export Suite:** Single-sheet **Excel (`.xlsx`)**, **CSV**, **All-Reports Multi-Sheet Workbook (`.xlsx`)**, and print-ready **PDF**.

### 1.6 Security, Custom Roles (RBAC) & Audit Trails
- **Authentication:** First-run Admin provisioning screen (or optional `ADMIN_PASSCODE` override), `scrypt` password hashing, and HMAC-SHA256 signed bearer tokens.
- **9-Module RBAC Matrix:** Built-in (`admin`, `hr`, `accounts`) and unlimited custom roles with granular `None / View / Manage` permissions across `dashboard`, `employees`, `attendance`, `overtime`, `bonus`, `payroll`, `reports`, `organization`, and `system`.
- **Department-Level Scoping:** Restrict non-admin accounts to assigned departments across API bootstrap, employees, attendance, adjustments, and reports.
- **Account & Session Governance:** Active/Inactive status controls, **5-attempt failed-login lockout** (15-minute lock + Admin unlock), **Force Password Reset**, database-backed active session tracking (`user_sessions`) with remote **Force Logout**, **Login History**, and **Security Audit Trail**.

### 1.7 Backup, Restore & Selective Data Reset
- **Storage Engine:** Server-side SQLite (`data/payroll.db`) configured with `WAL` mode, `busy_timeout = 5000`, and foreign-key enforcement.
- **Snapshots & Recovery:** Full-database JSON **Backup Export** and **Restore Import**, plus a **Custom Data Reset Workbench** that generates an automatic pre-reset JSON backup prior to wiping selected modules.

---

## 2. Application Screenshots

### 1. Executive Dashboard
![Executive Dashboard](assets/screenshots/dashboard.png)

### 2. Employee Management & Onboarding
![Employee Management](assets/screenshots/employees.png)

### 3. Daily Attendance & Biometric Punch Import
![Attendance Management](assets/screenshots/attendance.png)

### 4. Overtime (OT) Management
![OT Management](assets/screenshots/ot.png)

### 5. Bonus & Allowances
![Bonus Management](assets/screenshots/bonus.png)

### 6. Monthly Salary Sheet
![Salary Sheet](assets/screenshots/salary-sheet.png)

### 7. Individual Payslip Generation
![Salary Slip](assets/screenshots/salary-slip.png)

### 8. Reports & Multi-Sheet Exports
![Reports Workspace](assets/screenshots/reports.png)

### 9. System Settings & Configuration
![Settings View](assets/screenshots/settings.png)

### 10. Backup, Restore & Data Reset
![Backup & Restore](assets/screenshots/backup.png)

---

## 3. Project Architecture & Structure

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 7, Vite 8.3, Tailwind CSS v4, Lucide Icons, Motion |
| **Backend** | Node.js 22.5+, Express 4, `tsx`, custom HMAC-SHA256 + `scrypt` auth & RBAC middleware |
| **Persistence** | Native `node:sqlite` (`DatabaseSync`) in WAL mode (`data/payroll.db`) |
| **Data & Exports** | ExcelJS, SheetJS (`xlsx`), native ZKTeco `.dat` & AttendGate CSV parsers |

```text
├── server.ts                  # Express server entry point, RBAC middleware & REST API routes
├── server/
│   ├── auth.ts                # Password hashing, strength validation, session signing & RBAC helpers
│   ├── db.ts                  # SQLite schema, migrations, roles, users, sessions & audit log queries
│   └── demoEmployeesSeed.ts   # Initial demo workforce seed data (ZKTeco punch IDs 1001–1045)
├── src/
│   ├── App.tsx                # Application shell, forced password reset gate & role-aware navigation
│   ├── index.css              # Tailwind CSS v4 entry & print stylesheets
│   ├── components/            # Feature views, AuthGate, RBAC/session management console & modals
│   ├── shared/                # Isomorphic TypeScript payroll engine, RBAC constants & formatters
│   └── utils/                 # Auth client, ZKTeco/AttendGate/Excel parsers, image compression & exporters
├── assets/screenshots/        # UI module screenshots
├── samples/
│   └── 1_attlog.dat           # Sample ZKTeco USB biometric punch log for import testing
├── data/                      # Runtime SQLite database directory (auto-created, gitignored)
├── .env.example               # Environment variable template (no secrets)
├── Dockerfile                 # Node 22 production container with /api/health healthcheck
├── docker-compose.yml         # Docker Compose definition with persistent volume
├── LICENSE                    # Apache License 2.0
└── package.json               # Project metadata, scripts, and dependencies
```

---

## 4. Local Development

### Prerequisites
- **Node.js `>= 22.5.0`** *(required for the built-in `node:sqlite` module)*
- **npm `>= 9.0.0`**

### Setup & Workflow

1. **Clone & Install:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```

2. **Run Development Server:**
   ```bash
   npm run dev
   ```
   Starts Express + Vite middleware at **`http://localhost:3000`** and initializes `data/payroll.db` automatically.

3. **Initial Admin Provisioning:**
   Navigate to `http://localhost:3000`. On a fresh database with no existing users, complete the **Create Initial Admin Account** form (alphanumeric password, 8+ characters) to sign in with full administrative privileges.

4. **Recommended Initial Configuration Sequence:**
   - **Settings:** Configure organization profile, currency, weekly holidays, OT rules, shifts, departments, designations, and salary grades.
   - **Employees:** Register workforce records and assign departments, shifts, salary grades, and biometric punch IDs.
   - **Attendance:** Record daily status, manage shift rosters, or test biometric imports using `samples/1_attlog.dat`.
   - **Overtime & Bonus:** Apply extra OT hours, allowances, bonuses, and deductions.
   - **Salary Sheet & Payslips:** Generate monthly payroll calculations, lock finalized months, and print payslips.
   - **Reports & RBAC:** Export compliance/financial workbooks and provision scoped `hr`, `accounts`, or custom user accounts under **Users & Roles**.

5. **Local Verification (Lint & Production Build):**
   ```bash
   npm run lint
   npm run build
   NODE_ENV=production npm start
   ```

---

## 5. Production Deployment

In production (`NODE_ENV=production`), Express serves the pre-built React bundle (`dist/`), REST API endpoints, and native SQLite persistence (`data/payroll.db`) from a single Node.js `v22.5+` process on `0.0.0.0:3000`.

> **Persistence Requirement:** Because all application state is stored on disk in `data/payroll.db`, deploy only on environments with persistent filesystem storage. Stateless/serverless hosts (e.g., Vercel, Netlify) are not supported.

### Deployment Matrix

| Method | Target Environment | Persistence Layer | Domain & TLS |
| :--- | :--- | :--- | :--- |
| **5.1 Docker & Docker Compose** *(Recommended)* | Linux servers & cloud VMs | `payroll_data` Docker volume (`/app/data`) | Optional reverse proxy |
| **5.2 Linux VPS (PM2 + Nginx)** | Ubuntu / Debian VPS or bare-metal server | Local filesystem (`data/payroll.db`) | Custom domain + Let's Encrypt TLS |
| **5.3 On-Premise / Office LAN** | Dedicated office workstation (Windows / macOS / Linux) | Local project directory (`data/payroll.db`) | Internal LAN IP (`http://<host-ip>:3000`) |
| **5.4 Managed PaaS** | Railway, Render, Fly.io | Mounted persistent disk (`/app/data`) | Platform-managed HTTPS |

<a id="generate-session-secret"></a>
<details>
<summary><strong>Generate a <code>SESSION_SECRET</code> (Required for Production)</strong></summary>

Set a persistent `SESSION_SECRET` so issued authentication tokens remain valid across server restarts:

```bash
# Node.js (Windows, macOS, Linux)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# OpenSSL (Linux, macOS, Git Bash)
openssl rand -hex 32
```

Add the generated 64-character hex string to `.env` without quotes:
```env
SESSION_SECRET=your_64_character_hex_secret
```

</details>

---

### 5.1 Docker & Docker Compose (Recommended)

Uses the repository's `Dockerfile` (Node 22, automated frontend build, and `/api/health` check) and `docker-compose.yml`.

1. **Install Docker & Git (Ubuntu / Debian):**
   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2 git
   sudo systemctl enable --now docker
   sudo usermod -aG docker $USER
   ```
   *(Re-authenticate your shell session for Docker group membership to take effect.)*

2. **Clone Repository & Create `.env`:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   ```
   Create `.env` in the project root ([generate secret](#generate-session-secret)):
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_generated_session_secret
   ```

3. **Mount `.env` in `docker-compose.yml`:**
   `.dockerignore` excludes `.env` from image layers. Reference it via `env_file` in `docker-compose.yml`:
   ```yaml
   services:
     payroll-app:
       build: .
       ports:
         - "3000:3000"
       env_file:
         - .env
       environment:
         - NODE_ENV=production
         - PORT=3000
       volumes:
         - payroll_data:/app/data
       restart: unless-stopped

   volumes:
     payroll_data:
   ```

4. **Build & Start:**
   ```bash
   docker compose up -d --build
   ```
   Access the application at `http://<server-ip>:3000` and complete initial Admin setup.

5. **Operations:**
   - Tail logs: `docker compose logs -f`
   - Stop service: `docker compose down`
   - Upgrade release: `git pull && docker compose up -d --build`

---

### 5.2 Linux VPS with PM2 & Nginx (Custom Domain + TLS)

Recommended for standalone Ubuntu/Debian servers requiring a custom domain, HTTPS, and process supervision.

1. **Install Node.js 22+, Git & PM2:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs git
   sudo npm install -g pm2
   ```

2. **Clone, Build & Configure `.env`:**
   ```bash
   sudo mkdir -p /var/www
   cd /var/www
   sudo git clone https://github.com/tufaful/PayrollMS.git payroll-ms
   sudo chown -R $USER:$USER /var/www/payroll-ms
   cd payroll-ms
   npm install
   npm run build
   ```
   Create `.env` ([generate secret](#generate-session-secret)) with restricted permissions:
   ```bash
   cat << 'EOF' > .env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_generated_session_secret
   EOF
   chmod 600 .env
   ```

3. **Start & Register Process Startup:**
   ```bash
   pm2 start server.ts --interpreter ./node_modules/.bin/tsx --name "corporate-payroll"
   pm2 startup
   pm2 save
   ```
   *(Execute the `sudo` command output by `pm2 startup` before running `pm2 save`.)*

4. **Configure Nginx Reverse Proxy:**
   ```bash
   sudo apt install -y nginx
   ```
   Create `/etc/nginx/sites-available/payroll`:
   ```nginx
   server {
       listen 80;
       server_name payroll.yourcompany.com;

       client_max_body_size 15M;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```
   Enable and reload Nginx:
   ```bash
   sudo ln -s /etc/nginx/sites-available/payroll /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl restart nginx
   ```

5. **Provision TLS Certificate (Certbot):**
   Ensure DNS `A` records point to the server IP, then run:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d payroll.yourcompany.com
   ```

6. **Operations:**
   - Status & logs: `pm2 status` / `pm2 logs corporate-payroll`
   - Upgrade release: `cd /var/www/payroll-ms && git pull && npm install && npm run build && pm2 restart corporate-payroll`

---

### 5.3 On-Premise / Office LAN (Direct Node.js)

For internal office deployments on Windows, macOS, or Linux without containerization.

**Prerequisite:** Node.js `v22.5.0+` ([nodejs.org](https://nodejs.org/)).

1. **Install & Configure:**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```
   Create `.env` in the project root ([generate secret](#generate-session-secret)):
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=your_generated_session_secret
   ```

2. **Build & Run:**
   ```bash
   npm run build
   npm start
   ```
   *(If `NODE_ENV=production` is omitted from `.env`, pass it inline: `NODE_ENV=production npm start` on Linux/macOS, `set NODE_ENV=production&& npm start` on Windows CMD, or `$env:NODE_ENV="production"; npm start` in PowerShell.)*

3. **LAN Access:**
   - Localhost: `http://localhost:3000`
   - LAN clients: `http://<host-local-ip>:3000` (allow inbound TCP port `3000` in the host firewall if blocked).

---

### 5.4 Managed PaaS (Railway, Render, Fly.io)

1. **Build Configuration:**
   - **Docker (Recommended):** Deploy directly from the root `Dockerfile`.
   - **Node Buildpack:** Enforce Node.js `22.5+`, Build Command `npm install && npm run build`, Start Command `npm start`.
2. **Persistent Storage:**
   Mount a persistent volume at **`/app/data`** (or set `PAYROLL_DB_PATH` to a file path on your mounted disk, e.g., `/var/data/payroll.db`).
3. **Environment & Healthcheck:**
   - Set `NODE_ENV=production` and `SESSION_SECRET` ([generate secret](#generate-session-secret)).
   - Configure the platform healthcheck path to **`/api/health`**.

---

## 6. Environment Configuration (.env)

| Variable | Description | Production Default / Recommendation |
| :--- | :--- | :--- |
| `PORT` | HTTP server listening port | `3000` |
| `NODE_ENV` | Runtime mode (`development` or `production`) | `production` |
| `SESSION_SECRET` | HMAC-SHA256 signing key for auth tokens | 64-character random hex string |
| `PAYROLL_DB_PATH` | SQLite database file path | `data/payroll.db` |
| `ADMIN_PASSCODE` | Optional server-side passcode override for `admin` | Leave empty to claim initial Admin via UI |
| `APP_URL` | Public base URL of the deployment (optional) | e.g., `https://payroll.yourcompany.com` |

---

## 7. Database Backup, Restore & Maintenance

- **Storage Engine:** SQLite (`data/payroll.db`) configured with `PRAGMA journal_mode = WAL`, `busy_timeout = 5000`, and `foreign_keys = ON`. Auxiliary `.db-wal` and `.db-shm` files are normal during runtime.
- **Application-Level Backup & Restore:** Export or import complete JSON snapshots from the **Backup & Restore** tab.
- **Automated Server Backup (WAL-Safe Cron):**
  Use SQLite's `.backup` command rather than `cp` to ensure active WAL frames are flushed cleanly into the archive:
  ```bash
  sudo apt install -y sqlite3
  ```
  Add via `crontab -e` (daily at 02:00):
  ```bash
  0 2 * * * mkdir -p /var/backups && sqlite3 /var/www/payroll-ms/data/payroll.db ".backup '/var/backups/payroll_$(date +\%F).db'"
  ```

---

## 8. API Reference

All `/api/*` endpoints—excluding `/api/health`, `/api/auth/status`, `/api/auth/setup-admin`, and `/api/auth/login`—require a valid `Authorization: Bearer <token>` header and enforce module-level RBAC and department scoping.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server and SQLite connectivity healthcheck (`200` / `500`) |
| `GET` | `/api/auth/status` | Check whether initial Admin provisioning is required |
| `POST` | `/api/auth/setup-admin` | Provision the initial Admin account on a fresh install |
| `POST` | `/api/auth/login` | Authenticate user and issue a tracked session token |
| `POST` | `/api/auth/logout` | Revoke the active session token |
| `POST` | `/api/auth/change-password` | Update password, rotate token version, and clear forced reset |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/roles`, `/api/roles/:id` | Manage custom roles and the 9-module permission matrix |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/users`, `/api/users/:id` | Manage user accounts, role assignments, and department scopes |
| `POST` | `/api/users/:id/toggle-status` | Activate or deactivate a user account |
| `POST` | `/api/users/:id/unlock` | Unlock a user account after failed-login lockout |
| `POST` | `/api/users/:id/force-password-reset` | Require password change on next sign-in and revoke active sessions |
| `POST` | `/api/users/:id/revoke-sessions` | Terminate all active sessions for a user |
| `GET` / `DELETE` | `/api/sessions`, `/api/sessions/:jti` | List active sessions or remotely revoke a specific session |
| `GET` | `/api/security/logs` | Retrieve authentication history and security audit trail |
| `GET` | `/api/bootstrap` | Load settings, master lists, scoped employees, and active month data |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/employees`, `/api/employees/:id` | Department-scoped employee CRUD operations |
| `POST` | `/api/attendance/import-punch` | Ingest parsed biometric punch summaries with late/OT calculations |
| `PUT` | `/api/settings` | Update organization profile, currency, language, and global defaults |
| `PUT` | `/api/month-config` | Update active month holidays, OT rates, and deduction rules |
| `POST` | `/api/month-config/toggle-lock` | Lock or unlock a payroll month with a SHA-256 integrity hash |
| `DELETE` | `/api/month-config/selective` | Selectively clear attendance, adjustments, or config for one month |
| `GET` / `POST` | `/api/backup`, `/api/restore` | Export or restore complete SQLite JSON snapshots |
| `GET` / `POST` | `/api/system/reset-summary`, `/api/system/custom-reset`, `/api/system/reset-all` | Inspect row counts, run selective module resets, or reset the database |

---

## 9. License

Licensed under the **Apache License 2.0** — see the [LICENSE](LICENSE) file for full details.

```text
Copyright 2026 Tufaful Ambia

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0
```
