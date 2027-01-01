# Complete User Guide (English Edition)
### Corporate HR, Attendance & Payroll Management System — Easy Step-by-Step Handbook

Welcome! This handbook is written in simple, everyday language for **Business Owners, Administrators, HR Officers, Accounts Teams, and Department Supervisors**. You do not need any technical background—every chapter walks you step by step from logging in on day one to closing monthly salaries, printing Bank Advice letters, and backing up your records safely.

> **Other Guides:**  
> - **বাংলা গাইড (Bengali Edition):** [USER_GUIDE_BN.md](USER_GUIDE_BN.md)  
> - **Overview:** [README.md](../README.md) · **Setup Guide:** [INSTALL.md](INSTALL.md) · **Security Guide:** [SECURITY.md](SECURITY.md)

---

## Which Chapters Should I Read?

- **Business Owner / Admin:** Read **Part I**, complete **Part II (Chapters 4–8)** once on day one, and check **Chapter 25 (Backups & Reset)**.
- **HR Officer / Timekeeper:** Focus on **Chapters 9–12** (Employees, Documents, Daily Attendance, Shifts & Duty Roster, Biometric Uploads), **Chapter 14** (Leaves, Carry Forward & Comp-Off), and **Chapter 24** (Compliance Check).
- **Accounts & Payroll Officer:** Focus on **Chapters 13–23** (Overtime, Bonuses, Recurring & Arrears, Loans, Increments, Final Settlement, Salary Sheet, Payslips, Salary Disbursement, Bank Advice Letters, PF & Income Tax) and **Chapter 26** (Monthly Closing Checklist).
- **Department / Floor Supervisor:** Use **Chapters 2, 10, and 11** for your assigned department.

---

## Table of Contents

### Part I — Getting Started
- [Chapter 1: First Login, Clean Start & Demo Data](#chapter-1)
- [Chapter 2: Left Menu (18 Modules), Unified Filters & Languages](#chapter-2)
- [Chapter 3: Reading the Dashboard (Today & This Month)](#chapter-3)

### Part II — One-Time Company Setup (9 Grouped Settings Tabs)
- [Chapter 4: Company Name, Logo, Currency & Language](#chapter-4)
- [Chapter 5: Salary Rules, Tax, PF, Late Policy & Locking a Month](#chapter-5)
- [Chapter 6: Shifts, Night Allowance, Departments, Designations & Grades](#chapter-6)
- [Chapter 7: Banking, Payment Methods, Company Accounts & Signatories](#chapter-7)
- [Chapter 8: Users, Roles & Security Console (15-Module Matrix & 2FA)](#chapter-8)

### Part III — Employees, Attendance & Biometric Machines
- [Chapter 9: Adding Employees, Profiles, Documents & Excel Upload](#chapter-9)
- [Chapter 10: Daily Attendance Sheet, Attendance Codes & Holiday OT vs. Comp-Off](#chapter-10)
- [Chapter 11: In-Out Sheet, Shifts & Duty Roster & Night Allowance](#chapter-11)
- [Chapter 12: Uploading Biometric Machine Logs (`ZKTeco`, `AttendGate`, `Excel`)](#chapter-12)

### Part IV — Overtime, Leaves, Bonuses, Recurring, Loans & Changes
- [Chapter 13: Overtime (OT) Review & Extra Hours](#chapter-13)
- [Chapter 14: Leave Management, Carry-Forward & Multi-Employee Comp-Off](#chapter-14)
- [Chapter 15: Bonuses, Recurring Allowances/Deductions & Other Deductions](#chapter-15)
- [Chapter 16: Advances & Loans (Monthly Installments)](#chapter-16)
- [Chapter 17: Increments, Promotions & Salary Arrears](#chapter-17)
- [Chapter 18: Full & Final Settlement (When an Employee Leaves)](#chapter-18)

### Part V — Salary Sheet, Payslips, Disbursement, PF/Tax & Reports
- [Chapter 19: Checking the Monthly Salary Sheet](#chapter-19)
- [Chapter 20: Printing Individual & Group Salary Slips](#chapter-20)
- [Chapter 21: Salary Disbursement (`Salary Disbursement` & `Bank & MFS`)](#chapter-21)
- [Chapter 22: Printing Official A4 Bank Advice Letters & Bank Excel](#chapter-22)
- [Chapter 23: Provident Fund (PF Ledger & Passbooks) & Income Tax (TDS Challans & Certificates)](#chapter-23)
- [Chapter 24: Complete List of All 27 Reports & Exports](#chapter-24)

### Part VI — Backups, Monthly Closing & Help
- [Chapter 25: Backups, Restoring Data, Demo Data & Clearing Old Data](#chapter-25)
- [Chapter 26: Monthly Payroll Closing Checklist](#chapter-26)
- [Chapter 27: Common Questions & Quick Answers](#chapter-27)

---

## Part I — Getting Started

<a id="chapter-1"></a>
### Chapter 1: First Login, Clean Start & Demo Data

#### 1.1 Creating Your First Admin Account
1. Open the software link in Chrome, Edge, or any modern web browser (for example, `http://localhost:3000`).
2. On a brand-new setup, the **Create Initial Admin Account** form opens automatically.
3. Fill in:
   - **Username** (for example, `admin`)
   - **Display Name** (for example, `Company Admin`)
   - **Password** (at least 8 characters using both letters and numbers)
4. Click **Create Account & Sign In**. *(If your setup uses a fixed server passcode, enter that passcode instead.)*

#### 1.2 Choosing Demo Data or a Clean Start
The software starts **completely empty** with zero fake employees so test names never mix with your real company data. On your first login, a welcome pop-up offers two choices:
- **Load Demo Data (`demo.db`):** Loads a complete sample company (**Apex Knitwear & Apparel Ltd.**) with **100 employees** (**95 active + 5 separated/inactive** for Full & Final settlement demos) across **all 9 departments, 20 designations, 12 grades, 3 shifts (`Day`, `Evening`, `Night`), 6 payment methods (including custom `Upay Payroll`), 4 roles (including custom `Floor Supervisor`), 3 corporate Bank/MFS accounts**, company logo, Bank Advice signatories, **November 2026 (30 days — locked & paid)**, **December 2026 (31 days — open & partially paid with Victory Day Holiday OT)**, and **January 2027 (published 31-day shift roster ready for biometric punch import)**—plus **all 7 leave types (`approved`, `pending`, `rejected`, half-day, maternity, paternity & comp-off)**, **loans (`active`, `paused`, `paid` with interest-bearing loans)**, **recurring allowances/deductions (`fixed` & `% of Basic`)**, **arrears**, **increments/promotions**, **PF ledger (profit distribution & partial withdrawal)**, **TDS challans**, **2 finalized F&F settlements**, and **10 sample PDF documents across all 9 departments**. This is the easiest way to learn the software or train your staff.
- **Skip & Start Fresh:** Starts with **0 employees** while keeping helpful default departments, shifts, and salary grades ready so you can enter your real company right away.

> **Don't Worry About Choosing Wrong:** Anytime later, go to **Backup & Restore** to click **Load Demo Data (`demo.db`)** for practice, or **Reset to Clean Defaults** to wipe sample data and start using your real company records. Your login accounts and passwords are never deleted.

#### 1.3 Logging In Later (and Two-Step Login)
- Regular staff enter their **Username** and **Password**.
- If **Two-Step Login (2FA)** is turned on for an account, enter the **6-digit code** shown in your phone's authenticator app (or click **Use Backup Recovery Code** to use one of your saved `XXXX-XXXX` emergency codes).
- If the Admin asked you to pick a new password, a **Change Password** window appears right after login.

---

<a id="chapter-2"></a>
### Chapter 2: Left Menu (18 Modules), Unified Filters & Languages

1. **Left Menu (18 Modules in 5 Collapsible Groups):**
   - **Overview & Daily:** **Dashboard**, **Employee Management**, **Attendance**, **Leave Management**
   - **Time & Shift:** **Shifts & Duty Roster**, **OT Management**
   - **Compensation:** **Bonus Management**, **Advance & Loans**, **Increments & Promotions**, **Recurring & Arrears**, **Full & Final Settlement**
   - **Payroll & Tax:** **Salary Sheet**, **Salary Slip**, **Salary Disbursement**, **PF & Income Tax**
   - **Reports & System:** **Reports**, **Settings**, **Backup & Restore**
   - *(You will only see the modules your Admin has allowed for your role. Click any group heading to collapse or expand it.)*
2. **Top Bar Controls:**
   - **Month & Year Picker:** Switch between months (for example, `January 2027`, `December 2026`, or `November 2026`) anytime.
   - **Month Status Badge (`Open` / `Locked`):** Tells you right away if a month can still be edited (`Open`) or is finalized (`Locked`). Click it to jump to **Monthly Payroll & Holidays**.
   - **Live Refresh:** When multiple office computers work together, updates appear automatically every **15 seconds**. You can also click the refresh icon anytime.
   - **Key Icon (Account Security):** Change your password or set up **Two-Step Login (2FA)**.
   - **Language Button (`EN` / `বাংলা`):** Switch the entire screen between English and Bengali with one click.
   - **Safe Page Memory:** Refreshing the page keeps you logged in and returns you to the exact screen, tab, or payslip you were viewing. Your browser's Back and Forward buttons work normally too.
3. **Unified Multi-Criteria Filter Bar (`More Filters`):**
   - Across **OT Management**, **Bonus Management**, **Leave Management** (Balances & Comp-Off), **Salary Sheet**, **Salary Slip**, and **Salary Disbursement**, use the shared filter bar to narrow down workers by Search (ID, punch card, name, line, designation) and **Department**, or click **More Filters** for **Shift**, **Section / Line**, **Category** (`Worker` / `Staff` / `Officer`), **Designation**, and context **Status / Condition** (such as Comp-Off balance state or incomplete Bank/MFS details).
4. **Pages in Long Lists (`25 / 50 / 100 / All`):**
   - Long tables show **25 rows per page** by default so screens load quickly.
   - Use the bottom bar to switch to **50**, **100**, or **All** rows temporarily. **Excel, CSV, Print/PDF downloads, and Bulk Apply buttons always include all matching employees**, not just the current page.

---

<a id="chapter-3"></a>
### Chapter 3: Reading the Dashboard (Today & This Month)

1. Click **Dashboard** in the left menu.
2. Switch between two helpful views at the top:
   - **Daily Overview:** Best for HR's morning check—shows how many employees are Present, Absent, Late, On Leave, on Weekly Off, or on Holiday for today (use the arrows to check earlier days).
   - **Monthly Payroll:** Best for Accounts & Management—shows active staff count, total regular and holiday overtime hours, total bonuses and deductions, and total net salary to pay.
3. **Simple Charts:** See employee counts and attendance by **Department** and **Shift**.
4. **Quick Employee Profile:** Click any employee's name in a list or alert to open their full profile window (personal info, attendance summary, documents, and salary history) without leaving the page.

---

## Part II — One-Time Company Setup (9 Grouped Settings Tabs)

> **Settings** is organized into 3 clean groups: **General & Rules** (`Company & Preferences`, `Payroll Defaults`, `Monthly Payroll & Holidays`), **Workforce Structure** (`Departments`, `Designations`, `Salary Structure`, `Shifts & Schedules`), and **Banking & Security** (`Banking & Payment`, `Users, Roles & Security`). An Administrator usually completes **Chapters 4–8** once on day one.

<a id="chapter-4"></a>
### Chapter 4: Company Name, Logo, Currency & Language

1. Open **Settings → Company & Preferences**.
2. Type your official **Factory / Company Name** and **Address** (these appear at the top of payslips, reports, and Bank Advice letters).
3. Click **Upload Logo** to add a **`PNG`, `JPG`, or `WebP`** image. *(If your logo is an SVG file, save it as PNG or JPG first.)*
4. Choose your **Currency** (preset such as `BDT` / `৳`, or `Custom Currency...` + optional Symbol Override) and default **Language** (`English` or `বাংলা`).
5. Click **Save Company & Preferences**. *(To configure how long idle computers stay logged in, see **Chapter 8.3** under **Sessions & Logs**.)*

---

<a id="chapter-5"></a>
### Chapter 5: Salary Rules, Tax, PF, Late Policy & Locking a Month

#### 5.1 Default Company Rules (`Settings → Payroll Defaults`)
These rules initialize automatically whenever a new month opens:
1. **Default Weekly Holidays:** Tick your regular weekend (e.g., `Friday`, or `Friday` + `Saturday`).
2. **Overtime (OT) Calculation:**
   - **Basic-Based:** Calculates each person's hourly rate from their Basic Salary (standard formula: `(Basic ÷ 208) × 2`).
   - **Fixed Rate:** Uses a fixed amount per hour.
   - Set a separate **Holiday OT** multiplier or fixed rate if weekend/holiday work pays more.
3. **How Payable Days Are Counted:** Pick `Fixed 30 Days`, `Month Calendar Days` (28–31), `Total Working Days`, or `Custom Days`.
4. **Absence Deduction Basis:** Choose whether missed days deduct from **Basic Salary** or **Gross Salary** (and toggle default attendance deduction on/off).
5. **Default Attendance Bonus:** Enter the monthly bonus automatically given to employees with full attendance.
6. **Apply Immediately Option:** If the currently selected month is unlocked, tick **Also apply these rules immediately to the active month** before clicking **Save Payroll Defaults**.
7. **Income Tax (TDS), Provident Fund (PF) & Late Penalty Policy:** In the **Statutory Compliance & Attendance Penalty Policy** card right below inside the same tab:
   - **Income Tax (TDS):** Turn on automatic monthly tax calculation with Taxable Salary Basis (`Gross` or `Basic`), annual tax-free exemption limit, and progressive percentage slabs.
   - **Provident Fund (PF):** Enable PF and choose employee and company contribution percentages (based on `Basic` or `Gross`).
   - **Late Penalty Policy:** Decide how many late days equal 1 day's deduction (e.g., 3 late days = 1 day deduction) and maximum penalty days per month, then click **Save Compliance Rules**.

#### 5.2 Special Monthly Rules & Locking (`Settings → Monthly Payroll & Holidays`)
1. If one specific month needs a different holiday, payable days rule, or OT rate, change it and click **Save Month Config**.
2. Click **Sync Weekly Holidays** to refresh weekend markings across the calendar—your **Government Holidays (`G`)** and **Approved Leaves (`L`)** are kept safe.
3. **Locking a Month (Finalizing Payroll):**
   - Once all attendance, OT, bonuses, and salary numbers are approved, click **Lock Month**.
   - Enter your current password (and 2FA code if active) to confirm.
   - Locking protects that month from accidental edits to attendance, OT, bonuses, or salary rules.
   - **Good News:** Even after locking, Accounts can still mark salaries **Paid / Unpaid** and add bank reference numbers under **Salary Disbursement** (or **Reports → Bank & MFS Disbursement**).
   - Only an Admin (or permitted user) can click **Unlock Month** if a fix is needed later.

---

<a id="chapter-6"></a>
### Chapter 6: Shifts, Night Allowance, Departments, Designations & Grades

1. **Shifts & Schedules (`Settings → Shifts & Schedules` or `Shifts & Duty Roster → Shift Definitions`):**
   - Click **Add Shift** and fill in **Code** (`D`, `E`, `N`), **Name** (`Day Shift`, `Night Shift`), **Start Time**, **End Time**, **Break Minutes**, and **Grace Minutes** (late allowance, e.g., `15` minutes).
   - For overnight shifts (like `22:00` to `06:00`), tick **Night Shift** and enter the **Night Allowance Rate** paid per night.
2. **Departments (`Settings → Departments`):** Add, rename (auto-updates assigned staff), or remove departments (protected automatically if employees are assigned).
3. **Designations (`Settings → Designations`):** Manage job titles (e.g., `Operator`, `Line Chief`, `HR Officer`, `Manager`), with the same safe rename and deletion guard.
4. **Salary Structure & Smart Sync (`Settings → Salary Structure`):**
   - Create salary grades across 3 divisions: **Workers Division — Schedule A**, **Staff Division — Schedule B**, and **Officers Division** (Basic, House Rent, Medical, Transport, Food/Other Allowance). Picking a Grade when adding an employee fills in all salary numbers automatically.
   - **Smart Sync Salaries (`Sync Salaries`):** When a grade's pay changes, clicking **Sync Salaries** opens an interactive **Preview & Mode Selector** before changing any employee's pay:
     - **Protect Higher Salaries (Recommended):** Updates employees earning below or matching the old grade, while automatically skipping anyone earning above the grade (for example, from an increment).
     - **Add Grade Raise Delta:** Adds the grade's component-wise raise on top of every selected employee's current salary—preserving their prior increments.
     - **Reset All to Exact Grade:** Sets every selected employee's salary to match the grade exactly (shows a clear caution if any higher salary would decrease).
   - Review the **Old vs. New Gross** comparison, status badges (`Will Update`, `Protected`, `Already Matches`), and any **Scheduled Increment** alerts, tick or untick individual staff, and click **Apply Sync**.
   - Click **Reset Default Grades** to load standard Bangladesh labor law & RMG Gazette 2023 wage grades in one click.

---

<a id="chapter-7"></a>
### Chapter 7: Banking, Payment Methods, Company Accounts & Signatories

Open **Settings → Banking & Payment**:

1. **Payment Methods:**
   - **Bank Transfer**, **bKash**, **Nagad**, **Rocket**, and **Cash in Hand** are built in.
   - Click **Add Payment Method** to add more (such as `Upay Payroll` or `Cheque`). *(A method cannot be deleted while employees are still using it.)*
2. **Company Payroll Accounts (Where Money Comes From):**
   - Click **Add Account** to add each bank account or corporate mobile wallet your company pays salaries from (Label, Payment Method, Bank/Provider, Branch, Account Name, Account Number, and optional Routing Number).
   - Mark your main account as **Default** so Bank Advice letters pick it automatically.
3. **Bank Advice Signatories:**
   - Fill in names and titles for **Prepared By**, **Checked By**, and **Authorized By**, plus your default letter **Subject** and **Footer Note**, then click **Save**.

---

<a id="chapter-8"></a>
### Chapter 8: Users, Roles & Security Console (15-Module Matrix & 2FA)

Open **Settings → Users, Roles & Security** *(visible to Admins and users with `Users, Roles & Security` permission)*. The console is organized into **3 sub-tabs**:

#### 8.1 Users Directory (Team Accounts & Quick Security Controls)
1. **Live KPI Summary Cards (Click to Filter):** See **Total Users**, **Active**, **2FA Protected**, **Action Needed** *(locked accounts or pending password reset)*, and **Configured Roles**.
2. **Search, Multi-Filter & Export:** Filter the directory by search text, Role, Account Status, 2FA Status, or Department scope, or click **Export CSV**.
3. **Adding a User (`Add User`):**
   - Enter **Username**, **Display Name**, and choose a **Role** *(a live preview summarizes what that role can access before you save)*.
   - Enter a strong password or click the **Generate** button for a random 12-character strong password (with one-click copy).
   - **Department Scope (Optional):** Tick specific departments (for example, `Sewing`) to restrict that user strictly to their assigned departments, or leave all unticked for company-wide access. *For safety, department-scoped accounts cannot modify company-wide month rules or locks, global settings/language/banking, shared shift definitions, or run backups, restores, resets, or onboarding—and cannot view or modify unassigned-department records in recurring items, arrears, PF ledger, or leave credits.*
4. **Managing Existing Users:**
   - Click **Unlock** directly on any locked row for instant access recovery.
   - Click **Manage** to open the unified account modal where Admins can update Display Name, Role, Department Scope, Active/Suspended status, force a password change / set a temporary password, **Reset 2FA**, or review and terminate that user's active sessions.

#### 8.2 Roles & Permissions (15-Module Grouped Matrix)
- Start with built-in **Admin**, **HR**, and **Accounts** roles, or click **Create Custom Role** / **Clone Role** (e.g., `Floor Supervisor`, `Timekeeper`, or `Auditor`) with bilingual titles and descriptions. Click **View Users** on any role to jump straight to team members using it.
- Use the **Module Search** box and quick **Presets** (**All Manage**, **All View**, **Clear**) to assign `None`, `View`, or `Manage` across all **15 Permission Modules** organized into 3 clear groups:
  1. **Workforce & Operations (6 Modules):**
     - `Dashboard` *(view only)*
     - `Employees` *(directory, profiles, documents & Excel import)*
     - `Attendance & Roster` *(daily attendance sheet, biometric punch import, duty roster)*
     - `Leave Management` *(leave types, quotas, carry-forward, requests & Comp-Off)*
     - `Overtime (OT)` *(regular/holiday OT review & extra OT adjustments)*
     - `Organization & Shifts` *(departments, designations, shifts & schedules)*
  2. **Payroll & Finance (6 Modules):**
     - `Payroll, Banking & Salary` *(Salary Sheet, Payslips, Recurring & Arrears, Disbursement, PF & Income Tax, Salary Structure, Company Banking & Month Lock)*
     - `Bonus & Deductions` *(attendance, night, festival/production bonuses & other deductions)*
     - `Advance & Loan EMI` *(advances, loans, EMI deductions & repayments)*
     - `Increments & Promotions` *(raises, promotions & scheduled changes)*
     - `Full & Final Settlement` *(separation settlements & F&F payouts)*
     - `Reports & Export` *(all 27 reports & workbook exports)*
  3. **System & Governance (3 Modules):**
     - `System Settings & Policies` *(Company Preferences, Payroll Defaults & Idle Timeout Policy)*
     - `Users, Roles & Security` *(user directory, role matrix, active sessions & security logs)*
     - `Backup & Data Reset` *(database/JSON backups, restore, demo loader & selective reset)*
- **Automatic Field Privacy:** If a role lacks personal/financial permissions, sensitive fields (mobile phone, NID, e-TIN, bank numbers, and salary amounts) are automatically masked/hidden across screens and exports.

#### 8.3 Sessions & Logs, Two-Step Login (2FA) & Action Confirmation
- **Global Auto-Logout on Inactivity Policy (`Sessions & Logs`):** Choose how long an unattended computer stays signed in (`5 / 10 / 15 / 30 / 60` minutes, default **15 minutes**, or **Disabled**). A **60-second warning** counts down before signing out.
- **Active Sign-In Sessions:** See who is currently logged in (device/browser, IP, login time, last active), click **Force Logout** on any individual session, or click **Sign Out Other** to end all sessions except your own.
- **Login History & Security Audit Trail:** Filterable event history showing logins, failed attempts, lockouts, password changes, 2FA resets, and role edits (latest **500** events shown in table, up to **5,000** retained, exportable as CSV).
- **Turn On 2FA (Personal Key Icon):** Click the **Key icon** in the top bar → **Two-Factor Auth (2FA)**. Scan the QR code with Google Authenticator, Microsoft Authenticator, or Authy, confirm with your password and 6-digit code, and **save your 8 emergency backup codes (`XXXX-XXXX`)** safely. Each 6-digit code can be used only once.
- **Confirming Important Actions, Lockout & Rate Limiting:** Locking/unlocking a month, paying salaries, printing Bank Advice letters, editing users/roles/2FA, taking backups, restoring data, resetting data, or loading demo data asks for your current password (and 2FA code if enabled). Five failed login tries automatically lock an account for 15 minutes until unlocked, and repeated invalid password or 2FA challenge attempts from the same IP are temporarily rate-limited (`429`). See **[SECURITY.md](SECURITY.md)** for full details.

---

## Part III — Employees, Attendance & Biometric Machines

<a id="chapter-9"></a>
### Chapter 9: Adding Employees, Profiles, Documents & Excel Upload

Open **Employee Management** from the left menu.

#### 9.1 Finding Employees
- Switch between **Table View** and **Card View** (25 rows per page by default; switchable to `50 / 100 / All`).
- Filter by **Category** (`Worker` / `Staff` / `Officer`), **Department**, **Status** (`Active` / `Inactive`), **Shift**, or search by Name, ID, Phone, or Punch Card ID.
- Click any employee's name or ID to open their full **Profile Window** (details, documents, attendance summary, and salary history).

#### 9.2 Adding or Editing One Employee
1. Click **Add Employee**.
2. **Personal & Job Info:**
   - **Employee ID** (e.g., `EMP-1001`) and **Biometric Punch Card ID** (matching their ID on the fingerprint/card machine, e.g., `1001`).
   - Full Name, Guardian Name, Mobile, NID, Date of Birth, Blood Group, Education, Joining Date, Address, Emergency Contact, and Nominee details.
   - Optional **Profile Photo** (`PNG`, `JPG`, or `WebP`).
   - Choose **Category**, **Department**, **Designation**, **Default Shift**, **Weekly Off**, **Salary Grade** (auto-fills Basic & Allowances), and optional **PF**, **Tax/e-TIN**, and **OT eligibility** settings. If you adjust any salary component above or below the grade, the employee keeps their linked **Salary Grade** while their profile and directory rows clearly display an inline **Custom Pay** variance indicator (e.g., `+৳1,500`).
3. **Payment Details:**
   - Choose **Payment Method** (`Bank Transfer`, `bKash`, `Nagad`, `Rocket`, `Cash in Hand`, or a custom method).
   - Enter **Bank / Provider**, **Branch**, **Account Holder**, **Account / Wallet Number**, and **Routing Number**. Click the eye icon in tables to show or hide account numbers.
4. Click **Save Employee**.

#### 9.3 Uploading Employee Documents
- Open any employee's **Profile Window** → **Documents** tab.
- Upload appointment letters, NID scans, contracts, or certificates (**PDF, JPG, PNG, or WebP**, up to **5 MB** per file).
- Preview documents right on screen or download them anytime. *(All uploaded documents are included automatically inside your backups.)*

#### 9.4 Bulk Excel Upload & Bulk Changes
- **Import Excel:** Click **Import Excel** → **Download Sample Template**, fill in employee rows, upload the file (up to 15 MB), check the preview, and confirm.
- **Bulk Updates:** Tick multiple employees to change their **Default Shift** or **Weekly Off-Day** all at once. Click **Export Excel** to download your filtered list.

---

<a id="chapter-10"></a>
### Chapter 10: Daily Attendance Sheet, Attendance Codes & Holiday OT vs. Comp-Off

Open **Attendance → Daily Attendance**:

1. **The 6 Attendance Codes:**
   - **`P`** — **Present** (normal working day)
   - **`A`** — **Absent** (deducted per your absence rule)
   - **`H`** — **Half Day** (counts as `0.5` day)
   - **`W`** — **Weekly Off** (scheduled weekend/rest day—roster or Friday)
   - **`L`** — **Paid Leave** (approved leave with pay)
   - **`G`** — **Government / Public Holiday**
2. **Holiday & Weekly Off Duty (Holiday OT by Default):**
   - Normally, working on a **Weekly Off (`W`)** or **Government Holiday (`G`)** counts automatically as **Holiday OT (`Keep as OT`)**.
   - If management decides to grant **Compensatory Off (Comp-Off)** instead of paying OT for a specific day, click the cell, select **Comp-Off +0.5d** or **Comp-Off +1d** in the **Duty Compensation** panel (which zeroes OT for that day and credits the employee's Comp-Off balance). *(You can also adjust Comp-Off or advance due leave in bulk under **Leave Management → Comp-Off Credits**.)*
3. **Editing One Cell:**
   - Click any day box for an employee.
   - Choose the status code (`P`, `A`, `H`, `W`, `L`, `G`).
   - Enter **IN Time** and **OUT Time** (or click **Fill Shift Time**).
   - Check automatically calculated **Late Minutes**, **Worked Hours**, and click **Auto Calculate** for **Regular OT**, or type **Holiday OT** manually.
   - Click **Save**.
4. **Quick Filling & Cleaning Future Dates:**
   - Use **All P** (or header bulk buttons) to mark days quickly without clicking each cell.
   - Marked future dates by mistake? Click **Clear Future Attendance**, pick a date, and remove extra upcoming rows safely.

---

<a id="chapter-11"></a>
### Chapter 11: In-Out Sheet, Shifts & Duty Roster & Night Allowance

1. **Inside Attendance (`In-Out Sheet` & `Staff Attendance List`):**
   - **In-Out Sheet:** View exact **Clock-In**, **Clock-Out**, late minutes, early-outs, and total hours for any single day—great for daily gate checks and printing.
   - **Staff Attendance List:** See one clean summary row per employee (Present, Absent, Half-Day, Leave, Holiday, Weekly Off, Late Minutes, Night Shifts, OT Hours, and Payable Days).
2. **Standalone Module: Shifts & Duty Roster (`Time & Shift → Shifts & Duty Roster`):**
   - **Duty Roster Calendar tab:** Assign or change daily shifts (`D`, `E`, `N`, or `OFF`) across the whole month for any department or employee. Click **Sync from Roster** whenever you update shifts to:
     - Refresh Weekly Off (`W`) days cleanly while keeping **Government Holidays (`G`)** and **Approved Leaves (`L`)** intact.
     - Automatically count night shifts worked and update **Night Allowance** in **Bonus Management**.
   - **Shift Definitions tab:** Quick shortcut to add or edit Shift timings, Grace Minutes, and Night Allowance rates (synced directly with **Settings → Shifts & Schedules**).

---

<a id="chapter-12"></a>
### Chapter 12: Uploading Biometric Machine Logs (`ZKTeco`, `AttendGate`, `Excel`)

Save hours of typing by importing punch files directly from your attendance machine:

1. Go to **Attendance** and click **Punch Import (ZKTeco / Biometric)** *(or **Import Attendance Excel** for a pre-made spreadsheet)*.
2. Choose your file (up to **50 MB** — large files automatically upload in **5,000-row batches** with a live progress bar):
   - **ZKTeco USB logs:** `1_attlog.dat`, `.txt`, or `.log`
   - **AttendGate CSV:** Daily or ERP exports
   - **Excel / ZKBioTime sheets:** `.xlsx`, `.xls`, or `.csv`
3. **Calculated Automatically:**
   - Matches each punch using the employee's **Biometric Punch Card ID**.
   - Pairs **Night Shift** punches across midnight (late-night `IN` + next morning `OUT`).
   - Calculates **Late Minutes** (after subtracting Grace Minutes), **Regular OT**, and **Holiday OT**.
4. Check the preview summary (matched vs. unmatched IDs) and click **Confirm Import**.
5. *(Want to practice? Select **January 2027** and upload the bundled full-company sample file `samples/1_attlog.dat` — **4,663 punch lines** covering all **95 active employees** across all 9 departments, 20 designations, and 3 shifts with `0` unmatched IDs and `0` other-month rows. Regenerate both `demo.db` and `1_attlog.dat` anytime with `npx tsx scripts/generateDemoDb.ts`.)*

---

## Part IV — Overtime, Leaves, Bonuses, Loans & Changes

<a id="chapter-13"></a>
### Chapter 13: Overtime (OT) Review & Extra Hours

1. Open **OT Management**.
2. Check each employee's attendance-based **Regular OT Hours**, **Holiday OT Hours**, **Hourly OT Rate**, and total OT pay.
3. **Adding Manual / Extra Hours:** Type extra approved hours in **Extra Regular OT** or **Extra Holiday OT** right on the row and save—or click **Import Excel** to upload adjustments for many staff at once.
4. **Alerts & Exports:** Use filters to spot employees with very high overtime hours, then export via **Print / PDF**, **Excel**, or **CSV**.

---

<a id="chapter-14"></a>
### Chapter 14: Leave Management, Carry-Forward & Multi-Employee Comp-Off

Open **Leave Management** to manage leave types, quotas, carry-forwards, approvals, balances, and bulk Comp-Off credits:

1. **Leave Types & Yearly Quotas:**
   - Built-in types include Annual, Casual, Sick, Maternity, Comp-Off, and Unpaid. Click **Leave Types** to create custom types (e.g., Paternity or Study Leave) with paid/unpaid, gender, and half-day rules, and click **Leave Quotas** to set annual quotas.
2. **Annual Leave Carry-Forward (`Carry Forward`):**
   - Click **Carry Forward** at the top to roll unused prior-year Annual Leave balances into the selected year with a configurable maximum carry-forward cap (for example, up to 10 or 18 days).
3. **Adding & Approving Leave Requests (`Leave Requests` tab):**
   - Click **New Leave Entry**, pick the employee, leave type, start date, and end date (half-day supported where allowed).
   - Check the **day-count preview**—weekends and public holidays are excluded automatically.
   - Approving (`Approve`) any paid leave automatically marks **`L`** on the attendance sheet so absences are not wrongly deducted.
4. **Yearly Leave Balances (`Yearly Leave Balances` tab):**
   - Use the **Unified Filter Bar** (Search, Department, Shift, Section/Line, Category, Designation, and Balance/Comp-Off condition) to check Annual, Casual, Sick, and custom/Comp-Off balances (including negative advance due days).
5. **Bulk & Customized Comp-Off Credits (`Comp-Off Credits` tab):**
   - Use the **Unified Filter Bar** (plus Balance conditions such as *Positive Comp-Off*, *Negative / Due Leave*, or *Zero Balance*) to narrow down workers.
   - Tick individual workers or click **Select all filtered employees**.
   - Choose **`+ Credit`** (to grant earned Comp-Off or special leave credits) or **`- Deduct`** (to deduct or adjust advance leave taken), set **Default Days**, optionally customize days per individual employee in the list, add a reason, and click **Apply** / **Deduct**.

---

<a id="chapter-15"></a>
### Chapter 15: Bonuses, Recurring Allowances/Deductions & Other Deductions

#### 15.1 Monthly Bonuses & Deductions (`Compensation → Bonus Management`)
1. Filter workers using the **Unified Filter Bar** (`More Filters` supports Shift, Line, Category, Designation, and Bonus/Deduction status).
2. Review or edit **Attendance Bonus** (automatic or manual override), **Night Allowance**, **Festival / Production / Other Bonuses**, and **Other Deductions** (add a short reason note so it appears clearly on the payslip).
3. **Quick Batch Updates:** Use the **Bulk Apply** bar to set or add an amount across all filtered employees in one step, or click **Import Excel** to upload a bonus/deduction sheet.

#### 15.2 Recurring Allowances, Deductions & Arrears (`Compensation → Recurring & Arrears`)
Open the standalone **Recurring & Arrears** module (with 4 summary KPI cards) to manage ongoing pay items and back-dated pay:
1. **Recurring Items tab:** Add fixed-amount or **`% of Basic`** allowances (e.g., Skill Allowance, Tiffin Allowance) or deductions (e.g., Canteen Fee, Bus Fare) with a **Start Month** and optional **End Month**—they calculate automatically on every matching month's Salary Sheet without retyping.
2. **Salary Arrears tab:** Record back-dated salary differences (date range, months count, amount, target payout month) so arrears are paid cleanly on the chosen month's Salary Sheet.

---

<a id="chapter-16"></a>
### Chapter 16: Advances & Loans (Monthly Installments)

Open **Advance & Loans**:

1. Click **Add Loan / Advance**, pick the employee, choose **Advance** or **Loan**, and enter:
   - Total Amount (Principal)
   - Monthly Installment (EMI)
   - Starting Month (`YYYY-MM`)
   - Short Reason / Note
2. **Automatic Salary Deduction:** Active monthly installments automatically deduct on each month's **Salary Sheet** and appear clearly on the employee's payslip.
3. **Flexible Controls:** Pause or resume a loan for a month, record a **manual cash/direct repayment**, or mark it closed once fully paid.

---

<a id="chapter-17"></a>
### Chapter 17: Increments, Promotions & Salary Arrears

Open **Increments & Promotions**:

1. **Recording a Salary Increase or Promotion:**
   - Choose the employee, change type (`Increment`, `Promotion`, or `Both`), effective date, new salary amounts, and/or new Designation, Department, or Grade.
   - Apply it **immediately**, or **schedule it for a future date**—scheduled changes apply automatically once that date arrives.
   - **Grade Link Preserved:** Giving an increment does **not** disconnect the employee's assigned **Salary Grade**. Instead, the profile keeps the grade linked and flags the higher amount as **Custom Pay** relative to that grade so future grade syncs protect it automatically.
2. **Reverting Safely:** If an increment was entered by mistake, use the revert option to restore the previous salary cleanly.
3. **Salary Arrears:** If an increment takes effect retroactively from an earlier month, add the back-dated **Salary Arrear** in **Recurring & Arrears → Salary Arrears** (Chapter 15.2) targeting the payout month.

---

<a id="chapter-18"></a>
### Chapter 18: Full & Final Settlement (When an Employee Leaves)

Open **Full & Final Settlement**:

1. Click **New Settlement**, pick the employee, choose the reason (`Resigned`, `Terminated`, `Retired`, or `Other`), and enter their **Last Working Day**.
2. Choose the **Leave Encashment Daily Divisor** (**`/30` Calendar Days** or **`/26` Working Days**) and review/adjust the automatic preview of:
   - Editable **Pro-Rata Basic / Unpaid Salary** for the final month
   - Overtime and bonuses due
   - **Leave Encashment** (unused leave days × daily rate)
   - **Service Benefit / Gratuity** and **Provident Fund (PF) payout**
   - Deductions such as absence, **Income Tax (TDS)**, and remaining **Loan recovery**
3. Save as a draft first if you need review, or **Finalize Settlement** (optionally ticking **Settle PF Account** to close their PF ledger balance and **Mark Inactive / Close Loans**) to record the final payout cleanly.

---

## Part V — Salary Sheet, Payslips, Payments & Reports

<a id="chapter-19"></a>
### Chapter 19: Checking the Monthly Salary Sheet

1. Open **Salary Sheet**.
2. Confirm the right **Month & Year** is selected at the top.
3. Review every column: Basic, House Rent, Medical, Transport, Other Allowances, **Gross Salary**, **Recurring Allowances & Arrears**, Payable Days, Absence & **Late Penalty** deductions, Regular & Holiday OT, Bonuses, **Loan EMI**, **PF**, **TDS Tax**, Other Deductions, and **Net Payable**.
4. Use **Compact View** or filters by Department/Category when checking large lists.
5. Click the **Payslip icon** on any row to view that person's payslip, or export the full sheet as **Print / PDF**, **Excel (`.xlsx`)**, or **CSV**.

---

<a id="chapter-20"></a>
### Chapter 20: Printing Individual & Group Salary Slips

1. Open **Salary Slip**.
2. Pick **Single Employee** (use **Prev / Next** buttons to move through staff) or **All / Filtered Employees** to print everyone together.
3. Each payslip cleanly shows:
   - Company name, address, and logo
   - Employee ID, Name, Department, Designation, Grade, Payment Method, and Attendance summary
   - Earnings vs. Deductions and **Net Payable** (in numbers and words)
   - Current **Paid / Unpaid** status (with payment date and reference number when paid)
   - Signature lines for Employee & Authorized Signatory
4. Click **Print / Download PDF** to print on paper or save as a PDF file.

---

<a id="chapter-21"></a>
### Chapter 21: Salary Disbursement (`Salary Disbursement` & `Bank & MFS`)

1. Open **Salary Disbursement** directly from the left menu under **Payroll & Tax** *(or open **Reports → Bank & MFS Disbursement**)*.
   *(If you haven't added a company Bank or MFS account yet, add one first under **Settings → Banking & Payment**.)*
2. Use the **Unified Filter Bar** (`More Filters`) and channel/status filters to filter by **Payment Method** (`All`, `Bank Transfer`, `bKash`, `Nagad`, `Rocket`, custom methods, or `Cash in Hand`), **Status** (`All`, `Paid`, `Unpaid`), or **Incomplete Account Info** (employees missing bank/MFS numbers).
3. Watch the live summary cards at the top: **Total Payable**, **Already Paid**, and **Remaining Unpaid**.
4. After sending money through your bank, MFS portal, or cash counter:
   - Click **Mark Paid** on one row—or tick several employees and click **Mark Paid (N)** at the top.
   - Pick the **Company Source Account**, enter the **Payment Date**, and type the **BEFTN / Transaction Reference Number**.
   - Click **Confirm Paid** and enter your password (and 2FA code if enabled).
5. Need to undo a mistake? Click **Revert / Revert Unpaid** to switch the status back to `Unpaid`.

---

<a id="chapter-22"></a>
### Chapter 22: Printing Official A4 Bank Advice Letters & Bank Excel

1. Inside **Salary Disbursement** (or **Reports → Bank & MFS Disbursement**), choose the payment method you are submitting (for example, **Bank Transfer**).
2. **Download Bank Excel:** Click **Excel** for a clean upload sheet with Employee ID, Name, Department, Account Holder, Account Number, Routing Number, and Net Payable.
3. **Print Official Bank Advice Letter:** Click **Bank Advice (PDF)** and confirm your password (and 2FA code if enabled):
   - Select which **Company Payroll Account** the bank should debit.
   - Check or edit the **Subject**, **Letter Body**, and **Footer Note** right inside the preview.
   - Verify the **Grand Total in Words** and the **Prepared By / Checked By / Authorized By** signature lines.
   - Click **Print / Save A4 PDF** to print on letterhead or save as PDF.

---

<a id="chapter-23"></a>
### Chapter 23: Provident Fund (PF Ledger & Passbooks) & Income Tax (TDS Challans & Certificates)

Open **PF & Income Tax** under **Payroll & Tax** in the left menu to manage statutory Provident Fund accounts and NBR Income Tax (TDS) compliance across **3 sub-tabs**:

#### 23.1 PF Ledger & Passbooks
- **Monthly & Opening Ledger:** View monthly employee + employer PF contributions posted automatically from payroll alongside manual/opening balance entries.
- **Annual PF Profit / Interest Distribution:** Credit annual PF profit/interest across active PF balances either **proportionally** (based on balance) or **equally**.
- **Partial PF Withdrawals (In-Service):** Record approved partial PF withdrawals (such as medical or housing advances) directly against a member's PF ledger.
- **Member PF Passbook:** Select any employee to view and print their complete chronological **PF Passbook** showing opening balances, monthly contributions, profit credits, withdrawals, settlements, and closing balance.

#### 23.2 TDS Treasury Challans
- Track monthly **TDS Collected** (from both monthly Salary Sheet and F&F Settlements) vs. **Deposited** vs. **Remaining Due**.
- Record NBR / Treasury **e-Challans** with **Challan Number**, **Deposit Date**, **Bank / Branch**, **Amount**, and status (**Deposited** or **Pending**) so every taka deducted is backed by an official challan record.

#### 23.3 YTD Tax & Certificates
- Pick any custom month range or use one-click presets (**FY Jul–Jun** or **Calendar Year**).
- Filter by **All Staff**, **With TDS Deduction**, or **Exempt / Missing e-TIN** to follow up on missing e-TIN numbers.
- Click **Print Tax Certificate** for any employee to print an official **Certificate of Tax Deduction (TDS)** listing taxable gross earnings, total TDS deducted, and all deposited Treasury Challan numbers and dates.

---

<a id="chapter-24"></a>
### Chapter 24: Complete List of All 27 Reports & Exports

Open **Reports** to browse all **27 reports** organized into 4 simple groups *(shown based on your role permissions)*:

**Payroll & Disbursement (11)**
1. **Executive Top Sheet** — One-page summary for management.
2. **Monthly Salary** — Full itemized salary register.
3. **Bank & MFS Disbursement** — Payment tracking & A4 Bank Advice generator.
4. **Disbursement & Unpaid Recon** — Paid vs. unpaid reconciliation summary.
5. **By Category** — Cost comparison across `Workers`, `Staff`, and `Officers`.
6. **By Department** — Headcount and payroll totals per department.
7. **Line, Shift & Grade** — Grouping by section/line, shift, or salary grade.
8. **Work Location & Manager Costing** — Cost breakdown by branch and reporting manager.
9. **Recurring Items & Salary Arrears** — Active recurring allowances/deductions and arrears.
10. **Multi-Month Comparison** — Side-by-side payroll trends across months.
11. **Salary History** — Multi-month salary statement for one employee.

**Attendance, OT & Leave (5)**
12. **Attendance Report** — Full month, custom date range, or single day (with Absent/Late/Leave filters).
13. **Overtime (OT)** — Regular, holiday, and extra OT hours and cost.
14. **OT Eligibility, Night & Late Audit** — Eligibility check, night-shift count, and late penalties.
15. **Bonus Report** — Attendance, festival, production, night, and other bonuses.
16. **Leave Register** — Leave requests, balances, and usage summary.

**Statutory, Tax, PF & Loans (4)**
17. **Deduction Report** — Absence, late penalty, recurring, and other deductions with notes.
18. **PF Statement & Ledger** — Employee and company Provident Fund contributions & balances, plus a built-in **Member PF Passbook** picker.
19. **TDS & e-TIN Statement** — Switch between **Monthly Statement** and **YTD & Certificates** (with FY Jul–Jun / Calendar presets, Challan reconciliation summary, and printable **Tax Certificates**).
20. **Loan & Advance Ledger** — Loan totals, monthly deductions, repayments, and remaining balances.

**HR Lifecycle, Docs & Audit (7)**
21. **Increment & Promotion History** — Applied and scheduled raises & role changes.
22. **Full & Final Settlements** — Completed separation calculations and payouts.
23. **Probation & Contract Tracker** — Upcoming probation reviews and contract end dates.
24. **Document & Onboarding Audit** — Missing uploaded documents and incomplete employee details.
25. **Headcount & Turnover** — Monthly joiners, exits, and retention summary.
26. **Compliance Audit** — Alerts for underage (<18), missing NID/nominee/emergency contact, high absence, and excessive monthly OT (52+ hrs).
27. **Employee Directory** — Master contact, job, and payment list.

**Downloading:** Every report has **Excel (`.xlsx`)**, **CSV**, and **PDF / Print** buttons. Under **Export → All Reports (Multi-Sheet)**, download every unlocked report together inside one Excel workbook (each report on its own tab).

---

## Part VI — Backups, Monthly Closing & Help

<a id="chapter-25"></a>
### Chapter 25: Backups, Restoring Data, Demo Data & Clearing Old Data

Open **Backup & Restore**. All records are stored safely on your computer/server—not just in your browser. Downloading backups, restoring, resetting, or loading demo data asks for your password (and 2FA code if enabled) for safety.

1. **Download a Backup (Includes Employee Documents):**
   - **Download Database (`.db`):** Best full backup—saves all records **plus all uploaded employee documents** in one file.
   - **Export JSON (`.json`):** Alternative portable backup file that also includes all uploaded employee documents.
2. **Restore From a Backup:**
   - Upload your `.db` (up to **100 MB**) or `.json` (up to **50 MB**) file and choose:
     - **Full Replace (Recommended):** Returns completely to the saved backup snapshot.
     - **Replace & Merge:** Updates matching records while keeping newer items you added later.
   - *Your login accounts, passwords, and 2FA settings stay safe in both modes. Restores preserve loan interest fields, remap salary arrear increment links cleanly, and support legacy `.db` backups.*
3. **Demo Data or Fresh Start:**
   - **Load Demo Data (`demo.db`):** Load the complete 100-employee sample company anytime for testing or training (with all 9 departments, 20 designations, and January 2027 shift roster ready for `samples/1_attlog.dat`).
   - **Reset to Clean Defaults:** Clear sample records back to zero while keeping clean default departments, grades, and shifts (and keeping your login account).
4. **Custom Data Reset (Erase Only What You Pick):**
   - Choose a specific **Month** (or All Months), tick only the item you want cleared (for example, *Attendance Logs & Shift Rosters*), and click **Backup & Reset Selected**. *(Requires a company-wide account; department-scoped users are restricted from company-wide resets.)*
   - **Safety First:** A full `.db` backup downloads automatically to your computer *before* anything is erased.
5. **Activity History (`Audit Logs`):** Scroll down to see who locked months, restored backups, or ran resets and when.

---

<a id="chapter-26"></a>
### Chapter 26: Monthly Payroll Closing Checklist

Follow these 7 simple steps at the end of each month:

1. **Check Staff Changes:** Add new joiners (with Grade, Shift, Punch ID, and Bank/MFS info) and mark leaving staff as `Inactive` (complete their **Full & Final Settlement** with `/30` or `/26` leave encashment and PF settlement if needed).
2. **Finish Attendance & Leaves:** Upload final **ZKTeco / AttendGate / Excel** logs, approve pending **Leaves**, confirm Government Holidays (`G`), and review any manual **Comp-Off** credits/deductions.
3. **Sync Shift Roster:** Open **Shifts & Duty Roster → Duty Roster Calendar** and click **Sync from Roster** so Night Allowances and Weekly Offs are accurate.
4. **Add OT, Bonuses, Recurring & Deductions:** Confirm extra OT, Attendance/Festival/Production bonuses, **Recurring & Arrears** items, loan installments, and any manual deductions (+ short notes).
5. **Double-Check Numbers:** Review **Salary Sheet**, check **Reports → Compliance Audit** for warnings, and spot-check a few **Salary Slips**.
6. **Lock the Month:** Open **Settings → Monthly Payroll & Holidays** and click **Lock Month**.
7. **Disburse, File Tax/PF & Back Up:** In **Salary Disbursement**, print **Bank Advice (PDF)** / download Excel, send salaries, mark employees **Paid** with reference numbers, record NBR challans under **PF & Income Tax**, and save a fresh **`.db` Backup** in **Backup & Restore**.

---

<a id="chapter-27"></a>
### Chapter 27: Common Questions & Quick Answers

- **Q: Does working on a Weekly Off (`W`) or Government Holiday (`G`) give Holiday OT or Comp-Off?**  
  **A:** It defaults to **Holiday OT (`Keep as OT`)**. If you want to award **Comp-Off (`+0.5d` or `+1d`)** instead for a specific day, open that cell in Daily Attendance and pick the Comp-Off option, or use **Leave Management → Comp-Off Credits** to credit/deduct days across multiple filtered employees at once.
- **Q: Can we mark salaries `Paid` after locking the month?**  
  **A:** Yes! Locking protects attendance, OT, bonuses, and salary numbers from accidental edits. Accounts can still print Bank Advice letters and update **Paid / Unpaid** status and reference numbers under **Salary Disbursement**.
- **Q: What happens if we update a Salary Grade and click `Sync Salaries` for employees who already received increments?**  
  **A:** Nothing is overwritten blindly! **Sync Salaries** opens a live preview modal where you choose between **Protect Higher Salaries** (default—updates only staff below grade and skips higher-paid staff), **Add Grade Raise Delta** (adds only the grade's raise on top of existing salaries, keeping increments intact), or **Reset All to Exact Grade**, with individual checkboxes and Old vs. New amounts for every worker.
- **Q: How do we carry forward unused annual leave or print TDS tax certificates?**  
  **A:** Use **Leave Management → Carry Forward** to roll unused annual leave balances into the next year with an optional cap. To record NBR Treasury Challans and print employee **TDS Certificates** or **PF Passbooks**, open **PF & Income Tax** from the left menu.
- **Q: Why won't my company logo or employee photo upload?**  
  **A:** Please use **PNG, JPG, or WebP** images (SVG vector files are not accepted).
- **Q: Why won't an employee document upload?**  
  **A:** Only **PDF, JPG, PNG, or WebP** files up to **5 MB** are accepted. If a scan is too large, make it smaller and try again.
- **Q: My biometric or Excel file won't upload—why?**  
  **A:** Biometric punch logs and attendance Excel files can be up to **50 MB** (uploaded automatically in **5,000-row batches**), while employee, OT, and bonus Excel imports support up to **15 MB**. If a file is even larger, split it by month or department.
- **Q: I tried the demo data—how do I switch to my real company?**  
  **A:** Go to **Backup & Restore** and click **Reset to Clean Defaults**. Your login stays safe, all sample data clears out, and you can enter your real company under **Settings**.
- **Q: How do I clear just one month's attendance without deleting employees?**  
  **A:** Open **Backup & Restore → Custom Data Reset**, pick that month, tick **Attendance Logs & Shift Rosters**, and click **Backup & Reset Selected**. A full safety backup downloads automatically first.
- **Q: Someone forgot their password or got locked out after 5 wrong tries—what now?**  
  **A:** An Admin can open **Settings → Users, Roles & Security → Users Directory**, click **Unlock**, and click **Manage** to set a temporary password or require a password reset.
- **Q: Someone lost their phone and can't enter their 2FA code—how do they log in?**  
  **A:** Use one of their 8 saved backup recovery codes (`XXXX-XXXX`). If none are left, an Admin can open **Settings → Users, Roles & Security → Users Directory**, click **Manage**, and click **Reset 2FA**.
- **Q: Are uploaded employee documents saved inside backups?**  
  **A:** Yes! Both `.db` and `.json` backups automatically include every uploaded employee document and restore them cleanly.
- **Q: Why did the app reject a 2FA code I just used?**  
  **A:** For safety, each 6-digit code works only once. Wait a few seconds for the next code in your app and enter it.
- **Q: Why does the software ask for my password again for certain actions?**  
  **A:** That extra check protects important steps like locking months, paying salaries, printing Bank Advice letters, changing users, taking backups, restoring data, resetting, or loading demo data—especially on shared office computers.
- **Q: Why does a department-scoped user get an access-denied (`403`) message on Settings, Shifts, Month Lock, or Backups?**  
  **A:** For safety, company-wide operations (global month rules/lock, factory settings, payment accounts, shared shift definitions, backups, restores, resets, and onboarding) are reserved for unrestricted company-wide accounts. Unassigned-department records in recurring items, arrears, PF ledger, and leave credits are also hidden from department-scoped accounts.
- **Q: Tables show 25 rows—do Excel exports only download those 25 rows?**  
  **A:** No! Only the screen view is split into pages (`25 / 50 / 100 / All`). Every Excel, CSV, PDF export, and Bulk Apply button always includes **all matching employees**.
