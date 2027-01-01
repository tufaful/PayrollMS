<div align="center">

# Corporate HR, Attendance & Payroll Management System

A simple, complete HR, attendance, and payroll software for factories, offices, and multi-department companies. Keep everything in one place—employee records, daily attendance, biometric machine logs, shift rosters, leaves, overtime, bonuses, loans, salary sheets, payslips, Bank & MFS payments, and official Bank Advice letters.

**Two Languages Included:** Switch anytime between **English** and **বাংলা (Bengali)** on every screen, payslip, and report.

[User Guide — English](doc/USER_GUIDE_EN.md) · [ব্যবহারকারীর গাইড — বাংলা](doc/USER_GUIDE_BN.md) · [Setup Guide](doc/INSTALL.md) · [Security Guide](doc/SECURITY.md) · [Screenshots](#2-screenshots)

</div>

---

## Where Should I Start?

- **For Business Owners, HR, Accounts & Supervisors:**
  - **[English User Guide (doc/USER_GUIDE_EN.md)](doc/USER_GUIDE_EN.md)** — Easy step-by-step handbook from day one to monthly closing.
  - **[বাংলা ব্যবহারকারীর গাইড (doc/USER_GUIDE_BN.md)](doc/USER_GUIDE_BN.md)** — সহজ বাংলায় ধাপে ধাপে পুরো ব্যবহার নির্দেশিকা।
- **For Setting Up the Software:** Follow the **[Setup Guide (doc/INSTALL.md)](doc/INSTALL.md)** to run it on your office computer, local network, Docker, or server.
- **For Security & Access Controls:** Review the **[Security Guide (doc/SECURITY.md)](doc/SECURITY.md)** for RBAC, department-scope isolation, 2FA, backups, and production hardening.

---

## Contents

- [1. What This Software Helps You Do](#1-what-this-software-helps-you-do)
  - [Start Clean or Try Ready-Made Demo Data](#start-clean-or-try-ready-made-demo-data)
- [2. Screenshots](#2-screenshots)
- [3. Sample Files Included](#3-sample-files-included)
- [4. Privacy, Team Access & Safety](#4-privacy-team-access--safety)
- [5. Tech Stack & Quality Checks](#5-tech-stack--quality-checks)
- [6. Setup & Help](#6-setup--help)
- [7. License](#7-license)

---

## 1. What This Software Helps You Do

### Start Clean or Try Ready-Made Demo Data
When you install the software, it starts **completely empty** with no fake employees, so your real company records stay clean.

The first time the Administrator logs in, a simple welcome window gives two choices:
1. **Load Demo Data (`demo.db`):** Loads a complete sample company (**Apex Knitwear & Apparel Ltd.**) with **100 employees** (**95 active + 5 separated/inactive** for Full & Final settlement demos) covering **all 9 departments, 20 designations, 12 salary grades, 3 shifts (`Day`, `Evening`, `Night`), 6 payment methods (including custom `Upay Payroll`), 4 roles (including custom `Floor Supervisor`), 3 corporate Bank/MFS accounts**, company logo, Bank Advice signatories, **November 2026 (30 days, locked & fully paid)**, **December 2026 (31 days, open & partially paid with Victory Day Holiday OT)**, and **January 2027 (published 31-day shift roster ready for biometric punch import)**—plus **all 7 leave types (`approved`, `pending`, `rejected`, half-day, maternity, paternity & comp-off)**, **loans (`active`, `paused`, `paid`, including interest-bearing loans)**, **recurring allowances/deductions (`fixed` & `% of Basic`)**, **arrears**, **increments/promotions**, **PF ledger (profit distribution & partial withdrawal)**, **TDS challans**, **2 finalized F&F settlements**, and **10 sample PDF documents spanning all 9 departments**. Zero user login accounts are stored inside `demo.db`.
2. **Skip & Start Fresh:** Starts with zero employees while keeping ready-to-use default departments, shifts, and salary grades so you can enter your own company right away.

> **Change Anytime:** You can load the demo data or clear it back to a fresh start anytime under **Backup & Restore**. Your login accounts and passwords stay safe.

---

### 1.1 Dashboard (Daily & Monthly Overview)
- Switch between **Daily View** (who is present, absent, late, or on leave today) and **Monthly View** (total staff, overtime hours, bonuses, deductions, and total salary to pay).
- View simple charts by department and shift.
- Click any employee's name in an alert or list to open their full profile right away.

### 1.2 Organized Left Menu (18 Modules in 5 Groups) & Smart Filters
- **Overview & Daily:** `Dashboard`, `Employee Management`, `Attendance`, `Leave Management`
- **Time & Shift:** `Shifts & Duty Roster`, `OT Management`
- **Compensation:** `Bonus Management`, `Advance & Loans`, `Increments & Promotions`, `Recurring & Arrears`, `Full & Final Settlement`
- **Payroll & Tax:** `Salary Sheet`, `Salary Slip`, `Salary Disbursement`, `PF & Income Tax`
- **Reports & System:** `Reports`, `Settings`, `Backup & Restore`
- **Unified Multi-Criteria Filters:** Filter employees across modules by search (ID, punch card, name, line, designation), **Department**, **Shift**, **Section / Line**, **Category** (`Worker` / `Staff` / `Officer`), **Designation**, and context-specific **Status / Condition** (e.g., incomplete bank info, OT threshold, Comp-Off balance).

### 1.3 Employees & Personal Documents
- Manage **Workers**, **Staff**, and **Officers** in either a **Table** or **Card** view with easy search and filters.
- Save complete employee details: Employee ID, biometric punch ID, phone, NID, e-TIN, PF member ID, address, emergency contact, nominee, joining date, photo, and **Bank / MFS payment details** (Bank Transfer, bKash, Nagad, Rocket, Cash, or your own custom payment methods). Account numbers can be hidden or shown with one click.
- **Employee Documents:** Upload, preview, and download each employee's documents (such as NID copies, contracts, appointment letters, or certificates) in **PDF, JPG, PNG, or WebP** format (up to **5 MB** per file).
- **Import & Export:** Upload many employees at once using an Excel template (up to **15 MB**), or export your staff list in one click.
- **Company Setup & Smart Grade Sync:** Easily manage **Departments**, **Designations**, **Shifts & Schedules**, and **Salary Grades** (including a one-click preset for standard Bangladesh RMG Gazette 2023 grades) across **9 grouped Settings tabs**. Updating a grade opens a **Sync Salaries Preview** with 3 modes (**Protect Higher Salaries**, **Add Grade Raise Delta**, or **Reset All to Exact Grade**), per-employee checkboxes, and **Custom Pay** indicators on profiles that keep their grade link after increments.
- **Easy Viewing:** Long lists show **25 rows per page** by default (you can switch to `50`, `100`, or `All`). Exports and bulk updates always include every matching employee, not just the page you see.

### 1.4 Daily Attendance, Shifts & Duty Roster, Leaves & Biometric Machines
- Use simple attendance codes: **Present (`P`)**, **Absent (`A`)**, **Half-Day (`H`)**, **Weekly Off (`W`)**, **Paid Leave (`L`)**, and **Government Holiday (`G`)**, along with check-in/out times, late minutes, and overtime hours.
- **Holiday / Weekly Off Duty:** Working on a Weekly Off (`W`) or Government Holiday (`G`) defaults to **Holiday OT** (`Keep as OT`); if compensatory off is preferred for a day, you can manually grant Comp-Off (`+0.5d` or `+1d`) in the attendance cell editor.
- **Standalone Shifts & Duty Roster Module:** Manage **Duty Roster Calendar** (daily shift assignments `D`, `E`, `N`, `OFF` and **Sync from Roster** for Night Allowance without wiping `G` or `L`) and **Shift Definitions** from one place (also linked in **Settings → Shifts & Schedules**).
- **Biometric Machine Upload:** Import punch files directly from **ZKTeco (`1_attlog.dat` / `.txt` / `.log`)**, **AttendGate CSV**, and **Excel / ZKBioTime spreadsheets** (up to **50 MB**, automatically uploaded in **5,000-row batches** with a live progress bar). Night-shift check-ins and check-outs, late minutes, Regular OT, and Holiday OT are calculated automatically. Daily In-Out sheet and bulk OT/bonus adjustment saves support up to **10,000 records** at once.
- **Leave Management:** Create **Custom Leave Types**, set yearly quotas, run **Annual Leave Carry-Forward** (with configurable cap), preview leave days (excluding holidays/weekends), approve/reject requests synced directly to attendance, and adjust **Comp-Off & Credits** (`+ Credit` or `- Deduct`) across **multiple filtered employees at once** with custom per-worker day amounts.

### 1.5 Overtime, Bonuses, Recurring & Arrears, Loans, Increments & Final Settlement
- **Flexible Overtime & Salary Rules:** Choose **Fixed Rate** or **Basic-Based (`Basic ÷ 208 × 2`)** overtime, holiday overtime rules, and monthly payable days (`Fixed 30 Days`, `Calendar Days`, `Working Days`, or `Custom`).
- **Tax, Provident Fund & Late Policy:** Configure monthly **Income Tax (TDS)** slabs, **Provident Fund (PF)** employee and company shares, and **Late Penalty** rules under **Settings → Payroll Defaults** (with an option to apply immediately to the active unlocked month).
- **Standalone Recurring & Arrears Module:** Set up fixed-amount or **`% of Basic`** recurring allowances/deductions across custom month ranges, and record back-dated **Salary Arrears** posted to a chosen payout month.
- **Advances & Loans (EMI):** Record employee advances or loans and let monthly installments deduct automatically from the salary sheet. You can also pause, resume, or log manual repayments.
- **Increments & Promotions:** Record salary increases or promotions today or schedule them for a future date, with safe revert support if entered by mistake. Incremented staff keep their assigned **Salary Grade** link with an inline **Custom Pay** variance marker so future grade syncs protect or build cleanly on top of their raises.
- **Full & Final Settlement (F&F):** Prepare final payout calculations when an employee resigns, retires, or leaves—including pro-rata salary, overtime, **Leave Encashment** (with selectable `/30` or `/26` daily rate divisor), service benefit/gratuity, **PF payout** (with optional **Settle PF Account** toggle), TDS deduction, and **Loan recovery**.
- **Bonuses & Deductions:** Manage Attendance Bonus, Night Allowance, Festival/Production/Other Bonuses, and Other Deductions (with short reason notes) individually or for many filtered employees at once.
- **Salary Sheet & Payslips:** Review the complete monthly **Salary Sheet**, lock the month once approved, and print or save neat PDF **Salary Slips** showing whether each salary is **Paid** or **Unpaid**.

### 1.6 Salary Disbursement & A4 Bank Advice Letters
- Set up your company's own **Payroll Bank & MFS Accounts** and **Bank Advice Signatories** (`Prepared By`, `Checked By`, `Authorized By`) under **Settings → Banking & Payment**.
- Open the dedicated **Salary Disbursement** module (or **Reports → Bank & MFS Disbursement**) to filter salaries by payment method, status, or incomplete account info, download bank-ready **Excel sheets**, print official **A4 Bank Advice Letters (PDF)** with your logo and grand total in words, and mark employees **Paid** or **Unpaid** (with date and reference number—even after the month is locked).

### 1.7 Provident Fund (PF Ledger & Passbooks) & Income Tax (TDS Challans & Certificates)
- Open the dedicated **PF & Income Tax** module with three specialized workspaces:
  - **PF Ledger & Passbooks:** Review payroll-posted and manual/opening entries, run annual **PF Profit / Interest Distribution** (`proportional` or `equal`), record **In-Service Partial PF Withdrawals**, and print **Employee PF Passbooks**.
  - **TDS Treasury Challans:** Record NBR / Treasury tax challans (`Challan No.`, `Deposit Date`, `Bank/Branch`, `Amount`, `Deposited`/`Pending` status) and reconcile them against monthly payroll + F&F TDS collected.
  - **YTD Tax & Certificates:** Filter any date range (`FY Jul–Jun` or `Calendar Year`), spot employees missing an e-TIN, and print official **Certificates of Tax Deduction (TDS)** including deposited treasury challan references.

### 1.8 27 Ready-Made Reports
All **27 reports** are grouped clearly into 4 sections:
- **Payroll & Disbursement (11):** Executive Top Sheet, Monthly Salary, Bank & MFS Disbursement, Disbursement & Unpaid Recon, By Category, By Department, Line/Shift/Grade, Work Location & Manager Costing, Recurring Items & Salary Arrears, Multi-Month Comparison, and Salary History.
- **Attendance, OT & Leave (5):** Attendance Report, Overtime (OT), OT Eligibility / Night & Late Audit, Bonus Report, and Leave Register.
- **Statutory, Tax, PF & Loans (4):** Deduction Report, PF Statement & Ledger *(includes Member PF Passbook viewer)*, TDS & e-TIN Statement *(includes Monthly & YTD + Tax Certificates)*, and Loan & Advance Ledger.
- **HR Lifecycle, Docs & Audit (7):** Increment & Promotion History, Full & Final Settlements, Probation & Contract Tracker, Document & Onboarding Audit, Headcount & Turnover, Compliance Audit, and Employee Directory.

Download any report as **Excel (`.xlsx`)**, **CSV**, or **Print / PDF**, or export **all reports at once** into one multi-sheet Excel workbook. All exported reports, CSVs, and ExcelJS attendance/OT/bonus templates neutralize leading formula characters automatically.

---

## 2. Screenshots

### 1. Executive Dashboard
![Executive Dashboard](assets/screenshots/dashboard.png)

### 2. Employee Directory & Management
![Employee Management](assets/screenshots/employees.png)

### 3. Daily Attendance & Biometric Import
![Attendance Management](assets/screenshots/attendance.png)

### 4. Shifts & Duty Roster Calendar
![Shifts & Duty Roster](assets/screenshots/roster.png)

### 5. Leave Management & Quotas
![Leave Management](assets/screenshots/leaves.png)

### 6. Overtime (OT) Management
![OT Management](assets/screenshots/ot.png)

### 7. Bonus, Allowances & Deductions
![Bonus Management](assets/screenshots/bonus.png)

### 8. Increments & Promotions
![Increments and Promotions](assets/screenshots/increments.png)

### 9. Monthly Salary Sheet
![Salary Sheet](assets/screenshots/salary-sheet.png)

### 10. Salary Slip (Payslip)
![Salary Slip](assets/screenshots/salary-slip.png)

### 11. Salary Disbursement & A4 Bank Advice
![Bank and MFS Disbursement](assets/screenshots/disbursement.png)

### 12. Provident Fund (PF) & Income Tax (TDS)
![PF Ledger and Income Tax](assets/screenshots/pf-tax.png)

### 13. Reports & Multi-Format Exports
![Reports Workspace](assets/screenshots/reports.png)

### 14. System Settings & Preferences
![Settings View](assets/screenshots/settings.png)

### 15. Salary Structure & Gazette Grades
![Salary Grades and Smart Sync](assets/screenshots/settings-grades.png)

### 16. Banking, Payment Methods & Company Accounts
![Banking and Payment Settings](assets/screenshots/settings-banking.png)

### 17. Users, Roles & Security Console
![Users Roles and Security](assets/screenshots/settings-users.png)

### 18. Backup, Restore & Data Reset
![Backup & Restore](assets/screenshots/backup.png)

---

## 3. Sample Files Included

Inside the `samples/` folder, synchronized ready-to-use files let you test every module safely (regenerate both together anytime with `npx tsx scripts/generateDemoDb.ts`):
- **`samples/1_attlog.dat`** — Full-company ZKTeco biometric attendance log (**4,663 lines, ~161 KB**) strictly covering **January 2027 (`2027-01-01` to `2027-01-31`)** for all **95 active employees** across all **9 departments, 20 designations, and 3 shifts (`D`, `E`, `N`)**, including late arrivals, Regular OT, weekend OT, overnight night-shift cross-day pairing, half-days, absences, and 35 single-punch review cases (`0` unmatched IDs, `0` other-month rows).
- **`samples/apex_knitwear_logo.png`** — Sample company logo (~46 KB) used for the **Apex Knitwear & Apparel Ltd.** demo dataset.
- **`samples/demo.db`** — Complete 100-employee multi-month showcase database (~2.7 MB) loaded by **Load Demo Data (`demo.db`)** — includes **95 active + 5 separated** employees, all 9 departments/20 designations/12 grades, November 2026 (locked & paid), December 2026 (31 days, open & partially paid), January 2027 published shift roster (empty attendance ready for `samples/1_attlog.dat` import), 10 PDF documents across all 9 departments, interest-bearing loans, PF/TDS, and F&F settlements. Override path via `DEMO_DB_PATH` in `.env` if needed.

---

## 4. Privacy, Team Access & Safety

- **Users, Roles & Security Console (3 Sub-Tabs):**
  - **Users Directory:** Live KPI cards (`Total`, `Active`, `2FA Protected`, `Action Needed`, `Configured Roles`), multi-filter directory, CSV export, quick **Unlock** for locked accounts, strong random 12-character password generator, and a unified **Manage** panel for profile, department scope, password reset, 2FA reset, and active sessions.
  - **Roles & Permissions (15-Module Grouped Matrix):** Start with **Admin**, **HR**, and **Accounts**, or create/clone custom roles with `None`, `View`, or `Manage` permissions across **15 modules** in 3 groups:
    - *Workforce & Operations (6):* `Dashboard` *(view only)*, `Employees`, `Attendance & Roster`, `Leave Management`, `Overtime (OT)`, `Organization & Shifts`
    - *Payroll & Finance (6):* `Payroll, Banking & Salary`, `Bonus & Deductions`, `Advance & Loan EMI`, `Increments & Promotions`, `Full & Final Settlement`, `Reports & Export`
    - *System & Governance (3):* `System Settings & Policies`, `Users, Roles & Security`, `Backup & Data Reset`
  - **Strict Department Scope & Automatic Privacy:** Restrict any user to specific departments. Department-scoped users cannot change global month rules, run selective month cleanup (`DELETE /api/month-config/selective`), toggle month lock, edit company-wide settings, language defaults, payment methods, company accounts, Bank Advice signatories, shared shift definitions, or run backup, restore, reset, or onboarding actions. Unassigned-department rows in recurring items, arrears, PF ledger, and leave credits are hidden from scoped accounts, and sensitive details (phone, NID, e-TIN, bank numbers, salary) are redacted automatically when their role lacks access.
  - **Sessions & Logs:** Configure the **Global Auto-Logout on Inactivity Policy** (`5 / 10 / 15 / 30 / 60` minutes or disabled, default `15 minutes`, with a **60-second warning**), monitor and **Force Logout** active sessions remotely, and inspect/export **Login History** and **Security Audit Trail** (latest 500 shown, 5,000 retained).
- **Hardened Sessions, 2FA & Rate Limiting:** Refreshing the page keeps you logged in securely (`HttpOnly` signed cookies with strict integer/finite claim validation, Origin/Host & `X-Requested-With` CSRF checks, production CSP/security headers, stream-safe document downloads, and safe localized error messages). Any user can enable authenticator 2FA with **8 one-time recovery codes (`XXXX-XXXX`)**. Five failed attempts lock an account for 15 minutes (with neutral `401` responses on password-reset 2FA verification to avoid revealing valid usernames), and repeated invalid password or 2FA challenge submissions are rate-limited (`429`).
- **Password Check Before Important Actions:** Locking or unlocking a month, paying salaries, printing Bank Advice letters, managing users or roles, taking backups, restoring data, resetting data, or loading demo data asks you to confirm your password (and 2FA code if enabled).
- **Safe Backups With Documents Included:** All company data stays saved safely on your server or host computer. Download a **`.db`** or **`.json`** backup anytime—**both include all uploaded employee documents**—and restore them either completely (`Full Replace`) or by merging (`Replace & Merge`), up to **100 MB** for `.db` and **50 MB** for `.json`. Restores preserve loan interest fields, remap salary arrear increment links across full and merge modes, and remain compatible with legacy `.db` audit-log schemas.
- **Automatic Live Updates:** When several people work at the same time, updates appear automatically on everyone's screen every 15 seconds.

See **[doc/SECURITY.md](doc/SECURITY.md)** for complete security architecture and production hardening details.

---

## 5. Tech Stack & Quality Checks

- **Runtime & Backend:** Node.js `22.18+` recommended (`22.5+` minimum with `tsx`), Express `4`, built-in `node:sqlite` (tuned WAL mode, 64 MB cache, memory-mapped I/O, 13 composite indexes, streaming SHA-256 cached integrity hash, domain-scoped delta sync, modular DB layer split into `workforceAndPayroll.ts`, `payrollQueries.ts`, and `dashboardAndSnapshots.ts`, and parameterized indexed queries built to scale smoothly to **5,000+ employees**)
- **Frontend:** React `19`, TypeScript, Vite `8`, Tailwind CSS `4`, Lucide Icons, `exceljs` (dynamic browser-only import/export), lazy-loaded sub-tabs & modals across `SettingsView`, `AttendanceView`, and `ReportsView`
- **Verification & Dependencies:**
  - `npm test` — Runs the automated payroll, auth, spreadsheet, and RBAC/security test suites (**55/55 passing across 10 suites**)
  - `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
  - `npm run build` — Builds the production frontend bundle (`dist/`)
  - `npm audit --omit=dev` — Audited with committed `package-lock.json` (**0 vulnerabilities**)

---

## 6. Setup & Help

For installation on a home/office computer, company network, Docker, or server (requires **Node.js `22.18+`** recommended, `22.5+` with `tsx`, or **Docker**):

👉 **[Read the Setup Guide (doc/INSTALL.md)](doc/INSTALL.md)**  
👉 **[Read the English User Guide (doc/USER_GUIDE_EN.md)](doc/USER_GUIDE_EN.md)**  
👉 **[বাংলা ব্যবহারকারীর গাইড পড়ুন (doc/USER_GUIDE_BN.md)](doc/USER_GUIDE_BN.md)**  
👉 **[Read the Security Guide (doc/SECURITY.md)](doc/SECURITY.md)**

---

## 7. License

This project is licensed under the **GNU General Public License v3.0 (GPLv3)** — see the [LICENSE](LICENSE) file for details.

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
