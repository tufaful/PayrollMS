import type {MessageFn} from '../rbac.ts';
import {type Express, type Response} from 'express';
import {getAllowedDepartmentSet, requireReauth, type AuthenticatedRequest} from '../auth.ts';
import {
  getEmployeeVisibilityForUser,
  isValidMonthKey,
  redactEmployeeByPermissions,
  sanitizeString,
} from '../httpHelpers.ts';
import {
  addAuditLog,
  applyMonthLoanEmis,
  applyMonthPfContributions,
  bumpDataRevision,
  clearMonthPayrollSnapshots,
  computeMonthDataHash,
  db,
  freezeMonthPayrollSnapshots,
  getEmployeeByEmployeeId,
  getMonthAdjustments,
  getMonthAttendance,
  getOrCreateMonthConfig,
  getSettings,
  getSingleEmployeePayslipData,
  listBonusPaged,
  listEmployees,
  listOtPaged,
  listSalaryPaged,
  syncAttendanceCompOffCredit,
  postPendingArrearsForMonth,
  refreshMonthHashIfUnlocked,
  reverseMonthAutoPostedLedgersTx,
} from '../db.ts';
import {
  getDaysInMonth,
  getMonthKey,
  hasModulePermission,
  type AttendanceRecord,
  type AuthUser,
  type Employee,
  type MonthConfig,
  type MonthlyAdjustment,
} from '../../src/shared/payrollEngine.ts';

export interface PayrollMonthRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  checkMonthUnlocked: (monthKey: string) => {ok: boolean; message?: string};
  filterMonthAttendanceForUser: (user: AuthUser | undefined, monthKey: string) => AttendanceRecord[];
  filterMonthAdjustmentsForUser: (user: AuthUser | undefined, monthKey: string) => MonthlyAdjustment[];
}

export function findDisallowedAdjustmentModification(params: {
  canManageOt: boolean;
  canManageBonus: boolean;
  incoming: Partial<MonthlyAdjustment>;
  existing?: MonthlyAdjustment;
}): 'overtime' | 'bonus' | null {
  const {canManageOt, canManageBonus, incoming, existing} = params;
  const numDiffers = (raw: unknown, prev: number): boolean => {
    if (raw === undefined) return false;
    const n = Number(raw);
    if (!Number.isFinite(n)) return true;
    return Math.abs(n - prev) > 0.001;
  };

  if (!canManageOt) {
    if (
      numDiffers(incoming.extraRegularOtHours, Number(existing?.extraRegularOtHours ?? 0)) ||
      numDiffers(incoming.extraHolidayOtHours, Number(existing?.extraHolidayOtHours ?? 0))
    ) {
      return 'overtime';
    }
  }

  if (!canManageBonus) {
    if (incoming.attendanceBonusOverride !== undefined) {
      const prevOv =
        existing?.attendanceBonusOverride !== null &&
        existing?.attendanceBonusOverride !== undefined
          ? Number(existing.attendanceBonusOverride)
          : null;
      const rawOv = incoming.attendanceBonusOverride;
      const nextOv = rawOv === null || String(rawOv).trim() === '' ? null : Number(rawOv);
      if (nextOv !== null && !Number.isFinite(nextOv)) return 'bonus';
      if ((prevOv === null) !== (nextOv === null)) return 'bonus';
      if (prevOv !== null && nextOv !== null && Math.abs(nextOv - prevOv) > 0.001) {
        return 'bonus';
      }
    }
    if (
      numDiffers(incoming.attendanceBonus, Number(existing?.attendanceBonus ?? 0)) ||
      numDiffers(incoming.festivalBonus, Number(existing?.festivalBonus ?? 0)) ||
      numDiffers(incoming.productionBonus, Number(existing?.productionBonus ?? 0)) ||
      numDiffers(incoming.nightAllowance, Number(existing?.nightAllowance ?? 0)) ||
      numDiffers(incoming.otherBonus, Number(existing?.otherBonus ?? 0)) ||
      numDiffers(incoming.otherDeduction, Number(existing?.otherDeduction ?? 0))
    ) {
      return 'bonus';
    }
    if (
      incoming.deductionNote !== undefined &&
      sanitizeString(incoming.deductionNote, 200) !== String(existing?.deductionNote || '')
    ) {
      return 'bonus';
    }
  }

  return null;
}

export function registerPayrollMonthRoutes(app: Express, deps: PayrollMonthRouteDeps): void {
  const {
    msg,
    assertNonNegativeNumber,
    assertDepartmentAccess,
    checkMonthUnlocked,
    filterMonthAttendanceForUser,
    filterMonthAdjustmentsForUser,
  } = deps;

  // 4. Month Config & Lock
  app.put('/api/month-config', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা গ্লোবাল মাসিক বেতন সেটিংস পরিবর্তন করতে পারবেন না।',
            'Department-scoped users cannot modify global monthly payroll settings.'
          ),
        });
        return;
      }
      const body = req.body as Partial<MonthConfig> & {syncWeeklyHolidaysToAttendance?: boolean};
      const year = Number(body.year);
      const month = Number(body.month);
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

      const weeklyHolidays = Array.isArray(body.weeklyHolidays)
        ? body.weeklyHolidays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        : [5];
      const regularOtRate = assertNonNegativeNumber(body.regularOtRate ?? 65, 'Regular OT Rate');
      const holidayOtRate = assertNonNegativeNumber(body.holidayOtRate ?? 130, 'Holiday OT Rate');
      const holidayOtMultiplier = assertNonNegativeNumber(body.holidayOtMultiplier ?? 2, 'Holiday OT Multiplier');
      const customPayableDays = Math.max(1, Math.min(31, Math.round(Number(body.customPayableDays) || 30)));
      const holidayOtMode = body.holidayOtMode === 'fixed' ? 'fixed' : 'multiplier';
      const payableDaysMode = ['fixed_30', 'calendar_days', 'working_days', 'custom'].includes(
        String(body.payableDaysMode)
      )
        ? (body.payableDaysMode as MonthConfig['payableDaysMode'])
        : 'fixed_30';
      const attendanceDeductionEnabled = body.attendanceDeductionEnabled ? 1 : 0;
      const deductionBasis = body.deductionBasis === 'gross' ? 'gross' : 'basic';
      const otFormulaMode = body.otFormulaMode === 'basic_based' ? 'basic_based' : 'fixed_rate';
      const defaultAttendanceBonus = assertNonNegativeNumber(
        body.defaultAttendanceBonus ?? getSettings().defaultAttendanceBonus,
        msg('ডিফল্ট হাজিরা বোনাস', 'Default Attendance Bonus')
      );
      const now = new Date().toISOString();

      db.exec('BEGIN');
      try {
        db.prepare(
          `UPDATE month_configs SET
            weeklyHolidays = ?, regularOtRate = ?, holidayOtRate = ?, holidayOtMode = ?,
            holidayOtMultiplier = ?, payableDaysMode = ?, customPayableDays = ?,
            attendanceDeductionEnabled = ?, deductionBasis = ?, otFormulaMode = ?, defaultAttendanceBonus = ?, updatedAt = ?
          WHERE monthKey = ?`
        ).run(
          JSON.stringify(weeklyHolidays),
          regularOtRate,
          holidayOtRate,
          holidayOtMode,
          holidayOtMultiplier || 2,
          payableDaysMode,
          customPayableDays,
          attendanceDeductionEnabled,
          deductionBasis,
          otFormulaMode,
          defaultAttendanceBonus,
          now,
          monthKey
        );

        // If weekly holidays changed and sync requested, update existing attendance rows for this month
        if (body.syncWeeklyHolidaysToAttendance) {
          const totalDays = getDaysInMonth(year, month);
          const holidaySet = new Set(weeklyHolidays);
          const existingRows = getMonthAttendance(monthKey);
          const updateAtt = db.prepare(
            'UPDATE attendance SET status = ?, compOffDays = 0 WHERE monthKey = ? AND employeeId = ? AND day = ?'
          );
          for (const rec of existingRows) {
            if (rec.day >= 1 && rec.day <= totalDays) {
              const dow = new Date(year, month - 1, rec.day).getDay();
              // Preserve Government Holiday (G) and Approved Leave (L) when syncing weekly holidays
              if (holidaySet.has(dow) && (rec.status === 'P' || rec.status === 'A' || rec.status === 'H')) {
                updateAtt.run('W', monthKey, rec.employeeId, rec.day);
                syncAttendanceCompOffCredit({
                  monthKey,
                  employeeId: rec.employeeId,
                  day: rec.day,
                  status: 'W',
                  compOffDays: 0,
                });
              } else if (!holidaySet.has(dow) && rec.status === 'W') {
                updateAtt.run('P', monthKey, rec.employeeId, rec.day);
                syncAttendanceCompOffCredit({
                  monthKey,
                  employeeId: rec.employeeId,
                  day: rec.day,
                  status: 'P',
                  compOffDays: 0,
                });
              }
            }
          }
        }

        refreshMonthHashIfUnlocked(monthKey);
        addAuditLog(
          monthKey,
          'MONTH_CONFIG_UPDATE',
          msg(`${monthKey} মাসের বেতন সেটিংস আপডেট করা হয়েছে`, `Updated monthly salary settings for ${monthKey}`),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({
        monthConfig: getOrCreateMonthConfig(year, month),
        attendance: filterMonthAttendanceForUser(req.authUser, monthKey),
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('মাসের সেটিংস আপডেট করা যায়নি।', 'Failed to update monthly settings.')});
    }
  });

  app.post('/api/month-config/toggle-lock', requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা পুরো প্রতিষ্ঠানের মাস লক বা আনলক করতে পারবেন না।',
            'Department-scoped users cannot lock or unlock company-wide payroll months.'
          ),
        });
        return;
      }
      const year = Number(req.body.year);
      const month = Number(req.body.month);
      if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
        res.status(400).json({error: msg('সঠিক মাস ও বছর নির্বাচন করুন।', 'Select a valid month and year.')});
        return;
      }
      const lock = Boolean(req.body.lock);
      const monthKey = getMonthKey(year, month);
      const wasLocked = Boolean(getOrCreateMonthConfig(year, month).isLocked);

      let autoPostedEmis = {postedCount: 0, totalAmount: 0, skippedCount: 0};
      let autoPostedPf = {postedCount: 0, totalEmployeeShare: 0, totalEmployerShare: 0};
      let autoPostedArrears = {postedCount: 0, totalAmount: 0};
      let reversedLedgers = {reversedPfCount: 0, reversedEmiCount: 0, reversedArrearCount: 0};
      const actor = req.authUser?.username || 'system';

      db.exec('BEGIN IMMEDIATE');
      try {
        if (lock) {
          autoPostedEmis = applyMonthLoanEmis(monthKey, actor, null, {useExistingTransaction: true});
          if (autoPostedEmis.postedCount > 0) {
            addAuditLog(
              monthKey,
              'LOAN_EMIS_AUTO_POSTED_ON_LOCK',
              msg(
                `${monthKey} লক করার পূর্বে স্বয়ংক্রিয়ভাবে ${autoPostedEmis.postedCount}টি লোনের কিস্তি (${autoPostedEmis.totalAmount}) সমন্বয় করা হয়েছে`,
                `Auto-posted ${autoPostedEmis.postedCount} pending loan EMI(s) totaling ${autoPostedEmis.totalAmount} before locking ${monthKey}`
              ),
              req.authUser?.username || ''
            );
          }
          autoPostedPf = applyMonthPfContributions(monthKey, actor, null, {
            useExistingTransaction: true,
          });
          if (autoPostedPf.postedCount > 0) {
            addAuditLog(
              monthKey,
              'PF_AUTO_POSTED_ON_LOCK',
              `Auto-posted PF contributions for ${autoPostedPf.postedCount} employee(s) (Emp: ${autoPostedPf.totalEmployeeShare}, Er: ${autoPostedPf.totalEmployerShare})`,
              req.authUser?.username || ''
            );
          }
          autoPostedArrears = postPendingArrearsForMonth(monthKey);
          if (autoPostedArrears.postedCount > 0) {
            addAuditLog(
              monthKey,
              'ARREARS_AUTO_POSTED_ON_LOCK',
              `Auto-posted ${autoPostedArrears.postedCount} pending arrear(s) totaling ${autoPostedArrears.totalAmount}`,
              req.authUser?.username || ''
            );
          }
          freezeMonthPayrollSnapshots(monthKey, actor, true);
        } else {
          if (wasLocked) {
            reversedLedgers = reverseMonthAutoPostedLedgersTx(monthKey);
            if (
              reversedLedgers.reversedPfCount > 0 ||
              reversedLedgers.reversedEmiCount > 0 ||
              reversedLedgers.reversedArrearCount > 0
            ) {
              addAuditLog(
                monthKey,
                'MONTH_UNLOCK_LEDGERS_REVERSED',
                msg(
                  `${monthKey} আনলক করায় অটো-পোস্টকৃত PF (${reversedLedgers.reversedPfCount}), লোন কিস্তি (${reversedLedgers.reversedEmiCount}) এবং এরিয়ার (${reversedLedgers.reversedArrearCount}) রিভার্স করা হয়েছে`,
                  `Reversed auto-posted ledgers on unlock for ${monthKey}: PF=${reversedLedgers.reversedPfCount}, EMI=${reversedLedgers.reversedEmiCount}, Arrears=${reversedLedgers.reversedArrearCount}`
                ),
                req.authUser?.username || ''
              );
            }
          }
          clearMonthPayrollSnapshots(monthKey);
        }

        const hash = computeMonthDataHash(monthKey);
        db.prepare('UPDATE month_configs SET isLocked = ?, dataHash = ?, updatedAt = ? WHERE monthKey = ?').run(
          lock ? 1 : 0,
          hash,
          new Date().toISOString(),
          monthKey
        );

        addAuditLog(
          monthKey,
          lock ? 'MONTH_LOCKED' : 'MONTH_UNLOCKED',
          lock
            ? msg(`${monthKey} মাসের হিসাব চূড়ান্ত ও লক করা হয়েছে`, `Finalized and locked payroll for ${monthKey}`)
            : msg(`${monthKey} মাসের হিসাব সম্পাদনার জন্য আনলক করা হয়েছে`, `Unlocked payroll for editing in ${monthKey}`),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      bumpDataRevision();
      res.json({
        monthConfig: getOrCreateMonthConfig(year, month),
        autoPostedEmis,
        autoPostedPf,
        autoPostedArrears,
        reversedLedgers,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : msg('লক অবস্থা পরিবর্তন করা যায়নি।', 'Failed to toggle lock status.'),
      });
    }
  });

  // 6. Monthly Adjustments (Extra OT, 5 Bonuses, Other Deduction)
  app.put('/api/adjustments', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as Partial<MonthlyAdjustment>;
      const monthKey = sanitizeString(body.monthKey, 10);
      const employeeId = sanitizeString(body.employeeId, 40);
      if (!isValidMonthKey(monthKey) || !employeeId) {
        res.status(400).json({error: msg('মাস ও শ্রমিক নির্বাচন আবশ্যক।', 'Month and employee selection are required.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const canManageOt =
        req.authUser?.role === 'admin' ||
        hasModulePermission(req.authUser?.permissions, 'overtime', 'manage');
      const canManageBonus =
        req.authUser?.role === 'admin' ||
        hasModulePermission(req.authUser?.permissions, 'bonus', 'manage');

      const existingAdj = db
        .prepare('SELECT * FROM monthly_adjustments WHERE monthKey = ? AND employeeId = ?')
        .get(monthKey, employeeId) as unknown as MonthlyAdjustment | undefined;

      const disallowed = findDisallowedAdjustmentModification({
        canManageOt,
        canManageBonus,
        incoming: body,
        existing: existingAdj,
      });
      if (disallowed === 'overtime') {
        res.status(403).json({
          error: msg(
            'অতিরিক্ত ওভারটাইম (OT) পরিবর্তন করার অনুমতি আপনার রোলে নেই।',
            'Your role does not have permission to modify overtime adjustments.'
          ),
        });
        return;
      }
      if (disallowed === 'bonus') {
        res.status(403).json({
          error: msg(
            'বোনাস, ভাতা বা কর্তন পরিবর্তন করার অনুমতি আপনার রোলে নেই।',
            'Your role does not have permission to modify bonus or deduction adjustments.'
          ),
        });
        return;
      }

      const extraRegularOtHours = canManageOt
        ? assertNonNegativeNumber(body.extraRegularOtHours ?? 0, msg('অতিরিক্ত Regular OT', 'Extra Regular OT'))
        : Number(existingAdj?.extraRegularOtHours ?? 0);
      const extraHolidayOtHours = canManageOt
        ? assertNonNegativeNumber(body.extraHolidayOtHours ?? 0, msg('অতিরিক্ত Holiday OT', 'Extra Holiday OT'))
        : Number(existingAdj?.extraHolidayOtHours ?? 0);
      const attendanceBonusOverride = canManageBonus
        ? body.attendanceBonusOverride !== null &&
          body.attendanceBonusOverride !== undefined &&
          String(body.attendanceBonusOverride).trim() !== ''
          ? assertNonNegativeNumber(body.attendanceBonusOverride, 'Attendance Bonus')
          : null
        : existingAdj?.attendanceBonusOverride ?? null;
      const attendanceBonus = canManageBonus
        ? attendanceBonusOverride !== null
          ? attendanceBonusOverride
          : assertNonNegativeNumber(body.attendanceBonus ?? 0, 'Attendance Bonus')
        : Number(existingAdj?.attendanceBonus ?? 0);
      const festivalBonus = canManageBonus
        ? assertNonNegativeNumber(body.festivalBonus ?? 0, 'Festival Bonus')
        : Number(existingAdj?.festivalBonus ?? 0);
      const productionBonus = canManageBonus
        ? assertNonNegativeNumber(body.productionBonus ?? 0, 'Production Bonus')
        : Number(existingAdj?.productionBonus ?? 0);
      const nightAllowance = canManageBonus
        ? assertNonNegativeNumber(body.nightAllowance ?? 0, 'Night Allowance')
        : Number(existingAdj?.nightAllowance ?? 0);
      const otherBonus = canManageBonus
        ? assertNonNegativeNumber(body.otherBonus ?? 0, 'Other Bonus')
        : Number(existingAdj?.otherBonus ?? 0);
      const otherDeduction = canManageBonus
        ? assertNonNegativeNumber(body.otherDeduction ?? 0, 'Other Deduction')
        : Number(existingAdj?.otherDeduction ?? 0);
      const deductionNote = canManageBonus
        ? sanitizeString(body.deductionNote, 200)
        : String(existingAdj?.deductionNote || '');
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO monthly_adjustments (
          monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
          attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance,
          otherBonus, otherDeduction, deductionNote, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(monthKey, employeeId) DO UPDATE SET
          extraRegularOtHours = excluded.extraRegularOtHours,
          extraHolidayOtHours = excluded.extraHolidayOtHours,
          attendanceBonus = excluded.attendanceBonus,
          attendanceBonusOverride = excluded.attendanceBonusOverride,
          festivalBonus = excluded.festivalBonus,
          productionBonus = excluded.productionBonus,
          nightAllowance = excluded.nightAllowance,
          otherBonus = excluded.otherBonus,
          otherDeduction = excluded.otherDeduction,
          deductionNote = excluded.deductionNote,
          updatedAt = excluded.updatedAt`
      ).run(
        monthKey,
        employeeId,
        extraRegularOtHours,
        extraHolidayOtHours,
        attendanceBonus,
        attendanceBonusOverride,
        festivalBonus,
        productionBonus,
        nightAllowance,
        otherBonus,
        otherDeduction,
        deductionNote,
        now
      );

      refreshMonthHashIfUnlocked(monthKey);
      res.json({adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey)});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('সমন্বয় সংরক্ষণ করা যায়নি।', 'Failed to save adjustment.')});
    }
  });

  app.put('/api/adjustments/bulk', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        monthKey?: unknown;
        items?: Array<Partial<MonthlyAdjustment>>;
      };
      const monthKey = sanitizeString(body.monthKey, 10);
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন আবশ্যক।', 'Valid month selection (YYYY-MM) is required.')});
        return;
      }

      const lockCheck = checkMonthUnlocked(monthKey);
      if (!lockCheck.ok) {
        res.status(423).json({error: lockCheck.message});
        return;
      }

      if (!Array.isArray(body.items) || body.items.length === 0) {
        res.status(400).json({error: msg('আপডেট করার জন্য কমপক্ষে একটি কর্মীর তথ্য প্রয়োজন।', 'At least one employee item is required.')});
        return;
      }
      if (body.items.length > 10000) {
        res.status(400).json({error: msg('একসাথে সর্বোচ্চ ১০,০০০ জন কর্মীর ডাটা আপডেট করা যাবে।', 'Maximum 10,000 employee records can be updated at once.')});
        return;
      }

      const allEmps = listEmployees();
      const empById = new Map<string, Employee>();
      allEmps.forEach((e) => empById.set(e.employeeId, e));

      const canManageOt =
        req.authUser?.role === 'admin' ||
        hasModulePermission(req.authUser?.permissions, 'overtime', 'manage');
      const canManageBonus =
        req.authUser?.role === 'admin' ||
        hasModulePermission(req.authUser?.permissions, 'bonus', 'manage');

      const existingAdjMap = new Map<string, MonthlyAdjustment>();
      getMonthAdjustments(monthKey).forEach((a) => existingAdjMap.set(a.employeeId, a));

      for (const item of body.items) {
        const employeeId = sanitizeString(item.employeeId, 40);
        const emp = empById.get(employeeId);
        if (!emp) {
          res.status(404).json({error: msg(`অজানা শ্রমিক আইডি: ${employeeId || '(খালি)'}`, `Unknown employee ID: ${employeeId || '(empty)'}`)});
          return;
        }
        if (!assertDepartmentAccess(req, res, emp.department)) return;
        const disallowed = findDisallowedAdjustmentModification({
          canManageOt,
          canManageBonus,
          incoming: item,
          existing: existingAdjMap.get(employeeId),
        });
        if (disallowed === 'overtime') {
          res.status(403).json({
            error: msg(
              'অতিরিক্ত ওভারটাইম (OT) পরিবর্তন করার অনুমতি আপনার রোলে নেই।',
              'Your role does not have permission to modify overtime adjustments.'
            ),
          });
          return;
        }
        if (disallowed === 'bonus') {
          res.status(403).json({
            error: msg(
              'বোনাস, ভাতা বা কর্তন পরিবর্তন করার অনুমতি আপনার রোলে নেই।',
              'Your role does not have permission to modify bonus or deduction adjustments.'
            ),
          });
          return;
        }
      }

      const now = new Date().toISOString();
      const upsertStmt = db.prepare(
        `INSERT INTO monthly_adjustments (
          monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
          attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus, nightAllowance,
          otherBonus, otherDeduction, deductionNote, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(monthKey, employeeId) DO UPDATE SET
          extraRegularOtHours = excluded.extraRegularOtHours,
          extraHolidayOtHours = excluded.extraHolidayOtHours,
          attendanceBonus = excluded.attendanceBonus,
          attendanceBonusOverride = excluded.attendanceBonusOverride,
          festivalBonus = excluded.festivalBonus,
          productionBonus = excluded.productionBonus,
          nightAllowance = excluded.nightAllowance,
          otherBonus = excluded.otherBonus,
          otherDeduction = excluded.otherDeduction,
          deductionNote = excluded.deductionNote,
          updatedAt = excluded.updatedAt`
      );

      const validatedRows = body.items.map((item) => {
        const employeeId = sanitizeString(item.employeeId, 40);
        if (!employeeId) {
          throw new Error(msg('প্রতিটি সারিতে বৈধ কর্মী আইডি থাকতে হবে।', 'Each row must include a valid Employee ID.'));
        }
        const existingAdj = existingAdjMap.get(employeeId);
        const extraRegularOtHours = canManageOt
          ? assertNonNegativeNumber(
              item.extraRegularOtHours ?? 0,
              msg('অতিরিক্ত Regular OT', 'Extra Regular OT')
            )
          : Number(existingAdj?.extraRegularOtHours ?? 0);
        const extraHolidayOtHours = canManageOt
          ? assertNonNegativeNumber(
              item.extraHolidayOtHours ?? 0,
              msg('অতিরিক্ত Holiday OT', 'Extra Holiday OT')
            )
          : Number(existingAdj?.extraHolidayOtHours ?? 0);
        const attendanceBonusOverride = canManageBonus
          ? item.attendanceBonusOverride !== null &&
            item.attendanceBonusOverride !== undefined &&
            String(item.attendanceBonusOverride).trim() !== ''
            ? assertNonNegativeNumber(item.attendanceBonusOverride, 'Attendance Bonus')
            : null
          : existingAdj?.attendanceBonusOverride ?? null;
        const attendanceBonus = canManageBonus
          ? attendanceBonusOverride !== null
            ? attendanceBonusOverride
            : assertNonNegativeNumber(item.attendanceBonus ?? 0, 'Attendance Bonus')
          : Number(existingAdj?.attendanceBonus ?? 0);
        const festivalBonus = canManageBonus
          ? assertNonNegativeNumber(item.festivalBonus ?? 0, 'Festival Bonus')
          : Number(existingAdj?.festivalBonus ?? 0);
        const productionBonus = canManageBonus
          ? assertNonNegativeNumber(item.productionBonus ?? 0, 'Production Bonus')
          : Number(existingAdj?.productionBonus ?? 0);
        const nightAllowance = canManageBonus
          ? assertNonNegativeNumber(item.nightAllowance ?? 0, 'Night Allowance')
          : Number(existingAdj?.nightAllowance ?? 0);
        const otherBonus = canManageBonus
          ? assertNonNegativeNumber(item.otherBonus ?? 0, 'Other Bonus')
          : Number(existingAdj?.otherBonus ?? 0);
        const otherDeduction = canManageBonus
          ? assertNonNegativeNumber(item.otherDeduction ?? 0, 'Other Deduction')
          : Number(existingAdj?.otherDeduction ?? 0);
        const deductionNote = canManageBonus
          ? sanitizeString(item.deductionNote, 200)
          : String(existingAdj?.deductionNote || '');
        return {
          employeeId,
          extraRegularOtHours,
          extraHolidayOtHours,
          attendanceBonus,
          attendanceBonusOverride,
          festivalBonus,
          productionBonus,
          nightAllowance,
          otherBonus,
          otherDeduction,
          deductionNote,
        };
      });

      db.exec('BEGIN');
      try {
        for (const r of validatedRows) {
          upsertStmt.run(
            monthKey,
            r.employeeId,
            r.extraRegularOtHours,
            r.extraHolidayOtHours,
            r.attendanceBonus,
            r.attendanceBonusOverride,
            r.festivalBonus,
            r.productionBonus,
            r.nightAllowance,
            r.otherBonus,
            r.otherDeduction,
            r.deductionNote,
            now
          );
        }
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      refreshMonthHashIfUnlocked(monthKey);
      res.json({
        adjustments: filterMonthAdjustmentsForUser(req.authUser, monthKey),
        updatedCount: validatedRows.length,
      });
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('বাল্ক সমন্বয় সংরক্ষণ করা যায়নি।', 'Failed to save bulk adjustments.')});
    }
  });

  app.get('/api/salary/paged', (req: AuthenticatedRequest, res) => {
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
      const result = listSalaryPaged({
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
        rows: result.rows.map((r) => ({
          ...r,
          employee: redactEmployeeByPermissions(r.employee, empVisibility),
        })),
        totals: result.totals,
        total: result.total,
        overallTotal: result.overallTotal,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        departments: result.departments,
        sections: result.sections,
        designations: result.designations,
        isLocked: result.isLocked,
      });
    } catch {
      res.status(500).json({error: msg('বেতন শিট ডাটা লোড করা যায়নি।', 'Failed to load salary sheet data.')});
    }
  });

  app.get('/api/ot/paged', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = getMonthKey(year, month);
      const rawPageSize = String(req.query.pageSize || '25').trim().toLowerCase();
      const pageSize: number | 'all' = rawPageSize === 'all' ? 'all' : Number(rawPageSize);
      const page = Number(req.query.page) || 1;

      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const result = listOtPaged({
        monthKey,
        page,
        pageSize,
        search: sanitizeString(req.query.search, 120),
        department: sanitizeString(req.query.department, 80),
        section: sanitizeString(req.query.section, 80),
        designation: sanitizeString(req.query.designation, 80),
        category: sanitizeString(req.query.category, 20),
        shift: sanitizeString(req.query.shift, 24),
        condition: sanitizeString(req.query.condition, 24),
        allowedDepartments,
      });

      res.json({
        rows: result.rows.map((r) => ({
          ...r,
          employee: redactEmployeeByPermissions(r.employee, empVisibility),
        })),
        adjustments: result.adjustments,
        totals: result.totals,
        doubleOtRiskEmployeeIds: result.doubleOtRiskEmployeeIds,
        total: result.total,
        overallTotal: result.overallTotal,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        departments: result.departments,
        sections: result.sections,
        designations: result.designations,
        isLocked: result.isLocked,
      });
    } catch {
      res.status(500).json({error: msg('ওভারটাইম ডাটা লোড করা যায়নি।', 'Failed to load overtime data.')});
    }
  });

  app.get('/api/bonus/paged', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = getMonthKey(year, month);
      const rawPageSize = String(req.query.pageSize || '25').trim().toLowerCase();
      const pageSize: number | 'all' = rawPageSize === 'all' ? 'all' : Number(rawPageSize);
      const page = Number(req.query.page) || 1;

      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const result = listBonusPaged({
        monthKey,
        page,
        pageSize,
        search: sanitizeString(req.query.search, 120),
        department: sanitizeString(req.query.department, 80),
        section: sanitizeString(req.query.section, 80),
        designation: sanitizeString(req.query.designation, 80),
        category: sanitizeString(req.query.category, 20),
        shift: sanitizeString(req.query.shift, 24),
        condition: sanitizeString(req.query.condition, 24),
        allowedDepartments,
      });

      res.json({
        rows: result.rows.map((r) => ({
          ...r,
          employee: redactEmployeeByPermissions(r.employee, empVisibility),
        })),
        adjustments: result.adjustments,
        totals: result.totals,
        total: result.total,
        overallTotal: result.overallTotal,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        departments: result.departments,
        sections: result.sections,
        designations: result.designations,
        isLocked: result.isLocked,
      });
    } catch {
      res.status(500).json({error: msg('বোনাস ডাটা লোড করা যায়নি।', 'Failed to load bonus data.')});
    }
  });

  app.get('/api/payslip/:employeeId', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = sanitizeString(req.params.employeeId, 40);
      if (!employeeId) {
        res.status(400).json({error: msg('কর্মীর আইডি প্রয়োজন।', 'Employee ID is required.')});
        return;
      }
      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const now = new Date();
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = getMonthKey(year, month);

      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const result = getSingleEmployeePayslipData({
        monthKey,
        employeeId,
        allowedDepartments,
      });
      if (!result) {
        res.status(404).json({error: msg('এই মাসে কর্মীর বেতন স্লিপ পাওয়া যায়নি।', 'Payslip data not found for this month.')});
        return;
      }

      res.json({
        ...result,
        row: {
          ...result.row,
          employee: redactEmployeeByPermissions(result.row.employee, empVisibility),
        },
      });
    } catch {
      res.status(500).json({error: msg('বেতন স্লিপ ডাটা লোড করা যায়নি।', 'Failed to load payslip data.')});
    }
  });
}
