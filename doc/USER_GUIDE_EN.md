# Complete User Handbook (English Edition)
### Corporate HR, Attendance & Payroll Management System — Step-by-Step A-to-Z Guide

Welcome! This book is written for **Business Owners, System Administrators, HR Officers, Accounts Teams, and Department Supervisors**. You do not need technical skills to use it—every chapter guides you step by step from opening the software on day one to closing monthly payroll, printing official Bank Advice letters, and backing up your company records safely.

> **Companion Editions & Setup Links:**  
> - **বাংলা সংস্করণ (Bengali Edition):** [USER_GUIDE_BN.md](USER_GUIDE_BN.md)  
> - **Software Overview:** [README.md](../README.md) · **Installation Guide:** [INSTALL.md](INSTALL.md)

---

## Quick Role Map: Who Uses Which Chapters?

- **System Administrator / Owner:** Start with **Part I**, configure **Part II (Chapters 4–8)** on day one, and manage **Chapter 20 (Backups & Reset)**.
- **HR Officer / Timekeeper:** Focus on **Chapters 9–12** (Employees, Daily Attendance, Shift Roster, Biometric Punch Imports) and **Compliance Audit** in **Chapter 19**.
- **Accounts & Payroll Officer:** Focus on **Chapters 13–18** (Overtime, Bonuses, Deductions, Salary Sheet, Payslips, Bank & MFS Disbursement, Bank Advice Letters) and **Chapter 21 (Monthly Closing)**.
- **Department / Floor Supervisor:** Use **Chapters 2, 10, and 11** within your assigned department access.

---

## Table of Contents

### Part I — Getting Started & Workspace Basics
- [Chapter 1: First-Time Sign-In, Clean Install & Demo Showcase (`demo.db`)](#chapter-1)
- [Chapter 2: Navigating the Workspace, Top Bar & Language Switch](#chapter-2)
- [Chapter 3: Reading the Executive Dashboard (Daily vs. Monthly)](#chapter-3)

### Part II — Organization Setup & Team Access
- [Chapter 4: Company Profile, Logo, Currency & Language (`Company & Preferences`)](#chapter-4)
- [Chapter 5: Payroll Formulas, Holidays & Locking a Month (`Payroll Defaults` & `Monthly Payroll`)](#chapter-5)
- [Chapter 6: Shifts, Night Allowance, Departments, Designations & Salary Grades](#chapter-6)
- [Chapter 7: Banking, Custom Payment Methods, Company Accounts & Signatories](#chapter-7)
- [Chapter 8: Creating User Accounts, Custom Roles & Security Controls (`Users & Roles`)](#chapter-8)

### Part III — Daily Workforce, Attendance & Biometric Operations
- [Chapter 9: Employee Directory, Full Profiles, Banking Details & Excel Import](#chapter-9)
- [Chapter 10: Daily Attendance Matrix, Status Codes & Bulk Marking](#chapter-10)
- [Chapter 11: In-Out Sheet, Shift Roster Chart & Automatic Night Allowance Sync](#chapter-11)
- [Chapter 12: Importing Biometric Machine Logs (`ZKTeco`, `AttendGate`, `Excel`)](#chapter-12)

### Part IV — Overtime, Bonuses, Salary Calculation & Payslips
- [Chapter 13: Overtime Review, Extra OT Adjustments & Double-OT Alerts](#chapter-13)
- [Chapter 14: Bonuses, Attendance Bonus Overrides, Allowances & Deductions](#chapter-14)
- [Chapter 15: Reviewing & Verifying the Monthly Salary Sheet](#chapter-15)
- [Chapter 16: Printing Individual & Batch Salary Slips (Payslips)](#chapter-16)

### Part V — Salary Payment, Bank Advice & Reporting
- [Chapter 17: Step-by-Step Salary Disbursement (`Bank & MFS Disbursement`)](#chapter-17)
- [Chapter 18: Generating Official A4 Bank Advice Letters (PDF) & Bank Excel](#chapter-18)
- [Chapter 19: Complete Guide to All 14 Reports & Multi-Sheet Exports](#chapter-19)

### Part VI — Backups, Data Reset, Monthly Closing & FAQ
- [Chapter 20: Backups (`.db` / `.json`), Restoring Data, `demo.db` & Selective Reset](#chapter-20)
- [Chapter 21: Monthly Payroll Closing Checklist (Standard Routine)](#chapter-21)
- [Chapter 22: Frequently Asked Questions (FAQ) & Quick Fixes](#chapter-22)

---

## Part I — Getting Started & Workspace Basics

<a id="chapter-1"></a>
### Chapter 1: First-Time Sign-In, Clean Install & Demo Showcase (`demo.db`)

#### 1.1 Creating Your First Administrator Account
1. Open the software address in Chrome, Edge, or any modern browser (for example, `http://localhost:3000` or your company web link).
2. On a brand-new setup, the **Create Initial Admin Account** screen opens automatically.
3. Enter:
   - **Username** (e.g., `admin`)
   - **Display Name** (e.g., `Factory Administrator`)
   - **Password** (at least 8 characters combining letters and numbers)
4. Click **Create Account & Sign In**. *(If your IT administrator enabled a fixed server passcode, you will see a passcode login box instead.)*

#### 1.2 Choosing Between Demo Data and a Fresh Clean Start
The software begins strictly clean with **zero pre-filled sample employees** so test names never pollute your real company files. The first time an Administrator signs in, the **Clean Installation Ready — Choose Your Setup** window appears with two buttons:
- **Load Demo Showcase (`demo.db`):** Loads a ready-made demonstration factory (*Apex Knitwear & Apparel Ltd.*) from `samples/demo.db` containing **100 employees**, company PNG logo, 3 company Bank/MFS accounts, Bank Advice signatories, custom payment method & custom role, a completed & locked month (**November 2026 — 100% Paid**), and an active month (**December 2026 — partial Paid**). Great for exploring and training your team!
- **Skip & Start Fresh Clean:** Keeps **0 employees** and **0 attendance/payroll records**, while leaving helpful default departments, shifts, and salary grades ready for your own company data.

> **Good to Know:** You are never stuck with your first choice. Anytime later, open **Backup & Restore** to click **Load Demo Data (`demo.db`)** for practice, or **Reset to Clean Defaults** to clear demo data and begin real company operations. Your user accounts and passwords stay untouched.

#### 1.3 Signing In Later as Staff & Two-Factor Verification (2FA)
- Regular team members (HR, Accounts, Supervisors) enter their **Username** and **Password**.
- If **Two-Factor Authentication (2FA)** is enabled on the account, a second step asks for the **6-digit code** from your Authenticator app (or click **Use Backup Recovery Code** to sign in with an unused `XXXX-XXXX` single-use recovery code).
- If the Admin required a password reset for a new user, the **Change Password** box appears right after login—enter a new password to continue.

---

<a id="chapter-2"></a>
### Chapter 2: Navigating the Workspace, Top Bar & Language Switch

1. **Left Sidebar Menu:** Move easily between all main modules:
   - **Dashboard**, **Employee Management**, **Attendance**, **OT Management**, **Bonus Management**, **Salary Sheet**, **Salary Slip**, **Reports**, **Settings**, and **Backup & Restore**.
   - *(You will only see the modules your Admin granted permission for.)*
2. **Top Header Controls:**
   - **Active Month & Year Selector:** Pick any month/year (e.g., `December 2026` or `November 2026`) to inspect or work on that cycle.
   - **Month Lock Badge (`Open` / `Locked`):** Shows instantly whether the selected month is editable (`Open`) or finalized (`Locked`). Clicking the badge jumps directly to **Monthly Payroll & Holidays**.
   - **Live Sync Indicator:** When multiple computers are logged in simultaneously, changes made by one colleague automatically appear on other screens within **15 seconds** (or click the sync icon anytime for instant refresh).
   - **Account Security Icon (Key Icon):** Open **Account Security** anytime to change your password or set up/manage **Two-Factor Authentication (2FA)**.
   - **Language Switch (`EN` / `বাংলা`):** Switch the interface between English and Bengali anytime without losing unsaved navigation context.
3. **Table Pagination & Page Size (`25 / 50 / 100 / All`):**
   - All large tables (Employees, Attendance Matrix, In-Out Sheet, Roster Chart, Staff Attendance, OT, Bonuses, Salary Sheet, Salary Slips, Reports, and Disbursement) display **25 rows per page** by default for fast browsing.
   - Switch temporarily between **25, 50, 100, or All** rows in any table footer (returns cleanly to 25 rows on reload or tab change). **Excel, CSV, Print/PDF exports, and Bulk Apply actions always operate on the full filtered dataset**, not just the current page.

---

<a id="chapter-3"></a>
### Chapter 3: Reading the Executive Dashboard (Daily vs. Monthly)

1. Click **Dashboard** in the left menu.
2. Use the top mode switch to toggle between:
   - **Daily Overview:** Designed for morning HR checks—defaults to today's date (or the latest recorded day in that month) and shows Present, Absent, Late, On Leave, Weekly Off, and Holiday counts, plus date forward/back arrows.
   - **Monthly Payroll:** Designed for Accounts & Management—displays total active staff, total regular & holiday overtime hours, total bonus & deductions, and total net payable salary.
3. **Charts & Breakdowns:** Inspect headcount and attendance distribution by **Department** and **Shift**.
4. **Alerts & Quick Drill-Down:** Click any employee row inside Late/Absent alerts or summary cards to open their full **Employee Profile Overlay** immediately—showing personal info, attendance history, and monthly salary details without leaving the screen.

---

## Part II — Organization Setup & Team Access

> Complete **Chapters 4–8** once when setting up your company. You can update them anytime later in **Settings**.

<a id="chapter-4"></a>
### Chapter 4: Company Profile, Logo, Currency & Language

1. Open **Settings → Company & Preferences**.
2. Enter your official **Factory / Company Name** and **Factory Address** (these print at the top of Payslips, Reports, and Bank Advice letters).
3. Click the **Company Logo** upload box and select a clean **`PNG`, `JPG`, or `WebP`** image of your company logo. *(Note: SVG vector files are not accepted for security—export as PNG or JPG first.)*
4. Set your **Currency Code** (e.g., `BDT`) and **Currency Symbol** (e.g., `৳`), plus default **Language** (`English` or `বাংলা`).
5. **Auto-Logout on Inactivity (Security Timeout):** Pick how long an inactive session remains open (`5 / 10 / 15 / 30 / 60` minutes, default **15 minutes**, or **Disabled**). When enabled, a **60-second countdown warning** appears before signing inactive operators out automatically.
6. Click **Save Company & Preferences**.

---

<a id="chapter-5"></a>
### Chapter 5: Payroll Formulas, Holidays & Locking a Month

#### 5.1 Global Defaults (`Settings → Payroll Defaults`)
These rules apply automatically to every new month:
1. **Default Weekly Holidays:** Check your company's standard weekend (e.g., `Friday`, or `Friday` + `Saturday`).
2. **OT Formula Mode:**
   - **Basic-Based:** Calculates hourly OT rate automatically from each employee's Basic Salary (standard formula: `Basic ÷ 208 × 2`, or your chosen multiplier).
   - **Fixed Rate:** Pays a fixed per-hour amount set per employee or default rule.
   - Also set **Holiday OT** multiplier/rate separately if weekend/festival work pays differently.
3. **Payable Days Mode:** Choose how monthly salary and absence deductions are calculated:
   - `Fixed 30 Days` (standard 30-day payroll month)
   - `Calendar Days` (28, 29, 30, or 31 depending on the month)
   - `Working Days` (excluding weekly/public holidays)
   - `Custom Days` (enter a specific denominator)
4. **Attendance Deduction Basis:** Choose whether absent days deduct from **Basic Salary** or **Gross Salary**.
5. **Default Attendance Bonus:** Enter the monthly bonus awarded to employees who maintain full attendance with zero absences/unexcused lates.
6. Click **Save**.

#### 5.2 Monthly Exceptions & Locking (`Settings → Monthly Payroll & Holidays`)
1. Select the month from the top bar if you need special rules for just one month (for example, an extra holiday or custom OT rate) and click **Save Month Config**.
2. Use **Sync Weekly Holidays** when needed to mark weekends cleanly across the attendance calendar—your manually assigned **Government Holidays (`G`)** and **Paid Leaves (`L`)** are always preserved safely.
3. **Lock Month (Finalizing Payroll):**
   - Once all attendance, OT, bonuses, and salary numbers are approved, click **Lock Month**.
   - **Identity Confirmation:** Locking or unlocking a payroll month prompts you to re-enter your current password (and 2FA code if enabled) to prevent unauthorized changes.
   - Locking stops anyone from accidentally editing attendance, OT, bonuses, or salary rules for that month.
   - **Important:** Even after a month is locked, Accounts can still mark salaries **Paid / Unpaid** and record payment references in **Bank & MFS Disbursement** (because bank transfers often happen after final approval).
   - Only an Admin (or permitted user) can click **Unlock Month** if a correction is required later.

---

<a id="chapter-6"></a>
### Chapter 6: Shifts, Night Allowance, Departments, Designations & Salary Grades

1. **Shifts & Schedules (`Settings → Shifts & Schedules`):**
   - Click **Add Shift** and fill in **Shift Code** (`D`, `E`, `N`), **Shift Name** (`Day Shift`, `Night Shift`), **Start Time**, **End Time**, **Break Minutes**, and **Grace Minutes** (late tolerance window, e.g., `15` minutes).
   - For overnight shifts (such as `22:00` to `06:00`), enable **Night Shift** and enter the **Night Allowance Rate** paid per night attended.
2. **Departments (`Settings → Departments`):**
   - Add, rename, or remove factory/office departments (e.g., `Cutting`, `Sewing`, `Finishing`, `Quality`, `HR & Admin`, `Accounts`).
3. **Designations (`Settings → Designations`):**
   - Maintain your job titles (e.g., `Sewing Operator`, `Line Chief`, `HR Executive`, `Accounts Officer`).
4. **Salary Structure / Grades (`Settings → Salary Structure`):**
   - Define salary grades for **Worker**, **Staff**, and **Officer** categories (Basic, House Rent, Medical, Transport, and Food/Other Allowance).
   - When adding an employee and picking their Grade, all salary components auto-fill immediately.
   - Need standard Bangladesh RMG minimum wage grades? Click **Reset to Gazette 2023** to load the official baseline grades in one click.

---

<a id="chapter-7"></a>
### Chapter 7: Banking, Custom Payment Methods, Company Accounts & Signatories

Open **Settings → Banking & Payment** to configure everything needed for salary payouts:

1. **Payment Methods:**
   - Five built-in channels are always available: **Bank Transfer**, **bKash**, **Nagad**, **Rocket**, and **Cash in Hand**.
   - Click **Add Payment Method** to create additional channels used by your company (for example, `Upay Payroll`, `Cheque`, or a specific mobile wallet). *(Channels currently assigned to employees cannot be deleted until employees are reassigned.)*
2. **Company Payroll Accounts (Source Accounts):**
   - Click **Add Account** to register each bank account or corporate MFS merchant wallet your company pays salaries *from*.
   - Enter **Account Label** (e.g., `DBBL Payroll Account`), **Payment Method**, **Bank / Provider Name**, **Branch Name**, **Account Holder Name**, **Account / Wallet Number**, and **Routing Number** (optional for MFS).
   - Check **Set as Default** on your primary payroll account so Bank Advice letters and payment modals pre-select it automatically.
3. **Bank Advice Signatories & Letter Defaults:**
   - Enter names and designations for **Prepared By**, **Checked By**, and **Authorized By**—these appear as signature blocks at the bottom of your A4 Bank Advice PDF letters.
   - Customize your default **Letter Subject** and **Footer Note** and click **Save**.

---

<a id="chapter-8"></a>
### Chapter 8: Creating User Accounts, Custom Roles & Security Controls

Open **Settings → Users & Roles** *(visible only to Administrators and users with System Manage permission)*.

#### 8.1 Built-in & Custom Roles (`Roles & Permissions`)
- Built-in roles include **Admin**, **HR**, and **Accounts**.
- To create a specialized role (e.g., `Floor Supervisor`, `Compliance Auditor`), click **Create Role**, enter a name, and set **None**, **View**, or **Manage** for each of the 9 modules:
  `Dashboard`, `Employees`, `Attendance`, `Overtime`, `Bonus`, `Payroll`, `Reports`, `Organization`, `System`.
- *Privacy Protection:* Limited roles automatically mask sensitive fields like employee NID, phone numbers, and bank account details where appropriate.

#### 8.2 User Accounts (`User Accounts`)
1. Click **Add User**.
2. Enter **Username**, **Display Name**, **Role**, and a strong initial **Password**.
3. **Department Scope:** Leave unchecked for company-wide access, or select specific departments (e.g., only `Sewing` and `Finishing`) to restrict that user strictly to their assigned floors.
4. Click **Save User**.

#### 8.3 Two-Factor Authentication (2FA), Re-Authentication & Session Security
- **Optional 2FA for All Accounts:** Any database user (including Admin) can click the **Key icon** in the top header → **Two-Factor Auth (2FA)** tab to scan a QR code with Google Authenticator, Microsoft Authenticator, or Authy. After verifying your current password and 6-digit code, you receive **8 single-use backup recovery codes (`XXXX-XXXX`)** to copy or download as `.txt` for emergencies. You can also regenerate backup codes or disable 2FA from the same tab.
- **Admin Reset 2FA:** If a user loses their phone and backup codes, open **Users Directory**, click **Reset 2FA** beside their account (`2FA On` indicator shown), and confirm.
- **Sensitive Action Re-Authentication (`Confirm Your Identity`):** High-risk operations—locking/unlocking payroll months, Bank & MFS disbursements & Bank Advice, managing users/roles/2FA resets, and downloading backups, restoring data, or resetting the database—require confirming your current password (and 2FA code if active). Destructive restore/reset actions require a fresh verification each time.
- **Account Lockout Protection:** Entering 5 wrong passwords or wrong 2FA codes locks an account for 15 minutes; an Admin can click **Unlock** anytime.
- **Force Password Reset / Deactivate:** Require a staff member to pick a new password at next login, or deactivate accounts when staff leave.
- **Active Sessions & Comprehensive Audit Trail:** View currently logged-in browsers/devices and click **Force Logout** to sign someone out remotely. Under **Sessions & Logs**, review sign-ins, failed attempts, 2FA setups/resets, idle auto-logouts, and re-authentication checks chronologically.

---

## Part III — Daily Workforce, Attendance & Biometric Operations

<a id="chapter-9"></a>
### Chapter 9: Employee Directory, Full Profiles, Banking Details & Excel Import

Open **Employee Management** from the left menu.

#### 9.1 Browsing & Filtering
- Switch between **Table View** and **Card View** (with **25 rows per page** default pagination and quick `25 / 50 / 100 / All` page-size switching).
- Filter by **Category** (`Worker` / `Staff` / `Officer`), **Department**, **Status** (`Active` / `Inactive`), **Shift**, or search by ID, Name, Phone, or Punch Card ID.
- Click any employee name or ID to open their full **Profile Overlay** (including monthly salary history and attendance summary).

#### 9.2 Adding or Editing an Employee (`Add Employee`)
1. Click **Add Employee**.
2. **Identity & Job Info:**
   - **Employee ID** (e.g., `EMP-1001`) and **Biometric Punch Card ID** (numeric ID matching their fingerprint/card machine ID, e.g., `1001`).
   - Full Name, Father/Mother/Spouse Name, Mobile Number, NID, Date of Birth, Blood Group, Education, Joining Date, Address, Emergency Contact, and Nominee details.
   - Upload an optional **Profile Photo** (`PNG`, `JPG`, `WebP`).
   - Select **Category**, **Department**, **Designation**, **Default Shift**, **Weekly Off-Day**, and **Salary Grade** (auto-fills Basic + Allowances; you can fine-tune individual numbers if needed).
3. **Banking & Payment Details:**
   - Choose **Payment Method** (`Bank Transfer`, `bKash`, `Nagad`, `Rocket`, `Cash in Hand`, or a custom method).
   - Fill in **Bank / Provider Name**, **Branch**, **Account Holder Name**, **Account / Wallet Number**, and **Routing Number** (click the eye icon in tables to unmask/mask account numbers safely).
4. Click **Save Employee**.

#### 9.3 Bulk Import & Bulk Assignment
- **Import Excel:** Click **Import Excel** → **Download Sample Template**, fill in employee rows in Excel, upload the `.xlsx` / `.xls` / `.csv` file (up to 15 MB), inspect the validation preview, and confirm import.
- **Bulk Actions:** Select checkboxes next to multiple employees to change **Default Shift** or **Weekly Off-Day** all at once, or click **Export Excel** to download the current filtered directory.

---

<a id="chapter-10"></a>
### Chapter 10: Daily Attendance Matrix, Status Codes & Bulk Marking

Open **Attendance → Daily Attendance** to manage day-by-day attendance for the selected month.

#### 10.1 Understanding Attendance Codes
- **`P`** — **Present:** Normal working day (shows green).
- **`A`** — **Absent:** Unexcused absence (deducted according to your Attendance Deduction rule).
- **`H`** — **Half Day:** Counts as `0.5` effective present day.
- **`W`** — **Weekly Off:** Scheduled weekend/rest day.
- **`L`** — **Paid Leave:** Approved leave with full pay.
- **`G`** — **Public / Govt Holiday:** National or festival holiday (working on a `G` day earns Holiday OT).

#### 10.2 Editing Any Single Cell
1. Switch between **Detailed** and **Compact** matrix view, and filter by Department, Category, Shift, or exceptions (e.g., *Late*, *Has OT*, *Missing IN/OUT Time*).
2. Click any employee's day cell to open the **Edit Attendance, IN/OUT Time & OT** dialog:
   - Choose the status code (`P`, `A`, `H`, `W`, `L`, `G`).
   - Enter or click **Fill Shift Time** to populate **IN Time** and **OUT Time**.
   - Review automatically calculated **Late Minutes**, **Net Worked Hours**, and click **Auto Calculate** beside **Regular OT (hrs)** or enter **Holiday OT (hrs)** manually.
3. Click **Save**.

#### 10.3 Fast Bulk Actions & Cleaning Advance Entries
- Click **All P** in a row's Quick column (or use the header bulk tools) to mark present days quickly without typing cell-by-cell.
- Accidentally recorded attendance for upcoming future dates? Click **Clear Future Attendance** and pick the cut-off date to remove premature future rows safely.

---

<a id="chapter-11"></a>
### Chapter 11: In-Out Sheet, Shift Roster Chart & Automatic Night Allowance Sync

Inside **Attendance**, explore the other three specialized sub-tabs:

1. **In-Out Sheet:**
   - Focuses on exact **Clock-In** and **Clock-Out** timestamps, late arrivals, early-outs, and worked hours for any single chosen day—ideal for daily gate/timekeeper verification and printing.
2. **Roster Chart:**
   - Assigns or overrides daily shifts (`D`, `E`, `N`, or `OFF` Weekly Off) per employee across the entire month.
   - Click **Sync from Roster** whenever roster assignments are updated:
     - Updates Weekly Off (`W`) slots cleanly while preserving `G` (Govt Holidays) and `L` (Approved Leaves).
     - Counts every night an employee worked on a shift marked **Night Shift** and automatically populates their **Night Allowance** in Bonus Management.
3. **Staff Attendance List:**
   - Displays a summary row per employee showing total Present, Absent, Half-Day, Leave, Holiday, Weekly Off, Late Minutes, Night Shifts, OT Hours, and Effective Payable Days—great for quick month-end auditing.

---

<a id="chapter-12"></a>
### Chapter 12: Importing Biometric Machine Logs (`ZKTeco`, `AttendGate`, `Excel`)

Save hours of manual typing by uploading punch data straight from your attendance devices:

1. Go to **Attendance** and click **Punch Import (ZKTeco / Biometric)** *(or **Import Attendance Excel** if you already have a pre-summarized attendance spreadsheet)*.
2. Choose your file (up to **15 MB**):
   - **ZKTeco USB logs:** `1_attlog.dat`, `.txt`, or `.log`
   - **AttendGate CSV:** Daily or ERP punch exports *(superseded/ineffective entries are automatically filtered out)*
   - **Spreadsheets:** ZKBioTime / ZKTime.Net / Excel (`.xlsx`, `.xls`, `.csv`)
3. **What the Importer Automatically Calculates:**
   - Matches each punch to an employee using their **Biometric Punch Card ID**.
   - Recognizes **Overnight / Night Shift punches** (pairing late-night `IN` with the next morning's `OUT`).
   - Calculates **Late Minutes** after deducting the shift's **Grace Minutes**.
   - Computes **Regular OT** and **Holiday OT** (on `W` or `G` days).
4. Review the preview summary (matched staff, unmatched IDs if any, total records) and click **Confirm Import** to save all records into the active month.
5. *(To test this right away without a machine, try uploading the included sample file `samples/1_attlog.dat`!)*

---

## Part IV — Overtime, Bonuses, Salary Calculation & Payslips

<a id="chapter-13"></a>
### Chapter 13: Overtime Review, Extra OT Adjustments & Double-OT Alerts

1. Open **OT Management** from the left menu.
2. Review every employee's row:
   - Attendance-based **Regular OT Hours** & **Holiday OT Hours**
   - Calculated **OT Rate per Hour**
   - Total Overtime Earnings
3. **Adding Extra / Manual OT Hours:**
   - Enter additional approved hours in **Extra Regular OT** or **Extra Holiday OT** directly on the row and save (negative adjustments are also supported if needed).
   - Or click **Import Excel** to upload bulk extra OT adjustments from a spreadsheet.
4. **Compliance Monitoring & Exports:** Filter to highlight high/double-OT risk employees and export via **Print / PDF**, **Excel**, or **CSV**.

---

<a id="chapter-14"></a>
### Chapter 14: Bonuses, Attendance Bonus Overrides, Allowances & Deductions

1. Open **Bonus Management** from the left menu.
2. Each employee row manages:
   - **Attendance Bonus** *(auto-awarded if eligible; enter a custom amount in **Override** if you want to grant/waive it manually for one person)*
   - **Night Allowance** *(auto-synced from Night Shifts, or editable)*
   - **Festival Bonus** (e.g., Eid / Puja bonus)
   - **Production / Performance Bonus**
   - **Other Bonus**
   - **Other Deduction** + **Deduction Note** *(use this for salary advances, loan installments, canteen bills, or penalties—the Note prints on Payslips and Deduction Reports)*
3. **Applying a Bonus to Many Employees at Once (`Bulk Apply Bar`):**
   - Filter by Department or Category (e.g., all `Workers`).
   - In the top bulk bar, choose the field (e.g., `Festival Bonus`), pick **`Set`** (replace value) or **`Add`** (add on top), type the amount, and click **Apply to Filtered**.
4. You can also click **Import Excel** to upload monthly bonuses or advance deductions in bulk.

---

<a id="chapter-15"></a>
### Chapter 15: Reviewing & Verifying the Monthly Salary Sheet

1. Open **Salary Sheet** from the left menu.
2. Confirm the top bar shows the intended Month & Year.
3. Review every column: Basic, House Rent, Medical, Transport, Other Allowances, **Gross Salary**, Payable Days / Absent Deduction, Regular & Holiday OT Pay, Total Bonus, Other Deductions, and **Net Payable Salary**.
4. Toggle **Compact** or sticky headers when checking large workforces, and filter by Department, Category, or search name/ID.
5. Click the **Payslip icon** on any row to jump directly to that employee's payslip, or export the full sheet as **Print / PDF**, **Excel (`.xlsx`)**, or **CSV**.

---

<a id="chapter-16"></a>
### Chapter 16: Printing Individual & Batch Salary Slips (Payslips)

1. Open **Salary Slip** from the left menu.
2. Choose **Single Employee** mode (with **Prev / Next** arrows to step through staff quickly) or **All / Filtered Employees** mode to prepare a batch print packet.
3. Every Payslip includes:
   - Company name, address, and uploaded **Company Logo**
   - Employee ID, Name, Department, Designation, Grade, Payment Method, and Attendance summary
   - Itemized Earnings vs. Itemized Deductions and **Net Payable** in numbers and words
   - Live **Disbursement Status** (`Paid` or `Unpaid`, payment date, and transaction reference when paid)
   - Signature lines for Employee & Authorized Signatory
4. Click **Print / Download PDF** to print on paper or save cleanly as PDF.

---

## Part V — Salary Payment, Bank Advice & Reporting

<a id="chapter-17"></a>
### Chapter 17: Step-by-Step Salary Disbursement (`Bank & MFS Disbursement`)

Once salary numbers are verified, pay employees and track who has received money:

1. Open **Reports** → click the **Bank & MFS Disbursement** tab.
   *(If you haven't added a company bank/MFS source account yet, follow the banner link to **Settings → Banking & Payment** first.)*
2. Use the filter pills to view everyone or narrow down by:
   - **Payment Channel:** `All`, `Bank Transfer`, `bKash`, `Nagad`, `Rocket`, custom methods (like `Upay Payroll`), or `Cash in Hand`
   - **Disbursement Status:** `All`, `Paid`, or `Unpaid`
3. Check the KPI summary cards at the top: **Total Net Payable**, **Already Paid**, and **Remaining Unpaid**.
4. After sending money via your bank portal, MFS bulk sheet, or cash counter:
   - Click **Mark Paid** on a single row—OR tick multiple employees and click **Mark Paid (N)** at the top.
   - In the confirmation window, choose the **Company Source Account**, set the **Payment Date**, and enter the **BEFTN / EFT / Transaction Reference Number** (optional note supported).
   - Click **Confirm Paid** and complete the **Identity Verification** prompt (password + 2FA code if active).
5. Made a mistake on someone's status? Click **Revert** / **Revert Unpaid** on that employee or selection to switch them back to `Unpaid` cleanly.

---

<a id="chapter-18"></a>
### Chapter 18: Generating Official A4 Bank Advice Letters (PDF) & Bank Excel

1. Inside **Reports → Bank & MFS Disbursement**, select the payment channel you are sending to the bank (for example, **Bank Transfer**).
2. **Download Spreadsheet for Bank Portal:** Click **Excel** to export a clean table of Employee ID, Name, Department, Account Holder, Account Number, Routing Number, and Net Payable amount.
3. **Print Official Bank Advice Letter:** Click **Bank Advice (PDF)** and confirm your identity when prompted:
   - Pick which **Company Payroll Account** the bank should debit.
   - Review or edit the **Letter Subject**, **Body / Instruction**, and **Footer Note** right inside the preview modal.
   - Check the automatically calculated **Grand Total in Words** (e.g., *Taka One Million ... Only*) and the **Prepared By / Checked By / Authorized By** signature blocks at the bottom.
   - Click **Print / Save A4 PDF** to print on company letterhead or save as PDF for bank submission.

---

<a id="chapter-19"></a>
### Chapter 19: Complete Guide to All 14 Reports & Multi-Sheet Exports

Open **Reports** to access 14 specialized business reports *(visible based on your role permissions)*:

1. **Executive Top Sheet** — One-page financial overview by department/category for senior management.
2. **Monthly Salary** — Full itemized monthly salary register.
3. **Bank & MFS Disbursement** — Payment tracking workbench & A4 Bank Advice generator.
4. **By Category** — Cost breakdown comparing `Workers`, `Staff`, and `Officers`.
5. **By Department** — Payroll cost and headcount totals per department.
6. **Line, Shift & Grade** — Flexible grouping by section/line, shift, or salary grade.
7. **Attendance Report** — Switch between full **Month**, **Custom Date Range**, or **Single Day** (with Absent/Late/Leave filters).
8. **Overtime (OT)** — Detailed Regular OT, Holiday OT, Extra OT, and total OT cost per employee.
9. **Bonus Report** — Breakdown of Attendance, Festival, Production, Night Allowance, and Other bonuses.
10. **Deduction Report** — Absence deductions, Other deductions, and Deduction Notes.
11. **Compliance Audit** — Automated audit highlighting underage risks (<18), missing NID/Nominee/Emergency Contact, high absence, and excessive monthly OT (52+ hrs).
12. **Multi-Month Comparison** — Side-by-side payroll and headcount trends across multiple months.
13. **Salary History** — Multi-month salary statement for any individual employee.
14. **Employee Directory** — Complete master contact, job, and payment directory.

**Exporting Options:**
- On any report tab, click **Excel (`.xlsx`)**, **CSV**, or **Print / PDF**.
- Click **Export All Reports** to download a single **Multi-Sheet Excel Workbook** containing every unlocked report on its own formatted worksheet.

---

## Part VI — Backups, Data Reset, Monthly Closing & FAQ

<a id="chapter-20"></a>
### Chapter 20: Backups (`.db` / `.json`), Restoring Data, `demo.db` & Selective Reset

Open **Backup & Restore** from the left menu. Your records are stored permanently on the server—not in temporary browser storage. Downloading backups, restoring snapshots, and running resets require confirming your identity (password + 2FA code if enabled), with a fresh single-use check for destructive restore/reset operations.

#### 20.1 Downloading Backups
- **Download Database (`.db`):** Downloads an exact live copy of your server database file (recommended for full archival and server migration).
- **Export JSON (`.json`):** Downloads a human-readable portable backup file.

#### 20.2 Restoring From a Backup
Click **Select Backup (`.db` / `.json`)**, choose your file, and select how to restore:
- **Full Replace (Recommended):** Replaces current payroll records completely with the backup snapshot.
- **Replace & Merge:** Updates matching records from the backup while keeping newer employees/data added afterward.
*(In both modes, your current login accounts, passwords, 2FA settings, and active sessions remain untouched.)*

#### 20.3 Loading Demo Showcase (`demo.db`) or Returning to Clean Defaults
- **Load Demo Showcase (`demo.db`):** Click **Load Demo Data (`demo.db`)** anytime to test or showcase the system with 100 sample employees and 2 months of payroll/disbursement data.
- **Reset to Clean Defaults:** Ready to enter real company records after testing? Click **Reset to Clean Defaults** to clear all demo employees, attendance, company bank accounts, and payroll logs back to zero while restoring clean default departments, grades, and shifts.

#### 20.4 Custom Data Reset (Selective Wipe with Automatic Safety Backup)
Need to wipe only one month's attendance or clear a single module without erasing everything?
1. Scroll to **Custom Data Reset**.
2. Optionally set **Reset Scope** to **one specific month** (or leave on **All Months**).
3. Check the categories you want cleared (e.g., *Attendance Logs & Shift Rosters*, or *OT, Bonus & Deduction Adjustments*).
4. Click **Backup & Reset Selected**:
   - **Built-in Safety Guarantee:** The system automatically downloads and verifies a complete **`.db`** backup file to your computer *before* erasing a single selected row.
5. Check the **Audit Logs** table at the bottom anytime to see who ran locks, restores, or resets and when.

---

<a id="chapter-21"></a>
### Chapter 21: Monthly Payroll Closing Checklist (Standard Routine)

Follow these 7 steps at the end of every month to close payroll without errors:

1. **Confirm Workforce Changes:** Check **Employee Management** to ensure new joiners have Grade, Shift, Punch ID, and Bank/MFS details, and separated staff are marked `Inactive`.
2. **Finalize Attendance & Leaves:** Verify all **Attendance** codes (`P`, `A`, `H`, `W`, `L`, `G`), import final **ZKTeco / AttendGate / Excel** punch logs, and ensure `G` holidays are marked.
3. **Sync Shift Roster & Night Allowance:** Open **Attendance → Roster Chart** and click **Sync from Roster** so overnight shift counts match Night Allowances.
4. **Apply OT, Bonuses & Deductions:** Enter any manual extra OT in **OT Management**, and confirm Attendance Bonus overrides, Festival/Production bonuses, and advance deductions (+ Notes) in **Bonus Management**.
5. **Audit & Verify:** Inspect **Salary Sheet**, check **Reports → Compliance Audit** for missing info or OT alerts, and spot-check **Salary Slips**.
6. **Lock Month:** Open **Settings → Monthly Payroll & Holidays** and click **Lock Month** so finalized calculations cannot be altered accidentally.
7. **Pay & Archive:** Open **Reports → Bank & MFS Disbursement**, print **Bank Advice (PDF)** / download bank Excel, transfer funds, mark employees **Paid** with transaction references, and download a fresh **`.db` Backup** in **Backup & Restore**.

---

<a id="chapter-22"></a>
### Chapter 22: Frequently Asked Questions (FAQ) & Quick Fixes

- **Q: Can we mark employees `Paid` after locking the month?**  
  **A:** Yes! Locking a month protects attendance, OT, bonuses, and salary calculations from accidental edits, while still allowing Accounts to print Bank Advice letters and update **Paid / Unpaid** disbursement status and reference numbers.
- **Q: Why won't my company logo or employee photo upload?**  
  **A:** Only standard raster image formats (**PNG, JPG, WebP, GIF**) are accepted. If your logo is an `.svg` file, export it as `.png` first and upload again.
- **Q: My biometric Excel file won't upload—why?**  
  **A:** Individual upload files are limited to **15 MB**. If your export covers many months, split it to upload one month or department at a time.
- **Q: I started with `demo.db`—how do I start using my real company data safely?**  
  **A:** Open **Backup & Restore**, click **Reset to Clean Defaults** (it leaves your admin login intact and zeroes all sample records), then configure **Settings** for your real company.
- **Q: How do I reset only one month's attendance without deleting employees?**  
  **A:** Go to **Backup & Restore → Custom Data Reset**, pick that month in **Reset Scope**, select **Attendance Logs & Shift Rosters**, and click **Backup & Reset Selected**. A full safety backup downloads automatically first.
- **Q: A staff member forgot their password or locked their account after 5 wrong tries—what should I do?**  
  **A:** An Administrator can open **Settings → Users & Roles**, click **Unlock** (if locked), and use **Reset** (Force Password Reset) or set a new temporary password.
- **Q: A user lost their phone and cannot enter their 2FA code—how do they log back in?**  
  **A:** First, they can use one of their 8 saved **Backup Recovery Codes** (`XXXX-XXXX`). If none remain, an Administrator can click **Reset 2FA** next to that account under **Settings → Users & Roles**.
- **Q: Why does the system ask for my password again when locking a month, paying salaries, or downloading a backup?**  
  **A:** That is **Sensitive Action Re-Authentication**—a security safeguard ensuring that even if someone leaves a logged-in screen unattended briefly, critical payroll, banking, user, and backup actions remain protected.
- **Q: Why do tables show 25 rows by default—do Excel exports or Bulk Apply only include those 25 rows?**  
  **A:** No! Only the on-screen view is paginated (switchable to `25 / 50 / 100 / All`). Every **Excel/CSV/PDF export** and **Bulk Apply** tool automatically processes **all matching employees** across every page.
