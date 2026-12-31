<div align="center">

# Corporate HR, Attendance & Payroll Management System

A simple, complete HR, attendance, and payroll software for factories, offices, and multi-department companies. Keep everything in one place—employee records, daily attendance, biometric machine logs, shift rosters, leaves, overtime, bonuses, loans, salary sheets, payslips, Bank & MFS payments, and official Bank Advice letters.

**Two Languages Included:** Switch anytime between **English** and **বাংলা (Bengali)** on every screen, payslip, and report.

[User Guide — English](doc/USER_GUIDE_EN.md) · [ব্যবহারকারীর গাইড — বাংলা](doc/USER_GUIDE_BN.md) · [Setup Guide](doc/INSTALL.md) · [Screenshots](#2-application-screenshots)

</div>

---

## Where Should I Start?

- **For Business Owners, HR, Accounts & Supervisors:**
  - **[English User Guide (doc/USER_GUIDE_EN.md)](doc/USER_GUIDE_EN.md)** — Easy step-by-step handbook from day one to monthly closing.
  - **[বাংলা ব্যবহারকারীর গাইড (doc/USER_GUIDE_BN.md)](doc/USER_GUIDE_BN.md)** — সহজ বাংলায় ধাপে ধাপে পুরো ব্যবহার নির্দেশিকা।
- **For Setting Up the Software:** Follow the **[Setup Guide (doc/INSTALL.md)](doc/INSTALL.md)** to run it on your office computer, local network, or server.

---

## Contents

- [1. What This Software Helps You Do](#1-what-this-software-helps-you-do)
  - [Start Clean or Try Ready-Made Demo Data](#start-clean-or-try-ready-made-demo-data)
- [2. Screenshots](#2-screenshots)
- [3. Sample Files Included](#3-sample-files-included)
- [4. Privacy, Team Access & Safety](#4-privacy-team-access--safety)
- [5. Setup & Help](#5-setup--help)
- [6. License](#6-license)

---

## 1. What This Software Helps You Do

### Start Clean or Try Ready-Made Demo Data
When you install the software, it starts **completely empty** with no fake employees, so your real company records stay clean.

The first time the Administrator logs in, a simple welcome window gives two choices:
1. **Load Demo Data (`demo.db`):** Loads a ready-made sample company (**Apex Knitwear & Apparel Ltd.**) with **100 sample employees**, a company logo, 3 company Bank/MFS accounts, Bank Advice signatories, custom payment method & role, two full months of payroll (**November 2026 — locked & fully paid**, **December 2026 — open & partially paid**), plus sample **leaves, loans with monthly installments, recurring allowances/deductions, arrears, increments/promotions, Provident Fund records, Full & Final settlements, and 6 sample PDF documents**. This is ideal for exploring the software or training staff.
2. **Skip & Start Fresh:** Starts with zero employees while keeping ready-to-use default departments, shifts, and salary grades so you can enter your own company right away.

> **Change Anytime:** You can load the demo data or clear it back to a fresh start anytime under **Backup & Restore**. Your login accounts and passwords stay safe.

---

### 1.1 Dashboard (Daily & Monthly Overview)
- Switch between **Daily View** (who is present, absent, late, or on leave today) and **Monthly View** (total staff, overtime hours, bonuses, deductions, and total salary to pay).
- View simple charts by department and shift.
- Click any employee's name in an alert or list to open their full profile right away.

### 1.2 Employees & Personal Documents
- Manage **Workers**, **Staff**, and **Officers** in either a **Table** or **Card** view with easy search and filters.
- Save complete employee details: Employee ID, biometric punch ID, phone, NID, e-TIN, PF member ID, address, emergency contact, nominee, joining date, photo, and **Bank / MFS payment details** (Bank Transfer, bKash, Nagad, Rocket, Cash, or your own custom payment methods). Account numbers can be hidden or shown with one click.
- **Employee Documents:** Upload, preview, and download each employee's documents (such as NID copies, contracts, appointment letters, or certificates) in **PDF, JPG, PNG, or WebP** format (up to **5 MB** per file).
- **Import & Export:** Upload many employees at once using an Excel template, or export your staff list in one click.
- **Company Setup:** Easily manage **Departments**, **Designations**, **Shifts & Schedules**, and **Salary Grades** (including a one-click button for standard Bangladesh RMG Gazette 2023 salary grades).
- **Easy Viewing:** Long lists show **25 rows per page** by default (you can switch to `50`, `100`, or `All`). Exports and bulk updates always include every matching employee, not just the page you see.

### 1.3 Daily Attendance, Shift Rosters, Leaves & Biometric Machines
- Use simple attendance codes: **Present (`P`)**, **Absent (`A`)**, **Half-Day (`H`)**, **Weekly Off (`W`)**, **Paid Leave (`L`)**, and **Government Holiday (`G`)**, along with check-in/out times, late minutes, and overtime hours.
- **Night Shifts:** Support overnight shifts and automatically calculate night-shift allowances from the **Shift Roster**. Updating weekly off-days keeps existing holidays (`G`) and approved leaves (`L`) safe.
- **Biometric Machine Upload:** Import punch files directly from **ZKTeco (`1_attlog.dat` / `.txt` / `.log`)**, **AttendGate CSV**, and **Excel / ZKBioTime spreadsheets**. Night-shift check-ins and check-outs, late minutes, and overtime are calculated for you automatically.
- **Leave Management:** Create custom leave types, set yearly leave quotas and opening balances, preview leave days (excluding holidays/weekends), and approve or reject requests synced directly with attendance.

### 1.4 Overtime, Bonuses, Loans, Increments, Tax/PF & Final Settlement
- **Flexible Overtime & Salary Rules:** Choose **Fixed Rate** or **Basic-Based (`Basic ÷ 208 × 2`)** overtime, holiday overtime rules, and how monthly payable days are counted (`Fixed 30 Days`, `Calendar Days`, `Working Days`, or `Custom`).
- **Tax, Provident Fund & Late Policy:** Turn on and adjust monthly **Income Tax (TDS)** slabs, **Provident Fund (PF)** employee and company shares (with a full ledger), **Late Penalty** rules, and **Recurring Allowances / Deductions** for specific month ranges.
- **Advances & Loans (EMI):** Record employee advances or loans and let monthly installments deduct automatically from the salary sheet. You can also pause, resume, or log manual repayments.
- **Increments, Promotions & Arrears:** Record salary increases or promotions today or schedule them for a future date. Calculate and add back-dated **Salary Arrears** when needed.
- **Full & Final Settlement (F&F):** Prepare final payout calculations when an employee resigns, retires, or leaves—including unpaid salary, leave encashment, notice pay, gratuity, loan recovery, and PF payout.
- **Bonuses & Deductions:** Manage Attendance Bonus, Night Allowance, Festival/Production/Other Bonuses, and Other Deductions (with short reason notes) individually or for many employees at once.
- **Salary Sheet & Payslips:** Review the complete monthly **Salary Sheet**, lock the month once approved, and print or save neat PDF **Salary Slips** showing whether each salary is **Paid** or **Unpaid**.

### 1.5 Bank & MFS Salary Payments & Bank Advice Letters
- Set up your company's own **Payroll Bank & MFS Accounts** and **Bank Advice Signatories** (`Prepared By`, `Checked By`, `Authorized By`) under **Settings → Banking & Payment**.
- Open **Reports → Bank & MFS Disbursement** to filter salaries by payment method or payment status, download bank-ready **Excel sheets**, print official **A4 Bank Advice Letters (PDF)** with your logo and grand total in words, and mark employees **Paid** or **Unpaid** (with date and reference number—even after the month is locked).

### 1.6 27 Ready-Made Reports
All **27 reports** are grouped clearly into 4 sections:
- **Payroll (11):** Executive Top Sheet, Monthly Salary, Bank & MFS Disbursement, Paid & Unpaid Check, By Category, By Department, Line/Shift/Grade, Location & Manager Costing, Recurring Items & Arrears, Multi-Month Comparison, and Employee Salary History.
- **Attendance & Leave (5):** Attendance Report, Overtime (OT), OT Eligibility / Night & Late Summary, Bonus Report, and Leave Register.
- **Tax, PF & Deductions (4):** Deduction Report, Provident Fund Ledger, TDS & e-TIN Statement, and Loan & Advance Ledger.
- **HR, Documents & Checks (7):** Increment & Promotion History, Full & Final Settlements, Probation & Contract Tracker, Missing Documents & Profile Check, Joiners/Leavers & Turnover, Compliance Check, and Employee Directory.

Download any report as **Excel (`.xlsx`)**, **CSV**, or **Print / PDF**, or export **all reports at once** into one multi-sheet Excel file.

---

## 2. Screenshots

### 1. Dashboard
![Executive Dashboard](assets/screenshots/dashboard.png)

### 2. Employee Management
![Employee Management](assets/screenshots/employees.png)

### 3. Daily Attendance & Biometric Import
![Attendance Management](assets/screenshots/attendance.png)

### 4. Overtime (OT) Management
![OT Management](assets/screenshots/ot.png)

### 5. Bonus & Allowances
![Bonus Management](assets/screenshots/bonus.png)

### 6. Monthly Salary Sheet
![Salary Sheet](assets/screenshots/salary-sheet.png)

### 7. Salary Slip (Payslip)
![Salary Slip](assets/screenshots/salary-slip.png)

### 8. Reports & Exports
![Reports Workspace](assets/screenshots/reports.png)

### 9. Bank & MFS Disbursement & Bank Advice
![Bank and MFS Disbursement](assets/screenshots/disbursement.png)

### 10. System Settings
![Settings View](assets/screenshots/settings.png)

### 11. Banking, Payment Methods & Company Accounts
![Banking and Payment Settings](assets/screenshots/settings-banking.png)

### 12. Backup, Restore & Data Reset
![Backup & Restore](assets/screenshots/backup.png)

---

## 3. Sample Files Included

Inside the `samples/` folder, two ready-to-use files help you test everything safely:
- **`samples/demo.db`** — Full 100-employee sample company loaded automatically when you click **Load Demo Data (`demo.db`)**.
- **`samples/1_attlog.dat`** — Sample ZKTeco biometric attendance file for practicing punch uploads.

---

## 4. Privacy, Team Access & Safety

- **Team Roles & Permissions:** Start with **Admin**, **HR**, and **Accounts**, or create custom roles with `No Access`, `View Only`, or `Full Manage` permissions across **15 sections** (`Dashboard`, `Employees`, `Attendance`, `Leaves`, `Overtime`, `Bonus`, `Loans`, `Increments`, `Settlements`, `Payroll`, `Reports`, `Organization`, `System`, `Users & Security`, `Backup`). You can also limit a user to specific departments, and sensitive details (phone, NID, bank numbers, salary) are hidden automatically if their role does not allow viewing them.
- **Stay Logged In Safely:** Refreshing the page does not log you out, and your browser's Back and Forward buttons work naturally across pages and payslips.
- **Optional Two-Step Login (2FA):** Any user can add an extra layer of security using a phone authenticator app (like Google Authenticator) and save **8 backup recovery codes** in case they lose their phone. Each 6-digit code works only once. Admins can reset 2FA for a team member if needed.
- **Auto-Logout When Idle:** Admins can choose how long an unattended computer stays logged in (default **15 minutes**, or `5 / 10 / 30 / 60` minutes, or turned off), with a **60-second warning** before signing out.
- **Password Check Before Important Actions:** Locking or unlocking a month, paying salaries, printing Bank Advice letters, managing users or roles, taking backups, restoring data, resetting data, or loading demo data asks you to confirm your password (and 2FA code if turned on) so nobody else can do it from your desk.
- **Account Protection & Activity History:** Too many wrong login attempts temporarily lock an account (an Admin can unlock it anytime). Admins can also sign out active devices remotely and view a full history of logins and important changes.
- **Safe Backups With Documents Included:** All company data stays saved safely on your server or host computer. Download a **`.db`** or **`.json`** backup anytime—**both include all uploaded employee documents**—and restore them either completely or by merging with newer records.
- **Automatic Live Updates:** When several people work at the same time, updates appear automatically on everyone's screen every 15 seconds.

---

## 5. Setup & Help

For installation on a home/office computer, company network, Docker, or server (requires **Node.js `22.5+`** or **Docker**):

👉 **[Read the Setup Guide (doc/INSTALL.md)](doc/INSTALL.md)**  
👉 **[Read the English User Guide (doc/USER_GUIDE_EN.md)](doc/USER_GUIDE_EN.md)**  
👉 **[বাংলা ব্যবহারকারীর গাইড পড়ুন (doc/USER_GUIDE_BN.md)](doc/USER_GUIDE_BN.md)**

---

## 6. License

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
