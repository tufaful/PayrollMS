<div align="center">

# Corporate HR, Attendance & Payroll Management System

A complete, ready-to-use HR, attendance, and payroll management platform designed for factories, corporate offices, and multi-department organizations. Manage the entire employee lifecycle in one place—from biometric punch imports and shift rostering to overtime, bonuses, monthly salary sheets, Bank & MFS salary disbursement, official Bank Advice letters, and role-based team access.

**Bilingual Workspace:** Switch seamlessly between **English** and **বাংলা (Bengali)** across screens, payslips, and reports.

[User Guide — English](doc/USER_GUIDE_EN.md) · [ব্যবহারকারীর গাইড — বাংলা](doc/USER_GUIDE_BN.md) · [Installation Guide](doc/INSTALL.md) · [Screenshots](#2-application-screenshots)

</div>

---

## Documentation Quick Links

- **For Operators, HR & Accounts Teams (User Handbooks):**
  - **[Complete User Handbook — English Edition (doc/USER_GUIDE_EN.md)](doc/USER_GUIDE_EN.md)** *(A-to-Z step-by-step book with chapter directory)*
  - **[ব্যবহারকারীর পূর্ণাঙ্গ গাইড — বাংলা সংস্করণ (doc/USER_GUIDE_BN.md)](doc/USER_GUIDE_BN.md)** *(সহজ বাংলায় অধ্যায়ভিত্তিক এ-টু-জেড বই)*
- **For Administrators & IT Setup:** Follow the **[Installation & Deployment Guide (doc/INSTALL.md)](doc/INSTALL.md)** for local setup, Office LAN access, Docker, or Linux server deployment.

---

## Table of Contents

- [1. What You Can Do With This Software](#1-what-you-can-do-with-this-software)
  - [Clean Installation & Instant Demo Showcase (`demo.db`)](#clean-installation--instant-demo-showcase-demodb)
- [2. Application Screenshots](#2-application-screenshots)
- [3. Included Sample Files](#3-included-sample-files)
- [4. Security, Access Control & Data Safety](#4-security-access-control--data-safety)
- [5. Installation & Support](#5-installation--support)
- [6. License](#6-license)

---

## 1. What You Can Do With This Software

### Clean Installation & Instant Demo Showcase (`demo.db`)
The software starts cleanly with **zero pre-filled sample employees** so your real production workspace is never mixed with test records.
When an Administrator signs in for the first time, a **Clean Installation Setup** pop-up offers two choices:
1. **Load Demo Showcase (`demo.db`):** Instantly loads a realistic 100-employee garment/corporate demonstration dataset—including company branding and logo, Bank Advice signatories, 3 company Bank/MFS payroll accounts, custom payment methods, a custom role, a completed & locked month (November 2026 — 100% Paid), and an active month (December 2026 — partial Paid).
2. **Skip & Start Fresh Clean:** Begin immediately with an empty employee roster while keeping ready-to-use default departments, salary grades, shifts, and payroll settings.

> **Switch Anytime:** You can load `demo.db` or clear everything back cleanly via **Reset to Clean Defaults** anytime under **Backup & Restore**—without affecting user login accounts.

---

### 1.1 Executive Dashboard
- Switch instantly between **Daily Overview** and **Monthly Payroll** views.
- Monitor active headcount, daily presence/absence/late rates, net payroll totals, overtime costs, department breakdowns, and attendance alerts at a glance.
- Click any alert or employee row to open the full **Employee Profile Overlay** immediately.

### 1.2 Employee Directory & Master Setup
- Manage **Workers**, **Staff**, and **Officers** in either a structured **Table** or **Card** layout with quick department, category, and status filters.
- Maintain complete records: Employee ID, biometric punch card ID, NID, contact details, address, emergency contact, nominee info, joining date, profile photo, and structured **Bank / MFS payment details** (Bank Transfer, bKash, Nagad, Rocket, Cash in Hand, or custom methods) with privacy masking toggles.
- Import entire staff rosters via **Excel/CSV templates** or export clean directories in one click.
- Configure **Departments**, **Designations**, **Shifts & Schedules**, and **Salary Grades** (including one-click restoration of standard Gazette 2023 RMG wage structures).
- **Fast Paginated Data Tables:** All major tables (Employees, Attendance, In-Out, Roster, Staff Attendance, OT, Bonuses, Salary Sheet, Payslips, Reports, and Disbursement) smoothly display **25 rows per page** by default (`25 / 50 / 100 / All` options) while preserving full-dataset Excel/CSV/PDF exports and bulk actions.

### 1.3 Daily Attendance, Shift Rosters & Biometric Imports
- Track daily status codes: **Present (`P`)**, **Absent (`A`)**, **Half-Day (`H`)**, **Weekly Off (`W`)**, **Paid Leave (`L`)**, and **Government Holiday (`G`)**, along with check-in/out times, late minutes, early-out tracking, and overtime hours.
- **Overnight / Night Shifts:** Configure cross-day night shifts with automatic night-shift allowance synchronization from the **Shift Roster**. *(Syncing weekly off-days preserves existing `G` holidays and `L` approved leaves.)*
- **Direct Biometric Machine Support:** Import USB punch logs directly from **ZKTeco (`1_attlog.dat` / `.txt` / `.log`)**, **AttendGate Daily/ERP CSV**, and **Excel/ZKBioTime spreadsheets (`.xlsx`, `.xls`, `.csv`)**—automatically pairing overnight check-ins/outs and calculating late minutes, regular OT, and holiday OT.

### 1.4 Overtime, Bonuses, Salary Sheet & Payslips
- **Flexible OT & Payable-Day Rules:** Choose **Fixed OT Rate** or **Basic-Based (`Basic ÷ 208 × 2`)** formulas, holiday OT rules, and `Fixed 30 Days`, `Calendar Days`, `Working Days`, or `Custom` payable-day policies.
- **Bulk & Individual Adjustments:** Add extra regular/holiday OT hours, automated or overridden **Attendance Bonuses**, **Festival/Production Bonuses**, **Night Allowances**, and itemized **Other Deductions** (with reason notes).
- **Salary Sheet & Printable Payslips:** Review the full monthly **Salary Sheet**, lock finalized months to prevent accidental edits, and print or save PDF **Salary Slips** showing each employee's itemized earnings, deductions, and live **Paid / Unpaid** disbursement status.

### 1.5 Banking, MFS Disbursement & Bank Advice Letters
- Configure custom payment channels and manage your company's **Payroll Bank & MFS Source Accounts** under **Settings → Banking & Payment**, along with **Bank Advice Signatories** (`Prepared By`, `Checked By`, `Authorized By`).
- Open **Reports → Bank & MFS Disbursement** to filter salaries by payment channel or status, generate ready-to-print **A4 Bank Advice Letters (PDF)** with your logo and grand total in words, export clean **Bank/MFS Excel sheets**, and mark salaries **Paid / Unpaid** (with payment date, source account, and transaction reference—even after a payroll month is locked).

### 1.6 Reports & Multi-Sheet Exports
- Access **14 specialized reports**, including Executive Top Sheet, Monthly Salary Register, Category/Department/Line/Shift/Grade breakdowns, Attendance/OT/Bonus/Deduction reports, Compliance Audit (underage, missing NID/nominee, excessive OT alerts), Multi-Month Comparison, and Employee Salary History.
- Export single reports as **Excel (`.xlsx`)**, **CSV**, or **PDF**, or download an **All-Reports Multi-Sheet Workbook (`.xlsx`)** in one click.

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

### 9. Bank & MFS Disbursement & Bank Advice
![Bank and MFS Disbursement](assets/screenshots/disbursement.png)

### 10. System Settings & Configuration
![Settings View](assets/screenshots/settings.png)

### 11. Banking, Custom Payment Methods & Company Accounts
![Banking and Payment Settings](assets/screenshots/settings-banking.png)

### 12. Backup, Restore & Data Reset
![Backup & Restore](assets/screenshots/backup.png)

---

## 3. Included Sample Files

Ready-to-use files in `samples/` let you explore and test the platform safely:
- **`samples/demo.db`** — Standalone 100-employee multi-month showcase database loaded via the **Clean Install** pop-up or **Backup & Restore → Load Demo Showcase (`demo.db`)**.
- **`samples/1_attlog.dat`** — Sample ZKTeco biometric USB punch log for testing attendance imports.

---

## 4. Security, Access Control & Data Safety

- **Role-Based Team Access (RBAC):** Start with built-in **Admin**, **HR**, and **Accounts** roles or create unlimited custom roles with `None / View / Manage` permissions across 9 modules—plus optional **Department Scoping** so supervisors only access their assigned floors/departments.
- **Optional Two-Factor Authentication (2FA):** Any Admin or staff account can enable TOTP authenticator 2FA via QR code (`Account Security` modal) with **8 single-use backup recovery codes** (`XXXX-XXXX`), plus Admin-assisted **Reset 2FA** in the Users Directory if a device is lost.
- **Admin-Configurable Idle Auto-Logout:** Configure inactivity timeouts (`Disabled` or `5 / 10 / 15 / 30 / 60` minutes; default `15` minutes) under **Settings → Company & Preferences**, with a **60-second countdown warning** before signing inactive operators out automatically.
- **Sensitive Action Re-Authentication:** High-risk actions—locking/unlocking payroll months, Bank & MFS disbursements and Bank Advice generation, creating/modifying users, roles, or 2FA resets, and database backups, restores, or factory/custom resets—require confirming your current password (and 2FA code if enabled), with fresh single-use enforcement for destructive restore/reset operations.
- **Account & Session Controls:** Includes strong password rules, automatic failed-login/2FA lockout protection, remote active-session management, forced password resets, and a complete **Login History & Security Audit Log** (covering sign-ins, 2FA events, idle logouts, and re-authentication checks).
- **Safe Server-Side Storage & Backups:** All records are stored persistently on the server rather than temporary browser storage. Download full **`.db`** snapshots or portable **`.json`** backups anytime, restore in **Full Replace** or **Replace & Merge** mode, or use **Custom Data Reset** (which automatically downloads a verified `.db` backup before clearing selected data).
- **Multi-User Live Sync:** Multiple operators working at the same time automatically receive updates every 15 seconds without manual page refreshes.

---

## 5. Installation & Support

Requires **Node.js `22.5+`** (or **Docker**) on a host with persistent disk storage.

👉 **[Follow the Complete Installation & Deployment Guide (doc/INSTALL.md)](doc/INSTALL.md)**  
👉 **[Read the English User Handbook (doc/USER_GUIDE_EN.md)](doc/USER_GUIDE_EN.md)**  
👉 **[বাংলা ব্যবহারকারীর বই পড়ুন (doc/USER_GUIDE_BN.md)](doc/USER_GUIDE_BN.md)**

---

## 6. License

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
