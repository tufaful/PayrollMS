import fs from 'node:fs';
import path from 'node:path';
import {
  calculateEmployeeRosterNightSummary,
  calculateEmployeeSalary,
  formatStructuredBankSummary,
  getMonthKey,
  round2,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type Employee,
  type MonthlyAdjustment,
  type RolePermissions,
  type RosterEntry,
  type StaffCategory,
} from '../src/shared/payrollEngine.ts';

const TARGET_DB_PATH = path.resolve(process.cwd(), 'samples', 'demo.db');
const LOGO_PNG_PATH = path.resolve(process.cwd(), 'samples', 'apex_knitwear_logo.png');

for (const ext of ['', '-wal', '-shm']) {
  const filePath = `${TARGET_DB_PATH}${ext}`;
  if (fs.existsSync(filePath)) {
    fs.rmSync(filePath, {force: true});
  }
}

process.env.PAYROLL_DB_PATH = TARGET_DB_PATH;

const dbMod = await import('../server/db.ts');
const {
  db,
  seedInitialDataIfNeeded,
  saveSettings,
  DEFAULT_SETTINGS,
  listDepartments,
  listSalaryGrades,
  listShifts,
  listPaymentMethods,
  listCompanyPaymentAccounts,
  listEmployees,
  getOrCreateMonthConfig,
  getMonthAttendance,
  getMonthAdjustments,
  getMonthRosterEntries,
  computeMonthDataHash,
  refreshMonthHashIfUnlocked,
  upsertDisbursementsBatch,
} = dbMod;

function createPrng(seed = 20261223) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = createPrng(20261223);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;

const MALE_FIRST = [
  'Md. Kamal',
  'Md. Shafiqul',
  'Md. Mizanur',
  'Md. Tariqul',
  'Md. Jahangir',
  'Md. Arifur',
  'Md. Sohel',
  'Md. Rubel',
  'Md. Mamunur',
  'Md. Zakir',
  'Md. Rashedul',
  'Md. Nazmul',
  'Md. Habibur',
  'Md. Monirul',
  'Md. Faruk',
  'Md. Mahmudul',
  'Md. Ashraful',
  'Md. Rezaul',
  'Md. Imran',
  'Md. Saiful',
  'Abdul Karim',
  'Nurul Amin',
  'Mehedi Hasan',
  'Tanvir Ahmed',
  'Rakibul Islam',
  'Sajjad Hossain',
  'Faisal Mahmud',
  'Shakib Al',
];

const MALE_LAST = [
  'Hossain',
  'Islam',
  'Rahman',
  'Mia',
  'Uddin',
  'Karim',
  'Chowdhury',
  'Sarker',
  'Molla',
  'Talukder',
  'Bhuiyan',
  'Haque',
  'Sheikh',
  'Sikder',
  'Bepari',
  'Howlader',
];

const FEMALE_FIRST = [
  'Taslima',
  'Nusrat',
  'Sadia',
  'Farhana',
  'Sharmin',
  'Nasrin',
  'Rokeya',
  'Sumaiya',
  'Mousumi',
  'Tania',
  'Ruma',
  'Salma',
  'Mitu',
  'Jannatul',
  'Laboni',
  'Monira',
  'Shirin',
  'Sultana',
  'Khaleda',
  'Sabina',
  'Fatema',
  'Nargis',
  'Parvin',
  'Afsana',
];

const FEMALE_LAST = [
  'Akter',
  'Begum',
  'Khatun',
  'Jahan',
  'Sultana',
  'Yasmin',
  'Parvin',
  'Chowdhury',
  'Rahman',
  'Islam',
  'Afrin',
  'Ferdous',
];

const PRESENT_AREAS = [
  'Konabari BSCIC Road, Gazipur',
  'Kashimpur Bazar, Gazipur',
  'Chandona Chowrasta, Gazipur',
  'Board Bazar, Gazipur',
  'Zirabo, Ashulia, Savar',
  'Baipayl, Ashulia, Savar',
  'Tongi Station Road, Gazipur',
  'Sector 11, Uttara, Dhaka',
  'Mirpur-10, Dhaka',
  'Maona, Sreepur, Gazipur',
];

const PERMANENT_DISTRICTS = [
  'Cumilla',
  'Mymensingh',
  'Bogura',
  'Rangpur',
  'Noakhali',
  'Barishal',
  'Tangail',
  'Sirajganj',
  'Kishoreganj',
  'Pabna',
  'Jamalpur',
  'Brahmanbaria',
  'Chandpur',
  'Rajshahi',
  'Dinajpur',
];

const BLOOD_GROUPS = ['A+', 'B+', 'O+', 'AB+', 'A-', 'B-', 'O-'] as const;
const MFS_PREFIXES = ['017', '018', '019', '016', '013', '014'] as const;

const BANK_PROFILES = [
  {
    bankName: 'Dutch-Bangla Bank PLC',
    branchName: 'Gazipur Chowrasta Branch',
    routingNumber: '090330418',
    acctPrefix: '105151',
  },
  {
    bankName: 'BRAC Bank PLC',
    branchName: 'Konabari SME Service Center',
    routingNumber: '060331426',
    acctPrefix: '150420',
  },
  {
    bankName: 'Islami Bank Bangladesh PLC',
    branchName: 'Board Bazar Branch',
    routingNumber: '125330194',
    acctPrefix: '205031',
  },
  {
    bankName: 'The City Bank PLC',
    branchName: 'Uttara Sector-7 Branch',
    routingNumber: '225264631',
    acctPrefix: '210480',
  },
  {
    bankName: 'Sonali Bank PLC',
    branchName: 'Gazipur Corporate Branch',
    routingNumber: '200330582',
    acctPrefix: '440812',
  },
] as const;

function makeMobile(): string {
  const prefix = pick(MFS_PREFIXES);
  const rest = String(randInt(10000000, 99999999));
  return `${prefix}${rest}`;
}

function makeNid(): string {
  return String(randInt(1985, 2002)) + String(randInt(100000, 999999));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addMinutesHHMM(hhmm: string, deltaMin: number): string {
  const [hStr, mStr] = hhmm.split(':');
  let total = Number(hStr) * 60 + Number(mStr) + deltaMin;
  total = ((total % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

async function generateDemoDatabase() {
  seedInitialDataIfNeeded();

  // 1. Branded Company Settings + PNG Logo + Bank Advice Signatories
  let logoDataUrl = '';
  if (fs.existsSync(LOGO_PNG_PATH)) {
    const pngBytes = fs.readFileSync(LOGO_PNG_PATH);
    logoDataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;
  }

  const demoSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    factoryName: 'Apex Knitwear & Apparel Ltd.',
    factoryAddress: 'Plot 42, BSCIC Industrial Estate, Konabari, Gazipur-1700, Bangladesh',
    factoryLogo: logoDataUrl,
    defaultWeeklyHolidays: [5],
    regularOtRate: 65,
    holidayOtRate: 130,
    holidayOtMode: 'multiplier',
    holidayOtMultiplier: 2,
    payableDaysMode: 'fixed_30',
    customPayableDays: 30,
    attendanceDeductionEnabled: true,
    deductionBasis: 'basic',
    otFormulaMode: 'fixed_rate',
    defaultAttendanceBonus: 1000,
    currency: 'BDT',
    currencySymbol: '৳',
    language: 'en',
    bankAdvice: {
      preparedByName: 'Md. Rafiqul Islam',
      preparedByTitle: 'Senior Officer, HR & Payroll',
      checkedByName: 'Farhana Yasmin',
      checkedByTitle: 'Manager, Finance & Accounts',
      authorizedByName: 'Engr. Tariqul Haque',
      authorizedByTitle: 'Managing Director',
      defaultSubject: 'Salary & Overtime Disbursement Advice for the Month',
      defaultFooterNote:
        'Please debit our designated corporate payroll account and credit the respective employee bank / MFS accounts as per the enclosed verified schedule.',
    },
  };
  saveSettings(demoSettings);

  const nowIso = '2026-12-23T09:00:00.000Z';

  // 2. Add Custom Payment Method ('upay') & Company Payroll Bank/MFS Accounts
  db.prepare(
    `INSERT OR IGNORE INTO payment_methods (
      code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails,
      isActive, isSystem, sortOrder, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'upay',
    'Upay Payroll',
    'উপায় (Upay Payroll)',
    'mfs',
    1,
    0,
    1,
    0,
    6,
    '2026-10-15T10:00:00.000Z',
    nowIso
  );

  const paymentMethods = listPaymentMethods();
  const pmByCode = new Map(paymentMethods.map((m) => [m.code, m]));

  const insertCompanyAccount = db.prepare(
    `INSERT INTO company_payment_accounts (
      label, paymentMethodId, bankOrProviderName, branchName, accountName,
      accountNumber, routingNumber, isDefault, isActive, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertCompanyAccount.run(
    'DBBL Corporate Payroll A/C',
    pmByCode.get('bank')!.id,
    'Dutch-Bangla Bank PLC',
    'Motijheel Foreign Exchange Branch',
    'Apex Knitwear & Apparel Ltd.',
    '105-110-0048921',
    '090274398',
    1,
    1,
    '2026-10-01T09:00:00.000Z',
    nowIso
  );

  insertCompanyAccount.run(
    'BRAC Bank Gazipur Payroll A/C',
    pmByCode.get('bank')!.id,
    'BRAC Bank PLC',
    'Gazipur Chowrasta SME Branch',
    'Apex Knitwear & Apparel Ltd.',
    '1501-204198-001',
    '060331426',
    0,
    1,
    '2026-10-05T11:30:00.000Z',
    nowIso
  );

  insertCompanyAccount.run(
    'bKash Corporate Disbursal Wallet',
    pmByCode.get('bkash')!.id,
    'bKash Limited',
    'Corporate Payroll Portal',
    'Apex Knitwear Payroll Disbursal',
    '01700-998811',
    '',
    0,
    1,
    '2026-10-08T14:15:00.000Z',
    nowIso
  );

  const companyAccounts = listCompanyPaymentAccounts();
  const defaultBankAcc = companyAccounts.find((a) => a.isDefault) || companyAccounts[0];
  const secondaryBankAcc = companyAccounts[1] || defaultBankAcc;
  const bkashCorpAcc =
    companyAccounts.find((a) => a.paymentMethodId === pmByCode.get('bkash')!.id) || defaultBankAcc;

  // 3. Add 1 Custom RBAC Role ('floor_supervisor') without adding fake user accounts
  const floorSupPermissions: RolePermissions = {
    dashboard: 'view',
    employees: 'view',
    attendance: 'manage',
    leaves: 'view',
    overtime: 'manage',
    bonus: 'none',
    loans: 'none',
    increments: 'none',
    settlements: 'none',
    payroll: 'none',
    reports: 'view',
    organization: 'none',
    system: 'none',
    users_security: 'none',
    backup: 'none',
  };

  db.prepare(
    `INSERT OR IGNORE INTO roles (
      slug, nameEn, nameBn, descriptionEn, descriptionBn, isSystem, permissions, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
  ).run(
    'floor_supervisor',
    'Floor Supervisor',
    'ফ্লোর সুপারভাইজার',
    'Department floor lead with attendance & OT oversight and view-only staff directory access.',
    'হাজিরা ও ওভারটাইম তদারকি এবং কর্মী তালিকা দেখার সীমিত অনুমতি।',
    JSON.stringify(floorSupPermissions),
    '2026-10-12T09:30:00.000Z',
    nowIso
  );

  // 4. Lookup Departments, Grades, Shifts
  const grades = listSalaryGrades();
  const gradeByCatAndOrder = new Map<string, (typeof grades)[number]>();
  for (const g of grades) {
    gradeByCatAndOrder.set(`${g.category}:${g.sortOrder}`, g);
  }
  const shifts = listShifts();
  const dayShift = shifts.find((s) => s.code === 'D') || shifts[0];
  const eveningShift = shifts.find((s) => s.code === 'E') || shifts[1] || dayShift;
  const nightShift = shifts.find((s) => s.code === 'N') || shifts[2] || dayShift;

  // 5. Build 100 Employees across all 9 departments, 20 designations, 12 grades, 3 shifts, 6 payment methods
  interface BlueprintSpec {
    department: string;
    section: string;
    designation: string;
    category: StaffCategory;
    gradeOrder: number;
    count: number;
    genderBias: 'M' | 'F' | 'MIX';
  }

  const workforceBlueprint: BlueprintSpec[] = [
    // Sewing (30)
    {department: 'Sewing', section: 'Line-01', designation: 'Senior Operator', category: 'worker', gradeOrder: 1, count: 6, genderBias: 'F'},
    {department: 'Sewing', section: 'Line-02', designation: 'Operator', category: 'worker', gradeOrder: 2, count: 10, genderBias: 'F'},
    {department: 'Sewing', section: 'Line-03', designation: 'Junior Operator', category: 'worker', gradeOrder: 3, count: 7, genderBias: 'F'},
    {department: 'Sewing', section: 'Line-04', designation: 'Helper', category: 'worker', gradeOrder: 4, count: 4, genderBias: 'MIX'},
    {department: 'Sewing', section: 'Production Floor', designation: 'Line Chief', category: 'staff', gradeOrder: 2, count: 2, genderBias: 'M'},
    {department: 'Sewing', section: 'Production Floor', designation: 'Floor In-Charge', category: 'officer', gradeOrder: 2, count: 1, genderBias: 'M'},

    // Cutting (12)
    {department: 'Cutting', section: 'Table-A', designation: 'Cutting Master', category: 'worker', gradeOrder: 1, count: 3, genderBias: 'M'},
    {department: 'Cutting', section: 'Table-B', designation: 'Operator', category: 'worker', gradeOrder: 2, count: 4, genderBias: 'M'},
    {department: 'Cutting', section: 'Table-C', designation: 'Junior Operator', category: 'worker', gradeOrder: 3, count: 3, genderBias: 'MIX'},
    {department: 'Cutting', section: 'Table-C', designation: 'Helper', category: 'worker', gradeOrder: 4, count: 1, genderBias: 'M'},
    {department: 'Cutting', section: 'Cutting Floor', designation: 'Supervisor', category: 'staff', gradeOrder: 2, count: 1, genderBias: 'M'},

    // Finishing (12)
    {department: 'Finishing', section: 'Hangtag & Trimming', designation: 'Senior Operator', category: 'worker', gradeOrder: 1, count: 2, genderBias: 'F'},
    {department: 'Finishing', section: 'Thread Sucking', designation: 'Operator', category: 'worker', gradeOrder: 2, count: 4, genderBias: 'F'},
    {department: 'Finishing', section: 'Poly & Clip', designation: 'Junior Operator', category: 'worker', gradeOrder: 3, count: 3, genderBias: 'F'},
    {department: 'Finishing', section: 'Helper Desk', designation: 'Helper', category: 'worker', gradeOrder: 4, count: 2, genderBias: 'MIX'},
    {department: 'Finishing', section: 'Finishing Floor', designation: 'Supervisor', category: 'staff', gradeOrder: 2, count: 1, genderBias: 'M'},

    // Quality (12)
    {department: 'Quality', section: 'End-Line QC', designation: 'Quality Inspector', category: 'worker', gradeOrder: 1, count: 4, genderBias: 'F'},
    {department: 'Quality', section: 'In-Line QC', designation: 'Quality Inspector', category: 'worker', gradeOrder: 2, count: 5, genderBias: 'MIX'},
    {department: 'Quality', section: 'AQL Audit', designation: 'Supervisor', category: 'staff', gradeOrder: 2, count: 2, genderBias: 'M'},
    {department: 'Quality', section: 'QA Lab', designation: 'Assistant Manager', category: 'officer', gradeOrder: 2, count: 1, genderBias: 'M'},

    // Iron (7)
    {department: 'Iron', section: 'Steam Press', designation: 'Iron Man', category: 'worker', gradeOrder: 2, count: 5, genderBias: 'M'},
    {department: 'Iron', section: 'Steam Press', designation: 'Helper', category: 'worker', gradeOrder: 4, count: 2, genderBias: 'M'},

    // Packing (8)
    {department: 'Packing', section: 'Carton Line', designation: 'Folder / Packer', category: 'worker', gradeOrder: 3, count: 6, genderBias: 'MIX'},
    {department: 'Packing', section: 'Export Bay', designation: 'Helper', category: 'worker', gradeOrder: 4, count: 1, genderBias: 'M'},
    {department: 'Packing', section: 'Export Bay', designation: 'Supervisor', category: 'staff', gradeOrder: 3, count: 1, genderBias: 'M'},

    // Store (7)
    {department: 'Store', section: 'Fabric & Trims', designation: 'Store Keeper', category: 'staff', gradeOrder: 1, count: 3, genderBias: 'M'},
    {department: 'Store', section: 'Accessories', designation: 'Store Keeper', category: 'staff', gradeOrder: 3, count: 3, genderBias: 'M'},
    {department: 'Store', section: 'Inventory Control', designation: 'Officer', category: 'officer', gradeOrder: 3, count: 1, genderBias: 'M'},

    // Maintenance (6)
    {department: 'Maintenance', section: 'Electrical & Boiler', designation: 'Senior Technician', category: 'staff', gradeOrder: 1, count: 2, genderBias: 'M'},
    {department: 'Maintenance', section: 'Sewing Machine', designation: 'Mechanic / Electrician', category: 'staff', gradeOrder: 2, count: 3, genderBias: 'M'},
    {department: 'Maintenance', section: 'Utility Engineering', designation: 'Assistant Manager', category: 'officer', gradeOrder: 2, count: 1, genderBias: 'M'},

    // Admin & Compliance (6)
    {department: 'Admin & Compliance', section: 'Security & Dispatch', designation: 'Office Assistant / Security', category: 'staff', gradeOrder: 4, count: 2, genderBias: 'M'},
    {department: 'Admin & Compliance', section: 'HR Desk', designation: 'Junior Officer', category: 'officer', gradeOrder: 4, count: 1, genderBias: 'F'},
    {department: 'Admin & Compliance', section: 'Compliance', designation: 'Officer', category: 'officer', gradeOrder: 3, count: 1, genderBias: 'F'},
    {department: 'Admin & Compliance', section: 'Accounts & Audit', designation: 'Senior Officer', category: 'officer', gradeOrder: 2, count: 1, genderBias: 'M'},
    {department: 'Admin & Compliance', section: 'Factory Management', designation: 'Manager', category: 'officer', gradeOrder: 1, count: 1, genderBias: 'M'},
  ];

  // Expand to exact 100 slots
  const expandedSpecs: Omit<BlueprintSpec, 'count'>[] = [];
  for (const spec of workforceBlueprint) {
    for (let i = 0; i < spec.count; i++) {
      const {count: _c, ...rest} = spec;
      expandedSpecs.push(rest);
    }
  }
  if (expandedSpecs.length !== 100) {
    throw new Error(`Expected 100 employees in blueprint, got ${expandedSpecs.length}`);
  }

  // Payment method distribution across 100 employees
  const pmPool: string[] = [
    ...Array(45).fill('bank'),
    ...Array(25).fill('bkash'),
    ...Array(12).fill('nagad'),
    ...Array(8).fill('rocket'),
    ...Array(5).fill('upay'),
    ...Array(5).fill('cash'),
  ];

  const insertEmpStmt = db.prepare(`
    INSERT INTO employees (
      employeeId, name, guardianName, mobile, nidNumber, presentAddress, permanentAddress,
      staffCategory, salaryGradeId, defaultShiftId, defaultOffDays, department, designation, section,
      joiningDate, basicSalary, houseRent, medicalAllowance, transportAllowance, otherAllowance,
      bankInfo, paymentMethodId, bankName, branchName, accountHolderName, accountNumber, routingNumber,
      isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount, status,
      photo, dob, gender, bloodGroup, emergencyContactName, emergencyContactMobile,
      emergencyContactRelation, nomineeName, nomineeRelation, nomineeMobile, nomineeNid,
      education, experienceDetails, punchCardId, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const shiftPoolCodes: ('D' | 'E' | 'N')[] = [
    ...Array(56).fill('D'),
    ...Array(24).fill('E'),
    ...Array(20).fill('N'),
  ];

  const usedNames = new Set<string>();

  for (let i = 0; i < 100; i++) {
    const num = 1001 + i;
    const employeeId = `EMP-${num}`;
    const punchCardId = String(num);
    const spec = expandedSpecs[i];
    const grade = gradeByCatAndOrder.get(`${spec.category}:${spec.gradeOrder}`)!;

    const isFemale =
      spec.genderBias === 'F' ? true : spec.genderBias === 'M' ? false : rand() < 0.45;
    const gender = isFemale ? 'Female' : 'Male';

    let name = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = isFemale
        ? `${pick(FEMALE_FIRST)} ${pick(FEMALE_LAST)}`
        : `${pick(MALE_FIRST)} ${pick(MALE_LAST)}`;
      if (!usedNames.has(candidate)) {
        name = candidate;
        usedNames.add(candidate);
        break;
      }
    }
    if (!name) {
      name = `${isFemale ? pick(FEMALE_FIRST) : pick(MALE_FIRST)} ${pick(MALE_LAST)}-${num}`;
    }

    const guardianName = `${pick(MALE_FIRST)} ${pick(MALE_LAST)}`;
    const mobile = makeMobile();
    const nidNumber = makeNid();
    const presentAddress = `House ${randInt(10, 98)}, ${pick(PRESENT_AREAS)}`;
    const permanentAddress = `Vill: ${pick(['Charpara', 'Noyapara', 'Bazarpara', 'Purbopara', 'Dakshindihi'])}, Dist: ${pick(PERMANENT_DISTRICTS)}`;

    const joinYear = spec.category === 'officer' ? randInt(2019, 2024) : randInt(2020, 2026);
    const joinMonth = joinYear === 2026 ? randInt(1, 9) : randInt(1, 12);
    const joinDay = randInt(1, 28);
    const joiningDate = `${joinYear}-${pad2(joinMonth)}-${pad2(joinDay)}`;

    // Officers & higher staff get slight realistic variation above grade base
    const seniorityBump =
      spec.category === 'officer' ? (i % 3) * 1500 : spec.category === 'staff' ? (i % 4) * 400 : (i % 5) * 150;
    const basicSalary = grade.basicSalary + seniorityBump;
    const houseRent = Math.round(basicSalary * 0.5);
    const medicalAllowance = grade.medicalAllowance;
    const transportAllowance = grade.transportAllowance;
    const otherAllowance = grade.otherAllowance;

    // Assign shift (officers stay on Day Shift, maintenance/security rotate Night)
    let shiftDef = dayShift;
    if (spec.category !== 'officer') {
      const sCode = shiftPoolCodes[(i * 7 + 3) % shiftPoolCodes.length];
      shiftDef = sCode === 'N' ? nightShift : sCode === 'E' ? eveningShift : dayShift;
    }
    const defaultOffDays =
      spec.department === 'Maintenance' && i % 2 === 1
        ? [6]
        : spec.department === 'Admin & Compliance' && spec.category === 'staff' && i % 2 === 1
          ? [0]
          : [5];

    // Officers always Bank Transfer; remaining employees follow realistic 6-method distribution
    const pmCode = spec.category === 'officer' ? 'bank' : pmPool[(i * 11 + 5) % pmPool.length];
    const pmDef = pmByCode.get(pmCode) || pmByCode.get('bank')!;

    let bankName = '';
    let branchName = '';
    let accountHolderName = '';
    let accountNumber = '';
    let routingNumber = '';

    if (pmDef.category === 'bank') {
      const bankProf = BANK_PROFILES[i % BANK_PROFILES.length];
      bankName = bankProf.bankName;
      branchName = bankProf.branchName;
      accountHolderName = name;
      accountNumber = `${bankProf.acctPrefix}${String(100000 + num * 17)}`;
      routingNumber = bankProf.routingNumber;
    } else if (pmDef.category === 'mfs') {
      bankName = pmDef.nameEn;
      branchName = 'Personal Verified Wallet';
      accountHolderName = name;
      accountNumber = mobile;
      routingNumber = '';
    }

    const bankInfo = formatStructuredBankSummary(
      {
        paymentMethodId: pmDef.id,
        bankName,
        accountNumber,
        bankInfo: '',
      },
      paymentMethods
    );

    const status = i >= 95 ? 'Inactive' : 'Active';
    const isNightAllowanceEligible = spec.category === 'officer' ? 0 : 1;
    const isAttendanceBonusEligible = spec.category === 'officer' ? 0 : 1;
    const attendanceBonusAmount = spec.category === 'staff' ? 1200 : null;

    const dobYear = randInt(1982, 2003);
    const dob = `${dobYear}-${pad2(randInt(1, 12))}-${pad2(randInt(1, 28))}`;
    const bloodGroup = pick(BLOOD_GROUPS);
    const emergencyRel = isFemale ? pick(['Husband', 'Father', 'Brother']) : pick(['Wife', 'Father', 'Brother']);
    const emergencyContactName = `${pick(MALE_FIRST)} ${pick(MALE_LAST)}`;
    const emergencyContactMobile = makeMobile();

    const nomineeRel = isFemale ? pick(['Husband', 'Son', 'Mother']) : pick(['Wife', 'Mother', 'Father']);
    const nomineeName =
      nomineeRel === 'Wife' || nomineeRel === 'Mother'
        ? `${pick(FEMALE_FIRST)} ${pick(FEMALE_LAST)}`
        : `${pick(MALE_FIRST)} ${pick(MALE_LAST)}`;
    const nomineeMobile = makeMobile();
    const nomineeNid = makeNid();

    const education =
      spec.category === 'officer'
        ? pick(['MBA (HRM)', 'B.Sc in Textile Engineering', 'BBA (Accounting)', 'M.Com (Management)'])
        : spec.category === 'staff'
          ? pick(['HSC Pass', 'B.A. / B.Com', 'Diploma in Electrical', 'SSC Pass'])
          : pick(['Class VIII', 'SSC Pass', 'Class V', 'HSC Pass']);

    const experienceDetails =
      spec.category === 'officer'
        ? `${randInt(4, 11)} years in RMG Factory Operations & Compliance`
        : spec.category === 'staff'
          ? `${randInt(2, 8)} years in Garments Floor Supervision / Store`
          : `${randInt(1, 6)} years in Knit Composite Apparel Floor`;

    insertEmpStmt.run(
      employeeId,
      name,
      guardianName,
      mobile,
      nidNumber,
      presentAddress,
      permanentAddress,
      spec.category,
      grade.id,
      shiftDef.id,
      JSON.stringify(defaultOffDays),
      spec.department,
      spec.designation,
      spec.section,
      joiningDate,
      basicSalary,
      houseRent,
      medicalAllowance,
      transportAllowance,
      otherAllowance,
      bankInfo,
      pmDef.id,
      bankName,
      branchName,
      accountHolderName,
      accountNumber,
      routingNumber,
      isNightAllowanceEligible,
      isAttendanceBonusEligible,
      attendanceBonusAmount,
      status,
      '',
      dob,
      gender,
      bloodGroup,
      emergencyContactName,
      emergencyContactMobile,
      emergencyRel,
      nomineeName,
      nomineeRel,
      nomineeMobile,
      nomineeNid,
      education,
      experienceDetails,
      punchCardId,
      `${joiningDate}T08:00:00.000Z`,
      nowIso
    );
  }

  const employees = listEmployees();
  const activeEmployees = employees.filter((e) => e.status === 'Active');
  const shiftById = new Map(shifts.map((s) => [s.id, s]));

  // 6. Seed November 2026 (Complete 30 days, Locked, 100% Paid) & December 2026 (Days 1-23, Open, Partial Paid)
  const insertRosterStmt = db.prepare(
    `INSERT OR REPLACE INTO roster_entries (monthKey, employeeId, day, shiftId, isWeeklyOff, note)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertAttStmt = db.prepare(
    `INSERT OR REPLACE INTO attendance (monthKey, employeeId, day, status, regularOtHours, holidayOtHours, inTime, outTime, lateMinutes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertAdjStmt = db.prepare(
    `INSERT OR REPLACE INTO monthly_adjustments (
      monthKey, employeeId, extraRegularOtHours, extraHolidayOtHours,
      attendanceBonus, attendanceBonusOverride, festivalBonus, productionBonus,
      nightAllowance, otherBonus, otherDeduction, deductionNote, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  function populateMonthCycle(year: number, month: number, maxAttDay: number, totalMonthDays: number, isDecember: boolean) {
    const monthKey = getMonthKey(year, month);
    const cfg = getOrCreateMonthConfig(year, month);

    // Build rosters and attendance inside a fast transaction
    db.exec('BEGIN IMMEDIATE;');
    try {
      for (let idx = 0; idx < activeEmployees.length; idx++) {
        const emp = activeEmployees[idx];
        const baseShift = shiftById.get(emp.defaultShiftId ?? dayShift.id) || dayShift;
        const offSet = new Set(emp.defaultOffDays?.length ? emp.defaultOffDays : [5]);

        for (let d = 1; d <= totalMonthDays; d++) {
          const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
          const isWeeklyOff = offSet.has(dow);
          // Occasional mid-month shift swap for a few workers
          const shiftForDay =
            emp.staffCategory !== 'officer' && idx % 14 === 0 && d > 15
              ? nightShift
              : baseShift;

          insertRosterStmt.run(
            monthKey,
            emp.employeeId,
            d,
            shiftForDay.id,
            isWeeklyOff ? 1 : 0,
            isWeeklyOff ? 'Weekly Off' : ''
          );

          if (d > maxAttDay) continue;

          // Dec 16 is Victory Day Government Holiday ('G')
          if (isDecember && d === 16) {
            const worksHolidayOt = emp.staffCategory === 'worker' && idx % 3 === 0;
            insertAttStmt.run(
              monthKey,
              emp.employeeId,
              d,
              'G',
              0,
              worksHolidayOt ? 6 : 0,
              worksHolidayOt ? '08:00' : '',
              worksHolidayOt ? '14:30' : '',
              0
            );
            continue;
          }

          if (isWeeklyOff) {
            const worksWeekendOt = emp.department === 'Maintenance' && d === (isDecember ? 11 : 13) && idx % 2 === 0;
            insertAttStmt.run(
              monthKey,
              emp.employeeId,
              d,
              'W',
              0,
              worksWeekendOt ? 5 : 0,
              worksWeekendOt ? '08:30' : '',
              worksWeekendOt ? '14:00' : '',
              0
            );
            continue;
          }

          // Working day status & realistic timing
          const roll = rand();
          let status: AttendanceStatus = 'P';
          let regOt = 0;
          let inTime = '';
          let outTime = '';
          let lateMinutes = 0;

          if (roll < 0.035) {
            status = 'A';
          } else if (roll < 0.065) {
            status = 'L';
          } else if (roll < 0.085) {
            status = 'H';
            inTime = addMinutesHHMM(shiftForDay.startTime, randInt(-5, 10));
            outTime = addMinutesHHMM(shiftForDay.startTime, 240);
          } else {
            status = 'P';
            const isLate = rand() < 0.11;
            const offsetMin = isLate ? randInt(16, 42) : randInt(-12, 12);
            lateMinutes = isLate ? offsetMin : 0;
            inTime = addMinutesHHMM(shiftForDay.startTime, offsetMin);

            if (emp.staffCategory !== 'officer' && rand() < 0.62) {
              regOt = pick([1, 1.5, 2, 2.5, 3]);
            }
            const shiftMinutes = shiftForDay.isNightShift ? 480 : 540;
            outTime = addMinutesHHMM(shiftForDay.startTime, shiftMinutes + Math.round(regOt * 60));
          }

          insertAttStmt.run(
            monthKey,
            emp.employeeId,
            d,
            status,
            regOt,
            0,
            inTime,
            outTime,
            lateMinutes
          );
        }
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    // Monthly adjustments & night allowance sync
    const attAll = getMonthAttendance(monthKey);
    const rosterAll = getMonthRosterEntries(monthKey);
    const attByEmp = new Map<string, AttendanceRecord[]>();
    for (const a of attAll) {
      const list = attByEmp.get(a.employeeId);
      if (list) list.push(a);
      else attByEmp.set(a.employeeId, [a]);
    }
    const rosterByEmp = new Map<string, RosterEntry[]>();
    for (const r of rosterAll) {
      const list = rosterByEmp.get(r.employeeId);
      if (list) list.push(r);
      else rosterByEmp.set(r.employeeId, [r]);
    }

    db.exec('BEGIN IMMEDIATE;');
    try {
      for (let idx = 0; idx < activeEmployees.length; idx++) {
        const emp = activeEmployees[idx];
        const nightSummary = calculateEmployeeRosterNightSummary({
          employee: emp,
          config: cfg,
          attendanceList: attByEmp.get(emp.employeeId) || [],
          rosterEntries: rosterByEmp.get(emp.employeeId) || [],
          shifts,
        });

        const prodBonus =
          emp.staffCategory === 'worker' && (emp.department === 'Sewing' || emp.department === 'Finishing') && idx % 3 === 0
            ? pick([500, 750, 1000, 1200])
            : 0;
        const festBonus = isDecember && emp.staffCategory !== 'worker' && idx % 4 === 0 ? 1500 : 0;
        const otherBonus = !isDecember && emp.department === 'Quality' && idx % 5 === 0 ? 500 : 0;
        const hasDeduction = idx % 11 === 0;
        const otherDeduction = hasDeduction ? pick([500, 1000, 1500]) : 0;
        const deductionNote = hasDeduction ? 'Salary advance installment' : '';

        if (
          nightSummary.nightAllowanceAmount > 0 ||
          prodBonus > 0 ||
          festBonus > 0 ||
          otherBonus > 0 ||
          otherDeduction > 0
        ) {
          insertAdjStmt.run(
            monthKey,
            emp.employeeId,
            0,
            0,
            0,
            null,
            festBonus,
            prodBonus,
            nightSummary.nightAllowanceAmount,
            otherBonus,
            otherDeduction,
            deductionNote,
            nowIso
          );
        }
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    // Recompute salary rows for disbursement records
    const refreshedCfg = getOrCreateMonthConfig(year, month);
    const adjByEmp = new Map<string, MonthlyAdjustment>();
    for (const adj of getMonthAdjustments(monthKey)) {
      adjByEmp.set(adj.employeeId, adj);
    }

    const disbursements: Parameters<typeof upsertDisbursementsBatch>[0] = [];
    for (let idx = 0; idx < activeEmployees.length; idx++) {
      const emp = activeEmployees[idx];
      const calc = calculateEmployeeSalary(
        idx + 1,
        emp,
        refreshedCfg,
        attByEmp.get(emp.employeeId) || [],
        adjByEmp.get(emp.employeeId),
        {
          rosterEntries: rosterAll,
          shifts,
        }
      );

      const pm = pmByCode.get(
        paymentMethods.find((m) => m.id === emp.paymentMethodId)?.code || 'bank'
      );
      const isBank = pm?.category === 'bank';
      const isMfs = pm?.category === 'mfs';

      if (!isDecember) {
        // Nov 2026: 100% Paid & finalized
        const corpAccId = isBank
          ? idx % 3 === 0
            ? secondaryBankAcc.id
            : defaultBankAcc.id
          : isMfs
            ? bkashCorpAcc.id
            : null;
        disbursements.push({
          monthKey,
          employeeId: emp.employeeId,
          status: 'paid',
          paidAmount: round2(calc.netSalary),
          paymentMethodId: emp.paymentMethodId ?? null,
          companyAccountId: corpAccId,
          paymentDate: isBank ? '2026-12-05' : '2026-12-06',
          referenceNo: isBank
            ? `BEFTN-NOV26-${pad2((idx % 4) + 1)}`
            : isMfs
              ? `MFS-NOV26-${pm!.code.toUpperCase()}`
              : 'CASH-NOV26-REG',
          note: isBank ? 'November 2026 Bank Advice Batch' : 'November 2026 Monthly Disbursal',
          updatedBy: 'payroll_admin',
        });
      } else {
        // Dec 2026: Partial Paid (~45 Bank + Officer/Staff marked Paid, remaining MFS/Workers Unpaid)
        const shouldMarkPaid = isBank || emp.staffCategory === 'officer';
        if (shouldMarkPaid) {
          disbursements.push({
            monthKey,
            employeeId: emp.employeeId,
            status: 'paid',
            paidAmount: round2(calc.netSalary),
            paymentMethodId: emp.paymentMethodId ?? null,
            companyAccountId: isBank
              ? idx % 3 === 0
                ? secondaryBankAcc.id
                : defaultBankAcc.id
              : bkashCorpAcc.id,
            paymentDate: '2026-12-22',
            referenceNo: isBank ? 'BEFTN-DEC26-EARLY' : 'MFS-DEC26-EARLY',
            note: 'December 2026 Early Batch Cleared',
            updatedBy: 'payroll_admin',
          });
        } else {
          disbursements.push({
            monthKey,
            employeeId: emp.employeeId,
            status: 'unpaid',
            paidAmount: 0,
            paymentMethodId: emp.paymentMethodId ?? null,
            companyAccountId: null,
            paymentDate: '',
            referenceNo: '',
            note: 'Scheduled for month-end closing cycle',
            updatedBy: 'payroll_admin',
          });
        }
      }
    }

    upsertDisbursementsBatch(disbursements);

    if (!isDecember) {
      const novHash = computeMonthDataHash(monthKey);
      db.prepare('UPDATE month_configs SET isLocked = 1, dataHash = ?, updatedAt = ? WHERE monthKey = ?').run(
        novHash,
        '2026-12-06T16:30:00.000Z',
        monthKey
      );
    } else {
      refreshMonthHashIfUnlocked(monthKey);
    }
  }

  populateMonthCycle(2026, 11, 30, 30, false);
  populateMonthCycle(2026, 12, 23, 31, true);

  // 7. Realistic Operational Domain Audit Logs (No fake auth/user audit rows)
  db.prepare('DELETE FROM audit_logs').run();
  const auditEntries: Array<[string, string, string, string]> = [
    ['2026-10', 'COMPANY_PROFILE_SETUP', 'Configured Apex Knitwear & Apparel Ltd. company profile, brand logo & Bank Advice signatories', '2026-10-15T10:15:00.000Z'],
    ['2026-10', 'PAYMENT_METHOD_ADD', 'Added custom payment method: Upay Payroll (MFS)', '2026-10-15T10:30:00.000Z'],
    ['2026-10', 'BANK_ACCOUNT_ADD', 'Configured 3 corporate payroll accounts (DBBL Default, BRAC Bank Gazipur, bKash Wallet)', '2026-10-16T11:00:00.000Z'],
    ['2026-10', 'EMPLOYEE_BULK_IMPORT', 'Onboarded 100 employees across 9 departments with structured Bank/MFS & nominee details', '2026-10-28T15:40:00.000Z'],
    ['2026-11', 'ROSTER_BULK_ASSIGN', 'Assigned November 2026 Day, Evening & Night shift schedules for 95 active employees', '2026-11-01T08:15:00.000Z'],
    ['2026-11', 'ATTENDANCE_BIOMETRIC_SYNC', 'Synchronized November 2026 daily attendance & punch-card logs (30 days)', '2026-11-30T19:00:00.000Z'],
    ['2026-11', 'NIGHT_ALLOWANCE_SYNC', 'Reconciled November 2026 Night Shift attendance allowances across eligible staff', '2026-12-02T12:10:00.000Z'],
    ['2026-11', 'BANK_ADVICE_EXPORT', 'Generated signed November 2026 BEFTN Bank Advice & MFS disbursement schedule', '2026-12-05T10:00:00.000Z'],
    ['2026-11', 'DISBURSEMENT_BATCH', 'Marked all 95 November 2026 active payroll disbursements as Paid (BEFTN & MFS)', '2026-12-06T15:45:00.000Z'],
    ['2026-11', 'MONTH_LOCK', 'Locked November 2026 payroll cycle with verified SHA-256 integrity hash', '2026-12-06T16:30:00.000Z'],
    ['2026-12', 'ROSTER_BULK_ASSIGN', 'Published December 2026 31-day shift roster & weekly holiday assignments', '2026-12-01T08:20:00.000Z'],
    ['2026-12', 'HOLIDAY_OT_RECORD', 'Recorded Victory Day (16 Dec) Government Holiday & essential Holiday OT punches', '2026-12-17T09:45:00.000Z'],
    ['2026-12', 'DISBURSEMENT_BATCH', 'Cleared early December 2026 Bank Transfer & Officer disbursement batch (42 employees Paid)', '2026-12-22T16:20:00.000Z'],
    ['2026-12', 'ATTENDANCE_BIOMETRIC_SYNC', 'Synced December 2026 biometric check-in/out logs through Day 23', '2026-12-23T08:50:00.000Z'],
  ];

  const insertAuditStmt = db.prepare(
    'INSERT INTO audit_logs (monthKey, action, details, actorUsername, targetUsername, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const [mk, action, details, createdAt] of auditEntries) {
    insertAuditStmt.run(mk, action, details, 'system_demo', '', createdAt);
  }

  // Ensure auth tables are completely clean inside demo.db
  db.exec('DELETE FROM users; DELETE FROM user_sessions; DELETE FROM login_history;');

  // Verify integrity & flatten WAL into single portable samples/demo.db file
  const ic = db.prepare('PRAGMA integrity_check;').all() as Array<Record<string, unknown>>;
  const fkc = db.prepare('PRAGMA foreign_key_check;').all();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.exec('PRAGMA journal_mode = DELETE;');

  const empCount = (db.prepare('SELECT COUNT(*) as cnt FROM employees').get() as {cnt: number}).cnt;
  const attCount = (db.prepare('SELECT COUNT(*) as cnt FROM attendance').get() as {cnt: number}).cnt;
  const disbCount = (db.prepare('SELECT COUNT(*) as cnt FROM salary_disbursements').get() as {cnt: number}).cnt;
  const accCount = (db.prepare('SELECT COUNT(*) as cnt FROM company_payment_accounts').get() as {cnt: number}).cnt;
  const pmCount = (db.prepare('SELECT COUNT(*) as cnt FROM payment_methods').get() as {cnt: number}).cnt;
  const roleCount = (db.prepare('SELECT COUNT(*) as cnt FROM roles').get() as {cnt: number}).cnt;

  db.close();

  console.log(
    JSON.stringify(
      {
        target: TARGET_DB_PATH,
        integrity: ic,
        foreignKeyViolations: fkc.length,
        counts: {
          employees: empCount,
          attendance: attCount,
          disbursements: disbCount,
          companyAccounts: accCount,
          paymentMethods: pmCount,
          roles: roleCount,
        },
      },
      null,
      2
    )
  );
}

await generateDemoDatabase();
