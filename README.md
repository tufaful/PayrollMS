<div align="center">

# Corporate HR, Attendance & Payroll Management System

[![React 19](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-blue.svg)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF.svg)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-38B2AC.svg)](https://tailwindcss.com/)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-green.svg)](https://nodejs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-node:sqlite-003B57.svg)](https://www.sqlite.org/)
[![Installation Guide](https://img.shields.io/badge/Docs-INSTALL.md-0F766E.svg)](INSTALL.md)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)

A full-stack corporate HR, attendance, and payroll management platform built with React, TypeScript, Express, and native Node.js SQLite. Designed for end-to-end workforce administration—from daily biometric attendance and shift rosters to overtime, bonus distribution, 14-view reporting, multi-sheet Excel exports, and safe modular data management.

[Features](#key-features) · [Quick Start](#installation--deployment) · **[Full Install & Server Guide (`INSTALL.md`)](INSTALL.md)** · [API Endpoints](#key-api-endpoints)

</div>

---

## Key Features

### 1. Executive Dashboard (Daily & Monthly Views)
- **Quick View Switcher**: Toggle seamlessly between **Daily Overview** and **Monthly Payroll** summaries.
- **Daily Attendance Intelligence**: Automatically opens to today (or the latest recorded day in the selected month) with date navigation, daily attendance KPI progress bars, workforce distribution, department & shift breakdowns, and clickable late/absent worker alerts.
- **Monthly Payroll Snapshot**: Consolidated totals for gross salary, overtime pay, bonuses, deductions, and net payable payroll.

### 2. Employee Lifecycle & Workforce Profiles
- Complete CRUD management for **Workers**, **Staff**, and **Officers** (`Table` and responsive `Cards` views).
- Detailed employee records covering NID, mobile numbers, bank/MFS payment details, present & permanent addresses, emergency contacts, nominee details, punch card IDs, joining dates, and profile photos.
- Slide-over **Global Employee Profile Overlay** accessible from any table or alert across the application.
- Configurable **Departments**, **Designations**, **Shifts & Schedules**, and structured **Salary Grades** (basic, house rent, medical, transport, and other allowances).

### 3. Attendance, Shift Rosters & Biometric Import
- Interactive monthly attendance calendar grid supporting `Present (P)`, `Absent (A)`, `Half-Day (H)`, `Weekly Off (W)`, `Leave (L)`, and `Holiday (G)`.
- Custom shift schedules with start/end times, break minutes, late grace periods, and night-shift allowance rates.
- **Biometric Punch & Excel/CSV Import**: Download formatted templates or import daily punch summaries and monthly attendance sheets with automatic late-minute and OT calculations.
- Printable individual **Attendance Job Cards** with custom date range presets.

### 4. Overtime, Bonus & Monthly Payroll Processing
- Supports both **Fixed OT Rate** and **Basic-Based (`Basic ÷ 208 × 2`)** overtime formulas, plus configurable holiday OT multipliers or fixed holiday rates.
- Flexible payable-days rules (`Fixed 30 Days`, `Calendar Days`, `Working Days`, or `Custom`) and basic/gross absence deduction options.
- Bulk and per-employee adjustments for extra regular/holiday OT, automatic full-attendance bonuses, festival bonuses, production bonuses, night allowances, and itemized deductions.
- Automated monthly **Salary Sheet** and printable individual **Payslips** (`Table` & `Cards` views).

### 5. Reports Workspace & Multi-Sheet Exports
- Compact selector covering **14 specialized reports** across executive summaries, payroll registers, bank/mobile-wallet disbursement sheets, department & category breakdowns, overtime analytics, and compliance audits.
- Inline search and collapsible `Staff Category` / `Department` filters.
- Consolidated export menu supporting single-sheet **Excel (`.xlsx`)**, **CSV**, **All Reports Multi-Sheet Workbook (`.xlsx`)**, and **PDF / Print**.

### 6. Organized Settings & Tamper-Evident Month Locking
- Clean separation across 7 dedicated Settings tabs: **Company & Preferences**, **Payroll Defaults**, **Monthly Payroll & Holidays**, **Shifts & Schedules**, **Departments**, **Designations**, and **Salary Structure**.
- Multi-currency support (`BDT`, `USD`, `EUR`, `GBP`, `SAR`, `AED`, `INR`, and custom currency codes/symbols) and full **English / Bengali** bilingual UI.
- **Month Lock & Integrity Verification**: Finalize payroll months with SHA-256 hash verification and audit change logs to detect unauthorized edits.

### 7. Backup, Restore & Custom Data Reset
- Persistent server-side SQLite storage (`data/payroll.db`) with WAL mode enabled.
- Full database **JSON Backup Export** and **Restore Import**.
- **Custom Data Reset Workbench**: Selectively wipe any combination of modules (Attendance & Rosters, OT/Bonus/Deductions, Employees, Organization Structure, Settings, or Audit Logs & Month Configs) cleanly to zero records—scoped to all months or a single month—with **automatic pre-reset JSON backup download** before deletion.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), Lucide React, Motion
- **Spreadsheets**: ExcelJS (`exceljs`) & SheetJS (`xlsx`)
- **Backend**: Node.js (`22.13+`), Express 4, native `node:sqlite` (`DatabaseSync`)
- **Tooling & Dev Server**: Vite 8, `tsx`

---

## Project Structure

```text
├── server.ts                 # Express server entry point & API routes (serves Vite in dev, dist/ in prod)
├── server/
│   ├── db.ts                 # SQLite schema, migrations, seeding, reset & query helpers
│   └── demoEmployeesSeed.ts  # Initial demonstration workforce seed data
├── src/
│   ├── App.tsx               # Main application shell, navigation & global overlay
│   ├── index.css             # Tailwind CSS v4 entry & print rules
│   ├── components/           # Feature views (Dashboard, Employees, Attendance, OT, Bonus, Reports, Settings, Backup)
│   ├── shared/               # Pure TypeScript payroll engine, types & formatters
│   └── utils/                # Excel/CSV parsers, multi-sheet exporters & report formatters
├── data/                     # SQLite database directory (created automatically at runtime)
├── .env.example              # Environment variable template
├── package.json              # Scripts and dependencies
└── tsconfig.json             # TypeScript compiler configuration
```

---

## Installation & Deployment

> [!TIP]
> **Complete Guide Available in [`INSTALL.md`](INSTALL.md)**
> Full verified instructions—including **Node.js `22.13+` prerequisites**, **Linux/Ubuntu VPS setup (PM2 + Nginx + SSL)**, **Docker Compose**, and **troubleshooting**—live in **[INSTALL.md](INSTALL.md)**.

### Quick Start (Local)

Requires **Node.js `v22.13.0+`** (for unflagged `node:sqlite`) and **npm `v9+`**.

```bash
git clone https://github.com/your-username/corporate-hr-payroll-system.git
cd corporate-hr-payroll-system
npm install
npm run dev
```

Open **`http://localhost:3000`** in your browser (`data/payroll.db` is created automatically on first run).

### Choose Your Deployment Guide

| Method | Best For | Documentation |
| :--- | :--- | :--- |
| **Local Node.js** | Development, testing, or local LAN usage (`npm run dev` / `npm run build`) | **[Local Installation](INSTALL.md#1-local-installation-development--production)** |
| **Linux / Ubuntu VPS** | Production hosting with PM2, Nginx reverse proxy, and Let's Encrypt SSL | **[VPS Server Guide](INSTALL.md#2-linux--ubuntu-vps-deployment-pm2--nginx--ssl)** |
| **Docker & Compose** | Isolated container deployment with persistent `payroll_data` volume | **[Docker Guide](INSTALL.md#3-docker-deployment)** |

---

## Key API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/bootstrap` | Loads settings, master lists, employees, and active month data |
| `GET` / `POST` | `/api/employees` | List all employees or create a new employee profile |
| `PUT` / `DELETE` | `/api/employees/:id` | Update or remove an employee record |
| `POST` | `/api/attendance/import-punch` | Import biometric punch summaries with late/OT calculations |
| `PUT` | `/api/settings` | Save company profile, currency, language, and global payroll defaults |
| `PUT` | `/api/month-config` | Update active month holidays, OT rates, and deduction rules |
| `POST` | `/api/month-config/toggle-lock` | Lock or unlock a payroll month with SHA-256 integrity hash |
| `DELETE` | `/api/month-config/selective` | Clear specific records for a single month |
| `GET` | `/api/backup` | Export the entire SQLite database as a JSON snapshot |
| `POST` | `/api/restore` | Restore full application state from a JSON backup |
| `GET` | `/api/system/reset-summary` | Fetch live database row counts and available months for custom reset |
| `POST` | `/api/system/custom-reset` | Wipe selected database modules cleanly to zero records |
| `POST` | `/api/system/reset-all` | Reset database and reload default sample data |

---

## Available Scripts

| Command | Action |
| :--- | :--- |
| `npm run dev` | Start Express + Vite development server on port `3000` |
| `npm start` | Start Express server (`NODE_ENV=production` serves `dist/`) |
| `npm run build` | Build client bundle into `dist/` |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm run clean` | Remove `dist` build artifacts |

---

## License

Copyright (C) 2026 **Tufaful Ambia**

This project is licensed under the **GNU General Public License v3.0** — see the [LICENSE](LICENSE) file for full details.
