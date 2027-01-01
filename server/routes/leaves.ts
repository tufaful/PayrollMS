import {type Express, type Response} from 'express';
import {
  getAllowedDepartmentSet,
  isDepartmentAllowed,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  addBulkLeaveCredits,
  addLeaveCredit,
  computeEmployeeLeaveBalances,
  createLeaveRequest,
  deleteLeaveCredit,
  deleteLeaveRequest,
  deleteLeaveType,
  executeAnnualLeaveCarryForward,
  getEmployeeByEmployeeId,
  getLeaveCreditById,
  getLeaveQuotaConfig,
  getLeaveRequestById,
  listEmployees,
  listLeaveCredits,
  listLeaveRequests,
  listLeaveTypes,
  previewAnnualLeaveCarryForward,
  previewLeaveRequestDays,
  saveLeaveQuotaConfig,
  saveLeaveType,
  updateLeaveRequestStatus,
} from '../db.ts';
import type {MessageFn} from '../rbac.ts';
import {isValidYmdDate, parseValidYear} from '../httpHelpers.ts';
import {
  getMonthKey,
  type AuthUser,
  type Employee,
  type LeaveStatus,
  type LeaveType,
} from '../../src/shared/payrollEngine.ts';

export interface LeaveRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerLeaveRoutes(app: Express, deps: LeaveRouteDeps): void {
  const {msg, assertNonNegativeNumber, assertDepartmentAccess, filterEmployeesForUser} = deps;

  // 7b-2. Leave Management Endpoints
  app.get('/api/leaves', (req: AuthenticatedRequest, res) => {
    try {
      const rawYear = Number(req.query.year);
      const year =
        Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
          ? rawYear
          : new Date().getFullYear();

      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : null;

      const quota = getLeaveQuotaConfig(year);
      let requests = listLeaveRequests(year);
      if (allowedEmpIds) {
        requests = requests.filter((r) => allowedEmpIds.has(r.employeeId));
      }
      const balances = computeEmployeeLeaveBalances(year, scopedEmployees);
      res.json({year, quota, requests, balances});
    } catch (err) {
      console.error('List leaves error:', err);
      res.status(500).json({error: msg('ছুটির তথ্য লোড করা যায়নি।', 'Failed to load leave records.')});
    }
  });

  app.put('/api/leaves/quotas', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা গ্লোবাল ছুটির কোটা পরিবর্তন করতে পারবেন না।',
            'Department-scoped users cannot modify global leave quotas.'
          ),
        });
        return;
      }
      const body = req.body || {};
      const year = parseValidYear(body.year);
      if (year === null) {
        res.status(400).json({error: msg('সঠিক বছর নির্বাচন করুন (২০০০–২১০০)।', 'Valid year (2000–2100) is required.')});
        return;
      }
      const annualQuota = assertNonNegativeNumber(body.annualQuota ?? 18, 'Annual Quota');
      const casualQuota = assertNonNegativeNumber(body.casualQuota ?? 10, 'Casual Quota');
      const sickQuota = assertNonNegativeNumber(body.sickQuota ?? 14, 'Sick Quota');

      const quota = saveLeaveQuotaConfig({year, annualQuota, casualQuota, sickQuota});
      addAuditLog(
        getMonthKey(year, 1),
        'LEAVE_QUOTA_UPDATED',
        `Updated ${year} leave quotas: Annual=${quota.annualQuota}, Casual=${quota.casualQuota}, Sick=${quota.sickQuota}`,
        req.authUser?.username || ''
      );
      res.json({quota});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('কোটা সংরক্ষণ করা যায়নি।', 'Failed to update leave quotas.')});
    }
  });

  app.get('/api/leaves/carry-forward/preview', (req: AuthenticatedRequest, res) => {
    try {
      const hasTarget = req.query.targetYear !== undefined && String(req.query.targetYear).trim() !== '';
      const targetYear = hasTarget ? parseValidYear(req.query.targetYear) : new Date().getFullYear();
      if (targetYear === null) {
        res.status(400).json({error: msg('সঠিক টার্গেট বছর নির্বাচন করুন (২০০০–২১০০)।', 'Valid target year (2000–2100) is required.')});
        return;
      }
      const hasSource = req.query.sourceYear !== undefined && String(req.query.sourceYear).trim() !== '';
      const sourceYear = hasSource ? parseValidYear(req.query.sourceYear) : targetYear - 1;
      if (sourceYear === null || sourceYear >= targetYear) {
        res.status(400).json({
          error: msg(
            'সোর্স বছর অবশ্যই টার্গেট বছরের আগের একটি বৈধ বছর (২০০০–২১০০) হতে হবে।',
            'Source year must be a valid year (2000–2100) earlier than target year.'
          ),
        });
        return;
      }
      const rawMax = req.query.maxCarryDays !== undefined ? Number(req.query.maxCarryDays) : 0;
      if (req.query.maxCarryDays !== undefined && (!Number.isFinite(rawMax) || rawMax < 0)) {
        res.status(400).json({error: msg('সর্বোচ্চ ক্যারি-ফরওয়ার্ড দিন অবৈধ।', 'Invalid max carry-forward days.')});
        return;
      }
      const maxCarryDays = Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : 0;

      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : undefined;

      const preview = previewAnnualLeaveCarryForward(sourceYear, targetYear, maxCarryDays, allowedEmpIds);
      res.json({preview});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ক্যারি-ফরওয়ার্ড হিসাব করা যায়নি।', 'Failed to preview leave carry-forward.')});
    }
  });

  app.post('/api/leaves/carry-forward', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const hasTarget = body.targetYear !== undefined && String(body.targetYear).trim() !== '';
      const targetYear = hasTarget ? parseValidYear(body.targetYear) : new Date().getFullYear();
      if (targetYear === null) {
        res.status(400).json({error: msg('সঠিক টার্গেট বছর নির্বাচন করুন (২০০০–২১০০)।', 'Valid target year (2000–2100) is required.')});
        return;
      }
      const hasSource = body.sourceYear !== undefined && String(body.sourceYear).trim() !== '';
      const sourceYear = hasSource ? parseValidYear(body.sourceYear) : targetYear - 1;
      if (sourceYear === null || sourceYear >= targetYear) {
        res.status(400).json({
          error: msg(
            'সোর্স বছর অবশ্যই টার্গেট বছরের আগের একটি বৈধ বছর (২০০০–২১০০) হতে হবে।',
            'Source year must be a valid year (2000–2100) earlier than target year.'
          ),
        });
        return;
      }
      const maxCarryDays =
        body.maxCarryDays !== undefined && body.maxCarryDays !== ''
          ? assertNonNegativeNumber(body.maxCarryDays, 'Max Carry-Forward Days')
          : 0;

      const scopedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      const allowedEmpIds = allowedDepts ? new Set(scopedEmployees.map((e) => e.employeeId)) : undefined;

      const result = executeAnnualLeaveCarryForward({
        sourceYear,
        targetYear,
        maxCarryDays,
        grantedBy: req.authUser?.username || '',
        allowedEmployeeIds: allowedEmpIds,
      });

      if (result.createdCount > 0) {
        addAuditLog(
          getMonthKey(targetYear, 1),
          'LEAVE_CARRY_FORWARD',
          `Carried forward ${result.totalDaysCredited} unused annual leave day(s) from ${sourceYear} to ${targetYear} for ${result.createdCount} employee(s) (cap=${maxCarryDays || 'unlimited'})`,
          req.authUser?.username || ''
        );
      }
      res.status(201).json({result});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ছুটি ক্যারি-ফরওয়ার্ড করা যায়নি।', 'Failed to execute leave carry-forward.')});
    }
  });

  app.post('/api/leaves/preview-days', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const leaveType: LeaveType = String(body.leaveType || 'casual').trim().toLowerCase() || 'casual';
      const startDate = String(body.startDate || '').trim();
      const endDate = String(body.endDate || '').trim();
      if (!isValidYmdDate(startDate) || !isValidYmdDate(endDate) || endDate < startDate) {
        res.status(400).json({
          error: msg(
            'শুরুর ও শেষের তারিখ সঠিক YYYY-MM-DD ফরম্যাটে দিন এবং শেষের তারিখ শুরুর আগে হতে পারবে না।',
            'Provide valid start and end dates (YYYY-MM-DD), with end date on or after start date.'
          ),
        });
        return;
      }
      const isHalfDay = Boolean(body.isHalfDay);
      const excludeHolidays = body.excludeHolidays !== false;

      const preview = previewLeaveRequestDays({
        employeeId,
        leaveType,
        startDate,
        endDate,
        isHalfDay,
        excludeHolidays,
      });
      res.json({preview});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('দিন গণনা করা যায়নি।', 'Failed to preview leave days.')});
    }
  });

  app.post('/api/leaves', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const leaveType: LeaveType = String(body.leaveType || 'casual').trim().toLowerCase() || 'casual';
      const startDate = String(body.startDate || '').trim();
      const endDate = String(body.endDate || '').trim();
      if (!isValidYmdDate(startDate) || !isValidYmdDate(endDate) || endDate < startDate) {
        res.status(400).json({
          error: msg(
            'শুরুর ও শেষের তারিখ সঠিক YYYY-MM-DD ফরম্যাটে দিন এবং শেষের তারিখ শুরুর আগে হতে পারবে না।',
            'Provide valid start and end dates (YYYY-MM-DD), with end date on or after start date.'
          ),
        });
        return;
      }
      const isHalfDay = Boolean(body.isHalfDay);
      const excludeHolidays = body.excludeHolidays !== false;
      const totalDays =
        !isHalfDay && body.totalDays !== undefined && body.totalDays !== ''
          ? assertNonNegativeNumber(body.totalDays, msg('ছুটির দিনসংখ্যা', 'Leave Days'))
          : undefined;
      const autoApprove = Boolean(body.autoApprove);
      const syncAttendance = body.syncAttendance !== false;

      const result = createLeaveRequest({
        employeeId,
        leaveType,
        startDate,
        endDate,
        totalDays,
        isHalfDay,
        excludeHolidays,
        reason: String(body.reason || ''),
        autoApprove,
        syncAttendance,
        createdBy: req.authUser?.username || '',
      });

      addAuditLog(
        startDate.slice(0, 7),
        autoApprove ? 'LEAVE_APPROVED' : 'LEAVE_REQUESTED',
        `${leaveType} leave (${startDate} to ${endDate}, ${result.leave.totalDays}d${isHalfDay ? ' half-day' : ''}) for ${employeeId} [${result.leave.status}]`,
        req.authUser?.username || ''
      );
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ছুটির আবেদন সংরক্ষণ করা যায়নি।', 'Failed to create leave request.')});
    }
  });

  app.put('/api/leaves/:id/status', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid leave ID.')});
        return;
      }
      const existing = getLeaveRequestById(id);
      if (!existing) {
        res.status(404).json({error: msg('ছুটির আবেদন পাওয়া যায়নি।', 'Leave request not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, existing.department || '')) return;

      const body = req.body || {};
      const status = String(body.status || '') as LeaveStatus;
      if (!['pending', 'approved', 'rejected', 'cancelled'].includes(status)) {
        res.status(400).json({error: msg('অবৈধ স্ট্যাটাস।', 'Invalid leave status.')});
        return;
      }

      const result = updateLeaveRequestStatus({
        id,
        status,
        reviewNote: String(body.reviewNote || ''),
        reviewedBy: req.authUser?.username || '',
        syncAttendance: body.syncAttendance !== false,
      });

      addAuditLog(
        existing.startDate.slice(0, 7),
        `LEAVE_${status.toUpperCase()}`,
        `Leave #${id} (${existing.employeeId}, ${existing.startDate}..${existing.endDate}) marked ${status}`,
        req.authUser?.username || ''
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('স্ট্যাটাস আপডেট করা যায়নি।', 'Failed to update leave status.')});
    }
  });

  app.delete('/api/leaves/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid leave ID.')});
        return;
      }
      const existing = getLeaveRequestById(id);
      if (!existing) {
        res.status(404).json({error: msg('ছুটির আবেদন পাওয়া যায়নি।', 'Leave request not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, existing.department || '')) return;

      deleteLeaveRequest(id);
      addAuditLog(
        existing.startDate.slice(0, 7),
        'LEAVE_DELETED',
        `Deleted leave request #${id} (${existing.employeeId}, ${existing.startDate}..${existing.endDate})`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : msg('ছুটির আবেদন মুছা যায়নি।', 'Failed to delete leave request.'),
      });
    }
  });

  // 7b-2. Custom Leave Types & Credits
  app.get('/api/leave-types', (req: AuthenticatedRequest, res) => {
    try {
      const activeOnly = req.query.activeOnly === '1' || req.query.activeOnly === 'true';
      res.json({leaveTypes: listLeaveTypes(activeOnly)});
    } catch {
      res.status(500).json({error: msg('ছুটির ধরন লোড করা যায়নি।', 'Failed to load leave types.')});
    }
  });

  app.post('/api/leave-types', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা গ্লোবাল ছুটির ধরন পরিবর্তন করতে পারবেন না।',
            'Department-scoped users cannot manage global leave types.'
          ),
        });
        return;
      }
      const body = req.body || {};
      let sortOrder: number | undefined;
      if (body.sortOrder !== undefined && body.sortOrder !== null && String(body.sortOrder).trim() !== '') {
        const parsedSort = Number(body.sortOrder);
        if (!Number.isInteger(parsedSort) || parsedSort < 0 || parsedSort > 10000) {
          res.status(400).json({
            error: msg('সর্ট অর্ডার ০ থেকে ১০০০০ এর মধ্যে একটি পূর্ণসংখ্যা হতে হবে।', 'Sort order must be an integer between 0 and 10000.'),
          });
          return;
        }
        sortOrder = parsedSort;
      }
      const saved = saveLeaveType({
        id: body.id ? Number(body.id) : undefined,
        code: String(body.code || ''),
        nameEn: String(body.nameEn || ''),
        nameBn: String(body.nameBn || ''),
        defaultQuota: assertNonNegativeNumber(body.defaultQuota ?? 0, 'Default Quota'),
        isPaid: body.isPaid !== false,
        genderRule: body.genderRule === 'female' || body.genderRule === 'male' ? body.genderRule : 'all',
        allowHalfDay: body.allowHalfDay !== false,
        isActive: body.isActive !== false,
        sortOrder,
      });
      addAuditLog(new Date().toISOString().slice(0, 7), 'LEAVE_TYPE_SAVED', `Leave type ${saved.code} (${saved.nameEn}) saved`, req.authUser?.username || '');
      res.status(body.id ? 200 : 201).json({leaveType: saved});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save leave type.'});
    }
  });

  app.delete('/api/leave-types/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা গ্লোবাল ছুটির ধরন মুছতে পারবেন না।',
            'Department-scoped users cannot delete global leave types.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: 'Invalid ID.'});
        return;
      }
      const existing = listLeaveTypes(false).find((t) => t.id === id);
      if (!existing) {
        res.status(404).json({error: msg('ছুটির ধরন পাওয়া যায়নি।', 'Leave type not found.')});
        return;
      }
      deleteLeaveType(id);
      addAuditLog(
        new Date().toISOString().slice(0, 7),
        'LEAVE_TYPE_DELETED',
        `Deleted leave type ${existing.code} (${existing.nameEn})`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete leave type.'});
    }
  });

  app.get('/api/leave-credits', (req: AuthenticatedRequest, res) => {
    try {
      let year: number | undefined;
      if (req.query.year !== undefined && String(req.query.year).trim() !== '') {
        const parsedYear = parseValidYear(req.query.year);
        if (parsedYear === null) {
          res.status(400).json({error: msg('সঠিক বছর নির্বাচন করুন (২০০০–২১০০)।', 'Select a valid year (2000–2100).')});
          return;
        }
        year = parsedYear;
      }
      const employeeId = req.query.employeeId ? String(req.query.employeeId) : undefined;
      const credits = listLeaveCredits({year, employeeId});
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      res.json({
        credits: allowedDepts
          ? credits.filter((c) => (c.department ? isDepartmentAllowed(req.authUser, c.department) : false))
          : credits,
      });
    } catch {
      res.status(500).json({error: msg('ছুটির ক্রেডিট লোড করা যায়নি।', 'Failed to load leave credits.')});
    }
  });

  app.post('/api/leave-credits', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const employeeId = String(body.employeeId || '').trim();
      const emp = getEmployeeByEmployeeId(employeeId);
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      const hasYear = body.year !== undefined && String(body.year).trim() !== '';
      const year = hasYear ? parseValidYear(body.year) : new Date().getFullYear();
      if (year === null) {
        res.status(400).json({error: msg('সঠিক বছর নির্বাচন করুন (২০০০–২১০০)।', 'Select a valid year (2000–2100).')});
        return;
      }
      const rawDays = Number(body.days);
      if (!Number.isFinite(rawDays) || rawDays === 0 || Math.abs(rawDays) > 365) {
        res.status(400).json({
          error: msg(
            'সঠিক দিন সংখ্যা দিন (শূন্য নয় এবং ±৩৬৫ দিনের মধ্যে)।',
            'Enter valid non-zero days (within ±365).'
          ),
        });
        return;
      }
      const credit = addLeaveCredit({
        employeeId,
        year,
        leaveTypeCode: String(body.leaveTypeCode || 'comp_off'),
        days: rawDays,
        reason: String(body.reason || ''),
        grantedBy: req.authUser?.username || '',
      });
      const signedLabel = credit.days > 0 ? `+${credit.days}d` : `${credit.days}d`;
      addAuditLog(`${credit.year}-01`, 'LEAVE_CREDIT_GRANTED', `Adjusted ${signedLabel} ${credit.leaveTypeCode} for ${employeeId}`, req.authUser?.username || '');
      res.status(201).json({credit});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to grant leave credit.'});
    }
  });

  app.post('/api/leave-credits/bulk', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const year = Math.floor(Number(body.year) || new Date().getFullYear());
      if (year < 2000 || year > 2100) {
        res.status(400).json({error: msg('সঠিক বছর নির্বাচন করুন (২০০০–২১০০)।', 'Select a valid year (2000–2100).')});
        return;
      }
      const leaveTypeCode = String(body.leaveTypeCode || 'comp_off').trim().toLowerCase() || 'comp_off';
      const reason = String(body.reason || '');
      const rawEntries = Array.isArray(body.entries) ? body.entries : [];
      if (rawEntries.length === 0) {
        res.status(400).json({error: msg('কমপক্ষে একজন কর্মী নির্বাচন করুন।', 'Select at least one employee.')});
        return;
      }
      const empById = new Map<string, Employee>();
      listEmployees().forEach((e) => empById.set(e.employeeId, e));

      const validInputs: Array<{
        employeeId: string;
        year: number;
        leaveTypeCode: string;
        days: number;
        reason: string;
        grantedBy: string;
      }> = [];
      for (const entry of rawEntries) {
        const empId = String((entry as {employeeId?: unknown})?.employeeId || '').trim();
        const emp = empById.get(empId);
        if (!emp) {
          res.status(404).json({error: msg(`কর্মী (${empId}) পাওয়া যায়নি।`, `Employee (${empId}) not found.`)});
          return;
        }
        if (!assertDepartmentAccess(req, res, emp.department)) return;
        const rawDays = Number((entry as {days?: unknown})?.days);
        if (!Number.isFinite(rawDays) || rawDays === 0 || Math.abs(rawDays) > 365) {
          res.status(400).json({
            error: msg(
              `কর্মী ${empId}-এর জন্য সঠিক দিন দিন (শূন্য নয় এবং ±৩৬৫ এর মধ্যে)।`,
              `Enter valid non-zero days (within ±365) for ${empId}.`
            ),
          });
          return;
        }
        validInputs.push({
          employeeId: empId,
          year,
          leaveTypeCode,
          days: rawDays,
          reason,
          grantedBy: req.authUser?.username || '',
        });
      }

      const credits = addBulkLeaveCredits(validInputs);
      addAuditLog(
        `${year}-01`,
        'LEAVE_CREDIT_BULK_ADJUSTED',
        `Bulk adjusted ${credits.length} employee(s) for ${leaveTypeCode}`,
        req.authUser?.username || ''
      );
      res.status(201).json({credits, count: credits.length});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save bulk leave adjustments.'});
    }
  });

  app.delete('/api/leave-credits/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: 'Invalid ID.'});
        return;
      }
      const existing = getLeaveCreditById(id);
      if (!existing) {
        res.status(404).json({error: msg('ছুটি ক্রেডিট রেকর্ড পাওয়া যায়নি।', 'Leave credit record not found.')});
        return;
      }
      if (!existing.department) {
        if (getAllowedDepartmentSet(req.authUser)) {
          res.status(403).json({
            error: msg(
              'এই লিভ ক্রেডিট রেকর্ডটি মুছতে গ্লোবাল অনুমতি প্রয়োজন।',
              'Global access is required to delete this orphaned leave credit record.'
            ),
          });
          return;
        }
      } else if (!assertDepartmentAccess(req, res, existing.department)) {
        return;
      }
      deleteLeaveCredit(id);
      addAuditLog(
        `${existing.year}-01`,
        'LEAVE_CREDIT_DELETED',
        `Deleted leave credit #${id} (${existing.employeeId}, ${existing.days}d ${existing.leaveTypeCode})`,
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete leave credit.'});
    }
  });
}
