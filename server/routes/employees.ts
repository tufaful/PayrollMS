import type {MessageFn} from '../rbac.ts';
import {type Express, type Response} from 'express';
import {getAllowedDepartmentSet, type AuthenticatedRequest} from '../auth.ts';
import {
  getEmployeeVisibilityForUser,
  isValidYmdDate,
  redactEmployeeByPermissions,
  sanitizeImageDataUrl,
  sanitizeString,
  toSafeClientError,
} from '../httpHelpers.ts';
import {
  addAuditLog,
  bumpDataRevision,
  createIncrementRecord,
  db,
  deleteEmployeeCascade,
  getEmployeeById,
  listEmployees,
  listEmployeesPaged,
  listPaymentMethods,
  parseDefaultOffDays,
  syncRenamedEmployeeIdTables,
} from '../db.ts';
import {
  formatStructuredBankSummary,
  getDefaultOtEligibilityForCategory,
  getMonthKey,
  normalizeStaffCategory,
  round2,
  type AuthUser,
  type Department,
  type Employee,
  type EmploymentType,
  type IncrementChangeType,
  type MaritalStatus,
  type StaffCategory,
} from '../../src/shared/payrollEngine.ts';

export interface EmployeeRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerEmployeeRoutes(app: Express, deps: EmployeeRouteDeps): void {
  const {msg, assertNonNegativeNumber, assertDepartmentAccess, filterEmployeesForUser} = deps;

  const assertOptionalEmpDate = (val: string, labelBn: string, labelEn: string, prevVal?: string): string => {
    if (!val) return '';
    if (prevVal !== undefined && val === prevVal) return val;
    if (!isValidYmdDate(val, {minYear: 1900, maxYear: 2100})) {
      throw new Error(
        msg(
          `${labelBn} অবশ্যই সঠিক YYYY-MM-DD ফরম্যাটে হতে হবে।`,
          `${labelEn} must be a valid date in YYYY-MM-DD format.`
        )
      );
    }
    return val;
  };

  // 2. Employees CRUD
  app.get('/api/employees', (req: AuthenticatedRequest, res) => {
    try {
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const scoped = filterEmployeesForUser(req.authUser, listEmployees());
      const employees = scoped.map((e) => redactEmployeeByPermissions(e, empVisibility));
      res.json({employees});
    } catch {
      res.status(500).json({error: msg('শ্রমিক তালিকা লোড করা যায়নি।', 'Failed to load employee list.')});
    }
  });

  app.get('/api/employees/paged', (req: AuthenticatedRequest, res) => {
    try {
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);
      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const rawPageSize = String(req.query.pageSize || '25').trim().toLowerCase();
      const pageSize: number | 'all' = rawPageSize === 'all' ? 'all' : Number(rawPageSize);
      const page = Number(req.query.page) || 1;
      const search = sanitizeString(req.query.search, 120);
      const category = sanitizeString(req.query.category, 20);
      const department = sanitizeString(req.query.department, 80);
      const shift = sanitizeString(req.query.shift, 24);
      const status = sanitizeString(req.query.status, 20);

      const result = listEmployeesPaged({
        page,
        pageSize,
        search,
        category,
        department,
        shift,
        status,
        allowedDepartments,
        includePersonalInSearch: empVisibility.canSeePii,
      });

      res.json({
        employees: result.items.map((e) => redactEmployeeByPermissions(e, empVisibility)),
        total: result.total,
        overallTotal: result.overallTotal,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        departments: result.departments,
      });
    } catch {
      res.status(500).json({error: msg('শ্রমিক তালিকা লোড করা যায়নি।', 'Failed to load employee list.')});
    }
  });

  app.post('/api/employees', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as Partial<Employee>;
      const employeeId = sanitizeString(body.employeeId, 40);
      const name = sanitizeString(body.name, 120);
      const department = sanitizeString(body.department, 80);
      const designation = sanitizeString(body.designation, 80);
      const joiningDate = assertOptionalEmpDate(
        sanitizeString(body.joiningDate, 20) || new Date().toISOString().slice(0, 10),
        'যোগদানের তারিখ',
        'Joining Date'
      );

      if (!employeeId) {
        res.status(400).json({error: msg('শ্রমিক আইডি (Employee ID) অবশ্যই দিতে হবে।', 'Employee ID is required.')});
        return;
      }
      if (!name) {
        res.status(400).json({error: msg('শ্রমিকের নাম অবশ্যই দিতে হবে।', 'Employee name is required.')});
        return;
      }
      if (!department || !designation) {
        res.status(400).json({
          error: msg('ডিপার্টমেন্ট ও পদবি অবশ্যই নির্বাচন করতে হবে।', 'Department and designation are required.'),
        });
        return;
      }

      const deptRecord = db
        .prepare('SELECT name FROM departments WHERE name = ?')
        .get(department) as {name: string} | undefined;
      if (!deptRecord) {
        res.status(400).json({
          error: msg(
            'নির্বাচিত ডিপার্টমেন্টটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে ডিপার্টমেন্ট যোগ করুন।',
            'Selected department does not exist in Settings. Please add it in Settings first.'
          ),
        });
        return;
      }
      if (!assertDepartmentAccess(req, res, deptRecord.name)) return;

      const desigRecord = db
        .prepare('SELECT name FROM designations WHERE name = ?')
        .get(designation) as {name: string} | undefined;
      if (!desigRecord) {
        res.status(400).json({
          error: msg(
            'নির্বাচিত পদবিটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে পদবি যোগ করুন।',
            'Selected designation does not exist in Settings. Please add it in Settings first.'
          ),
        });
        return;
      }

      const existing = db
        .prepare('SELECT id FROM employees WHERE LOWER(employeeId) = LOWER(?)')
        .get(employeeId);
      if (existing) {
        res.status(409).json({
          error: msg(
            `এই শ্রমিক আইডি (${employeeId}) ইতিমধ্যেই বিদ্যমান আছে!`,
            `Employee ID (${employeeId}) already exists!`
          ),
        });
        return;
      }

      const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
      const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
      const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
      const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
      const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('অন্যান্য ভাতা', 'Other Allowance'));
      const status = body.status === 'Inactive' ? 'Inactive' : 'Active';
      const staffCategory: StaffCategory = normalizeStaffCategory(body.staffCategory);
      let salaryGradeId: number | null = null;
      if (body.salaryGradeId != null && Number.isInteger(Number(body.salaryGradeId)) && Number(body.salaryGradeId) > 0) {
        const gradeRow = db
          .prepare('SELECT id FROM salary_grades WHERE id = ?')
          .get(Number(body.salaryGradeId)) as {id: number} | undefined;
        if (gradeRow) {
          salaryGradeId = gradeRow.id;
        }
      }

      let defaultShiftId: number | null = null;
      if (body.defaultShiftId != null && Number.isInteger(Number(body.defaultShiftId)) && Number(body.defaultShiftId) > 0) {
        const shiftRow = db
          .prepare('SELECT id FROM shifts WHERE id = ?')
          .get(Number(body.defaultShiftId)) as {id: number} | undefined;
        if (shiftRow) {
          defaultShiftId = shiftRow.id;
        }
      }
      const defaultOffDays = parseDefaultOffDays(body.defaultOffDays);

      const photo = sanitizeImageDataUrl(body.photo, 2_500_000);
      const dob = assertOptionalEmpDate(sanitizeString(body.dob, 20), 'জন্মতারিখ', 'Date of Birth');
      const gender = body.gender === 'Male' || body.gender === 'Female' || body.gender === 'Other' ? body.gender : '';
      const bloodGroup = sanitizeString(body.bloodGroup, 10);
      const emergencyContactName = sanitizeString(body.emergencyContactName, 120);
      const emergencyContactMobile = sanitizeString(body.emergencyContactMobile, 40);
      const emergencyContactRelation = sanitizeString(body.emergencyContactRelation, 60);
      const nomineeName = sanitizeString(body.nomineeName, 120);
      const nomineeRelation = sanitizeString(body.nomineeRelation, 60);
      const nomineeMobile = sanitizeString(body.nomineeMobile, 40);
      const nomineeNid = sanitizeString(body.nomineeNid, 40);
      const education = sanitizeString(body.education, 100);
      const experienceDetails = sanitizeString(body.experienceDetails, 250);
      const punchCardId = sanitizeString(body.punchCardId, 40);
      const isNightAllowanceEligible = body.isNightAllowanceEligible !== false ? 1 : 0;
      const isAttendanceBonusEligible = body.isAttendanceBonusEligible !== false ? 1 : 0;
      const attendanceBonusAmount =
        body.attendanceBonusAmount !== null &&
        body.attendanceBonusAmount !== undefined &&
        String(body.attendanceBonusAmount).trim() !== ''
          ? assertNonNegativeNumber(body.attendanceBonusAmount, msg('হাজিরা বোনাসের পরিমাণ', 'Attendance Bonus Amount'))
          : null;
      const isPfEnrolled = body.isPfEnrolled !== false ? 1 : 0;
      const isTaxExempt = body.isTaxExempt ? 1 : 0;
      const monthlyTaxOverride =
        body.monthlyTaxOverride !== null &&
        body.monthlyTaxOverride !== undefined &&
        String(body.monthlyTaxOverride).trim() !== ''
          ? assertNonNegativeNumber(body.monthlyTaxOverride, msg('মাসিক কর নির্ধারণ', 'Monthly Tax Override'))
          : null;
      const isOvertimeEligible =
        body.isOvertimeEligible === undefined
          ? (getDefaultOtEligibilityForCategory(staffCategory) ? 1 : 0)
          : (body.isOvertimeEligible ? 1 : 0);
      const email = sanitizeString(body.email, 120);
      const validMarital: MaritalStatus[] = ['', 'Single', 'Married', 'Divorced', 'Widowed'];
      const maritalStatus: MaritalStatus = validMarital.includes(body.maritalStatus as MaritalStatus)
        ? (body.maritalStatus as MaritalStatus)
        : '';
      const nationality = sanitizeString(body.nationality, 60);
      const passportOrBirthNo = sanitizeString(body.passportOrBirthNo, 60);
      const religion = sanitizeString(body.religion, 40);
      const validEmpTypes: EmploymentType[] = ['permanent', 'probation', 'contractual', 'intern', 'part_time', 'daily_wage'];
      const employmentType: EmploymentType = validEmpTypes.includes(body.employmentType as EmploymentType)
        ? (body.employmentType as EmploymentType)
        : 'permanent';
      const confirmationDate = assertOptionalEmpDate(
        sanitizeString(body.confirmationDate, 20),
        'কনফার্মেশন তারিখ',
        'Confirmation Date'
      );
      const contractEndDate = assertOptionalEmpDate(
        sanitizeString(body.contractEndDate, 20),
        'চুক্তি শেষের তারিখ',
        'Contract End Date'
      );
      const noticePeriodDays =
        body.noticePeriodDays !== null &&
        body.noticePeriodDays !== undefined &&
        String(body.noticePeriodDays).trim() !== ''
          ? Math.min(365, Math.max(0, Math.floor(assertNonNegativeNumber(body.noticePeriodDays, msg('নোটিশ পিরিয়ড (দিন)', 'Notice Period (days)')))))
          : null;
      const workLocation = sanitizeString(body.workLocation, 100);
      const rawManagerId = sanitizeString(body.reportingManagerId, 40);
      const reportingManagerId =
        rawManagerId && rawManagerId.toLowerCase() !== employeeId.toLowerCase() ? rawManagerId : '';
      const tinNumber = sanitizeString(body.tinNumber, 40);
      const taxZone = sanitizeString(body.taxZone, 60);
      const pfJoinDate = assertOptionalEmpDate(
        sanitizeString(body.pfJoinDate, 20),
        'পিএফ যোগদানের তারিখ',
        'PF Join Date'
      );
      const pfMemberId = sanitizeString(body.pfMemberId, 60);
      const allPaymentMethods = listPaymentMethods();
      let paymentMethodId: number | null = null;
      if (body.paymentMethodId != null && Number.isInteger(Number(body.paymentMethodId)) && Number(body.paymentMethodId) > 0) {
        const pm = allPaymentMethods.find((m) => m.id === Number(body.paymentMethodId));
        if (pm) paymentMethodId = pm.id;
      }
      const selectedMethod = paymentMethodId ? allPaymentMethods.find((m) => m.id === paymentMethodId) : undefined;
      const bankName =
        selectedMethod?.category === 'cash'
          ? ''
          : sanitizeString(body.bankName, 100) || (selectedMethod?.category === 'mfs' ? selectedMethod.nameEn : '');
      const branchName = selectedMethod?.category === 'cash' ? '' : sanitizeString(body.branchName, 100);
      const accountHolderName =
        selectedMethod?.category === 'cash' ? '' : sanitizeString(body.accountHolderName, 120) || name;
      const accountNumber = selectedMethod?.category === 'cash' ? '' : sanitizeString(body.accountNumber, 80);
      const routingNumber = selectedMethod?.category === 'cash' ? '' : sanitizeString(body.routingNumber, 30);
      const syncedBankInfo = sanitizeString(
        paymentMethodId
          ? formatStructuredBankSummary(
              {paymentMethodId, bankName, accountNumber, bankInfo: body.bankInfo},
              allPaymentMethods
            )
          : body.bankInfo,
        120
      );

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO employees (
            employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
            staffCategory, salaryGradeId, defaultShiftId, defaultOffDays, department, designation, section, joiningDate, basicSalary, houseRent,
            medicalAllowance, transportAllowance, otherAllowance, bankInfo,
            paymentMethodId, bankName, branchName, accountHolderName, accountNumber, routingNumber,
            isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount,
            isPfEnrolled, isTaxExempt, monthlyTaxOverride, isOvertimeEligible, status,
            photo, dob, gender, bloodGroup, emergencyContactName, emergencyContactMobile, emergencyContactRelation,
            nomineeName, nomineeRelation, nomineeMobile, nomineeNid, education, experienceDetails, punchCardId,
            email, maritalStatus, nationality, passportOrBirthNo, religion,
            employmentType, confirmationDate, contractEndDate, noticePeriodDays, workLocation, reportingManagerId,
            tinNumber, taxZone, pfJoinDate, pfMemberId,
            createdAt, updatedAt
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?
          )`
        )
        .run(
          employeeId,
          name,
          sanitizeString(body.guardianName, 120),
          sanitizeString(body.mobile, 40),
          sanitizeString(body.nidNumber, 30),
          sanitizeString(body.presentAddress, 250),
          sanitizeString(body.permanentAddress, 250),
          staffCategory,
          salaryGradeId,
          defaultShiftId,
          JSON.stringify(defaultOffDays),
          department,
          designation,
          sanitizeString(body.section, 60),
          joiningDate,
          basicSalary,
          houseRent,
          medicalAllowance,
          transportAllowance,
          otherAllowance,
          syncedBankInfo,
          paymentMethodId,
          bankName,
          branchName,
          accountHolderName,
          accountNumber,
          routingNumber,
          isNightAllowanceEligible,
          isAttendanceBonusEligible,
          attendanceBonusAmount,
          isPfEnrolled,
          isTaxExempt,
          monthlyTaxOverride,
          isOvertimeEligible,
          status,
          photo,
          dob,
          gender,
          bloodGroup,
          emergencyContactName,
          emergencyContactMobile,
          emergencyContactRelation,
          nomineeName,
          nomineeRelation,
          nomineeMobile,
          nomineeNid,
          education,
          experienceDetails,
          punchCardId,
          email,
          maritalStatus,
          nationality,
          passportOrBirthNo,
          religion,
          employmentType,
          confirmationDate,
          contractEndDate,
          noticePeriodDays,
          workLocation,
          reportingManagerId,
          tinNumber,
          taxZone,
          pfJoinDate,
          pfMemberId,
          now,
          now
        );

      const created = getEmployeeById(Number(info.lastInsertRowid));

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'EMPLOYEE_ADD',
        msg(`${employeeId} (${name}) যুক্ত করা হয়েছে`, `Added employee ${employeeId} (${name})`),
        req.authUser?.username || ''
      );
      res.status(201).json({employee: created});
    } catch (err) {
      res.status(400).json({error: toSafeClientError(err, msg('শ্রমিক যোগ করা যায়নি।', 'Failed to add employee.'))});
    }
  });

  app.put('/api/employees/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ শ্রমিক রেকর্ড আইডি।', 'Invalid employee record ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM employees WHERE id = ?').get(id) as unknown as Employee | undefined;
      if (!current) {
        res.status(404).json({error: msg('শ্রমিক খুঁজে পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, current.department)) return;

      const body = req.body as Partial<Employee>;
      const employeeId = body.employeeId !== undefined ? sanitizeString(body.employeeId, 40) : current.employeeId;
      const name = body.name !== undefined ? sanitizeString(body.name, 120) : current.name;
      const department = body.department !== undefined ? sanitizeString(body.department, 80) : current.department;
      const designation = body.designation !== undefined ? sanitizeString(body.designation, 80) : current.designation;

      if (!employeeId || !name || !department || !designation) {
        res.status(400).json({
          error: msg(
            'আইডি, নাম, ডিপার্টমেন্ট ও পদবি পূরণ করা আবশ্যক।',
            'Employee ID, name, department, and designation are required.'
          ),
        });
        return;
      }

      const deptRecord = db
        .prepare('SELECT name FROM departments WHERE name = ?')
        .get(department) as {name: string} | undefined;
      if (!deptRecord) {
        res.status(400).json({
          error: msg(
            'নির্বাচিত ডিপার্টমেন্টটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে ডিপার্টমেন্ট যোগ করুন।',
            'Selected department does not exist in Settings. Please add it in Settings first.'
          ),
        });
        return;
      }
      if (!assertDepartmentAccess(req, res, deptRecord.name)) return;

      const desigRecord = db
        .prepare('SELECT name FROM designations WHERE name = ?')
        .get(designation) as {name: string} | undefined;
      if (!desigRecord) {
        res.status(400).json({
          error: msg(
            'নির্বাচিত পদবিটি সেটিংসে বিদ্যমান নেই। অনুগ্রহ করে সেটিংস থেকে পদবি যোগ করুন।',
            'Selected designation does not exist in Settings. Please add it in Settings first.'
          ),
        });
        return;
      }

      const dup = db
        .prepare('SELECT id FROM employees WHERE LOWER(employeeId) = LOWER(?) AND id != ?')
        .get(employeeId, id);
      if (dup) {
        res.status(409).json({
          error: msg(
            `এই শ্রমিক আইডি (${employeeId}) অন্য একজনের জন্য ব্যবহৃত হচ্ছে!`,
            `Employee ID (${employeeId}) is already assigned to another employee!`
          ),
        });
        return;
      }

      const basicSalary = assertNonNegativeNumber(body.basicSalary !== undefined ? body.basicSalary : current.basicSalary, msg('মূল বেতন', 'Basic Salary'));
      const houseRent = assertNonNegativeNumber(body.houseRent !== undefined ? body.houseRent : current.houseRent, msg('বাড়িভাড়া', 'House Rent'));
      const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance !== undefined ? body.medicalAllowance : current.medicalAllowance, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
      const transportAllowance = assertNonNegativeNumber(body.transportAllowance !== undefined ? body.transportAllowance : current.transportAllowance, msg('যাতায়াত ভাতা', 'Transport Allowance'));
      const otherAllowance = assertNonNegativeNumber(body.otherAllowance !== undefined ? body.otherAllowance : current.otherAllowance, msg('অন্যান্য ভাতা', 'Other Allowance'));
      const status =
        body.status === undefined
          ? (current.status === 'Inactive' ? 'Inactive' : 'Active')
          : (body.status === 'Inactive' ? 'Inactive' : 'Active');
      const staffCategory: StaffCategory =
        body.staffCategory === undefined
          ? normalizeStaffCategory(current.staffCategory)
          : normalizeStaffCategory(body.staffCategory);
      let salaryGradeId: number | null =
        body.salaryGradeId === undefined ? (current.salaryGradeId ?? null) : null;
      if (body.salaryGradeId !== undefined && body.salaryGradeId != null && Number.isInteger(Number(body.salaryGradeId)) && Number(body.salaryGradeId) > 0) {
        const gradeRow = db
          .prepare('SELECT id FROM salary_grades WHERE id = ?')
          .get(Number(body.salaryGradeId)) as {id: number} | undefined;
        if (gradeRow) {
          salaryGradeId = gradeRow.id;
        }
      }
      let defaultShiftId: number | null =
        body.defaultShiftId === undefined ? (current.defaultShiftId ?? null) : null;
      if (body.defaultShiftId !== undefined && body.defaultShiftId != null && Number.isInteger(Number(body.defaultShiftId)) && Number(body.defaultShiftId) > 0) {
        const shiftRow = db
          .prepare('SELECT id FROM shifts WHERE id = ?')
          .get(Number(body.defaultShiftId)) as {id: number} | undefined;
        if (shiftRow) {
          defaultShiftId = shiftRow.id;
        }
      }
      const defaultOffDays =
        body.defaultOffDays === undefined
          ? parseDefaultOffDays(current.defaultOffDays)
          : parseDefaultOffDays(body.defaultOffDays);
      const joiningDate = assertOptionalEmpDate(
        sanitizeString(body.joiningDate, 20) || current.joiningDate,
        'যোগদানের তারিখ',
        'Joining Date',
        current.joiningDate
      );

      const photo = body.photo !== undefined ? sanitizeImageDataUrl(body.photo, 2_500_000) : sanitizeImageDataUrl(current.photo, 2_500_000);
      const dob =
        body.dob !== undefined
          ? assertOptionalEmpDate(sanitizeString(body.dob, 20), 'জন্মতারিখ', 'Date of Birth', current.dob || '')
          : (current.dob || '');
      const gender = body.gender === 'Male' || body.gender === 'Female' || body.gender === 'Other'
        ? body.gender
        : (body.gender === '' ? '' : (current.gender || ''));
      const bloodGroup = body.bloodGroup !== undefined ? sanitizeString(body.bloodGroup, 10) : (current.bloodGroup || '');
      const emergencyContactName = body.emergencyContactName !== undefined ? sanitizeString(body.emergencyContactName, 120) : (current.emergencyContactName || '');
      const emergencyContactMobile = body.emergencyContactMobile !== undefined ? sanitizeString(body.emergencyContactMobile, 40) : (current.emergencyContactMobile || '');
      const emergencyContactRelation = body.emergencyContactRelation !== undefined ? sanitizeString(body.emergencyContactRelation, 60) : (current.emergencyContactRelation || '');
      const nomineeName = body.nomineeName !== undefined ? sanitizeString(body.nomineeName, 120) : (current.nomineeName || '');
      const nomineeRelation = body.nomineeRelation !== undefined ? sanitizeString(body.nomineeRelation, 60) : (current.nomineeRelation || '');
      const nomineeMobile = body.nomineeMobile !== undefined ? sanitizeString(body.nomineeMobile, 40) : (current.nomineeMobile || '');
      const nomineeNid = body.nomineeNid !== undefined ? sanitizeString(body.nomineeNid, 40) : (current.nomineeNid || '');
      const education = body.education !== undefined ? sanitizeString(body.education, 100) : (current.education || '');
      const experienceDetails = body.experienceDetails !== undefined ? sanitizeString(body.experienceDetails, 250) : (current.experienceDetails || '');
      const punchCardId = body.punchCardId !== undefined ? sanitizeString(body.punchCardId, 40) : (current.punchCardId || '');
      const isNightAllowanceEligible =
        body.isNightAllowanceEligible === undefined
          ? (current.isNightAllowanceEligible !== false && Number(current.isNightAllowanceEligible) !== 0 ? 1 : 0)
          : (body.isNightAllowanceEligible !== false ? 1 : 0);
      const isAttendanceBonusEligible =
        body.isAttendanceBonusEligible === undefined
          ? (current.isAttendanceBonusEligible !== false && Number(current.isAttendanceBonusEligible) !== 0 ? 1 : 0)
          : (body.isAttendanceBonusEligible !== false ? 1 : 0);
      const attendanceBonusAmount =
        body.attendanceBonusAmount === undefined
          ? (current.attendanceBonusAmount ?? null)
          : body.attendanceBonusAmount === null || String(body.attendanceBonusAmount).trim() === ''
            ? null
            : assertNonNegativeNumber(body.attendanceBonusAmount, msg('হাজিরা বোনাসের পরিমাণ', 'Attendance Bonus Amount'));
      const isPfEnrolled =
        body.isPfEnrolled === undefined
          ? (current.isPfEnrolled !== false ? 1 : 0)
          : (body.isPfEnrolled !== false ? 1 : 0);
      const isTaxExempt =
        body.isTaxExempt === undefined
          ? (current.isTaxExempt ? 1 : 0)
          : (body.isTaxExempt ? 1 : 0);
      const monthlyTaxOverride =
        body.monthlyTaxOverride === undefined
          ? (current.monthlyTaxOverride ?? null)
          : body.monthlyTaxOverride === null || String(body.monthlyTaxOverride).trim() === ''
            ? null
            : assertNonNegativeNumber(body.monthlyTaxOverride, msg('মাসিক কর নির্ধারণ', 'Monthly Tax Override'));
      const isOvertimeEligible =
        body.isOvertimeEligible === undefined
          ? (current.isOvertimeEligible !== false && Number(current.isOvertimeEligible) !== 0 ? 1 : 0)
          : (body.isOvertimeEligible ? 1 : 0);
      const email = body.email !== undefined ? sanitizeString(body.email, 120) : (current.email || '');
      const validMarital: MaritalStatus[] = ['', 'Single', 'Married', 'Divorced', 'Widowed'];
      const maritalStatus: MaritalStatus =
        body.maritalStatus === undefined
          ? (validMarital.includes(current.maritalStatus as MaritalStatus) ? (current.maritalStatus as MaritalStatus) : '')
          : (validMarital.includes(body.maritalStatus as MaritalStatus) ? (body.maritalStatus as MaritalStatus) : '');
      const nationality = body.nationality !== undefined ? sanitizeString(body.nationality, 60) : (current.nationality || '');
      const passportOrBirthNo = body.passportOrBirthNo !== undefined ? sanitizeString(body.passportOrBirthNo, 60) : (current.passportOrBirthNo || '');
      const religion = body.religion !== undefined ? sanitizeString(body.religion, 40) : (current.religion || '');
      const validEmpTypes: EmploymentType[] = ['permanent', 'probation', 'contractual', 'intern', 'part_time', 'daily_wage'];
      const employmentType: EmploymentType =
        body.employmentType === undefined
          ? (validEmpTypes.includes(current.employmentType as EmploymentType) ? (current.employmentType as EmploymentType) : 'permanent')
          : (validEmpTypes.includes(body.employmentType as EmploymentType) ? (body.employmentType as EmploymentType) : 'permanent');
      const confirmationDate =
        body.confirmationDate !== undefined
          ? assertOptionalEmpDate(
              sanitizeString(body.confirmationDate, 20),
              'কনফার্মেশন তারিখ',
              'Confirmation Date',
              current.confirmationDate || ''
            )
          : (current.confirmationDate || '');
      const contractEndDate =
        body.contractEndDate !== undefined
          ? assertOptionalEmpDate(
              sanitizeString(body.contractEndDate, 20),
              'চুক্তি শেষের তারিখ',
              'Contract End Date',
              current.contractEndDate || ''
            )
          : (current.contractEndDate || '');
      const noticePeriodDays =
        body.noticePeriodDays === undefined
          ? (current.noticePeriodDays ?? null)
          : body.noticePeriodDays === null || String(body.noticePeriodDays).trim() === ''
            ? null
            : Math.min(365, Math.max(0, Math.floor(assertNonNegativeNumber(body.noticePeriodDays, msg('নোটিশ পিরিয়ড (দিন)', 'Notice Period (days)')))));
      const workLocation = body.workLocation !== undefined ? sanitizeString(body.workLocation, 100) : (current.workLocation || '');
      const rawManagerId = body.reportingManagerId !== undefined ? sanitizeString(body.reportingManagerId, 40) : (current.reportingManagerId || '');
      const reportingManagerId =
        rawManagerId && rawManagerId.toLowerCase() !== employeeId.toLowerCase() ? rawManagerId : '';
      const tinNumber = body.tinNumber !== undefined ? sanitizeString(body.tinNumber, 40) : (current.tinNumber || '');
      const taxZone = body.taxZone !== undefined ? sanitizeString(body.taxZone, 60) : (current.taxZone || '');
      const pfJoinDate =
        body.pfJoinDate !== undefined
          ? assertOptionalEmpDate(
              sanitizeString(body.pfJoinDate, 20),
              'পিএফ যোগদানের তারিখ',
              'PF Join Date',
              current.pfJoinDate || ''
            )
          : (current.pfJoinDate || '');
      const pfMemberId = body.pfMemberId !== undefined ? sanitizeString(body.pfMemberId, 60) : (current.pfMemberId || '');
      const allPaymentMethods = listPaymentMethods();
      let paymentMethodId: number | null =
        body.paymentMethodId === undefined
          ? (current.paymentMethodId ?? null)
          : body.paymentMethodId != null && Number.isInteger(Number(body.paymentMethodId)) && Number(body.paymentMethodId) > 0
            ? Number(body.paymentMethodId)
            : null;
      if (paymentMethodId !== null && !allPaymentMethods.some((m) => m.id === paymentMethodId)) {
        paymentMethodId = current.paymentMethodId ?? null;
      }
      const selectedMethod = paymentMethodId ? allPaymentMethods.find((m) => m.id === paymentMethodId) : undefined;
      const isCashMethod = selectedMethod?.category === 'cash';
      const bankName = isCashMethod
        ? ''
        : body.bankName !== undefined
          ? sanitizeString(body.bankName, 100)
          : (current.bankName || (selectedMethod?.category === 'mfs' ? selectedMethod.nameEn : ''));
      const branchName = isCashMethod
        ? ''
        : body.branchName !== undefined
          ? sanitizeString(body.branchName, 100)
          : (current.branchName || '');
      const accountHolderName = isCashMethod
        ? ''
        : body.accountHolderName !== undefined
          ? sanitizeString(body.accountHolderName, 120)
          : (current.accountHolderName || name);
      const accountNumber = isCashMethod
        ? ''
        : body.accountNumber !== undefined
          ? sanitizeString(body.accountNumber, 80)
          : (current.accountNumber || '');
      const routingNumber = isCashMethod
        ? ''
        : body.routingNumber !== undefined
          ? sanitizeString(body.routingNumber, 30)
          : (current.routingNumber || '');
      const syncedBankInfo = sanitizeString(
        paymentMethodId
          ? formatStructuredBankSummary(
              {paymentMethodId, bankName, accountNumber, bankInfo: body.bankInfo ?? current.bankInfo},
              allPaymentMethods
            )
          : body.bankInfo ?? current.bankInfo,
        120
      );

      const now = new Date().toISOString();
      db.exec('BEGIN IMMEDIATE');
      try {
      db.prepare(
        `UPDATE employees SET
          employeeId = ?, name = ?, guardianName = ?, mobile = ?, nidNumber = ?,
          presentAddress = ?, permanentAddress = ?, staffCategory = ?, salaryGradeId = ?,
          defaultShiftId = ?, defaultOffDays = ?,
          department = ?, designation = ?, section = ?, joiningDate = ?, basicSalary = ?, houseRent = ?,
          medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?, bankInfo = ?,
          paymentMethodId = ?, bankName = ?, branchName = ?, accountHolderName = ?, accountNumber = ?, routingNumber = ?,
          isNightAllowanceEligible = ?, isAttendanceBonusEligible = ?, attendanceBonusAmount = ?,
          isPfEnrolled = ?, isTaxExempt = ?, monthlyTaxOverride = ?, isOvertimeEligible = ?,
          status = ?, photo = ?, dob = ?, gender = ?, bloodGroup = ?,
          emergencyContactName = ?, emergencyContactMobile = ?, emergencyContactRelation = ?,
          nomineeName = ?, nomineeRelation = ?, nomineeMobile = ?, nomineeNid = ?,
          education = ?, experienceDetails = ?, punchCardId = ?,
          email = ?, maritalStatus = ?, nationality = ?, passportOrBirthNo = ?, religion = ?,
          employmentType = ?, confirmationDate = ?, contractEndDate = ?, noticePeriodDays = ?, workLocation = ?, reportingManagerId = ?,
          tinNumber = ?, taxZone = ?, pfJoinDate = ?, pfMemberId = ?,
          updatedAt = ?
        WHERE id = ?`
      ).run(
        employeeId,
        name,
        body.guardianName !== undefined ? sanitizeString(body.guardianName, 120) : (current.guardianName || ''),
        body.mobile !== undefined ? sanitizeString(body.mobile, 40) : (current.mobile || ''),
        body.nidNumber !== undefined ? sanitizeString(body.nidNumber, 30) : (current.nidNumber || ''),
        body.presentAddress !== undefined ? sanitizeString(body.presentAddress, 250) : (current.presentAddress || ''),
        body.permanentAddress !== undefined ? sanitizeString(body.permanentAddress, 250) : (current.permanentAddress || ''),
        staffCategory,
        salaryGradeId,
        defaultShiftId,
        JSON.stringify(defaultOffDays),
        department,
        designation,
        body.section !== undefined ? sanitizeString(body.section, 60) : (current.section || ''),
        joiningDate,
        basicSalary,
        houseRent,
        medicalAllowance,
        transportAllowance,
        otherAllowance,
        syncedBankInfo,
        paymentMethodId,
        bankName,
        branchName,
        accountHolderName,
        accountNumber,
        routingNumber,
        isNightAllowanceEligible,
        isAttendanceBonusEligible,
        attendanceBonusAmount,
        isPfEnrolled,
        isTaxExempt,
        monthlyTaxOverride,
        isOvertimeEligible,
        status,
        photo,
        dob,
        gender,
        bloodGroup,
        emergencyContactName,
        emergencyContactMobile,
        emergencyContactRelation,
        nomineeName,
        nomineeRelation,
        nomineeMobile,
        nomineeNid,
        education,
        experienceDetails,
        punchCardId,
        email,
        maritalStatus,
        nationality,
        passportOrBirthNo,
        religion,
        employmentType,
        confirmationDate,
        contractEndDate,
        noticePeriodDays,
        workLocation,
        reportingManagerId,
        tinNumber,
        taxZone,
        pfJoinDate,
        pfMemberId,
        now,
        id
      );

      if (current.employeeId !== employeeId) {
        syncRenamedEmployeeIdTables(current.employeeId, employeeId);
      }

      const salaryChanged =
        round2(Number(current.basicSalary) || 0) !== round2(basicSalary) ||
        round2(Number(current.houseRent) || 0) !== round2(houseRent) ||
        round2(Number(current.medicalAllowance) || 0) !== round2(medicalAllowance) ||
        round2(Number(current.transportAllowance) || 0) !== round2(transportAllowance) ||
        round2(Number(current.otherAllowance) || 0) !== round2(otherAllowance);
      const roleChanged =
        String(current.designation || '') !== designation ||
        (current.salaryGradeId ?? null) !== salaryGradeId;
      const deptChanged = String(current.department || '') !== department;

      if (salaryChanged || roleChanged || deptChanged) {
        const changeType: IncrementChangeType =
          salaryChanged && roleChanged
            ? 'both'
            : roleChanged
              ? 'promotion'
              : salaryChanged
                ? 'increment'
                : 'transfer';
        createIncrementRecord({
          employeeId,
          changeType,
          effectiveDate: now.slice(0, 10),
          newBasic: basicSalary,
          newHouseRent: houseRent,
          newMedical: medicalAllowance,
          newTransport: transportAllowance,
          newOtherAllowance: otherAllowance,
          newDesignation: designation,
          newDepartment: department,
          newSalaryGradeId: salaryGradeId,
          reason: 'Updated via Employee Profile',
          applyToProfile: true,
          skipEmployeeUpdate: true,
          recordedBy: req.authUser?.username || '',
          prevSnapshot: {
            basicSalary: Number(current.basicSalary) || 0,
            houseRent: Number(current.houseRent) || 0,
            medicalAllowance: Number(current.medicalAllowance) || 0,
            transportAllowance: Number(current.transportAllowance) || 0,
            otherAllowance: Number(current.otherAllowance) || 0,
            designation: String(current.designation || ''),
            department: String(current.department || ''),
            salaryGradeId: current.salaryGradeId ?? null,
          },
        }, {useExistingTransaction: true});
      }
      db.exec('COMMIT');
      if (salaryChanged || roleChanged || deptChanged) {
        bumpDataRevision();
      }
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      const updated = getEmployeeById(id);
      res.json({employee: updated});
    } catch (err) {
      res.status(400).json({error: toSafeClientError(err, msg('তথ্য আপডেট করা যায়নি।', 'Failed to update employee.'))});
    }
  });

  app.delete('/api/employees/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ আইডি।', 'Invalid ID.')});
        return;
      }
      const current = db.prepare('SELECT employeeId, name, department FROM employees WHERE id = ?').get(id) as
        | {employeeId: string; name: string; department: string}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('শ্রমিক পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, current.department)) return;

      deleteEmployeeCascade(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'EMPLOYEE_DELETE',
        msg(`${current.employeeId} (${current.name}) মুছে ফেলা হয়েছে`, `Deleted employee ${current.employeeId} (${current.name})`),
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch {
      res.status(500).json({error: msg('শ্রমিক মুছতে সমস্যা হয়েছে।', 'Failed to delete employee.')});
    }
  });
}
