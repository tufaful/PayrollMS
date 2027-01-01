import {
  calculateEmployeeRosterNightSummary,
  getDaysInMonth,
  getMonthKey,
  resolveEmployeeDayRoster,
  type AttendanceRecord,
  type MonthlyAdjustment,
  type RosterEntry,
  type ShiftColorKey,
  type ShiftDefinition,
} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';
import {refreshMonthHashIfUnlocked, getOrCreateMonthConfig} from './settingsAndConfig.ts';
import {listEmployees, getMonthAttendance, getMonthAdjustments} from './workforceAndPayroll.ts';
import {syncAttendanceCompOffCredit} from './leaves.ts';

export const DEFAULT_SHIFTS: Omit<
  ShiftDefinition,
  'id' | 'employeeCount' | 'createdAt' | 'updatedAt'
>[] = [
  {
    code: 'D',
    name: 'Morning / General Shift (Day)',
    startTime: '08:00',
    endTime: '17:00',
    breakMinutes: 60,
    graceMinutes: 15,
    isNightShift: false,
    nightAllowanceRate: 0,
    colorKey: 'teal',
    sortOrder: 1,
  },
  {
    code: 'E',
    name: 'Evening Shift',
    startTime: '14:00',
    endTime: '22:00',
    breakMinutes: 30,
    graceMinutes: 15,
    isNightShift: false,
    nightAllowanceRate: 0,
    colorKey: 'amber',
    sortOrder: 2,
  },
  {
    code: 'N',
    name: 'Night Shift',
    startTime: '22:00',
    endTime: '06:00',
    breakMinutes: 60,
    graceMinutes: 15,
    isNightShift: true,
    nightAllowanceRate: 100,
    colorKey: 'indigo',
    sortOrder: 3,
  },
];

const VALID_SHIFT_COLORS = new Set<ShiftColorKey>([
  'teal',
  'sky',
  'indigo',
  'amber',
  'violet',
  'rose',
  'slate',
]);

export function normalizeShiftColor(val: unknown): ShiftColorKey {
  if (typeof val === 'string' && VALID_SHIFT_COLORS.has(val as ShiftColorKey)) {
    return val as ShiftColorKey;
  }
  return 'teal';
}

export function ensureShiftsInitialized(): void {
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'shifts_seeded_v1'").get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM shifts').get() as {cnt: number};
  if (!seededFlag && countRow.cnt === 0) {
    const now = new Date().toISOString();
    const insertShift = db.prepare(`
      INSERT OR IGNORE INTO shifts (
        code, name, startTime, endTime, breakMinutes, graceMinutes, isNightShift,
        nightAllowanceRate, colorKey, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const s of DEFAULT_SHIFTS) {
      insertShift.run(
        s.code,
        s.name,
        s.startTime,
        s.endTime,
        s.breakMinutes,
        s.graceMinutes ?? 15,
        s.isNightShift ? 1 : 0,
        s.nightAllowanceRate,
        s.colorKey,
        s.sortOrder,
        now,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('shifts_seeded_v1', '1')").run();
  }
}

export function listShifts(): ShiftDefinition[] {
  const rows = db
    .prepare(
      `SELECT
        s.id,
        s.code,
        s.name,
        s.startTime,
        s.endTime,
        s.breakMinutes,
        s.graceMinutes,
        s.isNightShift,
        s.nightAllowanceRate,
        s.colorKey,
        s.sortOrder,
        s.createdAt,
        s.updatedAt,
        COUNT(e.id) AS employeeCount
      FROM shifts s
      LEFT JOIN employees e ON e.defaultShiftId = s.id
      GROUP BY s.id
      ORDER BY s.sortOrder ASC, s.id ASC`
    )
    .all() as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    id: Number(r.id),
    code: String(r.code),
    name: String(r.name),
    startTime: String(r.startTime),
    endTime: String(r.endTime),
    breakMinutes: Number(r.breakMinutes) || 0,
    graceMinutes: Number(r.graceMinutes) || 0,
    isNightShift: Boolean(r.isNightShift),
    nightAllowanceRate: Number(r.nightAllowanceRate) || 0,
    colorKey: normalizeShiftColor(r.colorKey),
    sortOrder: Number(r.sortOrder) || 0,
    employeeCount: Number(r.employeeCount) || 0,
    createdAt: String(r.createdAt || ''),
    updatedAt: String(r.updatedAt || ''),
  }));
}

export function getMonthRosterEntries(monthKey: string): RosterEntry[] {
  const rows = db
    .prepare(
      'SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note FROM roster_entries WHERE monthKey = ? ORDER BY employeeId, day'
    )
    .all(monthKey) as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    monthKey: String(r.monthKey),
    employeeId: String(r.employeeId),
    day: Number(r.day),
    shiftId: r.shiftId != null ? Number(r.shiftId) : null,
    isWeeklyOff: Boolean(r.isWeeklyOff),
    note: String(r.note || ''),
  }));
}

export function getEmployeeMonthRosterEntries(
  monthKey: string,
  employeeId: string
): RosterEntry[] {
  const rows = db
    .prepare(
      'SELECT monthKey, employeeId, day, shiftId, isWeeklyOff, note FROM roster_entries WHERE monthKey = ? AND employeeId = ? ORDER BY day'
    )
    .all(monthKey, employeeId) as unknown as Record<string, unknown>[];

  return rows.map((r) => ({
    monthKey: String(r.monthKey),
    employeeId: String(r.employeeId),
    day: Number(r.day),
    shiftId: r.shiftId != null ? Number(r.shiftId) : null,
    isWeeklyOff: Boolean(r.isWeeklyOff),
    note: String(r.note || ''),
  }));
}

export function parseDefaultOffDays(val: unknown): number[] {
  if (Array.isArray(val)) {
    return Array.from(
      new Set(val.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
  }
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val) as unknown;
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(parsed.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
        ).sort((a, b) => a - b);
      }
    } catch {
      return [];
    }
  }
  return [];
}

export function syncRosterToAttendanceAndNightAllowance(
  year: number,
  month: number,
  options: {
    syncHolidays?: boolean;
    syncNightAllowance?: boolean;
    overwriteManualAttendance?: boolean;
    employeeIds?: string[];
  } = {}
): {updatedAttendanceCells: number; updatedNightEmployees: number} {
  const {
    syncHolidays = true,
    syncNightAllowance = true,
    overwriteManualAttendance = false,
    employeeIds,
  } = options;

  const monthKey = getMonthKey(year, month);
  const cfg = getOrCreateMonthConfig(year, month);
  const totalDays = getDaysInMonth(year, month);
  const allEmployees = listEmployees().filter((e) => e.status === 'Active');
  const targetSet =
    employeeIds && employeeIds.length > 0 ? new Set(employeeIds) : null;
  const targetEmployees = targetSet
    ? allEmployees.filter((e) => targetSet.has(e.employeeId))
    : allEmployees;

  const shifts = listShifts();
  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const rosterEntries = getMonthRosterEntries(monthKey);
  const rosterByEmpDay = new Map<string, RosterEntry>();
  const rosterByEmp = new Map<string, RosterEntry[]>();
  for (const r of rosterEntries) {
    rosterByEmpDay.set(`${r.employeeId}__${r.day}`, r);
    const list = rosterByEmp.get(r.employeeId);
    if (list) list.push(r);
    else rosterByEmp.set(r.employeeId, [r]);
  }

  let updatedAttendanceCells = 0;
  let updatedNightEmployees = 0;

  if (syncHolidays) {
    const currentAtt = getMonthAttendance(monthKey);
    const attByEmpDay = new Map<string, AttendanceRecord>();
    for (const a of currentAtt) {
      attByEmpDay.set(`${a.employeeId}__${a.day}`, a);
    }

    const upsertAtt = db.prepare(
      `INSERT INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, compOffDays)
       VALUES (?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(monthKey, employeeId, day) DO UPDATE SET
         status = excluded.status,
         regularOtHours = excluded.regularOtHours,
         holidayOtHours = excluded.holidayOtHours,
         compOffDays = 0`
    );

    for (const emp of targetEmployees) {
      for (let d = 1; d <= totalDays; d++) {
        const resolved = resolveEmployeeDayRoster({
          year,
          month,
          day: d,
          employee: emp,
          monthWeeklyHolidays: cfg.weeklyHolidays,
          rosterEntry: rosterByEmpDay.get(`${emp.employeeId}__${d}`),
          shiftById,
        });
        const existing = attByEmpDay.get(`${emp.employeeId}__${d}`);
        if (resolved.isWeeklyOff) {
          if (!existing || existing.status === 'P' || overwriteManualAttendance) {
            upsertAtt.run(
              monthKey,
              emp.employeeId,
              d,
              'W',
              0,
              existing ? existing.holidayOtHours : 0
            );
            if (existing) {
              syncAttendanceCompOffCredit({
                monthKey,
                employeeId: emp.employeeId,
                day: d,
                status: 'W',
                compOffDays: 0,
              });
            }
            updatedAttendanceCells++;
          }
        } else {
          if (!existing || existing.status === 'W' || overwriteManualAttendance) {
            upsertAtt.run(
              monthKey,
              emp.employeeId,
              d,
              'P',
              existing ? existing.regularOtHours : 0,
              0
            );
            if (existing) {
              syncAttendanceCompOffCredit({
                monthKey,
                employeeId: emp.employeeId,
                day: d,
                status: 'P',
                compOffDays: 0,
              });
            }
            updatedAttendanceCells++;
          }
        }
      }
    }
  }

  if (syncNightAllowance) {
    const freshAtt = getMonthAttendance(monthKey);
    const attByEmp = new Map<string, AttendanceRecord[]>();
    for (const rec of freshAtt) {
      const list = attByEmp.get(rec.employeeId);
      if (list) list.push(rec);
      else attByEmp.set(rec.employeeId, [rec]);
    }

    const existingAdj = new Map<string, MonthlyAdjustment>();
    for (const adj of getMonthAdjustments(monthKey)) {
      existingAdj.set(adj.employeeId, adj);
    }

    const now = new Date().toISOString();
    const upsertAdj = db.prepare(
      `INSERT INTO monthly_adjustments (
        monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
        attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance,
        otherBonus, otherDeduction, deductionNote, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(monthKey, employeeId) DO UPDATE SET
        nightAllowance = excluded.nightAllowance,
        updatedAt = excluded.updatedAt`
    );

    for (const emp of targetEmployees) {
      const empRoster = rosterByEmp.get(emp.employeeId) || [];
      const summary = calculateEmployeeRosterNightSummary({
        employee: emp,
        config: cfg,
        attendanceList: attByEmp.get(emp.employeeId) || [],
        rosterEntries: empRoster,
        shifts,
      });
      const prevAdj = existingAdj.get(emp.employeeId);
      const prevNight = prevAdj?.nightAllowance ?? 0;
      if (prevNight !== summary.nightAllowanceAmount || (summary.nightAllowanceAmount > 0 && !prevAdj)) {
        upsertAdj.run(
          monthKey,
          emp.employeeId,
          prevAdj?.extraRegularOtHours ?? 0,
          prevAdj?.extraHolidayOtHours ?? 0,
          prevAdj?.attendanceBonus ?? 0,
          prevAdj?.attendanceBonusOverride ?? null,
          prevAdj?.festivalBonus ?? 0,
          prevAdj?.productionBonus ?? 0,
          summary.nightAllowanceAmount,
          prevAdj?.otherBonus ?? 0,
          prevAdj?.otherDeduction ?? 0,
          prevAdj?.deductionNote ?? '',
          now
        );
        updatedNightEmployees++;
      }
    }
  }

  refreshMonthHashIfUnlocked(monthKey);
  return {updatedAttendanceCells, updatedNightEmployees};
}
