import type {MessageFn} from '../rbac.ts';
import {type Express, type Response} from 'express';
import {getAllowedDepartmentSet, isDepartmentAllowed, type AuthenticatedRequest} from '../auth.ts';
import {getEmployeeVisibilityForUser, isValidMonthKey, sanitizeString} from '../httpHelpers.ts';
import {
  db,
  getDashboardSummaryData,
  getEmployeeByEmployeeId,
  getEmployeeMonthRosterEntries,
  getEmployeePayrollSnapshotMap,
  getMonthAdjustments,
  getMonthAttendance,
  getMonthLoanDeductionsMap,
  getMonthPayrollSnapshotMap,
  getMonthRosterEntries,
  getOrCreateMonthConfig,
  getSettings,
  listEmployees,
  listIncrements,
  listRecurringItems,
  listSalaryArrears,
  listSettlements,
  listShifts,
  listTdsChallans,
} from '../db.ts';
import {
  BENGALI_WEEKDAYS,
  BENGALI_WEEKDAYS_SHORT,
  ENGLISH_WEEKDAYS,
  formatShiftTime12h,
} from '../../src/shared/formatters.ts';
import {
  calculateEmployeeSalary,
  computeRecurringTotalsForMonth,
  getDaysInMonth,
  getMonthKey,
  hasModulePermission,
  normalizeStaffCategory,
  resolveEmployeeDayRoster,
  round2,
  type AttendanceRangeEmployeeRow,
  type AttendanceRecord,
  type AttendanceReportDailyCell,
  type AttendanceReportDateColumn,
  type AttendanceStatus,
  type AuthUser,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeAttendanceLogRow,
  type EmployeeAttendanceLogSummary,
  type EmployeeIncrementRecord,
  type EmployeeRecurringItem,
  type MonthlyAdjustment,
  type MultiMonthPayrollSummaryItem,
  type RosterEntry,
  type ShiftDefinition,
  type SingleDayAttendanceReportRow,
  type TdsYtdEmployeeSummary,
  type TdsYtdMonthItem,
} from '../../src/shared/payrollEngine.ts';

export function resolveEmployeeForHistoricalMonth(
  emp: Employee,
  monthKey: string,
  empIncrements: EmployeeIncrementRecord[],
  lastActiveMonthKey?: string | null
): Employee | null {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  const monthEndYmd = `${year}-${String(month).padStart(2, '0')}-${String(
    getDaysInMonth(year, month)
  ).padStart(2, '0')}`;

  if (emp.joiningDate && /^\d{4}-\d{2}-\d{2}$/.test(emp.joiningDate) && emp.joiningDate > monthEndYmd) {
    return null;
  }

  if (emp.status !== 'Active') {
    if (!lastActiveMonthKey || monthKey > lastActiveMonthKey) {
      return null;
    }
  }

  const futureApplied = empIncrements
    .filter(
      (inc) =>
        inc.status === 'applied' &&
        inc.appliedToProfile &&
        inc.effectiveDate > monthEndYmd
    )
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.id - b.id);

  if (futureApplied.length === 0) {
    return emp;
  }

  const earliest = futureApplied[0];
  return {
    ...emp,
    basicSalary: earliest.prevBasic,
    houseRent: earliest.prevHouseRent,
    medicalAllowance: earliest.prevMedical,
    transportAllowance: earliest.prevTransport,
    otherAllowance: earliest.prevOtherAllowance,
    salaryGradeId: earliest.prevSalaryGradeId ?? emp.salaryGradeId,
  };
}

export function parseStrictYmd(raw: unknown): {year: number; month: number; day: number; utcMs: number; ymd: string} | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
    return null;
  }
  return {
    year,
    month,
    day,
    utcMs: dt.getTime(),
    ymd: trimmed,
  };
}

export interface ReportRouteDeps {
  msg: MessageFn;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerReportRoutes(app: Express, deps: ReportRouteDeps): void {
  const {msg, assertDepartmentAccess, filterEmployeesForUser} = deps;

  // 6b. Aggregated Dashboard KPIs & Daily/Monthly Summaries
  app.get('/api/dashboard/summary', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = getMonthKey(year, month);

      const isAdmin = req.authUser?.role === 'admin';
      const perms = req.authUser?.permissions;
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const canSeeAttendance =
        isAdmin ||
        hasModulePermission(perms, 'attendance', 'view') ||
        hasModulePermission(perms, 'overtime', 'view') ||
        hasModulePermission(perms, 'payroll', 'view') ||
        hasModulePermission(perms, 'reports', 'view') ||
        hasModulePermission(perms, 'dashboard', 'view');
      const canSeeSalary =
        isAdmin ||
        empVisibility.canSeeSalary ||
        hasModulePermission(perms, 'payroll', 'view') ||
        hasModulePermission(perms, 'reports', 'view');

      const rawDay = req.query.day !== undefined ? Number(req.query.day) : undefined;
      const todayYmd = sanitizeString(req.query.todayYmd, 16);
      const alertSearch = sanitizeString(req.query.alertSearch, 100);
      const alertLimit = req.query.alertLimit !== undefined ? Number(req.query.alertLimit) : 300;
      const allowedDepartments = getAllowedDepartmentSet(req.authUser);

      const summary = getDashboardSummaryData({
        monthKey,
        day: rawDay,
        todayYmd,
        alertSearch,
        alertLimit,
        canSeeAttendance,
        canSeeSalary,
        allowedDepartments,
      });

      res.json(summary);
    } catch {
      res.status(500).json({error: msg('ড্যাশবোর্ড সারসংক্ষেপ লোড করা যায়নি।', 'Failed to load dashboard summary.')});
    }
  });

  // 7. Employee-wise multi-month Salary History
  app.get('/api/employee-history/:employeeId', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = sanitizeString(req.params.employeeId, 40);
      const employee = getEmployeeByEmployeeId(employeeId);
      if (!employee) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, employee.department)) return;

      const monthRows = db
        .prepare('SELECT year, month FROM month_configs ORDER BY year DESC, month DESC')
        .all() as {year: number; month: number}[];
      const shifts = listShifts();
      const snapMap = getEmployeePayrollSnapshotMap(employeeId);
      const empIncrements = listIncrements(employeeId);
      const lastActiveMonthKey = listSettlements()
        .filter((s) => s.employeeId === employeeId && s.status === 'finalized' && s.settlementMonthKey)
        .reduce<string | null>(
          (max, s) => (!max || s.settlementMonthKey > max ? s.settlementMonthKey : max),
          null
        );
      const appSettings = getSettings();
      const recItems = listRecurringItems(employeeId);
      const allEmpArrears = listSalaryArrears({employeeId});

      const history = monthRows
        .map(({year, month}, idx) => {
          const monthKey = getMonthKey(year, month);
          const cfg = getOrCreateMonthConfig(year, month);
          const frozenSnap = snapMap.get(monthKey);
          let calc: CalculatedSalaryRow;
          let isSnapshotFrozen = false;

          if (frozenSnap) {
            calc = frozenSnap.snapshot;
            isSnapshotFrozen = true;
          } else {
            const histEmp = resolveEmployeeForHistoricalMonth(
              employee,
              monthKey,
              empIncrements,
              lastActiveMonthKey
            );
            if (!histEmp) {
              return null;
            }
            const att = db
              .prepare(
                `SELECT
                   monthKey, employeeId, day, status, regularOtHours, holidayOtHours,
                   COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes
                 FROM attendance WHERE monthKey = ? AND employeeId = ?`
              )
              .all(monthKey, employeeId) as unknown as ReturnType<typeof getMonthAttendance>;
            const rosterEntries = getEmployeeMonthRosterEntries(monthKey, employeeId);
            const adj = db
              .prepare('SELECT * FROM monthly_adjustments WHERE monthKey = ? AND employeeId = ?')
              .get(monthKey, employeeId) as unknown as MonthlyAdjustment | undefined;
            const loanDedMap = getMonthLoanDeductionsMap(monthKey);
            const loanDeduction = loanDedMap.get(employeeId) ?? 0;
            const recTotals = computeRecurringTotalsForMonth(recItems, histEmp, monthKey);
            const empArrears = allEmpArrears.filter(
              (a) =>
                (a.status === 'pending' && a.targetMonthKey <= monthKey) ||
                (a.status === 'posted' && a.targetMonthKey === monthKey)
            );
            const arrearAmount = round2(empArrears.reduce((s, a) => s + a.amount, 0));

            calc = calculateEmployeeSalary(idx + 1, histEmp, cfg, att, adj, {
              rosterEntries,
              shifts,
              loanDeduction,
              recurringAllowance: recTotals.recurringAllowance,
              recurringDeduction: recTotals.recurringDeduction,
              arrearAmount,
              taxConfig: appSettings.taxConfig,
              pfConfig: appSettings.pfConfig,
              latePolicyConfig: appSettings.latePolicyConfig,
            });
          }

          const disbRow = db
            .prepare(
              `SELECT d.status, d.paidAmount, d.paymentDate, d.referenceNo, COALESCE(a.label, '') as companyAccountLabel
               FROM salary_disbursements d
               LEFT JOIN company_payment_accounts a ON a.id = d.companyAccountId
               WHERE d.monthKey = ? AND d.employeeId = ?`
            )
            .get(monthKey, employeeId) as
            | {status: string; paidAmount: number; paymentDate: string; referenceNo: string; companyAccountLabel: string}
            | undefined;
          return {
            monthKey,
            year,
            month,
            isLocked: cfg.isLocked,
            isSnapshotFrozen,
            disbursement: disbRow
              ? {
                  status: disbRow.status === 'paid' ? 'paid' : 'unpaid',
                  paidAmount: round2(Number(disbRow.paidAmount) || 0),
                  paymentDate: disbRow.paymentDate || '',
                  referenceNo: disbRow.referenceNo || '',
                  companyAccountLabel: disbRow.companyAccountLabel || '',
                }
              : null,
            ...calc,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      res.json({employee, history});
    } catch {
      res.status(500).json({error: msg('বেতন ইতিহাস লোড করা যায়নি।', 'Failed to load salary history.')});
    }
  });

  // 7b. Employee-wise monthly or custom date-range attendance log (Job Card)
  app.get('/api/employee-attendance-log', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = sanitizeString(req.query.employeeId, 40);
      if (!employeeId) {
        res.status(400).json({error: msg('শ্রমিকের আইডি (employeeId) নির্বাচন করুন।', 'Please select an Employee ID.')});
        return;
      }

      const employee = getEmployeeByEmployeeId(employeeId);
      if (!employee) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, employee.department)) return;

      const rawMode = sanitizeString(req.query.mode, 16);
      const mode: 'month' | 'custom' = rawMode === 'custom' ? 'custom' : 'month';

      let startParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};
      let endParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};

      if (mode === 'month') {
        const now = new Date();
        const rawYear = req.query.year !== undefined ? Number(req.query.year) : now.getFullYear();
        const rawMonth = req.query.month !== undefined ? Number(req.query.month) : now.getMonth() + 1;
        if (!Number.isInteger(rawYear) || rawYear < 2000 || rawYear > 2100) {
          res.status(400).json({error: msg('অবৈধ বছর। ২০০০ থেকে ২১০০-এর মধ্যে নির্বাচন করুন।', 'Invalid year. Select between 2000 and 2100.')});
          return;
        }
        if (!Number.isInteger(rawMonth) || rawMonth < 1 || rawMonth > 12) {
          res.status(400).json({error: msg('অবৈধ মাস। ১ থেকে ১২-এর মধ্যে নির্বাচন করুন।', 'Invalid month. Select between 1 and 12.')});
          return;
        }
        const lastDay = getDaysInMonth(rawYear, rawMonth);
        const startYmd = `${rawYear}-${String(rawMonth).padStart(2, '0')}-01`;
        const endYmd = `${rawYear}-${String(rawMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        startParsed = parseStrictYmd(startYmd)!;
        endParsed = parseStrictYmd(endYmd)!;
      } else {
        const parsedStart = parseStrictYmd(req.query.startDate);
        const parsedEnd = parseStrictYmd(req.query.endDate);
        if (!parsedStart || !parsedEnd) {
          res.status(400).json({error: msg('সঠিক শুরুর ও শেষের তারিখ (YYYY-MM-DD) দিন।', 'Provide valid start and end dates (YYYY-MM-DD).')});
          return;
        }
        if (parsedStart.utcMs > parsedEnd.utcMs) {
          res.status(400).json({error: msg('শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।', 'Start date cannot be after end date.')});
          return;
        }
        startParsed = parsedStart;
        endParsed = parsedEnd;
      }

      const totalDays = Math.floor((endParsed.utcMs - startParsed.utcMs) / 86_400_000) + 1;
      if (totalDays < 1 || totalDays > 366) {
        res.status(400).json({error: msg('সর্বোচ্চ ৩৬৬ দিনের (১ বছর) অ্যাটেন্ডেন্স লিস্ট দেখা যাবে।', 'Attendance log supports up to 366 days (1 year).')});
        return;
      }

      // Collect distinct monthKeys spanned by [startDate, endDate]
      const monthKeys: string[] = [];
      let cy = startParsed.year;
      let cm = startParsed.month;
      while (cy < endParsed.year || (cy === endParsed.year && cm <= endParsed.month)) {
        monthKeys.push(getMonthKey(cy, cm));
        cm += 1;
        if (cm > 12) {
          cm = 1;
          cy += 1;
        }
      }

      const settings = getSettings();
      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      for (const s of shifts) shiftById.set(s.id, s);

      const placeholders = monthKeys.map(() => '?').join(', ');

      // Load month weekly holidays read-only (fallback to factory default if month_config doesn't exist yet)
      const weeklyHolidayByMonth = new Map<string, number[]>();
      const cfgRows = db
        .prepare(`SELECT monthKey, weeklyHolidays FROM month_configs WHERE monthKey IN (${placeholders})`)
        .all(...monthKeys) as {monthKey: string; weeklyHolidays: string}[];
      for (const c of cfgRows) {
        try {
          const parsed = JSON.parse(String(c.weeklyHolidays || '[5]')) as unknown;
          if (Array.isArray(parsed)) {
            weeklyHolidayByMonth.set(
              c.monthKey,
              parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
            );
          }
        } catch {
          weeklyHolidayByMonth.set(c.monthKey, settings.defaultWeeklyHolidays);
        }
      }

      // Load saved attendance rows for employee across spanned months
      const attRows = db
        .prepare(
          `SELECT monthKey, employeeId, day, status, regularOtHours, holidayOtHours,
                  COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes
           FROM attendance
           WHERE employeeId = ? AND monthKey IN (${placeholders})`
        )
        .all(employeeId, ...monthKeys) as unknown as AttendanceRecord[];
      const attByMonthDay = new Map<string, AttendanceRecord>();
      for (const rec of attRows) {
        attByMonthDay.set(`${rec.monthKey}__${rec.day}`, rec);
      }

      // Load roster overrides for employee across spanned months
      const rosterRows = db
        .prepare(
          `SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note
           FROM roster_entries
           WHERE employeeId = ? AND monthKey IN (${placeholders})`
        )
        .all(employeeId, ...monthKeys) as unknown as Record<string, unknown>[];
      const rosterByMonthDay = new Map<string, RosterEntry>();
      for (const r of rosterRows) {
        const entry: RosterEntry = {
          monthKey: String(r.monthKey),
          employeeId: String(r.employeeId),
          day: Number(r.day),
          shiftId: r.shiftId != null ? Number(r.shiftId) : null,
          isWeeklyOff: Boolean(r.isWeeklyOff),
          note: String(r.note || ''),
        };
        rosterByMonthDay.set(`${entry.monthKey}__${entry.day}`, entry);
      }

      const rows: EmployeeAttendanceLogRow[] = [];
      let presentDays = 0;
      let absentDays = 0;
      let halfDays = 0;
      let weeklyHolidayDays = 0;
      let paidLeaveDays = 0;
      let publicHolidayDays = 0;
      let lateDays = 0;
      let totalLateMinutes = 0;
      let totalRegularOtHours = 0;
      let totalHolidayOtHours = 0;
      let nightShiftDays = 0;

      const cursor = new Date(startParsed.utcMs);
      for (let i = 0; i < totalDays; i++) {
        const year = cursor.getUTCFullYear();
        const month = cursor.getUTCMonth() + 1;
        const day = cursor.getUTCDate();
        const weekdayIndex = cursor.getUTCDay();
        const monthKey = getMonthKey(year, month);
        const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

        const monthWeeklyHolidays =
          weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;
        const rosterEntry = rosterByMonthDay.get(`${monthKey}__${day}`);
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day,
          employee,
          monthWeeklyHolidays,
          rosterEntry,
          shiftById,
        });

        const attRec = attByMonthDay.get(`${monthKey}__${day}`);
        const status: AttendanceStatus = attRec
          ? attRec.status
          : resolved.isWeeklyOff
            ? 'W'
            : 'P';

        if (status === 'P') presentDays++;
        else if (status === 'A') absentDays++;
        else if (status === 'H') halfDays++;
        else if (status === 'W') weeklyHolidayDays++;
        else if (status === 'L') paidLeaveDays++;
        else if (status === 'G') publicHolidayDays++;

        const inTime = status === 'A' ? '' : String(attRec?.inTime || '');
        const outTime = status === 'A' ? '' : String(attRec?.outTime || '');
        const lateMinutes =
          status === 'P' || status === 'H'
            ? Math.max(0, Math.round(Number(attRec?.lateMinutes) || 0))
            : 0;
        if (lateMinutes > 0) {
          lateDays += 1;
          totalLateMinutes += lateMinutes;
        }

        const regularOtHours = round2(Number(attRec?.regularOtHours) || 0);
        const holidayOtHours = round2(Number(attRec?.holidayOtHours) || 0);
        const totalOtHours = round2(regularOtHours + holidayOtHours);

        totalRegularOtHours += regularOtHours;
        totalHolidayOtHours += holidayOtHours;

        const isNightShift = !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift);
        const isNightWorked = isNightShift && (status === 'P' || status === 'H');
        if (isNightShift) {
          if (status === 'P') nightShiftDays += 1;
          else if (status === 'H') nightShiftDays += 0.5;
        }

        const shiftId = resolved.isWeeklyOff ? null : resolved.shift?.id ?? null;
        const shiftCode = resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '';
        const shiftName = resolved.isWeeklyOff
          ? msg('সাপ্তাহিক ছুটি', 'Weekly Off')
          : resolved.shift?.name || msg('শিফট অনির্ধারিত', 'Unassigned Shift');
        const shiftTimeLabel =
          !resolved.isWeeklyOff && resolved.shift
            ? `${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)}`
            : '';
        const shiftColorKey = resolved.isWeeklyOff
          ? 'sky'
          : resolved.shift?.colorKey ?? null;

        rows.push({
          date: dateStr,
          year,
          month,
          day,
          weekdayIndex,
          weekdayBn: BENGALI_WEEKDAYS[weekdayIndex],
          weekdayEn: ENGLISH_WEEKDAYS[weekdayIndex],
          status,
          isSavedRecord: Boolean(attRec),
          shiftId,
          shiftCode,
          shiftName,
          shiftTimeLabel,
          shiftColorKey,
          isNightShift,
          isNightWorked,
          isWeeklyOff: resolved.isWeeklyOff,
          isRosterOverride: resolved.isOverride,
          rosterNote: resolved.note,
          inTime,
          outTime,
          lateMinutes,
          regularOtHours,
          holidayOtHours,
          totalOtHours,
        });

        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }

      const summary: EmployeeAttendanceLogSummary = {
        totalDays,
        presentDays,
        absentDays,
        halfDays,
        weeklyHolidayDays,
        paidLeaveDays,
        publicHolidayDays,
        effectivePresentDays: round2(presentDays + halfDays * 0.5),
        effectiveAbsentDays: round2(absentDays + halfDays * 0.5),
        lateDays,
        totalLateMinutes,
        regularOtHours: round2(totalRegularOtHours),
        holidayOtHours: round2(totalHolidayOtHours),
        totalOtHours: round2(totalRegularOtHours + totalHolidayOtHours),
        nightShiftDays: round2(nightShiftDays),
      };

      res.json({
        employee,
        mode,
        startDate: startParsed.ymd,
        endDate: endParsed.ymd,
        totalDays,
        rows,
        summary,
      });
    } catch (err) {
      console.error('Employee attendance log error:', err);
      res.status(500).json({error: msg('শ্রমিকের অ্যাটেন্ডেন্স লিস্ট লোড করা যায়নি।', 'Failed to load employee attendance log.')});
    }
  });

  // 7c. Multi-month Payroll Comparison Summary
  app.get('/api/reports/multi-month-summary', (req: AuthenticatedRequest, res) => {
    try {
      const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 24;
      const limit = Number.isInteger(rawLimit)
        ? Math.min(60, Math.max(1, rawLimit))
        : 24;

      const monthRows = db
        .prepare('SELECT year, month FROM month_configs ORDER BY year ASC, month ASC')
        .all() as {year: number; month: number}[];

      const slicedMonths =
        monthRows.length > limit ? monthRows.slice(monthRows.length - limit) : monthRows;

      const allScopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const shifts = listShifts();
      const allIncrements = listIncrements();
      const incrementsByEmp = new Map<string, EmployeeIncrementRecord[]>();
      for (const inc of allIncrements) {
        const list = incrementsByEmp.get(inc.employeeId);
        if (list) list.push(inc);
        else incrementsByEmp.set(inc.employeeId, [inc]);
      }
      const lastActiveMonthByEmp = new Map<string, string>();
      for (const st of listSettlements()) {
        if (st.status !== 'finalized' || !st.settlementMonthKey) continue;
        const prev = lastActiveMonthByEmp.get(st.employeeId);
        if (!prev || st.settlementMonthKey > prev) {
          lastActiveMonthByEmp.set(st.employeeId, st.settlementMonthKey);
        }
      }
      const appSettings = getSettings();
      const allRecurring = listRecurringItems();
      const allArrears = listSalaryArrears();
      const estimatedMonthKeys: string[] = [];

      let prevNet: number | null = null;
      const chronological: MultiMonthPayrollSummaryItem[] = slicedMonths.map(({year, month}) => {
        const monthKey = getMonthKey(year, month);
        const cfg = getOrCreateMonthConfig(year, month);
        const snapMap = getMonthPayrollSnapshotMap(monthKey);

        let totalBasic = 0;
        let totalGross = 0;
        let totalRegularOtHours = 0;
        let totalHolidayOtHours = 0;
        let totalOtAmount = 0;
        let totalBonus = 0;
        let totalDeduction = 0;
        let totalNetPayable = 0;
        let workerCount = 0;
        let isSnapshotFrozen = false;

        if (cfg.isLocked && snapMap.size > 0) {
          isSnapshotFrozen = true;
          for (const snap of snapMap.values()) {
            const row = snap.snapshot;
            if (!isDepartmentAllowed(req.authUser, row.employee.department)) continue;
            workerCount += 1;
            totalBasic += row.employee.basicSalary;
            totalGross += row.grossSalary;
            totalRegularOtHours += row.totalRegularOtHours;
            totalHolidayOtHours += row.totalHolidayOtHours;
            totalOtAmount += row.totalOtAmount;
            totalBonus += row.totalBonus;
            totalDeduction += row.totalDeduction;
            totalNetPayable += row.netSalary;
          }
        } else {
          estimatedMonthKeys.push(monthKey);
          const monthAtt = getMonthAttendance(monthKey);
          const monthRoster = getMonthRosterEntries(monthKey);
          const monthAdj = getMonthAdjustments(monthKey);
          const monthLoanDedMap = getMonthLoanDeductionsMap(monthKey);

          const attByEmp = new Map<string, AttendanceRecord[]>();
          for (const rec of monthAtt) {
            const list = attByEmp.get(rec.employeeId);
            if (list) list.push(rec);
            else attByEmp.set(rec.employeeId, [rec]);
          }

          const adjByEmp = new Map<string, MonthlyAdjustment>();
          for (const adj of monthAdj) {
            adjByEmp.set(adj.employeeId, adj);
          }

          const rosterByEmp = new Map<string, RosterEntry[]>();
          for (const r of monthRoster) {
            const list = rosterByEmp.get(r.employeeId);
            if (list) list.push(r);
            else rosterByEmp.set(r.employeeId, [r]);
          }
          const recByEmp = new Map<string, EmployeeRecurringItem[]>();
          for (const rec of allRecurring) {
            const list = recByEmp.get(rec.employeeId);
            if (list) list.push(rec);
            else recByEmp.set(rec.employeeId, [rec]);
          }
          const arrearByEmp = new Map<string, number>();
          for (const a of allArrears) {
            const applies =
              (a.status === 'pending' && a.targetMonthKey <= monthKey) ||
              (a.status === 'posted' && a.targetMonthKey === monthKey);
            if (applies && a.amount > 0) {
              arrearByEmp.set(a.employeeId, round2((arrearByEmp.get(a.employeeId) || 0) + a.amount));
            }
          }

          const historicalEmployees: Employee[] = [];
          for (const emp of allScopedEmployees) {
            const resolvedEmp = resolveEmployeeForHistoricalMonth(
              emp,
              monthKey,
              incrementsByEmp.get(emp.employeeId) || [],
              lastActiveMonthByEmp.get(emp.employeeId)
            );
            if (resolvedEmp) historicalEmployees.push(resolvedEmp);
          }

          workerCount = historicalEmployees.length;
          historicalEmployees.forEach((emp, idx) => {
            const recTotals = computeRecurringTotalsForMonth(
              recByEmp.get(emp.employeeId) || [],
              emp,
              monthKey
            );
            const arrearAmount = arrearByEmp.get(emp.employeeId) || 0;
            const calc = calculateEmployeeSalary(
              idx + 1,
              emp,
              cfg,
              attByEmp.get(emp.employeeId) || [],
              adjByEmp.get(emp.employeeId),
              {
                rosterEntries: rosterByEmp.get(emp.employeeId) || [],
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
            totalBasic += emp.basicSalary;
            totalGross += calc.grossSalary;
            totalRegularOtHours += calc.totalRegularOtHours;
            totalHolidayOtHours += calc.totalHolidayOtHours;
            totalOtAmount += calc.totalOtAmount;
            totalBonus += calc.totalBonus;
            totalDeduction += calc.totalDeduction;
            totalNetPayable += calc.netSalary;
          });
        }

        const roundedNet = round2(totalNetPayable);
        const netChangeFromPrev = prevNet !== null ? round2(roundedNet - prevNet) : null;
        prevNet = roundedNet;

        return {
          monthKey,
          year,
          month,
          isLocked: cfg.isLocked,
          isSnapshotFrozen,
          isEstimated: !isSnapshotFrozen,
          activeWorkers: workerCount,
          totalBasic: round2(totalBasic),
          totalGross: round2(totalGross),
          totalRegularOtHours: round2(totalRegularOtHours),
          totalHolidayOtHours: round2(totalHolidayOtHours),
          totalOtHours: round2(totalRegularOtHours + totalHolidayOtHours),
          totalOtAmount: round2(totalOtAmount),
          totalBonus: round2(totalBonus),
          totalDeduction: round2(totalDeduction),
          totalNetPayable: roundedNet,
          netChangeFromPrev,
        };
      });

      res.json({
        months: chronological.reverse(),
        hasEstimatedMonths: estimatedMonthKeys.length > 0,
        estimatedMonthKeys,
      });
    } catch (err) {
      console.error('Multi-month summary error:', err);
      res.status(500).json({error: msg('বহু-মাসের তুলনামূলক রিপোর্ট লোড করা যায়নি।', 'Failed to load multi-month comparison report.')});
    }
  });

  // 7c-2. YTD / Fiscal Period Employee Tax (TDS) Summary & Certificate Data
  app.get('/api/reports/tds-ytd', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const fallbackYear = now.getFullYear();
      const rawFrom = sanitizeString(req.query.fromMonth, 10) || `${fallbackYear}-01`;
      const rawTo = sanitizeString(req.query.toMonth, 10) || `${fallbackYear}-12`;
      if (!isValidMonthKey(rawFrom) || !isValidMonthKey(rawTo) || rawFrom > rawTo) {
        res.status(400).json({error: msg('সঠিক মাস-পরিসর (YYYY-MM) দিন।', 'Select a valid fromMonth and toMonth range (YYYY-MM).')});
        return;
      }

      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const empById = new Map(scopedEmployees.map((e) => [e.employeeId, e]));
      const allIncrements = listIncrements();
      const incrementsByEmp = new Map<string, EmployeeIncrementRecord[]>();
      for (const inc of allIncrements) {
        const list = incrementsByEmp.get(inc.employeeId);
        if (list) list.push(inc);
        else incrementsByEmp.set(inc.employeeId, [inc]);
      }
      const allSettlements = listSettlements();
      const lastActiveMonthByEmp = new Map<string, string>();
      for (const st of allSettlements) {
        if (st.status !== 'finalized' || !st.settlementMonthKey) continue;
        const prev = lastActiveMonthByEmp.get(st.employeeId);
        if (!prev || st.settlementMonthKey > prev) {
          lastActiveMonthByEmp.set(st.employeeId, st.settlementMonthKey);
        }
      }

      const monthRows = (db
        .prepare('SELECT year, month, monthKey FROM month_configs WHERE monthKey >= ? AND monthKey <= ? ORDER BY year ASC, month ASC')
        .all(rawFrom, rawTo) as Array<{year: number; month: number; monthKey: string}>);

      const shifts = listShifts();
      const appSettings = getSettings();
      const allRecurring = listRecurringItems();
      const allArrears = listSalaryArrears();

      const byEmp = new Map<string, TdsYtdEmployeeSummary>();
      const ensureEmpSummary = (emp: Employee) => {
        let cur = byEmp.get(emp.employeeId);
        if (!cur) {
          cur = {
            employeeId: emp.employeeId,
            employeeName: emp.name,
            department: emp.department,
            designation: emp.designation,
            joiningDate: emp.joiningDate,
            tinNumber: emp.tinNumber || '',
            taxZone: emp.taxZone || '',
            totalGross: 0,
            payrollTaxTotal: 0,
            settlementTaxTotal: 0,
            totalTaxDeducted: 0,
            months: [],
          };
          byEmp.set(emp.employeeId, cur);
        }
        return cur;
      };

      const monthsIncluded: string[] = [];
      const estimatedMonthKeys: string[] = [];
      for (const {year, month, monthKey} of monthRows) {
        monthsIncluded.push(monthKey);
        const cfg = getOrCreateMonthConfig(year, month);
        const snapMap = getMonthPayrollSnapshotMap(monthKey);
        if (snapMap.size > 0) {
          for (const snap of snapMap.values()) {
            const r = snap.snapshot;
            if (!isDepartmentAllowed(req.authUser, r.employee.department)) continue;
            const summary = ensureEmpSummary(r.employee);
            const tds = round2(r.taxDeduction || 0);
            const gross = round2(r.grossSalary || 0);
            const item: TdsYtdMonthItem = {
              monthKey,
              year,
              month,
              source: 'payroll',
              grossAmount: gross,
              taxDeduction: tds,
              isSnapshotFrozen: true,
              isEstimated: false,
            };
            summary.months.push(item);
            summary.totalGross = round2(summary.totalGross + gross);
            summary.payrollTaxTotal = round2(summary.payrollTaxTotal + tds);
            summary.totalTaxDeducted = round2(summary.totalTaxDeducted + tds);
          }
        } else {
          estimatedMonthKeys.push(monthKey);
          const monthAtt = getMonthAttendance(monthKey);
          const monthRoster = getMonthRosterEntries(monthKey);
          const monthAdj = getMonthAdjustments(monthKey);
          const monthLoanDedMap = getMonthLoanDeductionsMap(monthKey);
          const attByEmp = new Map<string, AttendanceRecord[]>();
          for (const rec of monthAtt) {
            const list = attByEmp.get(rec.employeeId);
            if (list) list.push(rec);
            else attByEmp.set(rec.employeeId, [rec]);
          }
          const adjByEmp = new Map<string, MonthlyAdjustment>();
          for (const adj of monthAdj) adjByEmp.set(adj.employeeId, adj);

          const rosterByEmp = new Map<string, RosterEntry[]>();
          for (const r of monthRoster) {
            const list = rosterByEmp.get(r.employeeId);
            if (list) list.push(r);
            else rosterByEmp.set(r.employeeId, [r]);
          }
          const recByEmp = new Map<string, EmployeeRecurringItem[]>();
          for (const rec of allRecurring) {
            const list = recByEmp.get(rec.employeeId);
            if (list) list.push(rec);
            else recByEmp.set(rec.employeeId, [rec]);
          }
          const arrearByEmp = new Map<string, number>();
          for (const a of allArrears) {
            const applies =
              (a.status === 'pending' && a.targetMonthKey <= monthKey) ||
              (a.status === 'posted' && a.targetMonthKey === monthKey);
            if (applies && a.amount > 0) {
              arrearByEmp.set(a.employeeId, round2((arrearByEmp.get(a.employeeId) || 0) + a.amount));
            }
          }

          const historicalEmployees: Employee[] = [];
          for (const emp of scopedEmployees) {
            const resolvedEmp = resolveEmployeeForHistoricalMonth(
              emp,
              monthKey,
              incrementsByEmp.get(emp.employeeId) || [],
              lastActiveMonthByEmp.get(emp.employeeId)
            );
            if (resolvedEmp) historicalEmployees.push(resolvedEmp);
          }

          historicalEmployees.forEach((emp, idx) => {
            const recTotals = computeRecurringTotalsForMonth(
              recByEmp.get(emp.employeeId) || [],
              emp,
              monthKey
            );
            const arrearAmount = arrearByEmp.get(emp.employeeId) || 0;
            const calc = calculateEmployeeSalary(
              idx + 1,
              emp,
              cfg,
              attByEmp.get(emp.employeeId) || [],
              adjByEmp.get(emp.employeeId),
              {
                rosterEntries: rosterByEmp.get(emp.employeeId) || [],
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
            const summary = ensureEmpSummary(emp);
            const tds = round2(calc.taxDeduction || 0);
            const gross = round2(calc.grossSalary || 0);
            summary.months.push({
              monthKey,
              year,
              month,
              source: 'payroll',
              grossAmount: gross,
              taxDeduction: tds,
              isSnapshotFrozen: false,
              isEstimated: true,
            });
            summary.totalGross = round2(summary.totalGross + gross);
            summary.payrollTaxTotal = round2(summary.payrollTaxTotal + tds);
            summary.totalTaxDeducted = round2(summary.totalTaxDeducted + tds);
          });
        }
      }

      // Include finalized Full & Final settlement TDS in range
      const settlements = allSettlements.filter(
        (st) =>
          st.status === 'finalized' &&
          st.settlementMonthKey >= rawFrom &&
          st.settlementMonthKey <= rawTo &&
          (st.taxDeduction || 0) > 0 &&
          isDepartmentAllowed(req.authUser, st.department)
      );
      for (const st of settlements) {
        const emp = empById.get(st.employeeId);
        if (!emp) continue;
        const summary = ensureEmpSummary(emp);
        const [yStr, mStr] = st.settlementMonthKey.split('-');
        const tds = round2(st.taxDeduction || 0);
        summary.months.push({
          monthKey: st.settlementMonthKey,
          year: Number(yStr) || fallbackYear,
          month: Number(mStr) || 1,
          source: 'settlement',
          grossAmount: round2(st.proRataGross || 0),
          taxDeduction: tds,
        });
        summary.settlementTaxTotal = round2(summary.settlementTaxTotal + tds);
        summary.totalTaxDeducted = round2(summary.totalTaxDeducted + tds);
      }

      const employees = Array.from(byEmp.values())
        .map((item) => ({
          ...item,
          months: item.months.sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
        }))
        .sort((a, b) => b.totalTaxDeducted - a.totalTaxDeducted || a.employeeId.localeCompare(b.employeeId));

      const challans = !allowedDepts
        ? listTdsChallans().filter((tc) => tc.monthKey >= rawFrom && tc.monthKey <= rawTo)
        : [];

      res.json({
        fromMonth: rawFrom,
        toMonth: rawTo,
        monthsIncluded,
        hasEstimatedMonths: estimatedMonthKeys.length > 0,
        estimatedMonthKeys,
        employees,
        challans,
      });
    } catch (err) {
      console.error('TDS YTD summary error:', err);
      res.status(500).json({error: msg('বাৎসরিক TDS রিপোর্ট লোড করা যায়নি।', 'Failed to load YTD TDS report.')});
    }
  });

  // 7d. All-Employees Attendance Report (Monthly / Custom Date Range / Single Day)
  app.get('/api/reports/attendance', (req: AuthenticatedRequest, res) => {
    try {
      const rawMode = sanitizeString(req.query.mode, 16);
      const mode: 'month' | 'custom' | 'single' =
        rawMode === 'single' ? 'single' : rawMode === 'custom' ? 'custom' : 'month';

      let startParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};
      let endParsed: {year: number; month: number; day: number; utcMs: number; ymd: string};

      if (mode === 'month') {
        const now = new Date();
        const rawYear = req.query.year !== undefined ? Number(req.query.year) : now.getFullYear();
        const rawMonth = req.query.month !== undefined ? Number(req.query.month) : now.getMonth() + 1;
        if (!Number.isInteger(rawYear) || rawYear < 2000 || rawYear > 2100) {
          res.status(400).json({error: msg('অবৈধ বছর। ২০০০ থেকে ২১০০-এর মধ্যে নির্বাচন করুন।', 'Invalid year. Select between 2000 and 2100.')});
          return;
        }
        if (!Number.isInteger(rawMonth) || rawMonth < 1 || rawMonth > 12) {
          res.status(400).json({error: msg('অবৈধ মাস। ১ থেকে ১২-এর মধ্যে নির্বাচন করুন।', 'Invalid month. Select between 1 and 12.')});
          return;
        }
        const lastDay = getDaysInMonth(rawYear, rawMonth);
        startParsed = parseStrictYmd(`${rawYear}-${String(rawMonth).padStart(2, '0')}-01`)!;
        endParsed = parseStrictYmd(
          `${rawYear}-${String(rawMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
        )!;
      } else if (mode === 'single') {
        const parsedDate = parseStrictYmd(req.query.date ?? req.query.startDate);
        if (!parsedDate) {
          res.status(400).json({error: msg('সঠিক তারিখ (YYYY-MM-DD) দিন।', 'Provide a valid date (YYYY-MM-DD).')});
          return;
        }
        startParsed = parsedDate;
        endParsed = parsedDate;
      } else {
        const parsedStart = parseStrictYmd(req.query.startDate);
        const parsedEnd = parseStrictYmd(req.query.endDate);
        if (!parsedStart || !parsedEnd) {
          res.status(400).json({error: msg('সঠিক শুরুর ও শেষের তারিখ (YYYY-MM-DD) দিন।', 'Provide valid start and end dates (YYYY-MM-DD).')});
          return;
        }
        if (parsedStart.utcMs > parsedEnd.utcMs) {
          res.status(400).json({error: msg('শুরুর তারিখ শেষের তারিখের চেয়ে বড় হতে পারবে না।', 'Start date cannot be after end date.')});
          return;
        }
        startParsed = parsedStart;
        endParsed = parsedEnd;
      }

      const totalDays = Math.floor((endParsed.utcMs - startParsed.utcMs) / 86_400_000) + 1;
      if (totalDays < 1 || totalDays > 366) {
        res.status(400).json({error: msg('সর্বোচ্চ ৩৬৬ দিনের হাজিরা রিপোর্ট তৈরি করা যাবে।', 'Attendance report supports up to 366 days.')});
        return;
      }

      const monthKeys: string[] = [];
      let cy = startParsed.year;
      let cm = startParsed.month;
      while (cy < endParsed.year || (cy === endParsed.year && cm <= endParsed.month)) {
        monthKeys.push(getMonthKey(cy, cm));
        cm += 1;
        if (cm > 12) {
          cm = 1;
          cy += 1;
        }
      }

      const settings = getSettings();
      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      for (const s of shifts) shiftById.set(s.id, s);

      const activeEmployees = filterEmployeesForUser(req.authUser, listEmployees()).filter(
        (e) => e.status === 'Active'
      );
      const placeholders = monthKeys.map(() => '?').join(', ');

      const includeDaily = req.query.includeDaily === '1';
      const weeklyHolidayByMonth = new Map<string, number[]>();
      const lockedMonthKeys: string[] = [];
      const cfgRows = db
        .prepare(`SELECT monthKey, weeklyHolidays, isLocked FROM month_configs WHERE monthKey IN (${placeholders})`)
        .all(...monthKeys) as {monthKey: string; weeklyHolidays: string; isLocked: number}[];
      for (const c of cfgRows) {
        if (c.isLocked) lockedMonthKeys.push(c.monthKey);
        try {
          const parsed = JSON.parse(String(c.weeklyHolidays || '[5]')) as unknown;
          if (Array.isArray(parsed)) {
            weeklyHolidayByMonth.set(
              c.monthKey,
              parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
            );
          }
        } catch {
          weeklyHolidayByMonth.set(c.monthKey, settings.defaultWeeklyHolidays);
        }
      }

      const attRows = db
        .prepare(
          `SELECT monthKey, employeeId, day, status, regularOtHours, holidayOtHours,
                  COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes,
                  COALESCE(compOffDays, 0) as compOffDays
           FROM attendance
           WHERE monthKey IN (${placeholders})`
        )
        .all(...monthKeys) as unknown as AttendanceRecord[];
      const attMap = new Map<string, AttendanceRecord>();
      for (const rec of attRows) {
        attMap.set(`${rec.monthKey}__${rec.employeeId}__${rec.day}`, rec);
      }

      const rosterRows = db
        .prepare(
          `SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note
           FROM roster_entries
           WHERE monthKey IN (${placeholders})`
        )
        .all(...monthKeys) as unknown as Record<string, unknown>[];
      const rosterMap = new Map<string, RosterEntry>();
      for (const r of rosterRows) {
        const entry: RosterEntry = {
          monthKey: String(r.monthKey),
          employeeId: String(r.employeeId),
          day: Number(r.day),
          shiftId: r.shiftId != null ? Number(r.shiftId) : null,
          isWeeklyOff: Boolean(r.isWeeklyOff),
          note: String(r.note || ''),
        };
        rosterMap.set(`${entry.monthKey}__${entry.employeeId}__${entry.day}`, entry);
      }

      if (mode === 'single') {
        const {year, month, day, ymd} = startParsed;
        const monthKey = getMonthKey(year, month);
        const weekdayIndex = new Date(startParsed.utcMs).getUTCDay();
        const weekdayBn = BENGALI_WEEKDAYS[weekdayIndex];
        const monthWeeklyHolidays =
          weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;

        const singleDayRows: SingleDayAttendanceReportRow[] = activeEmployees.map((emp) => {
          const rosterEntry = rosterMap.get(`${monthKey}__${emp.employeeId}__${day}`);
          const resolved = resolveEmployeeDayRoster({
            year,
            month,
            day,
            employee: emp,
            monthWeeklyHolidays,
            rosterEntry,
            shiftById,
          });
          const attRec = attMap.get(`${monthKey}__${emp.employeeId}__${day}`);
          const status: AttendanceStatus = attRec
            ? attRec.status
            : resolved.isWeeklyOff
              ? 'W'
              : 'P';

          const inTime = status === 'A' ? '' : String(attRec?.inTime || '');
          const outTime = status === 'A' ? '' : String(attRec?.outTime || '');
          const lateMinutes =
            status === 'P' || status === 'H'
              ? Math.max(0, Math.round(Number(attRec?.lateMinutes) || 0))
              : 0;

          const regularOtHours = round2(Number(attRec?.regularOtHours) || 0);
          const holidayOtHours = round2(Number(attRec?.holidayOtHours) || 0);
          const totalOtHours = round2(regularOtHours + holidayOtHours);

          const isNightShift = !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift);
          const shiftCode = resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '';
          const shiftName = resolved.isWeeklyOff
            ? msg('সাপ্তাহিক ছুটি', 'Weekly Off')
            : resolved.shift?.name || msg('শিফট অনির্ধারিত', 'Unassigned Shift');
          const shiftTimeLabel =
            !resolved.isWeeklyOff && resolved.shift
              ? `${formatShiftTime12h(resolved.shift.startTime)} – ${formatShiftTime12h(resolved.shift.endTime)}`
              : '';

          return {
            employeeId: emp.employeeId,
            punchCardId: emp.punchCardId || '',
            name: emp.name,
            staffCategory: normalizeStaffCategory(emp.staffCategory),
            department: emp.department,
            designation: emp.designation,
            section: emp.section || '',
            date: ymd,
            weekdayBn,
            status,
            shiftCode,
            shiftName,
            shiftTimeLabel,
            isNightShift,
            isWeeklyOff: resolved.isWeeklyOff,
            rosterNote: resolved.note,
            inTime,
            outTime,
            lateMinutes,
            regularOtHours,
            holidayOtHours,
            totalOtHours,
          };
        });

        res.json({
          mode,
          startDate: startParsed.ymd,
          endDate: endParsed.ymd,
          totalDays: 1,
          weekdayBn,
          rangeRows: [],
          singleDayRows,
        });
        return;
      }

      const nowLocal = new Date();
      const todayYmd = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(
        nowLocal.getDate()
      ).padStart(2, '0')}`;

      const dates: AttendanceReportDateColumn[] = [];
      if (includeDaily) {
        const dateCursor = new Date(startParsed.utcMs);
        for (let i = 0; i < totalDays; i++) {
          const year = dateCursor.getUTCFullYear();
          const month = dateCursor.getUTCMonth() + 1;
          const day = dateCursor.getUTCDate();
          const monthKey = getMonthKey(year, month);
          const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const dow = dateCursor.getUTCDay();
          const monthWeeklyHolidays =
            weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;
          dates.push({
            date: ymd,
            year,
            month,
            day,
            monthKey,
            weekdayBn: BENGALI_WEEKDAYS[dow],
            weekdayShortBn: BENGALI_WEEKDAYS_SHORT[dow],
            isWeeklyHoliday: monthWeeklyHolidays.includes(dow),
            isFuture: ymd > todayYmd,
          });
          dateCursor.setUTCDate(dateCursor.getUTCDate() + 1);
        }
      }

      const dailyCells: AttendanceReportDailyCell[] = [];

      const rangeRows: AttendanceRangeEmployeeRow[] = activeEmployees.map((emp) => {
        let presentDays = 0;
        let absentDays = 0;
        let halfDays = 0;
        let weeklyHolidayDays = 0;
        let paidLeaveDays = 0;
        let publicHolidayDays = 0;
        let lateDays = 0;
        let totalLateMinutes = 0;
        let nightShiftDays = 0;
        let regularOtHours = 0;
        let holidayOtHours = 0;

        const cursor = new Date(startParsed.utcMs);
        for (let i = 0; i < totalDays; i++) {
          const year = cursor.getUTCFullYear();
          const month = cursor.getUTCMonth() + 1;
          const day = cursor.getUTCDate();
          const monthKey = getMonthKey(year, month);
          const ymd = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          const isFutureDay = ymd > todayYmd;

          const monthWeeklyHolidays =
            weeklyHolidayByMonth.get(monthKey) ?? settings.defaultWeeklyHolidays;
          const rosterEntry = rosterMap.get(`${monthKey}__${emp.employeeId}__${day}`);
          const resolved = resolveEmployeeDayRoster({
            year,
            month,
            day,
            employee: emp,
            monthWeeklyHolidays,
            rosterEntry,
            shiftById,
          });

          const attRec = attMap.get(`${monthKey}__${emp.employeeId}__${day}`);
          const hasRecord = Boolean(attRec);
          const isPendingFuture = includeDaily && isFutureDay && !hasRecord && !resolved.isWeeklyOff;
          const status: AttendanceStatus = attRec
            ? attRec.status
            : resolved.isWeeklyOff
              ? 'W'
              : 'P';

          if (!isPendingFuture) {
            if (status === 'P') presentDays++;
            else if (status === 'A') absentDays++;
            else if (status === 'H') halfDays++;
            else if (status === 'W') weeklyHolidayDays++;
            else if (status === 'L') paidLeaveDays++;
            else if (status === 'G') publicHolidayDays++;

            if (!resolved.isWeeklyOff && resolved.shift?.isNightShift) {
              if (status === 'P') nightShiftDays += 1;
              else if (status === 'H') nightShiftDays += 0.5;
            }
          }

          const regOt = attRec ? round2(Number(attRec.regularOtHours) || 0) : 0;
          const holOt = attRec ? round2(Number(attRec.holidayOtHours) || 0) : 0;
          const recLate =
            attRec && (status === 'P' || status === 'H')
              ? Math.max(0, Math.round(Number(attRec.lateMinutes) || 0))
              : 0;

          if (attRec) {
            regularOtHours += regOt;
            holidayOtHours += holOt;
            if (recLate > 0) {
              lateDays += 1;
              totalLateMinutes += recLate;
            }
          }

          if (includeDaily) {
            dailyCells.push({
              employeeId: emp.employeeId,
              date: ymd,
              monthKey,
              day,
              status,
              hasRecord,
              isPendingFuture,
              isWeeklyOff: resolved.isWeeklyOff,
              shiftCode: resolved.isWeeklyOff ? 'OFF' : resolved.shift?.code || '',
              shiftName: resolved.isWeeklyOff
                ? msg('সাপ্তাহিক ছুটি', 'Weekly Off')
                : resolved.shift?.name || msg('শিফট অনির্ধারিত', 'Unassigned Shift'),
              isNightShift: !resolved.isWeeklyOff && Boolean(resolved.shift?.isNightShift),
              inTime: status === 'A' ? '' : String(attRec?.inTime || ''),
              outTime: status === 'A' ? '' : String(attRec?.outTime || ''),
              lateMinutes: recLate,
              regularOtHours: regOt,
              holidayOtHours: holOt,
              compOffDays: attRec ? Number(attRec.compOffDays) || 0 : 0,
            });
          }

          cursor.setUTCDate(cursor.getUTCDate() + 1);
        }

        const regRounded = round2(regularOtHours);
        const holRounded = round2(holidayOtHours);

        return {
          employeeId: emp.employeeId,
          punchCardId: emp.punchCardId || '',
          name: emp.name,
          staffCategory: normalizeStaffCategory(emp.staffCategory),
          department: emp.department,
          designation: emp.designation,
          section: emp.section || '',
          presentDays,
          absentDays,
          halfDays,
          weeklyHolidayDays,
          paidLeaveDays,
          publicHolidayDays,
          effectivePresentDays: round2(presentDays + halfDays * 0.5),
          effectiveAbsentDays: round2(absentDays + halfDays * 0.5),
          lateDays,
          totalLateMinutes,
          nightShiftDays: round2(nightShiftDays),
          regularOtHours: regRounded,
          holidayOtHours: holRounded,
          totalOtHours: round2(regRounded + holRounded),
        };
      });

      res.json({
        mode,
        startDate: startParsed.ymd,
        endDate: endParsed.ymd,
        totalDays,
        rangeRows,
        singleDayRows: [],
        ...(includeDaily ? {dates, dailyCells, lockedMonthKeys} : {}),
      });
    } catch (err) {
      console.error('Attendance report error:', err);
      res.status(500).json({error: msg('হাজিরা রিপোর্ট লোড করা যায়নি।', 'Failed to load attendance report.')});
    }
  });
}
