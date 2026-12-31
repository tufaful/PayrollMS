import {type Express, type Response} from 'express';
import {
  getAllowedDepartmentSet,
  isDepartmentAllowed,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  addManualPfEntry,
  applyMonthPfContributions,
  createSalaryArrear,
  deletePfEntry,
  deleteRecurringItem,
  deleteSalaryArrear,
  deleteTdsChallan,
  distributePfProfit,
  getPfEntryById,
  getRecurringItemById,
  getSalaryArrearById,
  getTdsChallanById,
  listEmployees,
  listPfLedger,
  listRecurringItems,
  listSalaryArrears,
  listTdsChallans,
  recordPfWithdrawal,
  saveRecurringItem,
  saveTdsChallan,
} from '../db.ts';
import {isValidMonthKey} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {type AuthUser, type Employee} from '../../src/shared/payrollEngine.ts';

export interface AdjustmentsComplianceRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  checkMonthUnlocked: (monthKey: string) => {ok: boolean; message?: string};
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerAdjustmentsComplianceRoutes(
  app: Express,
  deps: AdjustmentsComplianceRouteDeps
): void {
  const {
    msg,
    assertNonNegativeNumber,
    assertDepartmentAccess,
    checkMonthUnlocked,
    filterEmployeesForUser,
  } = deps;

  // =========================================================================
  // 7b-3. Recurring Allowances & Deductions
  // =========================================================================
  app.get('/api/recurring-items', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
      const items = listRecurringItems(employeeId);
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      res.json({
        items: allowedDepts
          ? items.filter((i) => !i.department || isDepartmentAllowed(req.authUser, i.department))
          : items,
      });
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load recurring items.'});
    }
  });

  app.post('/api/recurring-items', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const item = saveRecurringItem({
        id: body.id ? Number(body.id) : undefined,
        employeeId,
        itemType: body.itemType === 'deduction' ? 'deduction' : 'allowance',
        name: String(body.name || ''),
        calcMode: body.calcMode === 'percent_basic' ? 'percent_basic' : 'fixed',
        amount: assertNonNegativeNumber(body.amount, 'Amount'),
        startMonthKey: String(body.startMonthKey || new Date().toISOString().slice(0, 7)),
        endMonthKey: body.endMonthKey ? String(body.endMonthKey) : null,
        isActive: body.isActive !== false,
        note: String(body.note || ''),
        actorUsername: req.authUser?.username || '',
      });
      addAuditLog(item.startMonthKey, 'RECURRING_ITEM_SAVED', `Recurring ${item.itemType} "${item.name}" (${item.amount}) for ${employeeId}`, req.authUser?.username || '');
      res.status(body.id ? 200 : 201).json({item});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save recurring item.'});
    }
  });

  app.delete('/api/recurring-items/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: 'Invalid ID.'});
        return;
      }
      const existing = getRecurringItemById(id);
      if (!existing) {
        res.status(404).json({error: msg('রিকারিং আইটেম পাওয়া যায়নি।', 'Recurring item not found.')});
        return;
      }
      if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
      deleteRecurringItem(id);
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete recurring item.'});
    }
  });

  // =========================================================================
  // 7b-4. Salary Arrears
  // =========================================================================
  app.get('/api/arrears', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
      const status = req.query.status === 'pending' || req.query.status === 'posted' ? req.query.status : undefined;
      const items = listSalaryArrears({employeeId, status});
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      res.json({
        arrears: allowedDepts
          ? items.filter((a) => !a.department || isDepartmentAllowed(req.authUser, a.department))
          : items,
      });
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load salary arrears.'});
    }
  });

  app.post('/api/arrears', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const targetMonthKey = String(body.targetMonthKey || new Date().toISOString().slice(0, 7)).trim();
      if (!isValidMonthKey(targetMonthKey)) {
        res.status(400).json({error: msg('সঠিক লক্ষ্য মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid target month (YYYY-MM).')});
        return;
      }
      const lock = checkMonthUnlocked(targetMonthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
      const arrear = createSalaryArrear({
        employeeId,
        fromDate: String(body.fromDate || ''),
        toDate: String(body.toDate || ''),
        monthsCount: assertNonNegativeNumber(body.monthsCount ?? 1, 'Months'),
        monthlyDiff: Number(body.monthlyDiff) || 0,
        amount: assertNonNegativeNumber(body.amount, 'Amount'),
        targetMonthKey,
        note: String(body.note || ''),
        createdBy: req.authUser?.username || '',
      });
      addAuditLog(arrear.targetMonthKey, 'ARREAR_CREATED', `Created arrear ${arrear.amount} for ${employeeId}`, req.authUser?.username || '');
      res.status(201).json({arrear});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to create arrear.'});
    }
  });

  app.delete('/api/arrears/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: 'Invalid ID.'});
        return;
      }
      const existing = getSalaryArrearById(id);
      if (!existing) {
        res.status(404).json({error: msg('বকেয়া রেকর্ড পাওয়া যায়নি।', 'Salary arrear not found.')});
        return;
      }
      if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
      if (isValidMonthKey(existing.targetMonthKey)) {
        const lock = checkMonthUnlocked(existing.targetMonthKey);
        if (!lock.ok) {
          res.status(409).json({error: lock.message});
          return;
        }
      }
      deleteSalaryArrear(id);
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete arrear.'});
    }
  });

  // =========================================================================
  // 7b-5. Provident Fund (PF) Ledger
  // =========================================================================
  app.get('/api/pf-ledger', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
      const monthKey = req.query.monthKey ? String(req.query.monthKey) : undefined;
      const entries = listPfLedger({employeeId, monthKey});
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      res.json({
        entries: allowedDepts
          ? entries.filter((e) => !e.department || isDepartmentAllowed(req.authUser, e.department))
          : entries,
      });
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load PF ledger.'});
    }
  });

  app.post('/api/pf-ledger', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const monthKey = String(body.monthKey || new Date().toISOString().slice(0, 7)).trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
        return;
      }
      const lock = checkMonthUnlocked(monthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
      const entry = addManualPfEntry({
        monthKey,
        employeeId,
        employeeShare: Number(body.employeeShare) || 0,
        employerShare: Number(body.employerShare) || 0,
        note: String(body.note || ''),
        recordedBy: req.authUser?.username || '',
      });
      addAuditLog(entry.monthKey, 'PF_ENTRY_ADDED', `Manual PF entry for ${employeeId}: Emp=${entry.employeeShare}, Er=${entry.employerShare}`, req.authUser?.username || '');
      res.status(201).json({entry});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to add PF entry.'});
    }
  });

  app.post('/api/pf-ledger/apply-month', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = String(req.body?.monthKey || '').trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Select a valid month.')});
        return;
      }
      const lock = checkMonthUnlocked(monthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts
        ? new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId))
        : null;
      const result = applyMonthPfContributions(monthKey, req.authUser?.username || '', allowedEmpIds);
      addAuditLog(
        monthKey,
        'PF_MONTH_POSTED',
        `Posted monthly PF contributions for ${result.postedCount} employee(s) (Emp: ${result.totalEmployeeShare}, Er: ${result.totalEmployerShare})`,
        req.authUser?.username || ''
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to post PF contributions.'});
    }
  });

  app.post('/api/pf-ledger/distribute-profit', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const monthKey = String(body.monthKey || '').trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
        return;
      }
      const lock = checkMonthUnlocked(monthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
      const totalProfitAmount = Number(body.totalProfitAmount);
      if (!Number.isFinite(totalProfitAmount) || totalProfitAmount <= 0) {
        res.status(400).json({error: msg('মুনাফা/সুদের পরিমাণ অবশ্যই ০ এর বেশি হতে হবে।', 'Profit / interest amount must be greater than zero.')});
        return;
      }
      const method = body.method === 'equal' ? 'equal' : 'proportional';
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts
        ? new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId))
        : null;
      const result = distributePfProfit({
        monthKey,
        totalProfitAmount,
        method,
        note: String(body.note || ''),
        recordedBy: req.authUser?.username || '',
        allowedEmployeeIds: allowedEmpIds,
      });
      addAuditLog(
        monthKey,
        'PF_PROFIT_DISTRIBUTED',
        `Distributed PF profit (${method}) total=${result.totalDistributed} across ${result.distributedCount} member(s) (Emp: ${result.totalEmployeeProfit}, Er: ${result.totalEmployerProfit})`,
        req.authUser?.username || ''
      );
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to distribute PF profit.'});
    }
  });

  app.post('/api/pf-ledger/withdraw', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = listEmployees().find((e) => e.employeeId === employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const monthKey = String(body.monthKey || new Date().toISOString().slice(0, 7)).trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
        return;
      }
      const lock = checkMonthUnlocked(monthKey);
      if (!lock.ok) {
        res.status(409).json({error: lock.message});
        return;
      }
      const entry = recordPfWithdrawal({
        monthKey,
        employeeId,
        employeeShare: Number(body.employeeShare) || 0,
        employerShare: Number(body.employerShare) || 0,
        note: String(body.note || ''),
        recordedBy: req.authUser?.username || '',
      });
      addAuditLog(
        entry.monthKey,
        'PF_WITHDRAWAL_RECORDED',
        `PF withdrawal for ${employeeId}: Emp=${entry.employeeShare}, Er=${entry.employerShare}`,
        req.authUser?.username || ''
      );
      res.status(201).json({entry});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to record PF withdrawal.'});
    }
  });

  app.delete('/api/pf-ledger/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: 'Invalid ID.'});
        return;
      }
      const existing = getPfEntryById(id);
      if (!existing) {
        res.status(404).json({error: msg('PF এন্ট্রি পাওয়া যায়নি।', 'PF ledger entry not found.')});
        return;
      }
      if (existing.department && !assertDepartmentAccess(req, res, existing.department)) return;
      if (isValidMonthKey(existing.monthKey)) {
        const lock = checkMonthUnlocked(existing.monthKey);
        if (!lock.ok) {
          res.status(409).json({error: lock.message});
          return;
        }
      }
      deletePfEntry(id);
      addAuditLog(
        existing.monthKey,
        'PF_ENTRY_DELETED',
        `Deleted PF entry #${id} (${existing.source}) for ${existing.employeeId}`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete PF entry.'});
    }
  });

  // =========================================================================
  // 7b-6. TDS Challans / Treasury Deposit Tracker
  // =========================================================================
  app.get('/api/tds-challans', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.json({challans: []});
        return;
      }
      const monthKey = req.query.monthKey ? String(req.query.monthKey).trim() : undefined;
      if (monthKey && !isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) দিন।', 'Provide a valid month (YYYY-MM).')});
        return;
      }
      res.json({challans: listTdsChallans({monthKey})});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to load TDS challans.'});
    }
  });

  app.post('/api/tds-challans', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'কোম্পানি-ভিত্তিক TDS চালান পরিচালনা করতে সম্পূর্ণ অ্যাক্সেস প্রয়োজন।',
            'Full company access is required to manage treasury TDS challans.'
          ),
        });
        return;
      }
      const body = req.body || {};
      const monthKey = String(body.monthKey || '').trim();
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস (YYYY-MM) নির্বাচন করুন।', 'Select a valid month (YYYY-MM).')});
        return;
      }
      const depositDate = String(body.depositDate || '').trim();
      if (depositDate && !/^\d{4}-\d{2}-\d{2}$/.test(depositDate)) {
        res.status(400).json({error: msg('সঠিক জমার তারিখ (YYYY-MM-DD) দিন।', 'Provide a valid deposit date (YYYY-MM-DD).')});
        return;
      }
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount < 0) {
        res.status(400).json({error: msg('সঠিক জমার পরিমাণ লিখুন।', 'Enter a valid non-negative deposit amount.')});
        return;
      }
      const status = body.status === 'pending' ? 'pending' : 'deposited';
      const id = body.id !== undefined && body.id !== null && body.id !== '' ? Number(body.id) : null;
      if (id !== null && (!Number.isInteger(id) || id <= 0)) {
        res.status(400).json({error: 'Invalid challan ID.'});
        return;
      }
      if (status === 'deposited' && !String(body.challanNumber || '').trim()) {
        res.status(400).json({
          error: msg('জমা দেওয়া চালানের জন্য চালান নম্বর দিন।', 'Challan number is required when status is Deposited.'),
        });
        return;
      }
      const challan = saveTdsChallan({
        id,
        monthKey,
        challanNumber: String(body.challanNumber || ''),
        depositDate,
        bankName: String(body.bankName || ''),
        branchName: String(body.branchName || ''),
        amount,
        employeeCount: Number(body.employeeCount) || 0,
        status,
        note: String(body.note || ''),
        recordedBy: req.authUser?.username || '',
      });
      addAuditLog(
        challan.monthKey,
        id ? 'TDS_CHALLAN_UPDATED' : 'TDS_CHALLAN_CREATED',
        `${id ? 'Updated' : 'Recorded'} TDS challan ${challan.challanNumber || '(pending)'} amount=${challan.amount} (${challan.status})`,
        req.authUser?.username || ''
      );
      res.status(id ? 200 : 201).json({challan});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save TDS challan.'});
    }
  });

  app.delete('/api/tds-challans/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'কোম্পানি-ভিত্তিক TDS চালান মুছতে সম্পূর্ণ অ্যাক্সেস প্রয়োজন।',
            'Full company access is required to delete treasury TDS challans.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: 'Invalid ID.'});
        return;
      }
      const existing = getTdsChallanById(id);
      if (!existing) {
        res.status(404).json({error: msg('TDS চালান রেকর্ড পাওয়া যায়নি।', 'TDS challan record not found.')});
        return;
      }
      deleteTdsChallan(id);
      addAuditLog(
        existing.monthKey,
        'TDS_CHALLAN_DELETED',
        `Deleted TDS challan #${id} (${existing.challanNumber || 'pending'}) amount=${existing.amount}`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete TDS challan.'});
    }
  });
}
