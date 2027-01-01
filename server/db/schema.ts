import {type LeaveGenderRule} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';

let schemaInitialized = false;

export function initializeDatabaseSchema(): void {
  if (schemaInitialized) return;
  schemaInitialized = true;

  db.exec(`

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      guardianName TEXT DEFAULT '',
      mobile TEXT DEFAULT '',
      nidNumber TEXT DEFAULT '',
      presentAddress TEXT DEFAULT '',
      permanentAddress TEXT DEFAULT '',
      staffCategory TEXT NOT NULL CHECK(staffCategory IN ('worker', 'staff', 'officer')) DEFAULT 'worker',
      salaryGradeId INTEGER DEFAULT NULL,
      department TEXT NOT NULL,
      designation TEXT NOT NULL,
      section TEXT DEFAULT '',
      joiningDate TEXT NOT NULL,
      basicSalary REAL NOT NULL DEFAULT 0,
      houseRent REAL NOT NULL DEFAULT 0,
      medicalAllowance REAL NOT NULL DEFAULT 0,
      transportAllowance REAL NOT NULL DEFAULT 0,
      otherAllowance REAL NOT NULL DEFAULT 0,
      bankInfo TEXT DEFAULT '',
      isNightAllowanceEligible INTEGER NOT NULL DEFAULT 1,
      isAttendanceBonusEligible INTEGER NOT NULL DEFAULT 1,
      attendanceBonusAmount REAL DEFAULT NULL,
      status TEXT NOT NULL CHECK(status IN ('Active', 'Inactive')) DEFAULT 'Active',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS month_configs (
      monthKey TEXT PRIMARY KEY,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      weeklyHolidays TEXT NOT NULL,
      regularOtRate REAL NOT NULL,
      holidayOtRate REAL NOT NULL,
      holidayOtMode TEXT NOT NULL CHECK(holidayOtMode IN ('multiplier', 'fixed')) DEFAULT 'multiplier',
      holidayOtMultiplier REAL NOT NULL DEFAULT 2,
      payableDaysMode TEXT NOT NULL CHECK(payableDaysMode IN ('fixed_30', 'calendar_days', 'working_days', 'custom')) DEFAULT 'fixed_30',
      customPayableDays INTEGER NOT NULL DEFAULT 30,
      attendanceDeductionEnabled INTEGER NOT NULL DEFAULT 1,
      deductionBasis TEXT NOT NULL CHECK(deductionBasis IN ('basic', 'gross')) DEFAULT 'basic',
      otFormulaMode TEXT NOT NULL CHECK(otFormulaMode IN ('fixed_rate', 'basic_based')) DEFAULT 'fixed_rate',
      defaultAttendanceBonus REAL NOT NULL DEFAULT 1000,
      isLocked INTEGER NOT NULL DEFAULT 0,
      dataHash TEXT DEFAULT '',
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      employeeId TEXT NOT NULL,
      day INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('P', 'A', 'H', 'W', 'L', 'G')),
      regularOtHours REAL NOT NULL DEFAULT 0,
      holidayOtHours REAL NOT NULL DEFAULT 0,
      inTime TEXT DEFAULT '',
      outTime TEXT DEFAULT '',
      lateMinutes INTEGER NOT NULL DEFAULT 0,
      compOffDays REAL NOT NULL DEFAULT 0,
      UNIQUE(monthKey, employeeId, day),
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS monthly_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      employeeId TEXT NOT NULL,
      extraRegularOtHours REAL NOT NULL DEFAULT 0,
      extraHolidayOtHours REAL NOT NULL DEFAULT 0,
      attendanceBonus REAL NOT NULL DEFAULT 0,
      attendanceBonusOverride REAL DEFAULT NULL,
      festivalBonus REAL NOT NULL DEFAULT 0,
      productionBonus REAL NOT NULL DEFAULT 0,
      nightAllowance REAL NOT NULL DEFAULT 0,
      otherBonus REAL NOT NULL DEFAULT 0,
      otherDeduction REAL NOT NULL DEFAULT 0,
      deductionNote TEXT DEFAULT '',
      updatedAt TEXT NOT NULL,
      UNIQUE(monthKey, employeeId),
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS designations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS salary_grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK(category IN ('worker', 'staff', 'officer')),
      gradeName TEXT NOT NULL,
      designationHint TEXT DEFAULT '',
      basicSalary REAL NOT NULL DEFAULT 0,
      houseRent REAL NOT NULL DEFAULT 0,
      medicalAllowance REAL NOT NULL DEFAULT 0,
      transportAllowance REAL NOT NULL DEFAULT 0,
      otherAllowance REAL NOT NULL DEFAULT 0,
      prevBasicSalary REAL NOT NULL DEFAULT 0,
      prevHouseRent REAL NOT NULL DEFAULT 0,
      prevMedicalAllowance REAL NOT NULL DEFAULT 0,
      prevTransportAllowance REAL NOT NULL DEFAULT 0,
      prevOtherAllowance REAL NOT NULL DEFAULT 0,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      UNIQUE(category, gradeName)
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      startTime TEXT NOT NULL,
      endTime TEXT NOT NULL,
      breakMinutes INTEGER NOT NULL DEFAULT 60,
      graceMinutes INTEGER NOT NULL DEFAULT 0,
      isNightShift INTEGER NOT NULL DEFAULT 0,
      nightAllowanceRate REAL NOT NULL DEFAULT 0,
      colorKey TEXT NOT NULL DEFAULT 'teal',
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roster_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      employeeId TEXT NOT NULL,
      day INTEGER NOT NULL,
      shiftId INTEGER DEFAULT NULL,
      isWeeklyOff INTEGER NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      UNIQUE(monthKey, employeeId, day),
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      nameEn TEXT NOT NULL,
      nameBn TEXT NOT NULL,
      descriptionEn TEXT DEFAULT '',
      descriptionBn TEXT DEFAULT '',
      isSystem INTEGER NOT NULL DEFAULT 0,
      permissions TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      displayName TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'hr',
      passwordHash TEXT NOT NULL,
      isActive INTEGER NOT NULL DEFAULT 1,
      allowedDepartments TEXT NOT NULL DEFAULT '[]',
      mustChangePassword INTEGER NOT NULL DEFAULT 0,
      failedLoginAttempts INTEGER NOT NULL DEFAULT 0,
      lockedUntil TEXT DEFAULT NULL,
      lastLoginAt TEXT DEFAULT NULL,
      tokenVersion INTEGER NOT NULL DEFAULT 1,
      totpEnabled INTEGER NOT NULL DEFAULT 0,
      totpSecretEnc TEXT DEFAULT NULL,
      totpBackupCodesHash TEXT DEFAULT '[]',
      totpEnabledAt TEXT DEFAULT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS login_challenges (
      id TEXT PRIMARY KEY,
      userId INTEGER NOT NULL,
      username TEXT NOT NULL,
      isEnvAdmin INTEGER NOT NULL DEFAULT 0,
      failedAttempts INTEGER NOT NULL DEFAULT 0,
      expiresAt TEXT NOT NULL,
      consumedAt TEXT DEFAULT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consumed_reauth_nonces (
      rid TEXT PRIMARY KEY,
      expiresAt TEXT NOT NULL,
      consumedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jti TEXT UNIQUE NOT NULL,
      userId INTEGER NOT NULL,
      username TEXT NOT NULL,
      role TEXT NOT NULL,
      ipAddress TEXT DEFAULT '',
      userAgent TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      lastSeenAt TEXT NOT NULL,
      expiresAt TEXT NOT NULL,
      revokedAt TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS login_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER DEFAULT NULL,
      username TEXT NOT NULL,
      eventType TEXT NOT NULL,
      details TEXT DEFAULT '',
      ipAddress TEXT DEFAULT '',
      userAgent TEXT DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      nameEn TEXT NOT NULL,
      nameBn TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('bank', 'mfs', 'cash', 'other')) DEFAULT 'other',
      requiresAccountNumber INTEGER NOT NULL DEFAULT 1,
      requiresBankDetails INTEGER NOT NULL DEFAULT 0,
      isActive INTEGER NOT NULL DEFAULT 1,
      isSystem INTEGER NOT NULL DEFAULT 0,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS company_payment_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      paymentMethodId INTEGER NOT NULL,
      bankOrProviderName TEXT DEFAULT '',
      branchName TEXT DEFAULT '',
      accountName TEXT DEFAULT '',
      accountNumber TEXT DEFAULT '',
      routingNumber TEXT DEFAULT '',
      isDefault INTEGER NOT NULL DEFAULT 0,
      isActive INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(paymentMethodId) REFERENCES payment_methods(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS salary_disbursements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      employeeId TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('paid', 'unpaid')) DEFAULT 'unpaid',
      paidAmount REAL NOT NULL DEFAULT 0,
      paymentMethodId INTEGER DEFAULT NULL,
      companyAccountId INTEGER DEFAULT NULL,
      paymentDate TEXT DEFAULT '',
      referenceNo TEXT DEFAULT '',
      note TEXT DEFAULT '',
      updatedBy TEXT DEFAULT '',
      updatedAt TEXT NOT NULL,
      UNIQUE(monthKey, employeeId),
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employee_loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      loanType TEXT NOT NULL CHECK(loanType IN ('advance', 'loan')) DEFAULT 'advance',
      principalAmount REAL NOT NULL CHECK(principalAmount > 0),
      interestRatePercent REAL NOT NULL DEFAULT 0,
      totalPayableAmount REAL NOT NULL DEFAULT 0,
      monthlyInstallment REAL NOT NULL CHECK(monthlyInstallment > 0),
      totalInstallments INTEGER NOT NULL DEFAULT 1,
      paidAmount REAL NOT NULL DEFAULT 0,
      startMonthKey TEXT NOT NULL,
      reason TEXT DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('active', 'paused', 'paid', 'cancelled')) DEFAULT 'active',
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS loan_repayments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loanId INTEGER NOT NULL,
      employeeId TEXT NOT NULL,
      monthKey TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      source TEXT NOT NULL CHECK(source IN ('payroll', 'manual')) DEFAULT 'payroll',
      paymentMethod TEXT DEFAULT '',
      note TEXT DEFAULT '',
      recordedBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      FOREIGN KEY(loanId) REFERENCES employee_loans(id) ON DELETE CASCADE,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_employee_loans_emp ON employee_loans(employeeId);
    CREATE INDEX IF NOT EXISTS idx_loan_repayments_loan ON loan_repayments(loanId);
    CREATE INDEX IF NOT EXISTS idx_loan_repayments_month ON loan_repayments(monthKey);

    CREATE TABLE IF NOT EXISTS leave_quotas (
      year INTEGER PRIMARY KEY,
      annualQuota REAL NOT NULL DEFAULT 18,
      casualQuota REAL NOT NULL DEFAULT 10,
      sickQuota REAL NOT NULL DEFAULT 14,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      leaveType TEXT NOT NULL CHECK(leaveType IN ('annual', 'casual', 'sick', 'unpaid')) DEFAULT 'casual',
      startDate TEXT NOT NULL,
      endDate TEXT NOT NULL,
      totalDays REAL NOT NULL CHECK(totalDays > 0),
      reason TEXT DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')) DEFAULT 'pending',
      reviewedBy TEXT DEFAULT '',
      reviewedAt TEXT DEFAULT '',
      reviewNote TEXT DEFAULT '',
      syncedToAttendance INTEGER NOT NULL DEFAULT 0,
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employee_increments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      changeType TEXT NOT NULL CHECK(changeType IN ('increment', 'promotion', 'both', 'transfer')) DEFAULT 'increment',
      effectiveDate TEXT NOT NULL,
      prevBasic REAL NOT NULL DEFAULT 0,
      newBasic REAL NOT NULL DEFAULT 0,
      prevHouseRent REAL NOT NULL DEFAULT 0,
      newHouseRent REAL NOT NULL DEFAULT 0,
      prevMedical REAL NOT NULL DEFAULT 0,
      newMedical REAL NOT NULL DEFAULT 0,
      prevTransport REAL NOT NULL DEFAULT 0,
      newTransport REAL NOT NULL DEFAULT 0,
      prevOtherAllowance REAL NOT NULL DEFAULT 0,
      newOtherAllowance REAL NOT NULL DEFAULT 0,
      prevGross REAL NOT NULL DEFAULT 0,
      newGross REAL NOT NULL DEFAULT 0,
      prevDesignation TEXT DEFAULT '',
      newDesignation TEXT DEFAULT '',
      prevDepartment TEXT DEFAULT '',
      newDepartment TEXT DEFAULT '',
      prevSalaryGradeId INTEGER DEFAULT NULL,
      newSalaryGradeId INTEGER DEFAULT NULL,
      reason TEXT DEFAULT '',
      appliedToProfile INTEGER NOT NULL DEFAULT 1,
      recordedBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employee_settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      employeeName TEXT NOT NULL,
      department TEXT DEFAULT '',
      designation TEXT DEFAULT '',
      joiningDate TEXT DEFAULT '',
      separationType TEXT NOT NULL CHECK(separationType IN ('resigned', 'terminated', 'retired', 'other')) DEFAULT 'resigned',
      lastWorkingDay TEXT NOT NULL,
      settlementMonthKey TEXT NOT NULL,
      workedDaysInMonth REAL NOT NULL DEFAULT 0,
      payableDaysInMonth REAL NOT NULL DEFAULT 30,
      proRataBasic REAL NOT NULL DEFAULT 0,
      proRataGross REAL NOT NULL DEFAULT 0,
      overtimeAmount REAL NOT NULL DEFAULT 0,
      bonusAmount REAL NOT NULL DEFAULT 0,
      leaveEncashmentDays REAL NOT NULL DEFAULT 0,
      leaveEncashmentAmount REAL NOT NULL DEFAULT 0,
      serviceBenefitAmount REAL NOT NULL DEFAULT 0,
      otherAddition REAL NOT NULL DEFAULT 0,
      attendanceDeduction REAL NOT NULL DEFAULT 0,
      loanRecoveryAmount REAL NOT NULL DEFAULT 0,
      taxDeduction REAL NOT NULL DEFAULT 0,
      otherDeduction REAL NOT NULL DEFAULT 0,
      grossSettlement REAL NOT NULL DEFAULT 0,
      totalDeduction REAL NOT NULL DEFAULT 0,
      netPayable REAL NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('draft', 'finalized')) DEFAULT 'draft',
      loansSettled INTEGER NOT NULL DEFAULT 0,
      employeeDeactivated INTEGER NOT NULL DEFAULT 0,
      finalizedBy TEXT DEFAULT '',
      finalizedAt TEXT DEFAULT '',
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_leave_requests_emp ON leave_requests(employeeId);
    CREATE INDEX IF NOT EXISTS idx_leave_requests_dates ON leave_requests(startDate, endDate);
    CREATE INDEX IF NOT EXISTS idx_employee_increments_emp ON employee_increments(employeeId);
    CREATE INDEX IF NOT EXISTS idx_employee_settlements_emp ON employee_settlements(employeeId);

    CREATE TABLE IF NOT EXISTS leave_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      nameEn TEXT NOT NULL,
      nameBn TEXT NOT NULL,
      defaultQuota REAL NOT NULL DEFAULT 0,
      isPaid INTEGER NOT NULL DEFAULT 1,
      genderRule TEXT NOT NULL CHECK(genderRule IN ('all', 'female', 'male')) DEFAULT 'all',
      allowHalfDay INTEGER NOT NULL DEFAULT 1,
      isSystem INTEGER NOT NULL DEFAULT 0,
      isActive INTEGER NOT NULL DEFAULT 1,
      sortOrder INTEGER NOT NULL DEFAULT 10,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leave_credits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      year INTEGER NOT NULL,
      leaveTypeCode TEXT NOT NULL,
      days REAL NOT NULL,
      reason TEXT DEFAULT '',
      grantedBy TEXT DEFAULT '',
      sourceRef TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS employee_recurring_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      itemType TEXT NOT NULL CHECK(itemType IN ('allowance', 'deduction')) DEFAULT 'allowance',
      name TEXT NOT NULL,
      calcMode TEXT NOT NULL CHECK(calcMode IN ('fixed', 'percent_basic')) DEFAULT 'fixed',
      amount REAL NOT NULL CHECK(amount >= 0),
      startMonthKey TEXT NOT NULL,
      endMonthKey TEXT DEFAULT NULL,
      isActive INTEGER NOT NULL DEFAULT 1,
      note TEXT DEFAULT '',
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS salary_arrears (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      incrementId INTEGER DEFAULT NULL,
      fromDate TEXT NOT NULL,
      toDate TEXT NOT NULL,
      monthsCount REAL NOT NULL DEFAULT 1,
      monthlyDiff REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL CHECK(amount >= 0),
      targetMonthKey TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'posted')) DEFAULT 'pending',
      note TEXT DEFAULT '',
      createdBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pf_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      employeeId TEXT NOT NULL,
      employeeShare REAL NOT NULL DEFAULT 0,
      employerShare REAL NOT NULL DEFAULT 0,
      source TEXT NOT NULL CHECK(source IN ('payroll', 'manual', 'settlement', 'profit', 'withdrawal')) DEFAULT 'payroll',
      note TEXT DEFAULT '',
      recordedBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tds_challans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      challanNumber TEXT DEFAULT '',
      depositDate TEXT DEFAULT '',
      bankName TEXT DEFAULT '',
      branchName TEXT DEFAULT '',
      amount REAL NOT NULL DEFAULT 0 CHECK(amount >= 0),
      employeeCount INTEGER NOT NULL DEFAULT 0 CHECK(employeeCount >= 0),
      status TEXT NOT NULL CHECK(status IN ('deposited', 'pending')) DEFAULT 'deposited',
      note TEXT DEFAULT '',
      recordedBy TEXT DEFAULT '',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employee_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employeeId TEXT NOT NULL,
      docType TEXT NOT NULL DEFAULT 'other',
      title TEXT NOT NULL,
      originalFilename TEXT NOT NULL,
      storedFilename TEXT NOT NULL,
      mimeType TEXT NOT NULL,
      sizeBytes INTEGER NOT NULL DEFAULT 0,
      uploadedBy TEXT DEFAULT '',
      uploadedAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monthly_payroll_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      monthKey TEXT NOT NULL,
      employeeId TEXT NOT NULL,
      snapshotJson TEXT NOT NULL,
      frozenAt TEXT NOT NULL,
      frozenBy TEXT DEFAULT '',
      UNIQUE(monthKey, employeeId),
      FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_leave_credits_emp_year ON leave_credits(employeeId, year);
    CREATE INDEX IF NOT EXISTS idx_recurring_items_emp ON employee_recurring_items(employeeId);
    CREATE INDEX IF NOT EXISTS idx_salary_arrears_emp ON salary_arrears(employeeId);
    CREATE INDEX IF NOT EXISTS idx_salary_arrears_target ON salary_arrears(targetMonthKey, status);
    CREATE INDEX IF NOT EXISTS idx_pf_ledger_emp ON pf_ledger(employeeId);
    CREATE INDEX IF NOT EXISTS idx_pf_ledger_month ON pf_ledger(monthKey);
    CREATE INDEX IF NOT EXISTS idx_tds_challans_month ON tds_challans(monthKey);
    CREATE INDEX IF NOT EXISTS idx_tds_challans_status ON tds_challans(status);
    CREATE INDEX IF NOT EXISTS idx_employee_documents_emp ON employee_documents(employeeId);
    CREATE INDEX IF NOT EXISTS idx_monthly_payroll_snapshots_month ON monthly_payroll_snapshots(monthKey);
    CREATE INDEX IF NOT EXISTS idx_monthly_payroll_snapshots_emp ON monthly_payroll_snapshots(employeeId);
  `);

  ensureThreeCategoryConstraints();
  ensureSalaryGradeSnapshotColumns();
  ensureEmployeeColumns();
  ensureMonthConfigColumns();
  ensureLeaveIncrementSettlementColumns();
  ensureAdjustmentColumns();
  ensureShiftColumns();
  ensureAttendanceColumns();
  ensureLeaveCreditsColumns();
  ensureUsersAndRolesSchema();
  ensurePfLedgerExtendedSources();
  ensureHighVolumeIndexes();
  try {
    db.exec('PRAGMA optimize;');
  } catch {
    // Non-fatal if SQLite cannot optimize yet
  }
}

function ensureHighVolumeIndexes(): void {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_employees_status_dept ON employees(status, department);
    CREATE INDEX IF NOT EXISTS idx_employees_dept ON employees(department);
    CREATE INDEX IF NOT EXISTS idx_employees_punch_card ON employees(punchCardId);
    CREATE INDEX IF NOT EXISTS idx_attendance_month_day ON attendance(monthKey, day);
    CREATE INDEX IF NOT EXISTS idx_attendance_emp_month ON attendance(employeeId, monthKey);
    CREATE INDEX IF NOT EXISTS idx_roster_month_day ON roster_entries(monthKey, day);
    CREATE INDEX IF NOT EXISTS idx_roster_emp_month ON roster_entries(employeeId, monthKey);
    CREATE INDEX IF NOT EXISTS idx_adjustments_emp_month ON monthly_adjustments(employeeId, monthKey);
    CREATE INDEX IF NOT EXISTS idx_disbursements_month_status ON salary_disbursements(monthKey, status);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_month ON audit_logs(monthKey);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user_revoked ON user_sessions(userId, revokedAt);
    CREATE INDEX IF NOT EXISTS idx_login_history_created ON login_history(createdAt);
    CREATE INDEX IF NOT EXISTS idx_login_challenges_expires ON login_challenges(expiresAt);
  `);
}

function ensureSalaryGradeSnapshotColumns(): void {
  const cols = new Set(
    (db.prepare('PRAGMA table_info(salary_grades)').all() as {name: string}[]).map((c) => c.name)
  );
  let migrated = false;
  if (!cols.has('prevBasicSalary')) {
    db.exec('ALTER TABLE salary_grades ADD COLUMN prevBasicSalary REAL NOT NULL DEFAULT 0');
    migrated = true;
  }
  if (!cols.has('prevHouseRent')) {
    db.exec('ALTER TABLE salary_grades ADD COLUMN prevHouseRent REAL NOT NULL DEFAULT 0');
    migrated = true;
  }
  if (!cols.has('prevMedicalAllowance')) {
    db.exec('ALTER TABLE salary_grades ADD COLUMN prevMedicalAllowance REAL NOT NULL DEFAULT 0');
    migrated = true;
  }
  if (!cols.has('prevTransportAllowance')) {
    db.exec('ALTER TABLE salary_grades ADD COLUMN prevTransportAllowance REAL NOT NULL DEFAULT 0');
    migrated = true;
  }
  if (!cols.has('prevOtherAllowance')) {
    db.exec('ALTER TABLE salary_grades ADD COLUMN prevOtherAllowance REAL NOT NULL DEFAULT 0');
    migrated = true;
  }
  if (migrated) {
    db.exec(`
      UPDATE salary_grades
      SET
        prevBasicSalary = basicSalary,
        prevHouseRent = houseRent,
        prevMedicalAllowance = medicalAllowance,
        prevTransportAllowance = transportAllowance,
        prevOtherAllowance = otherAllowance
    `);
  }
}

function ensureEmployeeColumns(): void {
  const columns = db.prepare('PRAGMA table_info(employees)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('nidNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN nidNumber TEXT DEFAULT ''");
  }
  if (!existing.has('presentAddress')) {
    db.exec("ALTER TABLE employees ADD COLUMN presentAddress TEXT DEFAULT ''");
  }
  if (!existing.has('permanentAddress')) {
    db.exec("ALTER TABLE employees ADD COLUMN permanentAddress TEXT DEFAULT ''");
  }
  if (!existing.has('staffCategory')) {
    db.exec("ALTER TABLE employees ADD COLUMN staffCategory TEXT NOT NULL DEFAULT 'worker'");
  }
  if (!existing.has('salaryGradeId')) {
    db.exec('ALTER TABLE employees ADD COLUMN salaryGradeId INTEGER DEFAULT NULL');
  }
  if (!existing.has('defaultShiftId')) {
    db.exec('ALTER TABLE employees ADD COLUMN defaultShiftId INTEGER DEFAULT NULL');
  }
  if (!existing.has('defaultOffDays')) {
    db.exec("ALTER TABLE employees ADD COLUMN defaultOffDays TEXT DEFAULT '[]'");
  }
  if (!existing.has('photo')) {
    db.exec("ALTER TABLE employees ADD COLUMN photo TEXT DEFAULT ''");
  }
  if (!existing.has('dob')) {
    db.exec("ALTER TABLE employees ADD COLUMN dob TEXT DEFAULT ''");
  }
  if (!existing.has('gender')) {
    db.exec("ALTER TABLE employees ADD COLUMN gender TEXT DEFAULT ''");
  }
  if (!existing.has('bloodGroup')) {
    db.exec("ALTER TABLE employees ADD COLUMN bloodGroup TEXT DEFAULT ''");
  }
  if (!existing.has('emergencyContactName')) {
    db.exec("ALTER TABLE employees ADD COLUMN emergencyContactName TEXT DEFAULT ''");
  }
  if (!existing.has('emergencyContactMobile')) {
    db.exec("ALTER TABLE employees ADD COLUMN emergencyContactMobile TEXT DEFAULT ''");
  }
  if (!existing.has('emergencyContactRelation')) {
    db.exec("ALTER TABLE employees ADD COLUMN emergencyContactRelation TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeName')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeName TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeRelation')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeRelation TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeMobile')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeMobile TEXT DEFAULT ''");
  }
  if (!existing.has('nomineeNid')) {
    db.exec("ALTER TABLE employees ADD COLUMN nomineeNid TEXT DEFAULT ''");
  }
  if (!existing.has('education')) {
    db.exec("ALTER TABLE employees ADD COLUMN education TEXT DEFAULT ''");
  }
  if (!existing.has('experienceDetails')) {
    db.exec("ALTER TABLE employees ADD COLUMN experienceDetails TEXT DEFAULT ''");
  }
  if (!existing.has('punchCardId')) {
    db.exec("ALTER TABLE employees ADD COLUMN punchCardId TEXT DEFAULT ''");
  }
  if (!existing.has('isNightAllowanceEligible')) {
    db.exec('ALTER TABLE employees ADD COLUMN isNightAllowanceEligible INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('isAttendanceBonusEligible')) {
    db.exec('ALTER TABLE employees ADD COLUMN isAttendanceBonusEligible INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('attendanceBonusAmount')) {
    db.exec('ALTER TABLE employees ADD COLUMN attendanceBonusAmount REAL DEFAULT NULL');
  }
  if (!existing.has('paymentMethodId')) {
    db.exec('ALTER TABLE employees ADD COLUMN paymentMethodId INTEGER DEFAULT NULL');
  }
  if (!existing.has('bankName')) {
    db.exec("ALTER TABLE employees ADD COLUMN bankName TEXT DEFAULT ''");
  }
  if (!existing.has('branchName')) {
    db.exec("ALTER TABLE employees ADD COLUMN branchName TEXT DEFAULT ''");
  }
  if (!existing.has('accountHolderName')) {
    db.exec("ALTER TABLE employees ADD COLUMN accountHolderName TEXT DEFAULT ''");
  }
  if (!existing.has('accountNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN accountNumber TEXT DEFAULT ''");
  }
  if (!existing.has('routingNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN routingNumber TEXT DEFAULT ''");
  }
  if (!existing.has('isPfEnrolled')) {
    db.exec('ALTER TABLE employees ADD COLUMN isPfEnrolled INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('isTaxExempt')) {
    db.exec('ALTER TABLE employees ADD COLUMN isTaxExempt INTEGER NOT NULL DEFAULT 0');
  }
  if (!existing.has('monthlyTaxOverride')) {
    db.exec('ALTER TABLE employees ADD COLUMN monthlyTaxOverride REAL DEFAULT NULL');
  }
  if (!existing.has('isOvertimeEligible')) {
    db.exec('ALTER TABLE employees ADD COLUMN isOvertimeEligible INTEGER NOT NULL DEFAULT 1');
  }
  if (!existing.has('email')) {
    db.exec("ALTER TABLE employees ADD COLUMN email TEXT DEFAULT ''");
  }
  if (!existing.has('maritalStatus')) {
    db.exec("ALTER TABLE employees ADD COLUMN maritalStatus TEXT DEFAULT ''");
  }
  if (!existing.has('nationality')) {
    db.exec("ALTER TABLE employees ADD COLUMN nationality TEXT DEFAULT ''");
  }
  if (!existing.has('passportOrBirthNo')) {
    db.exec("ALTER TABLE employees ADD COLUMN passportOrBirthNo TEXT DEFAULT ''");
  }
  if (!existing.has('religion')) {
    db.exec("ALTER TABLE employees ADD COLUMN religion TEXT DEFAULT ''");
  }
  if (!existing.has('employmentType')) {
    db.exec("ALTER TABLE employees ADD COLUMN employmentType TEXT DEFAULT 'permanent'");
  }
  if (!existing.has('confirmationDate')) {
    db.exec("ALTER TABLE employees ADD COLUMN confirmationDate TEXT DEFAULT ''");
  }
  if (!existing.has('contractEndDate')) {
    db.exec("ALTER TABLE employees ADD COLUMN contractEndDate TEXT DEFAULT ''");
  }
  if (!existing.has('noticePeriodDays')) {
    db.exec('ALTER TABLE employees ADD COLUMN noticePeriodDays INTEGER DEFAULT NULL');
  }
  if (!existing.has('workLocation')) {
    db.exec("ALTER TABLE employees ADD COLUMN workLocation TEXT DEFAULT ''");
  }
  if (!existing.has('reportingManagerId')) {
    db.exec("ALTER TABLE employees ADD COLUMN reportingManagerId TEXT DEFAULT ''");
  }
  if (!existing.has('tinNumber')) {
    db.exec("ALTER TABLE employees ADD COLUMN tinNumber TEXT DEFAULT ''");
  }
  if (!existing.has('taxZone')) {
    db.exec("ALTER TABLE employees ADD COLUMN taxZone TEXT DEFAULT ''");
  }
  if (!existing.has('pfJoinDate')) {
    db.exec("ALTER TABLE employees ADD COLUMN pfJoinDate TEXT DEFAULT ''");
  }
  if (!existing.has('pfMemberId')) {
    db.exec("ALTER TABLE employees ADD COLUMN pfMemberId TEXT DEFAULT ''");
  }
}

function ensureMonthConfigColumns(): void {
  const columns = db.prepare('PRAGMA table_info(month_configs)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('defaultAttendanceBonus')) {
    db.exec('ALTER TABLE month_configs ADD COLUMN defaultAttendanceBonus REAL NOT NULL DEFAULT 1000');
  }
}

function ensureLeaveIncrementSettlementColumns(): void {
  const leaveCols = new Set(
    (db.prepare('PRAGMA table_info(leave_requests)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!leaveCols.has('isHalfDay')) {
    db.exec('ALTER TABLE leave_requests ADD COLUMN isHalfDay INTEGER NOT NULL DEFAULT 0');
  }
  if (!leaveCols.has('excludeHolidays')) {
    db.exec('ALTER TABLE leave_requests ADD COLUMN excludeHolidays INTEGER NOT NULL DEFAULT 1');
  }

  const incCols = new Set(
    (db.prepare('PRAGMA table_info(employee_increments)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!incCols.has('status')) {
    db.exec("ALTER TABLE employee_increments ADD COLUMN status TEXT NOT NULL DEFAULT 'applied'");
  }
  if (!incCols.has('appliedAt')) {
    db.exec("ALTER TABLE employee_increments ADD COLUMN appliedAt TEXT DEFAULT ''");
  }
  if (!incCols.has('revertedAt')) {
    db.exec("ALTER TABLE employee_increments ADD COLUMN revertedAt TEXT DEFAULT ''");
  }

  const settleCols = new Set(
    (db.prepare('PRAGMA table_info(employee_settlements)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!settleCols.has('leaveEncashmentDivisor')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN leaveEncashmentDivisor INTEGER NOT NULL DEFAULT 30');
  }
  if (!settleCols.has('pfPayoutAmount')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN pfPayoutAmount REAL NOT NULL DEFAULT 0');
  }
  if (!settleCols.has('pfSettled')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN pfSettled INTEGER NOT NULL DEFAULT 0');
  }
  if (!settleCols.has('taxDeduction')) {
    db.exec('ALTER TABLE employee_settlements ADD COLUMN taxDeduction REAL NOT NULL DEFAULT 0');
  }

  const loanCols = new Set(
    (db.prepare('PRAGMA table_info(employee_loans)').all() as {name: string}[]).map((c) => c.name)
  );
  if (!loanCols.has('interestRatePercent')) {
    db.exec('ALTER TABLE employee_loans ADD COLUMN interestRatePercent REAL NOT NULL DEFAULT 0');
  }
  if (!loanCols.has('totalPayableAmount')) {
    db.exec('ALTER TABLE employee_loans ADD COLUMN totalPayableAmount REAL NOT NULL DEFAULT 0');
    db.exec('UPDATE employee_loans SET totalPayableAmount = principalAmount WHERE totalPayableAmount <= 0');
  }

  // Drop old CHECK constraint on leave_requests.leaveType so custom leave types work cleanly
  const lrTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'leave_requests'")
    .get() as {sql?: string} | undefined;
  if (lrTable?.sql && lrTable.sql.includes("CHECK(leaveType IN")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE leave_requests_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employeeId TEXT NOT NULL,
          leaveType TEXT NOT NULL DEFAULT 'casual',
          startDate TEXT NOT NULL,
          endDate TEXT NOT NULL,
          totalDays REAL NOT NULL CHECK(totalDays > 0),
          isHalfDay INTEGER NOT NULL DEFAULT 0,
          excludeHolidays INTEGER NOT NULL DEFAULT 1,
          reason TEXT DEFAULT '',
          status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected', 'cancelled')) DEFAULT 'pending',
          reviewedBy TEXT DEFAULT '',
          reviewedAt TEXT DEFAULT '',
          reviewNote TEXT DEFAULT '',
          syncedToAttendance INTEGER NOT NULL DEFAULT 0,
          createdBy TEXT DEFAULT '',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
        );
        INSERT INTO leave_requests_new (
          id, employeeId, leaveType, startDate, endDate, totalDays, isHalfDay, excludeHolidays,
          reason, status, reviewedBy, reviewedAt, reviewNote, syncedToAttendance,
          createdBy, createdAt, updatedAt
        )
        SELECT
          id, employeeId, leaveType, startDate, endDate, totalDays,
          COALESCE(isHalfDay, 0), COALESCE(excludeHolidays, 1),
          reason, status, reviewedBy, reviewedAt, reviewNote, syncedToAttendance,
          createdBy, createdAt, updatedAt
        FROM leave_requests;
        DROP TABLE leave_requests;
        ALTER TABLE leave_requests_new RENAME TO leave_requests;
        CREATE INDEX IF NOT EXISTS idx_leave_requests_emp ON leave_requests(employeeId);
        CREATE INDEX IF NOT EXISTS idx_leave_requests_dates ON leave_requests(startDate, endDate);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  ensureLeaveTypesSeeded();
}

export function ensureLeaveTypesSeeded(): void {
  const now = new Date().toISOString();
  const seeds: Array<{
    code: string;
    nameEn: string;
    nameBn: string;
    defaultQuota: number;
    isPaid: number;
    genderRule: LeaveGenderRule;
    allowHalfDay: number;
    isSystem: number;
    sortOrder: number;
  }> = [
    {code: 'annual', nameEn: 'Annual / Earned Leave', nameBn: 'বার্ষিক / অর্জিত ছুটি', defaultQuota: 18, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 1},
    {code: 'casual', nameEn: 'Casual Leave', nameBn: 'নৈমিত্তিক ছুটি', defaultQuota: 10, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 2},
    {code: 'sick', nameEn: 'Sick Leave', nameBn: 'অসুস্থতা ছুটি', defaultQuota: 14, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 3},
    {code: 'unpaid', nameEn: 'Leave Without Pay', nameBn: 'বিনা বেতনে ছুটি', defaultQuota: 0, isPaid: 0, genderRule: 'all', allowHalfDay: 1, isSystem: 1, sortOrder: 4},
    {code: 'maternity', nameEn: 'Maternity Leave', nameBn: 'মাতৃত্বকালীন ছুটি', defaultQuota: 112, isPaid: 1, genderRule: 'female', allowHalfDay: 0, isSystem: 0, sortOrder: 5},
    {code: 'paternity', nameEn: 'Paternity Leave', nameBn: 'পিতৃত্বকালীন ছুটি', defaultQuota: 7, isPaid: 1, genderRule: 'male', allowHalfDay: 0, isSystem: 0, sortOrder: 6},
    {code: 'comp_off', nameEn: 'Compensatory Off', nameBn: 'বদলি ছুটি (Comp-Off)', defaultQuota: 0, isPaid: 1, genderRule: 'all', allowHalfDay: 1, isSystem: 0, sortOrder: 7},
  ];
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO leave_types (
      code, nameEn, nameBn, defaultQuota, isPaid, genderRule, allowHalfDay, isSystem, isActive, sortOrder, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);
  for (const s of seeds) {
    stmt.run(s.code, s.nameEn, s.nameBn, s.defaultQuota, s.isPaid, s.genderRule, s.allowHalfDay, s.isSystem, s.sortOrder, now, now);
  }
}

function ensureAdjustmentColumns(): void {
  const columns = db.prepare('PRAGMA table_info(monthly_adjustments)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('attendanceBonusOverride')) {
    db.exec('ALTER TABLE monthly_adjustments ADD COLUMN attendanceBonusOverride REAL DEFAULT NULL');
  }
}

function ensureShiftColumns(): void {
  const columns = db.prepare('PRAGMA table_info(shifts)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('graceMinutes')) {
    db.exec('ALTER TABLE shifts ADD COLUMN graceMinutes INTEGER NOT NULL DEFAULT 0');
  }
}

function ensureAttendanceColumns(): void {
  const columns = db.prepare('PRAGMA table_info(attendance)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('inTime')) {
    db.exec("ALTER TABLE attendance ADD COLUMN inTime TEXT DEFAULT ''");
  }
  if (!existing.has('outTime')) {
    db.exec("ALTER TABLE attendance ADD COLUMN outTime TEXT DEFAULT ''");
  }
  if (!existing.has('lateMinutes')) {
    db.exec('ALTER TABLE attendance ADD COLUMN lateMinutes INTEGER NOT NULL DEFAULT 0');
  }
  if (!existing.has('compOffDays')) {
    db.exec('ALTER TABLE attendance ADD COLUMN compOffDays REAL NOT NULL DEFAULT 0');
  }
}

function ensureLeaveCreditsColumns(): void {
  const columns = db.prepare('PRAGMA table_info(leave_credits)').all() as {name: string}[];
  const existing = new Set(columns.map((c) => c.name));
  if (!existing.has('sourceRef')) {
    db.exec("ALTER TABLE leave_credits ADD COLUMN sourceRef TEXT DEFAULT ''");
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_leave_credits_source_ref ON leave_credits(sourceRef)');
}

function ensureThreeCategoryConstraints(): void {
  const sgMaster = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'salary_grades'")
    .get() as {sql?: string} | undefined;
  const empMaster = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'employees'")
    .get() as {sql?: string} | undefined;

  const needsSgMigration = Boolean(sgMaster?.sql && !sgMaster.sql.includes("'officer'"));
  const needsEmpMigration = Boolean(empMaster?.sql && !empMaster.sql.includes("'officer'"));
  if (!needsSgMigration && !needsEmpMigration) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN;');
  try {
    if (needsSgMigration) {
      db.exec(`
        CREATE TABLE salary_grades_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category TEXT NOT NULL CHECK(category IN ('worker', 'staff', 'officer')),
          gradeName TEXT NOT NULL,
          designationHint TEXT DEFAULT '',
          basicSalary REAL NOT NULL DEFAULT 0,
          houseRent REAL NOT NULL DEFAULT 0,
          medicalAllowance REAL NOT NULL DEFAULT 0,
          transportAllowance REAL NOT NULL DEFAULT 0,
          otherAllowance REAL NOT NULL DEFAULT 0,
          sortOrder INTEGER NOT NULL DEFAULT 0,
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL,
          UNIQUE(category, gradeName)
        );
        INSERT INTO salary_grades_new (
          id, category, gradeName, designationHint, basicSalary, houseRent,
          medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
        )
        SELECT
          id, category, gradeName, designationHint, basicSalary, houseRent,
          medicalAllowance, transportAllowance, otherAllowance, sortOrder, createdAt, updatedAt
        FROM salary_grades;
        DROP TABLE salary_grades;
        ALTER TABLE salary_grades_new RENAME TO salary_grades;
      `);
    }

    if (needsEmpMigration) {
      db.exec(`
        CREATE TABLE employees_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employeeId TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          guardianName TEXT DEFAULT '',
          mobile TEXT DEFAULT '',
          nidNumber TEXT DEFAULT '',
          presentAddress TEXT DEFAULT '',
          permanentAddress TEXT DEFAULT '',
          staffCategory TEXT NOT NULL CHECK(staffCategory IN ('worker', 'staff', 'officer')) DEFAULT 'worker',
          salaryGradeId INTEGER DEFAULT NULL,
          defaultShiftId INTEGER DEFAULT NULL,
          defaultOffDays TEXT DEFAULT '[]',
          department TEXT NOT NULL,
          designation TEXT NOT NULL,
          section TEXT DEFAULT '',
          joiningDate TEXT NOT NULL,
          basicSalary REAL NOT NULL DEFAULT 0,
          houseRent REAL NOT NULL DEFAULT 0,
          medicalAllowance REAL NOT NULL DEFAULT 0,
          transportAllowance REAL NOT NULL DEFAULT 0,
          otherAllowance REAL NOT NULL DEFAULT 0,
          bankInfo TEXT DEFAULT '',
          status TEXT NOT NULL CHECK(status IN ('Active', 'Inactive')) DEFAULT 'Active',
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        INSERT INTO employees_new (
          id, employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
          staffCategory, salaryGradeId, defaultShiftId, defaultOffDays, department, designation, section, joiningDate, basicSalary,
          houseRent, medicalAllowance, transportAllowance, otherAllowance, bankInfo, status, createdAt, updatedAt
        )
        SELECT
          id, employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
          staffCategory, salaryGradeId, defaultShiftId, COALESCE(defaultOffDays, '[]'), department, designation, section, joiningDate, basicSalary,
          houseRent, medicalAllowance, transportAllowance, otherAllowance, bankInfo, status, createdAt, updatedAt
        FROM employees;
        DROP TABLE employees;
        ALTER TABLE employees_new RENAME TO employees;
      `);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

function ensureUsersAndRolesSchema(): void {
  const tableRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as {sql?: string} | undefined;

  if (tableRow?.sql && tableRow.sql.includes("CHECK(role IN")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN;');
    try {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT UNIQUE NOT NULL,
          displayName TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'hr',
          passwordHash TEXT NOT NULL,
          isActive INTEGER NOT NULL DEFAULT 1,
          allowedDepartments TEXT NOT NULL DEFAULT '[]',
          mustChangePassword INTEGER NOT NULL DEFAULT 0,
          failedLoginAttempts INTEGER NOT NULL DEFAULT 0,
          lockedUntil TEXT DEFAULT NULL,
          lastLoginAt TEXT DEFAULT NULL,
          tokenVersion INTEGER NOT NULL DEFAULT 1,
          createdAt TEXT NOT NULL,
          updatedAt TEXT NOT NULL
        );
        INSERT INTO users_new (
          id, username, displayName, role, passwordHash, isActive, createdAt, updatedAt
        )
        SELECT id, username, displayName, role, passwordHash, isActive, createdAt, updatedAt
        FROM users;
        DROP TABLE users;
        ALTER TABLE users_new RENAME TO users;
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  const userCols = db.prepare('PRAGMA table_info(users)').all() as {name: string}[];
  const userColSet = new Set(userCols.map((c) => c.name));
  if (!userColSet.has('allowedDepartments')) {
    db.exec("ALTER TABLE users ADD COLUMN allowedDepartments TEXT NOT NULL DEFAULT '[]'");
  }
  if (!userColSet.has('mustChangePassword')) {
    db.exec('ALTER TABLE users ADD COLUMN mustChangePassword INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('failedLoginAttempts')) {
    db.exec('ALTER TABLE users ADD COLUMN failedLoginAttempts INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('lockedUntil')) {
    db.exec('ALTER TABLE users ADD COLUMN lockedUntil TEXT DEFAULT NULL');
  }
  if (!userColSet.has('lastLoginAt')) {
    db.exec('ALTER TABLE users ADD COLUMN lastLoginAt TEXT DEFAULT NULL');
  }
  if (!userColSet.has('tokenVersion')) {
    db.exec('ALTER TABLE users ADD COLUMN tokenVersion INTEGER NOT NULL DEFAULT 1');
  }
  if (!userColSet.has('totpEnabled')) {
    db.exec('ALTER TABLE users ADD COLUMN totpEnabled INTEGER NOT NULL DEFAULT 0');
  }
  if (!userColSet.has('totpSecretEnc')) {
    db.exec('ALTER TABLE users ADD COLUMN totpSecretEnc TEXT DEFAULT NULL');
  }
  if (!userColSet.has('totpBackupCodesHash')) {
    db.exec("ALTER TABLE users ADD COLUMN totpBackupCodesHash TEXT DEFAULT '[]'");
  }
  if (!userColSet.has('totpEnabledAt')) {
    db.exec('ALTER TABLE users ADD COLUMN totpEnabledAt TEXT DEFAULT NULL');
  }

  const auditCols = db.prepare('PRAGMA table_info(audit_logs)').all() as {name: string}[];
  const auditColSet = new Set(auditCols.map((c) => c.name));
  if (!auditColSet.has('actorUsername')) {
    db.exec("ALTER TABLE audit_logs ADD COLUMN actorUsername TEXT DEFAULT ''");
  }
  if (!auditColSet.has('targetUsername')) {
    db.exec("ALTER TABLE audit_logs ADD COLUMN targetUsername TEXT DEFAULT ''");
  }
}

function ensurePfLedgerExtendedSources(): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pf_ledger'")
    .get() as {sql?: string} | undefined;
  const ddl = String(row?.sql || '');
  if (!ddl || (ddl.includes("'profit'") && ddl.includes("'withdrawal'"))) {
    return;
  }
  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec(`
      CREATE TABLE pf_ledger_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        monthKey TEXT NOT NULL,
        employeeId TEXT NOT NULL,
        employeeShare REAL NOT NULL DEFAULT 0,
        employerShare REAL NOT NULL DEFAULT 0,
        source TEXT NOT NULL CHECK(source IN ('payroll', 'manual', 'settlement', 'profit', 'withdrawal')) DEFAULT 'payroll',
        note TEXT DEFAULT '',
        recordedBy TEXT DEFAULT '',
        createdAt TEXT NOT NULL,
        FOREIGN KEY(employeeId) REFERENCES employees(employeeId) ON DELETE CASCADE ON UPDATE CASCADE
      );
      INSERT INTO pf_ledger_new (id, monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt)
      SELECT id, monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt FROM pf_ledger;
      DROP TABLE pf_ledger;
      ALTER TABLE pf_ledger_new RENAME TO pf_ledger;
      CREATE INDEX IF NOT EXISTS idx_pf_ledger_emp ON pf_ledger(employeeId);
      CREATE INDEX IF NOT EXISTS idx_pf_ledger_month ON pf_ledger(monthKey);
    `);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}
