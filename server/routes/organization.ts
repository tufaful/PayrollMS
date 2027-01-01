import {type Express} from 'express';
import {
  getAllowedDepartmentSet,
  isDepartmentAllowed,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  bumpDataRevision,
  db,
  listDepartments,
  listDesignations,
  listEmployees,
  listSalaryGrades,
  parseAllowedDepartments,
  resetSalaryGradesToGazette2023,
} from '../db.ts';
import {sanitizeString} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {
  calculateGrossSalary,
  getEmployeeGradeVariance,
  getMonthKey,
  normalizeStaffCategory,
  round2,
  STAFF_CATEGORY_LABELS,
  type AuthUser,
  type Employee,
  type GradeSyncMode,
  type GradeSyncPreviewEmployee,
  type SalaryBreakdownValues,
  type SalaryGrade,
  type StaffCategory,
} from '../../src/shared/payrollEngine.ts';

export interface OrganizationRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
  getAllowedEmployeeIdSet: (user: AuthUser | undefined) => Set<string> | null;
}

export function registerOrganizationRoutes(app: Express, deps: OrganizationRouteDeps): void {
  const {msg, assertNonNegativeNumber, filterEmployeesForUser, getAllowedEmployeeIdSet} = deps;

  // 2B. Departments CRUD (with cascading rename and strict delete guard)
  app.get('/api/departments', (_req, res) => {
    try {
      res.json({departments: listDepartments()});
    } catch {
      res.status(500).json({error: msg('ডিপার্টমেন্ট তালিকা লোড করা যায়নি।', 'Failed to load department list.')});
    }
  });

  app.post('/api/departments', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল ডিপার্টমেন্ট তৈরি করা যাবে না।',
            'Department-scoped roles cannot create global departments.'
          ),
        });
        return;
      }
      const name = sanitizeString((req.body as {name?: unknown}).name, 80);
      if (!name) {
        res.status(400).json({error: msg('ডিপার্টমেন্টের নাম অবশ্যই লিখতে হবে।', 'Department name is required.')});
        return;
      }

      const existing = db
        .prepare('SELECT id FROM departments WHERE LOWER(name) = LOWER(?)')
        .get(name);
      if (existing) {
        res.status(409).json({error: msg(`এই ডিপার্টমেন্টটি (${name}) ইতিমধ্যেই যুক্ত আছে!`, `Department (${name}) already exists!`)});
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare('INSERT INTO departments (name, createdAt, updatedAt) VALUES (?, ?, ?)')
        .run(name, now, now);

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'DEPARTMENT_ADD',
        msg(`নতুন ডিপার্টমেন্ট যুক্ত করা হয়েছে: ${name}`, `Added department: ${name}`),
        req.authUser?.username || ''
      );

      const departments = listDepartments();
      const created = departments.find((d) => d.id === Number(info.lastInsertRowid));
      res.status(201).json({department: created, departments});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ডিপার্টমেন্ট যোগ করা যায়নি।', 'Failed to add department.')});
    }
  });

  app.put('/api/departments/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল ডিপার্টমেন্ট পরিবর্তন করা যাবে না।',
            'Department-scoped roles cannot modify global departments.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ডিপার্টমেন্ট আইডি।', 'Invalid department ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
        | {id: number; name: string}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('ডিপার্টমেন্ট খুঁজে পাওয়া যায়নি।', 'Department not found.')});
        return;
      }

      const name = sanitizeString((req.body as {name?: unknown}).name, 80);
      if (!name) {
        res.status(400).json({error: msg('ডিপার্টমেন্টের নাম খালি রাখা যাবে না।', 'Department name cannot be empty.')});
        return;
      }

      const dup = db
        .prepare('SELECT id FROM departments WHERE LOWER(name) = LOWER(?) AND id != ?')
        .get(name, id);
      if (dup) {
        res.status(409).json({
          error: msg(`এই নামে (${name}) আরেকটি ডিপার্টমেন্ট ইতিমধ্যেই রয়েছে!`, `Another department named "${name}" already exists!`),
        });
        return;
      }

      const now = new Date().toISOString();
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE departments SET name = ?, updatedAt = ? WHERE id = ?').run(name, now, id);
        if (current.name !== name) {
          db.prepare('UPDATE employees SET department = ?, updatedAt = ? WHERE department = ?').run(
            name,
            now,
            current.name
          );
          const userRows = db
            .prepare('SELECT id, allowedDepartments FROM users')
            .all() as Array<{id: number; allowedDepartments: string}>;
          const updateUserDeptsStmt = db.prepare(
            'UPDATE users SET allowedDepartments = ?, updatedAt = ? WHERE id = ?'
          );
          const oldLower = current.name.trim().toLowerCase();
          const newLower = name.trim().toLowerCase();
          let updatedUsersCount = 0;
          for (const u of userRows) {
            const depts = parseAllowedDepartments(u.allowedDepartments);
            if (depts.length === 0) continue;
            if (!depts.some((d) => d.trim().toLowerCase() === oldLower)) continue;
            const seen = new Set<string>();
            const nextDepts: string[] = [];
            for (const d of depts) {
              const key = d.trim().toLowerCase() === oldLower ? newLower : d.trim().toLowerCase();
              const val = d.trim().toLowerCase() === oldLower ? name : d;
              if (!seen.has(key)) {
                seen.add(key);
                nextDepts.push(val);
              }
            }
            updateUserDeptsStmt.run(JSON.stringify(nextDepts), now, u.id);
            updatedUsersCount += 1;
          }
          addAuditLog(
            getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
            'DEPARTMENT_RENAME',
            msg(
              `ডিপার্টমেন্ট "${current.name}" পরিবর্তন করে "${name}" করা হয়েছে (যুক্ত শ্রমিক ও ${updatedUsersCount}টি ইউজার স্কোপসহ)`,
              `Renamed department "${current.name}" to "${name}" (including assigned employees and ${updatedUsersCount} user scope(s))`
            ),
            req.authUser?.username || ''
          );
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      const departments = listDepartments();
      const updated = departments.find((d) => d.id === id);
      res.json({department: updated, departments});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('ডিপার্টমেন্ট আপডেট করা যায়নি।', 'Failed to update department.')});
    }
  });

  app.delete('/api/departments/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল ডিপার্টমেন্ট মুছে ফেলা যাবে না।',
            'Department-scoped roles cannot delete global departments.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ডিপার্টমেন্ট আইডি।', 'Invalid department ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
        | {id: number; name: string}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('ডিপার্টমেন্ট খুঁজে পাওয়া যায়নি।', 'Department not found.')});
        return;
      }

      const counts = db
        .prepare(
          `SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END), 0) AS active,
            COALESCE(SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactive
          FROM employees WHERE department = ?`
        )
        .get(current.name) as {total: number; active: number; inactive: number};

      if (counts.total > 0) {
        res.status(409).json({
          error: msg(
            `এই ডিপার্টমেন্টটি (${current.name}) মুছে ফেলা যাবে না! এর অধীনে বর্তমানে ${counts.total} জন শ্রমিক (সক্রিয়: ${counts.active}, নিষ্ক্রিয়: ${counts.inactive}) যুক্ত রয়েছেন। ডিলিট করার আগে শ্রমিকদের ডিপার্টমেন্ট পরিবর্তন করুন।`,
            `Cannot delete department (${current.name}). It currently has ${counts.total} employees (Active: ${counts.active}, Inactive: ${counts.inactive}). Reassign employees before deleting.`
          ),
        });
        return;
      }

      db.prepare('DELETE FROM departments WHERE id = ?').run(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'DEPARTMENT_DELETE',
        msg(`ডিপার্টমেন্ট মুছে ফেলা হয়েছে: ${current.name}`, `Deleted department: ${current.name}`),
        req.authUser?.username || ''
      );

      res.json({success: true, departments: listDepartments()});
    } catch {
      res.status(500).json({error: msg('ডিপার্টমেন্ট মুছতে সমস্যা হয়েছে।', 'Failed to delete department.')});
    }
  });

  // 2B-2. Designations CRUD (with Cascading Rename & Delete Guard)
  app.get('/api/designations', (_req, res) => {
    try {
      res.json({designations: listDesignations()});
    } catch {
      res.status(500).json({error: msg('পদবি তালিকা লোড করা যায়নি।', 'Failed to load designations.')});
    }
  });

  app.post('/api/designations', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল পদবি তৈরি করা যাবে না।',
            'Department-scoped roles cannot create global designations.'
          ),
        });
        return;
      }
      const name = sanitizeString((req.body as {name?: unknown}).name, 80);
      if (!name) {
        res.status(400).json({error: msg('পদবির নাম অবশ্যই লিখতে হবে।', 'Designation name is required.')});
        return;
      }

      const existing = db
        .prepare('SELECT id FROM designations WHERE LOWER(name) = LOWER(?)')
        .get(name);
      if (existing) {
        res.status(409).json({error: msg(`এই পদবিটি (${name}) ইতিমধ্যেই যুক্ত আছে!`, `Designation (${name}) already exists!`)});
        return;
      }

      const now = new Date().toISOString();
      const info = db
        .prepare('INSERT INTO designations (name, createdAt, updatedAt) VALUES (?, ?, ?)')
        .run(name, now, now);

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'DESIGNATION_ADD',
        msg(`নতুন পদবি যুক্ত করা হয়েছে: ${name}`, `Added designation: ${name}`),
        req.authUser?.username || ''
      );

      const designations = listDesignations();
      const created = designations.find((d) => d.id === Number(info.lastInsertRowid));
      res.status(201).json({designation: created, designations});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('পদবি যোগ করা যায়নি।', 'Failed to add designation.')});
    }
  });

  app.put('/api/designations/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল পদবি পরিবর্তন করা যাবে না।',
            'Department-scoped roles cannot modify global designations.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ পদবি আইডি।', 'Invalid designation ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM designations WHERE id = ?').get(id) as
        | {id: number; name: string}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('পদবি খুঁজে পাওয়া যায়নি।', 'Designation not found.')});
        return;
      }

      const name = sanitizeString((req.body as {name?: unknown}).name, 80);
      if (!name) {
        res.status(400).json({error: msg('পদবির নাম খালি রাখা যাবে না।', 'Designation name cannot be empty.')});
        return;
      }

      const dup = db
        .prepare('SELECT id FROM designations WHERE LOWER(name) = LOWER(?) AND id != ?')
        .get(name, id);
      if (dup) {
        res.status(409).json({
          error: msg(`এই নামে (${name}) আরেকটি পদবি ইতিমধ্যেই রয়েছে!`, `Another designation named "${name}" already exists!`),
        });
        return;
      }

      const now = new Date().toISOString();
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE designations SET name = ?, updatedAt = ? WHERE id = ?').run(name, now, id);
        if (current.name !== name) {
          db.prepare('UPDATE employees SET designation = ?, updatedAt = ? WHERE designation = ?').run(
            name,
            now,
            current.name
          );
          addAuditLog(
            getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
            'DESIGNATION_RENAME',
            msg(
              `পদবি "${current.name}" পরিবর্তন করে "${name}" করা হয়েছে (যুক্ত শ্রমিকসহ)`,
              `Renamed designation "${current.name}" to "${name}" (including assigned employees)`
            ),
            req.authUser?.username || ''
          );
        }
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      const designations = listDesignations();
      const updated = designations.find((d) => d.id === id);
      res.json({designation: updated, designations});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('পদবি আপডেট করা যায়নি।', 'Failed to update designation.')});
    }
  });

  app.delete('/api/designations/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল পদবি মুছে ফেলা যাবে না।',
            'Department-scoped roles cannot delete global designations.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ পদবি আইডি।', 'Invalid designation ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM designations WHERE id = ?').get(id) as
        | {id: number; name: string}
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('পদবি খুঁজে পাওয়া যায়নি।', 'Designation not found.')});
        return;
      }

      const counts = db
        .prepare(
          `SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END), 0) AS active,
            COALESCE(SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactive
          FROM employees WHERE designation = ?`
        )
        .get(current.name) as {total: number; active: number; inactive: number};

      if (counts.total > 0) {
        res.status(409).json({
          error: msg(
            `এই পদবিটি (${current.name}) মুছে ফেলা যাবে না! এর অধীনে বর্তমানে ${counts.total} জন কর্মী (সক্রিয়: ${counts.active}, নিষ্ক্রিয়: ${counts.inactive}) যুক্ত রয়েছেন। ডিলিট করার আগে কর্মীদের পদবি পরিবর্তন করুন।`,
            `Cannot delete designation (${current.name}). It currently has ${counts.total} employees (Active: ${counts.active}, Inactive: ${counts.inactive}). Reassign employees before deleting.`
          ),
        });
        return;
      }

      db.prepare('DELETE FROM designations WHERE id = ?').run(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'DESIGNATION_DELETE',
        msg(`পদবি মুছে ফেলা হয়েছে: ${current.name}`, `Deleted designation: ${current.name}`),
        req.authUser?.username || ''
      );

      res.json({success: true, designations: listDesignations()});
    } catch {
      res.status(500).json({error: msg('পদবি মুছতে সমস্যা হয়েছে।', 'Failed to delete designation.')});
    }
  });

  // 2C. Salary Grades CRUD (Labour Law: Workers Schedule Ka & Staff Schedule Kha)
  app.get('/api/salary-grades', (_req, res) => {
    try {
      res.json({salaryGrades: listSalaryGrades()});
    } catch {
      res.status(500).json({error: msg('বেতন গ্রেড তালিকা লোড করা যায়নি।', 'Failed to load salary grades.')});
    }
  });

  app.post('/api/salary-grades', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল বেতন গ্রেড তৈরি করা যাবে না।',
            'Department-scoped roles cannot create global salary grades.'
          ),
        });
        return;
      }
      const body = req.body as Partial<SalaryGrade>;
      const category: StaffCategory = normalizeStaffCategory(body.category);
      const gradeName = sanitizeString(body.gradeName, 80);
      const designationHint = sanitizeString(body.designationHint, 180);

      if (!gradeName) {
        res.status(400).json({error: msg('গ্রেডের নাম অবশ্যই লিখতে হবে।', 'Grade name is required.')});
        return;
      }

      const dup = db
        .prepare('SELECT id FROM salary_grades WHERE category = ? AND LOWER(gradeName) = LOWER(?)')
        .get(category, gradeName);
      if (dup) {
        res.status(409).json({
          error: msg(
            `এই বিভাগে "${gradeName}" নামের গ্রেড ইতিমধ্যেই রয়েছে!`,
            `A grade named "${gradeName}" already exists in this category!`
          ),
        });
        return;
      }

      const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
      const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
      const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
      const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
      const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('খাদ্য/অন্যান্য ভাতা', 'Food / Other Allowance'));
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(sortOrder), 0) as maxOrder FROM salary_grades WHERE category = ?')
        .get(category) as {maxOrder: number};
      const sortOrder = Number.isFinite(Number(body.sortOrder))
        ? Math.max(1, Math.round(Number(body.sortOrder)))
        : (maxOrderRow.maxOrder || 0) + 1;

      const now = new Date().toISOString();
      const info = db
        .prepare(
          `INSERT INTO salary_grades (
            category, gradeName, designationHint, basicSalary, houseRent,
            medicalAllowance, transportAllowance, otherAllowance,
            prevBasicSalary, prevHouseRent, prevMedicalAllowance, prevTransportAllowance, prevOtherAllowance,
            sortOrder, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          category,
          gradeName,
          designationHint,
          basicSalary,
          houseRent,
          medicalAllowance,
          transportAllowance,
          otherAllowance,
          basicSalary,
          houseRent,
          medicalAllowance,
          transportAllowance,
          otherAllowance,
          sortOrder,
          now,
          now
        );

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SALARY_GRADE_ADD',
        msg(
          `${STAFF_CATEGORY_LABELS[category].bn} বিভাগে নতুন গ্রেড যুক্ত হয়েছে: ${gradeName}`,
          `Added salary grade "${gradeName}" under ${STAFF_CATEGORY_LABELS[category].en}`
        ),
        req.authUser?.username || ''
      );

      const salaryGrades = listSalaryGrades();
      const created = salaryGrades.find((g) => g.id === Number(info.lastInsertRowid));
      res.status(201).json({salaryGrade: created, salaryGrades});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('গ্রেড যোগ করা যায়নি।', 'Failed to add salary grade.')});
    }
  });

  app.put('/api/salary-grades/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল বেতন গ্রেড পরিবর্তন করা যাবে না।',
            'Department-scoped roles cannot modify global salary grades.'
          ),
        });
        return;
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM salary_grades WHERE id = ?').get(id) as
        | SalaryGrade
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
        return;
      }

      const body = req.body as Partial<SalaryGrade>;
      const category: StaffCategory = normalizeStaffCategory(body.category);
      const gradeName = sanitizeString(body.gradeName, 80);
      const designationHint = sanitizeString(body.designationHint, 180);

      if (!gradeName) {
        res.status(400).json({error: msg('গ্রেডের নাম খালি রাখা যাবে না।', 'Grade name cannot be empty.')});
        return;
      }

      const dup = db
        .prepare('SELECT id FROM salary_grades WHERE category = ? AND LOWER(gradeName) = LOWER(?) AND id != ?')
        .get(category, gradeName, id);
      if (dup) {
        res.status(409).json({
          error: msg(
            `এই বিভাগে "${gradeName}" নামের আরেকটি গ্রেড ইতিমধ্যেই রয়েছে!`,
            `Another grade named "${gradeName}" already exists in this category!`
          ),
        });
        return;
      }

      const basicSalary = assertNonNegativeNumber(body.basicSalary ?? 0, msg('মূল বেতন', 'Basic Salary'));
      const houseRent = assertNonNegativeNumber(body.houseRent ?? 0, msg('বাড়িভাড়া', 'House Rent'));
      const medicalAllowance = assertNonNegativeNumber(body.medicalAllowance ?? 0, msg('চিকিৎসা ভাতা', 'Medical Allowance'));
      const transportAllowance = assertNonNegativeNumber(body.transportAllowance ?? 0, msg('যাতায়াত ভাতা', 'Transport Allowance'));
      const otherAllowance = assertNonNegativeNumber(body.otherAllowance ?? 0, msg('খাদ্য/অন্যান্য ভাতা', 'Food / Other Allowance'));
      const sortOrder = Number.isFinite(Number(body.sortOrder))
        ? Math.max(1, Math.round(Number(body.sortOrder)))
        : current.sortOrder;

      const salaryChanged =
        Math.abs(basicSalary - Number(current.basicSalary || 0)) > 0.001 ||
        Math.abs(houseRent - Number(current.houseRent || 0)) > 0.001 ||
        Math.abs(medicalAllowance - Number(current.medicalAllowance || 0)) > 0.001 ||
        Math.abs(transportAllowance - Number(current.transportAllowance || 0)) > 0.001 ||
        Math.abs(otherAllowance - Number(current.otherAllowance || 0)) > 0.001;

      const prevBasicSalary = salaryChanged
        ? round2(current.basicSalary)
        : round2(current.prevBasicSalary ?? current.basicSalary);
      const prevHouseRent = salaryChanged
        ? round2(current.houseRent)
        : round2(current.prevHouseRent ?? current.houseRent);
      const prevMedicalAllowance = salaryChanged
        ? round2(current.medicalAllowance)
        : round2(current.prevMedicalAllowance ?? current.medicalAllowance);
      const prevTransportAllowance = salaryChanged
        ? round2(current.transportAllowance)
        : round2(current.prevTransportAllowance ?? current.transportAllowance);
      const prevOtherAllowance = salaryChanged
        ? round2(current.otherAllowance)
        : round2(current.prevOtherAllowance ?? current.otherAllowance);

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE salary_grades SET
          category = ?, gradeName = ?, designationHint = ?, basicSalary = ?, houseRent = ?,
          medicalAllowance = ?, transportAllowance = ?, otherAllowance = ?,
          prevBasicSalary = ?, prevHouseRent = ?, prevMedicalAllowance = ?,
          prevTransportAllowance = ?, prevOtherAllowance = ?, sortOrder = ?, updatedAt = ?
        WHERE id = ?`
      ).run(
        category,
        gradeName,
        designationHint,
        basicSalary,
        houseRent,
        medicalAllowance,
        transportAllowance,
        otherAllowance,
        prevBasicSalary,
        prevHouseRent,
        prevMedicalAllowance,
        prevTransportAllowance,
        prevOtherAllowance,
        sortOrder,
        now,
        id
      );
      bumpDataRevision();

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SALARY_GRADE_UPDATE',
        msg(`বেতন গ্রেড "${gradeName}" আপডেট করা হয়েছে`, `Updated salary grade "${gradeName}"`),
        req.authUser?.username || ''
      );

      const salaryGrades = listSalaryGrades();
      const updated = salaryGrades.find((g) => g.id === id);
      res.json({salaryGrade: updated, salaryGrades});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('গ্রেড আপডেট করা যায়নি।', 'Failed to update salary grade.')});
    }
  });

  app.delete('/api/salary-grades/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
        return;
      }

      const current = db.prepare('SELECT * FROM salary_grades WHERE id = ?').get(id) as
        | SalaryGrade
        | undefined;
      if (!current) {
        res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
        return;
      }

      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      if (allowedDepts) {
        const assignedDepts = db
          .prepare('SELECT DISTINCT department FROM employees WHERE salaryGradeId = ?')
          .all(id) as Array<{department: string}>;
        const outOfScope = assignedDepts.find((row) => !isDepartmentAllowed(req.authUser, row.department));
        if (outOfScope) {
          res.status(403).json({
            error: msg(
              `আপনার অ্যাকাউন্টে "${outOfScope.department}" ডিপার্টমেন্টের সাথে যুক্ত গ্রেড মুছে ফেলার অনুমতি নেই।`,
              `Your account cannot delete a salary grade assigned to employees in the "${outOfScope.department}" department.`
            ),
          });
          return;
        }
      }

      db.exec('BEGIN');
      try {
        db.prepare('UPDATE employees SET salaryGradeId = NULL WHERE salaryGradeId = ?').run(id);
        db.prepare('DELETE FROM salary_grades WHERE id = ?').run(id);
        addAuditLog(
          getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
          'SALARY_GRADE_DELETE',
          msg(`বেতন গ্রেড মুছে ফেলা হয়েছে: ${current.gradeName}`, `Deleted salary grade: ${current.gradeName}`),
          req.authUser?.username || ''
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      res.json({success: true, salaryGrades: listSalaryGrades()});
    } catch {
      res.status(500).json({error: msg('গ্রেড মুছতে সমস্যা হয়েছে।', 'Failed to delete salary grade.')});
    }
  });

  app.get('/api/salary-grades/:id/sync-preview', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
        return;
      }

      const grade = listSalaryGrades().find((g) => g.id === id);
      if (!grade) {
        res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
        return;
      }

      const allowedEmpIds = getAllowedEmployeeIdSet(req.authUser);
      const assignedEmployees = listEmployees().filter(
        (e) => e.salaryGradeId === id && (!allowedEmpIds || allowedEmpIds.has(e.employeeId))
      );

      const empIds = assignedEmployees.map((e) => e.employeeId);
      const appliedIncByEmp = new Map<string, {effectiveDate: string; changeType: string}>();
      const scheduledIncByEmp = new Map<string, {effectiveDate: string; newGross: number}>();

      if (empIds.length > 0) {
        const placeholders = empIds.map(() => '?').join(', ');
        const incRows = db
          .prepare(
            `SELECT employeeId, changeType, effectiveDate, newGross, status
             FROM employee_increments
             WHERE employeeId IN (${placeholders}) AND status IN ('applied', 'scheduled')
             ORDER BY effectiveDate DESC, id DESC`
          )
          .all(...empIds) as Array<{
          employeeId: string;
          changeType: string;
          effectiveDate: string;
          newGross: number;
          status: string;
        }>;

        for (const row of incRows) {
          if (row.status === 'applied' && row.changeType !== 'Correction') {
            if (!appliedIncByEmp.has(row.employeeId)) {
              appliedIncByEmp.set(row.employeeId, {
                effectiveDate: row.effectiveDate || '',
                changeType: row.changeType || '',
              });
            }
          } else if (row.status === 'scheduled') {
            // Keep nearest future scheduled increment
            scheduledIncByEmp.set(row.employeeId, {
              effectiveDate: row.effectiveDate || '',
              newGross: round2(row.newGross),
            });
          }
        }
      }

      const gradeGross = calculateGrossSalary(grade);
      const deltaBasic = round2(grade.basicSalary - (grade.prevBasicSalary ?? grade.basicSalary));
      const deltaHouseRent = round2(grade.houseRent - (grade.prevHouseRent ?? grade.houseRent));
      const deltaMedical = round2(
        grade.medicalAllowance - (grade.prevMedicalAllowance ?? grade.medicalAllowance)
      );
      const deltaTransport = round2(
        grade.transportAllowance - (grade.prevTransportAllowance ?? grade.transportAllowance)
      );
      const deltaOther = round2(
        grade.otherAllowance - (grade.prevOtherAllowance ?? grade.otherAllowance)
      );
      const grossDelta = round2(
        deltaBasic + deltaHouseRent + deltaMedical + deltaTransport + deltaOther
      );

      const previewEmployees: GradeSyncPreviewEmployee[] = assignedEmployees.map((emp) => {
        const variance = getEmployeeGradeVariance(emp, grade)!;
        const applied = appliedIncByEmp.get(emp.employeeId);
        const scheduled = scheduledIncByEmp.get(emp.employeeId);
        return {
          employeeId: emp.employeeId,
          name: emp.name,
          department: emp.department,
          designation: emp.designation,
          staffCategory: normalizeStaffCategory(emp.staffCategory),
          status: emp.status,
          current: {
            basicSalary: round2(emp.basicSalary),
            houseRent: round2(emp.houseRent),
            medicalAllowance: round2(emp.medicalAllowance),
            transportAllowance: round2(emp.transportAllowance),
            otherAllowance: round2(emp.otherAllowance),
          },
          currentGross: variance.employeeGross,
          diffFromGradeGross: variance.diffGross,
          isExactGradeMatch: variance.isExactComponentMatch,
          isAboveGrade: variance.isAboveGrade,
          isBelowGrade: variance.isBelowGrade,
          hasAppliedIncrement: Boolean(applied),
          lastIncrementDate: applied?.effectiveDate || '',
          lastIncrementType: applied?.changeType || '',
          hasScheduledIncrement: Boolean(scheduled),
          nextScheduledDate: scheduled?.effectiveDate || '',
          nextScheduledGross: scheduled ? scheduled.newGross : null,
        };
      });

      res.json({
        grade,
        gradeGross,
        gradeDelta: {
          basicSalary: deltaBasic,
          houseRent: deltaHouseRent,
          medicalAllowance: deltaMedical,
          transportAllowance: deltaTransport,
          otherAllowance: deltaOther,
          grossDelta,
        },
        hasGradeDelta:
          Math.abs(deltaBasic) > 0.001 ||
          Math.abs(deltaHouseRent) > 0.001 ||
          Math.abs(deltaMedical) > 0.001 ||
          Math.abs(deltaTransport) > 0.001 ||
          Math.abs(deltaOther) > 0.001,
        employees: previewEmployees,
      });
    } catch {
      res.status(500).json({
        error: msg(
          'গ্রেড সিঙ্ক প্রিভিউ লোড করা যায়নি।',
          'Failed to load grade salary sync preview.'
        ),
      });
    }
  });

  app.post('/api/salary-grades/:id/sync-employees', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ গ্রেড আইডি।', 'Invalid salary grade ID.')});
        return;
      }

      const grade = listSalaryGrades().find((g) => g.id === id);
      if (!grade) {
        res.status(404).json({error: msg('বেতন গ্রেড খুঁজে পাওয়া যায়নি।', 'Salary grade not found.')});
        return;
      }

      const body = (req.body || {}) as {
        mode?: unknown;
        employeeIds?: unknown;
        customDelta?: Partial<SalaryBreakdownValues>;
      };

      const mode: GradeSyncMode =
        body.mode === 'apply_delta' || body.mode === 'overwrite_all' || body.mode === 'protect_higher'
          ? body.mode
          : 'protect_higher';

      const requestedEmpSet = Array.isArray(body.employeeIds)
        ? new Set(body.employeeIds.map((v) => String(v || '').trim()).filter(Boolean))
        : null;

      const finiteDelta = (val: unknown): number => {
        const n = Number(val);
        return Number.isFinite(n) ? round2(n) : 0;
      };

      const delta: SalaryBreakdownValues = body.customDelta
        ? {
            basicSalary: finiteDelta(body.customDelta.basicSalary),
            houseRent: finiteDelta(body.customDelta.houseRent),
            medicalAllowance: finiteDelta(body.customDelta.medicalAllowance),
            transportAllowance: finiteDelta(body.customDelta.transportAllowance),
            otherAllowance: finiteDelta(body.customDelta.otherAllowance),
          }
        : {
            basicSalary: round2(grade.basicSalary - (grade.prevBasicSalary ?? grade.basicSalary)),
            houseRent: round2(grade.houseRent - (grade.prevHouseRent ?? grade.houseRent)),
            medicalAllowance: round2(
              grade.medicalAllowance - (grade.prevMedicalAllowance ?? grade.medicalAllowance)
            ),
            transportAllowance: round2(
              grade.transportAllowance - (grade.prevTransportAllowance ?? grade.transportAllowance)
            ),
            otherAllowance: round2(
              grade.otherAllowance - (grade.prevOtherAllowance ?? grade.otherAllowance)
            ),
          };

      if (mode === 'apply_delta') {
        const hasAnyDelta =
          Math.abs(delta.basicSalary) > 0.001 ||
          Math.abs(delta.houseRent) > 0.001 ||
          Math.abs(delta.medicalAllowance) > 0.001 ||
          Math.abs(delta.transportAllowance) > 0.001 ||
          Math.abs(delta.otherAllowance) > 0.001;
        if (!hasAnyDelta) {
          res.status(400).json({
            error: msg(
              'এই গ্রেডে যোগ করার মতো কোনো বেতন পার্থক্য (Delta) নেই। নিচের ঘরে পার্থক্য লিখুন অথবা অন্য মোড নির্বাচন করুন।',
              'No salary delta is available for this grade. Enter delta amounts or choose another sync mode.'
            ),
          });
          return;
        }
      }

      const allowedEmpIds = getAllowedEmployeeIdSet(req.authUser);
      const assignedEmployees = listEmployees().filter(
        (e) => e.salaryGradeId === id && (!allowedEmpIds || allowedEmpIds.has(e.employeeId))
      );

      const now = new Date().toISOString();
      const targetCategory = normalizeStaffCategory(grade.category);
      const gradeGross = calculateGrossSalary(grade);

      let updatedCount = 0;
      let skippedCount = 0;

      const updateStmt = db.prepare(
        `UPDATE employees SET
          staffCategory = ?,
          basicSalary = ?,
          houseRent = ?,
          medicalAllowance = ?,
          transportAllowance = ?,
          otherAllowance = ?,
          updatedAt = ?
        WHERE employeeId = ? AND salaryGradeId = ?`
      );

      const modeLabelEnForAudit =
        mode === 'protect_higher'
          ? 'Protect Higher'
          : mode === 'apply_delta'
            ? 'Apply Delta'
            : 'Overwrite All';
      const effectiveDateYmd = now.slice(0, 10);
      const actorUsername = req.authUser?.username || '';
      const insertIncrementStmt = db.prepare(
        `INSERT INTO employee_increments (
          employeeId, changeType, effectiveDate,
          prevBasic, newBasic, prevHouseRent, newHouseRent, prevMedical, newMedical,
          prevTransport, newTransport, prevOtherAllowance, newOtherAllowance, prevGross, newGross,
          prevDesignation, newDesignation, prevDepartment, newDepartment,
          prevSalaryGradeId, newSalaryGradeId, reason, appliedToProfile, status, appliedAt, revertedAt,
          recordedBy, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
      );

      db.exec('BEGIN');
      try {
        for (const emp of assignedEmployees) {
          if (requestedEmpSet && !requestedEmpSet.has(emp.employeeId)) {
            skippedCount += 1;
            continue;
          }

          if (!requestedEmpSet && mode === 'protect_higher') {
            const empGross = calculateGrossSalary(emp);
            if (empGross > gradeGross + 0.01) {
              skippedCount += 1;
              continue;
            }
          }

          const nextValues: SalaryBreakdownValues =
            mode === 'apply_delta'
              ? {
                  basicSalary: Math.max(0, round2(emp.basicSalary + delta.basicSalary)),
                  houseRent: Math.max(0, round2(emp.houseRent + delta.houseRent)),
                  medicalAllowance: Math.max(0, round2(emp.medicalAllowance + delta.medicalAllowance)),
                  transportAllowance: Math.max(
                    0,
                    round2(emp.transportAllowance + delta.transportAllowance)
                  ),
                  otherAllowance: Math.max(0, round2(emp.otherAllowance + delta.otherAllowance)),
                }
              : {
                  basicSalary: round2(grade.basicSalary),
                  houseRent: round2(grade.houseRent),
                  medicalAllowance: round2(grade.medicalAllowance),
                  transportAllowance: round2(grade.transportAllowance),
                  otherAllowance: round2(grade.otherAllowance),
                };

          const variance = getEmployeeGradeVariance(emp, nextValues);
          const categoryDiffers = normalizeStaffCategory(emp.staffCategory) !== targetCategory;
          if (variance?.isExactComponentMatch && !categoryDiffers) {
            skippedCount += 1;
            continue;
          }

          const info = updateStmt.run(
            targetCategory,
            nextValues.basicSalary,
            nextValues.houseRent,
            nextValues.medicalAllowance,
            nextValues.transportAllowance,
            nextValues.otherAllowance,
            now,
            emp.employeeId,
            id
          );
          if (Number(info.changes) > 0) {
            updatedCount += 1;
            const prevBasic = round2(emp.basicSalary);
            const prevHouseRent = round2(emp.houseRent);
            const prevMedical = round2(emp.medicalAllowance);
            const prevTransport = round2(emp.transportAllowance);
            const prevOtherAllowance = round2(emp.otherAllowance);
            const prevGross = round2(
              prevBasic + prevHouseRent + prevMedical + prevTransport + prevOtherAllowance
            );
            const newGross = round2(
              nextValues.basicSalary +
                nextValues.houseRent +
                nextValues.medicalAllowance +
                nextValues.transportAllowance +
                nextValues.otherAllowance
            );
            const salaryChanged =
              prevBasic !== nextValues.basicSalary ||
              prevHouseRent !== nextValues.houseRent ||
              prevMedical !== nextValues.medicalAllowance ||
              prevTransport !== nextValues.transportAllowance ||
              prevOtherAllowance !== nextValues.otherAllowance;
            if (salaryChanged) {
              insertIncrementStmt.run(
                emp.employeeId,
                'increment',
                effectiveDateYmd,
                prevBasic,
                nextValues.basicSalary,
                prevHouseRent,
                nextValues.houseRent,
                prevMedical,
                nextValues.medicalAllowance,
                prevTransport,
                nextValues.transportAllowance,
                prevOtherAllowance,
                nextValues.otherAllowance,
                prevGross,
                newGross,
                emp.designation,
                emp.designation,
                emp.department,
                emp.department,
                emp.salaryGradeId ?? null,
                id,
                `Salary grade bulk sync: ${grade.gradeName} (${modeLabelEnForAudit})`.slice(0, 300),
                1,
                'applied',
                now,
                actorUsername,
                now
              );
            }
          }
        }
        db.exec('COMMIT');
      } catch (txErr) {
        db.exec('ROLLBACK');
        throw txErr;
      }

      if (updatedCount > 0) {
        bumpDataRevision();
      }

      const modeLabelBn =
        mode === 'protect_higher'
          ? 'সুরক্ষিত আপডেট'
          : mode === 'apply_delta'
            ? 'গ্রেডের বাড়তি পার্থক্য যোগ'
            : 'সম্পূর্ণ ওভাররাইট';
      const modeLabelEn =
        mode === 'protect_higher'
          ? 'Protect Higher'
          : mode === 'apply_delta'
            ? 'Apply Delta'
            : 'Overwrite All';

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SALARY_GRADE_SYNC',
        msg(
          `"${grade.gradeName}" গ্রেড সিঙ্ক (${modeLabelBn}): ${updatedCount} জন আপডেট, ${skippedCount} জন সুরক্ষিত/অপরিবর্তিত`,
          `Synced grade "${grade.gradeName}" (${modeLabelEn}): ${updatedCount} updated, ${skippedCount} skipped/protected`
        ),
        req.authUser?.username || ''
      );

      res.json({
        updatedCount,
        skippedCount,
        mode,
        employees: filterEmployeesForUser(req.authUser, listEmployees()),
        salaryGrades: listSalaryGrades(),
      });
    } catch {
      res.status(500).json({error: msg('যুক্ত শ্রমিকদের বেতন আপডেট করা যায়নি।', 'Failed to sync assigned employees.')});
    }
  });

  app.post('/api/salary-grades/reset-defaults', (req: AuthenticatedRequest, res) => {
    try {
      if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'ডিপার্টমেন্ট-সীমাবদ্ধ রোলের মাধ্যমে গ্লোবাল বেতন গ্রেড রিসেট করা যাবে না।',
            'Department-scoped roles cannot reset global salary grades.'
          ),
        });
        return;
      }
      const salaryGrades = resetSalaryGradesToGazette2023();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'SALARY_GRADE_RESET',
        msg(
          '২০২৩ সালের শ্রম আইন গেজেট অনুযায়ী ডিফল্ট বেতন গ্রেড পুনরায় সেট করা হয়েছে',
          'Reset default salary grades to Bangladesh Labour Gazette 2023'
        ),
        req.authUser?.username || ''
      );
      res.json({salaryGrades});
    } catch {
      res.status(500).json({error: msg('ডিফল্ট গেজেট গ্রেড রিসেট করা যায়নি।', 'Failed to reset default gazette grades.')});
    }
  });
}
