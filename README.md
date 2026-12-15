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

A full-stack enterprise corporate HR, attendance, and payroll management platform built with React, TypeScript, Express, and native Node.js SQLite. Designed for end-to-end workforce administration—from daily biometric attendance (ZKTeco USB `attlog.dat`, AttendGate & Excel/CSV) and shift rosters to overtime calculation, bonus distribution, 14-view reporting, multi-sheet Excel exports, and granular Role-Based Access Control (RBAC).

</div>

---

## 📋 Table of Contents
1. [Key Features](#1-key-features)
2. [Application Screenshots](#-application-screenshots)
3. [Project Structure](#2-project-structure)
4. [Local Development & Usage Guide](#3-local-development--usage-guide)
5. [Corporate Production Deployment Guide](#4-corporate-production-deployment-guide)
   - [Method A: Docker & Docker Compose Deployment](#method-a-docker--docker-compose-deployment)
   - [Method B: PM2 & Nginx Reverse Proxy on Linux (On-Premise / VPS)](#method-b-pm2--nginx-reverse-proxy-on-linux-on-premise--vps)
6. [Security & Environment Configuration (.env)](#5-security--environment-configuration-env)
7. [Database Backup & Maintenance](#6-database-backup--maintenance)
8. [Key API Endpoints](#7-key-api-endpoints)
9. [License](#8-license)

---

## 1. Key Features

### 1.1 Executive Dashboard & Attendance Intelligence
- **Dual View Switcher**: Toggle seamlessly between **Daily Overview** and **Monthly Payroll** summaries.
- **Daily Attendance Metrics**: Automatically opens to today (or the latest recorded day in the selected month) with date navigation, daily attendance KPI progress bars, workforce distribution, department & shift breakdowns, and clickable late/absent worker alerts.

### 1.2 Employee Lifecycle & Workforce Profiles
- Complete CRUD management for **Workers**, **Staff**, and **Officers** (`Table` and responsive `Cards` views).
- Detailed records covering NID, mobile numbers, bank/MFS payment details, addresses, emergency contacts, nominee details, punch card IDs, joining dates, and **auto-compressed profile photos**.
- Slide-over **Global Employee Profile Overlay** accessible from any table or alert.
- Configurable **Departments**, **Designations**, **Shifts & Schedules**, and structured **Salary Grades**.

### 1.3 Attendance, Shift Rosters & Biometric Import
- Interactive monthly attendance calendar supporting `Present (P)`, `Absent (A)`, `Half-Day (H)`, `Weekly Off (W)`, `Leave (L)`, and `Holiday (G)`.
- Custom shift schedules with start/end times, break minutes, grace periods, and night-shift allowance rates.
- **Biometric Punch & Excel/CSV Import**: Natively parses original **ZKTeco USB `1_attlog.dat` / `.txt` / `.log`** punch logs, **AttendGate Daily & ERP Punches CSV** (auto-excluding superseded/ineffective rows), and **ZKBioTime / ZKTime.Net / Excel (`.xlsx`, `.xls`, `.csv`)** exports with automatic late-minute, Holiday OT, and regular OT calculations.

### 1.4 Overtime, Bonus & Monthly Payroll Processing
- Supports both **Fixed OT Rate** and **Basic-Based (`Basic ÷ 208 × 2`)** overtime formulas, plus configurable holiday OT multipliers or fixed holiday rates.
- Flexible payable-days rules (`Fixed 30 Days`, `Calendar Days`, `Working Days`, or `Custom`) and absence deduction options.
- Bulk and per-employee adjustments for extra regular/holiday OT, automatic full-attendance bonuses, festival bonuses, production bonuses, night allowances, and itemized deductions.
- Automated monthly **Salary Sheet** and printable individual **Payslips**.

### 1.5 Reports Workspace & Multi-Sheet Exports
- Compact selector covering **14 specialized reports** across executive summaries, payroll registers, bank/mobile-wallet disbursement sheets, department breakdowns, and compliance audits.
- Consolidated export menu supporting single-sheet **Excel (`.xlsx`)**, **CSV**, **All Reports Multi-Sheet Workbook (`.xlsx`)**, and **PDF / Print**.

### 1.6 User Management, Custom Roles (RBAC) & Security
- **Initial Admin Setup**: Secure first-run claim screen (or optional `ADMIN_PASSCODE` environment override), `scrypt` password hashing, and HMAC-SHA256 bearer tokens stored securely in memory.
- **Custom Roles & 9-Module Permission Matrix**: Built-in (`admin`, `hr`, `accounts`) plus unlimited custom roles with granular `None / View / Manage` access across `dashboard`, `employees`, `attendance`, `overtime`, `bonus`, `payroll`, `reports`, `organization`, and `system`.
- **Department-Level Access Scoping**: Restrict non-admin accounts to specific departments (enforced across server bootstrap, employee endpoints, attendance, adjustments, and reports).
- **User Lifecycle Controls**: KPI summary cards, search/role/status/department filters, one-click Active/Inactive toggle switch, **5-attempt failed-login lockout** (15-minute lock + Admin unlock), and **Force Password Reset** gating workspace access until updated.
- **Active Sessions & Security Audit Trails**: Database-tracked active sessions (`user_sessions`) with browser/OS/IP details, remote **Force Logout**, **Login History**, and **Security Audit Trail**.

### 1.7 Backup, Restore & Custom Data Reset
- Persistent server-side SQLite storage (`data/payroll.db`) configured with `WAL` mode, `busy_timeout = 5000`, and foreign-key enforcement.
- Full database **JSON Backup Export** and **Restore Import**.
- **Custom Data Reset Workbench**: Selectively wipe any combination of modules cleanly to zero records with **automatic pre-reset JSON backup download** before deletion.

---

## 📸 Application Screenshots

Here are actual screenshots of the core modules and management workspaces of the Corporate HR, Attendance & Payroll System:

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

## 2. Project Structure

```text
├── server.ts                  # Express server entry point, RBAC middleware & API routes
├── server/
│   ├── auth.ts                # Password hashing, strength validation, session signing & RBAC helpers
│   ├── db.ts                  # SQLite schema, migrations, roles, users, sessions, audit helpers & queries
│   └── demoEmployeesSeed.ts   # Initial demo workforce seed data (numeric ZKTeco punch IDs 1001–1045)
├── src/
│   ├── App.tsx                # Application shell, forced password reset gate & role-aware navigation
│   ├── index.css              # Tailwind CSS v4 entry & print rules
│   ├── components/            # Feature views, AuthGate, Users/Roles/Sessions console & modals
│   ├── shared/                # Pure TypeScript payroll engine, RBAC permission constants & formatters
│   └── utils/                 # Auth client, ZKTeco/AttendGate/Excel parsers, image compression & exporters
├── assets/screenshots/        # Actual wide-angle module screenshots displayed in README
├── samples/
│   └── 1_attlog.dat           # Sample ZKTeco USB biometric punch log for quick import testing
├── data/                      # SQLite database directory (created automatically at runtime, gitignored)
├── .env.example               # Template for environment variables (no secrets)
├── Dockerfile                 # Node 22 production container with /api/health healthcheck
├── docker-compose.yml         # Docker Compose setup with persistent volume
├── LICENSE                    # Apache License 2.0
└── package.json               # Project metadata, scripts, and dependencies
```

---

## 3. Local Development & Usage Guide

### Prerequisites
- **Node.js `v22.5.0` or higher** *(required for the built-in `node:sqlite` module)*
- **npm** (`v9+`)

### Step-by-Step Local Setup & Usage

1. **Clone the Repository & Install Dependencies**
   ```bash
   git clone https://github.com/tufaful/PayrollMS.git
   cd PayrollMS
   npm install
   ```

2. **Start the Development Server**
   ```bash
   npm run dev
   ```
   The development server starts on **`http://localhost:3000`**. On first launch, `data/payroll.db` is created automatically.

3. **Initial Sign-In & Admin Setup**
   - Open your browser at `http://localhost:3000`.
   - Since no users exist on a fresh database, the system will prompt you to **Create Initial Admin Account** (enter your desired username, display name, and a strong password containing letters and numbers).
   - Once submitted, you are automatically signed in as the primary **Admin** with full access to all modules and settings.

4. **Using the Application (Day-to-Day Workflow)**
   - **Settings Tab**: Go to **Settings** to configure your company name, address, currency (`BDT`, `USD`, etc.), default weekly holidays, overtime rules, shifts, departments, designations, and salary grades.
   - **Employees Tab**: Add employees across Workers, Staff, and Officers divisions, assigning them to departments, shifts, and salary grades.
   - **Attendance Tab**: Record daily attendance, import biometric punch files, or manage shift rosters.
   - **Overtime & Bonus Tabs**: Input extra OT hours, festival/production bonuses, or itemized deductions.
   - **Salary Sheet & Payslips Tab**: Generate monthly payroll calculations and print individual payslips.
   - **Reports Tab**: View and export 14 specialized compliance and financial reports.
   - **Users & Roles Tab** (Admin Only): Create custom roles, configure the 9-module permission matrix, assign department scopes to HR/Accounts users, monitor active login sessions, and review security audit logs.

5. **Building & Running Locally in Production Mode**
   ```bash
   npm run lint
   npm run build
   NODE_ENV=production npm start
   ```

---

## 4. Corporate Production Deployment Guide

### Method A: Docker & Docker Compose Deployment (Recommended)

Docker ensures consistent execution across Linux servers without installing Node.js manually.

1. **Install Docker & Docker Compose** on your Linux server (Ubuntu/Debian/CentOS):
   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-v2
   sudo usermod -aG docker $USER
   ```

2. **Create a `.env` File** in the project root:
   ```env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=generate_a_very_long_random_secret_string_here
   ```

3. **Build and Run the Container**
   ```bash
   docker compose up -d --build
   ```
   The application is now running on **`http://<server-ip>:3000`**. SQLite database records persist safely inside the `payroll_data` Docker volume.

---

### Method B: PM2 & Nginx Reverse Proxy on Linux (On-Premise / VPS)

To run the application natively as a managed background service:

1. **Install Node.js v22+ and PM2**:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   ```

2. **Clone and Build the Project**:
   ```bash
   cd /var/www
   git clone https://github.com/tufaful/PayrollMS.git payroll-ms
   cd payroll-ms
   npm install
   npm run build
   ```

3. **Create the `.env` File**:
   ```bash
   cat << 'EOF' > .env
   NODE_ENV=production
   PORT=3000
   SESSION_SECRET=enter_a_secure_random_hex_string_here
   EOF
   ```

4. **Start with PM2**:
   ```bash
   pm2 start server.ts --interpreter ./node_modules/.bin/tsx --name "corporate-payroll"
   pm2 startup
   pm2 save
   ```

5. **Configure Nginx Reverse Proxy & SSL (`/etc/nginx/sites-available/payroll`)**:
   ```nginx
   server {
       listen 80;
       server_name payroll.yourcompany.com;

       location / {
           proxy_pass http://127.0.0.1:3000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       }
   }
   ```
   Enable the site and obtain an SSL certificate via Certbot:
   ```bash
   sudo ln -s /etc/nginx/sites-available/payroll /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl restart nginx
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d payroll.yourcompany.com
   ```

---

## 5. Security & Environment Configuration (.env)

| Environment Variable | Description | Recommended Production Value |
| :--- | :--- | :--- |
| `PORT` | Server listening port | `3000` |
| `NODE_ENV` | Runtime environment | `production` |
| `SESSION_SECRET` | Secret key for signing session tokens | A long random secret string (mandatory for persistence across restarts) |
| `PAYROLL_DB_PATH` | Custom file path for SQLite database | `data/payroll.db` |
| `ADMIN_PASSCODE` | Optional server-side passcode override for admin | Leave empty on first run to claim initial Admin account via UI |

---

## 6. Database Backup & Maintenance

- **Database File**: `data/payroll.db` (operates in `WAL` mode with `busy_timeout = 5000` for high concurrency).
- **Automated Backup Cron Job**:
  ```bash
  0 2 * * * cp /var/www/payroll-ms/data/payroll.db /var/backups/payroll_$(date +%F).db
  ```
- **Restore**: Easily import full application state via the JSON Backup & Restore interface in the application or API.

---

## 7. Key API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server and SQLite connectivity healthcheck (`200` / `500`) |
| `GET` | `/api/auth/status` | Check whether initial Admin setup is required |
| `POST` | `/api/auth/setup-admin` | Create initial Admin account on fresh install |
| `POST` | `/api/auth/login` | Authenticate user and issue a tracked session token |
| `POST` | `/api/auth/logout` | Revoke the current session |
| `POST` | `/api/auth/change-password` | Update password (rotates session token & clears forced reset) |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/roles`, `/api/roles/:id` | Manage custom roles and the 9-module permission matrix |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/users`, `/api/users/:id` | Manage user accounts, roles, and department scopes |
| `POST` | `/api/users/:id/toggle-status` | Activate or deactivate a user account |
| `POST` | `/api/users/:id/unlock` | Unlock a locked-out user account |
| `POST` | `/api/users/:id/force-password-reset` | Require password change on next sign-in & revoke sessions |
| `POST` | `/api/users/:id/revoke-sessions` | Sign out all active sessions for a user |
| `GET` / `DELETE` | `/api/sessions`, `/api/sessions/:jti` | View all active sessions or remotely sign out a session |
| `GET` | `/api/security/logs` | Retrieve login history and security audit trail |
| `GET` | `/api/bootstrap` | Load settings, master lists, scoped employees, and active month data |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/employees`, `/api/employees/:id` | Department-scoped employee CRUD operations |
| `POST` | `/api/attendance/import-punch` | Import biometric punch summaries with late/OT calculations |
| `PUT` | `/api/settings` | Save company profile, currency, language, and global defaults |
| `PUT` | `/api/month-config` | Update active month holidays, OT rates, and deduction rules |
| `POST` | `/api/month-config/toggle-lock` | Lock or unlock a payroll month with SHA-256 integrity hash |
| `DELETE` | `/api/month-config/selective` | Clear specific records for a single month |
| `GET` / `POST` | `/api/backup`, `/api/restore` | Export or restore full SQLite JSON snapshots |
| `GET` / `POST` | `/api/system/reset-summary`, `/api/system/custom-reset`, `/api/system/reset-all` | Inspect row counts, run selective resets, or reset database |

---

## 8. License

This project is licensed under the **Apache License 2.0** — see the [LICENSE](LICENSE) file for full details.

```text
Copyright 2026 Tufaful Ambia

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0
```
