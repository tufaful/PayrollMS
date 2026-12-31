import {
  normalizeStaffCategory,
  type Department,
  type Designation,
  type SalaryGrade,
} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';

export const DEFAULT_DEPARTMENTS = [
  'Sewing',
  'Cutting',
  'Finishing',
  'Quality',
  'Iron',
  'Packing',
  'Store',
  'Maintenance',
  'Admin & Compliance',
];

export function ensureDepartmentsInitialized(): void {
  const now = new Date().toISOString();
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'departments_seeded_v1'").get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM departments').get() as {cnt: number};
  const insertDept = db.prepare(
    'INSERT OR IGNORE INTO departments (name, createdAt, updatedAt) VALUES (?, ?, ?)'
  );

  if (!seededFlag && countRow.cnt === 0) {
    for (const deptName of DEFAULT_DEPARTMENTS) {
      insertDept.run(deptName, now, now);
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('departments_seeded_v1', '1')").run();
  } else if (countRow.cnt > 0 && !seededFlag) {
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('departments_seeded_v1', '1')").run();
  }

  // Ensure any existing employee departments are also registered in departments table
  const empDepts = db
    .prepare("SELECT DISTINCT department FROM employees WHERE TRIM(department) != ''")
    .all() as {department: string}[];
  for (const row of empDepts) {
    insertDept.run(row.department.trim(), now, now);
  }
}

export const DEFAULT_DESIGNATIONS = [
  'Helper',
  'Junior Operator',
  'Operator',
  'Senior Operator',
  'Cutting Master',
  'Quality Inspector',
  'Iron Man',
  'Folder / Packer',
  'Store Keeper',
  'Mechanic / Electrician',
  'Senior Technician',
  'Office Assistant / Security',
  'Supervisor',
  'Line Chief',
  'Floor In-Charge',
  'Junior Officer',
  'Officer',
  'Senior Officer',
  'Assistant Manager',
  'Manager',
];

export function ensureDesignationsInitialized(): void {
  const now = new Date().toISOString();
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'designations_seeded_v1'").get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM designations').get() as {cnt: number};
  const insertDesig = db.prepare(
    'INSERT OR IGNORE INTO designations (name, createdAt, updatedAt) VALUES (?, ?, ?)'
  );

  if (!seededFlag && countRow.cnt === 0) {
    for (const desigName of DEFAULT_DESIGNATIONS) {
      insertDesig.run(desigName, now, now);
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('designations_seeded_v1', '1')").run();
  } else if (countRow.cnt > 0 && !seededFlag) {
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('designations_seeded_v1', '1')").run();
  }

  // Ensure any existing employee designations are also registered in designations table
  const empDesigs = db
    .prepare("SELECT DISTINCT designation FROM employees WHERE TRIM(designation) != ''")
    .all() as {designation: string}[];
  for (const row of empDesigs) {
    insertDesig.run(row.designation.trim(), now, now);
  }
}

export const DEFAULT_SALARY_GRADES: Omit<
  SalaryGrade,
  'id' | 'employeeCount' | 'createdAt' | 'updatedAt'
>[] = [
  // Schedule A — Workers Division - RMG Minimum Wage Gazette 2023
  {
    category: 'worker',
    gradeName: 'Grade 1',
    designationHint: 'Senior Operator, Senior Cutter, Senior Quality Inspector',
    basicSalary: 8390,
    houseRent: 4195,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 1,
  },
  {
    category: 'worker',
    gradeName: 'Grade 2',
    designationHint: 'Operator, Cutter Man, Quality Inspector, Iron Man',
    basicSalary: 7882,
    houseRent: 3941,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 2,
  },
  {
    category: 'worker',
    gradeName: 'Grade 3',
    designationHint: 'Junior Operator, Assistant Cutter, Folder / Packer',
    basicSalary: 7400,
    houseRent: 3700,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 3,
  },
  {
    category: 'worker',
    gradeName: 'Grade 4',
    designationHint: 'Helper / Probationary General Worker',
    basicSalary: 6700,
    houseRent: 3350,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 4,
  },
  // Schedule B — Staff Division - RMG Gazette 2023
  {
    category: 'staff',
    gradeName: 'Staff Grade 1',
    designationHint: 'Senior Accountant, Head Storekeeper, Senior Officer',
    basicSalary: 10900,
    houseRent: 5450,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 1,
  },
  {
    category: 'staff',
    gradeName: 'Staff Grade 2',
    designationHint: 'Supervisor, Senior Clerk, QC In-Charge',
    basicSalary: 9000,
    houseRent: 4500,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 2,
  },
  {
    category: 'staff',
    gradeName: 'Staff Grade 3',
    designationHint: 'Junior Clerk, Store Assistant, Office Assistant',
    basicSalary: 8500,
    houseRent: 4250,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 3,
  },
  {
    category: 'staff',
    gradeName: 'Staff Grade 4',
    designationHint: 'Office Helper, Peon, Security Guard',
    basicSalary: 7500,
    houseRent: 3750,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 4,
  },
  // Officers Division - Editable Default Executive & Officer Grades
  {
    category: 'officer',
    gradeName: 'Officer Grade 1 (Manager)',
    designationHint: 'Manager, Production Manager, Factory In-Charge',
    basicSalary: 28000,
    houseRent: 14000,
    medicalAllowance: 1500,
    transportAllowance: 1500,
    otherAllowance: 2000,
    sortOrder: 1,
  },
  {
    category: 'officer',
    gradeName: 'Officer Grade 2 (Senior Officer)',
    designationHint: 'Assistant Manager, Senior Officer, Compliance Officer',
    basicSalary: 20000,
    houseRent: 10000,
    medicalAllowance: 1000,
    transportAllowance: 1000,
    otherAllowance: 1500,
    sortOrder: 2,
  },
  {
    category: 'officer',
    gradeName: 'Officer Grade 3 (Officer)',
    designationHint: 'Admin Officer, HR/Accounts Officer, IE Officer',
    basicSalary: 15000,
    houseRent: 7500,
    medicalAllowance: 750,
    transportAllowance: 750,
    otherAllowance: 1250,
    sortOrder: 3,
  },
  {
    category: 'officer',
    gradeName: 'Officer Grade 4 (Junior Officer)',
    designationHint: 'Junior Officer, Trainee Executive',
    basicSalary: 12000,
    houseRent: 6000,
    medicalAllowance: 750,
    transportAllowance: 450,
    otherAllowance: 1250,
    sortOrder: 4,
  },
];

export function ensureSalaryGradesInitialized(): void {
  const seededFlag = db.prepare("SELECT value FROM meta WHERE key = 'grades_seeded_v1'").get();
  const officerSeededFlag = db
    .prepare("SELECT value FROM meta WHERE key = 'grades_officer_seeded_v1'")
    .get();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM salary_grades').get() as {cnt: number};

  const now = new Date().toISOString();
  const insertGrade = db.prepare(`
    INSERT OR IGNORE INTO salary_grades (
      category, gradeName, designationHint, basicSalary, houseRent,
      medicalAllowance, transportAllowance, otherAllowance,
      prevBasicSalary, prevHouseRent, prevMedicalAllowance, prevTransportAllowance, prevOtherAllowance,
      sortOrder, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  if (!seededFlag && countRow.cnt === 0) {
    for (const g of DEFAULT_SALARY_GRADES) {
      insertGrade.run(
        g.category,
        g.gradeName,
        g.designationHint,
        g.basicSalary,
        g.houseRent,
        g.medicalAllowance,
        g.transportAllowance,
        g.otherAllowance,
        g.basicSalary,
        g.houseRent,
        g.medicalAllowance,
        g.transportAllowance,
        g.otherAllowance,
        g.sortOrder,
        now,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
    ).run();
    return;
  }

  // Upgrade path for existing installations: seed default Officer grades if none exist yet
  if (!officerSeededFlag) {
    const officerCount = db
      .prepare("SELECT COUNT(*) as cnt FROM salary_grades WHERE category = 'officer'")
      .get() as {cnt: number};
    if (officerCount.cnt === 0) {
      for (const g of DEFAULT_SALARY_GRADES.filter((item) => item.category === 'officer')) {
        insertGrade.run(
          g.category,
          g.gradeName,
          g.designationHint,
          g.basicSalary,
          g.houseRent,
          g.medicalAllowance,
          g.transportAllowance,
          g.otherAllowance,
          g.basicSalary,
          g.houseRent,
          g.medicalAllowance,
          g.transportAllowance,
          g.otherAllowance,
          g.sortOrder,
          now,
          now
        );
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
    ).run();
  }
}

export function resetSalaryGradesToGazette2023(): SalaryGrade[] {
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE employees SET salaryGradeId = NULL').run();
    db.exec('DELETE FROM salary_grades');
    const insertGrade = db.prepare(`
      INSERT INTO salary_grades (
        category, gradeName, designationHint, basicSalary, houseRent,
        medicalAllowance, transportAllowance, otherAllowance,
        prevBasicSalary, prevHouseRent, prevMedicalAllowance, prevTransportAllowance, prevOtherAllowance,
        sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const g of DEFAULT_SALARY_GRADES) {
      insertGrade.run(
        g.category,
        g.gradeName,
        g.designationHint,
        g.basicSalary,
        g.houseRent,
        g.medicalAllowance,
        g.transportAllowance,
        g.otherAllowance,
        g.basicSalary,
        g.houseRent,
        g.medicalAllowance,
        g.transportAllowance,
        g.otherAllowance,
        g.sortOrder,
        now,
        now
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('grades_officer_seeded_v1', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return listSalaryGrades();
}

export function listSalaryGrades(): SalaryGrade[] {
  const rows = db
    .prepare(
      `SELECT
        sg.id,
        sg.category,
        sg.gradeName,
        sg.designationHint,
        sg.basicSalary,
        sg.houseRent,
        sg.medicalAllowance,
        sg.transportAllowance,
        sg.otherAllowance,
        sg.prevBasicSalary,
        sg.prevHouseRent,
        sg.prevMedicalAllowance,
        sg.prevTransportAllowance,
        sg.prevOtherAllowance,
        sg.sortOrder,
        sg.createdAt,
        sg.updatedAt,
        COUNT(e.id) AS employeeCount
      FROM salary_grades sg
      LEFT JOIN employees e ON e.salaryGradeId = sg.id
      GROUP BY sg.id
      ORDER BY sg.category ASC, sg.sortOrder ASC, sg.id ASC`
    )
    .all() as unknown as SalaryGrade[];
  return rows.map((r) => ({
    ...r,
    category: normalizeStaffCategory(r.category),
    basicSalary: Number(r.basicSalary) || 0,
    houseRent: Number(r.houseRent) || 0,
    medicalAllowance: Number(r.medicalAllowance) || 0,
    transportAllowance: Number(r.transportAllowance) || 0,
    otherAllowance: Number(r.otherAllowance) || 0,
    prevBasicSalary: Number(r.prevBasicSalary ?? r.basicSalary) || 0,
    prevHouseRent: Number(r.prevHouseRent ?? r.houseRent) || 0,
    prevMedicalAllowance: Number(r.prevMedicalAllowance ?? r.medicalAllowance) || 0,
    prevTransportAllowance: Number(r.prevTransportAllowance ?? r.transportAllowance) || 0,
    prevOtherAllowance: Number(r.prevOtherAllowance ?? r.otherAllowance) || 0,
    sortOrder: Number(r.sortOrder) || 0,
    employeeCount: Number(r.employeeCount) || 0,
  }));
}

export function listDepartments(): Department[] {
  const rows = db
    .prepare(
      `SELECT
        d.id,
        d.name,
        d.createdAt,
        d.updatedAt,
        COUNT(e.id) AS employeeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Active' THEN 1 ELSE 0 END), 0) AS activeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactiveCount
      FROM departments d
      LEFT JOIN employees e ON e.department = d.name
      GROUP BY d.id, d.name, d.createdAt, d.updatedAt
      ORDER BY d.id ASC`
    )
    .all() as unknown as Department[];
  return rows;
}

export function listDesignations(): Designation[] {
  const rows = db
    .prepare(
      `SELECT
        d.id,
        d.name,
        d.createdAt,
        d.updatedAt,
        COUNT(e.id) AS employeeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Active' THEN 1 ELSE 0 END), 0) AS activeCount,
        COALESCE(SUM(CASE WHEN e.status = 'Inactive' THEN 1 ELSE 0 END), 0) AS inactiveCount
      FROM designations d
      LEFT JOIN employees e ON e.designation = d.name
      GROUP BY d.id, d.name, d.createdAt, d.updatedAt
      ORDER BY d.id ASC`
    )
    .all() as unknown as Designation[];
  return rows;
}
