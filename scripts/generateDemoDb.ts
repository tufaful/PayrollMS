import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateEmployeeRosterNightSummary,
  calculateEmployeeSalary,
  computeRecurringTotalsForMonth,
  DEFAULT_LATE_POLICY_CONFIG,
  DEFAULT_PF_CONFIG,
  DEFAULT_TAX_CONFIG,
  formatStructuredBankSummary,
  getMonthKey,
  round2,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type EmployeeRecurringItem,
  type MonthlyAdjustment,
  type RolePermissions,
  type RosterEntry,
  type StaffCategory,
} from '../src/shared/payrollEngine.ts';

const TARGET_DB_PATH = path.resolve(process.cwd(), 'samples', 'demo.db');
const TARGET_ATTLOG_PATH = path.resolve(process.cwd(), 'samples', '1_attlog.dat');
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
  listSalaryGrades,
  listShifts,
  listPaymentMethods,
  listCompanyPaymentAccounts,
  listEmployees,
  listRecurringItems,
  listSalaryArrears,
  getOrCreateMonthConfig,
  getMonthAttendance,
  getMonthAdjustments,
  getMonthRosterEntries,
  getMonthLoanDeductionsMap,
  computeMonthDataHash,
  refreshMonthHashIfUnlocked,
  upsertDisbursementsBatch,
  createLoan,
  updateLoan,
  applyMonthLoanEmis,
  recordLoanRepayment,
  saveLeaveQuotaConfig,
  saveLeaveType,
  addLeaveCredit,
  createLeaveRequest,
  updateLeaveRequestStatus,
  createIncrementRecord,
  saveRecurringItem,
  distributePfProfit,
  recordPfWithdrawal,
  getEmployeePfBalance,
  saveTdsChallan,
  createSalaryArrear,
  postPendingArrearsForMonth,
  addManualPfEntry,
  applyMonthPfContributions,
  freezeMonthPayrollSnapshots,
  saveSettlement,
  saveEmployeeDocument,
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

function makeMinimalPdfBuffer(title: string, lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const contentLines = [
    'BT',
    '/F1 16 Tf',
    '50 760 Td',
    `(${esc(title)}) Tj`,
    '/F1 11 Tf',
    '0 -28 Td',
    ...lines.flatMap((line) => [`(${esc(line)}) Tj`, '0 -18 Td']),
    'ET',
  ].join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(contentLines, 'utf8')} >> stream\n${contentLines}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj + '\n';
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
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
    idleTimeoutMinutes: 15,
    taxConfig: {
      ...DEFAULT_TAX_CONFIG,
      enabled: true,
      basis: 'gross',
      annualExemptionAmount: 350000,
      slabs: [
        {upToAnnualAmount: 100000, ratePercent: 5},
        {upToAnnualAmount: 400000, ratePercent: 10},
        {upToAnnualAmount: 500000, ratePercent: 15},
        {upToAnnualAmount: null, ratePercent: 20},
      ],
    },
    pfConfig: {
      ...DEFAULT_PF_CONFIG,
      enabled: true,
      basis: 'basic',
      employeeContributionPercent: 8,
      employerContributionPercent: 8,
    },
    latePolicyConfig: {
      ...DEFAULT_LATE_POLICY_CONFIG,
      enabled: true,
      basis: 'basic',
      lateDaysPerPenalty: 3,
      deductDaysPerPenalty: 1,
      maxPenaltyDaysPerMonth: 2,
    },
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
      isNightAllowanceEligible, isAttendanceBonusEligible, attendanceBonusAmount,
      isPfEnrolled, isTaxExempt, monthlyTaxOverride, isOvertimeEligible,
      status, photo, dob, gender, bloodGroup, emergencyContactName, emergencyContactMobile,
      emergencyContactRelation, nomineeName, nomineeRelation, nomineeMobile, nomineeNid,
      education, experienceDetails, punchCardId,
      email, maritalStatus, nationality, passportOrBirthNo, religion,
      employmentType, confirmationDate, contractEndDate, noticePeriodDays,
      workLocation, reportingManagerId, tinNumber, taxZone, pfJoinDate, pfMemberId,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

    // Keep all 9 departments, 20 designations, 12 grades, and management (Admin & Compliance) Active.
    // Mark 5 separated employees from multi-headcount production roles for Full & Final settlement demos.
    const SEPARATED_INDICES = new Set([14, 36, 46, 61, 78]); // EMP-1015, EMP-1037, EMP-1047, EMP-1062, EMP-1079
    const status = SEPARATED_INDICES.has(i) ? 'Inactive' : 'Active';
    const isNightAllowanceEligible = spec.category === 'officer' ? 0 : 1;
    const isAttendanceBonusEligible = spec.category === 'officer' ? 0 : 1;
    const isOvertimeEligible = spec.category === 'officer' ? 0 : 1;
    const attendanceBonusAmount = spec.category === 'staff' ? 1200 : null;

    const employmentType =
      i >= 88 && i < 93
        ? 'probation'
        : i >= 82 && i < 88
          ? 'contractual'
          : 'permanent';
    const confirmationDate =
      employmentType === 'permanent'
        ? `${Math.min(2026, joinYear + (joinMonth > 9 ? 1 : 0))}-${pad2(((joinMonth + 2) % 12) + 1)}-${pad2(joinDay)}`
        : '';
    const contractEndDate =
      employmentType === 'contractual'
        ? `2027-${pad2((i % 4) + 1)}-${pad2(15 + (i % 12))}`
        : '';
    const noticePeriodDays = spec.category === 'officer' ? 60 : 30;
    const workLocation =
      spec.department === 'Admin & Compliance' && spec.category === 'officer'
        ? 'Uttara Corporate Office'
        : spec.department === 'Iron' || spec.department === 'Packing'
          ? 'Ashulia Finishing Unit'
          : 'Konabari Main Plant';
    const reportingManagerId =
      i === 99
        ? ''
        : spec.department === 'Sewing' && i !== 29
          ? 'EMP-1030'
          : spec.department === 'Quality' && i !== 65
            ? 'EMP-1066'
            : spec.department === 'Maintenance' && i !== 93
              ? 'EMP-1094'
              : 'EMP-1100';

    const isPfEnrolled = employmentType === 'permanent' && (spec.category !== 'worker' || i % 2 === 0) ? 1 : 0;
    const pfJoinDate = isPfEnrolled ? confirmationDate || joiningDate : '';
    const pfMemberId = isPfEnrolled ? `PF-${num}` : '';
    const grossEst = basicSalary + houseRent + medicalAllowance + transportAllowance + otherAllowance;
    const isTaxExempt = grossEst * 12 <= 350000 ? 1 : 0;
    const monthlyTaxOverride = num === 1100 ? 2500 : num === 1099 ? 1200 : null;
    const tinNumber = !isTaxExempt || spec.category === 'officer' ? `${randInt(1000, 9999)}${randInt(1000, 9999)}${randInt(1000, 9999)}` : '';
    const taxZone = tinNumber ? pick(['Circle-14, Gazipur', 'Circle-08, Dhaka Zone-5', 'Circle-22, Uttara']) : '';
    const emailSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
    const email = spec.category === 'officer' || spec.category === 'staff' ? `${emailSlug}.${num}@apexknitwear.example` : '';
    const maritalStatus = rand() < 0.68 ? 'Married' : 'Single';
    const religion = rand() < 0.88 ? 'Islam' : 'Hinduism';
    const passportOrBirthNo = spec.category === 'officer' && i % 2 === 0 ? `A${randInt(10000000, 99999999)}` : '';

    const dobYear = randInt(1982, 2003);
    const dob = `${dobYear}-${pad2(randInt(1, 12))}-${pad2(randInt(1, 28))}`;
    const bloodGroup = pick(BLOOD_GROUPS);
    const emergencyRel = pick(['Spouse', 'Father', 'Mother', 'Brother']);
    const emergencyContactName = `${pick(MALE_FIRST)} ${pick(MALE_LAST)}`;
    const emergencyContactMobile = makeMobile();
    const nomineeRel = pick(['Spouse', 'Mother', 'Father', 'Sister', 'Child']);
    const nomineeName = `${pick(isFemale ? MALE_FIRST : FEMALE_FIRST)} ${pick(isFemale ? MALE_LAST : FEMALE_LAST)}`;
    const nomineeMobile = makeMobile();
    const nomineeNid = makeNid();
    const education =
      spec.category === 'officer'
        ? pick(['B.Sc. in Textile Engineering', 'BBA / MBA', 'M.Com (Accounting)', 'Honors in Management'])
        : spec.category === 'staff'
          ? pick(['Diploma in Mechanical', 'HSC', 'B.A. / BSS', 'Diploma in Electrical'])
          : pick(['SSC', 'JSC', 'Class 8', 'HSC']);
    const experienceDetails =
      spec.category === 'officer'
        ? `${randInt(4, 10)} years in RMG compliance, HR & operations`
        : spec.category === 'staff'
          ? `${randInt(3, 8)} years in knitwear production supervision`
          : `${randInt(1, 6)} years experience in garment line operations`;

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
      isPfEnrolled,
      isTaxExempt,
      monthlyTaxOverride,
      isOvertimeEligible,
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
      email,
      maritalStatus,
      'Bangladeshi',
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
      `${joiningDate}T08:00:00.000Z`,
      nowIso
    );
  }

  const employees = listEmployees();
  const activeEmployees = employees.filter((e) => e.status === 'Active');
  const inactiveEmployees = employees.filter((e) => e.status === 'Inactive');
  const shiftById = new Map(shifts.map((s) => [s.id, s]));

  // 5b. Seed Leave Quotas, Custom Leave Type, Credits, Loans, Recurring Items, Arrears, Increments & PF Opening Entries
  saveLeaveQuotaConfig({year: 2026, annualQuota: 14, casualQuota: 10, sickQuota: 14});
  try {
    saveLeaveType({
      code: 'paternity',
      nameEn: 'Paternity Leave',
      nameBn: 'পিতৃত্বকালীন ছুটি',
      defaultQuota: 5,
      isPaid: true,
      genderRule: 'male',
      allowHalfDay: false,
      sortOrder: 12,
    });
  } catch {
    // Ignore if already seeded
  }

  for (const empId of ['EMP-1001', 'EMP-1005', 'EMP-1012', 'EMP-1030', 'EMP-1066']) {
    addLeaveCredit({
      employeeId: empId,
      year: 2026,
      leaveTypeCode: 'comp_off',
      days: empId === 'EMP-1030' ? 3 : 2,
      reason: 'Festival/emergency holiday duty compensatory credit',
      grantedBy: 'system_demo',
    });
  }

  // Loans & Advances (mix of active, interest-bearing, paused, and paid)
  const loanSpecs = [
    {employeeId: 'EMP-1002', loanType: 'advance' as const, principalAmount: 6000, interestRatePercent: 0, monthlyInstallment: 2000, startMonthKey: '2026-11', reason: 'Medical emergency salary advance'},
    {employeeId: 'EMP-1010', loanType: 'loan' as const, principalAmount: 18000, interestRatePercent: 8, monthlyInstallment: 3000, startMonthKey: '2026-11', reason: 'Family housing repair loan (8% flat interest)'},
    {employeeId: 'EMP-1025', loanType: 'advance' as const, principalAmount: 5000, interestRatePercent: 0, monthlyInstallment: 2500, startMonthKey: '2026-10', reason: 'Children school admission fee'},
    {employeeId: 'EMP-1044', loanType: 'loan' as const, principalAmount: 12000, interestRatePercent: 5, monthlyInstallment: 2000, startMonthKey: '2026-12', reason: 'Personal welfare loan (paused on request)'},
    {employeeId: 'EMP-1071', loanType: 'advance' as const, principalAmount: 4000, interestRatePercent: 0, monthlyInstallment: 2000, startMonthKey: '2026-11', reason: 'Urgent travel advance'},
    {employeeId: 'EMP-1015', loanType: 'advance' as const, principalAmount: 3000, interestRatePercent: 0, monthlyInstallment: 1500, startMonthKey: '2026-10', reason: 'Pre-separation salary advance'},
  ];
  const createdLoans = loanSpecs.map((spec) => createLoan({...spec, createdBy: 'system_demo'}));
  // Mark EMP-1025 advance as fully paid via cash repayments
  recordLoanRepayment({
    loanId: createdLoans[2].id,
    monthKey: '2026-10',
    amount: 2500,
    source: 'manual',
    paymentMethod: 'Cash',
    note: 'Direct cash settlement at accounts desk',
    recordedBy: 'system_demo',
  });
  recordLoanRepayment({
    loanId: createdLoans[2].id,
    monthKey: '2026-11',
    amount: 2500,
    source: 'manual',
    paymentMethod: 'bKash',
    note: 'Final advance payoff via bKash',
    recordedBy: 'system_demo',
  });
  // Pause EMP-1044 welfare loan to showcase paused status
  updateLoan(createdLoans[3].id, {
    status: 'paused',
    reason: 'Temporarily paused per HR hardship approval',
  });

  // Recurring Allowances & Deductions (fixed & percent_basic across departments)
  const recurringSpecs: Array<{
    employeeId: string;
    itemType: 'allowance' | 'deduction';
    name: string;
    calcMode: 'fixed' | 'percent_basic';
    amount: number;
    startMonthKey: string;
    endMonthKey: string | null;
    note: string;
  }> = [
    {employeeId: 'EMP-1001', itemType: 'allowance', name: 'Multi-Skill Allowance', calcMode: 'fixed', amount: 800, startMonthKey: '2026-10', endMonthKey: null, note: 'Certified on 3 sewing operations'},
    {employeeId: 'EMP-1014', itemType: 'allowance', name: 'Line Lead Incentive', calcMode: 'percent_basic', amount: 5, startMonthKey: '2026-11', endMonthKey: '2027-06', note: 'High-efficiency sewing line pilot'},
    {employeeId: 'EMP-1030', itemType: 'allowance', name: 'Mobile & Data Allowance', calcMode: 'fixed', amount: 1200, startMonthKey: '2026-01', endMonthKey: null, note: 'Floor supervision communication'},
    {employeeId: 'EMP-1066', itemType: 'allowance', name: 'Conveyance Top-Up', calcMode: 'fixed', amount: 2000, startMonthKey: '2026-06', endMonthKey: null, note: 'Inter-unit QA lab travel'},
    {employeeId: 'EMP-1094', itemType: 'allowance', name: 'On-Call Engineering Allowance', calcMode: 'fixed', amount: 2500, startMonthKey: '2026-08', endMonthKey: null, note: '24/7 boiler & utility standby'},
    {employeeId: 'EMP-1004', itemType: 'deduction', name: 'Subsidized Canteen', calcMode: 'fixed', amount: 350, startMonthKey: '2026-10', endMonthKey: null, note: 'Monthly lunch token plan'},
    {employeeId: 'EMP-1008', itemType: 'deduction', name: 'Subsidized Canteen', calcMode: 'fixed', amount: 350, startMonthKey: '2026-10', endMonthKey: null, note: 'Monthly lunch token plan'},
    {employeeId: 'EMP-1052', itemType: 'deduction', name: 'Staff Bus Fee', calcMode: 'fixed', amount: 500, startMonthKey: '2026-09', endMonthKey: null, note: 'Gazipur route shuttle'},
    {employeeId: 'EMP-1099', itemType: 'deduction', name: 'Employees Welfare Fund', calcMode: 'percent_basic', amount: 1, startMonthKey: '2026-10', endMonthKey: null, note: '1% monthly welfare contribution'},
  ];
  for (const r of recurringSpecs) {
    saveRecurringItem({...r, isActive: true, actorUsername: 'system_demo'});
  }
  const allRecurringItems = listRecurringItems();
  const recurringByEmp = new Map<string, EmployeeRecurringItem[]>();
  for (const item of allRecurringItems) {
    const arr = recurringByEmp.get(item.employeeId) || [];
    arr.push(item);
    recurringByEmp.set(item.employeeId, arr);
  }

  // Salary Arrears (2 posted for Nov/Dec 2026, 2 pending for Jan 2027)
  createSalaryArrear({employeeId: 'EMP-1003', fromDate: '2026-09-01', toDate: '2026-10-31', monthsCount: 2, monthlyDiff: 600, amount: 1200, targetMonthKey: '2026-11', note: 'Retroactive grade adjustment', createdBy: 'system_demo'});
  createSalaryArrear({employeeId: 'EMP-1030', fromDate: '2026-10-01', toDate: '2026-11-30', monthsCount: 2, monthlyDiff: 1500, amount: 3000, targetMonthKey: '2026-12', note: 'Promotion effective backdate', createdBy: 'system_demo'});
  createSalaryArrear({employeeId: 'EMP-1018', fromDate: '2026-11-01', toDate: '2026-12-31', monthsCount: 2, monthlyDiff: 450, amount: 900, targetMonthKey: '2027-01', note: 'Pending Jan 2027 payroll arrear', createdBy: 'system_demo'});
  createSalaryArrear({employeeId: 'EMP-1075', fromDate: '2026-12-01', toDate: '2026-12-31', monthsCount: 1, monthlyDiff: 800, amount: 800, targetMonthKey: '2027-01', note: 'Pending utility allowance revision', createdBy: 'system_demo'});

  // Increments & Promotions (3 applied historical, 2 scheduled for Jan 2027)
  const incTargets = [
    {id: 'EMP-1001', type: 'increment' as const, date: '2026-09-01', applied: true, bump: 700, reason: 'Annual performance increment'},
    {id: 'EMP-1030', type: 'promotion' as const, date: '2026-10-01', applied: true, bump: 2000, reason: 'Promoted to Floor In-Charge'},
    {id: 'EMP-1066', type: 'both' as const, date: '2026-10-15', applied: true, bump: 2500, reason: 'Annual review & QA expansion'},
    {id: 'EMP-1007', type: 'increment' as const, date: '2027-01-01', applied: false, bump: 600, reason: 'Scheduled FY2027 annual increment'},
    {id: 'EMP-1042', type: 'promotion' as const, date: '2027-01-15', applied: false, bump: 1500, reason: 'Scheduled line lead promotion'},
  ];
  for (const t of incTargets) {
    const emp = employees.find((e) => e.employeeId === t.id);
    if (!emp) continue;
    createIncrementRecord({
      employeeId: emp.employeeId,
      changeType: t.type,
      effectiveDate: t.date,
      newBasic: emp.basicSalary + (t.applied ? 0 : t.bump),
      newHouseRent: emp.houseRent + (t.applied ? 0 : Math.round(t.bump * 0.5)),
      newMedical: emp.medicalAllowance,
      newTransport: emp.transportAllowance,
      newOtherAllowance: emp.otherAllowance,
      newDesignation: emp.designation,
      newDepartment: emp.department,
      newSalaryGradeId: emp.salaryGradeId,
      reason: t.reason,
      applyToProfile: false,
      scheduleForEffectiveDate: !t.applied,
      skipEmployeeUpdate: t.applied,
      recordedBy: 'system_demo',
      prevSnapshot: {
        basicSalary: t.applied ? Math.max(0, emp.basicSalary - t.bump) : emp.basicSalary,
        houseRent: t.applied ? Math.max(0, emp.houseRent - Math.round(t.bump * 0.5)) : emp.houseRent,
        medicalAllowance: emp.medicalAllowance,
        transportAllowance: emp.transportAllowance,
        otherAllowance: emp.otherAllowance,
        designation: emp.designation,
        department: emp.department,
        salaryGradeId: emp.salaryGradeId,
      },
    });
  }

  // Opening PF Ledger Balances for senior enrolled staff
  for (const emp of activeEmployees.filter((e) => e.isPfEnrolled).slice(0, 12)) {
    const openingShare = round2(emp.basicSalary * 0.08 * 6);
    addManualPfEntry({
      monthKey: '2026-10',
      employeeId: emp.employeeId,
      employeeShare: openingShare,
      employerShare: openingShare,
      note: 'Brought-forward PF opening balance (May–Oct 2026)',
      recordedBy: 'system_demo',
    });
  }

  // 6. Seed November 2026 (Complete 30 days, Locked, 100% Paid), December 2026 (Complete 31 days, Open, Partial Paid),
  //    and January 2027 (Published 31-day shift roster ready for samples/1_attlog.dat upload!)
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

    // Post pending arrears & apply monthly loan EMIs and PF contributions before final net calculation
    postPendingArrearsForMonth(monthKey);
    const refreshedCfg = getOrCreateMonthConfig(year, month);
    const adjByEmp = new Map<string, MonthlyAdjustment>();
    for (const adj of getMonthAdjustments(monthKey)) {
      adjByEmp.set(adj.employeeId, adj);
    }

    const arrearTotalsByEmp = new Map<string, number>();
    for (const ar of listSalaryArrears()) {
      if (ar.targetMonthKey === monthKey && ar.status === 'posted') {
        arrearTotalsByEmp.set(ar.employeeId, round2((arrearTotalsByEmp.get(ar.employeeId) || 0) + ar.amount));
      }
    }

    const loanRowsForMonth = getMonthLoanDeductionsMap(monthKey);
    const loanInputs = activeEmployees
      .map((e) => e.employeeId)
      .filter((empId) => (loanRowsForMonth.get(empId) || 0) > 0);
    if (loanInputs.length > 0) {
      applyMonthLoanEmis(monthKey, 'system_demo', new Set(loanInputs));
    }

    const pfInputs: Array<{employeeId: string; employeeShare: number; employerShare: number}> = [];
    const disbursements: Parameters<typeof upsertDisbursementsBatch>[0] = [];
    let monthTdsTotal = 0;
    let monthTdsCount = 0;
    let seededPartialDisbursement = false;
    for (let idx = 0; idx < activeEmployees.length; idx++) {
      const emp = activeEmployees[idx];
      const recTotals = computeRecurringTotalsForMonth(recurringByEmp.get(emp.employeeId) || [], emp, monthKey);
      const loanDeduction = loanRowsForMonth.get(emp.employeeId) || 0;
      const arrearAmount = arrearTotalsByEmp.get(emp.employeeId) || 0;

      const calc = calculateEmployeeSalary(
        idx + 1,
        emp,
        refreshedCfg,
        attByEmp.get(emp.employeeId) || [],
        adjByEmp.get(emp.employeeId),
        {
          rosterEntries: rosterAll,
          shifts,
          loanDeduction,
          recurringAllowance: recTotals.recurringAllowance,
          recurringDeduction: recTotals.recurringDeduction,
          arrearAmount,
          taxConfig: demoSettings.taxConfig,
          pfConfig: demoSettings.pfConfig,
          latePolicyConfig: demoSettings.latePolicyConfig,
        }
      );

      if (calc.pfEmployeeDeduction > 0 || calc.pfEmployerContribution > 0) {
        pfInputs.push({
          employeeId: emp.employeeId,
          employeeShare: calc.pfEmployeeDeduction,
          employerShare: calc.pfEmployerContribution,
        });
      }
      if ((calc.taxDeduction || 0) > 0) {
        monthTdsTotal = round2(monthTdsTotal + calc.taxDeduction);
        monthTdsCount += 1;
      }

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
        } else if (!seededPartialDisbursement && calc.netSalary > 1000) {
          seededPartialDisbursement = true;
          disbursements.push({
            monthKey,
            employeeId: emp.employeeId,
            status: 'paid',
            paidAmount: round2(calc.netSalary * 0.5),
            paymentMethodId: emp.paymentMethodId ?? null,
            companyAccountId: isMfs ? bkashCorpAcc.id : defaultBankAcc.id,
            paymentDate: '2026-12-23',
            referenceNo: 'PARTIAL-DEC26-01',
            note: '50% mid-month partial disbursement (sample)',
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

    if (pfInputs.length > 0) {
      applyMonthPfContributions(monthKey, 'system_demo', new Set(pfInputs.map((x) => x.employeeId)));
    }

    if (monthTdsTotal > 0) {
      saveTdsChallan({
        monthKey,
        challanNumber: isDecember ? '' : '2627-00184592',
        depositDate: isDecember ? '' : '2026-12-10',
        bankName: isDecember ? '' : 'Sonali Bank PLC',
        branchName: isDecember ? '' : 'Gazipur Corporate Branch',
        amount: monthTdsTotal,
        employeeCount: monthTdsCount,
        status: isDecember ? 'pending' : 'deposited',
        note: isDecember
          ? 'Pending December 2026 salary closing deposit'
          : 'November 2026 NBR e-Challan Treasury Deposit',
        recordedBy: 'system_demo',
      });
    }

    upsertDisbursementsBatch(disbursements);

    if (!isDecember) {
      const novHash = computeMonthDataHash(monthKey);
      db.prepare('UPDATE month_configs SET isLocked = 1, dataHash = ?, updatedAt = ? WHERE monthKey = ?').run(
        novHash,
        '2026-12-06T16:30:00.000Z',
        monthKey
      );
      freezeMonthPayrollSnapshots(monthKey, 'system_demo');
    } else {
      refreshMonthHashIfUnlocked(monthKey);
    }
  }

  populateMonthCycle(2026, 11, 30, 30, false);
  populateMonthCycle(2026, 12, 31, 31, true);

  // 6.1 Seed January 2027 month config + full 31-day shift roster (NO attendance rows yet,
  // so uploading samples/1_attlog.dat populates all 95 active employees cleanly!)
  const janMonthKey = getMonthKey(2027, 1);
  getOrCreateMonthConfig(2027, 1);
  const janRosterByEmpDay = new Map<string, {shift: (typeof shifts)[number]; isWeeklyOff: boolean}>();

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (let idx = 0; idx < activeEmployees.length; idx++) {
      const emp = activeEmployees[idx];
      const baseShift = shiftById.get(emp.defaultShiftId ?? dayShift.id) || dayShift;
      const offSet = new Set(emp.defaultOffDays?.length ? emp.defaultOffDays : [5]);

      for (let d = 1; d <= 31; d++) {
        const dow = new Date(Date.UTC(2027, 0, d)).getUTCDay();
        const isWeeklyOff = offSet.has(dow);
        // Occasional mid-month shift rotation for select production/maintenance staff
        const shiftForDay =
          emp.staffCategory !== 'officer' && idx % 14 === 0 && d > 15
            ? nightShift
            : baseShift;

        insertRosterStmt.run(
          janMonthKey,
          emp.employeeId,
          d,
          shiftForDay.id,
          isWeeklyOff ? 1 : 0,
          isWeeklyOff ? 'Weekly Off' : ''
        );
        janRosterByEmpDay.set(`${emp.employeeId}_${d}`, {shift: shiftForDay, isWeeklyOff});
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  refreshMonthHashIfUnlocked(janMonthKey);

  // 6.2 Generate synchronized January 2027 ZKTeco USB biometric punch log (samples/1_attlog.dat)
  // STRICTLY January 2027 timestamps only (2027-01-01 00:00:00 through 2027-01-31 23:59:59).
  interface RawAttEvent {
    sortKey: string;
    line: string;
  }
  const janAttEvents: RawAttEvent[] = [];
  const pushEvent = (
    pin: string,
    dateYmd: string,
    timeHHMMSS: string,
    deviceId: number,
    state: 0 | 1,
    verifyMode: number
  ) => {
    const ts = `${dateYmd} ${timeHHMMSS}`;
    janAttEvents.push({
      sortKey: `${ts}|${pin.padStart(8, '0')}|${state}`,
      line: `\t${pin}\t${ts}\t${deviceId}\t${state}\t${verifyMode}\t0`,
    });
  };
  const addMinToHHMM = (hhmm: string, deltaMin: number, clampMaxMin?: number): string => {
    const [hStr, mStr] = hhmm.split(':');
    let total = Number(hStr) * 60 + Number(mStr) + deltaMin;
    if (clampMaxMin !== undefined && total > clampMaxMin) total = clampMaxMin;
    total = Math.max(0, total % 1440);
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
  };
  const attRand = createPrng(20270131);
  const attPick = <T>(arr: readonly T[]): T => arr[Math.floor(attRand() * arr.length)];
  const attRandInt = (min: number, max: number) => Math.floor(attRand() * (max - min + 1)) + min;

  for (let idx = 0; idx < activeEmployees.length; idx++) {
    const emp = activeEmployees[idx];
    const pin = String(emp.punchCardId || emp.employeeId).trim();
    const deviceId =
      emp.workLocation === 'Uttara Corporate Office'
        ? 3
        : emp.workLocation === 'Ashulia Finishing Unit'
          ? 2
          : 1;
    const verifyMode = emp.staffCategory === 'officer' ? 15 : idx % 10 === 0 ? 2 : idx % 4 === 0 ? 15 : 1;

    for (let d = 1; d <= 31; d++) {
      const dateYmd = `2027-01-${pad2(d)}`;
      const entry = janRosterByEmpDay.get(`${emp.employeeId}_${d}`);
      if (!entry) continue;

      if (entry.isWeeklyOff) {
        // Essential maintenance/security staff punch in for Friday/weekend OT on selected dates
        const isWeekendOtDay =
          (emp.department === 'Maintenance' && d === 8 && idx % 2 === 0) ||
          (emp.department === 'Admin & Compliance' && emp.staffCategory === 'staff' && d === 15);
        if (isWeekendOtDay) {
          pushEvent(pin, dateYmd, `08:${pad2(attRandInt(18, 34))}:${pad2(attRandInt(0, 59))}`, deviceId, 0, verifyMode);
          pushEvent(pin, dateYmd, `14:${pad2(attRandInt(0, 22))}:${pad2(attRandInt(0, 59))}`, deviceId, 1, verifyMode);
        }
        continue;
      }

      const roll = attRand();
      if (roll < 0.055) {
        // Absent or approved leave day (no punches)
        continue;
      }

      const shift = entry.shift;
      const isLate = attRand() < 0.1;
      const inOffset = isLate ? attRandInt(16, 40) : attRandInt(-12, 11);
      const isHalfDay = !shift.isNightShift && roll >= 0.055 && roll < 0.072;
      const isSinglePunch = !shift.isNightShift && roll >= 0.072 && roll < 0.082;

      const inHHMM = addMinToHHMM(shift.startTime, inOffset, 23 * 60 + 55);
      pushEvent(pin, dateYmd, `${inHHMM}:${pad2(attRandInt(0, 59))}`, deviceId, 0, verifyMode);

      if (isSinglePunch) {
        continue;
      }

      if (shift.isNightShift) {
        // Overnight shift: morning OUT belongs strictly to next calendar day inside January (d < 31)
        if (d < 31) {
          const nextDateYmd = `2027-01-${pad2(d + 1)}`;
          const otHours = emp.staffCategory !== 'officer' && attRand() < 0.45 ? attPick([0, 1, 1.5, 2]) : 0;
          const outMinutes = Math.round(otHours * 60) + attRandInt(2, 18);
          const outHHMM = addMinToHHMM(shift.endTime, outMinutes, 11 * 60 + 50);
          pushEvent(pin, nextDateYmd, `${outHHMM}:${pad2(attRandInt(0, 59))}`, deviceId, 1, verifyMode);
        }
      } else if (isHalfDay) {
        const outHHMM = addMinToHHMM(shift.startTime, 240 + attRandInt(0, 20), 23 * 60 + 55);
        pushEvent(pin, dateYmd, `${outHHMM}:${pad2(attRandInt(0, 59))}`, deviceId, 1, verifyMode);
      } else {
        const isEvening = shift.code === 'E';
        const otHours =
          emp.staffCategory !== 'officer' && attRand() < (isEvening ? 0.35 : 0.62)
            ? attPick(isEvening ? [0, 0.5, 1, 1.5] : [0, 1, 1.5, 2, 2.5, 3])
            : 0;
        const shiftLenMin = isEvening ? 480 : 540;
        // Clamp Evening Shift checkout to 23:55 so every punch stays strictly on its calendar date in January
        const outHHMM = addMinToHHMM(
          shift.startTime,
          shiftLenMin + Math.round(otHours * 60) + attRandInt(1, 14),
          23 * 60 + 55
        );
        pushEvent(pin, dateYmd, `${outHHMM}:${pad2(attRandInt(0, 59))}`, deviceId, 1, verifyMode);
      }
    }
  }

  janAttEvents.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  fs.writeFileSync(
    TARGET_ATTLOG_PATH,
    `${janAttEvents.map((e) => e.line).join('\r\n')}\r\n`,
    'utf8'
  );

  // 6a. Seed PF Profit Distribution (Nov 2026) & one partial in-service PF withdrawal (Dec 2026)
  distributePfProfit({
    monthKey: '2026-11',
    totalProfitAmount: 24000,
    method: 'proportional',
    note: 'FY2026 annual FDR profit distribution (sample)',
    recordedBy: 'system_demo',
  });
  const pfWithdrawTarget = activeEmployees.find((e) => e.isPfEnrolled);
  if (pfWithdrawTarget) {
    const avail = getEmployeePfBalance(pfWithdrawTarget.employeeId);
    const partialEmp = Math.min(2000, round2(avail.employeeShare * 0.25));
    if (partialEmp > 0) {
      recordPfWithdrawal({
        monthKey: '2026-12',
        employeeId: pfWithdrawTarget.employeeId,
        employeeShare: partialEmp,
        employerShare: 0,
        note: 'Approved medical partial PF withdrawal (sample)',
        recordedBy: 'system_demo',
      });
    }
  }

  // 6b. Seed Leave Requests (all 7 leave types + approved, pending, rejected + half-day)
  const leaveSpecs: Array<{
    employeeId: string;
    leaveType: string;
    startDate: string;
    endDate: string;
    isHalfDay?: boolean;
    reason: string;
    targetStatus: 'approved' | 'pending' | 'rejected';
    reviewNote?: string;
  }> = [
    {employeeId: 'EMP-1001', leaveType: 'casual', startDate: '2026-11-10', endDate: '2026-11-11', reason: 'Family function at village home', targetStatus: 'approved'},
    {employeeId: 'EMP-1006', leaveType: 'sick', startDate: '2026-11-18', endDate: '2026-11-19', reason: 'Seasonal fever (doctor slip attached)', targetStatus: 'approved'},
    {employeeId: 'EMP-1030', leaveType: 'annual', startDate: '2026-12-07', endDate: '2026-12-09', reason: 'Annual family trip', targetStatus: 'approved'},
    {employeeId: 'EMP-1005', leaveType: 'comp_off', startDate: '2026-12-14', endDate: '2026-12-14', reason: 'Holiday duty compensatory off', targetStatus: 'approved'},
    {employeeId: 'EMP-1009', leaveType: 'maternity', startDate: '2027-01-03', endDate: '2027-01-31', reason: 'Scheduled maternity leave (phase 1)', targetStatus: 'pending'},
    {employeeId: 'EMP-1012', leaveType: 'casual', startDate: '2027-01-12', endDate: '2027-01-12', isHalfDay: true, reason: 'Half-day personal bank work', targetStatus: 'pending'},
    {employeeId: 'EMP-1040', leaveType: 'sick', startDate: '2027-01-18', endDate: '2027-01-19', reason: 'Dental follow-up appointment', targetStatus: 'pending'},
    {employeeId: 'EMP-1066', leaveType: 'paternity', startDate: '2027-01-24', endDate: '2027-01-26', reason: 'Newborn arrival', targetStatus: 'pending'},
    {employeeId: 'EMP-1075', leaveType: 'unpaid', startDate: '2026-12-20', endDate: '2026-12-21', reason: 'Unscheduled personal travel', targetStatus: 'rejected', reviewNote: 'Export shipment deadline week — rescheduled to January'},
  ];
  for (const ls of leaveSpecs) {
    const created = createLeaveRequest({
      employeeId: ls.employeeId,
      leaveType: ls.leaveType,
      startDate: ls.startDate,
      endDate: ls.endDate,
      isHalfDay: ls.isHalfDay,
      reason: ls.reason,
      autoApprove: ls.targetStatus === 'approved',
      excludeHolidays: true,
      syncAttendance: false,
      createdBy: 'system_demo',
    });
    if (ls.targetStatus === 'rejected') {
      updateLeaveRequestStatus({
        id: created.leave.id,
        status: 'rejected',
        reviewNote: ls.reviewNote || 'Declined due to production schedule',
        reviewedBy: 'system_demo',
        syncAttendance: false,
      });
    }
  }

  // 6c. Seed Full & Final Settlements for 2 Inactive Employees
  const settleTargets = inactiveEmployees.slice(0, 2);
  if (settleTargets[0]) {
    const settlePfShare = round2(settleTargets[0].basicSalary * 0.08 * 6);
    addManualPfEntry({
      monthKey: '2026-10',
      employeeId: settleTargets[0].employeeId,
      employeeShare: settlePfShare,
      employerShare: settlePfShare,
      note: 'Historical PF balance prior to separation',
      recordedBy: 'system_demo',
    });
    const settlePfBal = getEmployeePfBalance(settleTargets[0].employeeId);
    saveSettlement({
      employeeId: settleTargets[0].employeeId,
      separationType: 'resigned',
      lastWorkingDay: '2026-10-31',
      workedDaysInMonth: 26,
      payableDaysInMonth: 30,
      proRataBasic: settleTargets[0].basicSalary,
      proRataGross: round2(
        settleTargets[0].basicSalary +
          settleTargets[0].houseRent +
          settleTargets[0].medicalAllowance +
          settleTargets[0].transportAllowance +
          settleTargets[0].otherAllowance
      ),
      overtimeAmount: 1300,
      bonusAmount: 1000,
      leaveEncashmentDays: 6,
      leaveEncashmentDivisor: 30,
      leaveEncashmentAmount: round2((settleTargets[0].basicSalary / 30) * 6),
      serviceBenefitAmount: round2(settleTargets[0].basicSalary * 0.5),
      otherAddition: 0,
      pfPayoutAmount: round2(settlePfBal.employeeShare + settlePfBal.employerShare),
      attendanceDeduction: 0,
      loanRecoveryAmount: 3000,
      taxDeduction: 1200,
      otherDeduction: 0,
      note: 'Final settlement cleared after asset & ID card handover',
      finalize: true,
      settleLoans: true,
      settlePf: true,
      deactivateEmployee: true,
      actorUsername: 'system_demo',
    });
  }
  if (settleTargets[1]) {
    saveSettlement({
      employeeId: settleTargets[1].employeeId,
      separationType: 'other',
      lastWorkingDay: '2026-11-30',
      workedDaysInMonth: 25,
      payableDaysInMonth: 30,
      proRataBasic: settleTargets[1].basicSalary,
      proRataGross: round2(
        settleTargets[1].basicSalary +
          settleTargets[1].houseRent +
          settleTargets[1].medicalAllowance +
          settleTargets[1].transportAllowance +
          settleTargets[1].otherAllowance
      ),
      overtimeAmount: 650,
      bonusAmount: 0,
      leaveEncashmentDays: 3,
      leaveEncashmentDivisor: 30,
      leaveEncashmentAmount: round2((settleTargets[1].basicSalary / 30) * 3),
      serviceBenefitAmount: 0,
      otherAddition: 500,
      pfPayoutAmount: 0,
      attendanceDeduction: 0,
      loanRecoveryAmount: 0,
      otherDeduction: 0,
      note: 'Fixed-term contract completed normally',
      finalize: true,
      settleLoans: false,
      settlePf: false,
      deactivateEmployee: true,
      actorUsername: 'system_demo',
    });
  }

  // 6d. Seed Embedded Sample Documents inside employee_document_blobs table (portable inside demo.db)
  db.exec(
    'CREATE TABLE IF NOT EXISTS employee_document_blobs (storedFilename TEXT PRIMARY KEY, content BLOB NOT NULL)'
  );
  const insertBlobStmt = db.prepare(
    'INSERT OR REPLACE INTO employee_document_blobs (storedFilename, content) VALUES (?, ?)'
  );
  const docTargets = [
    {emp: employees[0], docType: 'appointment', title: 'Appointment Letter', file: 'appointment_letter.pdf'},
    {emp: employees[0], docType: 'nid', title: 'National ID Verification Copy', file: 'nid_copy.pdf'},
    {emp: employees[30], docType: 'experience', title: 'Prior Cutting Experience Certificate', file: 'experience_letter.pdf'},
    {emp: employees[42], docType: 'nid', title: 'National ID Scan', file: 'nid_copy.pdf'},
    {emp: employees[65], docType: 'certificate', title: 'QA Technical Qualification Certificate', file: 'qa_certificate.pdf'},
    {emp: employees[66], docType: 'contract', title: 'Steam Press Safety Undertaking', file: 'safety_undertaking.pdf'},
    {emp: employees[73], docType: 'nid', title: 'National ID Verification Copy', file: 'nid_copy.pdf'},
    {emp: employees[87], docType: 'contract', title: 'Inventory Control Contract', file: 'contract_2026.pdf'},
    {emp: employees[93], docType: 'certificate', title: 'Boiler & Electrical License', file: 'utility_license.pdf'},
    {emp: employees[99], docType: 'appointment', title: 'Management Appointment Order', file: 'appointment_order.pdf'},
  ];
  for (const dt of docTargets) {
    if (!dt.emp) continue;
    const pdfBuf = makeMinimalPdfBuffer(
      `Apex Knitwear & Apparel Ltd. — ${dt.title}`,
      [
        `Employee ID: ${dt.emp.employeeId}`,
        `Name: ${dt.emp.name}`,
        `Department: ${dt.emp.department}`,
        `Designation: ${dt.emp.designation}`,
        `Document Type: ${dt.docType.toUpperCase()}`,
        'Status: Sample demonstration document stored in demo.db vault.',
      ]
    );
    const storedFilename = `${crypto.randomUUID()}.pdf`;
    insertBlobStmt.run(storedFilename, pdfBuf);
    saveEmployeeDocument({
      employeeId: dt.emp.employeeId,
      docType: dt.docType,
      title: dt.title,
      originalFilename: `${dt.emp.employeeId.toLowerCase()}_${dt.file}`,
      storedFilename,
      mimeType: 'application/pdf',
      sizeBytes: pdfBuf.length,
      uploadedBy: 'system_demo',
    });
  }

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
    ['2026-12', 'DISBURSEMENT_BATCH', 'Cleared early December 2026 Bank Transfer & Officer disbursement batch', '2026-12-22T16:20:00.000Z'],
    ['2026-12', 'ATTENDANCE_BIOMETRIC_SYNC', 'Synced full December 2026 biometric check-in/out logs (31 days)', '2026-12-31T20:15:00.000Z'],
    ['2027-01', 'ROSTER_BULK_ASSIGN', 'Published January 2027 31-day shift roster (Day/Evening/Night) for all 95 active employees', '2027-01-01T08:00:00.000Z'],
  ];

  const insertAuditStmt = db.prepare(
    'INSERT INTO audit_logs (monthKey, action, details, actorUsername, targetUsername, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const [mk, action, details, createdAt] of auditEntries) {
    insertAuditStmt.run(mk, action, details, 'system_demo', '', createdAt);
  }

  // Ensure auth tables are completely clean inside demo.db
  db.exec(
    'DELETE FROM users; DELETE FROM user_sessions; DELETE FROM login_history; DELETE FROM login_challenges; DELETE FROM consumed_reauth_nonces;'
  );

  // Verify integrity & flatten WAL into single portable samples/demo.db file
  const ic = db.prepare('PRAGMA integrity_check;').all() as Array<Record<string, unknown>>;
  const fkc = db.prepare('PRAGMA foreign_key_check;').all();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.exec('PRAGMA journal_mode = DELETE;');

  const counts = {
    employees: (db.prepare('SELECT COUNT(*) as cnt FROM employees').get() as {cnt: number}).cnt,
    attendance: (db.prepare('SELECT COUNT(*) as cnt FROM attendance').get() as {cnt: number}).cnt,
    disbursements: (db.prepare('SELECT COUNT(*) as cnt FROM salary_disbursements').get() as {cnt: number}).cnt,
    companyAccounts: (db.prepare('SELECT COUNT(*) as cnt FROM company_payment_accounts').get() as {cnt: number}).cnt,
    paymentMethods: (db.prepare('SELECT COUNT(*) as cnt FROM payment_methods').get() as {cnt: number}).cnt,
    roles: (db.prepare('SELECT COUNT(*) as cnt FROM roles').get() as {cnt: number}).cnt,
    leaveTypes: (db.prepare('SELECT COUNT(*) as cnt FROM leave_types').get() as {cnt: number}).cnt,
    leaveCredits: (db.prepare('SELECT COUNT(*) as cnt FROM leave_credits').get() as {cnt: number}).cnt,
    leaveRequests: (db.prepare('SELECT COUNT(*) as cnt FROM leave_requests').get() as {cnt: number}).cnt,
    loans: (db.prepare('SELECT COUNT(*) as cnt FROM employee_loans').get() as {cnt: number}).cnt,
    loanRepayments: (db.prepare('SELECT COUNT(*) as cnt FROM loan_repayments').get() as {cnt: number}).cnt,
    recurringItems: (db.prepare('SELECT COUNT(*) as cnt FROM employee_recurring_items').get() as {cnt: number}).cnt,
    salaryArrears: (db.prepare('SELECT COUNT(*) as cnt FROM salary_arrears').get() as {cnt: number}).cnt,
    increments: (db.prepare('SELECT COUNT(*) as cnt FROM employee_increments').get() as {cnt: number}).cnt,
    pfLedger: (db.prepare('SELECT COUNT(*) as cnt FROM pf_ledger').get() as {cnt: number}).cnt,
    tdsChallans: (db.prepare('SELECT COUNT(*) as cnt FROM tds_challans').get() as {cnt: number}).cnt,
    settlements: (db.prepare('SELECT COUNT(*) as cnt FROM employee_settlements').get() as {cnt: number}).cnt,
    monthlyPayrollSnapshots: (db.prepare('SELECT COUNT(*) as cnt FROM monthly_payroll_snapshots').get() as {cnt: number}).cnt,
    documents: (db.prepare('SELECT COUNT(*) as cnt FROM employee_documents').get() as {cnt: number}).cnt,
    documentBlobs: (db.prepare('SELECT COUNT(*) as cnt FROM employee_document_blobs').get() as {cnt: number}).cnt,
  };

  db.close();

  console.log(
    JSON.stringify(
      {
        target: TARGET_DB_PATH,
        attlogTarget: TARGET_ATTLOG_PATH,
        attlogLines: janAttEvents.length,
        integrity: ic,
        foreignKeyViolations: fkc.length,
        counts,
      },
      null,
      2
    )
  );
}

await generateDemoDatabase();
