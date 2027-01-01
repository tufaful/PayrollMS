import {type Express, type Response} from 'express';
import {getAllowedDepartmentSet, type AuthenticatedRequest} from '../auth.ts';
import {
  addAuditLog,
  bulkAssignDefaultShiftAndOffDays,
  db,
  getMonthRosterEntries,
  getOrCreateMonthConfig,
  listEmployees,
  listRosterPaged,
  listShifts,
  normalizeShiftColor,
  syncRosterToAttendanceAndNightAllowance,
} from '../db.ts';
import {
  getEmployeeVisibilityForUser,
  isValidMonthKey,
  redactEmployeeByPermissions,
  sanitizeString,
} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {
  getDaysInMonth,
  getMonthKey,
  resolveEmployeeDayRoster,
  type AttendanceRecord,
  type AuthUser,
  type Employee,
  type MonthlyAdjustment,
  type RosterEntry,
  type ShiftDefinition,
} from '../../src/shared/payrollEngine.ts';

export interface ShiftsRosterRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  checkMonthUnlocked: (monthKey: string) => {ok: boolean; message?: string};
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
  filterMonthRosterForUser: (user: AuthUser | undefined, monthKey: string) => RosterEntry[];
  filterMonthAttendanceForUser: (
    user: AuthUser | undefined,
    monthKey: string
  ) => AttendanceRecord[];
  filterMonthAdjustmentsForUser: (
    user: AuthUser | undefined,
    monthKey: string
  ) => MonthlyAdjustment[];
}

function sanitizeTimeHHMM(val: unknown, fallback: string): string {
  const s = sanitizeString(val, 10);
  if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(s)) {
    const [h, m] = s.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  }
  return fallback;
}

export function registerShiftsRosterRoutes(app: Express, deps: ShiftsRosterRouteDeps): void {
  const {
    msg,
    assertNonNegativeNumber,
    assertDepartmentAccess,
    checkMonthUnlocked,
    filterEmployeesForUser,
    filterMonthRosterForUser,
    filterMonthAttendanceForUser,
    filterMonthAdjustmentsForUser,
  } = deps;

  // 2D. Custom Shifts CRUD & Roster Endpoints
  app.get('/api/shifts', (_req, res) => {
    try {
      res.json({shifts: listShifts()});
    } catch {
      res.status(500).json({error: msg('শিফট তালিকা লোড করা যায়নি।', 'Failed to load shift list.')});
    }
  });

  app.post('/api/shifts', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল শিফট তৈরি করা যাবে না।',
            'Department-scoped roles cannot create global shifts.'
          ),
        });
        return;
      }
      const body = req.body as Partial<ShiftDefinition>;
      const code = sanitizeString(body.code, 6).toUpperCase();
      const name = sanitizeString(body.name, 80);
      if (!code) {
        res.status(400).json({error: msg('শিফট কোড (যেমন D, E, N) অবশ্যই দিতে হবে।', 'Shift code (e.g. D, E, N) is required.')});
        return;
      }
      if (!name) {
        res.status(400).json({error: msg('শিফটের নাম অবশ্যই লিখতে হবে।', 'Shift name is required.')});
        return;
      }

      const dup = db
        .prepare('SELECT id FROM shifts WHERE LOWER(code) = LOWER(?)')
        .get(code);
      if (dup) {
        res.status(409).json({error: msg(`"${code}" কোডের শিফট ইতিমধ্যেই বিদ্যমান আছে!`, `Shift code "${code}" already exists!`)});
        return;
      }

      const startTime = sanitizeTimeHHMM(body.startTime, '08:00');
      const endTime = sanitizeTimeHHMM(body.endTime, '17:00');
      const breakMinutes = Math.max(0, Math.min(300, Math.round(Number(body.breakMinutes) || 0)));
      const graceMinutes = Math.max(0, Math.min(180, Math.round(Number(body.graceMinutes) || 0)));
      const isNightShift = Boolean(body.isNightShift);
      const nightAllowanceRate = isNightShift
        ? assertNonNegativeNumber(body.nightAllowanceRate ?? 0, msg('নাইট ভাতা', 'Night Allowance'))
        : 0;
      const colorKey = normalizeShiftColor(body.colorKey);
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sortOrder), 0) as maxOrder FROM shifts')
        .get() as {maxOrder: number};
      const sortOrder = Number.isFinite(Number(body.sortOrder))
        ? Math.max(1, Math.round(Number(body.sortOrder)))
        : (maxOrderRow.maxOrder || 0) + 1;

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO shifts (
            code, name, startTime, endTime, breakMinutes, graceMinutes, isNightShift,
            nightAllowanceRate, colorKey, sortOrder, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          name,
          startTime,
          endTime,
          breakMinutes,
          graceMinutes,
          isNightShift ? 1 : 0,
          nightAllowanceRate,
          colorKey,
          sortOrder,
          now,
          now
        );

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SHIFT_ADD',
        msg(`নতুন কাস্টম শিফট যুক্ত হয়েছে: ${code} (${name})`, `Added custom shift: ${code} (${name})`),
        req.authUser?.username || ''
      );

      const shifts = listShifts();
      const created = shifts.find((s) => s.id === Number(info.lastInsertRowid));
      res.status(201).json({shift: created, shifts});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('শিফট তৈরি করা যায়নি।', 'Failed to create shift.')});
    }
  });

  app.put('/api/shifts/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল শিফট পরিবর্তন করা যাবে না।',
            'Department-scoped roles cannot modify global shifts.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ শিফট আইডি।', 'Invalid shift ID.')});
        return;
      }

      const current = db.prepare('SELECT id, sortOrder FROM shifts WHERE id = ?').get(id) as
        | {id: number; sortOrder: number}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('শিফট খুঁজে পাওয়া যায়নি।', 'Shift not found.')});
        return;
      }

      const body = req.body as Partial<ShiftDefinition>;
      const code = sanitizeString(body.code, 6).toUpperCase();
      const name = sanitizeString(body.name, 80);
      if (!code || !name) {
        res.status(400).json({error: msg('শিফট কোড ও নাম অবশ্যই পূরণ করতে হবে।', 'Shift code and name are required.')});
        return;
      }

      const dup = db
        .prepare('SELECT id FROM shifts WHERE LOWER(code) = LOWER(?) AND id != ?')
        .get(code, id);
      if (dup) {
        res.status(409).json({
          error: msg(`"${code}" কোডের আরেকটি শিফট ইতিমধ্যেই রয়েছে!`, `Another shift with code "${code}" already exists!`),
        });
        return;
      }

      const startTime = sanitizeTimeHHMM(body.startTime, '08:00');
      const endTime = sanitizeTimeHHMM(body.endTime, '17:00');
      const breakMinutes = Math.max(0, Math.min(300, Math.round(Number(body.breakMinutes) || 0)));
      const graceMinutes = Math.max(0, Math.min(180, Math.round(Number(body.graceMinutes) || 0)));
      const isNightShift = Boolean(body.isNightShift);
      const nightAllowanceRate = isNightShift
        ? assertNonNegativeNumber(body.nightAllowanceRate ?? 0, msg('নাইট ভাতা', 'Night Allowance'))
        : 0;
      const colorKey = normalizeShiftColor(body.colorKey);
      const sortOrder = Number.isFinite(Number(body.sortOrder))
        ? Math.max(1, Math.round(Number(body.sortOrder)))
        : current.sortOrder;

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE shifts SET
          code = ?, name = ?, startTime = ?, endTime = ?, breakMinutes = ?, graceMinutes = ?,
          isNightShift = ?, nightAllowanceRate = ?, colorKey = ?, sortOrder = ?, updatedAt = ?
        WHERE id = ?`
      ).run(
        code,
        name,
        startTime,
        endTime,
        breakMinutes,
        graceMinutes,
        isNightShift ? 1 : 0,
        nightAllowanceRate,
        colorKey,
        sortOrder,
        now,
        id
      );

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SHIFT_UPDATE',
        msg(`শিফট "${code} (${name})" আপডেট করা হয়েছে`, `Updated shift "${code} (${name})"`),
        req.authUser?.username || ''
      );

      const shifts = listShifts();
      const updated = shifts.find((s) => s.id === id);
      res.json({shift: updated, shifts});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('শিফট আপডেট করা যায়নি।', 'Failed to update shift.')});
    }
  });

  app.delete('/api/shifts/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল শিফট মুছে ফেলা যাবে না।',
            'Department-scoped roles cannot delete global shifts.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ শিফট আইডি।', 'Invalid shift ID.')});
        return;
      }

      const current = db.prepare('SELECT id, code, name FROM shifts WHERE id = ?').get(id) as
        | {id: number; code: string; name: string}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('শিফট খুঁজে পাওয়া যায়নি।', 'Shift not found.')});
        return;
      }

      db.exec('BEGIN');
      try {
        db.prepare('UPDATE employees SET defaultShiftId = NULL WHERE defaultShiftId = ?').run(id);
        db.prepare('UPDATE roster_entries SET shiftId = NULL WHERE shiftId = ?').run(id);
        db.prepare('DELETE FROM shifts WHERE id = ?').run(id);
        addAuditLog(
          getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
          'SHIFT_DELETE',
          msg(`শিফট মুছে ফেলা হয়েছে: ${current.code} (${current.name})`, `Deleted shift: ${current.code} (${current.name})`),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({success: true, shifts: listShifts()});
    } catch {
      res.status(500).json({error: msg('শিফট মুছে ফেলা যায়নি।', 'Failed to delete shift.')});
    }
  });

  app.post('/api/shifts/bulk-assign', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        employeeIds?: string[];
        defaultShiftId?: number | null;
        defaultOffDays?: number[];
        applyToRosterMonth?: {year: number; month: number} | null;
      };
      const employeeIds = Array.isArray(body.employeeIds)
        ? body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
        : [];
      if (employeeIds.length === 0) {
        res.status(400).json({error: msg('অন্তত একজন কর্মী নির্বাচন করুন।', 'Select at least one employee.')});
        return;
      }

      const empMap = new Map<string, Employee>();
      listEmployees().forEach((e) => empMap.set(e.employeeId, e));
      for (const eid of employeeIds) {
        const emp = empMap.get(eid);
        if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
      }

      const defaultShiftId =
        body.defaultShiftId != null &&
        Number.isInteger(Number(body.defaultShiftId)) &&
        Number(body.defaultShiftId) > 0
          ? Number(body.defaultShiftId)
          : null;

      const result = bulkAssignDefaultShiftAndOffDays({
        employeeIds,
        defaultShiftId,
        defaultOffDays: body.defaultOffDays,
        applyToRosterMonth: body.applyToRosterMonth,
      });

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SHIFT_BULK_ASSIGN',
        msg(
          `${result.updatedCount} জন কর্মীর ডিফল্ট শিফট ও সাপ্তাহিক ছুটি পরিবর্তন করা হয়েছে`,
          `Updated default shift and weekly off days for ${result.updatedCount} employees`
        ),
        req.authUser?.username || ''
      );

      res.json({
        success: true,
        updatedCount: result.updatedCount,
        employees: filterEmployeesForUser(req.authUser, listEmployees()),
        shifts: listShifts(),
      });
    } catch (err) {
      res
        .status(400)
        .json({error: err instanceof Error ? err.message : msg('বাল্ক শিফট অ্যাসাইনমেন্ট ব্যর্থ হয়েছে।', 'Bulk shift assignment failed.')});
    }
  });

  app.put('/api/roster/cell', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.body.monthKey, 10);
      const employeeId = sanitizeString(req.body.employeeId, 40);
      const day = Number(req.body.day);
      const isWeeklyOff = Boolean(req.body.isWeeklyOff);
      const note = sanitizeString(req.body.note, 120);
      const rawShiftId = req.body.shiftId != null ? Number(req.body.shiftId) : null;

      if (!isValidMonthKey(monthKey) || !employeeId || !Number.isInteger(day) || day < 1 || day > 31) {
        res.status(400).json({error: msg('সঠিক মাস, শ্রমিক ও তারিখ নির্বাচন করুন।', 'Select a valid month, employee, and day.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const empExists = db
        .prepare('SELECT employeeId, department FROM employees WHERE employeeId = ?')
        .get(employeeId) as {employeeId: string; department: string} | undefined;
      if (!empExists) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, empExists.department)) return;

      let shiftId: number | null = null;
      if (!isWeeklyOff && rawShiftId != null && Number.isInteger(rawShiftId) && rawShiftId > 0) {
        const shiftExists = db.prepare('SELECT id FROM shifts WHERE id = ?').get(rawShiftId);
        if (!shiftExists) {
          res.status(400).json({error: msg('নির্বাচিত শিফটটি খুঁজে পাওয়া যায়নি।', 'Selected shift not found.')});
          return;
        }
        shiftId = rawShiftId;
      }

      db.prepare(
        `INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
           shiftId = excluded.shiftId,
           isWeeklyOff = excluded.isWeeklyOff,
           note = excluded.note`
      ).run(monthKey, employeeId, day, shiftId, isWeeklyOff ? 1 : 0, note);

      const [yStr, mStr] = monthKey.split('-');
      const year = Number(yStr);
      const month = Number(mStr);
      if (req.body.autoSync && Number.isInteger(year) && Number.isInteger(month)) {
        syncRosterToAttendanceAndNightAllowance(year, month, {
          syncHolidays: true,
          syncNightAllowance: true,
          overwriteManualAttendance: false,
          employeeIds: [employeeId],
        });
      }

      res.json({
        rosterEntries: filterMonthRosterForUser(req.authUser, monthKey),
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('রোস্টার সংরক্ষণ করা যায়নি।', 'Failed to save roster.')});
    }
  });

  app.delete('/api/roster/cell', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.body?.monthKey ?? req.query?.monthKey, 10);
      const employeeId = sanitizeString(req.body?.employeeId ?? req.query?.employeeId, 40);
      const day = Number(req.body?.day ?? req.query?.day);

      if (!isValidMonthKey(monthKey) || !employeeId || !Number.isInteger(day) || day < 1 || day > 31) {
        res.status(400).json({error: msg('সঠিক মাস, শ্রমিক ও তারিখ নির্বাচন করুন।', 'Select a valid month, employee, and day.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const empExists = db
        .prepare('SELECT employeeId, department FROM employees WHERE employeeId = ?')
        .get(employeeId) as {employeeId: string; department: string} | undefined;
      if (empExists && !assertDepartmentAccess(req, res, empExists.department)) return;

      db.prepare(
        'DELETE FROM roster_entries WHERE monthKey = ? AND employeeId = ? AND day = ?'
      ).run(monthKey, employeeId, day);

      const [yStr, mStr] = monthKey.split('-');
      const year = Number(yStr);
      const month = Number(mStr);
      if (Number.isInteger(year) && Number.isInteger(month)) {
        syncRosterToAttendanceAndNightAllowance(year, month, {
          syncHolidays: true,
          syncNightAllowance: true,
          employeeIds: [employeeId],
        });
      }

      res.json({rosterEntries: filterMonthRosterForUser(req.authUser, monthKey)});
    } catch {
      res.status(400).json({error: msg('রোস্টার এন্ট্রি রিসেট করা যায়নি।', 'Failed to reset roster entry.')});
    }
  });

  app.put('/api/roster/bulk', (req: AuthenticatedRequest, res) => {
    try {
      const year = Number(req.body.year);
      const month = Number(req.body.month);
      const mode = sanitizeString(req.body.mode, 30);
      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
        return;
      }

      const monthKey = getMonthKey(year, month);
      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const allEmps = listEmployees();
      const empById = new Map<string, Employee>();
      allEmps.forEach((e) => empById.set(e.employeeId, e));

      const reqEmpIds = Array.isArray(req.body.employeeIds)
        ? req.body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
        : [];
      for (const eid of reqEmpIds) {
        const emp = empById.get(eid);
        if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
      }

      const activeEmployees = filterEmployeesForUser(req.authUser, allEmps).filter((e) => e.status === 'Active');
      const targetEmployees =
        reqEmpIds.length > 0
          ? activeEmployees.filter((e) => reqEmpIds.includes(e.employeeId))
          : activeEmployees;

      const totalDays = getDaysInMonth(year, month);
      const cfg = getOrCreateMonthConfig(year, month);
      const upsertStmt = db.prepare(
        `INSERT INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
           shiftId = excluded.shiftId,
           isWeeklyOff = excluded.isWeeklyOff,
           note = excluded.note`
      );

      db.exec('BEGIN');
      try {
        if (mode === 'assign_days') {
          const isWeeklyOff = Boolean(req.body.isWeeklyOff);
          const rawShiftId = req.body.shiftId != null ? Number(req.body.shiftId) : null;
          let shiftId: number | null = null;
          if (!isWeeklyOff && rawShiftId != null && Number.isInteger(rawShiftId) && rawShiftId > 0) {
            const shiftExists = db.prepare('SELECT id FROM shifts WHERE id = ?').get(rawShiftId);
            if (!shiftExists) {
              throw new Error(msg('নির্বাচিত শিফটটি খুঁজে পাওয়া যায়নি।', 'Selected shift not found.'));
            }
            shiftId = rawShiftId;
          }
          const days = Array.isArray(req.body.days)
            ? req.body.days
                .map(Number)
                .filter((d: number) => Number.isInteger(d) && d >= 1 && d <= totalDays)
            : [];
          if (days.length === 0) {
            throw new Error(msg('অন্তত একটি তারিখ নির্বাচন করুন।', 'Select at least one day.'));
          }
          for (const emp of targetEmployees) {
            for (const d of days) {
              upsertStmt.run(monthKey, emp.employeeId, d, shiftId, isWeeklyOff ? 1 : 0, '');
            }
          }
        } else if (mode === 'apply_defaults') {
          for (const emp of targetEmployees) {
            const offDays =
              Array.isArray(emp.defaultOffDays) && emp.defaultOffDays.length > 0
                ? emp.defaultOffDays
                : cfg.weeklyHolidays;
            for (let d = 1; d <= totalDays; d++) {
              const dow = new Date(year, month - 1, d).getDay();
              const isOff = offDays.includes(dow);
              upsertStmt.run(
                monthKey,
                emp.employeeId,
                d,
                isOff ? null : emp.defaultShiftId ?? null,
                isOff ? 1 : 0,
                ''
              );
            }
          }
        } else if (mode === 'copy_week1') {
          const shifts = listShifts();
          const shiftById = new Map<number, ShiftDefinition>();
          shifts.forEach((s) => shiftById.set(s.id, s));
          const existingEntries = getMonthRosterEntries(monthKey);
          const byEmpDay = new Map<string, RosterEntry>();
          existingEntries.forEach((r) => byEmpDay.set(`${r.employeeId}__${r.day}`, r));

          for (const emp of targetEmployees) {
            for (let d = 8; d <= totalDays; d++) {
              const sourceDay = ((d - 1) % 7) + 1;
              const resolved = resolveEmployeeDayRoster({
                year,
                month,
                day: sourceDay,
                employee: emp,
                monthWeeklyHolidays: cfg.weeklyHolidays,
                rosterEntry: byEmpDay.get(`${emp.employeeId}__${sourceDay}`),
                shiftById,
              });
              upsertStmt.run(
                monthKey,
                emp.employeeId,
                d,
                resolved.isWeeklyOff ? null : resolved.shift?.id ?? null,
                resolved.isWeeklyOff ? 1 : 0,
                resolved.note
              );
            }
          }
        } else {
          throw new Error(msg('অবৈধ রোস্টার বাল্ক মোড।', 'Invalid bulk roster mode.'));
        }

        addAuditLog(
          monthKey,
          'ROSTER_BULK_UPDATE',
          msg(
            `${monthKey} মাসে ${targetEmployees.length} জন কর্মীর রোস্টার আপডেট করা হয়েছে (${mode})`,
            `Updated roster for ${targetEmployees.length} employees in ${monthKey} (${mode})`
          ),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({rosterEntries: filterMonthRosterForUser(req.authUser, monthKey)});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('রোস্টার বাল্ক আপডেট ব্যর্থ হয়েছে।', 'Bulk roster update failed.')});
    }
  });

  app.post('/api/roster/sync-attendance', (req: AuthenticatedRequest, res) => {
    try {
      const year = Number(req.body.year);
      const month = Number(req.body.month);
      if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
        return;
      }
      const monthKey = getMonthKey(year, month);
      getOrCreateMonthConfig(year, month);

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const syncHolidays = req.body.syncHolidays !== false;
      const syncNightAllowance = req.body.syncNightAllowance !== false;
      const overwriteManualAttendance = Boolean(req.body.overwriteManualAttendance);
      const rawEmployeeIds = Array.isArray(req.body.employeeIds)
        ? req.body.employeeIds.map((x: unknown) => sanitizeString(x, 40)).filter(Boolean)
        : undefined;

      const allEmps = listEmployees();
      const empById = new Map<string, Employee>();
      allEmps.forEach((e) => empById.set(e.employeeId, e));
      if (rawEmployeeIds) {
        for (const eid of rawEmployeeIds) {
          const emp = empById.get(eid);
          if (emp && !assertDepartmentAccess(req, res, emp.department)) return;
        }
      }

      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const employeeIds = allowedDepts
        ? rawEmployeeIds ?? filterEmployeesForUser(req.authUser, allEmps).map((e) => e.employeeId)
        : rawEmployeeIds;

      let result = {updatedAttendanceCells: 0, updatedNightEmployees: 0};
      db.exec('BEGIN');
      try {
        result = syncRosterToAttendanceAndNightAllowance(year, month, {
          syncHolidays,
          syncNightAllowance,
          overwriteManualAttendance,
          employeeIds,
        });
        addAuditLog(
          monthKey,
          'ROSTER_SYNC_ATTENDANCE',
          msg(
            `${monthKey} মাসে রোস্টার থেকে হাজিরা (${result.updatedAttendanceCells} সেল) ও নাইট ভাতা (${result.updatedNightEmployees} জন) সিঙ্ক করা হয়েছে`,
            `Synced attendance (${result.updatedAttendanceCells} cells) and night allowance (${result.updatedNightEmployees} employees) from roster for ${monthKey}`
          ),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({
        ...result,
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
        monthConfig: getOrCreateMonthConfig(year, month),
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('রোস্টার সিঙ্ক করা যায়নি।', 'Failed to sync roster.')});
    }
  });

  app.get('/api/roster/paged', (req: AuthenticatedRequest, res) => {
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
      const shift = sanitizeString(req.query.shift, 24);
      const idsOnly = req.query.idsOnly === '1' || req.query.idsOnly === 'true';

      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const result = listRosterPaged({
        monthKey,
        page,
        pageSize,
        search,
        department,
        shift,
        allowedDepartments,
        idsOnly,
      });

      res.json({
        employees: result.employees.map((e) => redactEmployeeByPermissions(e, empVisibility)),
        employeeIds: result.employeeIds,
        rosterEntries: result.rosterEntries,
        attendance: result.attendance,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        departments: result.departments,
      });
    } catch {
      res.status(500).json({error: msg('রোস্টার ডাটা লোড করা যায়নি।', 'Failed to load roster data.')});
    }
  });
}
