import {
  getDaysInMonth,
  getMonthCalendarStats,
  normalizeStaffCategory,
  resolveEmployeeDayRoster,
  round2,
  STAFF_CATEGORY_LABELS,
  type AttendanceRecord,
  type AttendanceStatus,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeLeaveBalance,
  type EmployeeLoan,
  type EmployeeRecurringItem,
  type MonthlyPayrollSnapshot,
  type PfLedgerEntry,
  type RosterEntry,
  type SalaryArrear,
  type SalaryDisbursement,
  type ShiftDefinition,
} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';
import {getMonthRosterEntries, listShifts} from './shiftsRoster.ts';
import {getOrCreateMonthConfig, getSettings} from './settingsAndConfig.ts';
import {getMonthDisbursements} from './payments.ts';
import {listLoans} from './loans.ts';
import {computeEmployeeLeaveBalances} from './leaves.ts';
import {listPfLedger, listRecurringItems, listSalaryArrears} from './compliance.ts';
import {
  getMonthAttendance,
  getMonthPayrollSnapshotMap,
  listEmployees,
  normalizeAllowedDepartments,
} from './workforceAndPayroll.ts';
import {
  computeMonthPayrollRows,
  getScopedMonthSalaryRows,
} from './payrollQueries.ts';

export interface SingleEmployeePayslipResult {
  row: CalculatedSalaryRow;
  disbursement: SalaryDisbursement | null;
  leaveBalance: EmployeeLeaveBalance | null;
  loans: EmployeeLoan[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  isLocked: boolean;
}

export function getSingleEmployeePayslipData(params: {
  monthKey: string;
  employeeId: string;
  allowedDepartments?: Set<string> | null;
}): SingleEmployeePayslipResult | null {
  const {year, isLocked, scopedRows} = getScopedMonthSalaryRows(
    params.monthKey,
    params.allowedDepartments
  );
  const row = scopedRows.find((r) => r.employee.employeeId === params.employeeId);
  if (!row) return null;

  const disbursement =
    getMonthDisbursements(params.monthKey).find((d) => d.employeeId === params.employeeId) || null;
  const leaveBalances = computeEmployeeLeaveBalances(year, [row.employee]);
  const leaveBalance = leaveBalances.find((b) => b.employeeId === params.employeeId) || null;
  const loans = listLoans({includeRepayments: true}).filter((l) => l.employeeId === params.employeeId);
  const recurringItems = listRecurringItems(params.employeeId);
  const salaryArrears = listSalaryArrears({employeeId: params.employeeId});
  const pfLedger = listPfLedger({employeeId: params.employeeId});

  return {
    row,
    disbursement,
    leaveBalance,
    loans,
    recurringItems,
    salaryArrears,
    pfLedger,
    isLocked,
  };
}

export interface DashboardAlertItem {
  employeeId: string;
  name: string;
  department: string;
  status: AttendanceStatus;
  shiftCode: string;
  shiftName: string;
  isWeeklyOff: boolean;
  lateMinutes: number;
  inTime: string;
}

export interface DashboardDeptBreakdownRow {
  department: string;
  total: number;
  scheduled: number;
  present: number;
  halfDay: number;
  absent: number;
  leave: number;
  late: number;
  otHours: number;
  pendingFuture: number;
}

export interface DashboardShiftBreakdownRow {
  key: string;
  code: string;
  name: string;
  window: string;
  isNightShift: boolean;
  isWeeklyOff: boolean;
  scheduled: number;
  present: number;
  halfDay: number;
  absent: number;
  leave: number;
  late: number;
  otHours: number;
  pendingFuture: number;
}

export interface DashboardDailySummary {
  totalActive: number;
  recordedCount: number;
  pendingFutureCount: number;
  scheduledWorkCount: number;
  presentCount: number;
  onTimePresentCount: number;
  halfDayCount: number;
  absentCount: number;
  leaveCount: number;
  weeklyOffCount: number;
  publicHolidayCount: number;
  attendanceRate: number;
  lateCount: number;
  onTimeRate: number;
  avgLateMinutes: number;
  maxLateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
  otWorkerCount: number;
  nightDutyCount: number;
  absentTotal: number;
  lateTotal: number;
  absentAndLeaveList: DashboardAlertItem[];
  lateList: DashboardAlertItem[];
  deptBreakdown: DashboardDeptBreakdownRow[];
  shiftBreakdown: DashboardShiftBreakdownRow[];
}

export interface DashboardMonthlyDeptRow {
  department: string;
  count: number;
  gross: number;
  otHours: number;
  otAmount: number;
  bonus: number;
  deduction: number;
  net: number;
}

export interface DashboardMonthlySummary {
  totalGrossSalary: number;
  totalPresentDays: number;
  totalAbsentDays: number;
  workersWithPresence: number;
  workersWithAbsences: number;
  monthlyOtHours: number;
  monthlyRegularOtHours: number;
  monthlyHolidayOtHours: number;
  totalOtAmount: number;
  totalBonus: number;
  totalDeduction: number;
  totalNetPayable: number;
  monthlyDeptRows: DashboardMonthlyDeptRow[];
}

export interface DashboardSummaryResult {
  monthKey: string;
  year: number;
  month: number;
  smartDefaultDay: number;
  selectedDay: number;
  totalCalendarDays: number;
  activeEmployeeCount: number;
  inactiveEmployeeCount: number;
  totalEmployeeCount: number;
  calStats: ReturnType<typeof getMonthCalendarStats>;
  dailySummary: DashboardDailySummary | null;
  monthlySummary: DashboardMonthlySummary;
}

export function getDashboardSummaryData(params: {
  monthKey: string;
  day?: number;
  todayYmd?: string;
  alertSearch?: string;
  alertLimit?: number;
  canSeeAttendance: boolean;
  canSeeSalary: boolean;
  allowedDepartments?: Set<string> | null;
}): DashboardSummaryResult {
  const match = /^(\d{4})-(\d{2})$/.exec(params.monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${params.monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const cfg = getOrCreateMonthConfig(year, month);
  const calStats = getMonthCalendarStats(
    year,
    month,
    cfg.weeklyHolidays,
    cfg.payableDaysMode,
    cfg.customPayableDays
  );

  const allowedDepts = normalizeAllowedDepartments(params.allowedDepartments);
  const allEmployees = listEmployees();
  const scopedAllEmployees = allowedDepts
    ? allEmployees.filter((e) => allowedDepts.has(e.department.trim().toLowerCase()))
    : allEmployees;
  const activeEmployees = scopedAllEmployees.filter((e) => e.status === 'Active');
  const inactiveEmployeeCount = scopedAllEmployees.length - activeEmployees.length;
  const activeEmpIdSet = new Set(activeEmployees.map((e) => e.employeeId));

  const now = new Date();
  const localTodayYmd =
    params.todayYmd && /^\d{4}-\d{2}-\d{2}$/.test(params.todayYmd)
      ? params.todayYmd
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
          now.getDate()
        ).padStart(2, '0')}`;
  const [todayYear, todayMonth, todayDay] = localTodayYmd.split('-').map(Number);

  const monthAtt = params.canSeeAttendance ? getMonthAttendance(params.monthKey) : [];

  let smartDefaultDay = 1;
  if (year === todayYear && month === todayMonth) {
    smartDefaultDay = Math.min(Math.max(1, todayDay), calStats.totalCalendarDays);
  } else {
    let latestRecordedDay = 0;
    for (const rec of monthAtt) {
      if (
        rec.day >= 1 &&
        rec.day <= calStats.totalCalendarDays &&
        (activeEmpIdSet.size === 0 || activeEmpIdSet.has(rec.employeeId))
      ) {
        if (rec.day > latestRecordedDay) latestRecordedDay = rec.day;
      }
    }
    if (latestRecordedDay > 0) {
      smartDefaultDay = latestRecordedDay;
    } else if (year < todayYear || (year === todayYear && month < todayMonth)) {
      smartDefaultDay = calStats.totalCalendarDays;
    }
  }

  const requestedDay = Number(params.day);
  const selectedDay =
    Number.isFinite(requestedDay) && requestedDay >= 1
      ? Math.min(Math.floor(requestedDay), calStats.totalCalendarDays)
      : smartDefaultDay;

  let dailySummary: DashboardDailySummary | null = null;

  if (params.canSeeAttendance) {
    const selectedYmd = `${year}-${String(month).padStart(2, '0')}-${String(selectedDay).padStart(
      2,
      '0'
    )}`;
    const isFutureDate = selectedYmd > localTodayYmd;
    const shifts = listShifts();
    const shiftById = new Map<number, ShiftDefinition>();
    for (const s of shifts) shiftById.set(s.id, s);

    const dayAttendanceMap = new Map<string, AttendanceRecord>();
    for (const rec of monthAtt) {
      if (rec.day === selectedDay) dayAttendanceMap.set(rec.employeeId, rec);
    }

    const dayRosterMap = new Map<string, RosterEntry>();
    for (const entry of getMonthRosterEntries(params.monthKey)) {
      if (entry.day === selectedDay) dayRosterMap.set(entry.employeeId, entry);
    }

    let recordedCount = 0;
    let pendingFutureCount = 0;
    let presentCount = 0;
    let onTimePresentCount = 0;
    let halfDayCount = 0;
    let absentCount = 0;
    let leaveCount = 0;
    let weeklyOffCount = 0;
    let publicHolidayCount = 0;
    let lateCount = 0;
    let maxLateMinutes = 0;
    let totalLateMinutes = 0;
    let regularOtHours = 0;
    let holidayOtHours = 0;
    let totalOtHours = 0;
    let otWorkerCount = 0;
    let nightDutyCount = 0;

    const lateAll: DashboardAlertItem[] = [];
    const absentAll: DashboardAlertItem[] = [];
    const deptAgg = new Map<string, DashboardDeptBreakdownRow>();
    const shiftAgg = new Map<string, DashboardShiftBreakdownRow>();

    for (const emp of activeEmployees) {
      const existing = dayAttendanceMap.get(emp.employeeId);
      const resolved = resolveEmployeeDayRoster({
        year,
        month,
        day: selectedDay,
        employee: emp,
        monthWeeklyHolidays: cfg.weeklyHolidays,
        rosterEntry: dayRosterMap.get(emp.employeeId),
        shiftById,
      });

      const hasRecord = Boolean(existing);
      const isPendingFuture = isFutureDate && !hasRecord && !resolved.isWeeklyOff;
      const status: AttendanceStatus = existing
        ? existing.status
        : resolved.isWeeklyOff
          ? 'W'
          : 'P';
      const lateMinutes =
        existing && (status === 'P' || status === 'H')
          ? Math.max(0, Math.round(Number(existing.lateMinutes) || 0))
          : 0;
      const regOt = existing ? round2(Number(existing.regularOtHours) || 0) : 0;
      const holOt = existing ? round2(Number(existing.holidayOtHours) || 0) : 0;
      const totOt = round2(regOt + holOt);

      const shiftCode = resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '';
      const shiftName = resolved.isWeeklyOff
        ? 'Weekly Off'
        : resolved.shift?.name || 'Unassigned Shift';
      const shiftWindow = resolved.shift
        ? `${resolved.shift.startTime} - ${resolved.shift.endTime}`
        : '';
      const isNightShift = !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift);

      if (hasRecord) recordedCount += 1;

      const deptName = emp.department.trim() || 'General';
      const dEntry = deptAgg.get(deptName) ?? {
        department: deptName,
        total: 0,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      dEntry.total += 1;

      const shiftKey = resolved.isWeeklyOff
        ? 'OFF'
        : resolved.shift?.id != null
          ? `SHIFT_${resolved.shift.id}`
          : 'UNASSIGNED';
      const sEntry = shiftAgg.get(shiftKey) ?? {
        key: shiftKey,
        code: shiftCode,
        name: shiftName,
        window: shiftWindow,
        isNightShift,
        isWeeklyOff: resolved.isWeeklyOff,
        scheduled: 0,
        present: 0,
        halfDay: 0,
        absent: 0,
        leave: 0,
        late: 0,
        otHours: 0,
        pendingFuture: 0,
      };
      sEntry.scheduled += 1;

      if (isPendingFuture) {
        pendingFutureCount += 1;
        dEntry.pendingFuture += 1;
        sEntry.pendingFuture += 1;
      } else {
        if (status !== 'W' && status !== 'G') {
          dEntry.scheduled += 1;
        }
        const alertItem: DashboardAlertItem = {
          employeeId: emp.employeeId,
          name: emp.name,
          department: emp.department,
          status,
          shiftCode,
          shiftName,
          isWeeklyOff: resolved.isWeeklyOff,
          lateMinutes,
          inTime: status === 'A' ? '' : existing?.inTime || '',
        };

        if (status === 'P') {
          presentCount += 1;
          dEntry.present += 1;
          sEntry.present += 1;
          if (lateMinutes === 0) onTimePresentCount += 1;
        } else if (status === 'H') {
          halfDayCount += 1;
          dEntry.halfDay += 1;
          sEntry.halfDay += 1;
        } else if (status === 'A') {
          absentCount += 1;
          dEntry.absent += 1;
          sEntry.absent += 1;
          absentAll.push(alertItem);
        } else if (status === 'L') {
          leaveCount += 1;
          dEntry.leave += 1;
          sEntry.leave += 1;
          absentAll.push(alertItem);
        } else if (status === 'W') {
          weeklyOffCount += 1;
        } else if (status === 'G') {
          publicHolidayCount += 1;
        }

        if (lateMinutes > 0) {
          lateCount += 1;
          totalLateMinutes += lateMinutes;
          if (lateMinutes > maxLateMinutes) maxLateMinutes = lateMinutes;
          dEntry.late += 1;
          sEntry.late += 1;
          lateAll.push(alertItem);
        }

        if (totOt > 0) {
          otWorkerCount += 1;
          regularOtHours = round2(regularOtHours + regOt);
          holidayOtHours = round2(holidayOtHours + holOt);
          totalOtHours = round2(totalOtHours + totOt);
          dEntry.otHours = round2(dEntry.otHours + totOt);
          sEntry.otHours = round2(sEntry.otHours + totOt);
        }

        if (isNightShift && (status === 'P' || status === 'H')) {
          nightDutyCount += 1;
        }
      }

      deptAgg.set(deptName, dEntry);
      shiftAgg.set(shiftKey, sEntry);
    }

    lateAll.sort((a, b) => b.lateMinutes - a.lateMinutes || a.employeeId.localeCompare(b.employeeId));
    absentAll.sort((a, b) => {
      const rank = (st: AttendanceStatus) => (st === 'A' ? 0 : st === 'L' ? 1 : 2);
      const rDiff = rank(a.status) - rank(b.status);
      return rDiff !== 0 ? rDiff : a.employeeId.localeCompare(b.employeeId);
    });

    const qAlert = String(params.alertSearch || '').trim().toLowerCase();
    const limit = Math.min(500, Math.max(10, Math.floor(Number(params.alertLimit) || 300)));
    const filterAlerts = (list: DashboardAlertItem[]) => {
      const matched = qAlert
        ? list.filter(
            (i) =>
              i.name.toLowerCase().includes(qAlert) ||
              i.employeeId.toLowerCase().includes(qAlert) ||
              i.department.toLowerCase().includes(qAlert) ||
              i.shiftName.toLowerCase().includes(qAlert)
          )
        : list;
      return matched.slice(0, limit);
    };

    const scheduledWorkCount = presentCount + halfDayCount + absentCount + leaveCount;
    const effectivePresent = presentCount + halfDayCount * 0.5;
    const attendanceRate =
      scheduledWorkCount > 0 ? round2((effectivePresent / scheduledWorkCount) * 100) : 0;
    const attendedCount = presentCount + halfDayCount;
    const onTimeRate =
      attendedCount > 0 ? round2(((attendedCount - lateCount) / attendedCount) * 100) : 100;
    const avgLateMinutes = lateCount > 0 ? Math.round(totalLateMinutes / lateCount) : 0;

    dailySummary = {
      totalActive: activeEmployees.length,
      recordedCount,
      pendingFutureCount,
      scheduledWorkCount,
      presentCount,
      onTimePresentCount,
      halfDayCount,
      absentCount,
      leaveCount,
      weeklyOffCount,
      publicHolidayCount,
      attendanceRate,
      lateCount,
      onTimeRate,
      avgLateMinutes,
      maxLateMinutes,
      regularOtHours,
      holidayOtHours,
      totalOtHours,
      otWorkerCount,
      nightDutyCount,
      absentTotal: absentAll.length,
      lateTotal: lateAll.length,
      absentAndLeaveList: filterAlerts(absentAll),
      lateList: filterAlerts(lateAll),
      deptBreakdown: Array.from(deptAgg.values()).sort(
        (a, b) => b.scheduled - a.scheduled || b.total - a.total
      ),
      shiftBreakdown: Array.from(shiftAgg.values()).sort((a, b) => {
        if (a.isWeeklyOff !== b.isWeeklyOff) return a.isWeeklyOff ? 1 : -1;
        if (a.key === 'UNASSIGNED' && b.key !== 'UNASSIGNED') return 1;
        if (b.key === 'UNASSIGNED' && a.key !== 'UNASSIGNED') return -1;
        return b.scheduled - a.scheduled;
      }),
    };
  }

  const {scopedRows} = getScopedMonthSalaryRows(params.monthKey, params.allowedDepartments);
  const activeMonthRows = scopedRows.filter((r) => r.employee.status === 'Active');

  let totalGrossSalary = 0;
  let totalPresentDays = 0;
  let totalAbsentDays = 0;
  let workersWithPresence = 0;
  let workersWithAbsences = 0;
  let monthlyRegularOtHours = 0;
  let monthlyHolidayOtHours = 0;
  let totalOtAmount = 0;
  let totalBonus = 0;
  let totalDeduction = 0;
  let totalNetPayable = 0;
  const deptMonthMap = new Map<string, DashboardMonthlyDeptRow>();

  for (const row of activeMonthRows) {
    totalPresentDays = round2(totalPresentDays + row.effectivePresentDays);
    totalAbsentDays = round2(totalAbsentDays + row.effectiveAbsentDays);
    if (row.presentDays > 0 || row.halfDays > 0) workersWithPresence += 1;
    if (row.absentDays > 0 || row.halfDays > 0) workersWithAbsences += 1;
    monthlyRegularOtHours = round2(monthlyRegularOtHours + row.totalRegularOtHours);
    monthlyHolidayOtHours = round2(monthlyHolidayOtHours + row.totalHolidayOtHours);

    if (params.canSeeSalary) {
      totalGrossSalary = round2(totalGrossSalary + row.grossSalary);
      totalOtAmount = round2(totalOtAmount + row.totalOtAmount);
      totalBonus = round2(totalBonus + row.totalBonus);
      totalDeduction = round2(totalDeduction + row.totalDeduction);
      totalNetPayable = round2(totalNetPayable + row.netSalary);
    }

    const dept = row.employee.department;
    const prev = deptMonthMap.get(dept) ?? {
      department: dept,
      count: 0,
      gross: 0,
      otHours: 0,
      otAmount: 0,
      bonus: 0,
      deduction: 0,
      net: 0,
    };
    prev.count += 1;
    prev.otHours = round2(prev.otHours + row.totalRegularOtHours + row.totalHolidayOtHours);
    if (params.canSeeSalary) {
      prev.gross = round2(prev.gross + row.grossSalary);
      prev.otAmount = round2(prev.otAmount + row.totalOtAmount);
      prev.bonus = round2(prev.bonus + row.totalBonus);
      prev.deduction = round2(prev.deduction + row.totalDeduction);
      prev.net = round2(prev.net + row.netSalary);
    }
    deptMonthMap.set(dept, prev);
  }

  return {
    monthKey: params.monthKey,
    year,
    month,
    smartDefaultDay,
    selectedDay,
    totalCalendarDays: calStats.totalCalendarDays,
    activeEmployeeCount: activeEmployees.length,
    inactiveEmployeeCount,
    totalEmployeeCount: scopedAllEmployees.length,
    calStats,
    dailySummary,
    monthlySummary: {
      totalGrossSalary,
      totalPresentDays,
      totalAbsentDays,
      workersWithPresence,
      workersWithAbsences,
      monthlyOtHours: round2(monthlyRegularOtHours + monthlyHolidayOtHours),
      monthlyRegularOtHours,
      monthlyHolidayOtHours,
      totalOtAmount,
      totalBonus,
      totalDeduction,
      totalNetPayable,
      monthlyDeptRows: Array.from(deptMonthMap.values()).sort(
        (a, b) => b.net - a.net || b.count - a.count
      ),
    },
  };
}

export function getAuthoritativeMonthNetSalaryMap(monthKey: string): Map<string, number> {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) throw new Error(`Invalid monthKey: ${monthKey}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const cfg = getOrCreateMonthConfig(year, month);
  const netMap = new Map<string, number>();

  if (cfg.isLocked) {
    const snapshots = getMonthPayrollSnapshotMap(monthKey);
    if (snapshots.size > 0) {
      for (const [empId, snap] of snapshots.entries()) {
        netMap.set(empId, round2(Math.max(0, Number(snap.snapshot.netSalary) || 0)));
      }
      return netMap;
    }
  }

  const {rows} = computeMonthPayrollRows(monthKey);
  for (const row of rows) {
    netMap.set(row.employee.employeeId, round2(Math.max(0, Number(row.netSalary) || 0)));
  }
  return netMap;
}

export function freezeMonthPayrollSnapshots(
  monthKey: string,
  actorUsername = 'system',
  useExistingTransaction = false
): number {
  const {rows} = computeMonthPayrollRows(monthKey);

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
    for (const calc of rows) {
      upsertStmt.run(monthKey, calc.employee.employeeId, JSON.stringify(calc), now, actor);
    }
    if (!useExistingTransaction) db.exec('COMMIT;');
  } catch (err) {
    if (!useExistingTransaction) db.exec('ROLLBACK;');
    throw err;
  }

  return rows.length;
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

