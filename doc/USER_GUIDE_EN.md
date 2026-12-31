# Complete User Guide (English Edition)
### Corporate HR, Attendance & Payroll Management System — Easy Step-by-Step Handbook

Welcome! This handbook is written in simple, everyday language for **Business Owners, Administrators, HR Officers, Accounts Teams, and Department Supervisors**. You do not need any technical background—every chapter walks you step by step from logging in on day one to closing monthly salaries, printing Bank Advice letters, and backing up your records safely.

> **Other Guides:**  
> - **বাংলা গাইড (Bengali Edition):** [USER_GUIDE_BN.md](USER_GUIDE_BN.md)  
> - **Overview:** [README.md](../README.md) · **Setup Guide:** [INSTALL.md](INSTALL.md)

---

## Which Chapters Should I Read?

- **Business Owner / Admin:** Read **Part I**, complete **Part II (Chapters 4–8)** once on day one, and check **Chapter 24 (Backups & Reset)**.
- **HR Officer / Timekeeper:** Focus on **Chapters 9–12** (Employees, Documents, Daily Attendance, Shift Roster, Biometric Uploads), **Chapter 14** (Leaves), and **Chapter 23** (Compliance Check).
- **Accounts & Payroll Officer:** Focus on **Chapters 13–22** (Overtime, Bonuses, Loans, Increments, Final Settlement, Salary Sheet, Payslips, Bank & MFS Payments, Bank Advice Letters) and **Chapter 25** (Monthly Closing Checklist).
- **Department / Floor Supervisor:** Use **Chapters 2, 10, and 11** for your assigned department.

---

## Table of Contents

### Part I — Getting Started
- [Chapter 1: First Login, Clean Start & Demo Data](#chapter-1)
- [Chapter 2: Moving Around the Screen & Switching Languages](#chapter-2)
- [Chapter 3: Reading the Dashboard (Today & This Month)](#chapter-3)

### Part II — One-Time Company Setup
- [Chapter 4: Company Name, Logo, Currency & Language](#chapter-4)
- [Chapter 5: Salary Rules, Tax, PF, Late Policy & Locking a Month](#chapter-5)
- [Chapter 6: Shifts, Night Allowance, Departments, Designations & Grades](#chapter-6)
- [Chapter 7: Banking, Payment Methods, Company Accounts & Signatories](#chapter-7)
- [Chapter 8: User Accounts, Roles, Two-Step Login (2FA) & Safety](#chapter-8)

### Part III — Employees, Attendance & Biometric Machines
- [Chapter 9: Adding Employees, Profiles, Documents & Excel Upload](#chapter-9)
- [Chapter 10: Daily Attendance Sheet & Simple Attendance Codes](#chapter-10)
- [Chapter 11: In-Out Sheet, Shift Roster & Night Allowance](#chapter-11)
- [Chapter 12: Uploading Biometric Machine Logs (`ZKTeco`, `AttendGate`, `Excel`)](#chapter-12)

### Part IV — Overtime, Leaves, Bonuses, Loans & Changes
- [Chapter 13: Overtime (OT) Review & Extra Hours](#chapter-13)
- [Chapter 14: Leave Management](#chapter-14)
- [Chapter 15: Bonuses, Allowances & Other Deductions](#chapter-15)
- [Chapter 16: Advances & Loans (Monthly Installments)](#chapter-16)
- [Chapter 17: Increments, Promotions & Salary Arrears](#chapter-17)
- [Chapter 18: Full & Final Settlement (When an Employee Leaves)](#chapter-18)

### Part V — Salary Sheet, Payslips, Payments & Reports
- [Chapter 19: Checking the Monthly Salary Sheet](#chapter-19)
- [Chapter 20: Printing Individual & Group Salary Slips](#chapter-20)
- [Chapter 21: Paying Salaries (`Bank & MFS Disbursement`)](#chapter-21)
- [Chapter 22: Printing Official A4 Bank Advice Letters & Bank Excel](#chapter-22)
- [Chapter 23: Complete List of All 27 Reports & Exports](#chapter-23)

### Part VI — Backups, Monthly Closing & Help
- [Chapter 24: Backups, Restoring Data, Demo Data & Clearing Old Data](#chapter-24)
- [Chapter 25: Monthly Payroll Closing Checklist](#chapter-25)
- [Chapter 26: Common Questions & Quick Answers](#chapter-26)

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
- **Load Demo Data (`demo.db`):** Loads a complete sample company (**Apex Knitwear & Apparel Ltd.**) with **100 sample employees**, a company logo, 3 company Bank/MFS accounts, Bank Advice signatories, a custom payment method & role, two payroll months (**November 2026 — locked & paid** and **December 2026 — open & partially paid**), plus sample **leaves, loans with installments, recurring allowances/deductions, arrears, increments/promotions, Provident Fund records, Full & Final settlements, and 6 sample PDF documents**. This is the easiest way to learn the software or train your staff.
- **Skip & Start Fresh:** Starts with **0 employees** while keeping helpful default departments, shifts, and salary grades ready so you can enter your real company right away.

> **Don't Worry About Choosing Wrong:** Anytime later, go to **Backup & Restore** to click **Load Demo Data (`demo.db`)** for practice, or **Reset to Clean Defaults** to wipe sample data and start using your real company records. Your login accounts and passwords are never deleted.

#### 1.3 Logging In Later (and Two-Step Login)
- Regular staff enter their **Username** and **Password**.
- If **Two-Step Login (2FA)** is turned on for an account, enter the **6-digit code** shown in your phone's authenticator app (or click **Use Backup Recovery Code** to use one of your saved `XXXX-XXXX` emergency codes).
- If the Admin asked you to pick a new password, a **Change Password** window appears right after login.

---

<a id="chapter-2"></a>
### Chapter 2: Moving Around the Screen & Switching Languages

1. **Left Menu (14 Sections):**
   - **Dashboard**, **Employee Management**, **Attendance**, **Leave Management**, **OT Management**, **Bonus Management**, **Advance & Loans**, **Increments & Promotions**, **Full & Final Settlement**, **Salary Sheet**, **Salary Slip**, **Reports**, **Settings**, and **Backup & Restore**.
   - *(You will only see the sections your Admin has allowed for your role.)*
2. **Top Bar Controls:**
   - **Month & Year Picker:** Switch between months (for example, `December 2026` or `November 2026`) anytime.
   - **Month Status Badge (`Open` / `Locked`):** Tells you right away if a month can still be edited (`Open`) or is finalized (`Locked`). Click it to jump to **Monthly Payroll & Holidays**.
   - **Live Refresh:** When multiple office computers work together, updates appear automatically every **15 seconds**. You can also click the refresh icon anytime.
   - **Key Icon (Account Security):** Change your password or set up **Two-Step Login (2FA)**.
   - **Language Button (`EN` / `বাংলা`):** Switch the entire screen between English and Bengali with one click.
   - **Safe Page Memory:** Refreshing the page keeps you logged in and returns you to the exact screen or payslip you were viewing. Your browser's Back and Forward buttons work normally too.
3. **Pages in Long Lists (`25 / 50 / 100 / All`):**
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

## Part II — One-Time Company Setup

> An Administrator usually completes **Chapters 4–8** once on day one. You can adjust any setting later.

<a id="chapter-4"></a>
### Chapter 4: Company Name, Logo, Currency & Language

1. Open **Settings → Company & Preferences**.
2. Type your official **Factory / Company Name** and **Address** (these appear at the top of payslips, reports, and Bank Advice letters).
3. Click the **Company Logo** box to upload a **`PNG`, `JPG`, or `WebP`** image. *(If your logo is an SVG file, save it as PNG or JPG first.)*
4. Choose your **Currency** (e.g., `BDT` / `৳`) and default **Language** (`English` or `বাংলা`).
5. **Auto-Logout When Idle:** Choose how long an unattended computer stays signed in (`5 / 10 / 15 / 30 / 60` minutes, default **15 minutes**, or **Disabled**). A **60-second warning** counts down before signing out.
6. Click **Save Company & Preferences**.

---

<a id="chapter-5"></a>
### Chapter 5: Salary Rules, Tax, PF, Late Policy & Locking a Month

#### 5.1 Default Company Rules (`Settings → Payroll Defaults`)
These rules apply automatically to every new month:
1. **Default Weekly Holidays:** Tick your regular weekend (e.g., `Friday`, or `Friday` + `Saturday`).
2. **Overtime (OT) Calculation:**
   - **Basic-Based:** Calculates each person's hourly rate from their Basic Salary (standard formula: `Basic ÷ 208 × 2`, or your preferred multiplier).
   - **Fixed Rate:** Uses a fixed amount per hour.
   - Set a separate **Holiday OT** rate or multiplier if weekend/holiday work pays more.
3. **How Payable Days Are Counted:** Pick `Fixed 30 Days`, `Calendar Days` (28–31), `Working Days`, or `Custom Days`.
4. **Absence Deduction Basis:** Choose whether missed days deduct from **Basic Salary** or **Gross Salary**.
5. **Default Attendance Bonus:** Enter the monthly bonus for employees with full attendance.
6. **Income Tax (TDS), Provident Fund (PF) & Late Policy:** In the same tab, set up:
   - **Income Tax (TDS):** Turn on automatic monthly tax calculation with yearly tax-free limits and percentage slabs.
   - **Provident Fund (PF):** Choose employee and company contribution percentages (based on `Basic` or `Gross`).
   - **Late Penalty:** Decide how many late days equal a deduction (for example, 3 late days = 1 day deduction) and the maximum penalty days per month.
7. Click **Save**.

#### 5.2 Special Monthly Rules & Locking (`Settings → Monthly Payroll & Holidays`)
1. If one specific month needs a different holiday or OT rate, change it and click **Save Month Config**.
2. Click **Sync Weekly Holidays** to refresh weekend markings across the calendar—your **Government Holidays (`G`)** and **Approved Leaves (`L`)** are kept safe.
3. **Locking a Month (Finalizing Payroll):**
   - Once all attendance, OT, bonuses, and salary numbers are approved, click **Lock Month**.
   - Enter your current password (and 2FA code if active) to confirm.
   - Locking protects that month from accidental edits to attendance, OT, bonuses, or salary rules.
   - **Good News:** Even after locking, Accounts can still mark salaries **Paid / Unpaid** and add bank reference numbers under **Bank & MFS Disbursement**.
   - Only an Admin (or permitted user) can click **Unlock Month** if a fix is needed later.

---

<a id="chapter-6"></a>
### Chapter 6: Shifts, Night Allowance, Departments, Designations & Grades

1. **Shifts & Schedules (`Settings → Shifts & Schedules`):**
   - Click **Add Shift** and fill in **Code** (`D`, `E`, `N`), **Name** (`Day Shift`, `Night Shift`), **Start Time**, **End Time**, **Break Minutes**, and **Grace Minutes** (late allowance, e.g., `15` minutes).
   - For overnight shifts (like `22:00` to `06:00`), tick **Night Shift** and enter the **Night Allowance Rate** paid per night.
2. **Departments (`Settings → Departments`):** Add, rename, or remove departments (e.g., `Cutting`, `Sewing`, `Finishing`, `Quality`, `HR & Admin`, `Accounts`).
3. **Designations (`Settings → Designations`):** Manage job titles (e.g., `Operator`, `Line Chief`, `HR Officer`, `Manager`).
4. **Salary Structure (`Settings → Salary Structure`):**
   - Create salary grades for **Workers**, **Staff**, and **Officers** (Basic, House Rent, Medical, Transport, Other Allowance). Picking a Grade when adding an employee fills in all salary numbers automatically.
   - Click **Reset to Gazette 2023** to load standard Bangladesh RMG minimum wage grades in one click.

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
### Chapter 8: User Accounts, Roles, Two-Step Login (2FA) & Safety

Open **Settings → Users, Roles & Security** *(visible to Admins and authorized managers)*.

#### 8.1 Roles & Permissions
- Start with **Admin**, **HR**, and **Accounts**, or click **Create Role** to make custom roles (such as `Floor Supervisor`).
- Choose **None**, **View**, or **Manage** for each of the **15 sections**:
  `Dashboard`, `Employees`, `Attendance`, `Leaves`, `Overtime`, `Bonus`, `Loans`, `Increments`, `Settlements`, `Payroll`, `Reports`, `Organization`, `System`, `Users & Security`, `Backup`.
- **Automatic Privacy:** If a role does not allow seeing personal or salary details, phone numbers, NID, e-TIN, bank numbers, and salary amounts are hidden automatically.

#### 8.2 Adding Team Members (`User Accounts`)
1. Click **Add User**.
2. Enter **Username**, **Display Name**, **Role**, and a strong starting **Password**.
3. **Department Limit (Optional):** Tick specific departments (for example, only `Sewing`) to limit that user strictly to their own area, or leave blank for all departments.
4. Click **Save User**.

#### 8.3 Two-Step Login (2FA) & Everyday Safety
- **Turn On 2FA:** Click the **Key icon** in the top bar → **Two-Factor Auth (2FA)**. Scan the QR code with Google Authenticator, Microsoft Authenticator, or Authy, confirm with your password and 6-digit code, and **save your 8 emergency backup codes (`XXXX-XXXX`)** safely. Each 6-digit code can be used only once.
- **Lost Phone:** If a user loses both their phone and backup codes, an Admin can open **User Accounts** and click **Reset 2FA** beside their name.
- **Confirming Important Actions:** Before locking/unlocking a month, paying salaries, printing Bank Advice letters, editing users/roles/2FA, taking backups, restoring data, resetting data, or loading demo data, the screen asks for your current password (and 2FA code if enabled) to protect your company.
- **Wrong Password Protection:** 5 wrong tries lock an account for 15 minutes. Admins can click **Unlock** anytime.
- **Remote Logout & History:** Under **Sessions & Logs**, see who is currently logged in, force-logout any device if needed, and check the full log of logins and security events.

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
   - Choose **Category**, **Department**, **Designation**, **Default Shift**, **Weekly Off**, **Salary Grade** (auto-fills Basic & Allowances), and optional **PF**, **Tax/e-TIN**, and **OT eligibility** settings.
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
### Chapter 10: Daily Attendance Sheet & Simple Attendance Codes

Open **Attendance → Daily Attendance**:

1. **The 6 Attendance Codes:**
   - **`P`** — **Present** (normal working day)
   - **`A`** — **Absent** (deducted per your absence rule)
   - **`H`** — **Half Day** (counts as `0.5` day)
   - **`W`** — **Weekly Off** (scheduled weekend/rest day)
   - **`L`** — **Paid Leave** (approved leave with pay)
   - **`G`** — **Government / Public Holiday** (working on this day earns Holiday OT)
2. **Editing One Cell:**
   - Click any day box for an employee.
   - Choose the status code (`P`, `A`, `H`, `W`, `L`, `G`).
   - Enter **IN Time** and **OUT Time** (or click **Fill Shift Time**).
   - Check automatically calculated **Late Minutes**, **Worked Hours**, and click **Auto Calculate** for **Regular OT**, or type **Holiday OT** manually.
   - Click **Save**.
3. **Quick Filling & Cleaning Future Dates:**
   - Use **All P** (or header bulk buttons) to mark days quickly without clicking each cell.
   - Marked future dates by mistake? Click **Clear Future Attendance**, pick a date, and remove extra upcoming rows safely.

---

<a id="chapter-11"></a>
### Chapter 11: In-Out Sheet, Shift Roster & Night Allowance

Inside **Attendance**, use these three extra tabs:

1. **In-Out Sheet:** View exact **Clock-In**, **Clock-Out**, late minutes, early-outs, and total hours for any single day—great for daily gate checks and printing.
2. **Roster Chart:** Assign or change daily shifts (`D`, `E`, `N`, or `OFF`) across the whole month. Click **Sync from Roster** whenever you update shifts to:
   - Refresh Weekly Off (`W`) days cleanly while keeping Holidays (`G`) and Approved Leaves (`L`) intact.
   - Automatically count night shifts worked and update **Night Allowance** in **Bonus Management**.
3. **Staff Attendance List:** See one clean summary row per employee (Present, Absent, Half-Day, Leave, Holiday, Weekly Off, Late Minutes, Night Shifts, OT Hours, and Payable Days).

---

<a id="chapter-12"></a>
### Chapter 12: Uploading Biometric Machine Logs (`ZKTeco`, `AttendGate`, `Excel`)

Save hours of typing by importing punch files directly from your attendance machine:

1. Go to **Attendance** and click **Punch Import (ZKTeco / Biometric)** *(or **Import Attendance Excel** for a pre-made spreadsheet)*.
2. Choose your file (up to **15 MB**):
   - **ZKTeco USB logs:** `1_attlog.dat`, `.txt`, or `.log`
   - **AttendGate CSV:** Daily or ERP exports
   - **Excel / ZKBioTime sheets:** `.xlsx`, `.xls`, or `.csv`
3. **Calculated Automatically:**
   - Matches each punch using the employee's **Biometric Punch Card ID**.
   - Pairs **Night Shift** punches across midnight (late-night `IN` + next morning `OUT`).
   - Calculates **Late Minutes** (after subtracting Grace Minutes), **Regular OT**, and **Holiday OT**.
4. Check the preview summary (matched vs. unmatched IDs) and click **Confirm Import**.
5. *(Want to practice? Upload the sample file `samples/1_attlog.dat`.)*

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
### Chapter 14: Leave Management

Open **Leave Management** to handle employee leaves cleanly without losing track of balances:

1. **Leave Types & Yearly Quotas:** Use built-in leaves (Annual, Casual, Sick, Maternity, Comp-Off, Unpaid) or add custom types (such as Paternity Leave). Set yearly leave quotas and extra credit days when needed.
2. **Adding a Leave Request:**
   - Pick the employee, leave type, start date, and end date (half-day supported where allowed).
   - Check the **day-count preview**—weekends and public holidays can be excluded automatically.
   - Save the request as **Pending** or **Approve** it right away.
3. **Syncing With Attendance:** Approved paid leaves automatically mark **`L`** on the attendance calendar so absences are not wrongly deducted.
4. **Leave History:** Filter by status (`Pending`, `Approved`, `Rejected`), department, or employee, and check remaining balances anytime.

---

<a id="chapter-15"></a>
### Chapter 15: Bonuses, Allowances & Other Deductions

Open **Bonus Management**:

1. Review or edit **Attendance Bonus** (automatic or manual override), **Night Allowance**, **Festival / Production / Other Bonuses**, and **Other Deductions** (add a short reason note so it appears clearly on the payslip).
2. **Quick Batch Updates:** Use the **Bulk Apply** bar to set or add an amount across many filtered employees in one step, or click **Import Excel** to upload a bonus/deduction sheet.
3. **Recurring Allowances & Deductions:** For fixed monthly items (such as a recurring meal/canteen deduction, bus fee, or monthly skill allowance), set them once with a start and optional end month so they apply automatically every month without retyping.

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
2. **Reverting Safely:** If an increment was entered by mistake, use the revert option to restore the previous salary cleanly.
3. **Salary Arrears:** When a raise applies from an earlier month, record the **Arrear** amount and target payout month—it will be added cleanly to that month's salary sheet.

---

<a id="chapter-18"></a>
### Chapter 18: Full & Final Settlement (When an Employee Leaves)

Open **Full & Final Settlement**:

1. Click **New Settlement**, pick the employee, choose the reason (`Resigned`, `Terminated`, `Retired`, or `Other`), and enter their **Last Working Day**.
2. Review the automatic preview of:
   - Pro-rata unpaid salary for the final month
   - Overtime and bonuses due
   - **Leave Encashment** (unused leave days × daily rate)
   - **Service Benefit / Gratuity** and **Provident Fund (PF) payout**
   - Deductions such as absence or remaining **Loan recovery**
3. Save as a draft first if you need review, or **Finalize Settlement** to record the final payout, close open loans/PF if checked, and mark the employee **Inactive**.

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
### Chapter 21: Paying Salaries (`Bank & MFS Disbursement`)

1. Open **Reports → Bank & MFS Disbursement**.
   *(If you haven't added a company Bank or MFS account yet, add one first under **Settings → Banking & Payment**.)*
2. Filter by **Payment Method** (`All`, `Bank Transfer`, `bKash`, `Nagad`, `Rocket`, custom methods, or `Cash in Hand`) and **Status** (`All`, `Paid`, `Unpaid`).
3. Watch the live summary cards at the top: **Total Payable**, **Already Paid**, and **Remaining Unpaid**.
4. After sending money through your bank, MFS portal, or cash counter:
   - Click **Mark Paid** on one row—or tick several employees and click **Mark Paid (N)** at the top.
   - Pick the **Company Source Account**, enter the **Payment Date**, and type the **BEFTN / Transaction Reference Number**.
   - Click **Confirm Paid** and enter your password (and 2FA code if enabled).
5. Need to undo a mistake? Click **Revert / Revert Unpaid** to switch the status back to `Unpaid`.

---

<a id="chapter-22"></a>
### Chapter 22: Printing Official A4 Bank Advice Letters & Bank Excel

1. Inside **Reports → Bank & MFS Disbursement**, choose the payment method you are submitting (for example, **Bank Transfer**).
2. **Download Bank Excel:** Click **Excel** for a clean upload sheet with Employee ID, Name, Department, Account Holder, Account Number, Routing Number, and Net Payable.
3. **Print Official Bank Advice Letter:** Click **Bank Advice (PDF)** and confirm your password (and 2FA code if enabled):
   - Select which **Company Payroll Account** the bank should debit.
   - Check or edit the **Subject**, **Letter Body**, and **Footer Note** right inside the preview.
   - Verify the **Grand Total in Words** and the **Prepared By / Checked By / Authorized By** signature lines.
   - Click **Print / Save A4 PDF** to print on letterhead or save as PDF.

---

<a id="chapter-23"></a>
### Chapter 23: Complete List of All 27 Reports & Exports

Open **Reports** to browse all **27 reports** organized into 4 simple groups *(shown based on your role permissions)*:

**Payroll (11)**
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

**Tax, PF & Deductions (4)**
17. **Deduction Report** — Absence, late penalty, recurring, and other deductions with notes.
18. **PF Statement & Ledger** — Employee and company Provident Fund contributions & balances.
19. **TDS & e-TIN Statement** — Monthly tax deductions and e-TIN records.
20. **Loan & Advance Ledger** — Loan totals, monthly deductions, repayments, and remaining balances.

**HR, Documents & Checks (7)**
21. **Increment & Promotion History** — Applied and scheduled raises & role changes.
22. **Full & Final Settlements** — Completed separation calculations and payouts.
23. **Probation & Contract Tracker** — Upcoming probation reviews and contract end dates.
24. **Document & Onboarding Audit** — Missing uploaded documents and incomplete employee details.
25. **Headcount & Turnover** — Monthly joiners, exits, and retention summary.
26. **Compliance Audit** — Alerts for underage (<18), missing NID/nominee/emergency contact, high absence, and excessive monthly OT (52+ hrs).
27. **Employee Directory** — Master contact, job, and payment list.

**Downloading:** Every report has **Excel (`.xlsx`)**, **CSV**, and **Print / PDF** buttons. Click **Export All Reports** to download every unlocked report together inside one Excel workbook (each report on its own tab).

---

## Part VI — Backups, Monthly Closing & Help

<a id="chapter-24"></a>
### Chapter 24: Backups, Restoring Data, Demo Data & Clearing Old Data

Open **Backup & Restore**. All records are stored safely on your computer/server—not just in your browser. Downloading backups, restoring, resetting, or loading demo data asks for your password (and 2FA code if enabled) for safety.

1. **Download a Backup (Includes Employee Documents):**
   - **Download Database (`.db`):** Best full backup—saves all records **plus all uploaded employee documents** in one file.
   - **Export JSON (`.json`):** Alternative portable backup file that also includes all uploaded employee documents.
2. **Restore From a Backup:**
   - Upload your `.db` or `.json` file and choose:
     - **Full Replace (Recommended):** Returns completely to the saved backup snapshot.
     - **Replace & Merge:** Updates matching records while keeping newer items you added later.
   - *Your login accounts, passwords, and 2FA settings stay safe in both modes.*
3. **Demo Data or Fresh Start:**
   - **Load Demo Data (`demo.db`):** Load the 100-employee sample company anytime for testing or training.
   - **Reset to Clean Defaults:** Clear sample records back to zero while keeping clean default departments, grades, and shifts (and keeping your login account).
4. **Custom Data Reset (Erase Only What You Pick):**
   - Choose a specific **Month** (or All Months), tick only the item you want cleared (for example, *Attendance Logs & Shift Rosters*), and click **Backup & Reset Selected**.
   - **Safety First:** A full `.db` backup downloads automatically to your computer *before* anything is erased.
5. **Activity History (`Audit Logs`):** Scroll down to see who locked months, restored backups, or ran resets and when.

---

<a id="chapter-25"></a>
### Chapter 25: Monthly Payroll Closing Checklist

Follow these 7 simple steps at the end of each month:

1. **Check Staff Changes:** Add new joiners (with Grade, Shift, Punch ID, and Bank/MFS info) and mark leaving staff as `Inactive` (complete their **Full & Final Settlement** if needed).
2. **Finish Attendance & Leaves:** Upload final **ZKTeco / AttendGate / Excel** logs, approve pending **Leaves**, and confirm all Government Holidays (`G`).
3. **Sync Shift Roster:** Open **Attendance → Roster Chart** and click **Sync from Roster** so Night Allowances are accurate.
4. **Add OT, Bonuses & Deductions:** Confirm extra OT, Attendance/Festival/Production bonuses, loan installments, and any manual deductions (+ short notes).
5. **Double-Check Numbers:** Review **Salary Sheet**, check **Reports → Compliance Audit** for warnings, and spot-check a few **Salary Slips**.
6. **Lock the Month:** Open **Settings → Monthly Payroll & Holidays** and click **Lock Month**.
7. **Pay & Back Up:** In **Reports → Bank & MFS Disbursement**, print **Bank Advice (PDF)** / download Excel, send salaries, mark employees **Paid** with reference numbers, and save a fresh **`.db` Backup** in **Backup & Restore**.

---

<a id="chapter-26"></a>
### Chapter 26: Common Questions & Quick Answers

- **Q: Can we mark salaries `Paid` after locking the month?**  
  **A:** Yes! Locking protects attendance, OT, bonuses, and salary numbers from accidental edits. Accounts can still print Bank Advice letters and update **Paid / Unpaid** status and reference numbers.
- **Q: Why won't my company logo or employee photo upload?**  
  **A:** Please use **PNG, JPG, or WebP** images (SVG vector files are not accepted).
- **Q: Why won't an employee document upload?**  
  **A:** Only **PDF, JPG, PNG, or WebP** files up to **5 MB** are accepted. If a scan is too large, make it smaller and try again.
- **Q: My biometric or Excel file won't upload—why?**  
  **A:** Files can be up to **15 MB**. If your file covers many months, split it into one month or one department at a time.
- **Q: I tried the demo data—how do I switch to my real company?**  
  **A:** Go to **Backup & Restore** and click **Reset to Clean Defaults**. Your login stays safe, all sample data clears out, and you can enter your real company under **Settings**.
- **Q: How do I clear just one month's attendance without deleting employees?**  
  **A:** Open **Backup & Restore → Custom Data Reset**, pick that month, tick **Attendance Logs & Shift Rosters**, and click **Backup & Reset Selected**. A full safety backup downloads automatically first.
- **Q: Someone forgot their password or got locked out after 5 wrong tries—what now?**  
  **A:** An Admin can open **Settings → Users, Roles & Security**, click **Unlock**, and set a temporary password or require a password reset.
- **Q: Someone lost their phone and can't enter their 2FA code—how do they log in?**  
  **A:** Use one of their 8 saved backup recovery codes (`XXXX-XXXX`). If none are left, an Admin can click **Reset 2FA** next to that user under **Settings → Users, Roles & Security**.
- **Q: Are uploaded employee documents saved inside backups?**  
  **A:** Yes! Both `.db` and `.json` backups automatically include every uploaded employee document and restore them cleanly.
- **Q: Why did the app reject a 2FA code I just used?**  
  **A:** For safety, each 6-digit code works only once. Wait a few seconds for the next code in your app and enter it.
- **Q: Why does the software ask for my password again for certain actions?**  
  **A:** That extra check protects important steps like locking months, paying salaries, printing Bank Advice letters, changing users, taking backups, restoring data, resetting, or loading demo data—especially on shared office computers.
- **Q: Tables show 25 rows—do Excel exports only download those 25 rows?**  
  **A:** No! Only the screen view is split into pages (`25 / 50 / 100 / All`). Every Excel, CSV, PDF export, and Bulk Apply button always includes **all matching employees**.
