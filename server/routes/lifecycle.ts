import {type Express, type NextFunction, type Response} from 'express';
import {
  getAllowedDepartmentSet,
  requireReauth,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  applyDueScheduledIncrements,
  applyIncrementRecord,
  computeSettlementPreview,
  createIncrementRecord,
  deleteIncrementRecord,
  deleteSettlement,
  getSettlementById,
  listEmployees,
  listIncrements,
  listSettlements,
  revertIncrementRecord,
  saveSettlement,
} from '../db.ts';
import {sanitizeString} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {
  type AuthUser,
  type Employee,
  type IncrementChangeType,
  type SettlementSeparationType,
} from '../../src/shared/payrollEngine.ts';

export interface LifecycleRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerLifecycleRoutes(app: Express, deps: LifecycleRouteDeps): void {
  const {msg, assertNonNegativeNumber, assertDepartmentAccess, filterEmployeesForUser} = deps;

  // 7b-3. Increment & Promotion History Endpoints
  app.get('/api/increments', (req: AuthenticatedRequest, res) => {
    try {
      applyDueScheduledIncrements();
      const employeeId = typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : undefined;
      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

      let increments = listIncrements(employeeId || undefined);
      if (allowedEmpIds) {
        increments = increments.filter((inc) => allowedEmpIds.has(inc.employeeId));
      }
      res.json({increments});
    } catch (err) {
      console.error('List increments error:', err);
      res.status(500).json({error: msg('ইনক্রিমেন্ট ও পদোন্নতি ইতিহাস লোড করা যায়নি।', 'Failed to load increment history.')});
    }
  });

  app.post('/api/increments', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const rawType = String(body.changeType || 'increment');
      const changeType: IncrementChangeType =
        rawType === 'promotion' || rawType === 'both' || rawType === 'transfer'
          ? rawType
          : 'increment';
      const effectiveDate = String(body.effectiveDate || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
        res.status(400).json({error: msg('সঠিক কার্যকর তারিখ (YYYY-MM-DD) দিন।', 'Effective date must be YYYY-MM-DD.')});
        return;
      }

      const newBasic = assertNonNegativeNumber(body.newBasic ?? emp.basicSalary, 'New Basic Salary');
      const newHouseRent = assertNonNegativeNumber(body.newHouseRent ?? emp.houseRent, 'New House Rent');
      const newMedical = assertNonNegativeNumber(body.newMedical ?? emp.medicalAllowance, 'New Medical Allowance');
      const newTransport = assertNonNegativeNumber(body.newTransport ?? emp.transportAllowance, 'New Transport Allowance');
      const newOtherAllowance = assertNonNegativeNumber(body.newOtherAllowance ?? emp.otherAllowance, 'New Other Allowance');
      const newDesignation = sanitizeString(body.newDesignation, 80) || emp.designation;
      const newDepartment = sanitizeString(body.newDepartment, 80) || emp.department;
      if (!assertDepartmentAccess(req, res, newDepartment)) return;

      const newSalaryGradeId =
        body.newSalaryGradeId != null && Number.isInteger(Number(body.newSalaryGradeId)) && Number(body.newSalaryGradeId) > 0
          ? Number(body.newSalaryGradeId)
          : emp.salaryGradeId ?? null;

      const scheduleForEffectiveDate = Boolean(body.scheduleForEffectiveDate);
      const applyToProfile = scheduleForEffectiveDate ? false : body.applyToProfile !== false;
      const created = createIncrementRecord({
        employeeId,
        changeType,
        effectiveDate,
        newBasic,
        newHouseRent,
        newMedical,
        newTransport,
        newOtherAllowance,
        newDesignation,
        newDepartment,
        newSalaryGradeId,
        reason: String(body.reason || ''),
        applyToProfile,
        scheduleForEffectiveDate,
        recordedBy: req.authUser?.username || '',
      });

      addAuditLog(
        effectiveDate.slice(0, 7),
        created.status === 'scheduled' ? 'EMPLOYEE_INCREMENT_SCHEDULED' : 'EMPLOYEE_INCREMENT_RECORDED',
        `${created.status === 'scheduled' ? 'Scheduled' : 'Recorded'} ${changeType} for ${employeeId}: Gross ${created.prevGross} -> ${created.newGross}, Desig ${created.prevDesignation} -> ${created.newDesignation}`,
        req.authUser?.username || ''
      );
      res.status(201).json({increment: created});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ইনক্রিমেন্ট রেকর্ড সংরক্ষণ করা যায়নি।', 'Failed to record increment/promotion.')});
    }
  });

  app.post('/api/increments/:id/apply', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
        return;
      }
      const existing = listIncrements().find((i) => i.id === id);
      if (!existing) {
        res.status(404).json({error: msg('রেকর্ড পাওয়া যায়নি।', 'Record not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, existing.department || existing.newDepartment || '')) return;

      const updated = applyIncrementRecord(id);
      addAuditLog(
        updated.effectiveDate.slice(0, 7),
        'EMPLOYEE_INCREMENT_APPLIED',
        `Applied scheduled increment #${id} for ${updated.employeeId}`,
        req.authUser?.username || ''
      );
      res.json({increment: updated});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ইনক্রিমেন্ট প্রয়োগ করা যায়নি।', 'Failed to apply scheduled increment.')});
    }
  });

  app.post('/api/increments/:id/revert', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
        return;
      }
      const existing = listIncrements().find((i) => i.id === id);
      if (!existing) {
        res.status(404).json({error: msg('রেকর্ড পাওয়া যায়নি।', 'Record not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, existing.department || existing.newDepartment || '')) return;

      const updated = revertIncrementRecord(id);
      addAuditLog(
        updated.effectiveDate.slice(0, 7),
        'EMPLOYEE_INCREMENT_REVERTED',
        `Reverted increment #${id} for ${updated.employeeId}: Gross ${updated.newGross} -> ${updated.prevGross}`,
        req.authUser?.username || ''
      );
      res.json({increment: updated});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ইনক্রিমেন্ট রিভার্ট করা যায়নি।', 'Failed to revert increment.')});
    }
  });

  app.delete('/api/increments/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
        return;
      }
      const item = listIncrements().find((i) => i.id === id);
      if (!item) {
        res.status(404).json({error: msg('রেকর্ড পাওয়া যায়নি।', 'Record not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, item.department || item.newDepartment || '')) return;

      deleteIncrementRecord(id);
      addAuditLog(
        item.effectiveDate.slice(0, 7),
        'EMPLOYEE_INCREMENT_DELETED',
        `Deleted increment/promotion record #${id} for ${item.employeeId}`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(500).json({error: msg('রেকর্ড মুছা যায়নি।', 'Failed to delete record.')});
    }
  });

  // 7b-4. Full & Final Settlement Endpoints
  app.get('/api/settlements', (req: AuthenticatedRequest, res) => {
    try {
      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

      let settlements = listSettlements();
      if (allowedEmpIds) {
        settlements = settlements.filter((s) => allowedEmpIds.has(s.employeeId));
      }
      res.json({settlements});
    } catch (err) {
      console.error('List settlements error:', err);
      res.status(500).json({error: msg('চূড়ান্ত হিসাবের তালিকা লোড করা যায়নি।', 'Failed to load settlements.')});
    }
  });

  app.get('/api/settlements/preview', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = String(req.query.employeeId || '').trim();
      const lastWorkingDay = String(req.query.lastWorkingDay || '').trim();
      const leaveEncashmentDivisor: 30 | 26 = Number(req.query.divisor) === 26 ? 26 : 30;
      if (!employeeId || !lastWorkingDay) {
        res.status(400).json({error: msg('কর্মী এবং শেষ কর্মদিবস নির্বাচন করুন।', 'Employee and last working day are required.')});
        return;
      }
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const preview = computeSettlementPreview(employeeId, lastWorkingDay, leaveEncashmentDivisor);
      res.json({preview});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('হিসাব প্রিভিউ তৈরি করা যায়নি।', 'Failed to compute settlement preview.')});
    }
  });

  app.post(
    '/api/settlements',
    (req: AuthenticatedRequest, res: Response, next: NextFunction) =>
      req.body?.finalize ? requireReauth()(req, res, next) : next(),
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const body = req.body || {};
        const employeeId = String(body.employeeId || '').trim();
        const emp = listEmployees().find((e) => e.employeeId === employeeId);
        if (!emp) {
          res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
          return;
        }
        if (!assertDepartmentAccess(req, res, emp.department)) return;

        const rawSep = String(body.separationType || 'resigned');
        const separationType: SettlementSeparationType =
          rawSep === 'terminated' || rawSep === 'retired' || rawSep === 'other' ? rawSep : 'resigned';
        const leaveEncashmentDivisor: 30 | 26 = Number(body.leaveEncashmentDivisor) === 26 ? 26 : 30;

        const saved = saveSettlement({
          id: body.id ? Number(body.id) : undefined,
          employeeId,
          separationType,
          lastWorkingDay: String(body.lastWorkingDay || '').trim(),
          workedDaysInMonth: assertNonNegativeNumber(body.workedDaysInMonth ?? 0, 'Worked Days'),
          payableDaysInMonth: assertNonNegativeNumber(body.payableDaysInMonth ?? 30, 'Payable Days'),
          proRataBasic: assertNonNegativeNumber(body.proRataBasic ?? 0, 'Pro-rata Basic'),
          proRataGross: assertNonNegativeNumber(body.proRataGross ?? 0, 'Pro-rata Salary'),
          overtimeAmount: assertNonNegativeNumber(body.overtimeAmount ?? 0, 'Overtime Amount'),
          bonusAmount: assertNonNegativeNumber(body.bonusAmount ?? 0, 'Bonus Amount'),
          leaveEncashmentDays: assertNonNegativeNumber(body.leaveEncashmentDays ?? 0, 'Leave Encashment Days'),
          leaveEncashmentDivisor,
          leaveEncashmentAmount: assertNonNegativeNumber(body.leaveEncashmentAmount ?? 0, 'Leave Encashment'),
          serviceBenefitAmount: assertNonNegativeNumber(body.serviceBenefitAmount ?? 0, 'Service Benefit'),
          otherAddition: assertNonNegativeNumber(body.otherAddition ?? 0, 'Other Addition'),
          pfPayoutAmount: assertNonNegativeNumber(body.pfPayoutAmount ?? 0, 'PF Payout'),
          attendanceDeduction: assertNonNegativeNumber(body.attendanceDeduction ?? 0, 'Attendance Deduction'),
          loanRecoveryAmount: assertNonNegativeNumber(body.loanRecoveryAmount ?? 0, 'Loan Recovery'),
          taxDeduction: assertNonNegativeNumber(body.taxDeduction ?? 0, 'Tax / TDS Deduction'),
          otherDeduction: assertNonNegativeNumber(body.otherDeduction ?? 0, 'Other Deduction'),
          note: String(body.note || ''),
          finalize: Boolean(body.finalize),
          settleLoans: body.settleLoans !== false,
          settlePf: body.settlePf !== false,
          deactivateEmployee: body.deactivateEmployee !== false,
          actorUsername: req.authUser?.username || '',
        });

        addAuditLog(
          saved.settlementMonthKey,
          saved.status === 'finalized' ? 'SETTLEMENT_FINALIZED' : 'SETTLEMENT_SAVED',
          `Full & Final Settlement #${saved.id} for ${saved.employeeId} (${saved.status}): Net=${saved.netPayable}, LoanRecovery=${saved.loanRecoveryAmount}`,
          req.authUser?.username || ''
        );
        res.status(body.id ? 200 : 201).json({settlement: saved});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : msg('চূড়ান্ত হিসাব সংরক্ষণ করা যায়নি।', 'Failed to save settlement.')});
      }
    }
  );

  app.delete('/api/settlements/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
        return;
      }
      const existing = getSettlementById(id);
      if (!existing) {
        res.status(404).json({error: msg('চূড়ান্ত হিসাব পাওয়া যায়নি।', 'Settlement not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, existing.department || '')) return;

      deleteSettlement(id);
      addAuditLog(
        existing.settlementMonthKey,
        'SETTLEMENT_DELETED',
        `Deleted draft settlement #${id} for ${existing.employeeId}`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('চূড়ান্ত হিসাব মুছা যায়নি।', 'Failed to delete settlement.')});
    }
  });
}
