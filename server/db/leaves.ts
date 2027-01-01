import {
  getDaysInMonth,
  getMonthKey,
  resolveEmployeeDayRoster,
  round2,
  type AttendanceStatus,
  type Employee,
  type EmployeeLeaveBalance,
  type LeaveCredit,
  type LeaveDaysPreview,
  type LeaveGenderRule,
  type LeaveQuotaConfig,
  type LeaveRequest,
  type LeaveStatus,
  type LeaveType,
  type LeaveTypeDefinition,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
  type AnnualLeaveCarryForwardPreviewItem,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';
import {listShifts, getEmployeeMonthRosterEntries} from './shiftsRoster.ts';
import {refreshMonthHashIfUnlocked, getOrCreateMonthConfig} from './settingsAndConfig.ts';
import {getEmployeeByEmployeeId, listEmployees} from './workforceAndPayroll.ts';

export function parseYmdDate(ymd: string): {year: number; month: number; day: number; utcMs: number} | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) return null;
  const utcMs = Date.UTC(year, month - 1, day);
  return {year, month, day, utcMs};
}

function enumerateYmdDates(startDate: string, endDate: string): Array<{year: number; month: number; day: number; monthKey: string}> {
  const s = parseYmdDate(startDate);
  const e = parseYmdDate(endDate);
  if (!s || !e || e.utcMs < s.utcMs) return [];
  const out: Array<{year: number; month: number; day: number; monthKey: string}> = [];
  const maxSpan = 120;
  for (let ms = s.utcMs, idx = 0; ms <= e.utcMs && idx < maxSpan; ms += 86_400_000, idx++) {
    const d = new Date(ms);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    out.push({year, month, day, monthKey: getMonthKey(year, month)});
  }
  return out;
}

export function getLeaveQuotaConfig(year: number): LeaveQuotaConfig {
  const row = db
    .prepare('SELECT year, annualQuota, casualQuota, sickQuota, updatedAt FROM leave_quotas WHERE year = ?')
    .get(year) as {year: number; annualQuota: number; casualQuota: number; sickQuota: number; updatedAt: string} | undefined;
  if (row) {
    return {
      year: Number(row.year),
      annualQuota: round2(Number(row.annualQuota) || 0),
      casualQuota: round2(Number(row.casualQuota) || 0),
      sickQuota: round2(Number(row.sickQuota) || 0),
      updatedAt: String(row.updatedAt || ''),
    };
  }
  return {year, annualQuota: 18, casualQuota: 10, sickQuota: 14};
}

export function saveLeaveQuotaConfig(input: {
  year: number;
  annualQuota: number;
  casualQuota: number;
  sickQuota: number;
}): LeaveQuotaConfig {
  const now = new Date().toISOString();
  const annual = round2(Math.max(0, input.annualQuota));
  const casual = round2(Math.max(0, input.casualQuota));
  const sick = round2(Math.max(0, input.sickQuota));
  db.prepare(
    `INSERT INTO leave_quotas (year, annualQuota, casualQuota, sickQuota, updatedAt)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(year) DO UPDATE SET
       annualQuota = excluded.annualQuota,
       casualQuota = excluded.casualQuota,
       sickQuota = excluded.sickQuota,
       updatedAt = excluded.updatedAt`
  ).run(input.year, annual, casual, sick, now);
  bumpDataRevision();
  return {year: input.year, annualQuota: annual, casualQuota: casual, sickQuota: sick, updatedAt: now};
}

function mapLeaveRequestRow(row: Record<string, unknown>): LeaveRequest {
  const rawType = String(row.leaveType || 'casual').trim().toLowerCase();
  const leaveType: LeaveType = rawType || 'casual';
  const rawStatus = String(row.status || 'pending');
  const status: LeaveStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' || rawStatus === 'cancelled'
      ? rawStatus
      : 'pending';
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId || ''),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    designation: row.designation ? String(row.designation) : undefined,
    leaveType,
    startDate: String(row.startDate || ''),
    endDate: String(row.endDate || ''),
    totalDays: round2(Number(row.totalDays) || 0),
    isHalfDay: Boolean(Number(row.isHalfDay)),
    excludeHolidays: row.excludeHolidays === undefined ? true : Boolean(Number(row.excludeHolidays)),
    reason: String(row.reason || ''),
    status,
    reviewedBy: String(row.reviewedBy || ''),
    reviewedAt: String(row.reviewedAt || ''),
    reviewNote: String(row.reviewNote || ''),
    syncedToAttendance: Boolean(Number(row.syncedToAttendance)),
    createdBy: String(row.createdBy || ''),
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

interface EvaluatedLeaveDay {
  year: number;
  month: number;
  day: number;
  monthKey: string;
  ymd: string;
  isHoliday: boolean;
  isWorking: boolean;
  existingStatus?: AttendanceStatus;
}

function enumerateWorkingLeaveDatesTx(
  employeeId: string,
  startDate: string,
  endDate: string,
  excludeHolidays = true
): EvaluatedLeaveDay[] {
  const calendarDays = enumerateYmdDates(startDate, endDate);
  if (calendarDays.length === 0) return [];

  const emp = getEmployeeByEmployeeId(employeeId);
  const shifts = listShifts();
  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const monthKeys = Array.from(new Set(calendarDays.map((d) => d.monthKey)));
  const cfgByMonth = new Map<string, MonthConfig>();
  const rosterByEmpMonthDay = new Map<string, RosterEntry>();
  const attByMonthDay = new Map<string, AttendanceStatus>();

  for (const mk of monthKeys) {
    const [yrStr, moStr] = mk.split('-');
    const cfg = getOrCreateMonthConfig(Number(yrStr), Number(moStr));
    cfgByMonth.set(mk, cfg);

    const rosterRows = getEmployeeMonthRosterEntries(mk, employeeId);
    for (const r of rosterRows) {
      rosterByEmpMonthDay.set(`${mk}__${r.day}`, r);
    }

    const attRows = db
      .prepare('SELECT day, status FROM attendance WHERE monthKey = ? AND employeeId = ?')
      .all(mk, employeeId) as Array<{day: number; status: AttendanceStatus}>;
    for (const a of attRows) {
      attByMonthDay.set(`${mk}__${a.day}`, a.status);
    }
  }

  return calendarDays.map((d) => {
    const cfg = cfgByMonth.get(d.monthKey)!;
    const existingStatus = attByMonthDay.get(`${d.monthKey}__${d.day}`);
    let isWeeklyOffByRoster = false;
    if (emp) {
      const resolved = resolveEmployeeDayRoster({
        year: d.year,
        month: d.month,
        day: d.day,
        employee: emp,
        monthWeeklyHolidays: cfg.weeklyHolidays,
        rosterEntry: rosterByEmpMonthDay.get(`${d.monthKey}__${d.day}`),
        shiftById,
      });
      isWeeklyOffByRoster = resolved.isWeeklyOff;
    } else {
      const dow = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
      isWeeklyOffByRoster = cfg.weeklyHolidays.includes(dow);
    }

    const isHoliday =
      existingStatus === 'W' ||
      existingStatus === 'G' ||
      (existingStatus === undefined && isWeeklyOffByRoster);

    const ymd = `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
    return {
      ...d,
      ymd,
      isHoliday,
      isWorking: excludeHolidays ? !isHoliday : true,
      existingStatus,
    };
  });
}

function getYearlyWorkingDayDistribution(
  employeeId: string,
  startDate: string,
  endDate: string,
  totalDays: number,
  isHalfDay: boolean,
  excludeHolidays: boolean
): Array<{year: number; days: number}> {
  const s = parseYmdDate(startDate);
  const e = parseYmdDate(endDate);
  if (!s || !e) return [];
  if (s.year === e.year) {
    return [{year: s.year, days: round2(totalDays)}];
  }
  if (isHalfDay) {
    return [{year: s.year, days: round2(totalDays)}];
  }

  const evaluated = enumerateWorkingLeaveDatesTx(employeeId, startDate, endDate, excludeHolidays);
  const working = evaluated.filter((d) => d.isWorking);
  const counts = new Map<number, number>();
  for (const d of working) {
    counts.set(d.year, (counts.get(d.year) || 0) + 1);
  }
  const totalWorking = working.length;
  if (totalWorking <= 0) {
    return [{year: s.year, days: round2(totalDays)}];
  }

  const entries = Array.from(counts.entries()).sort((a, b) => a[0] - b[0]);
  return entries.map(([yr, cnt]) => ({
    year: yr,
    days:
      Math.abs(totalWorking - totalDays) < 0.01
        ? cnt
        : round2((totalDays * cnt) / totalWorking),
  }));
}

export function previewLeaveRequestDays(input: {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  isHalfDay?: boolean;
  excludeHolidays?: boolean;
}): LeaveDaysPreview {
  const s = parseYmdDate(input.startDate);
  const e = parseYmdDate(input.endDate);
  if (!s || !e) throw new Error('Start and end dates must be valid YYYY-MM-DD dates.');
  if (e.utcMs < s.utcMs) throw new Error('End date cannot be earlier than start date.');

  const isHalfDay = Boolean(input.isHalfDay);
  const excludeHolidays = input.excludeHolidays !== false;

  const evaluated = enumerateWorkingLeaveDatesTx(
    input.employeeId,
    input.startDate,
    input.endDate,
    excludeHolidays
  );
  const calendarDays = evaluated.length;
  if (calendarDays > 90) throw new Error('Single leave request cannot exceed 90 days.');

  const workingDaysList = evaluated.filter((d) => d.isWorking);
  const workingDays = workingDaysList.length;
  const excludedHolidayDays = evaluated.filter((d) => !d.isWorking).length;
  const effectiveDays = isHalfDay
    ? workingDays > 0 || !excludeHolidays
      ? 0.5
      : 0
    : workingDays;

  const yearlyBreakdown = getYearlyWorkingDayDistribution(
    input.employeeId,
    input.startDate,
    input.endDate,
    effectiveDays,
    isHalfDay,
    excludeHolidays
  );

  const leaveTypeMeta = listLeaveTypes(false).find((lt) => lt.code === input.leaveType);
  const isPaidType = leaveTypeMeta ? leaveTypeMeta.isPaid : input.leaveType !== 'unpaid';
  const emp = getEmployeeByEmployeeId(input.employeeId);
  const balance = emp ? computeEmployeeLeaveBalances(s.year, [emp])[0] : undefined;
  let remainingQuotaBefore = 0;
  if (balance) {
    if (input.leaveType === 'annual') remainingQuotaBefore = balance.annualRemaining;
    else if (input.leaveType === 'casual') remainingQuotaBefore = balance.casualRemaining;
    else if (input.leaveType === 'sick') remainingQuotaBefore = balance.sickRemaining;
    else {
      const custom = balance.customBalances?.find((cb) => cb.code === input.leaveType);
      remainingQuotaBefore = custom ? (custom.rawRemaining ?? custom.remaining) : 0;
    }
  }

  const startYearDays = yearlyBreakdown.find((b) => b.year === s.year)?.days ?? effectiveDays;
  const exceedsQuota = isPaidType && startYearDays > remainingQuotaBefore;
  const remainingQuotaAfter = !isPaidType
    ? 0
    : input.leaveType === 'comp_off'
      ? round2(remainingQuotaBefore - startYearDays)
      : round2(Math.max(0, remainingQuotaBefore - startYearDays));
  const excessDays = exceedsQuota ? round2(startYearDays - remainingQuotaBefore) : 0;

  return {
    employeeId: input.employeeId,
    startDate: input.startDate,
    endDate: input.endDate,
    calendarDays,
    workingDays,
    excludedHolidayDays,
    effectiveDays: round2(effectiveDays),
    isHalfDay,
    spansMultipleYears: yearlyBreakdown.length > 1,
    yearlyBreakdown,
    remainingQuotaBefore: round2(remainingQuotaBefore),
    remainingQuotaAfter,
    exceedsQuota,
    excessDays,
  };
}

export function listLeaveRequests(year?: number): LeaveRequest[] {
  const rows = year
    ? (db
        .prepare(
          `SELECT lr.*, e.name AS employeeName, e.department AS department, e.designation AS designation
           FROM leave_requests lr
           LEFT JOIN employees e ON e.employeeId = lr.employeeId
           WHERE substr(lr.startDate, 1, 4) = ? OR substr(lr.endDate, 1, 4) = ?
           ORDER BY CASE lr.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, lr.startDate DESC, lr.id DESC`
        )
        .all(String(year), String(year)) as Record<string, unknown>[])
    : (db
        .prepare(
          `SELECT lr.*, e.name AS employeeName, e.department AS department, e.designation AS designation
           FROM leave_requests lr
           LEFT JOIN employees e ON e.employeeId = lr.employeeId
           ORDER BY CASE lr.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, lr.startDate DESC, lr.id DESC`
        )
        .all() as Record<string, unknown>[]);
  return rows.map(mapLeaveRequestRow);
}

export function getLeaveRequestById(id: number): LeaveRequest | null {
  const row = db
    .prepare(
      `SELECT lr.*, e.name AS employeeName, e.department AS department, e.designation AS designation
       FROM leave_requests lr
       LEFT JOIN employees e ON e.employeeId = lr.employeeId
       WHERE lr.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? mapLeaveRequestRow(row) : null;
}

export function computeEmployeeLeaveBalances(year: number, employeesList?: Employee[]): EmployeeLeaveBalance[] {
  const quota = getLeaveQuotaConfig(year);
  const emps = employeesList || listEmployees();
  const requests = listLeaveRequests(year);
  const allLeaveTypes = listLeaveTypes(false);
  const customTypes = allLeaveTypes.filter(
    (lt) => lt.code !== 'annual' && lt.code !== 'casual' && lt.code !== 'sick' && lt.code !== 'unpaid'
  );
  const typeByCode = new Map<string, LeaveTypeDefinition>();
  for (const lt of allLeaveTypes) typeByCode.set(lt.code, lt);

  const credits = listLeaveCredits({year});
  const creditsByEmpType = new Map<string, number>();
  for (const c of credits) {
    const key = `${c.employeeId}__${c.leaveTypeCode}`;
    creditsByEmpType.set(key, round2((creditsByEmpType.get(key) || 0) + c.days));
  }

  const byEmp = new Map<
    string,
    {annual: number; casual: number; sick: number; unpaid: number; pending: number; custom: Record<string, number>}
  >();
  for (const r of requests) {
    let bucket = byEmp.get(r.employeeId);
    if (!bucket) {
      bucket = {annual: 0, casual: 0, sick: 0, unpaid: 0, pending: 0, custom: {}};
      byEmp.set(r.employeeId, bucket);
    }
    if (r.status === 'pending') {
      bucket.pending += 1;
    } else if (r.status === 'approved') {
      const dist = getYearlyWorkingDayDistribution(
        r.employeeId,
        r.startDate,
        r.endDate,
        r.totalDays,
        Boolean(r.isHalfDay),
        r.excludeHolidays !== false
      );
      const daysForYear = dist.find((d) => d.year === year)?.days ?? 0;
      if (daysForYear <= 0) continue;
      if (r.leaveType === 'annual') bucket.annual = round2(bucket.annual + daysForYear);
      else if (r.leaveType === 'casual') bucket.casual = round2(bucket.casual + daysForYear);
      else if (r.leaveType === 'sick') bucket.sick = round2(bucket.sick + daysForYear);
      else if (r.leaveType === 'unpaid') bucket.unpaid = round2(bucket.unpaid + daysForYear);
      else {
        bucket.custom[r.leaveType] = round2((bucket.custom[r.leaveType] || 0) + daysForYear);
        const def = typeByCode.get(r.leaveType);
        if (def && !def.isPaid) {
          bucket.unpaid = round2(bucket.unpaid + daysForYear);
        }
      }
    }
  }

  return emps.map((e) => {
    const used = byEmp.get(e.employeeId) || {annual: 0, casual: 0, sick: 0, unpaid: 0, pending: 0, custom: {}};
    const annualCredit = creditsByEmpType.get(`${e.employeeId}__annual`) || 0;
    const casualCredit = creditsByEmpType.get(`${e.employeeId}__casual`) || 0;
    const sickCredit = creditsByEmpType.get(`${e.employeeId}__sick`) || 0;
    const effAnnualQuota = round2(quota.annualQuota + annualCredit);
    const effCasualQuota = round2(quota.casualQuota + casualCredit);
    const effSickQuota = round2(quota.sickQuota + sickCredit);

    const customBalances = customTypes
      .filter((ct) => ct.isActive || (used.custom[ct.code] || 0) > 0 || (creditsByEmpType.get(`${e.employeeId}__${ct.code}`) || 0) !== 0)
      .map((ct) => {
        const credited = creditsByEmpType.get(`${e.employeeId}__${ct.code}`) || 0;
        const totalQuota = round2(ct.defaultQuota + credited);
        const usedDays = used.custom[ct.code] || 0;
        const rawRemaining = round2(totalQuota - usedDays);
        return {
          code: ct.code,
          nameEn: ct.nameEn,
          nameBn: ct.nameBn,
          quota: totalQuota,
          credited,
          used: usedDays,
          remaining: round2(Math.max(0, rawRemaining)),
          rawRemaining,
          isPaid: ct.isPaid,
        };
      });

    return {
      employeeId: e.employeeId,
      employeeName: e.name,
      department: e.department,
      designation: e.designation,
      year,
      annualQuota: effAnnualQuota,
      annualUsed: used.annual,
      annualRemaining: round2(Math.max(0, effAnnualQuota - used.annual)),
      casualQuota: effCasualQuota,
      casualUsed: used.casual,
      casualRemaining: round2(Math.max(0, effCasualQuota - used.casual)),
      sickQuota: effSickQuota,
      sickUsed: used.sick,
      sickRemaining: round2(Math.max(0, effSickQuota - used.sick)),
      unpaidUsed: used.unpaid,
      pendingCount: used.pending,
      customBalances,
    };
  });
}

function syncLeaveDatesToAttendanceTx(
  employeeId: string,
  startDate: string,
  endDate: string,
  mode: 'apply' | 'revert',
  leaveType: LeaveType,
  options: {isHalfDay?: boolean; excludeHolidays?: boolean} = {}
): {syncedCount: number; skippedLockedMonths: string[]} {
  const excludeHolidays = options.excludeHolidays !== false;
  const isHalfDay = Boolean(options.isHalfDay);

  const ltDef = listLeaveTypes(false).find((lt) => lt.code === leaveType);
  const isPaidLeave = ltDef ? ltDef.isPaid : leaveType !== 'unpaid';

  // Paid 0.5-day leave stays marked P on attendance so salary does not deduct 1.0 full day;
  // Unpaid 0.5-day leave sets H (Half Day = 0.5 present + 0.5 absent deduction).
  if (isHalfDay && isPaidLeave) {
    return {syncedCount: 0, skippedLockedMonths: []};
  }

  const days = enumerateWorkingLeaveDatesTx(employeeId, startDate, endDate, excludeHolidays);
  const cfgCache = new Map<string, MonthConfig>();
  const skippedSet = new Set<string>();
  const touchedMonths = new Set<string>();
  let syncedCount = 0;

  const targetStatus: AttendanceStatus = isHalfDay
    ? 'H'
    : !isPaidLeave
      ? 'A'
      : 'L';
  const upsertStmt = db.prepare(
    `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
     VALUES (?, ?, ?, ?, 0, 0, '', '', 0, 0)
     ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
       status = excluded.status,
       regularOtHours = 0,
       holidayOtHours = 0,
       lateMinutes = 0,
       compOffDays = 0`
  );
  const deleteStmt = db.prepare(
    `DELETE FROM attendance WHERE monthKey = ? AND employeeId = ? AND day = ? AND status = ?`
  );

  for (const d of days) {
    if (!d.isWorking) continue;
    let cfg = cfgCache.get(d.monthKey);
    if (!cfg) {
      cfg = getOrCreateMonthConfig(d.year, d.month);
      cfgCache.set(d.monthKey, cfg);
    }
    if (cfg.isLocked) {
      skippedSet.add(d.monthKey);
      continue;
    }
    if (mode === 'apply') {
      // Never overwrite Weekly Holiday (W) or Public Holiday (G)
      if (d.existingStatus === 'W' || d.existingStatus === 'G') {
        continue;
      }
      upsertStmt.run(d.monthKey, employeeId, d.day, targetStatus);
      syncAttendanceCompOffCredit({
        monthKey: d.monthKey,
        employeeId,
        day: d.day,
        status: targetStatus,
        compOffDays: 0,
      });
      touchedMonths.add(d.monthKey);
      syncedCount++;
    } else {
      const info = deleteStmt.run(d.monthKey, employeeId, d.day, targetStatus);
      if (info.changes > 0) {
        touchedMonths.add(d.monthKey);
        syncedCount++;
      }
    }
  }

  for (const mk of touchedMonths) {
    refreshMonthHashIfUnlocked(mk);
  }

  return {syncedCount, skippedLockedMonths: Array.from(skippedSet)};
}

export function createLeaveRequest(input: {
  employeeId: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays?: number;
  isHalfDay?: boolean;
  excludeHolidays?: boolean;
  reason?: string;
  autoApprove?: boolean;
  syncAttendance?: boolean;
  createdBy?: string;
}): {leave: LeaveRequest; syncedDays: number; skippedLockedMonths: string[]} {
  const s = parseYmdDate(input.startDate);
  const e = parseYmdDate(input.endDate);
  if (!s || !e) throw new Error('Start and end dates must be valid YYYY-MM-DD dates.');
  if (e.utcMs < s.utcMs) throw new Error('End date cannot be earlier than start date.');

  const calendarDays = Math.round((e.utcMs - s.utcMs) / 86_400_000) + 1;
  if (calendarDays > 90) throw new Error('Single leave request cannot exceed 90 days.');

  const isHalfDay = Boolean(input.isHalfDay);
  const excludeHolidays = input.excludeHolidays !== false;
  if (isHalfDay && input.startDate !== input.endDate) {
    throw new Error('Half-day leave must be applied for a single date only.');
  }

  const evaluated = enumerateWorkingLeaveDatesTx(
    input.employeeId,
    input.startDate,
    input.endDate,
    excludeHolidays
  );
  const computedWorkingDays = evaluated.filter((d) => d.isWorking).length;
  if (excludeHolidays && computedWorkingDays <= 0) {
    throw new Error('Selected range contains only weekly/public holidays (0 working days).');
  }

  const totalDays = isHalfDay
    ? 0.5
    : input.totalDays !== undefined && Number.isFinite(input.totalDays) && input.totalDays > 0
      ? round2(Math.min(calendarDays, input.totalDays))
      : computedWorkingDays;

  const overlap = db
    .prepare(
      `SELECT id FROM leave_requests
       WHERE employeeId = ? AND status IN ('pending', 'approved')
         AND NOT (endDate < ? OR startDate > ?)
       LIMIT 1`
    )
    .get(input.employeeId, input.startDate, input.endDate) as {id: number} | undefined;
  if (overlap) {
    throw new Error('This employee already has a pending or approved leave overlapping these dates.');
  }

  const now = new Date().toISOString();
  const status: LeaveStatus = input.autoApprove ? 'approved' : 'pending';
  const reason = String(input.reason || '').trim().slice(0, 300);
  const actor = String(input.createdBy || '');

  let insertedId = 0;
  let syncRes = {syncedCount: 0, skippedLockedMonths: [] as string[]};

  db.exec('BEGIN');
  try {
    const info = db
      .prepare(
        `INSERT INTO leave_requests (
          employeeId, leaveType, startDate, endDate, totalDays, isHalfDay, excludeHolidays, reason, status,
          reviewedBy, reviewedAt, reviewNote, syncedToAttendance, createdBy, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`
      )
      .run(
        input.employeeId,
        input.leaveType,
        input.startDate,
        input.endDate,
        totalDays,
        isHalfDay ? 1 : 0,
        excludeHolidays ? 1 : 0,
        reason,
        status,
        input.autoApprove ? actor : '',
        input.autoApprove ? now : '',
        0,
        actor,
        now,
        now
      );
    insertedId = Number(info.lastInsertRowid);

    if (input.autoApprove && input.syncAttendance !== false) {
      syncRes = syncLeaveDatesToAttendanceTx(
        input.employeeId,
        input.startDate,
        input.endDate,
        'apply',
        input.leaveType,
        {isHalfDay, excludeHolidays}
      );
      if (syncRes.syncedCount > 0) {
        db.prepare('UPDATE leave_requests SET syncedToAttendance = 1 WHERE id = ?').run(insertedId);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const created = getLeaveRequestById(insertedId);
  if (!created) throw new Error('Failed to load leave request.');
  return {leave: created, syncedDays: syncRes.syncedCount, skippedLockedMonths: syncRes.skippedLockedMonths};
}

export function updateLeaveRequestStatus(input: {
  id: number;
  status: LeaveStatus;
  reviewNote?: string;
  reviewedBy?: string;
  syncAttendance?: boolean;
}): {leave: LeaveRequest; syncedDays: number; skippedLockedMonths: string[]} {
  const existing = getLeaveRequestById(input.id);
  if (!existing) throw new Error('Leave request not found.');

  const now = new Date().toISOString();
  const actor = String(input.reviewedBy || '');
  const reviewNote = String(input.reviewNote || '').trim().slice(0, 240);
  let syncRes = {syncedCount: 0, skippedLockedMonths: [] as string[]};
  let nextSyncedFlag = existing.syncedToAttendance ? 1 : 0;

  db.exec('BEGIN');
  try {
    if (existing.status !== 'approved' && input.status === 'approved') {
      if (input.syncAttendance !== false) {
        syncRes = syncLeaveDatesToAttendanceTx(
          existing.employeeId,
          existing.startDate,
          existing.endDate,
          'apply',
          existing.leaveType,
          {isHalfDay: existing.isHalfDay, excludeHolidays: existing.excludeHolidays}
        );
        if (syncRes.syncedCount > 0) nextSyncedFlag = 1;
      }
    } else if (
      existing.status === 'approved' &&
      (input.status === 'cancelled' || input.status === 'rejected')
    ) {
      const evalDays = enumerateWorkingLeaveDatesTx(
        existing.employeeId,
        existing.startDate,
        existing.endDate,
        existing.excludeHolidays
      );
      const lockedMonths = Array.from(
        new Set(
          evalDays
            .filter((d) => d.isWorking)
            .map((d) => d.monthKey)
            .filter((mk) => getOrCreateMonthConfig(Number(mk.slice(0, 4)), Number(mk.slice(5, 7))).isLocked)
        )
      );
      if (lockedMonths.length > 0) {
        throw new Error(
          `Cannot ${input.status === 'rejected' ? 'reject' : 'cancel'} an approved leave overlapping locked month(s): ${lockedMonths.join(', ')}. Unlock the month first.`
        );
      }
      if (existing.syncedToAttendance) {
        syncRes = syncLeaveDatesToAttendanceTx(
          existing.employeeId,
          existing.startDate,
          existing.endDate,
          'revert',
          existing.leaveType,
          {isHalfDay: existing.isHalfDay, excludeHolidays: existing.excludeHolidays}
        );
        nextSyncedFlag = 0;
      }
    }

    db.prepare(
      `UPDATE leave_requests
       SET status = ?, reviewedBy = ?, reviewedAt = ?, reviewNote = ?, syncedToAttendance = ?, updatedAt = ?
       WHERE id = ?`
    ).run(input.status, actor, now, reviewNote, nextSyncedFlag, now, input.id);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  bumpDataRevision();
  const updated = getLeaveRequestById(input.id);
  if (!updated) throw new Error('Leave request not found.');
  return {leave: updated, syncedDays: syncRes.syncedCount, skippedLockedMonths: syncRes.skippedLockedMonths};
}

export function deleteLeaveRequest(id: number): boolean {
  const existing = getLeaveRequestById(id);
  if (!existing) return false;
  db.exec('BEGIN');
  try {
    if (existing.status === 'approved') {
      const evalDays = enumerateWorkingLeaveDatesTx(
        existing.employeeId,
        existing.startDate,
        existing.endDate,
        existing.excludeHolidays
      );
      const lockedMonths = Array.from(
        new Set(
          evalDays
            .filter((d) => d.isWorking)
            .map((d) => d.monthKey)
            .filter((mk) => getOrCreateMonthConfig(Number(mk.slice(0, 4)), Number(mk.slice(5, 7))).isLocked)
        )
      );
      if (lockedMonths.length > 0) {
        throw new Error(
          `Cannot delete an approved leave overlapping locked month(s): ${lockedMonths.join(', ')}. Unlock the month first.`
        );
      }
      if (existing.syncedToAttendance) {
        syncLeaveDatesToAttendanceTx(
          existing.employeeId,
          existing.startDate,
          existing.endDate,
          'revert',
          existing.leaveType,
          {isHalfDay: existing.isHalfDay, excludeHolidays: existing.excludeHolidays}
        );
      }
    }
    db.prepare('DELETE FROM leave_requests WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  bumpDataRevision();
  return true;
}

// ===== Increment & Promotion History Helpers =====


function mapLeaveTypeRow(row: Record<string, unknown>): LeaveTypeDefinition {
  const gRaw = String(row.genderRule || 'all');
  const genderRule: LeaveGenderRule = gRaw === 'female' || gRaw === 'male' ? gRaw : 'all';
  return {
    id: Number(row.id),
    code: String(row.code || ''),
    nameEn: String(row.nameEn || ''),
    nameBn: String(row.nameBn || ''),
    defaultQuota: round2(Number(row.defaultQuota) || 0),
    isPaid: Boolean(Number(row.isPaid)),
    genderRule,
    allowHalfDay: Boolean(Number(row.allowHalfDay)),
    isSystem: Boolean(Number(row.isSystem)),
    isActive: Boolean(Number(row.isActive)),
    sortOrder: Number(row.sortOrder) || 10,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  };
}

export function listLeaveTypes(activeOnly = false): LeaveTypeDefinition[] {
  const sql = activeOnly
    ? 'SELECT * FROM leave_types WHERE isActive = 1 ORDER BY sortOrder ASC, id ASC'
    : 'SELECT * FROM leave_types ORDER BY sortOrder ASC, id ASC';
  const rows = db.prepare(sql).all() as Record<string, unknown>[];
  return rows.map(mapLeaveTypeRow);
}

export function saveLeaveType(input: {
  id?: number;
  code: string;
  nameEn: string;
  nameBn: string;
  defaultQuota: number;
  isPaid: boolean;
  genderRule: LeaveGenderRule;
  allowHalfDay: boolean;
  isActive?: boolean;
  sortOrder?: number;
}): LeaveTypeDefinition {
  const now = new Date().toISOString();
  const code = input.code.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').slice(0, 32);
  if (!code) throw new Error('Valid leave type code is required.');
  const nameEn = input.nameEn.trim().slice(0, 80);
  const nameBn = (input.nameBn.trim() || nameEn).slice(0, 80);
  if (!nameEn) throw new Error('Leave type name is required.');
  const defaultQuota = round2(Math.max(0, Number(input.defaultQuota) || 0));
  const genderRule: LeaveGenderRule = input.genderRule === 'female' || input.genderRule === 'male' ? input.genderRule : 'all';
  const sortOrder = Math.max(0, Math.floor(Number(input.sortOrder) || 10));
  const isActive = input.isActive === false ? 0 : 1;

  if (input.id && input.id > 0) {
    db.prepare(
      `UPDATE leave_types SET
        nameEn = ?, nameBn = ?, defaultQuota = ?, isPaid = ?, genderRule = ?, allowHalfDay = ?, isActive = ?, sortOrder = ?, updatedAt = ?
       WHERE id = ?`
    ).run(nameEn, nameBn, defaultQuota, input.isPaid ? 1 : 0, genderRule, input.allowHalfDay ? 1 : 0, isActive, sortOrder, now, input.id);
    const updated = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(input.id) as Record<string, unknown> | undefined;
    if (!updated) throw new Error('Leave type not found.');
    bumpDataRevision();
    return mapLeaveTypeRow(updated);
  }

  const info = db
    .prepare(
      `INSERT INTO leave_types (
        code, nameEn, nameBn, defaultQuota, isPaid, genderRule, allowHalfDay, isSystem, isActive, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    )
    .run(code, nameEn, nameBn, defaultQuota, input.isPaid ? 1 : 0, genderRule, input.allowHalfDay ? 1 : 0, isActive, sortOrder, now, now);
  bumpDataRevision();
  const created = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return mapLeaveTypeRow(created);
}

export function deleteLeaveType(id: number): boolean {
  const row = db.prepare('SELECT id, code, isSystem FROM leave_types WHERE id = ?').get(id) as
    | {id: number; code: string; isSystem: number}
    | undefined;
  if (!row) return false;
  if (row.isSystem) throw new Error('System leave types cannot be deleted.');
  const used = db.prepare('SELECT 1 FROM leave_requests WHERE leaveType = ? LIMIT 1').get(row.code);
  if (used) throw new Error('This leave type is used in existing leave requests and cannot be deleted. Disable it instead.');
  const info = db.prepare('DELETE FROM leave_types WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function listLeaveCredits(filter?: {year?: number; employeeId?: string}): LeaveCredit[] {
  const conds: string[] = [];
  const params: Array<string | number> = [];
  if (filter?.year) {
    conds.push('lc.year = ?');
    params.push(filter.year);
  }
  if (filter?.employeeId) {
    conds.push('lc.employeeId = ?');
    params.push(filter.employeeId);
  }
  const where = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT lc.*, e.name AS employeeName, e.department AS department
       FROM leave_credits lc
       LEFT JOIN employees e ON e.employeeId = lc.employeeId
       ${where}
       ORDER BY lc.id DESC`
    )
    .all(...params) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: Number(r.id),
    employeeId: String(r.employeeId || ''),
    employeeName: r.employeeName ? String(r.employeeName) : undefined,
    department: r.department ? String(r.department) : undefined,
    year: Number(r.year),
    leaveTypeCode: String(r.leaveTypeCode || 'comp_off'),
    days: round2(Number(r.days) || 0),
    reason: String(r.reason || ''),
    grantedBy: String(r.grantedBy || ''),
    sourceRef: String(r.sourceRef || ''),
    createdAt: String(r.createdAt || ''),
  }));
}

export function addLeaveCredit(input: {
  employeeId: string;
  year: number;
  leaveTypeCode: string;
  days: number;
  reason?: string;
  grantedBy?: string;
  sourceRef?: string;
}): LeaveCredit {
  const now = new Date().toISOString();
  const days = round2(Number(input.days) || 0);
  if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) {
    throw new Error('Credit adjustment days must be non-zero (within ±365 days).');
  }
  const info = db
    .prepare(
      `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.employeeId,
      Math.floor(input.year),
      input.leaveTypeCode.trim().toLowerCase() || 'comp_off',
      days,
      String(input.reason || '').trim().slice(0, 200),
      String(input.grantedBy || ''),
      String(input.sourceRef || '').trim().slice(0, 100),
      now
    );
  bumpDataRevision();
  const row = db
    .prepare(
      `SELECT lc.*, e.name AS employeeName, e.department AS department
       FROM leave_credits lc LEFT JOIN employees e ON e.employeeId = lc.employeeId WHERE lc.id = ?`
    )
    .get(Number(info.lastInsertRowid)) as Record<string, unknown>;
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    year: Number(row.year),
    leaveTypeCode: String(row.leaveTypeCode),
    days: round2(Number(row.days)),
    reason: String(row.reason || ''),
    grantedBy: String(row.grantedBy || ''),
    sourceRef: String(row.sourceRef || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function addBulkLeaveCredits(inputs: Array<{
  employeeId: string;
  year: number;
  leaveTypeCode: string;
  days: number;
  reason?: string;
  grantedBy?: string;
}>): LeaveCredit[] {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return [];
  }
  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, '', ?)`
  );
  const selectStmt = db.prepare(
    `SELECT lc.*, e.name AS employeeName, e.department AS department
     FROM leave_credits lc LEFT JOIN employees e ON e.employeeId = lc.employeeId WHERE lc.id = ?`
  );
  const created: LeaveCredit[] = [];
  db.exec('BEGIN');
  try {
    for (const item of inputs) {
      const days = round2(Number(item.days) || 0);
      if (!Number.isFinite(days) || days === 0 || Math.abs(days) > 365) {
        throw new Error('Credit adjustment days must be non-zero (within ±365 days).');
      }
      const info = insertStmt.run(
        item.employeeId,
        Math.floor(item.year),
        item.leaveTypeCode.trim().toLowerCase() || 'comp_off',
        days,
        String(item.reason || '').trim().slice(0, 200),
        String(item.grantedBy || ''),
        now
      );
      const row = selectStmt.get(Number(info.lastInsertRowid)) as Record<string, unknown>;
      if (row) {
        created.push({
          id: Number(row.id),
          employeeId: String(row.employeeId),
          employeeName: row.employeeName ? String(row.employeeName) : undefined,
          department: row.department ? String(row.department) : undefined,
          year: Number(row.year),
          leaveTypeCode: String(row.leaveTypeCode),
          days: round2(Number(row.days)),
          reason: String(row.reason || ''),
          grantedBy: String(row.grantedBy || ''),
          sourceRef: String(row.sourceRef || ''),
          createdAt: String(row.createdAt || ''),
        });
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (created.length > 0) bumpDataRevision();
  return created;
}

export function syncAttendanceCompOffCredit(params: {
  monthKey: string;
  employeeId: string;
  day: number;
  status: AttendanceStatus;
  compOffDays: number;
  isRosterWeeklyOff?: boolean;
  grantedBy?: string;
}): void {
  const {monthKey, employeeId, day, status, compOffDays, isRosterWeeklyOff, grantedBy} = params;
  const sourceRef = `att:${monthKey}:${employeeId}:${day}`;
  const validDays =
    (status === 'W' || status === 'G') && (compOffDays === 0.5 || compOffDays === 1)
      ? compOffDays
      : 0;

  if (validDays <= 0) {
    const info = db.prepare('DELETE FROM leave_credits WHERE sourceRef = ?').run(sourceRef);
    if (info.changes > 0) bumpDataRevision();
    return;
  }

  const year = Math.floor(Number(monthKey.slice(0, 4)));
  const dateStr = `${monthKey}-${String(day).padStart(2, '0')}`;
  const reason =
    status === 'G'
      ? `সরকারি ছুটির ডিউটি (${dateStr})`
      : isRosterWeeklyOff
        ? `রোস্টার সাপ্তাহিক ছুটির ডিউটি (${dateStr})`
        : `সাপ্তাহিক ছুটির ডিউটি (${dateStr})`;
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id FROM leave_credits WHERE sourceRef = ? LIMIT 1')
    .get(sourceRef) as {id: number} | undefined;

  if (existing) {
    db.prepare(
      `UPDATE leave_credits
       SET year = ?, leaveTypeCode = 'comp_off', days = ?, reason = ?, grantedBy = ?
       WHERE id = ?`
    ).run(year, validDays, reason, String(grantedBy || ''), existing.id);
    bumpDataRevision();
  } else {
    db.prepare(
      `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, sourceRef, createdAt)
       VALUES (?, ?, 'comp_off', ?, ?, ?, ?, ?)`
    ).run(employeeId, year, validDays, reason, String(grantedBy || ''), sourceRef, now);
    bumpDataRevision();
  }
}

export function getLeaveCreditById(id: number): LeaveCredit | null {
  const row = db
    .prepare(
      `SELECT lc.*, e.name AS employeeName, e.department AS department
       FROM leave_credits lc LEFT JOIN employees e ON e.employeeId = lc.employeeId WHERE lc.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: Number(row.id),
    employeeId: String(row.employeeId),
    employeeName: row.employeeName ? String(row.employeeName) : undefined,
    department: row.department ? String(row.department) : undefined,
    year: Number(row.year),
    leaveTypeCode: String(row.leaveTypeCode),
    days: round2(Number(row.days)),
    reason: String(row.reason || ''),
    grantedBy: String(row.grantedBy || ''),
    sourceRef: String(row.sourceRef || ''),
    createdAt: String(row.createdAt || ''),
  };
}

export function deleteLeaveCredit(id: number): boolean {
  const existing = db
    .prepare('SELECT id, sourceRef FROM leave_credits WHERE id = ?')
    .get(id) as {id: number; sourceRef?: string} | undefined;
  if (!existing) return false;
  const sourceRef = String(existing.sourceRef || '');
  const match = /^att:(\d{4}-\d{2}):([^:]+):(\d{1,2})$/.exec(sourceRef);
  if (match) {
    const [, monthKey, employeeId, dayStr] = match;
    const cfg = db
      .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
      .get(monthKey) as {isLocked: number} | undefined;
    if (cfg?.isLocked) {
      throw new Error('Cannot delete attendance-linked credit for a locked month.');
    }
    db.prepare(
      'UPDATE attendance SET compOffDays = 0 WHERE monthKey = ? AND employeeId = ? AND day = ?'
    ).run(monthKey, employeeId, Number(dayStr));
    refreshMonthHashIfUnlocked(monthKey);
  }
  const info = db.prepare('DELETE FROM leave_credits WHERE id = ?').run(id);
  if (info.changes > 0) bumpDataRevision();
  return info.changes > 0;
}

export function previewAnnualLeaveCarryForward(
  sourceYear: number,
  targetYear: number,
  maxCarryDays = 0,
  allowedEmployeeIds?: Set<string>
): {
  sourceYear: number;
  targetYear: number;
  maxCarryDays: number;
  eligibleCount: number;
  alreadyAppliedCount: number;
  totalCarryDays: number;
  items: AnnualLeaveCarryForwardPreviewItem[];
} {
  if (!Number.isInteger(sourceYear) || sourceYear < 2000 || sourceYear > 2100) {
    throw new Error('Invalid source year.');
  }
  if (!Number.isInteger(targetYear) || targetYear <= sourceYear || targetYear > 2100) {
    throw new Error('Target year must be after source year.');
  }
  const cap = Number.isFinite(maxCarryDays) && maxCarryDays > 0 ? round2(maxCarryDays) : 0;
  const activeEmployees = listEmployees().filter(
    (e) => e.status === 'Active' && (!allowedEmployeeIds || allowedEmployeeIds.has(e.employeeId))
  );
  const sourceBalances = computeEmployeeLeaveBalances(sourceYear, activeEmployees);
  const existingRows = db
    .prepare(
      `SELECT employeeId FROM leave_credits
       WHERE year = ? AND leaveTypeCode = 'annual' AND reason LIKE ?`
    )
    .all(targetYear, `Carry-forward from ${sourceYear}%`) as Array<{employeeId: string}>;
  const alreadySet = new Set(existingRows.map((r) => String(r.employeeId)));

  const items: AnnualLeaveCarryForwardPreviewItem[] = [];
  let eligibleCount = 0;
  let alreadyAppliedCount = 0;
  let totalCarryDays = 0;

  for (const bal of sourceBalances) {
    const unused = round2(Math.max(0, bal.annualRemaining));
    if (unused <= 0) continue;
    const carryDays = cap > 0 ? round2(Math.min(unused, cap)) : unused;
    if (carryDays <= 0) continue;
    const alreadyCarriedForward = alreadySet.has(bal.employeeId);
    if (alreadyCarriedForward) {
      alreadyAppliedCount += 1;
    } else {
      eligibleCount += 1;
      totalCarryDays = round2(totalCarryDays + carryDays);
    }
    items.push({
      employeeId: bal.employeeId,
      employeeName: bal.employeeName,
      department: bal.department,
      designation: bal.designation,
      sourceUnusedDays: unused,
      carryDays,
      alreadyCarriedForward,
    });
  }

  return {
    sourceYear,
    targetYear,
    maxCarryDays: cap,
    eligibleCount,
    alreadyAppliedCount,
    totalCarryDays,
    items,
  };
}

export function executeAnnualLeaveCarryForward(input: {
  sourceYear: number;
  targetYear: number;
  maxCarryDays?: number;
  grantedBy?: string;
  allowedEmployeeIds?: Set<string>;
}): {createdCount: number; skippedCount: number; totalDaysCredited: number} {
  const cap = Number.isFinite(input.maxCarryDays) && (input.maxCarryDays || 0) > 0 ? round2(Number(input.maxCarryDays)) : 0;
  const preview = previewAnnualLeaveCarryForward(
    input.sourceYear,
    input.targetYear,
    cap,
    input.allowedEmployeeIds
  );
  const now = new Date().toISOString();
  const actor = String(input.grantedBy || '').slice(0, 80);

  let createdCount = 0;
  let skippedCount = 0;
  let totalDaysCredited = 0;

  const insertStmt = db.prepare(
    `INSERT INTO leave_credits (employeeId, year, leaveTypeCode, days, reason, grantedBy, createdAt)
     VALUES (?, ?, 'annual', ?, ?, ?, ?)`
  );

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const item of preview.items) {
      if (item.alreadyCarriedForward || item.carryDays <= 0) {
        skippedCount += 1;
        continue;
      }
      const reason = `Carry-forward from ${input.sourceYear} (${item.sourceUnusedDays}d unused)`;
      insertStmt.run(item.employeeId, input.targetYear, item.carryDays, reason, actor, now);
      createdCount += 1;
      totalDaysCredited = round2(totalDaysCredited + item.carryDays);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (createdCount > 0) bumpDataRevision();
  return {createdCount, skippedCount, totalDaysCredited};
}

// =========================================================================
// RECURRING ALLOWANCES & DEDUCTIONS
// =========================================================================
