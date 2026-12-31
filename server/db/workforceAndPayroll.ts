import fs from 'node:fs';
import {
  calculateEmployeeSalary,
  computeRecurringTotalsForMonth,
  getDaysInMonth,
  getMonthKey,
  normalizeStaffCategory,
  round2,
  type AttendanceRecord,
  type Employee,
  type MonthlyAdjustment,
  type CalculatedSalaryRow,
  type MonthlyPayrollSnapshot,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';
import {addAuditLog} from './logsAndAudit.ts';
import {
  listShifts,
  getMonthRosterEntries,
  parseDefaultOffDays,
  syncRosterToAttendanceAndNightAllowance,
} from './shiftsRoster.ts';
import {getSettings, refreshMonthHashIfUnlocked, getOrCreateMonthConfig} from './settingsAndConfig.ts';
import {getMonthDisbursements} from './payments.ts';
import {getMonthLoanDeductionsMap} from './loans.ts';
import {listRecurringItems, listSalaryArrears} from './compliance.ts';
import {resolveConfinedDocumentPath} from './documents.ts';

export function listEmployees(): Employee[] {
  const rows = db.prepare('SELECT * FROM employees ORDER BY employeeId ASC').all() as unknown as Record<string, unknown>[];
  return rows.map((row) => ({
    id: Number(row.id),
    employeeId: String(row.employeeId),
    name: String(row.name),
    guardianName: String(row.guardianName || ''),
    mobile: String(row.mobile || ''),
    nidNumber: String(row.nidNumber || ''),
    presentAddress: String(row.presentAddress || ''),
    permanentAddress: String(row.permanentAddress || ''),
    staffCategory: normalizeStaffCategory(row.staffCategory),
    salaryGradeId: row.salaryGradeId != null ? Number(row.salaryGradeId) : null,
    defaultShiftId: row.defaultShiftId != null ? Number(row.defaultShiftId) : null,
    defaultOffDays: parseDefaultOffDays(row.defaultOffDays),
    department: String(row.department),
    designation: String(row.designation),
    section: String(row.section || ''),
    joiningDate: String(row.joiningDate),
    basicSalary: Number(row.basicSalary) || 0,
    houseRent: Number(row.houseRent) || 0,
    medicalAllowance: Number(row.medicalAllowance) || 0,
    transportAllowance: Number(row.transportAllowance) || 0,
    otherAllowance: Number(row.otherAllowance) || 0,
    bankInfo: String(row.bankInfo || ''),
    paymentMethodId: row.paymentMethodId != null ? Number(row.paymentMethodId) : null,
    bankName: String(row.bankName || ''),
    branchName: String(row.branchName || ''),
    accountHolderName: String(row.accountHolderName || ''),
    accountNumber: String(row.accountNumber || ''),
    routingNumber: String(row.routingNumber || ''),
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    photo: String(row.photo || ''),
    dob: String(row.dob || ''),
    gender: (row.gender as Employee['gender']) || '',
    bloodGroup: String(row.bloodGroup || ''),
    emergencyContactName: String(row.emergencyContactName || ''),
    emergencyContactMobile: String(row.emergencyContactMobile || ''),
    emergencyContactRelation: String(row.emergencyContactRelation || ''),
    nomineeName: String(row.nomineeName || ''),
    nomineeRelation: String(row.nomineeRelation || ''),
    nomineeMobile: String(row.nomineeMobile || ''),
    nomineeNid: String(row.nomineeNid || ''),
    education: String(row.education || ''),
    experienceDetails: String(row.experienceDetails || ''),
    punchCardId: String(row.punchCardId || ''),
    isNightAllowanceEligible: row.isNightAllowanceEligible !== 0,
    isAttendanceBonusEligible: row.isAttendanceBonusEligible !== 0,
    attendanceBonusAmount:
      row.attendanceBonusAmount != null ? Number(row.attendanceBonusAmount) : null,
    isPfEnrolled: row.isPfEnrolled !== 0,
    isTaxExempt: Boolean(Number(row.isTaxExempt)),
    monthlyTaxOverride:
      row.monthlyTaxOverride != null ? Number(row.monthlyTaxOverride) : null,
    isOvertimeEligible: row.isOvertimeEligible !== 0,
    email: String(row.email || ''),
    maritalStatus: (row.maritalStatus as Employee['maritalStatus']) || '',
    nationality: String(row.nationality || ''),
    passportOrBirthNo: String(row.passportOrBirthNo || ''),
    religion: String(row.religion || ''),
    employmentType: (row.employmentType as Employee['employmentType']) || 'permanent',
    confirmationDate: String(row.confirmationDate || ''),
    contractEndDate: String(row.contractEndDate || ''),
    noticePeriodDays:
      row.noticePeriodDays != null && Number.isFinite(Number(row.noticePeriodDays))
        ? Math.max(0, Math.floor(Number(row.noticePeriodDays)))
        : null,
    workLocation: String(row.workLocation || ''),
    reportingManagerId: String(row.reportingManagerId || ''),
    tinNumber: String(row.tinNumber || ''),
    taxZone: String(row.taxZone || ''),
    pfJoinDate: String(row.pfJoinDate || ''),
    pfMemberId: String(row.pfMemberId || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  }));
}

export function getMonthAttendance(monthKey: string): AttendanceRecord[] {
  return db
    .prepare(
      `SELECT
        monthKey,
        employeeId,
        day,
        status,
        regularOtHours,
        holidayOtHours,
        COALESCE(inTime, '') as inTime,
        COALESCE(outTime, '') as outTime,
        COALESCE(lateMinutes, 0) as lateMinutes,
        COALESCE(compOffDays, 0) as compOffDays
      FROM attendance
      WHERE monthKey = ?
      ORDER BY employeeId, day`
    )
    .all(monthKey) as unknown as AttendanceRecord[];
}

export function getMonthAdjustments(monthKey: string): MonthlyAdjustment[] {
  const rows = db
    .prepare(
      'SELECT monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours, attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance, otherBonus, otherDeduction, deductionNote, updatedAt FROM monthly_adjustments WHERE monthKey = ?'
    )
    .all(monthKey) as unknown as Record<string, unknown>[];

  return rows.map((row) => ({
    monthKey: String(row.monthKey),
    employeeId: String(row.employeeId),
    extraRegularOtHours: Number(row.extraRegularOtHours) || 0,
    extraHolidayOtHours: Number(row.extraHolidayOtHours) || 0,
    attendanceBonus: Number(row.attendanceBonus) || 0,
    attendanceBonusOverride:
      row.attendanceBonusOverride != null ? Number(row.attendanceBonusOverride) : null,
    festivalBonus: Number(row.festivalBonus) || 0,
    productionBonus: Number(row.productionBonus) || 0,
    nightAllowance: Number(row.nightAllowance) || 0,
    otherBonus: Number(row.otherBonus) || 0,
    otherDeduction: Number(row.otherDeduction) || 0,
    deductionNote: String(row.deductionNote || ''),
    updatedAt: String(row.updatedAt || ''),
  }));
}

export function bulkAssignDefaultShiftAndOffDays(params: {
  employeeIds: string[];
  defaultShiftId: number | null;
  defaultOffDays?: number[];
  applyToRosterMonth?: { year: number; month: number } | null;
}): { updatedCount: number } {
  const { employeeIds, defaultShiftId, defaultOffDays, applyToRosterMonth } = params;
  if (!Array.isArray(employeeIds) || employeeIds.length === 0) {
    return { updatedCount: 0 };
  }

  const shiftVal =
    defaultShiftId != null && Number.isInteger(Number(defaultShiftId)) && Number(defaultShiftId) > 0
      ? Number(defaultShiftId)
      : null;
  const offDaysJson = defaultOffDays ? JSON.stringify(parseDefaultOffDays(defaultOffDays)) : null;

  db.exec('BEGIN');
  try {
    const now = new Date().toISOString();
    const updateStmt =
      offDaysJson !== null
        ? db.prepare(
            'UPDATE employees SET defaultShiftId = ?, defaultOffDays = ?, updatedAt = ? WHERE employeeId = ?'
          )
        : db.prepare(
            'UPDATE employees SET defaultShiftId = ?, updatedAt = ? WHERE employeeId = ?'
          );

    for (const eid of employeeIds) {
      if (offDaysJson !== null) {
        updateStmt.run(shiftVal, offDaysJson, now, eid);
      } else {
        updateStmt.run(shiftVal, now, eid);
      }
    }

    if (
      applyToRosterMonth &&
      Number.isInteger(applyToRosterMonth.year) &&
      Number.isInteger(applyToRosterMonth.month)
    ) {
      const monthKey = getMonthKey(applyToRosterMonth.year, applyToRosterMonth.month);
      const lockCheck = db
        .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
        .get(monthKey) as { isLocked?: number } | undefined;

      if (!lockCheck || lockCheck.isLocked !== 1) {
        const totalDays = getDaysInMonth(applyToRosterMonth.year, applyToRosterMonth.month);
        const resolvedOffDays = defaultOffDays ? parseDefaultOffDays(defaultOffDays) : [5];
        const offDaySet = new Set(resolvedOffDays);
        const upsertRoster = db.prepare(`
          INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
          VALUES (?, ?, ?, ?, ?, '')
          ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
            shiftId = excluded.shiftId,
            isWeeklyOff = excluded.isWeeklyOff
        `);

        for (const eid of employeeIds) {
          for (let d = 1; d <= totalDays; d++) {
            const dow = new Date(applyToRosterMonth.year, applyToRosterMonth.month - 1, d).getDay();
            const isOff = offDaySet.has(dow);
            upsertRoster.run(monthKey, eid, d, isOff ? null : shiftVal, isOff ? 1 : 0);
          }
        }

        syncRosterToAttendanceAndNightAllowance(
          applyToRosterMonth.year,
          applyToRosterMonth.month,
          {
            syncHolidays: true,
            syncNightAllowance: true,
            employeeIds,
          }
        );
        refreshMonthHashIfUnlocked(monthKey);
      }
    }

    db.exec('COMMIT');
    return { updatedCount: employeeIds.length };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}


export function clearFutureAttendance(
  monthKey: string,
  fromDay: number,
  allowedEmployeeIds?: string[]
): { deletedCount: number } {
  let deletedCount = 0;
  const allowedSet = Array.isArray(allowedEmployeeIds) ? new Set(allowedEmployeeIds) : null;
  if (allowedSet && allowedSet.size === 0) {
    return {deletedCount: 0};
  }
  db.exec('BEGIN');
  try {
    if (allowedSet) {
      const list = Array.from(allowedSet);
      const placeholders = list.map(() => '?').join(', ');
      const result = db
        .prepare(`DELETE FROM attendance WHERE monthKey = ? AND day >= ? AND employeeId IN (${placeholders})`)
        .run(monthKey, fromDay, ...list);
      deletedCount = Number(result.changes);
    } else {
      const result = db
        .prepare('DELETE FROM attendance WHERE monthKey = ? AND day >= ?')
        .run(monthKey, fromDay);
      deletedCount = Number(result.changes);
    }

    const creditRows = db
      .prepare('SELECT id, sourceRef FROM leave_credits WHERE sourceRef LIKE ?')
      .all(`att:${monthKey}:%`) as Array<{id: number; sourceRef: string}>;
    const delCredit = db.prepare('DELETE FROM leave_credits WHERE id = ?');
    for (const row of creditRows) {
      const match = /^att:(\d{4}-\d{2}):([^:]+):(\d{1,2})$/.exec(String(row.sourceRef || ''));
      if (!match) continue;
      const empId = match[2];
      const dayNum = Number(match[3]);
      if (dayNum >= fromDay && (!allowedSet || allowedSet.has(empId))) {
        delCredit.run(row.id);
      }
    }

    refreshMonthHashIfUnlocked(monthKey);
    const isBn = getSettings().language === 'bn';
    addAuditLog(
      monthKey,
      'ATTENDANCE_CLEAR_FUTURE',
      isBn
        ? `${monthKey} মাসের ${fromDay} তারিখ থেকে পরবর্তী সকল হাজিরা রেকর্ড মুছে ফেলা হয়েছে`
        : `Cleared all attendance records for ${monthKey} from day ${fromDay} onwards`
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { deletedCount };
}


export function deleteEmployeeCascade(id: number): {employeeId: string; name: string; department: string} | null {
  const row = db
    .prepare('SELECT id, employeeId, name, department FROM employees WHERE id = ?')
    .get(id) as {id: number; employeeId: string; name: string; department: string} | undefined;
  if (!row) return null;

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM attendance WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM monthly_adjustments WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM roster_entries WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM salary_disbursements WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM loan_repayments WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_loans WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM leave_credits WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM leave_requests WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_increments WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_settlements WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM employee_recurring_items WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM salary_arrears WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM pf_ledger WHERE employeeId = ?').run(row.employeeId);
    db.prepare('DELETE FROM monthly_payroll_snapshots WHERE employeeId = ?').run(row.employeeId);
    const docsToRemove = db
      .prepare('SELECT storedFilename FROM employee_documents WHERE employeeId = ?')
      .all(row.employeeId) as {storedFilename: string}[];
    db.prepare('DELETE FROM employee_documents WHERE employeeId = ?').run(row.employeeId);
    db.prepare("UPDATE employees SET reportingManagerId = '' WHERE reportingManagerId = ?").run(row.employeeId);
    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
    db.exec('COMMIT');
    for (const d of docsToRemove) {
      const resolved = resolveConfinedDocumentPath(d.storedFilename);
      if (resolved && fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
        } catch {
          // ignore missing file cleanup error
        }
      }
    }
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  return {employeeId: row.employeeId, name: row.name, department: row.department};
}

export function syncRenamedEmployeeIdTables(oldEmployeeId: string, newEmployeeId: string): void {
  if (!oldEmployeeId || !newEmployeeId || oldEmployeeId === newEmployeeId) return;
  db.prepare('UPDATE attendance SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE monthly_adjustments SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE roster_entries SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE salary_disbursements SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_loans SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE loan_repayments SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE leave_credits SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE leave_requests SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_increments SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_settlements SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_recurring_items SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE salary_arrears SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE pf_ledger SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE monthly_payroll_snapshots SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employee_documents SET employeeId = ? WHERE employeeId = ?').run(newEmployeeId, oldEmployeeId);
  db.prepare('UPDATE employees SET reportingManagerId = ? WHERE reportingManagerId = ?').run(newEmployeeId, oldEmployeeId);
}

// ===== Full & Final Settlement Helpers =====


export function clearMonthPayrollSnapshots(monthKey: string): void {
  db.prepare('DELETE FROM monthly_payroll_snapshots WHERE monthKey = ?').run(monthKey);
}

export function freezeMonthPayrollSnapshots(
  monthKey: string,
  actorUsername = 'system',
  useExistingTransaction = false
): number {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const cfg = getOrCreateMonthConfig(year, month);
  const allEmployees = listEmployees();
  const shifts = listShifts();
  const monthAtt = getMonthAttendance(monthKey);
  const monthRoster = getMonthRosterEntries(monthKey);
  const monthAdj = getMonthAdjustments(monthKey);
  const monthDisb = getMonthDisbursements(monthKey);
  const monthLoanDedMap = getMonthLoanDeductionsMap(monthKey);
  const allRec = listRecurringItems();
  const allArrears = listSalaryArrears();
  const appSettings = getSettings();

  const attByEmp = new Map<string, AttendanceRecord[]>();
  for (const rec of monthAtt) {
    const list = attByEmp.get(rec.employeeId);
    if (list) list.push(rec);
    else attByEmp.set(rec.employeeId, [rec]);
  }
  const adjByEmp = new Map<string, MonthlyAdjustment>();
  for (const a of monthAdj) adjByEmp.set(a.employeeId, a);
  const activityEmpIds = new Set<string>([
    ...attByEmp.keys(),
    ...adjByEmp.keys(),
    ...monthDisb.map((d) => d.employeeId),
    ...monthLoanDedMap.keys(),
  ]);

  const includedEmployees = allEmployees.filter(
    (e) => e.status === 'Active' || activityEmpIds.has(e.employeeId)
  );

  const now = new Date().toISOString();
  const actor = String(actorUsername || '').slice(0, 80);
  const upsertStmt = db.prepare(`
    INSERT INTO monthly_payroll_snapshots (monthKey, employeeId, snapshotJson, frozenAt, frozenBy)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(monthKey, employeeId) DO UPDATE SET
      snapshotJson = excluded.snapshotJson,
      frozenAt = excluded.frozenAt,
      frozenBy = excluded.frozenBy
  `);

  if (!useExistingTransaction) db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare('DELETE FROM monthly_payroll_snapshots WHERE monthKey = ?').run(monthKey);
    includedEmployees.forEach((emp, idx) => {
      const recTotals = computeRecurringTotalsForMonth(allRec, emp, monthKey);
      const empArrears = allArrears.filter(
        (a) =>
          a.employeeId === emp.employeeId &&
          ((a.status === 'pending' && a.targetMonthKey <= monthKey) ||
            (a.status === 'posted' && a.targetMonthKey === monthKey))
      );
      const arrearAmount = round2(empArrears.reduce((s, a) => s + a.amount, 0));
      const calc = calculateEmployeeSalary(
        idx + 1,
        emp,
        cfg,
        attByEmp.get(emp.employeeId) || [],
        adjByEmp.get(emp.employeeId),
        {
          rosterEntries: monthRoster,
          shifts,
          loanDeduction: monthLoanDedMap.get(emp.employeeId) || 0,
          recurringAllowance: recTotals.recurringAllowance,
          recurringDeduction: recTotals.recurringDeduction,
          arrearAmount,
          taxConfig: appSettings.taxConfig,
          pfConfig: appSettings.pfConfig,
          latePolicyConfig: appSettings.latePolicyConfig,
        }
      );
      upsertStmt.run(monthKey, emp.employeeId, JSON.stringify(calc), now, actor);
    });
    if (!useExistingTransaction) db.exec('COMMIT;');
  } catch (err) {
    if (!useExistingTransaction) db.exec('ROLLBACK;');
    throw err;
  }

  return includedEmployees.length;
}

export function getMonthPayrollSnapshotMap(monthKey: string): Map<string, MonthlyPayrollSnapshot> {
  const rows = db
    .prepare(
      `SELECT id, monthKey, employeeId, snapshotJson, frozenAt, frozenBy
       FROM monthly_payroll_snapshots
       WHERE monthKey = ?`
    )
    .all(monthKey) as Array<Record<string, unknown>>;
  const map = new Map<string, MonthlyPayrollSnapshot>();
  for (const r of rows) {
    try {
      const snapshot = JSON.parse(String(r.snapshotJson || '{}')) as CalculatedSalaryRow;
      if (!snapshot || typeof snapshot !== 'object' || !snapshot.employee) continue;
      const empId = String(r.employeeId || '');
      map.set(empId, {
        id: Number(r.id),
        monthKey: String(r.monthKey || ''),
        employeeId: empId,
        snapshot,
        frozenAt: String(r.frozenAt || ''),
        frozenBy: String(r.frozenBy || ''),
      });
    } catch {
      // ignore malformed snapshot JSON
    }
  }
  return map;
}

export function getEmployeePayrollSnapshotMap(employeeId: string): Map<string, MonthlyPayrollSnapshot> {
  const rows = db
    .prepare(
      `SELECT id, monthKey, employeeId, snapshotJson, frozenAt, frozenBy
       FROM monthly_payroll_snapshots
       WHERE employeeId = ?
       ORDER BY monthKey DESC`
    )
    .all(employeeId) as Array<Record<string, unknown>>;
  const map = new Map<string, MonthlyPayrollSnapshot>();
  for (const r of rows) {
    try {
      const snapshot = JSON.parse(String(r.snapshotJson || '{}')) as CalculatedSalaryRow;
      if (!snapshot || typeof snapshot !== 'object' || !snapshot.employee) continue;
      const mk = String(r.monthKey || '');
      map.set(mk, {
        id: Number(r.id),
        monthKey: mk,
        employeeId: String(r.employeeId || ''),
        snapshot,
        frozenAt: String(r.frozenAt || ''),
        frozenBy: String(r.frozenBy || ''),
      });
    } catch {
      // ignore malformed snapshot JSON
    }
  }
  return map;
}
