<div align="center">

# Corporate HR, Attendance & Payroll Management System

[![React 19](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF.svg)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-38B2AC.svg)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-22.5%2B-green.svg)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-node:sqlite-003B57.svg)](https://www.sqlite.org/)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![GitHub Repo](https://img.shields.io/badge/GitHub-tufaful%2FPayrollMS-informational?logo=github)](https://github.com/tufaful/PayrollMS)

An enterprise full-stack HR, attendance, and payroll management platform built with React, TypeScript, Express, and native Node.js SQLite. Engineered for end-to-end workforce operations—from biometric punch ingestion (ZKTeco USB `attlog.dat`, AttendGate, and Excel/CSV) and shift rostering to automated overtime, bonus distribution, 14-view compliance reporting, multi-sheet Excel exports, and granular Role-Based Access Control (RBAC).

</div>

---

## Table of Contents

- [1. Core Capabilities](#1-core-capabilities)
- [2. Application Screenshots](#2-application-screenshots)
- [3. Project Architecture & Structure](#3-project-architecture--structure)
- [4. Installation & Deployment](#4-installation--deployment)
- [5. Database Backup, Restore & Maintenance](#5-database-backup-restore--maintenance)
- [6. API Reference](#6-api-reference)
- [7. License](#7-license)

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
- **Dual-Format Snapshots (`.db` & `.json`):** Export live WAL-safe SQLite database snapshots (`.db`) via `node:sqlite` `backup()` or portable JSON backups (`.json`).
- **Dual-Mode Payroll Recovery:** Restore either `.db` or `.json` backups in **Full Replace** or **Replace & Merge** mode (updating matching records while keeping newer data). Uploaded `.db` files undergo header, `PRAGMA integrity_check`, and schema validation, and restores update payroll/organizational records only—preserving current user accounts, roles, and active sessions.
- **Selective Data Reset:** Custom Data Reset Workbench lets admins wipe chosen modules (optionally scoped to a single month) while automatically downloading a verified `.db` backup before deleting any records.
- **Multi-User Live Sync:** Connected clients automatically poll `/api/sync/revision` every 15 seconds (and on tab focus) to stay synchronized across concurrent users.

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
│   └── db.ts                  # SQLite schema, migrations, .db/.json backup-restore engine, RBAC & audit queries
├── src/
│   ├── App.tsx                # Application shell, forced password reset gate, live sync & role-aware navigation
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
├── INSTALL.md                 # Complete local & production installation guide
├── LICENSE                    # GNU General Public License v3.0
└── package.json               # Project metadata, scripts, and dependencies
```

---

## 4. Installation & Deployment

All local development setup, environment configuration (`.env`), and production deployment guides—including **Docker & Docker Compose**, **Linux VPS (PM2 + Nginx + TLS)**, **On-Premise / Office LAN**, and **Managed PaaS**—have been moved to the dedicated installation guide:

👉 **[Read the Complete Installation & Deployment Guide (INSTALL.md)](INSTALL.md)**

---

## 5. Database Backup, Restore & Maintenance

- **Storage Engine:** Server-side SQLite (`data/payroll.db`) configured with `PRAGMA journal_mode = WAL`, `busy_timeout = 5000`, and `foreign_keys = ON`. Auxiliary `.db-wal` and `.db-shm` files are normal during runtime.
- **Application-Level Backup & Restore:** Download live **SQLite (`.db`)** snapshots or portable **JSON (`.json`)** backups from the **Backup & Restore** tab. Restoring supports both `.db` and `.json` files with selectable **Full Replace** or **Replace & Merge** modes, while keeping current user accounts, passwords, roles, and sessions intact.
- **Pre-Reset Safety Snapshot:** Running Custom Data Reset automatically downloads and verifies a full **`.db`** snapshot before clearing selected records.
- **Automated Server Backups:** For WAL-safe scheduled `sqlite3 .backup` cron instructions, see [INSTALL.md](INSTALL.md#5-automated-database-backups-wal-safe).

---

## 6. API Reference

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
| `GET` | `/api/sync/revision` | Poll lightweight data revision counter for multi-user auto-sync |
| `GET` | `/api/bootstrap` | Load settings, master lists, scoped employees, and active month data |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/employees`, `/api/employees/:id` | Department-scoped employee CRUD operations |
| `POST` | `/api/attendance/import-punch` | Ingest parsed biometric punch summaries with late/OT calculations |
| `PUT` | `/api/settings` | Update organization profile, currency, language, and global defaults |
| `PUT` | `/api/month-config` | Update active month holidays, OT rates, and deduction rules |
| `POST` | `/api/month-config/toggle-lock` | Lock or unlock a payroll month with a SHA-256 integrity hash |
| `DELETE` | `/api/month-config/selective` | Selectively clear attendance, adjustments, or config for one month |
| `GET` / `POST` | `/api/backup/db`, `/api/restore/db` | Export WAL-safe SQLite (`.db`) snapshot or restore with `?mode=replace\|merge` |
| `GET` / `POST` | `/api/backup`, `/api/restore` | Export or restore JSON snapshots (supports `replace` and `merge` modes) |
| `GET` / `POST` | `/api/system/reset-summary`, `/api/system/custom-reset`, `/api/system/reset-all` | Inspect row counts, run selective module resets, or reset the database |

---

## 7. License

This project is licensed under the **GNU General Public License v3.0 (GPLv3)** — see the [LICENSE](LICENSE) file for the full license text.

```text
Copyright (C) 2026 Tufaful Ambia

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.
```
