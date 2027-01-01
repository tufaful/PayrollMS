import {
  calculateEmployeeSalary,
  calculateGrossSalary,
  computeRecurringTotalsForMonth,
  getDaysInMonth,
  getMonthCalendarStats,
  getMonthKey,
  round2,
  type AttendanceRecord,
  type Employee,
  type EmployeeIncrementRecord,
  type EmployeeSettlement,
  type IncrementChangeType,
  type IncrementStatus,
  type SettlementPreview,
  type SettlementSeparationType,
  type SettlementStatus,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';
import {listShifts, getEmployeeMonthRosterEntries} from './shiftsRoster.ts';
import {getSettings, getOrCreateMonthConfig} from './settingsAndConfig.ts';
import {
  getEmployeeByEmployeeId,
  getEmployeeMonthAttendance,
  getEmployeeMonthAdjustment,
} from './workforceAndPayroll.ts';
import {listLoans, recalculateLoanPaidAmountTx} from './loans.ts';
import {parseYmdDate, computeEmployeeLeaveBalances} from './leaves.ts';
import {validateSettlementAmounts} from '../httpHelpers.ts';
import {
  listRecurringItems,
  maybeCreateAutoArrearTx,
  listSalaryArrears,
  getEmployeePfBalance,
} from './compliance.ts';

function mapIncrementRow(row: Record<string, unknown>): EmployeeIncrementRecord {
  const rawType = String(row.changeType || 'increment');
  const changeType: IncrementChangeType =
    rawType === 'promotion' || rawType === 'both' || rawType === 'transfer'
      ? rawType
      : 'increment';
  const rawStatus = String(row.status || 'applied');
  const status: IncrementStatus =
    rawStatus === 'scheduled' || rawStatus === 'reverted' ? rawStatus : 'applied';
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    changeType,
    effectiveDate: String(row.effectiveDate || ''),
    prevBasic: round2(Number(row.prevBasic) || 0),
    newBasic: round2(Number(row.newBasic) || 0),
    prevHouseRent: round2(Number(row.prevHouseRent) || 0),
    newHouseRent: round2(Number(row.newHouseRent) || 0),
    prevMedical: round2(Number(row.prevMedical) || 0),
    newMedical: round2(Number(row.newMedical) || 0),
    prevTransport: round2(Number(row.prevTransport) || 0),
    newTransport: round2(Number(row.newTransport) || 0),
    prevOtherAllowance: round2(Number(row.prevOtherAllowance) || 0),
    newOtherAllowance: round2(Number(row.newOtherAllowance) || 0),
    prevGross: round2(Number(row.prevGross) || 0),
    newGross: round2(Number(row.newGross) || 0),
    prevDesignation: String(row.prevDesignation || ''),
    newDesignation: String(row.newDesignation || ''),
    prevDepartment: String(row.prevDepartment || ''),
    newDepartment: String(row.newDepartment || ''),
    prevSalaryGradeId: row.prevSalaryGradeId != null ? Number(row.prevSalaryGradeId) : null,
    newSalaryGradeId: row.newSalaryGradeId != null ? Number(row.newSalaryGradeId) : null,
    reason: String(row.reason || ''),
    appliedToProfile: Boolean(Number(row.appliedToProfile)),
    status,
    appliedAt: String(row.appliedAt || ''),
    revertedAt: String(row.revertedAt || ''),
    recordedBy: String(row.recordedBy || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function listIncrements(employeeId?: string): EmployeeIncrementRecord[] {
  const rows = employeeId
    ? (db
        .prepare(
          `SELECT ei.*, e.name AS employeeName, e.department AS department
           FROM employee_increments ei
           LEFT JOIN employees e ON e.employeeId = ei.employeeId
           WHERE ei.employeeId = ?
           ORDER BY ei.effectiveDate DESC, ei.id DESC`
        )
        .all(employeeId) as Record<string, unknown>[])
    : (db
        .prepare(
          `SELECT ei.*, e.name AS employeeName, e.department AS department
           FROM employee_increments ei
           LEFT JOIN employees e ON e.employeeId = ei.employeeId
           ORDER BY ei.effectiveDate DESC, ei.id DESC`
        )
        .all() as Record<string, unknown>[]);
  return rows.map(mapIncrementRow);
}

export function getIncrementById(id: number): EmployeeIncrementRecord | null {
  const row = db
    .prepare(
      `SELECT ei.*, e.name AS employeeName, e.department AS department
       FROM employee_increments ei
       LEFT JOIN employees e ON e.employeeId = ei.employeeId
       WHERE ei.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapIncrementRow(row) : null;
}

export function createIncrementRecord(input: {
  employeeId: string;
  changeType: IncrementChangeType;
  effectiveDate: string;
  newBasic: number;
  newHouseRent: number;
  newMedical: number;
  newTransport: number;
  newOtherAllowance: number;
  newDesignation: string;
  newDepartment: string;
  newSalaryGradeId?: number | null;
  reason?: string;
  applyToProfile?: boolean;
  scheduleForEffectiveDate?: boolean;
  skipEmployeeUpdate?: boolean;
  recordedBy?: string;
  prevSnapshot?: {
    basicSalary: number;
    houseRent: number;
    medicalAllowance: number;
    transportAllowance: number;
    otherAllowance: number;
    designation: string;
    department: string;
    salaryGradeId?: number | null;
  };
}, options?: {useExistingTransaction?: boolean}): EmployeeIncrementRecord {
  const emp = getEmployeeByEmployeeId(input.employeeId);
  if (!emp && !input.prevSnapshot) {
    throw new Error('Employee not found.');
  }

  const prev = input.prevSnapshot || {
    basicSalary: emp!.basicSalary,
    houseRent: emp!.houseRent,
    medicalAllowance: emp!.medicalAllowance,
    transportAllowance: emp!.transportAllowance,
    otherAllowance: emp!.otherAllowance,
    designation: emp!.designation,
    department: emp!.department,
    salaryGradeId: emp!.salaryGradeId ?? null,
  };

  const prevBasic = round2(prev.basicSalary);
  const prevHouseRent = round2(prev.houseRent);
  const prevMedical = round2(prev.medicalAllowance);
  const prevTransport = round2(prev.transportAllowance);
  const prevOtherAllowance = round2(prev.otherAllowance);
  const prevGross = round2(prevBasic + prevHouseRent + prevMedical + prevTransport + prevOtherAllowance);

  const newBasic = round2(Math.max(0, input.newBasic));
  const newHouseRent = round2(Math.max(0, input.newHouseRent));
  const newMedical = round2(Math.max(0, input.newMedical));
  const newTransport = round2(Math.max(0, input.newTransport));
  const newOtherAllowance = round2(Math.max(0, input.newOtherAllowance));
  const newGross = round2(newBasic + newHouseRent + newMedical + newTransport + newOtherAllowance);

  const now = new Date().toISOString();
  const todayYmd = now.slice(0, 10);
  const isScheduled =
    Boolean(input.scheduleForEffectiveDate) &&
    input.effectiveDate > todayYmd &&
    !input.skipEmployeeUpdate;
  const applyToProfile = isScheduled ? false : input.applyToProfile !== false;
  const status: IncrementStatus = isScheduled ? 'scheduled' : 'applied';
  const appliedAt = !isScheduled && (applyToProfile || input.skipEmployeeUpdate) ? now : '';
  let insertedId = 0;

  const manageTx = !options?.useExistingTransaction;
  if (manageTx) db.exec('BEGIN');
  try {
    const info = db
      .prepare(
        `INSERT INTO employee_increments (
          employeeId, changeType, effectiveDate,
          prevBasic, newBasic, prevHouseRent, newHouseRent, prevMedical, newMedical,
          prevTransport, newTransport, prevOtherAllowance, newOtherAllowance, prevGross, newGross,
          prevDesignation, newDesignation, prevDepartment, newDepartment,
          prevSalaryGradeId, newSalaryGradeId, reason, appliedToProfile, status, appliedAt, revertedAt,
          recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
      )
      .run(
        input.employeeId,
        input.changeType,
        input.effectiveDate,
        prevBasic,
        newBasic,
        prevHouseRent,
        newHouseRent,
        prevMedical,
        newMedical,
        prevTransport,
        newTransport,
        prevOtherAllowance,
        newOtherAllowance,
        prevGross,
        newGross,
        prev.designation,
        input.newDesignation,
        prev.department,
        input.newDepartment,
        prev.salaryGradeId ?? null,
        input.newSalaryGradeId ?? null,
        String(input.reason || '').trim().slice(0, 300),
        applyToProfile || input.skipEmployeeUpdate ? 1 : 0,
        status,
        appliedAt,
        String(input.recordedBy || ''),
        now
      );
    insertedId = Number(info.lastInsertRowid);

    if (applyToProfile && emp && !input.skipEmployeeUpdate) {
      db.prepare(
        `UPDATE employees SET
          basicSalary = ?, houseRent = ?, medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
          designation = ?, department = ?, salaryGradeId = ?, updatedAt = ?
         WHERE employeeId = ?`
      ).run(
        newBasic,
        newHouseRent,
        newMedical,
        newTransport,
        newOtherAllowance,
        input.newDesignation,
        input.newDepartment,
        input.newSalaryGradeId ?? null,
        now,
        input.employeeId
      );
    }
    if (applyToProfile && !isScheduled && newGross > prevGross && !input.skipEmployeeUpdate) {
      maybeCreateAutoArrearTx({
        employeeId: input.employeeId,
        incrementId: insertedId,
        effectiveDate: input.effectiveDate,
        monthlyDiff: round2(newGross - prevGross),
        actorUsername: String(input.recordedBy || ''),
      });
    }
    if (manageTx) db.exec('COMMIT');
  } catch (err) {
    if (manageTx) db.exec('ROLLBACK');
    throw err;
  }

  if (manageTx) bumpDataRevision();
  const created = getIncrementById(insertedId);
  if (!created) throw new Error('Failed to load increment record.');
  return created;
}

export function applyIncrementRecord(id: number): EmployeeIncrementRecord {
  const existing = getIncrementById(id);
  if (!existing) throw new Error('Increment record not found.');
  if (existing.status !== 'scheduled') {
    throw new Error('Only scheduled increment records can be applied.');
  }
  const emp = getEmployeeByEmployeeId(existing.employeeId);
  if (!emp) throw new Error('Employee not found.');

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE employees SET
        basicSalary = ?, houseRent = ?, medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
        designation = ?, department = ?, salaryGradeId = ?, updatedAt = ?
       WHERE employeeId = ?`
    ).run(
      existing.newBasic,
      existing.newHouseRent,
      existing.newMedical,
      existing.newTransport,
      existing.newOtherAllowance,
      existing.newDesignation || emp.designation,
      existing.newDepartment || emp.department,
      existing.newSalaryGradeId ?? null,
      now,
      existing.employeeId
    );
    db.prepare(
      `UPDATE employee_increments SET status = 'applied', appliedToProfile = 1, appliedAt = ? WHERE id = ?`
    ).run(now, id);
    if (existing.newGross > existing.prevGross) {
      maybeCreateAutoArrearTx({
        employeeId: existing.employeeId,
        incrementId: id,
        effectiveDate: existing.effectiveDate,
        monthlyDiff: round2(existing.newGross - existing.prevGross),
        actorUsername: 'system',
      });
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updated = getIncrementById(id);
  if (!updated) throw new Error('Failed to load applied increment record.');
  return updated;
}

export function applyDueScheduledIncrements(): {appliedCount: number; appliedIds: number[]} {
  const todayYmd = new Date().toISOString().slice(0, 10);
  const dueRows = db
    .prepare(
      `SELECT id FROM employee_increments
       WHERE status = 'scheduled' AND effectiveDate <= ?
       ORDER BY effectiveDate ASC, id ASC`
    )
    .all(todayYmd) as Array<{id: number}>;

  if (dueRows.length === 0) return {appliedCount: 0, appliedIds: []};

  const appliedIds: number[] = [];
  for (const row of dueRows) {
    try {
      applyIncrementRecord(row.id);
      appliedIds.push(row.id);
    } catch {
      // Skip if employee was deleted or record invalid
    }
  }
  return {appliedCount: appliedIds.length, appliedIds};
}

export function revertIncrementRecord(id: number): EmployeeIncrementRecord {
  const existing = getIncrementById(id);
  if (!existing) throw new Error('Increment record not found.');
  if (existing.status !== 'applied' || !existing.appliedToProfile) {
    throw new Error('Only applied increments can be reverted.');
  }

  const newerApplied = db
    .prepare(
      `SELECT id FROM employee_increments
       WHERE employeeId = ? AND id > ? AND status = 'applied' AND appliedToProfile = 1
       LIMIT 1`
    )
    .get(existing.employeeId, existing.id) as {id: number} | undefined;
  if (newerApplied) {
    throw new Error('A newer increment is already applied for this employee. Revert the newest increment first.');
  }

  const emp = getEmployeeByEmployeeId(existing.employeeId);
  if (!emp) throw new Error('Employee not found.');

  const postedArrear = db
    .prepare("SELECT id FROM salary_arrears WHERE incrementId = ? AND status = 'posted' LIMIT 1")
    .get(id) as {id: number} | undefined;
  if (postedArrear) {
    throw new Error('The auto-generated salary arrear for this increment has already been posted to payroll and cannot be reverted automatically.');
  }

  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `UPDATE employees SET
        basicSalary = ?, houseRent = ?, medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
        designation = ?, department = ?, salaryGradeId = ?, updatedAt = ?
       WHERE employeeId = ?`
    ).run(
      existing.prevBasic,
      existing.prevHouseRent,
      existing.prevMedical,
      existing.prevTransport,
      existing.prevOtherAllowance,
      existing.prevDesignation || emp.designation,
      existing.prevDepartment || emp.department,
      existing.prevSalaryGradeId ?? null,
      now,
      existing.employeeId
    );
    db.prepare("DELETE FROM salary_arrears WHERE incrementId = ? AND status = 'pending'").run(id);
    db.prepare(
      `UPDATE employee_increments SET status = 'reverted', appliedToProfile = 0, revertedAt = ? WHERE id = ?`
    ).run(now, id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updated = getIncrementById(id);
  if (!updated) throw new Error('Failed to load reverted increment record.');
  return updated;
}

export function deleteIncrementRecord(id: number): boolean {
  const info = db.prepare('DELETE FROM employee_increments WHERE id = ?').run(id);
  if (info.changes > 0) {
    bumpDataRevision();
    return true;
  }
  return false;
}

// ===== Employee Cascade Delete / ID Rename Helpers =====


function mapSettlementRow(row: Record<string, unknown>): EmployeeSettlement {
  const rawSep = String(row.separationType || 'resigned');
  const separationType: SettlementSeparationType =
    rawSep === 'terminated' || rawSep === 'retired' || rawSep === 'other' ? rawSep : 'resigned';
  const leaveEncashmentDivisor: 30 | 26 = Number(row.leaveEncashmentDivisor) === 26 ? 26 : 30;
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: String(row.employeeName || ''),
    department: String(row.department || ''),
    designation: String(row.designation || ''),
    joiningDate: String(row.joiningDate || ''),
    separationType,
    lastWorkingDay: String(row.lastWorkingDay || ''),
    settlementMonthKey: String(row.settlementMonthKey || ''),
    workedDaysInMonth: round2(Number(row.workedDaysInMonth) || 0),
    payableDaysInMonth: round2(Number(row.payableDaysInMonth) || 30),
    proRataBasic: round2(Number(row.proRataBasic) || 0),
    proRataGross: round2(Number(row.proRataGross) || 0),
    overtimeAmount: round2(Number(row.overtimeAmount) || 0),
    bonusAmount: round2(Number(row.bonusAmount) || 0),
    leaveEncashmentDays: round2(Number(row.leaveEncashmentDays) || 0),
    leaveEncashmentDivisor,
    leaveEncashmentAmount: round2(Number(row.leaveEncashmentAmount) || 0),
    serviceBenefitAmount: round2(Number(row.serviceBenefitAmount) || 0),
    otherAddition: round2(Number(row.otherAddition) || 0),
    pfPayoutAmount: round2(Number(row.pfPayoutAmount) || 0),
    attendanceDeduction: round2(Number(row.attendanceDeduction) || 0),
    loanRecoveryAmount: round2(Number(row.loanRecoveryAmount) || 0),
    taxDeduction: round2(Number(row.taxDeduction) || 0),
    otherDeduction: round2(Number(row.otherDeduction) || 0),
    grossSettlement: round2(Number(row.grossSettlement) || 0),
    totalDeduction: round2(Number(row.totalDeduction) || 0),
    netPayable: round2(Number(row.netPayable) || 0),
    note: String(row.note || ''),
    status: row.status === 'finalized' ? 'finalized' : 'draft',
    loansSettled: Boolean(Number(row.loansSettled)),
    pfSettled: Boolean(Number(row.pfSettled)),
    employeeDeactivated: Boolean(Number(row.employeeDeactivated)),
    finalizedBy: String(row.finalizedBy || ''),
    finalizedAt: String(row.finalizedAt || ''),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listSettlements(): EmployeeSettlement[] {
  const rows = db
    .prepare(
      `SELECT * FROM employee_settlements
       ORDER BY CASE status WHEN 'draft' THEN 0 ELSE 1 END, lastWorkingDay DESC, id DESC`
    )
    .all() as Record<string, unknown>[];
  return rows.map(mapSettlementRow);
}

export function getSettlementById(id: number): EmployeeSettlement | null {
  const row = db
    .prepare('SELECT * FROM employee_settlements WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapSettlementRow(row) : null;
}

export function computeSettlementPreview(
  employeeId: string,
  lastWorkingDay: string,
  leaveEncashmentDivisor: 30 | 26 = 30
): SettlementPreview {
  const emp = getEmployeeByEmployeeId(employeeId);
  if (!emp) throw new Error('Employee not found.');

  const parsedLwd = parseYmdDate(lastWorkingDay);
  if (!parsedLwd) throw new Error('Last working day must be a valid YYYY-MM-DD date.');

  const monthKey = getMonthKey(parsedLwd.year, parsedLwd.month);
  const cfg = getOrCreateMonthConfig(parsedLwd.year, parsedLwd.month);
  const stats = getMonthCalendarStats(
    cfg.year,
    cfg.month,
    cfg.weeklyHolidays,
    cfg.payableDaysMode,
    cfg.customPayableDays
  );

  // Filter attendance up to lastWorkingDay only: post-LWD days stay non-absent ('W') so only pre-LWD absences/late penalties apply
  const allAtt = getEmployeeMonthAttendance(monthKey, employeeId);
  const attUpToLwd: AttendanceRecord[] = [];
  const attMap = new Map<number, AttendanceRecord>();
  for (const a of allAtt) attMap.set(a.day, a);
  for (let d = 1; d <= stats.totalCalendarDays; d++) {
    const existingRec = attMap.get(d);
    if (d <= parsedLwd.day) {
      if (existingRec) attUpToLwd.push(existingRec);
    } else {
      attUpToLwd.push({
        monthKey,
        employeeId,
        day: d,
        status: 'W',
        regularOtHours: 0,
        holidayOtHours: 0,
      });
    }
  }

  const settings = getSettings();
  const adj = getEmployeeMonthAdjustment(monthKey, employeeId) || undefined;
  const shifts = listShifts();
  const roster = getEmployeeMonthRosterEntries(monthKey, employeeId);
  const recurringItems = listRecurringItems(employeeId);
  const {recurringAllowance, recurringDeduction} = computeRecurringTotalsForMonth(
    recurringItems,
    emp,
    monthKey
  );
  const pendingArrears = listSalaryArrears({employeeId, status: 'pending'}).filter(
    (a) => a.targetMonthKey <= monthKey
  );
  const arrearAmount = round2(pendingArrears.reduce((s, a) => s + (Number(a.amount) || 0), 0));

  const calc = calculateEmployeeSalary(1, emp, cfg, attUpToLwd, adj, {
    rosterEntries: roster,
    shifts,
    loanDeduction: 0,
    recurringAllowance,
    recurringDeduction,
    arrearAmount,
    taxConfig: settings.taxConfig,
    pfConfig: settings.pfConfig,
    latePolicyConfig: settings.latePolicyConfig,
  });

  const grossSalary = calculateGrossSalary(emp);
  const payableDaysInMonth = Math.max(1, stats.payableDaysUsed);
  const workedDaysInMonth = Math.min(parsedLwd.day, stats.totalCalendarDays);
  const proRataRatio = Math.min(1, workedDaysInMonth / payableDaysInMonth);
  const proRataBasic = round2(emp.basicSalary * proRataRatio);
  const proRataSalary = round2(grossSalary * proRataRatio);
  const scaledTaxDeduction = round2((calc.taxDeduction || 0) * proRataRatio);

  // Leave encashment: remaining annual leave days for LWD year * (basic / 30 or 26)
  const leaveBal = computeEmployeeLeaveBalances(parsedLwd.year, [emp])[0];
  const remainingAnnualLeaveDays = leaveBal ? leaveBal.annualRemaining : 0;
  const dailyLeaveEncashmentRate = round2(emp.basicSalary / 30);
  const dailyLeaveEncashmentRate26 = round2(emp.basicSalary / 26);
  const activeDivisorRate =
    leaveEncashmentDivisor === 26 ? dailyLeaveEncashmentRate26 : dailyLeaveEncashmentRate;
  const suggestedLeaveEncashment = round2(remainingAnnualLeaveDays * activeDivisorRate);

  // Tenure calculation
  const joinParsed = parseYmdDate(emp.joiningDate);
  let totalMonths = 0;
  if (joinParsed && parsedLwd.utcMs >= joinParsed.utcMs) {
    totalMonths = Math.max(
      0,
      (parsedLwd.year - joinParsed.year) * 12 + (parsedLwd.month - joinParsed.month)
    );
  }
  const tenureYears = Math.floor(totalMonths / 12);
  const tenureMonths = totalMonths % 12;
  // Standard BD service benefit suggestion: 1 month basic per completed year if >= 1 year
  const suggestedServiceBenefit = tenureYears >= 1 ? round2(tenureYears * emp.basicSalary) : 0;

  // Outstanding active/paused loans
  const empLoans = listLoans({includeRepayments: false}).filter(
    (l) => l.employeeId === employeeId && (l.status === 'active' || l.status === 'paused') && l.remainingBalance > 0
  );
  const outstandingLoanBalance = round2(empLoans.reduce((s, l) => s + l.remainingBalance, 0));

  // Check if settlement month salary was already marked Paid in disbursement
  const disbRow = db
    .prepare('SELECT status, paidAmount FROM salary_disbursements WHERE monthKey = ? AND employeeId = ?')
    .get(monthKey, employeeId) as {status?: string; paidAmount?: number} | undefined;
  const alreadyPaidStatus: 'paid' | 'unpaid' = disbRow?.status === 'paid' ? 'paid' : 'unpaid';
  const alreadyPaidAmount = alreadyPaidStatus === 'paid' ? round2(Number(disbRow?.paidAmount) || 0) : 0;

  const finalizedRow = db
    .prepare("SELECT id FROM employee_settlements WHERE employeeId = ? AND status = 'finalized' LIMIT 1")
    .get(employeeId) as {id: number} | undefined;

  const existingRow = db
    .prepare('SELECT * FROM employee_settlements WHERE employeeId = ? ORDER BY id DESC LIMIT 1')
    .get(employeeId) as Record<string, unknown> | undefined;

  const pfBal = getEmployeePfBalance(employeeId);

  return {
    employee: emp,
    lastWorkingDay,
    settlementMonthKey: monthKey,
    tenureYears,
    tenureMonths,
    workedDaysInMonth,
    payableDaysInMonth,
    proRataBasic,
    proRataSalary,
    overtimeAmount: calc.totalOtAmount,
    bonusAmount: calc.totalBonus,
    otherAddition: round2(calc.recurringAllowance + calc.arrearAmount),
    attendanceDeduction: calc.attendanceDeduction,
    taxDeduction: scaledTaxDeduction,
    otherPayrollDeduction: round2(
      calc.otherDeduction + calc.recurringDeduction + calc.latePenaltyAmount
    ),
    remainingAnnualLeaveDays,
    dailyLeaveEncashmentRate,
    dailyLeaveEncashmentRate26,
    suggestedLeaveEncashment,
    suggestedServiceBenefit,
    outstandingLoanBalance,
    activeLoanCount: empLoans.length,
    pfEmployeeBalance: pfBal.employeeShare,
    pfEmployerBalance: pfBal.employerShare,
    pfTotalBalance: pfBal.totalBalance,
    monthIsLocked: Boolean(cfg.isLocked),
    alreadyPaidAmount,
    alreadyPaidStatus,
    hasFinalizedSettlement: Boolean(finalizedRow),
    existingSettlement: existingRow ? mapSettlementRow(existingRow) : null,
  };
}

export function saveSettlement(input: {
  id?: number;
  employeeId: string;
  separationType: SettlementSeparationType;
  lastWorkingDay: string;
  workedDaysInMonth: number;
  payableDaysInMonth: number;
  proRataBasic: number;
  proRataGross: number;
  overtimeAmount: number;
  bonusAmount: number;
  leaveEncashmentDays: number;
  leaveEncashmentDivisor?: 30 | 26;
  leaveEncashmentAmount: number;
  serviceBenefitAmount: number;
  otherAddition: number;
  pfPayoutAmount?: number;
  attendanceDeduction: number;
  loanRecoveryAmount: number;
  taxDeduction?: number;
  otherDeduction: number;
  note?: string;
  finalize?: boolean;
  settleLoans?: boolean;
  settlePf?: boolean;
  deactivateEmployee?: boolean;
  actorUsername?: string;
}): EmployeeSettlement {
  const emp = getEmployeeByEmployeeId(input.employeeId);
  if (!emp) throw new Error('Employee not found.');
  const parsedLwd = parseYmdDate(input.lastWorkingDay);
  if (!parsedLwd) throw new Error('Last working day must be YYYY-MM-DD.');

  const monthKey = getMonthKey(parsedLwd.year, parsedLwd.month);
  const now = new Date().toISOString();
  const actor = String(input.actorUsername || '');
  const leaveEncashmentDivisor: 30 | 26 = input.leaveEncashmentDivisor === 26 ? 26 : 30;
  const finalize = Boolean(input.finalize);
  const status: SettlementStatus = finalize ? 'finalized' : 'draft';
  let loansSettled = false;
  let pfSettled = false;
  let employeeDeactivated = false;
  let savedId = input.id || 0;
  let pfPayoutAmount = 0;
  let loanRecoveryAmount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (finalize) {
      const otherFinalized = db
        .prepare("SELECT id FROM employee_settlements WHERE employeeId = ? AND status = 'finalized' AND id != ? LIMIT 1")
        .get(emp.employeeId, savedId) as {id: number} | undefined;
      if (otherFinalized) {
        throw new Error('A finalized Full & Final settlement already exists for this employee.');
      }
    }

    const preview = computeSettlementPreview(emp.employeeId, input.lastWorkingDay, leaveEncashmentDivisor);
    const totalCalendarDays = getDaysInMonth(parsedLwd.year, parsedLwd.month);
    const validated = validateSettlementAmounts(
      {
        workedDaysInMonth: input.workedDaysInMonth,
        payableDaysInMonth: input.payableDaysInMonth,
        proRataGross: input.proRataGross,
        overtimeAmount: input.overtimeAmount,
        bonusAmount: input.bonusAmount,
        leaveEncashmentDays: input.leaveEncashmentDays,
        leaveEncashmentDivisor,
        leaveEncashmentAmount: input.leaveEncashmentAmount,
        serviceBenefitAmount: input.serviceBenefitAmount,
        otherAddition: input.otherAddition,
        pfPayoutAmount: input.pfPayoutAmount ?? 0,
        attendanceDeduction: input.attendanceDeduction,
        loanRecoveryAmount: input.loanRecoveryAmount,
        taxDeduction: input.taxDeduction ?? 0,
        otherDeduction: input.otherDeduction,
      },
      {
        basicSalary: emp.basicSalary,
        fullMonthlyGross: calculateGrossSalary(emp),
        totalCalendarDays,
        outstandingLoanBalance: preview.outstandingLoanBalance,
        pfTotalBalance: preview.pfTotalBalance ?? 0,
      }
    );
    pfPayoutAmount = validated.pfPayoutAmount;
    loanRecoveryAmount = validated.loanRecoveryAmount;

    if (savedId > 0) {
      const existing = getSettlementById(savedId);
      if (!existing) throw new Error('Settlement record not found.');
      if (existing.employeeId !== emp.employeeId) {
        throw new Error('Settlement record does not belong to this employee.');
      }
      if (existing.status === 'finalized') {
        throw new Error('This settlement has already been finalized and cannot be edited.');
      }

      db.prepare(
        `UPDATE employee_settlements SET
          separationType = ?, lastWorkingDay = ?, settlementMonthKey = ?,
          workedDaysInMonth = ?, payableDaysInMonth = ?, proRataBasic = ?, proRataGross = ?,
          overtimeAmount = ?, bonusAmount = ?, leaveEncashmentDays = ?, leaveEncashmentDivisor = ?, leaveEncashmentAmount = ?,
          serviceBenefitAmount = ?, otherAddition = ?, pfPayoutAmount = ?, attendanceDeduction = ?, loanRecoveryAmount = ?,
          taxDeduction = ?, otherDeduction = ?, grossSettlement = ?, totalDeduction = ?, netPayable = ?,
          note = ?, status = ?, finalizedBy = ?, finalizedAt = ?, updatedAt = ?
         WHERE id = ?`
      ).run(
        input.separationType,
        input.lastWorkingDay,
        monthKey,
        validated.workedDaysInMonth,
        validated.payableDaysInMonth,
        validated.proRataBasic,
        validated.proRataGross,
        validated.overtimeAmount,
        validated.bonusAmount,
        validated.leaveEncashmentDays,
        validated.leaveEncashmentDivisor,
        validated.leaveEncashmentAmount,
        validated.serviceBenefitAmount,
        validated.otherAddition,
        validated.pfPayoutAmount,
        validated.attendanceDeduction,
        validated.loanRecoveryAmount,
        validated.taxDeduction,
        validated.otherDeduction,
        validated.grossSettlement,
        validated.totalDeduction,
        validated.netPayable,
        String(input.note || '').trim().slice(0, 400),
        status,
        finalize ? actor : '',
        finalize ? now : '',
        now,
        savedId
      );
    } else {
      const info = db
        .prepare(
          `INSERT INTO employee_settlements (
            employeeId, employeeName, department, designation, joiningDate,
            separationType, lastWorkingDay, settlementMonthKey,
            workedDaysInMonth, payableDaysInMonth, proRataBasic, proRataGross,
            overtimeAmount, bonusAmount, leaveEncashmentDays, leaveEncashmentDivisor, leaveEncashmentAmount,
            serviceBenefitAmount, otherAddition, pfPayoutAmount, attendanceDeduction, loanRecoveryAmount,
            taxDeduction, otherDeduction, grossSettlement, totalDeduction, netPayable,
            note, status, loansSettled, pfSettled, employeeDeactivated, finalizedBy, finalizedAt,
            createdBy, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?)`
        )
        .run(
          emp.employeeId,
          emp.name,
          emp.department,
          emp.designation,
          emp.joiningDate,
          input.separationType,
          input.lastWorkingDay,
          monthKey,
          validated.workedDaysInMonth,
          validated.payableDaysInMonth,
          validated.proRataBasic,
          validated.proRataGross,
          validated.overtimeAmount,
          validated.bonusAmount,
          validated.leaveEncashmentDays,
          validated.leaveEncashmentDivisor,
          validated.leaveEncashmentAmount,
          validated.serviceBenefitAmount,
          validated.otherAddition,
          validated.pfPayoutAmount,
          validated.attendanceDeduction,
          validated.loanRecoveryAmount,
          validated.taxDeduction,
          validated.otherDeduction,
          validated.grossSettlement,
          validated.totalDeduction,
          validated.netPayable,
          String(input.note || '').trim().slice(0, 400),
          status,
          finalize ? actor : '',
          finalize ? now : '',
          actor,
          now,
          now
        );
      savedId = Number(info.lastInsertRowid);
    }

    if (finalize) {
      if (input.settleLoans !== false && loanRecoveryAmount > 0) {
        let remainingToApply = loanRecoveryAmount;
        const loanRows = db
          .prepare(
            `SELECT id, employeeId, principalAmount, COALESCE(totalPayableAmount, 0) AS totalPayableAmount, paidAmount, status
             FROM employee_loans
             WHERE employeeId = ? AND status IN ('active', 'paused')
             ORDER BY id ASC`
          )
          .all(emp.employeeId) as Array<{
            id: number;
            employeeId: string;
            principalAmount: number;
            totalPayableAmount: number;
            paidAmount: number;
            status: string;
          }>;

        for (const lr of loanRows) {
          if (remainingToApply <= 0.005) break;
          const totalPayable =
            Number(lr.totalPayableAmount) > 0
              ? Math.max(Number(lr.principalAmount), Number(lr.totalPayableAmount))
              : Number(lr.principalAmount);
          const owed = round2(Math.max(0, totalPayable - Number(lr.paidAmount)));
          if (owed <= 0) continue;
          const payAmt = round2(Math.min(owed, remainingToApply));
          db.prepare(
            `INSERT INTO loan_repayments (
              loanId, employeeId, monthKey, amount, source, paymentMethod, note, recordedBy, createdAt
            ) VALUES (?, ?, ?, ?, 'manual', 'Full & Final Settlement', ?, ?, ?)`
          ).run(
            lr.id,
            emp.employeeId,
            monthKey,
            payAmt,
            `Settled in Final Settlement #${savedId}`,
            actor,
            now
          );
          recalculateLoanPaidAmountTx(lr.id);
          remainingToApply = round2(remainingToApply - payAmt);
          loansSettled = true;
        }
      }

      if (input.settlePf !== false && pfPayoutAmount > 0) {
        const pfBal = getEmployeePfBalance(emp.employeeId);
        if (pfPayoutAmount > pfBal.totalBalance + 0.01) {
          throw new Error(
            `PF payout (${pfPayoutAmount.toFixed(2)}) exceeds available PF balance (${pfBal.totalBalance.toFixed(2)}).`
          );
        }
        if (pfBal.totalBalance > 0) {
          const payout = round2(Math.min(pfPayoutAmount, pfBal.totalBalance));
          const empRatio = pfBal.employeeShare / pfBal.totalBalance;
          const empDed = round2(Math.min(pfBal.employeeShare, payout * empRatio));
          const erDed = round2(Math.min(pfBal.employerShare, payout - empDed));
          db.prepare(
            `INSERT INTO pf_ledger (
              monthKey, employeeId, employeeShare, employerShare, source, note, recordedBy, createdAt
            ) VALUES (?, ?, ?, ?, 'settlement', ?, ?, ?)`
          ).run(
            monthKey,
            emp.employeeId,
            empDed > 0 ? -empDed : 0,
            erDed > 0 ? -erDed : 0,
            `PF Payout in Final Settlement #${savedId}`,
            actor,
            now
          );
          pfSettled = true;
        }
      }

      if (input.deactivateEmployee !== false && emp.status !== 'Inactive') {
        db.prepare("UPDATE employees SET status = 'Inactive', updatedAt = ? WHERE employeeId = ?").run(
          now,
          emp.employeeId
        );
        employeeDeactivated = true;
      }

      db.prepare(
        'UPDATE employee_settlements SET loansSettled = ?, pfSettled = ?, employeeDeactivated = ? WHERE id = ?'
      ).run(loansSettled ? 1 : 0, pfSettled ? 1 : 0, employeeDeactivated ? 1 : 0, savedId);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const saved = getSettlementById(savedId);
  if (!saved) throw new Error('Failed to load settlement record.');
  return saved;
}

export function deleteSettlement(id: number): boolean {
  const existing = getSettlementById(id);
  if (!existing) return false;
  if (existing.status === 'finalized') {
    throw new Error('Finalized settlements cannot be deleted.');
  }
  const info = db.prepare('DELETE FROM employee_settlements WHERE id = ?').run(id);
  if (info.changes > 0) {
    bumpDataRevision();
    return true;
  }
  return false;
}

// =========================================================================
// CUSTOM LEAVE TYPES & CREDITS (COMP-OFF / BONUS LEAVE)
// =========================================================================
