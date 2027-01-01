export type AttendanceStatus = 'P' | 'A' | 'H' | 'W' | 'L' | 'G';
export type EmployeeStatus = 'Active' | 'Inactive';
export type StaffCategory = 'worker' | 'staff' | 'officer';

export const STAFF_CATEGORY_LABELS: Record<
  StaffCategory,
  {bn: string; bnFull: string; en: string; enFull: string}
> = {
  worker: {
    bn: 'শ্রমিক',
    bnFull: 'শ্রমিক বিভাগ (তফসিল ‘ক’)',
    en: 'Worker',
    enFull: 'Workers Division (Schedule A)',
  },
  staff: {
    bn: 'কর্মচারী',
    bnFull: 'কর্মচারী বিভাগ (তফসিল ‘খ’)',
    en: 'Staff',
    enFull: 'Staff Division (Schedule B)',
  },
  officer: {
    bn: 'কর্মকর্তা',
    bnFull: 'কর্মকর্তা বিভাগ (Officer)',
    en: 'Officer',
    enFull: 'Officers Division (Executive)',
  },
};

export function normalizeStaffCategory(val: unknown): StaffCategory {
  if (val === 'staff') return 'staff';
  if (val === 'officer') return 'officer';
  return 'worker';
}

export type HolidayOtMode = 'multiplier' | 'fixed';
export type PayableDaysMode = 'fixed_30' | 'calendar_days' | 'working_days' | 'custom';
export type DeductionBasis = 'basic' | 'gross';
export type OtFormulaMode = 'fixed_rate' | 'basic_based';
export type AppLanguage = 'bn' | 'en';
export type UserRole = string;

export type PermissionModule =
  | 'dashboard'
  | 'employees'
  | 'attendance'
  | 'leaves'
  | 'overtime'
  | 'bonus'
  | 'loans'
  | 'increments'
  | 'settlements'
  | 'payroll'
  | 'reports'
  | 'organization'
  | 'system'
  | 'users_security'
  | 'backup';

export type PermissionLevel = 'none' | 'view' | 'manage';
export type RolePermissions = Record<PermissionModule, PermissionLevel>;

export interface PermissionModuleDefinition {
  key: PermissionModule;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
  supportsManage: boolean;
}

export const PERMISSION_MODULES: PermissionModuleDefinition[] = [
  {
    key: 'dashboard',
    labelEn: 'Dashboard',
    labelBn: 'ড্যাশবোর্ড',
    descEn: 'Overview KPIs and daily/monthly summaries',
    descBn: 'মূল সারসংক্ষেপ ও দৈনিক/মাসিক সূচক দেখা',
    supportsManage: false,
  },
  {
    key: 'employees',
    labelEn: 'Employees',
    labelBn: 'কর্মী ব্যবস্থাপনা',
    descEn: 'Worker profiles, documents, and onboarding',
    descBn: 'কর্মীর প্রোফাইল, তথ্য ও নতুন নিয়োগ',
    supportsManage: true,
  },
  {
    key: 'attendance',
    labelEn: 'Attendance & Roster',
    labelBn: 'দৈনিক হাজিরা ও রোস্টার',
    descEn: 'Daily attendance grid, shifts roster, and punch import',
    descBn: 'দৈনিক হাজিরা, শিফট রোস্টার ও পাঞ্চ ইমপোর্ট',
    supportsManage: true,
  },
  {
    key: 'leaves',
    labelEn: 'Leave Management',
    labelBn: 'ছুটি ব্যবস্থাপনা',
    descEn: 'Leave quotas, leave requests, approvals, and attendance sync',
    descBn: 'ছুটির কোটা, আবেদন, অনুমোদন ও হাজিরা সিঙ্ক',
    supportsManage: true,
  },
  {
    key: 'overtime',
    labelEn: 'Overtime (OT)',
    labelBn: 'ওভারটাইম হিসাব',
    descEn: 'Extra OT hours and daily OT adjustments',
    descBn: 'দৈনিক ও অতিরিক্ত ওভারটাইম হিসাব ও এডিট',
    supportsManage: true,
  },
  {
    key: 'bonus',
    labelEn: 'Bonus & Deductions',
    labelBn: 'বোনাস ও কর্তন',
    descEn: 'Festival, production, attendance bonus and deductions',
    descBn: 'উৎসব, হাজিরা, প্রোডাকশন বোনাস ও কর্তন',
    supportsManage: true,
  },
  {
    key: 'loans',
    labelEn: 'Advance & Loan EMI',
    labelBn: 'অগ্রিম ও লোন কিস্তি',
    descEn: 'Employee advances, loans, monthly EMI deductions, and repayments',
    descBn: 'অগ্রিম বেতন, লোন, মাসিক কিস্তি সমন্বয় ও পরিশোধ',
    supportsManage: true,
  },
  {
    key: 'increments',
    labelEn: 'Increments & Promotions',
    labelBn: 'বেতন বৃদ্ধি ও পদোন্নতি',
    descEn: 'Salary revisions, promotions, transfers, and appraisal letters',
    descBn: 'বেতন বৃদ্ধি, পদোন্নতি, বদলি ইতিহাস ও চিঠি প্রিন্ট',
    supportsManage: true,
  },
  {
    key: 'settlements',
    labelEn: 'Full & Final Settlement',
    labelBn: 'চূড়ান্ত হিসাব (F&F)',
    descEn: 'Exit calculations, leave encashment, service benefit, and final payoff',
    descBn: 'চাকরি অব্যাহতি, ছুটির টাকা, সার্ভিস বেনিফিট ও চূড়ান্ত বিল',
    supportsManage: true,
  },
  {
    key: 'payroll',
    labelEn: 'Payroll, Banking & Salary',
    labelBn: 'বেতন, ব্যাংকিং ও ডিসবার্সমেন্ট',
    descEn: 'Salary sheets, payslips, grades, banking accounts, disbursement, and monthly locks',
    descBn: 'বেতন শিট, পে-স্লিপ, গ্রেড, ব্যাংকিং ও ডিসবার্সমেন্ট এবং মাস লক',
    supportsManage: true,
  },
  {
    key: 'reports',
    labelEn: 'Reports & Export',
    labelBn: 'রিপোর্ট ও এক্সপোর্ট',
    descEn: 'Compliance, attendance, payroll reports and Excel export',
    descBn: 'কমপ্লায়েন্স, হাজিরা ও বেতন রিপোর্ট ও এক্সপোর্ট',
    supportsManage: true,
  },
  {
    key: 'organization',
    labelEn: 'Organization & Shifts',
    labelBn: 'প্রতিষ্ঠান ও শিফট',
    descEn: 'Departments, designations, and shift schedules',
    descBn: 'ডিপার্টমেন্ট, পদবি এবং শিফট সময়সূচি',
    supportsManage: true,
  },
  {
    key: 'system',
    labelEn: 'System Settings & Policies',
    labelBn: 'সিস্টেম সেটিংস ও পলিসি',
    descEn: 'Company preferences, payroll defaults, and inactivity auto-logout policy',
    descBn: 'কোম্পানি সেটিংস, পেরোল ডিফল্ট এবং অটো-লগআউট পলিসি',
    supportsManage: true,
  },
  {
    key: 'users_security',
    labelEn: 'Users, Roles & Security',
    labelBn: 'ইউজার, রোল ও সিকিউরিটি',
    descEn: 'User accounts, role permissions, 2FA resets, active sessions, and security logs',
    descBn: 'ইউজার অ্যাকাউন্ট, রোল ম্যাট্রিক্স, ২এফএ রিসেট, সক্রিয় সেশন ও সিকিউরিটি লগ',
    supportsManage: true,
  },
  {
    key: 'backup',
    labelEn: 'Backup & Data Reset',
    labelBn: 'ব্যাকআপ ও ডাটা রিসেট',
    descEn: 'Export/restore .db and .json backups, Factory Reset, and selective month reset',
    descBn: '.db ও .json ব্যাকআপ/রিস্টোর, ফ্যাক্টরি রিসেট এবং মাসিক সিলেক্টিভ রিসেট',
    supportsManage: true,
  },
];

export const FULL_ADMIN_PERMISSIONS: RolePermissions = {
  dashboard: 'view',
  employees: 'manage',
  attendance: 'manage',
  leaves: 'manage',
  overtime: 'manage',
  bonus: 'manage',
  loans: 'manage',
  increments: 'manage',
  settlements: 'manage',
  payroll: 'manage',
  reports: 'manage',
  organization: 'manage',
  system: 'manage',
  users_security: 'manage',
  backup: 'manage',
};

export const DEFAULT_ROLE_PERMISSIONS: Record<'admin' | 'hr' | 'accounts', RolePermissions> = {
  admin: {...FULL_ADMIN_PERMISSIONS},
  hr: {
    dashboard: 'view',
    employees: 'manage',
    attendance: 'manage',
    leaves: 'manage',
    overtime: 'none',
    bonus: 'none',
    loans: 'none',
    increments: 'manage',
    settlements: 'none',
    payroll: 'none',
    reports: 'view',
    organization: 'manage',
    system: 'none',
    users_security: 'none',
    backup: 'none',
  },
  accounts: {
    dashboard: 'view',
    employees: 'view',
    attendance: 'none',
    leaves: 'none',
    overtime: 'manage',
    bonus: 'manage',
    loans: 'manage',
    increments: 'view',
    settlements: 'manage',
    payroll: 'manage',
    reports: 'manage',
    organization: 'none',
    system: 'none',
    users_security: 'none',
    backup: 'none',
  },
};

export const EMPTY_PERMISSIONS: RolePermissions = {
  dashboard: 'view',
  employees: 'none',
  attendance: 'none',
  leaves: 'none',
  overtime: 'none',
  bonus: 'none',
  loans: 'none',
  increments: 'none',
  settlements: 'none',
  payroll: 'none',
  reports: 'none',
  organization: 'none',
  system: 'none',
  users_security: 'none',
  backup: 'none',
};

export function hasModulePermission(
  permissions: Partial<RolePermissions> | undefined | null,
  module: PermissionModule,
  required: 'view' | 'manage' = 'view'
): boolean {
  if (!permissions) return false;
  const level = permissions[module] || 'none';
  if (required === 'view') {
    return level === 'view' || level === 'manage';
  }
  return level === 'manage';
}

export interface RoleDefinition {
  id: number;
  slug: string;
  nameEn: string;
  nameBn: string;
  descriptionEn: string;
  descriptionBn: string;
  isSystem: boolean;
  permissions: RolePermissions;
  userCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  roleNameEn?: string;
  roleNameBn?: string;
  permissions: RolePermissions;
  allowedDepartments: string[];
  mustChangePassword: boolean;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  totpEnabled?: boolean;
  totpBackupCodesRemaining?: number;
  totpEnabledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserSessionInfo {
  id: number;
  jti: string;
  userId: number;
  username: string;
  displayName: string;
  role: string;
  roleNameEn: string;
  roleNameBn: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent?: boolean;
}

export type LoginEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'ACCOUNT_LOCKED'
  | 'LOGOUT'
  | 'IDLE_LOGOUT'
  | 'SESSION_REVOKED'
  | 'PASSWORD_CHANGED'
  | 'TOTP_ENABLED'
  | 'TOTP_DISABLED'
  | 'TOTP_RESET'
  | 'TOTP_BACKUP_USED'
  | 'REAUTH_SUCCESS'
  | 'REAUTH_FAILED';

export interface LoginHistoryEntry {
  id: number;
  userId: number | null;
  username: string;
  eventType: LoginEventType;
  details: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export const USER_ROLE_LABELS: Record<string, {en: string; bn: string}> = {
  admin: {en: 'Admin', bn: 'অ্যাডমিন'},
  hr: {en: 'HR', bn: 'এইচআর (HR)'},
  accounts: {en: 'Accounts', bn: 'অ্যাকাউন্টস'},
};

export interface BankAdviceSettings {
  preparedByName?: string;
  preparedByTitle?: string;
  checkedByName?: string;
  checkedByTitle?: string;
  authorizedByName?: string;
  authorizedByTitle?: string;
  defaultSubject?: string;
  defaultFooterNote?: string;
}

export const IDLE_TIMEOUT_OPTIONS = [0, 5, 10, 15, 30, 60] as const;

export interface TaxSlab {
  upToAnnualAmount: number | null; // null means "and above"
  ratePercent: number;
}

export interface TaxConfig {
  enabled: boolean;
  basis: 'gross' | 'basic';
  annualExemptionAmount: number;
  femaleAnnualExemptionAmount?: number;
  includeBonusAndOtInAnnual?: boolean;
  rebatePercent?: number;
  prorateByAttendance?: boolean;
  slabs: TaxSlab[];
}

export interface PfConfig {
  enabled: boolean;
  basis: 'basic' | 'gross';
  employeeContributionPercent: number;
  employerContributionPercent: number;
  prorateByAttendance?: boolean;
}

export interface LatePolicyConfig {
  enabled: boolean;
  lateDaysPerPenalty: number; // e.g., 3 late days = 1 penalty unit
  deductDaysPerPenalty: number; // e.g., deduct 1 day per penalty unit
  basis: 'basic' | 'gross';
  maxPenaltyDaysPerMonth: number | null;
}

export const DEFAULT_TAX_CONFIG: TaxConfig = {
  enabled: false,
  basis: 'gross',
  annualExemptionAmount: 350000,
  slabs: [
    {upToAnnualAmount: 100000, ratePercent: 5},
    {upToAnnualAmount: 400000, ratePercent: 10},
    {upToAnnualAmount: 500000, ratePercent: 15},
    {upToAnnualAmount: 500000, ratePercent: 20},
    {upToAnnualAmount: null, ratePercent: 25},
  ],
};

export const DEFAULT_PF_CONFIG: PfConfig = {
  enabled: false,
  basis: 'basic',
  employeeContributionPercent: 10,
  employerContributionPercent: 10,
};

export const DEFAULT_LATE_POLICY_CONFIG: LatePolicyConfig = {
  enabled: false,
  lateDaysPerPenalty: 3,
  deductDaysPerPenalty: 1,
  basis: 'basic',
  maxPenaltyDaysPerMonth: null,
};

export interface AppSettings {
  factoryName: string;
  factoryAddress: string;
  factoryLogo: string;
  defaultWeeklyHolidays: number[]; // 0=Sun..6=Sat (5=Fri)
  regularOtRate: number;
  holidayOtRate: number;
  holidayOtMode: HolidayOtMode;
  holidayOtMultiplier: number;
  payableDaysMode: PayableDaysMode;
  customPayableDays: number;
  attendanceDeductionEnabled: boolean;
  deductionBasis: DeductionBasis;
  otFormulaMode: OtFormulaMode;
  defaultAttendanceBonus: number;
  currency: string;
  currencySymbol?: string;
  language: AppLanguage;
  idleTimeoutMinutes?: number;
  bankAdvice?: BankAdviceSettings;
  taxConfig?: TaxConfig;
  pfConfig?: PfConfig;
  latePolicyConfig?: LatePolicyConfig;
}

export interface SalaryGrade {
  id: number;
  category: StaffCategory;
  gradeName: string;
  designationHint: string;
  basicSalary: number;
  houseRent: number;
  medicalAllowance: number;
  transportAllowance: number;
  otherAllowance: number;
  prevBasicSalary?: number;
  prevHouseRent?: number;
  prevMedicalAllowance?: number;
  prevTransportAllowance?: number;
  prevOtherAllowance?: number;
  sortOrder: number;
  employeeCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type GradeSyncMode = 'protect_higher' | 'apply_delta' | 'overwrite_all';

export interface SalaryBreakdownValues {
  basicSalary: number;
  houseRent: number;
  medicalAllowance: number;
  transportAllowance: number;
  otherAllowance: number;
}

export interface GradeSyncPreviewEmployee {
  employeeId: string;
  name: string;
  department: string;
  designation: string;
  staffCategory: StaffCategory;
  status: EmployeeStatus;
  current: SalaryBreakdownValues;
  currentGross: number;
  diffFromGradeGross: number;
  isExactGradeMatch: boolean;
  isAboveGrade: boolean;
  isBelowGrade: boolean;
  hasAppliedIncrement: boolean;
  lastIncrementDate: string;
  lastIncrementType: string;
  hasScheduledIncrement: boolean;
  nextScheduledDate: string;
  nextScheduledGross: number | null;
}

export interface GradeSyncPreviewResponse {
  grade: SalaryGrade;
  gradeGross: number;
  gradeDelta: SalaryBreakdownValues & {grossDelta: number};
  hasGradeDelta: boolean;
  employees: GradeSyncPreviewEmployee[];
}

export interface EmployeeGradeVariance {
  employeeGross: number;
  gradeGross: number;
  diffGross: number;
  isExactComponentMatch: boolean;
  hasCustomVariance: boolean;
  isAboveGrade: boolean;
  isBelowGrade: boolean;
  isCustomSplitSameGross: boolean;
}

export function getEmployeeGradeVariance(
  emp: SalaryBreakdownValues,
  grade: SalaryBreakdownValues | null | undefined
): EmployeeGradeVariance | null {
  if (!grade) return null;
  const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const empGross = r2(
    (Number(emp.basicSalary) || 0) +
      (Number(emp.houseRent) || 0) +
      (Number(emp.medicalAllowance) || 0) +
      (Number(emp.transportAllowance) || 0) +
      (Number(emp.otherAllowance) || 0)
  );
  const gradeGross = r2(
    (Number(grade.basicSalary) || 0) +
      (Number(grade.houseRent) || 0) +
      (Number(grade.medicalAllowance) || 0) +
      (Number(grade.transportAllowance) || 0) +
      (Number(grade.otherAllowance) || 0)
  );
  const diffGross = r2(empGross - gradeGross);
  const isExactComponentMatch =
    Math.abs((Number(emp.basicSalary) || 0) - (Number(grade.basicSalary) || 0)) < 0.01 &&
    Math.abs((Number(emp.houseRent) || 0) - (Number(grade.houseRent) || 0)) < 0.01 &&
    Math.abs((Number(emp.medicalAllowance) || 0) - (Number(grade.medicalAllowance) || 0)) < 0.01 &&
    Math.abs((Number(emp.transportAllowance) || 0) - (Number(grade.transportAllowance) || 0)) < 0.01 &&
    Math.abs((Number(emp.otherAllowance) || 0) - (Number(grade.otherAllowance) || 0)) < 0.01;
  const isAboveGrade = diffGross > 0.01;
  const isBelowGrade = diffGross < -0.01;
  const isCustomSplitSameGross = !isExactComponentMatch && !isAboveGrade && !isBelowGrade;
  return {
    employeeGross: empGross,
    gradeGross,
    diffGross,
    isExactComponentMatch,
    hasCustomVariance: !isExactComponentMatch,
    isAboveGrade,
    isBelowGrade,
    isCustomSplitSameGross,
  };
}

export type ShiftColorKey = 'teal' | 'sky' | 'indigo' | 'amber' | 'violet' | 'rose' | 'slate';

export interface ShiftDefinition {
  id: number;
  code: string;
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  breakMinutes: number;
  graceMinutes?: number;
  isNightShift: boolean;
  nightAllowanceRate: number;
  colorKey: ShiftColorKey;
  sortOrder: number;
  employeeCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface RosterEntry {
  monthKey: string;
  employeeId: string;
  day: number;
  shiftId: number | null;
  isWeeklyOff: boolean;
  note?: string;
}

export interface ResolvedDayRoster {
  shift: ShiftDefinition | null;
  isWeeklyOff: boolean;
  isOverride: boolean;
  note: string;
}

export interface EmployeeRosterNightSummary {
  nightShiftCount: number;
  nightAllowanceAmount: number;
  weeklyOffDaysCount: number;
}

export type EmployeeGender = 'Male' | 'Female' | 'Other' | '';

export const GENDER_OPTIONS: Array<{value: 'Male' | 'Female' | 'Other'; labelBn: string; labelEn: string}> = [
  {value: 'Male', labelBn: 'পুরুষ (Male)', labelEn: 'Male'},
  {value: 'Female', labelBn: 'মহিলা (Female)', labelEn: 'Female'},
  {value: 'Other', labelBn: 'অন্যান্য (Other)', labelEn: 'Other'},
];

export const BLOOD_GROUP_OPTIONS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const EDUCATION_OPTIONS = [
  'স্বাক্ষর জ্ঞান',
  'প্রাথমিক (Primary)',
  'জেএসসি / ৮ম শ্রেণি',
  'এসএসসি (SSC)',
  'দাখিল',
  'এইচএসসি (HSC)',
  'আলিম',
  'ডিপ্লোমা',
  'স্নাতক (Degree / Honours)',
  'স্নাতকোত্তর (Masters)',
] as const;

export const EDUCATION_OPTIONS_EN = [
  'Literate',
  'Primary School',
  'JSC / Class 8',
  'SSC / Secondary',
  'Dakhil',
  'HSC / Higher Secondary',
  'Alim',
  'Diploma',
  'Bachelor / Honours',
  'Masters',
] as const;

export function calculateAge(dob: string | undefined): number | null {
  if (!dob) return null;
  const birth = new Date(dob);
  if (isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) {
    age--;
  }
  return age >= 0 ? age : null;
}

export interface Employee {
  id: number;
  employeeId: string;
  name: string;
  guardianName: string;
  mobile: string;
  nidNumber: string;
  presentAddress: string;
  permanentAddress: string;
  staffCategory: StaffCategory;
  salaryGradeId: number | null;
  defaultShiftId?: number | null;
  defaultOffDays?: number[];
  department: string;
  designation: string;
  section: string;
  joiningDate: string;
  basicSalary: number;
  houseRent: number;
  medicalAllowance: number;
  transportAllowance: number;
  otherAllowance: number;
  bankInfo: string;
  paymentMethodId?: number | null;
  bankName?: string;
  branchName?: string;
  accountHolderName?: string;
  accountNumber?: string;
  routingNumber?: string;
  status: EmployeeStatus;

  // Extended Compliance & Bio Fields
  photo?: string;
  dob?: string;
  gender?: EmployeeGender;
  bloodGroup?: string;
  emergencyContactName?: string;
  emergencyContactMobile?: string;
  emergencyContactRelation?: string;
  nomineeName?: string;
  nomineeRelation?: string;
  nomineeMobile?: string;
  nomineeNid?: string;
  education?: string;
  experienceDetails?: string;
  punchCardId?: string;
  isNightAllowanceEligible?: boolean;
  isAttendanceBonusEligible?: boolean;
  attendanceBonusAmount?: number | null;
  isPfEnrolled?: boolean;
  isTaxExempt?: boolean;
  monthlyTaxOverride?: number | null;
  isOvertimeEligible?: boolean;

  // Universal Onboarding & Lifecycle Fields
  email?: string;
  maritalStatus?: MaritalStatus;
  nationality?: string;
  passportOrBirthNo?: string;
  religion?: string;
  employmentType?: EmploymentType;
  confirmationDate?: string;
  contractEndDate?: string;
  noticePeriodDays?: number | null;
  workLocation?: string;
  reportingManagerId?: string;
  tinNumber?: string;
  taxZone?: string;
  pfJoinDate?: string;
  pfMemberId?: string;

  createdAt?: string;
  updatedAt?: string;
}

export type EmploymentType =
  | 'permanent'
  | 'probation'
  | 'contractual'
  | 'intern'
  | 'part_time'
  | 'daily_wage';

export type MaritalStatus = '' | 'Single' | 'Married' | 'Divorced' | 'Widowed';

export type EmployeeDocumentType =
  | 'nid'
  | 'passport'
  | 'appointment_letter'
  | 'etin'
  | 'education_cert'
  | 'medical_cert'
  | 'other';

export interface EmployeeDocument {
  id: number;
  employeeId: string;
  docType: EmployeeDocumentType;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface EmployeeDocumentSummary {
  employeeId: string;
  totalCount: number;
  docTypes: EmployeeDocumentType[];
}

export function getDefaultOtEligibilityForCategory(category: StaffCategory): boolean {
  return category !== 'officer';
}

export interface Department {
  id: number;
  name: string;
  employeeCount: number;
  activeCount: number;
  inactiveCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Designation {
  id: number;
  name: string;
  employeeCount: number;
  activeCount: number;
  inactiveCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface MonthConfig {
  monthKey: string; // YYYY-MM
  year: number;
  month: number; // 1-12
  weeklyHolidays: number[];
  regularOtRate: number;
  holidayOtRate: number;
  holidayOtMode: HolidayOtMode;
  holidayOtMultiplier: number;
  payableDaysMode: PayableDaysMode;
  customPayableDays: number;
  attendanceDeductionEnabled: boolean;
  deductionBasis: DeductionBasis;
  otFormulaMode: OtFormulaMode;
  defaultAttendanceBonus?: number;
  isLocked: boolean;
  dataHash?: string;
  integrityValid?: boolean;
  updatedAt?: string;
}

export interface AttendanceRecord {
  monthKey: string;
  employeeId: string;
  day: number;
  status: AttendanceStatus;
  regularOtHours: number;
  holidayOtHours: number;
  inTime?: string; // HH:mm or ""
  outTime?: string; // HH:mm or ""
  lateMinutes?: number;
  compOffDays?: number; // 0, 0.5, or 1 (earned Comp-Off credit on W/G duty)
}

export interface EmployeeAttendanceLogRow {
  date: string; // YYYY-MM-DD
  year: number;
  month: number;
  day: number;
  weekdayIndex: number; // 0=Sun..6=Sat
  weekdayBn: string;
  weekdayEn: string;
  status: AttendanceStatus;
  isSavedRecord: boolean;
  shiftId: number | null;
  shiftCode: string;
  shiftName: string;
  shiftTimeLabel: string;
  shiftColorKey: ShiftColorKey | null;
  isNightShift: boolean;
  isNightWorked: boolean;
  isWeeklyOff: boolean;
  isRosterOverride: boolean;
  rosterNote: string;
  inTime: string;
  outTime: string;
  lateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
}

export interface EmployeeAttendanceLogSummary {
  totalDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyHolidayDays: number;
  paidLeaveDays: number;
  publicHolidayDays: number;
  effectivePresentDays: number;
  effectiveAbsentDays: number;
  lateDays: number;
  totalLateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
  nightShiftDays: number;
}

export interface EmployeeAttendanceLogResponse {
  employee: Employee;
  mode: 'month' | 'custom';
  startDate: string;
  endDate: string;
  totalDays: number;
  rows: EmployeeAttendanceLogRow[];
  summary: EmployeeAttendanceLogSummary;
}

export interface AttendanceRangeEmployeeRow {
  employeeId: string;
  punchCardId: string;
  name: string;
  staffCategory: StaffCategory;
  department: string;
  designation: string;
  section: string;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyHolidayDays: number;
  paidLeaveDays: number;
  publicHolidayDays: number;
  effectivePresentDays: number;
  effectiveAbsentDays: number;
  lateDays: number;
  totalLateMinutes: number;
  nightShiftDays: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
}

export interface SingleDayAttendanceReportRow {
  employeeId: string;
  punchCardId: string;
  name: string;
  staffCategory: StaffCategory;
  department: string;
  designation: string;
  section: string;
  date: string;
  weekdayBn: string;
  status: AttendanceStatus;
  shiftCode: string;
  shiftName: string;
  shiftTimeLabel: string;
  isNightShift: boolean;
  isWeeklyOff: boolean;
  rosterNote: string;
  inTime: string;
  outTime: string;
  lateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  totalOtHours: number;
}

export interface AttendanceReportDateColumn {
  date: string; // YYYY-MM-DD
  year: number;
  month: number;
  day: number;
  monthKey: string;
  weekdayBn: string;
  weekdayShortBn: string;
  isWeeklyHoliday: boolean;
  isFuture: boolean;
}

export interface AttendanceReportDailyCell {
  employeeId: string;
  date: string; // YYYY-MM-DD
  monthKey: string;
  day: number;
  status: AttendanceStatus;
  hasRecord: boolean;
  isPendingFuture: boolean;
  isWeeklyOff: boolean;
  shiftCode: string;
  shiftName: string;
  isNightShift: boolean;
  inTime: string;
  outTime: string;
  lateMinutes: number;
  regularOtHours: number;
  holidayOtHours: number;
  compOffDays?: number;
}

export interface AttendanceReportResponse {
  mode: 'month' | 'custom' | 'single';
  startDate: string;
  endDate: string;
  totalDays: number;
  weekdayBn?: string;
  rangeRows: AttendanceRangeEmployeeRow[];
  singleDayRows: SingleDayAttendanceReportRow[];
  dates?: AttendanceReportDateColumn[];
  dailyCells?: AttendanceReportDailyCell[];
  lockedMonthKeys?: string[];
}

export interface MultiMonthPayrollSummaryItem {
  monthKey: string;
  year: number;
  month: number;
  isLocked: boolean;
  activeWorkers: number;
  totalBasic: number;
  totalGross: number;
  totalRegularOtHours: number;
  totalHolidayOtHours: number;
  totalOtHours: number;
  totalOtAmount: number;
  totalBonus: number;
  totalDeduction: number;
  totalNetPayable: number;
  netChangeFromPrev: number | null;
  isSnapshotFrozen?: boolean;
  isEstimated?: boolean;
}

export type PaymentChannel = 'Bank' | 'bKash' | 'Nagad' | 'Rocket' | 'Cash';

export interface ParsedPaymentInfo {
  channel: PaymentChannel;
  labelBn: string;
  labelEn: string;
  accountNumber: string;
  accountNumberEn?: string;
  isMfs: boolean;
}

export type PaymentMethodCategory = 'bank' | 'mfs' | 'cash' | 'other';

export interface PaymentMethodDefinition {
  id: number;
  code: string;
  nameEn: string;
  nameBn: string;
  category: PaymentMethodCategory;
  requiresAccountNumber: boolean;
  requiresBankDetails: boolean;
  isActive: boolean;
  isSystem: boolean;
  sortOrder: number;
  employeeCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CompanyPaymentAccount {
  id: number;
  label: string;
  paymentMethodId: number;
  bankOrProviderName: string;
  branchName: string;
  accountName: string;
  accountNumber: string;
  routingNumber: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type DisbursementStatus = 'paid' | 'unpaid';

export interface SalaryDisbursement {
  id?: number;
  monthKey: string;
  employeeId: string;
  status: DisbursementStatus;
  paidAmount: number;
  paymentMethodId: number | null;
  companyAccountId: number | null;
  paymentDate: string;
  referenceNo: string;
  note: string;
  updatedBy: string;
  updatedAt: string;
}


export interface MonthlyAdjustment {
  monthKey: string;
  employeeId: string;
  extraRegularOtHours: number;
  extraHolidayOtHours: number;
  attendanceBonus: number;
  attendanceBonusOverride?: number | null;
  festivalBonus: number;
  productionBonus: number;
  nightAllowance: number;
  otherBonus: number;
  otherDeduction: number;
  deductionNote: string;
  updatedAt?: string;
}

export interface AuditLog {
  id: number;
  monthKey: string;
  action: string;
  details: string;
  actorUsername?: string;
  targetUsername?: string;
  createdAt: string;
}

export type LoanType = 'advance' | 'loan';
export type LoanStatus = 'active' | 'paused' | 'paid' | 'cancelled';
export type LoanRepaymentSource = 'payroll' | 'manual';

export interface LoanRepayment {
  id: number;
  loanId: number;
  employeeId: string;
  monthKey: string;
  amount: number;
  source: LoanRepaymentSource;
  paymentMethod: string;
  note: string;
  recordedBy: string;
  createdAt: string;
}

export interface EmployeeLoan {
  id: number;
  employeeId: string;
  employeeName?: string;
  department?: string;
  designation?: string;
  loanType: LoanType;
  principalAmount: number;
  interestRatePercent?: number;
  totalPayableAmount?: number;
  monthlyInstallment: number;
  totalInstallments: number;
  paidAmount: number;
  remainingBalance: number;
  startMonthKey: string;
  reason: string;
  status: LoanStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  repayments?: LoanRepayment[];
  scheduledForMonth?: number;
  postedForMonth?: number;
}

export interface LoanDeductionEntry {
  loanId: number;
  loanType: LoanType;
  amount: number;
  posted: boolean;
  remainingAfter: number;
}

export type LeaveType = string;
export type BuiltInLeaveType = 'annual' | 'casual' | 'sick' | 'unpaid';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type LeaveGenderRule = 'all' | 'female' | 'male';

export interface LeaveTypeDefinition {
  id?: number;
  code: string;
  nameEn: string;
  nameBn: string;
  defaultQuota: number;
  isPaid: boolean;
  genderRule: LeaveGenderRule;
  allowHalfDay: boolean;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface LeaveCredit {
  id: number;
  employeeId: string;
  employeeName?: string;
  department?: string;
  year: number;
  leaveTypeCode: string;
  days: number;
  reason: string;
  grantedBy: string;
  sourceRef?: string;
  createdAt: string;
}

export interface LeaveQuotaConfig {
  year: number;
  annualQuota: number;
  casualQuota: number;
  sickQuota: number;
  updatedAt?: string;
}

export interface LeaveRequest {
  id: number;
  employeeId: string;
  employeeName?: string;
  department?: string;
  designation?: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: number;
  isHalfDay?: boolean;
  excludeHolidays?: boolean;
  reason: string;
  status: LeaveStatus;
  reviewedBy: string;
  reviewedAt: string;
  reviewNote: string;
  syncedToAttendance: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeaveDaysPreview {
  employeeId: string;
  startDate: string;
  endDate: string;
  calendarDays: number;
  workingDays: number;
  excludedHolidayDays: number;
  effectiveDays: number;
  isHalfDay: boolean;
  spansMultipleYears: boolean;
  yearlyBreakdown: Array<{year: number; days: number}>;
  remainingQuotaBefore: number;
  remainingQuotaAfter: number;
  exceedsQuota: boolean;
  excessDays: number;
}

export interface CustomLeaveBalanceItem {
  code: string;
  nameEn: string;
  nameBn: string;
  quota: number;
  credited: number;
  used: number;
  remaining: number;
  rawRemaining?: number; // signed net balance (negative = advance/due leave)
  isPaid: boolean;
}

export interface EmployeeLeaveBalance {
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  year: number;
  annualQuota: number;
  annualUsed: number;
  annualRemaining: number;
  casualQuota: number;
  casualUsed: number;
  casualRemaining: number;
  sickQuota: number;
  sickUsed: number;
  sickRemaining: number;
  unpaidUsed: number;
  pendingCount: number;
  customBalances?: CustomLeaveBalanceItem[];
}

export type IncrementChangeType = 'increment' | 'promotion' | 'both' | 'transfer';
export type IncrementStatus = 'applied' | 'scheduled' | 'reverted';

export interface EmployeeIncrementRecord {
  id: number;
  employeeId: string;
  employeeName?: string;
  department?: string;
  changeType: IncrementChangeType;
  effectiveDate: string;
  prevBasic: number;
  newBasic: number;
  prevHouseRent: number;
  newHouseRent: number;
  prevMedical: number;
  newMedical: number;
  prevTransport: number;
  newTransport: number;
  prevOtherAllowance: number;
  newOtherAllowance: number;
  prevGross: number;
  newGross: number;
  prevDesignation: string;
  newDesignation: string;
  prevDepartment: string;
  newDepartment: string;
  prevSalaryGradeId: number | null;
  newSalaryGradeId: number | null;
  reason: string;
  appliedToProfile: boolean;
  status: IncrementStatus;
  appliedAt?: string;
  revertedAt?: string;
  recordedBy: string;
  createdAt: string;
}

export type SettlementSeparationType = 'resigned' | 'terminated' | 'retired' | 'other';
export type SettlementStatus = 'draft' | 'finalized';

export interface EmployeeSettlement {
  id: number;
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  joiningDate: string;
  separationType: SettlementSeparationType;
  lastWorkingDay: string;
  settlementMonthKey: string;
  workedDaysInMonth: number;
  payableDaysInMonth: number;
  proRataBasic: number;
  proRataGross: number;
  overtimeAmount: number;
  bonusAmount: number;
  leaveEncashmentDays: number;
  leaveEncashmentDivisor: 30 | 26;
  leaveEncashmentAmount: number;
  serviceBenefitAmount: number;
  otherAddition: number;
  pfPayoutAmount?: number;
  attendanceDeduction: number;
  loanRecoveryAmount: number;
  taxDeduction?: number;
  otherDeduction: number;
  grossSettlement: number;
  totalDeduction: number;
  netPayable: number;
  note: string;
  status: SettlementStatus;
  loansSettled: boolean;
  pfSettled?: boolean;
  employeeDeactivated: boolean;
  finalizedBy: string;
  finalizedAt: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementPreview {
  employee: Employee;
  lastWorkingDay: string;
  settlementMonthKey: string;
  tenureYears: number;
  tenureMonths: number;
  workedDaysInMonth: number;
  payableDaysInMonth: number;
  proRataBasic: number;
  proRataSalary: number;
  overtimeAmount: number;
  bonusAmount: number;
  otherAddition?: number;
  attendanceDeduction: number;
  taxDeduction?: number;
  otherPayrollDeduction: number;
  remainingAnnualLeaveDays: number;
  dailyLeaveEncashmentRate: number;
  dailyLeaveEncashmentRate26: number;
  suggestedLeaveEncashment: number;
  suggestedServiceBenefit: number;
  outstandingLoanBalance: number;
  activeLoanCount: number;
  pfEmployeeBalance?: number;
  pfEmployerBalance?: number;
  pfTotalBalance?: number;
  monthIsLocked: boolean;
  alreadyPaidAmount: number;
  alreadyPaidStatus: 'paid' | 'unpaid';
  hasFinalizedSettlement: boolean;
  existingSettlement: EmployeeSettlement | null;
}

export type RecurringItemType = 'allowance' | 'deduction';
export type RecurringCalcMode = 'fixed' | 'percent_basic';

export interface EmployeeRecurringItem {
  id: number;
  employeeId: string;
  employeeName?: string;
  department?: string;
  itemType: RecurringItemType;
  name: string;
  calcMode: RecurringCalcMode;
  amount: number;
  startMonthKey: string;
  endMonthKey: string | null;
  isActive: boolean;
  note: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type SalaryArrearStatus = 'pending' | 'posted';

export interface SalaryArrear {
  id: number;
  employeeId: string;
  employeeName?: string;
  department?: string;
  incrementId: number | null;
  fromDate: string;
  toDate: string;
  monthsCount: number;
  monthlyDiff: number;
  amount: number;
  targetMonthKey: string;
  status: SalaryArrearStatus;
  note: string;
  createdBy: string;
  createdAt: string;
}

export type PfLedgerSource = 'payroll' | 'manual' | 'settlement' | 'profit' | 'withdrawal';

export interface PfLedgerEntry {
  id: number;
  monthKey: string;
  employeeId: string;
  employeeName?: string;
  department?: string;
  employeeShare: number;
  employerShare: number;
  source: PfLedgerSource;
  note: string;
  recordedBy: string;
  createdAt: string;
}

export type TdsChallanStatus = 'deposited' | 'pending';

export interface TdsChallan {
  id: number;
  monthKey: string;
  challanNumber: string;
  depositDate: string;
  bankName: string;
  branchName: string;
  amount: number;
  employeeCount: number;
  status: TdsChallanStatus;
  note: string;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MonthlyPayrollSnapshot {
  id: number;
  monthKey: string;
  employeeId: string;
  snapshot: CalculatedSalaryRow;
  frozenAt: string;
  frozenBy: string;
}

export interface AnnualLeaveCarryForwardPreviewItem {
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  sourceUnusedDays: number;
  carryDays: number;
  alreadyCarriedForward: boolean;
}

export interface TdsYtdMonthItem {
  monthKey: string;
  year: number;
  month: number;
  source: 'payroll' | 'settlement';
  grossAmount: number;
  taxDeduction: number;
  isSnapshotFrozen?: boolean;
  isEstimated?: boolean;
}

export interface TdsYtdEmployeeSummary {
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  joiningDate: string;
  tinNumber: string;
  taxZone: string;
  totalGross: number;
  payrollTaxTotal: number;
  settlementTaxTotal: number;
  totalTaxDeducted: number;
  months: TdsYtdMonthItem[];
}

export interface CalculatedSalaryRow {
  serial: number;
  employee: Employee;
  grossSalary: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyHolidayDays: number;
  paidLeaveDays: number;
  publicHolidayDays: number;
  effectivePresentDays: number;
  effectiveAbsentDays: number;
  dailyRegularOtHours: number;
  extraRegularOtHours: number;
  totalRegularOtHours: number;
  regularOtRate: number;
  regularOtAmount: number;
  dailyHolidayOtHours: number;
  extraHolidayOtHours: number;
  totalHolidayOtHours: number;
  holidayOtRate: number;
  holidayOtAmount: number;
  totalOtAmount: number;
  attendanceBonus: number;
  attendanceBonusSource?: 'auto' | 'absent' | 'ineligible' | 'manual';
  festivalBonus: number;
  productionBonus: number;
  nightAllowance: number;
  otherBonus: number;
  totalBonus: number;
  recurringAllowance: number;
  arrearAmount: number;
  payableDaysUsed: number;
  perDayDeductionRate: number;
  attendanceDeduction: number;
  latePenaltyDays: number;
  latePenaltyAmount: number;
  otherDeduction: number;
  recurringDeduction: number;
  loanDeduction: number;
  taxDeduction: number;
  pfEmployeeDeduction: number;
  pfEmployerContribution: number;
  deductionNote: string;
  totalDeduction: number;
  netSalary: number;
  rawNetSalary?: number;
  deficitAmount?: number;
  preJoiningDays?: number;
  hasDoubleOtRisk: boolean;
  rosterNightShifts?: number;
  lateDays: number;
  totalLateMinutes: number;
}

export interface MonthCalendarStats {
  totalCalendarDays: number;
  weeklyHolidayCount: number;
  workingDays: number;
  payableDaysUsed: number;
  holidayDates: number[];
}


export type DeepLinkTargetTab =
  | 'attendance'
  | 'roster'
  | 'leaves'
  | 'ot'
  | 'bonus'
  | 'loans'
  | 'adjustments'
  | 'pf-tax'
  | 'disbursement'
  | 'salary-sheet'
  | 'salary-slip'
  | 'increments'
  | 'settlements'
  | 'reports';

export interface EmployeeModuleDeepLink {
  tab: DeepLinkTargetTab;
  subTab?: string;
  employeeId: string;
  openModal?: boolean;
  nonce: number;
}

export {
  formatStructuredBankSummary,
  maskAccountValue,
  numberToWordsForAdvice,
  parseLegacyBankInfo,
  parsePaymentChannel,
  resolveEmployeePaymentDisplay,
  type ParsedLegacyBankInfo,
  type ResolvedEmployeePayment,
} from './paymentHelpers.ts';
export {
  type AttendanceTimeMetrics,
  calculateAttendanceTimeMetrics,
  calculateEmployeeRosterNightSummary,
  calculateEmployeeSalary,
  calculateGrossSalary,
  computeLatePenalty,
  computeLoanDeductionForMonth,
  computeMonthlyPfContribution,
  computeMonthlyTds,
  computeRecurringTotalsForMonth,
  getDaysInMonth,
  getDefaultStatusForDay,
  getMonthCalendarStats,
  getMonthKey,
  normalizeTimeHHMM,
  parseTimeToMinutes,
  resolveEmployeeDayRoster,
  resolveShiftDefaultTimes,
  round2,
} from './payrollCalculations.ts';
