import {type Express} from 'express';
import {
  getAllowedDepartmentSet,
  isDepartmentAllowed,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  applyMonthLoanEmis,
  createLoan,
  deleteLoanRepayment,
  getEmployeeByEmployeeId,
  getLoanById,
  getOrCreateMonthConfig,
  listEmployees,
  listLoans,
  recordLoanRepayment,
  updateLoan,
} from '../db.ts';
import {isValidMonthKey} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {
  getMonthKey,
  type AuthUser,
  type Employee,
  type LoanRepaymentSource,
  type LoanStatus,
  type LoanType,
} from '../../src/shared/payrollEngine.ts';

export interface LoanRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

function isLoanMonthLocked(monthKey: string): boolean {
  const parts = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!parts) return false;
  const cfg = getOrCreateMonthConfig(Number(parts[1]), Number(parts[2]));
  return Boolean(cfg.isLocked);
}

export function registerLoanRoutes(app: Express, deps: LoanRouteDeps): void {
  const {msg, assertNonNegativeNumber, filterEmployeesForUser} = deps;

  // 7b. Advance & Loan (EMI) Management Endpoints
  app.get('/api/loans', (req: AuthenticatedRequest, res) => {
    try {
      const rawYear = Number(req.query.year);
      const rawMonth = Number(req.query.month);
      const monthKey =
        Number.isInteger(rawYear) &&
        rawYear >= 2000 &&
        rawYear <= 2100 &&
        Number.isInteger(rawMonth) &&
        rawMonth >= 1 &&
        rawMonth <= 12
          ? getMonthKey(rawYear, rawMonth)
          : undefined;

      const allLoans = listLoans({monthKey, includeRepayments: true});
      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

      let loans = allowedEmpIds ? allLoans.filter((l) => allowedEmpIds.has(l.employeeId)) : allLoans;

      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      if (statusFilter && ['active', 'paused', 'paid', 'cancelled'].includes(statusFilter)) {
        loans = loans.filter((l) => l.status === statusFilter);
      }
      const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
      if (typeFilter && ['advance', 'loan'].includes(typeFilter)) {
        loans = loans.filter((l) => l.loanType === typeFilter);
      }

      res.json({loans});
    } catch (err) {
      console.error('List loans error:', err);
      res.status(500).json({error: msg('লোন ও অগ্রিম তালিকা লোড করা যায়নি।', 'Failed to load loans and advances.')});
    }
  });

  app.post('/api/loans', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      if (!employeeId) {
        res.status(400).json({error: msg('অনুগ্রহ করে একজন কর্মী নির্বাচন করুন।', 'Please select an employee.')});
        return;
      }

      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!isDepartmentAllowed(req.authUser, emp.department)) {
        res.status(403).json({error: msg('এই ডিপার্টমেন্টের কর্মীর জন্য অনুমতি নেই।', 'Access denied for this employee department.')});
        return;
      }

      const loanType: LoanType = body.loanType === 'loan' ? 'loan' : 'advance';
      const principalAmount = assertNonNegativeNumber(body.principalAmount, msg('মোট পরিমাণ', 'Principal Amount'));
      const monthlyInstallment = assertNonNegativeNumber(body.monthlyInstallment, msg('মাসিক কিস্তি', 'Monthly Installment'));
      if (principalAmount <= 0) {
        res.status(400).json({error: msg('মোট পরিমাণ শূন্যের বেশি হতে হবে।', 'Principal amount must be greater than zero.')});
        return;
      }
      if (monthlyInstallment <= 0) {
        res.status(400).json({error: msg('মাসিক কিস্তি শূন্যের বেশি হতে হবে।', 'Monthly installment must be greater than zero.')});
        return;
      }
      const interestRatePercent =
        body.interestRatePercent !== undefined && body.interestRatePercent !== null && String(body.interestRatePercent).trim() !== ''
          ? assertNonNegativeNumber(body.interestRatePercent, msg('সুদের হার (%)', 'Interest Rate (%)'))
          : 0;
      if (interestRatePercent > 100) {
        res.status(400).json({error: msg('সুদের হার ১০০% এর বেশি হতে পারবে না।', 'Interest rate cannot exceed 100%.')});
        return;
      }
      const startMonthKey = String(body.startMonthKey || '').trim();
      if (!isValidMonthKey(startMonthKey)) {
        res.status(400).json({error: msg('শুরুর মাস সঠিক ফরম্যাটে (YYYY-MM) দিন।', 'Start month must be in YYYY-MM format.')});
        return;
      }
      const reason = String(body.reason || '').trim().slice(0, 300);

      const created = createLoan({
        employeeId,
        loanType,
        principalAmount,
        interestRatePercent,
        monthlyInstallment,
        startMonthKey,
        reason,
        createdBy: req.authUser?.username || '',
      });

      addAuditLog(
        startMonthKey,
        'LOAN_CREATED',
        `${loanType === 'loan' ? 'Loan' : 'Advance'} of ${created.principalAmount}${interestRatePercent > 0 ? ` (+${interestRatePercent}% = ${created.totalPayableAmount})` : ''} (EMI ${created.monthlyInstallment}) issued to ${employeeId}`,
        req.authUser?.username || ''
      );

      res.status(201).json({loan: created});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create loan.';
      res.status(400).json({error: message});
    }
  });

  app.post('/api/loans/apply-month', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const monthKey = String(body.monthKey || '').trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Valid month (YYYY-MM) is required.')});
        return;
      }
      if (isLoanMonthLocked(monthKey)) {
        res.status(409).json({error: msg('এই মাসটি লক করা আছে। কিস্তি পোস্ট করতে হলে আগে মাস আনলক করুন।', 'This month is locked. Unlock the month before posting EMIs.')});
        return;
      }

      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts
        ? new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId))
        : null;

      const result = applyMonthLoanEmis(monthKey, req.authUser?.username || '', allowedEmpIds);
      if (result.postedCount > 0) {
        addAuditLog(
          monthKey,
          'LOAN_EMIS_POSTED',
          `Posted ${result.postedCount} monthly EMI repayment(s) totaling ${result.totalAmount} for ${monthKey}`,
          req.authUser?.username || ''
        );
      }
      res.json(result);
    } catch (err) {
      console.error('Apply month EMIs error:', err);
      res.status(500).json({error: msg('মাসিক কিস্তি পোস্ট করা যায়নি।', 'Failed to post monthly EMIs.')});
    }
  });

  app.put('/api/loans/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ লোন আইডি।', 'Invalid loan ID.')});
        return;
      }
      const existing = getLoanById(id);
      if (!existing) {
        res.status(404).json({error: msg('লোন বা অগ্রিম পাওয়া যায়নি।', 'Loan record not found.')});
        return;
      }
      if (!isDepartmentAllowed(req.authUser, existing.department || '')) {
        res.status(403).json({error: msg('এই ডিপার্টমেন্টের রেকর্ড সম্পাদনার অনুমতি নেই।', 'Access denied for this department.')});
        return;
      }

      const body = req.body || {};
      const patch: {
        monthlyInstallment?: number;
        startMonthKey?: string;
        reason?: string;
        status?: LoanStatus;
      } = {};

      if (body.monthlyInstallment !== undefined) {
        const nextInst = assertNonNegativeNumber(body.monthlyInstallment, msg('মাসিক কিস্তি', 'Monthly Installment'));
        if (nextInst <= 0) {
          res.status(400).json({error: msg('মাসিক কিস্তি শূন্যের বেশি হতে হবে।', 'Monthly installment must be greater than zero.')});
          return;
        }
        patch.monthlyInstallment = nextInst;
      }
      if (body.startMonthKey !== undefined) {
        const mk = String(body.startMonthKey || '').trim();
        if (!isValidMonthKey(mk)) {
          res.status(400).json({error: msg('শুরুর মাস সঠিক ফরম্যাটে (YYYY-MM) দিন।', 'Start month must be in YYYY-MM format.')});
          return;
        }
        patch.startMonthKey = mk;
      }
      if (body.reason !== undefined) {
        patch.reason = String(body.reason || '').trim().slice(0, 300);
      }
      if (body.status !== undefined) {
        const s = String(body.status);
        if (!['active', 'paused', 'paid', 'cancelled'].includes(s)) {
          res.status(400).json({error: msg('অবৈধ স্ট্যাটাস।', 'Invalid loan status.')});
          return;
        }
        patch.status = s as LoanStatus;
      }

      const updated = updateLoan(id, patch);
      if (!updated) {
        res.status(404).json({error: msg('লোন রেকর্ড পাওয়া যায়নি।', 'Loan record not found.')});
        return;
      }

      addAuditLog(
        updated.startMonthKey,
        'LOAN_UPDATED',
        `Updated loan #${id} (${updated.employeeId}): status=${updated.status}, EMI=${updated.monthlyInstallment}`,
        req.authUser?.username || ''
      );
      res.json({loan: updated});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update loan.';
      res.status(400).json({error: message});
    }
  });

  app.post('/api/loans/:id/repayments', (req: AuthenticatedRequest, res) => {
    try {
      const loanId = Number(req.params.id);
      if (!Number.isInteger(loanId) || loanId <= 0) {
        res.status(400).json({error: msg('অবৈধ লোন আইডি।', 'Invalid loan ID.')});
        return;
      }
      const existing = getLoanById(loanId);
      if (!existing) {
        res.status(404).json({error: msg('লোন বা অগ্রিম পাওয়া যায়নি।', 'Loan record not found.')});
        return;
      }
      if (!isDepartmentAllowed(req.authUser, existing.department || '')) {
        res.status(403).json({error: msg('এই ডিপার্টমেন্টে পরিশোধ এন্ট্রির অনুমতি নেই।', 'Access denied for this department.')});
        return;
      }

      const body = req.body || {};
      const monthKey = String(body.monthKey || '').trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Valid month (YYYY-MM) is required.')});
        return;
      }
      const source: LoanRepaymentSource = body.source === 'payroll' ? 'payroll' : 'manual';
      if (source === 'payroll' && isLoanMonthLocked(monthKey)) {
        res.status(409).json({error: msg('এই মাসটি লক করা আছে। বেতন কর্তনের কিস্তি যোগ করতে আগে মাস আনলক করুন।', 'This month is locked. Unlock it before recording a payroll EMI.')});
        return;
      }
      const amount = assertNonNegativeNumber(body.amount, msg('পরিশোধের পরিমাণ', 'Repayment Amount'));
      if (amount <= 0) {
        res.status(400).json({error: msg('পরিশোধের পরিমাণ শূন্যের বেশি হতে হবে।', 'Repayment amount must be greater than zero.')});
        return;
      }

      const result = recordLoanRepayment({
        loanId,
        monthKey,
        amount,
        source,
        paymentMethod: String(body.paymentMethod || (source === 'payroll' ? 'Salary Deduction' : 'Cash')),
        note: String(body.note || ''),
        recordedBy: req.authUser?.username || '',
      });

      addAuditLog(
        monthKey,
        'LOAN_REPAYMENT_RECORDED',
        `Recorded ${source} repayment of ${result.repayment.amount} for loan #${loanId} (${existing.employeeId}), remaining=${result.loan.remainingBalance}`,
        req.authUser?.username || ''
      );

      res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to record repayment.';
      res.status(400).json({error: message});
    }
  });

  app.delete('/api/loans/:id/repayments/:repaymentId', (req: AuthenticatedRequest, res) => {
    try {
      const loanId = Number(req.params.id);
      const repaymentId = Number(req.params.repaymentId);
      if (!Number.isInteger(loanId) || loanId <= 0 || !Number.isInteger(repaymentId) || repaymentId <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
        return;
      }
      const existing = getLoanById(loanId);
      if (!existing) {
        res.status(404).json({error: msg('লোন রেকর্ড পাওয়া যায়নি।', 'Loan record not found.')});
        return;
      }
      if (!isDepartmentAllowed(req.authUser, existing.department || '')) {
        res.status(403).json({error: msg('এই ডিপার্টমেন্টের রেকর্ড মুছতে অনুমতি নেই।', 'Access denied for this department.')});
        return;
      }

      const rep = (existing.repayments || []).find((r) => r.id === repaymentId);
      if (!rep) {
        res.status(404).json({error: msg('পরিশোধের রেকর্ড পাওয়া যায়নি।', 'Repayment record not found.')});
        return;
      }
      if (rep.source === 'payroll' && isLoanMonthLocked(rep.monthKey)) {
        res.status(409).json({error: msg('লক করা মাসের বেতন কিস্তি বাতিল করা যাবে না।', 'Cannot undo a payroll EMI from a locked month.')});
        return;
      }

      const updated = deleteLoanRepayment(loanId, repaymentId);
      if (!updated) {
        res.status(404).json({error: msg('পরিশোধের রেকর্ড পাওয়া যায়নি।', 'Repayment record not found.')});
        return;
      }

      addAuditLog(
        rep.monthKey,
        'LOAN_REPAYMENT_UNDONE',
        `Undid ${rep.source} repayment of ${rep.amount} from loan #${loanId} (${existing.employeeId})`,
        req.authUser?.username || ''
      );
      res.json({loan: updated});
    } catch (err) {
      console.error('Delete loan repayment error:', err);
      res.status(500).json({error: msg('পরিশোধের রেকর্ড বাতিল করা যায়নি।', 'Failed to undo repayment.')});
    }
  });
}
