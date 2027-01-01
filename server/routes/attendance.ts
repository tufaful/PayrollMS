import type {MessageFn} from '../rbac.ts';
import {parseStrictYmd} from './reports.ts';
import {type Express, type Response} from 'express';
import {
  getAllowedDepartmentSet,
  REAUTH_DESTRUCTIVE_TTL_MS,
  requireReauth,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  getEmployeeVisibilityForUser,
  isValidMonthKey,
  redactEmployeeByPermissions,
  sanitizeString,
  toSafeClientError,
} from '../httpHelpers.ts';
import {
  addAuditLog,
  bumpDataRevision,
  clearFutureAttendance,
  db,
  getEmployeeByEmployeeId,
  getEmployeeMonthRosterEntries,
  getMonthRosterEntries,
  getOrCreateMonthConfig,
  listAttendancePaged,
  listEmployees,
  listShifts,
  syncAttendanceCompOffCredit,
  rollbackMonthPayrollAdjustmentsTx,
  refreshMonthHashIfUnlocked,
  syncRosterToAttendanceAndNightAllowance,
} from '../db.ts';
import {
  calculateAttendanceTimeMetrics,
  getDaysInMonth,
  getMonthKey,
  hasModulePermission,
  normalizeTimeHHMM,
  resolveEmployeeDayRoster,
  type AttendanceRecord,
  type AttendanceStatus,
  type AuthUser,
  type Employee,
  type MonthlyAdjustment,
  type RosterEntry,
  type ShiftDefinition,
} from '../../src/shared/payrollEngine.ts';

const VALID_ATTENDANCE_STATUSES = new Set<AttendanceStatus>(['P', 'A', 'H', 'W', 'L', 'G']);

export interface AttendanceRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  checkMonthUnlocked: (monthKey: string) => {ok: boolean; message?: string};
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
  filterMonthAttendanceForUser: (user: AuthUser | undefined, monthKey: string) => AttendanceRecord[];
  filterMonthAdjustmentsForUser: (user: AuthUser | undefined, monthKey: string) => MonthlyAdjustment[];
}

export function registerAttendanceRoutes(app: Express, deps: AttendanceRouteDeps): void {
  const {
    msg,
    assertNonNegativeNumber,
    assertDepartmentAccess,
    checkMonthUnlocked,
    filterEmployeesForUser,
    filterMonthAttendanceForUser,
    filterMonthAdjustmentsForUser,
  } = deps;

  function assertHoursRange(val: unknown, fieldName: string): number {
    const num = assertNonNegativeNumber(val, fieldName);
    if (num > 24) {
      throw new Error(
        msg(`${fieldName} ২৪ ঘণ্টার বেশি হতে পারবে না।`, `${fieldName} cannot exceed 24 hours.`)
      );
    }
    return num;
  }

  function sanitizeOptionalTimeHHMM(val: unknown, fieldName: string): string {
    if (val === null || val === undefined) return '';
    if (typeof val !== 'string') {
      throw new Error(
        msg(`${fieldName} সঠিক HH:mm ফরম্যাটে হতে হবে।`, `${fieldName} must be in valid HH:mm format.`)
      );
    }
    const trimmed = val.trim();
    if (!trimmed) return '';
    const normalized = normalizeTimeHHMM(trimmed);
    if (!normalized) {
      throw new Error(
        msg(
          `${fieldName} অবৈধ (সঠিক ফরম্যাট HH:mm, যেমন 08:30)।`,
          `${fieldName} is invalid (use HH:mm format, e.g., 08:30).`
        )
      );
    }
    return normalized;
  }

  // 5. Attendance Updates
  app.put('/api/attendance/cell', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.body.monthKey, 10);
      const employeeId = sanitizeString(req.body.employeeId, 40);
      const day = Number(req.body.day);
      let status = req.body.status as AttendanceStatus;
      let regularOtHours = assertHoursRange(req.body.regularOtHours ?? 0, 'Regular OT');
      let holidayOtHours = assertHoursRange(req.body.holidayOtHours ?? 0, 'Holiday OT');
      let inTime = sanitizeOptionalTimeHHMM(req.body.inTime, msg('ইন টাইম', 'IN Time'));
      let outTime = sanitizeOptionalTimeHHMM(req.body.outTime, msg('আউট টাইম', 'OUT Time'));

      if (!isValidMonthKey(monthKey) || !employeeId || !Number.isInteger(day) || day < 1 || day > 31) {
        res.status(400).json({error: msg('সঠিক তারিখ ও শ্রমিক নির্বাচন করুন।', 'Select a valid date and employee.')});
        return;
      }
      if (!VALID_ATTENDANCE_STATUSES.has(status)) {
        res.status(400).json({error: msg('অবৈধ হাজিরা স্ট্যাটাস।', 'Invalid attendance status.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const [yStr, mStr] = monthKey.split('-');
      const year = Number(yStr);
      const month = Number(mStr);
      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const canManageAttendance =
        req.authUser?.role === 'admin' ||
        hasModulePermission(req.authUser?.permissions, 'attendance', 'manage');
      const rawCompOffInput = req.body.compOffDays;
      let compOffDays =
        rawCompOffInput === 0.5 || rawCompOffInput === '0.5'
          ? 0.5
          : rawCompOffInput === 1 || rawCompOffInput === '1'
            ? 1
            : 0;
      let isRosterWeeklyOff = false;

      const existingRow = db
        .prepare('SELECT status, inTime, outTime, COALESCE(compOffDays, 0) as compOffDays FROM attendance WHERE monthKey = ? AND employeeId = ? AND day = ?')
        .get(monthKey, employeeId, day) as {status: AttendanceStatus; inTime: string; outTime: string; compOffDays: number} | undefined;
      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      shifts.forEach((s) => shiftById.set(s.id, s));
      const roster = getEmployeeMonthRosterEntries(monthKey, employeeId);
      const rosterEntry = roster.find((r) => r.day === day);
      isRosterWeeklyOff = Boolean(rosterEntry?.isWeeklyOff);

      const resolvedDayRoster =
        Number.isInteger(year) && Number.isInteger(month)
          ? resolveEmployeeDayRoster({
              year,
              month,
              day,
              employee: emp,
              monthWeeklyHolidays: getOrCreateMonthConfig(year, month).weeklyHolidays,
              rosterEntry,
              shiftById,
            })
          : null;

      if (!canManageAttendance) {
        // Overtime-only user: keep existing attendance status, punch times & comp-off credit intact
        if (existingRow) {
          status = existingRow.status;
          inTime = existingRow.inTime || '';
          outTime = existingRow.outTime || '';
          compOffDays = Number(existingRow.compOffDays) || 0;
        } else {
          if ((status !== 'P' && status !== 'W') || inTime || outTime || compOffDays > 0) {
            res.status(403).json({
              error: msg('হাজিরার স্ট্যাটাস, পাঞ্চ টাইম বা কম্প-অফ পরিবর্তনের অনুমতি আপনার রোলে নেই।', 'Your role cannot modify attendance status, punch times, or comp-off credits.'),
            });
            return;
          }
          // Force authoritative roster day type when creating an OT-only cell
          status = resolvedDayRoster?.isWeeklyOff ? 'W' : 'P';
          inTime = '';
          outTime = '';
          compOffDays = 0;
        }
      }

      if (status !== 'W' && status !== 'G') {
        compOffDays = 0;
      } else if (compOffDays > 0) {
        // Prevent double-counting: Comp-Off credit replaces OT pay for this duty day
        regularOtHours = 0;
        holidayOtHours = 0;
      }

      let lateMinutes = 0;
      if (status === 'A') {
        inTime = '';
        outTime = '';
        lateMinutes = 0;
        regularOtHours = 0;
        holidayOtHours = 0;
        compOffDays = 0;
      } else if (resolvedDayRoster) {
        if (resolvedDayRoster.isWeeklyOff && rosterEntry?.isWeeklyOff) {
          isRosterWeeklyOff = true;
        }
        const effectiveShift =
          resolvedDayRoster.shift ||
          ((status === 'P' || status === 'H') && emp.defaultShiftId != null
            ? shiftById.get(emp.defaultShiftId) || null
            : null);
        const metrics = calculateAttendanceTimeMetrics({
          status,
          inTime,
          outTime,
          shift: effectiveShift,
        });
        lateMinutes = metrics.lateMinutes;
      }

      db.prepare(
        `INSERT INTO attendance (
           monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
           status = excluded.status,
           regularOtHours = excluded.regularOtHours,
           holidayOtHours = excluded.holidayOtHours,
           inTime = excluded.inTime,
           outTime = excluded.outTime,
           lateMinutes = excluded.lateMinutes,
           compOffDays = excluded.compOffDays`
      ).run(monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays);

      syncAttendanceCompOffCredit({
        monthKey,
        employeeId,
        day,
        status,
        compOffDays,
        isRosterWeeklyOff,
        grantedBy: req.authUser?.username || '',
      });

      if (Number.isInteger(year) && Number.isInteger(month)) {
        const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));
        const hasNightShift =
          (emp.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
          roster.some((r) => r.shiftId != null && nightShiftIds.has(r.shiftId));
        if (hasNightShift) {
          syncRosterToAttendanceAndNightAllowance(year, month, {
            syncHolidays: false,
            syncNightAllowance: true,
            employeeIds: [employeeId],
          });
        }
      }

      refreshMonthHashIfUnlocked(monthKey);
      res.json({
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({error: toSafeClientError(err, msg('হাজিরা সংরক্ষণ করা যায়নি।', 'Failed to save attendance.'))});
    }
  });

  app.put('/api/attendance/bulk-time-sheet', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.body.monthKey, 10);
      const day = Number(req.body.day);
      const entries = req.body.entries as Array<{
        employeeId?: unknown;
        status?: unknown;
        inTime?: unknown;
        outTime?: unknown;
        regularOtHours?: unknown;
        holidayOtHours?: unknown;
      }>;

      if (!isValidMonthKey(monthKey) || !Number.isInteger(day) || day < 1 || day > 31) {
        res.status(400).json({error: msg('সঠিক মাস ও তারিখ নির্বাচন করুন।', 'Select a valid month and day.')});
        return;
      }
      if (!Array.isArray(entries) || entries.length === 0 || entries.length > 10000) {
        res.status(400).json({error: msg('সংরক্ষণের জন্য বৈধ ইন-আউট শীট এন্ট্রি প্রদান করুন।', 'Provide valid in-out time sheet entries to save.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const [yStr, mStr] = monthKey.split('-');
      const year = Number(yStr);
      const month = Number(mStr);
      if (!Number.isInteger(year) || !Number.isInteger(month)) {
        res.status(400).json({error: msg('অবৈধ মাস কী।', 'Invalid month key.')});
        return;
      }

      const cfg = getOrCreateMonthConfig(year, month);
      const allEmps = listEmployees();
      const empById = new Map<string, Employee>();
      allEmps.forEach((e) => empById.set(e.employeeId, e));

      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      shifts.forEach((s) => shiftById.set(s.id, s));
      const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));

      const monthRoster = getMonthRosterEntries(monthKey);
      const rosterByEmp = new Map<string, RosterEntry>();
      monthRoster.forEach((r) => {
        if (r.day === day) rosterByEmp.set(r.employeeId, r);
      });

      const sanitizedRows: Array<{
        employeeId: string;
        status: AttendanceStatus;
        inTime: string;
        outTime: string;
        lateMinutes: number;
        regularOtHours: number;
        holidayOtHours: number;
      }> = [];

      for (const raw of entries) {
        const employeeId = sanitizeString(raw.employeeId, 40);
        const emp = empById.get(employeeId);
        if (!emp) {
          res.status(400).json({error: msg(`অজানা শ্রমিক আইডি: ${employeeId || '(খালি)'}`, `Unknown employee ID: ${employeeId || '(empty)'}`)});
          return;
        }
        if (!assertDepartmentAccess(req, res, emp.department)) return;
        const status = raw.status as AttendanceStatus;
        if (!VALID_ATTENDANCE_STATUSES.has(status)) {
          res.status(400).json({error: msg(`${employeeId} এর জন্য অবৈধ হাজিরা স্ট্যাটাস।`, `Invalid attendance status for ${employeeId}.`)});
          return;
        }

        let inTime = sanitizeOptionalTimeHHMM(raw.inTime, msg(`${employeeId} ইন টাইম`, `${employeeId} IN time`));
        let outTime = sanitizeOptionalTimeHHMM(raw.outTime, msg(`${employeeId} আউট টাইম`, `${employeeId} OUT time`));
        let regularOtHours = assertHoursRange(raw.regularOtHours ?? 0, `${employeeId} Regular OT`);
        let holidayOtHours = assertHoursRange(raw.holidayOtHours ?? 0, `${employeeId} Holiday OT`);
        let lateMinutes = 0;

        if (status === 'A') {
          inTime = '';
          outTime = '';
          lateMinutes = 0;
          regularOtHours = 0;
          holidayOtHours = 0;
        } else {
          const resolved = resolveEmployeeDayRoster({
            year,
            month,
            day,
            employee: emp,
            monthWeeklyHolidays: cfg.weeklyHolidays,
            rosterEntry: rosterByEmp.get(employeeId),
            shiftById,
          });
          const effectiveShift =
            resolved.shift ||
            ((status === 'P' || status === 'H') && emp.defaultShiftId != null
              ? shiftById.get(emp.defaultShiftId) || null
              : null);
          const metrics = calculateAttendanceTimeMetrics({
            status,
            inTime,
            outTime,
            shift: effectiveShift,
          });
          lateMinutes = metrics.lateMinutes;
        }

        sanitizedRows.push({
          employeeId,
          status,
          inTime,
          outTime,
          lateMinutes,
          regularOtHours,
          holidayOtHours,
        });
      }

      const existingCompOffStmt = db.prepare(
        'SELECT COALESCE(compOffDays, 0) as compOffDays FROM attendance WHERE monthKey = ? AND employeeId = ? AND day = ?'
      );
      const upsertStmt = db.prepare(
        `INSERT INTO attendance (
           monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
           status = excluded.status,
           regularOtHours = excluded.regularOtHours,
           holidayOtHours = excluded.holidayOtHours,
           inTime = excluded.inTime,
           outTime = excluded.outTime,
           lateMinutes = excluded.lateMinutes,
           compOffDays = CASE
             WHEN excluded.status IN ('W', 'G') THEN attendance.compOffDays
             ELSE 0
           END`
      );

      db.exec('BEGIN');
      try {
        for (const row of sanitizedRows) {
          const prev = existingCompOffStmt.get(monthKey, row.employeeId, day) as
            | {compOffDays: number}
            | undefined;
          const prevCompOff = Number(prev?.compOffDays) || 0;
          const preserveCompOff = (row.status === 'W' || row.status === 'G') && prevCompOff > 0;
          const effectiveRegOt = preserveCompOff ? 0 : row.regularOtHours;
          const effectiveHolOt = preserveCompOff ? 0 : row.holidayOtHours;

          upsertStmt.run(
            monthKey,
            row.employeeId,
            day,
            row.status,
            effectiveRegOt,
            effectiveHolOt,
            row.inTime,
            row.outTime,
            row.lateMinutes
          );
          if (!preserveCompOff) {
            syncAttendanceCompOffCredit({
              monthKey,
              employeeId: row.employeeId,
              day,
              status: row.status,
              compOffDays: 0,
            });
          }
        }

        if (nightShiftIds.size > 0) {
          const nightRosterEmpIds = new Set<string>();
          for (const r of monthRoster) {
            if (r.shiftId != null && nightShiftIds.has(r.shiftId)) {
              nightRosterEmpIds.add(r.employeeId);
            }
          }
          const affectedNightIds = sanitizedRows
            .map((r) => r.employeeId)
            .filter((eid) => {
              const emp = empById.get(eid);
              return (
                (emp?.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
                nightRosterEmpIds.has(eid)
              );
            });
          if (affectedNightIds.length > 0) {
            syncRosterToAttendanceAndNightAllowance(year, month, {
              syncHolidays: false,
              syncNightAllowance: true,
              employeeIds: affectedNightIds,
            });
          }
        }

        addAuditLog(
          monthKey,
          'DAILY_TIME_SHEET_UPDATE',
          msg(
            `${monthKey}-${String(day).padStart(2, '0')} তারিখের ${sanitizedRows.length} জন কর্মীর ইন-আউট টাইম শীট আপডেট করা হয়েছে`,
            `Updated daily in-out time sheet for ${sanitizedRows.length} employees on ${monthKey}-${String(day).padStart(2, '0')}`
          ),
          req.authUser?.username || ''
        );
        refreshMonthHashIfUnlocked(monthKey);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({
        updatedCount: sanitizedRows.length,
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({
        error: toSafeClientError(err, msg('দৈনিক ইন-আউট শীট সংরক্ষণ করা যায়নি।', 'Failed to save daily in-out sheet.')),
      });
    }
  });

  app.put('/api/attendance/bulk-cells', (req: AuthenticatedRequest, res) => {
    try {
      const conflictMode =
        req.body?.conflictMode === 'skip_existing' ? 'skip_existing' : 'overwrite';
      const deferHashRefresh = req.body?.deferHashRefresh === true;
      const summaryUpdatedTotal = Number.isFinite(Number(req.body?.summaryUpdatedTotal))
        ? Math.max(0, Math.floor(Number(req.body.summaryUpdatedTotal)))
        : null;
      const summarySkippedTotal = Number.isFinite(Number(req.body?.summarySkippedTotal))
        ? Math.max(0, Math.floor(Number(req.body.summarySkippedTotal)))
        : null;
      const items = req.body.items as Array<{
        date?: unknown;
        monthKey?: unknown;
        day?: unknown;
        employeeId?: unknown;
        status?: unknown;
        inTime?: unknown;
        outTime?: unknown;
        regularOtHours?: unknown;
        holidayOtHours?: unknown;
      }>;

      if (!Array.isArray(items) || items.length === 0 || items.length > 20000) {
        res.status(400).json({
          error: msg(
            'ইমপোর্ট করার জন্য বৈধ হাজিরা সারি প্রদান করুন (সর্বোচ্চ ২০,০০০টি)।',
            'Provide valid attendance rows to import (maximum 20,000 rows).'
          ),
        });
        return;
      }

      const allEmps = listEmployees();
      const empById = new Map<string, Employee>();
      allEmps.forEach((e) => empById.set(e.employeeId, e));

      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      shifts.forEach((s) => shiftById.set(s.id, s));
      const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));

      const monthConfigCache = new Map<string, ReturnType<typeof getOrCreateMonthConfig>>();
      const monthRosterCache = new Map<string, Map<string, RosterEntry>>();
      const touchedMonths = new Set<string>();
      const touchedNightEmployeesByMonth = new Map<string, Set<string>>();

      const sanitizedRows: Array<{
        monthKey: string;
        year: number;
        month: number;
        day: number;
        employeeId: string;
        status: AttendanceStatus;
        inTime: string;
        outTime: string;
        lateMinutes: number;
        regularOtHours: number;
        holidayOtHours: number;
      }> = [];

      for (const raw of items) {
        const employeeId = sanitizeString(raw.employeeId, 40);
        const emp = empById.get(employeeId);
        if (!emp) {
          res.status(400).json({error: msg(`অজানা শ্রমিক আইডি: ${employeeId || '(খালি)'}`, `Unknown employee ID: ${employeeId || '(empty)'}`)});
          return;
        }
        if (!assertDepartmentAccess(req, res, emp.department)) return;

        let monthKey = sanitizeString(raw.monthKey, 10);
        let day = Number(raw.day);
        const dateStr = sanitizeString(raw.date, 20);
        if (dateStr) {
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
          if (!m) {
            res.status(400).json({error: msg(`${employeeId} এর জন্য অবৈধ তারিখ ফরম্যাট: ${dateStr}`, `Invalid date format for ${employeeId}: ${dateStr}`)});
            return;
          }
          monthKey = `${m[1]}-${m[2]}`;
          day = Number(m[3]);
        }

        const mkMatch = /^(\d{4})-(\d{2})$/.exec(monthKey);
        if (!mkMatch || !isValidMonthKey(monthKey) || !Number.isInteger(day) || day < 1 || day > 31) {
          res.status(400).json({
            error: msg(`${employeeId} এর জন্য সঠিক মাস ও তারিখ (১-৩১) আবশ্যক।`, `Valid month and day (1-31) required for ${employeeId}.`),
          });
          return;
        }
        const year = Number(mkMatch[1]);
        const month = Number(mkMatch[2]);
        const maxDays = getDaysInMonth(year, month);
        if (day > maxDays) {
          res.status(400).json({error: msg(`${monthKey} মাসে ${day} তারিখ নেই।`, `Day ${day} does not exist in ${monthKey}.`)});
          return;
        }

        if (!touchedMonths.has(monthKey)) {
          const lockCheck = checkMonthUnlocked(monthKey);
          if (!lockCheck.ok) {
            res.status(423).json({error: `${monthKey}: ${lockCheck.message}`});
            return;
          }
          touchedMonths.add(monthKey);
        }

        const status = raw.status as AttendanceStatus;
        if (!VALID_ATTENDANCE_STATUSES.has(status)) {
          res.status(400).json({
            error: msg(
              `${employeeId} (${monthKey}-${String(day).padStart(2, '0')}): অবৈধ স্ট্যাটাস।`,
              `${employeeId} (${monthKey}-${String(day).padStart(2, '0')}): Invalid attendance status.`
            ),
          });
          return;
        }

        let inTime = sanitizeOptionalTimeHHMM(raw.inTime, msg(`${employeeId} ইন টাইম`, `${employeeId} IN time`));
        let outTime = sanitizeOptionalTimeHHMM(raw.outTime, msg(`${employeeId} আউট টাইম`, `${employeeId} OUT time`));
        const hasExplicitReg =
          raw.regularOtHours !== undefined &&
          raw.regularOtHours !== null &&
          String(raw.regularOtHours).trim() !== '';
        const hasExplicitHol =
          raw.holidayOtHours !== undefined &&
          raw.holidayOtHours !== null &&
          String(raw.holidayOtHours).trim() !== '';

        let regularOtHours = hasExplicitReg
          ? assertHoursRange(raw.regularOtHours, `${employeeId} Regular OT`)
          : 0;
        let holidayOtHours = hasExplicitHol
          ? assertHoursRange(raw.holidayOtHours, `${employeeId} Holiday OT`)
          : 0;
        let lateMinutes = 0;

        if (status === 'A') {
          inTime = '';
          outTime = '';
          lateMinutes = 0;
          regularOtHours = 0;
          holidayOtHours = 0;
        } else {
          let cfg = monthConfigCache.get(monthKey);
          if (!cfg) {
            cfg = getOrCreateMonthConfig(year, month);
            monthConfigCache.set(monthKey, cfg);
          }
          let rosterByKey = monthRosterCache.get(monthKey);
          if (!rosterByKey) {
            rosterByKey = new Map<string, RosterEntry>();
            for (const r of getMonthRosterEntries(monthKey)) {
              rosterByKey.set(`${r.employeeId}__${r.day}`, r);
            }
            monthRosterCache.set(monthKey, rosterByKey);
          }
          const resolved = resolveEmployeeDayRoster({
            year,
            month,
            day,
            employee: emp,
            monthWeeklyHolidays: cfg.weeklyHolidays,
            rosterEntry: rosterByKey.get(`${employeeId}__${day}`),
            shiftById,
          });
          const effectiveShift =
            resolved.shift ||
            ((status === 'P' || status === 'H') && emp.defaultShiftId != null
              ? shiftById.get(emp.defaultShiftId) || null
              : null);
          const metrics = calculateAttendanceTimeMetrics({
            status,
            inTime,
            outTime,
            shift: effectiveShift,
          });
          lateMinutes = metrics.lateMinutes;
          if (inTime && outTime) {
            if (!hasExplicitReg) regularOtHours = metrics.regularOtHours;
            if (!hasExplicitHol) holidayOtHours = metrics.holidayOtHours;
          }
        }

        if (nightShiftIds.size > 0) {
          const rosterByKey = monthRosterCache.get(monthKey);
          const rosterEntry = rosterByKey?.get(`${employeeId}__${day}`);
          const isNight =
            (emp.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
            (rosterEntry?.shiftId != null && nightShiftIds.has(rosterEntry.shiftId));
          if (isNight) {
            let set = touchedNightEmployeesByMonth.get(monthKey);
            if (!set) {
              set = new Set<string>();
              touchedNightEmployeesByMonth.set(monthKey, set);
            }
            set.add(employeeId);
          }
        }

        sanitizedRows.push({
          monthKey,
          year,
          month,
          day,
          employeeId,
          status,
          inTime,
          outTime,
          lateMinutes,
          regularOtHours,
          holidayOtHours,
        });
      }

      const existingCompOffStmt = db.prepare(
        'SELECT COALESCE(compOffDays, 0) as compOffDays FROM attendance WHERE monthKey = ? AND employeeId = ? AND day = ?'
      );
      const upsertStmt = db.prepare(
        conflictMode === 'skip_existing'
          ? `INSERT INTO attendance (
               monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
             ON CONFLICT(monthKey, employeeId, day) DO NOTHING`
          : `INSERT INTO attendance (
               monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
             ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
               status = excluded.status,
               regularOtHours = excluded.regularOtHours,
               holidayOtHours = excluded.holidayOtHours,
               inTime = excluded.inTime,
               outTime = excluded.outTime,
               lateMinutes = excluded.lateMinutes,
               compOffDays = CASE
                 WHEN excluded.status IN ('W', 'G') THEN attendance.compOffDays
                 ELSE 0
               END`
      );

      let updatedCount = 0;
      let skippedCount = 0;
      const updatedByMonth = new Map<string, number>();
      const skippedByMonth = new Map<string, number>();

      db.exec('BEGIN');
      try {
        for (const row of sanitizedRows) {
          const prev =
            conflictMode !== 'skip_existing'
              ? (existingCompOffStmt.get(row.monthKey, row.employeeId, row.day) as
                  | {compOffDays: number}
                  | undefined)
              : undefined;
          const prevCompOff = Number(prev?.compOffDays) || 0;
          const preserveCompOff =
            conflictMode !== 'skip_existing' &&
            (row.status === 'W' || row.status === 'G') &&
            prevCompOff > 0;
          const effectiveRegOt = preserveCompOff ? 0 : row.regularOtHours;
          const effectiveHolOt = preserveCompOff ? 0 : row.holidayOtHours;

          const result = upsertStmt.run(
            row.monthKey,
            row.employeeId,
            row.day,
            row.status,
            effectiveRegOt,
            effectiveHolOt,
            row.inTime,
            row.outTime,
            row.lateMinutes
          );
          const changed = Number(result.changes || 0);
          if (changed > 0) {
            updatedCount += 1;
            updatedByMonth.set(row.monthKey, (updatedByMonth.get(row.monthKey) || 0) + 1);
            if (conflictMode !== 'skip_existing' && !preserveCompOff) {
              syncAttendanceCompOffCredit({
                monthKey: row.monthKey,
                employeeId: row.employeeId,
                day: row.day,
                status: row.status,
                compOffDays: 0,
              });
            }
          } else {
            skippedCount += 1;
            skippedByMonth.set(row.monthKey, (skippedByMonth.get(row.monthKey) || 0) + 1);
          }
        }

        for (const mk of touchedMonths) {
          const [yStr, mStr] = mk.split('-');
          const year = Number(yStr);
          const month = Number(mStr);
          const nightSet = touchedNightEmployeesByMonth.get(mk);
          if (nightSet && nightSet.size > 0) {
            syncRosterToAttendanceAndNightAllowance(year, month, {
              syncHolidays: false,
              syncNightAllowance: true,
              employeeIds: Array.from(nightSet),
            });
          }
          if (!deferHashRefresh) {
            const mkUpdated = summaryUpdatedTotal ?? (updatedByMonth.get(mk) || 0);
            const mkSkipped = summarySkippedTotal ?? (skippedByMonth.get(mk) || 0);
            addAuditLog(
              mk,
              'EXCEL_ATTENDANCE_IMPORT',
              mkSkipped > 0
                ? msg(
                    `${mk} মাসে Excel/CSV থেকে ${mkUpdated}টি হাজিরা সংরক্ষণ ও ${mkSkipped}টি বিদ্যমান এন্ট্রি অপরিবর্তিত রাখা হয়েছে`,
                    `Imported ${mkUpdated} attendance rows from Excel/CSV for ${mk} (${mkSkipped} existing kept)`
                  )
                : msg(
                    `${mk} মাসে Excel/CSV থেকে ${mkUpdated}টি হাজিরা এন্ট্রি ইমপোর্ট করা হয়েছে`,
                    `Imported ${mkUpdated} attendance entries from Excel/CSV for ${mk}`
                  ),
              req.authUser?.username || ''
            );
            refreshMonthHashIfUnlocked(mk);
          }
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({
        updatedCount,
        skippedCount,
        conflictMode,
        touchedMonths: Array.from(touchedMonths),
      });
    } catch (err) {
      res.status(400).json({
        error: toSafeClientError(err, msg('Excel/CSV হাজিরা ইমপোর্ট সংরক্ষণ করা যায়নি।', 'Failed to save Excel/CSV attendance import.')),
      });
    }
  });

  app.put('/api/attendance/bulk-day', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.body.monthKey, 10);
      const day = Number(req.body.day);
      const status = req.body.status as AttendanceStatus;
      const employeeIds = Array.isArray(req.body.employeeIds)
        ? req.body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
        : [];

      if (!isValidMonthKey(monthKey) || !Number.isInteger(day) || day < 1 || day > 31 || !VALID_ATTENDANCE_STATUSES.has(status)) {
        res.status(400).json({error: msg('অবৈধ তারিখ বা হাজিরা স্ট্যাটাস।', 'Invalid date or attendance status.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const allEmps = listEmployees();
      const empById = new Map<string, Employee>();
      allEmps.forEach((e) => empById.set(e.employeeId, e));

      if (employeeIds.length > 0) {
        for (const eid of employeeIds) {
          const emp = empById.get(eid);
          if (!emp) {
            res.status(404).json({error: msg(`কর্মী খুঁজে পাওয়া যায়নি: ${eid}`, `Employee not found: ${eid}`)});
            return;
          }
          if (!assertDepartmentAccess(req, res, emp.department)) return;
        }
      }

      const targets: string[] =
        Array.isArray(employeeIds) && employeeIds.length > 0
          ? employeeIds.map((id) => String(id).trim()).filter(Boolean)
          : filterEmployeesForUser(req.authUser, allEmps)
              .filter((e) => e.status === 'Active')
              .map((e) => e.employeeId);

      const rawBulkCompOff = req.body.compOffDays;
      const bulkCompOffDays =
        (status === 'W' || status === 'G') && (rawBulkCompOff === 0.5 || rawBulkCompOff === '0.5')
          ? 0.5
          : (status === 'W' || status === 'G') && (rawBulkCompOff === 1 || rawBulkCompOff === '1')
            ? 1
            : 0;
      const rosterForMonth =
        bulkCompOffDays > 0 ? getMonthRosterEntries(monthKey) : [];
      const rosterByEmpDay = new Map<string, RosterEntry>();
      for (const r of rosterForMonth) {
        rosterByEmpDay.set(`${r.employeeId}__${r.day}`, r);
      }

      const stmt =
        status === 'A'
          ? db.prepare(
              `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
               VALUES (?, ?, ?, ?, 0, 0, '', '', 0, 0)
               ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
                 status = excluded.status,
                 regularOtHours = 0,
                 holidayOtHours = 0,
                 inTime = '',
                 outTime = '',
                 lateMinutes = 0,
                 compOffDays = 0`
            )
          : bulkCompOffDays > 0
            ? db.prepare(
                `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
                 VALUES (?, ?, ?, ?, 0, 0, '', '', 0, ?)
                 ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
                   status = excluded.status,
                   regularOtHours = 0,
                   holidayOtHours = 0,
                   compOffDays = excluded.compOffDays`
              )
            : db.prepare(
                `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays)
                 VALUES (?, ?, ?, ?, 0, 0, '', '', 0, 0)
                 ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
                   status = excluded.status,
                   compOffDays = 0`
              );

      db.exec('BEGIN');
      try {
        for (const empId of targets) {
          if (bulkCompOffDays > 0) {
            stmt.run(monthKey, empId, day, status, bulkCompOffDays);
            const rosterHit = rosterByEmpDay.get(`${empId}__${day}`);
            syncAttendanceCompOffCredit({
              monthKey,
              employeeId: empId,
              day,
              status,
              compOffDays: bulkCompOffDays,
              isRosterWeeklyOff: Boolean(rosterHit?.isWeeklyOff),
              grantedBy: req.authUser?.username || '',
            });
          } else {
            stmt.run(monthKey, empId, day, status);
            syncAttendanceCompOffCredit({monthKey, employeeId: empId, day, status, compOffDays: 0});
          }
        }
        const [yStr, mStr] = monthKey.split('-');
        const year = Number(yStr);
        const month = Number(mStr);
        if (Number.isInteger(year) && Number.isInteger(month)) {
          const shifts = listShifts();
          const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));
          if (nightShiftIds.size > 0) {
            const roster = getMonthRosterEntries(monthKey);
            const nightRosterEmpIds = new Set<string>();
            for (const r of roster) {
              if (r.shiftId != null && nightShiftIds.has(r.shiftId)) {
                nightRosterEmpIds.add(r.employeeId);
              }
            }
            const nightTargetIds = targets.filter((eid) => {
              const emp = empById.get(eid);
              return (
                (emp?.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
                nightRosterEmpIds.has(eid)
              );
            });
            if (nightTargetIds.length > 0) {
              syncRosterToAttendanceAndNightAllowance(year, month, {
                syncHolidays: false,
                syncNightAllowance: true,
                employeeIds: nightTargetIds,
              });
            }
          }
        }
        refreshMonthHashIfUnlocked(monthKey);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({error: toSafeClientError(err, msg('বাল্ক হাজিরা আপডেট করা যায়নি।', 'Failed to update bulk attendance.'))});
    }
  });

  app.put('/api/attendance/bulk-employee', (req: AuthenticatedRequest, res) => {
    try {
      const year = Number(req.body.year);
      const month = Number(req.body.month);
      const employeeId = sanitizeString(req.body.employeeId, 40);
      const status = req.body.status as AttendanceStatus;
      const includeHolidays = Boolean(req.body.includeHolidays);

      if (!Number.isInteger(year) || !Number.isInteger(month) || !employeeId || !VALID_ATTENDANCE_STATUSES.has(status)) {
        res.status(400).json({error: msg('অবৈধ তথ্য।', 'Invalid request payload.')});
        return;
      }
      const monthKey = getMonthKey(year, month);
      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const cfg = getOrCreateMonthConfig(year, month);
      const totalDays = getDaysInMonth(year, month);
      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      shifts.forEach((s) => shiftById.set(s.id, s));
      const empRoster = getEmployeeMonthRosterEntries(monthKey, employeeId);
      const rosterByDay = new Map<number, RosterEntry>();
      empRoster.forEach((r) => rosterByDay.set(r.day, r));

      const stmt =
        status === 'A'
          ? db.prepare(
              `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes)
               VALUES (?, ?, ?, ?, 0, 0, '', '', 0)
               ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
                 status = excluded.status,
                 regularOtHours = 0,
                 holidayOtHours = 0,
                 inTime = '',
                 outTime = '',
                 lateMinutes = 0`
            )
          : db.prepare(
              `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes)
               VALUES (?, ?, ?, ?, 0, 0, '', '', 0)
               ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET status = excluded.status`
            );

      db.exec('BEGIN');
      try {
        for (let d = 1; d <= totalDays; d++) {
          const resolved = resolveEmployeeDayRoster({
            year,
            month,
            day: d,
            employee: emp,
            monthWeeklyHolidays: cfg.weeklyHolidays,
            rosterEntry: rosterByDay.get(d),
            shiftById,
          });
          const nextStatus = resolved.isWeeklyOff && !includeHolidays ? 'W' : status;
          stmt.run(monthKey, employeeId, d, nextStatus);
          if (nextStatus !== 'W' && nextStatus !== 'G') {
            db.prepare('UPDATE attendance SET compOffDays = 0 WHERE monthKey = ? AND employeeId = ? AND day = ?').run(monthKey, employeeId, d);
            syncAttendanceCompOffCredit({monthKey, employeeId, day: d, status: nextStatus, compOffDays: 0});
          }
        }
        const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));
        const hasNightShift =
          (emp.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
          empRoster.some((r) => r.shiftId != null && nightShiftIds.has(r.shiftId));
        if (hasNightShift) {
          syncRosterToAttendanceAndNightAllowance(year, month, {
            syncHolidays: false,
            syncNightAllowance: true,
            employeeIds: [employeeId],
          });
        }
        refreshMonthHashIfUnlocked(monthKey);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({error: toSafeClientError(err, msg('হাজিরা আপডেট করা যায়নি।', 'Failed to update attendance.'))});
    }
  });

  // 3E. Clear Future Attendance (Purges advance attendance records from tomorrow onward)
  app.post('/api/attendance/clear-future', (req: AuthenticatedRequest, res) => {
    try {
      const {year, month} = req.body as {year?: number; month?: number};
      const now = new Date();
      const y = Number(year) || now.getFullYear();
      const m = Number(month) || now.getMonth() + 1;
      const monthKey = getMonthKey(y, m);
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('অবৈধ মাস বা বছর।', 'Invalid month or year.')});
        return;
      }

      const unlockCheck = checkMonthUnlocked(monthKey);
      if (!unlockCheck.ok) {
        res.status(423).json({error: unlockCheck.message});
        return;
      }

      let fromDay = 1;
      if (y === now.getFullYear() && m === now.getMonth() + 1) {
        fromDay = now.getDate() + 1;
      } else if (y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1)) {
        res.status(400).json({
          error: msg(
            'অতীতের সমাপ্ত মাসের ক্ষেত্রে ভবিষ্যতের হাজিরা প্রযোজ্য নয়।',
            'Clearing future attendance is not applicable to past months.'
          ),
        });
        return;
      }

      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts
        ? filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId)
        : undefined;

      const {deletedCount} = clearFutureAttendance(monthKey, fromDay, allowedEmpIds);
      res.json({
        success: true,
        deletedCount,
        fromDay,
        message: msg(
          `${fromDay} তারিখ থেকে পরবর্তী সকল অগ্রিম হাজিরা রেকর্ড সফলভাবে মুছে ফেলা হয়েছে (${deletedCount} টি)।`,
          `Cleared ${deletedCount} advance attendance records from day ${fromDay} onward.`
        ),
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      });
    } catch (err) {
      console.error('Clear future attendance error:', err);
      res.status(500).json({error: msg('ভবিষ্যতের হাজিরা মুছতে সমস্যা হয়েছে।', 'Failed to clear future attendance.')});
    }
  });

  // 5b. Biometric Punch Machine (ZKTeco / CSV / Excel) Import Endpoint
  app.post('/api/attendance/import-punch', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.body.monthKey, 10);
      const conflictPolicy =
        req.body.conflictPolicy === 'fill_missing' ? 'fill_missing' : 'overwrite';
      const deferHashRefresh = req.body?.deferHashRefresh === true;
      const compactResponse = req.body?.compactResponse === true || deferHashRefresh;
      const summaryUpdatedTotal = Number.isFinite(Number(req.body?.summaryUpdatedTotal))
        ? Math.max(0, Math.floor(Number(req.body.summaryUpdatedTotal)))
        : null;
      const summarySkippedTotal = Number.isFinite(Number(req.body?.summarySkippedTotal))
        ? Math.max(0, Math.floor(Number(req.body.summarySkippedTotal)))
        : null;
      const summaries = req.body.summaries as Array<{
        employeeId?: unknown;
        date?: unknown;
        inTime?: unknown;
        outTime?: unknown;
      }>;

      if (!isValidMonthKey(monthKey) || !Array.isArray(summaries) || summaries.length === 0) {
        res.status(400).json({error: msg('সঠিক মাস ও পাঞ্চ সামারি ডাটা প্রদান করুন।', 'Provide a valid month and punch summary data.')});
        return;
      }
      if (summaries.length > 20000) {
        res.status(400).json({error: msg('একবারে সর্বোচ্চ ২০,০০০টি পাঞ্চ রেকর্ড ইমপোর্ট করা যাবে।', 'Maximum 20,000 punch summary records per import.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('অবৈধ মাস কী।', 'Invalid month key.')});
        return;
      }
      const [yStr, mStr] = monthKey.split('-');
      const year = Number(yStr);
      const month = Number(mStr);

      const cfg = getOrCreateMonthConfig(year, month);
      const totalDays = getDaysInMonth(year, month);
      const allEmps = listEmployees();
      const empMap = new Map<string, Employee>();
      allEmps.forEach((e) => empMap.set(e.employeeId, e));

      for (const s of summaries) {
        const empId = sanitizeString(s.employeeId, 40);
        const emp = empMap.get(empId);
        if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
      }

      const shifts = listShifts();
      const shiftById = new Map<number, ShiftDefinition>();
      shifts.forEach((s) => shiftById.set(s.id, s));
      const nightShiftIds = new Set(shifts.filter((s) => s.isNightShift).map((s) => s.id));

      const monthRoster = getMonthRosterEntries(monthKey);
      const rosterByEmpDay = new Map<string, RosterEntry>();
      const nightRosterEmpIds = new Set<string>();
      monthRoster.forEach((r) => {
        rosterByEmpDay.set(`${r.employeeId}_${r.day}`, r);
        if (r.shiftId != null && nightShiftIds.has(r.shiftId)) {
          nightRosterEmpIds.add(r.employeeId);
        }
      });

      const existingRows = db
        .prepare('SELECT employeeId, day, status, inTime, outTime FROM attendance WHERE monthKey = ?')
        .all(monthKey) as Array<{
        employeeId: string;
        day: number;
        status: AttendanceStatus;
        inTime: string;
        outTime: string;
      }>;
      const existingByEmpDay = new Map<string, (typeof existingRows)[number]>();
      for (const row of existingRows) {
        existingByEmpDay.set(`${row.employeeId}_${row.day}`, row);
      }

      const upsertStmt = db.prepare(
        `INSERT INTO attendance (
           monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes, compOffDays
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
           status = excluded.status,
           regularOtHours = excluded.regularOtHours,
           holidayOtHours = excluded.holidayOtHours,
           inTime = excluded.inTime,
           outTime = excluded.outTime,
           lateMinutes = excluded.lateMinutes,
           compOffDays = 0`
      );

      let updatedCount = 0;
      let skippedCount = 0;
      const affectedEmps = new Set<string>();

      db.exec('BEGIN');
      try {
        for (const s of summaries) {
          const employeeId = sanitizeString(s.employeeId, 40);
          const rawDate = sanitizeString(s.date, 20);
          const emp = empMap.get(employeeId);
          if (!emp) continue;

          const dateParsed = parseStrictYmd(rawDate);
          if (!dateParsed) continue;
          if (dateParsed.year !== year || dateParsed.month !== month) continue; // skip out of month
          const day = dateParsed.day;
          if (day < 1 || day > totalDays) continue;

          const inTime = sanitizeOptionalTimeHHMM(s.inTime, 'IN time');
          const outTime = sanitizeOptionalTimeHHMM(s.outTime, 'OUT time');
          if (!inTime && !outTime) continue;

          const existing = existingByEmpDay.get(`${employeeId}_${day}`);
          if (
            conflictPolicy === 'fill_missing' &&
            existing &&
            (Boolean(existing.inTime) ||
              Boolean(existing.outTime) ||
              existing.status === 'P' ||
              existing.status === 'H')
          ) {
            skippedCount++;
            continue;
          }

          const resolved = resolveEmployeeDayRoster({
            year,
            month,
            day,
            employee: emp,
            monthWeeklyHolidays: cfg.weeklyHolidays,
            rosterEntry: rosterByEmpDay.get(`${employeeId}_${day}`),
            shiftById,
          });

          // Preserve Government Holiday (G) or Weekly Off (W) so Holiday OT is computed accurately
          const status: AttendanceStatus =
            existing?.status === 'G'
              ? 'G'
              : resolved.isWeeklyOff
                ? 'W'
                : 'P';

          const metrics = calculateAttendanceTimeMetrics({
            status,
            inTime,
            outTime,
            shift: resolved.shift,
          });

          upsertStmt.run(
            monthKey,
            employeeId,
            day,
            status,
            metrics.regularOtHours,
            metrics.holidayOtHours,
            inTime,
            outTime,
            metrics.lateMinutes
          );
          syncAttendanceCompOffCredit({
            monthKey,
            employeeId,
            day,
            status,
            compOffDays: 0,
          });

          updatedCount++;
          affectedEmps.add(employeeId);
        }

        if (nightShiftIds.size > 0 && affectedEmps.size > 0) {
          const nightTargetIds = Array.from(affectedEmps).filter((eid) => {
            const emp = empMap.get(eid);
            return (
              (emp?.defaultShiftId != null && nightShiftIds.has(emp.defaultShiftId)) ||
              nightRosterEmpIds.has(eid)
            );
          });
          if (nightTargetIds.length > 0) {
            syncRosterToAttendanceAndNightAllowance(year, month, {
              syncHolidays: false,
              syncNightAllowance: true,
              employeeIds: nightTargetIds,
            });
          }
        }

        if (!deferHashRefresh) {
          const logUpdated = summaryUpdatedTotal ?? updatedCount;
          const logSkipped = summarySkippedTotal ?? skippedCount;
          addAuditLog(
            monthKey,
            'BIOMETRIC_PUNCH_IMPORT',
            msg(
              `${monthKey} মাসে বায়োমেট্রিক পাঞ্চ মেশিন থেকে ${logUpdated}টি হাজিরা রেকর্ড ইমপোর্ট করা হয়েছে${logSkipped > 0 ? ` (${logSkipped}টি বিদ্যমান রেকর্ড অপরিবর্তিত)` : ''}`,
              `Imported ${logUpdated} attendance records from biometric punch machine for ${monthKey}${logSkipped > 0 ? ` (${logSkipped} existing skipped)` : ''}`
            ),
            req.authUser?.username || ''
          );
          refreshMonthHashIfUnlocked(monthKey);
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      if (compactResponse) {
        res.json({
          updatedCount,
          skippedCount,
          deferred: deferHashRefresh,
        });
        return;
      }
      res.json({
        updatedCount,
        skippedCount,
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({
        error: toSafeClientError(err, msg('পাঞ্চ ডাটা ইমপোর্ট করা যায়নি।', 'Failed to import punch data.')),
      });
    }
  });

  // Selective month cleanup endpoint
  app.delete(
    '/api/month-config/selective',
    requireReauth({freshWithinMs: REAUTH_DESTRUCTIVE_TTL_MS, consumeDestructive: true}),
    (req: AuthenticatedRequest, res) => {
      try {
        if (getAllowedDepartmentSet(req.authUser)) {
          res.status(403).json({
            error: msg(
              'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা সম্পূর্ণ মাসের ডাটা মুছে ফেলতে পারবেন না।',
              'Department-scoped users cannot clear company-wide month records.'
            ),
          });
          return;
        }
        const year = Number(req.body?.year);
        const month = Number(req.body?.month);
        const removeSummary = Boolean(req.body?.removeSummary);
        const removeAttendance = Boolean(req.body?.removeAttendance);
        const removeAdjustments = Boolean(req.body?.removeAdjustments);

        if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
          res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
          return;
        }

        if (!removeSummary && !removeAttendance && !removeAdjustments) {
          res.status(400).json({error: msg('অন্তত একটি অংশ নির্বাচন করুন।', 'Select at least one record category to clear.')});
          return;
        }

        const monthKey = getMonthKey(year, month);
        const lock = checkMonthUnlocked(monthKey);
        if (!lock.ok) {
          res.status(423).json({error: lock.message});
          return;
        }

      db.exec('BEGIN');
      try {
        if (removeSummary) {
          db.prepare('DELETE FROM month_configs WHERE monthKey = ?').run(monthKey);
        }
        if (removeAttendance) {
          db.prepare('DELETE FROM attendance WHERE monthKey = ?').run(monthKey);
          db.prepare('DELETE FROM roster_entries WHERE monthKey = ?').run(monthKey);
        }
        if (removeAdjustments) {
          rollbackMonthPayrollAdjustmentsTx(monthKey);
        }
        if (!removeSummary) {
          refreshMonthHashIfUnlocked(monthKey);
        }

        addAuditLog(
          monthKey,
          'MONTH_SELECTIVE_CLEANUP',
          msg(
            `${monthKey} মাসের রেকর্ড সিলেক্টিভলি রিসেট/মুছে ফেলা হয়েছে (Summary: ${removeSummary}, Attendance: ${removeAttendance}, Adjustments: ${removeAdjustments})`,
            `Selectively cleared records for ${monthKey} (Summary: ${removeSummary}, Attendance: ${removeAttendance}, Adjustments: ${removeAdjustments})`
          ),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      bumpDataRevision();
      res.json({success: true, monthKey});
    } catch (err) {
      res.status(400).json({
        error: toSafeClientError(err, msg('মাসের রেকর্ড মুছে ফেলা যায়নি।', 'Failed to clear month records.')),
      });
    }
  });

  app.get('/api/attendance/paged', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = getMonthKey(year, month);
      const rawPageSize = String(req.query.pageSize || '25').trim().toLowerCase();
      const pageSize: number | 'all' = rawPageSize === 'all' ? 'all' : Number(rawPageSize);
      const page = Number(req.query.page) || 1;
      const search = sanitizeString(req.query.search, 120);
      const department = sanitizeString(req.query.department, 80);
      const section = sanitizeString(req.query.section, 80);
      const designation = sanitizeString(req.query.designation, 80);
      const category = sanitizeString(req.query.category, 20);
      const shift = sanitizeString(req.query.shift, 24);
      const condition = sanitizeString(req.query.condition, 24);

      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const result = listAttendancePaged({
        monthKey,
        page,
        pageSize,
        search,
        department,
        section,
        designation,
        category,
        shift,
        condition,
        allowedDepartments,
      });

      res.json({
        employees: result.employees.map((e) => redactEmployeeByPermissions(e, empVisibility)),
        attendance: result.attendance,
        rosterEntries: result.rosterEntries,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
      });
    } catch {
      res.status(500).json({error: msg('হাজিরা ডাটা লোড করা যায়নি।', 'Failed to load attendance data.')});
    }
  });
}
