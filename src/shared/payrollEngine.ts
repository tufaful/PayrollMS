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
  slabs: TaxSlab[];
}

export interface PfConfig {
  enabled: boolean;
  basis: 'basic' | 'gross';
  employeeContributionPercent: number;
  employerContributionPercent: number;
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
  sortOrder: number;
  employeeCount?: number;
  createdAt?: string;
  updatedAt?: string;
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

export interface ParsedLegacyBankInfo {
  methodCode: 'bank' | 'bkash' | 'nagad' | 'rocket' | 'cash';
  bankName: string;
  accountNumber: string;
}

export function parseLegacyBankInfo(rawBankInfo: string | undefined): ParsedLegacyBankInfo {
  const raw = (rawBankInfo || '').trim();
  if (!raw || /^(cash|নগদ|হাতে\s*নগদ|cash\s*in\s*hand)$/i.test(raw)) {
    return {methodCode: 'cash', bankName: '', accountNumber: ''};
  }
  const stripLabel = (s: string) =>
    s.replace(/^(bkash|বিকাশ|nagad|নগদ|rocket|রকেট)\s*[:\-–]?\s*/i, '').trim();

  if (/bkash|বিকাশ/i.test(raw)) {
    return {
      methodCode: 'bkash',
      bankName: 'bKash',
      accountNumber: stripLabel(raw),
    };
  }
  if (/nagad/i.test(raw) || /নগদ\s*[:\-]?\s*01\d/.test(raw)) {
    return {
      methodCode: 'nagad',
      bankName: 'Nagad',
      accountNumber: stripLabel(raw),
    };
  }
  if (/rocket|রকেট/i.test(raw)) {
    return {
      methodCode: 'rocket',
      bankName: 'Rocket',
      accountNumber: stripLabel(raw),
    };
  }

  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0 && colonIdx < 50) {
    return {
      methodCode: 'bank',
      bankName: raw.slice(0, colonIdx).trim(),
      accountNumber: raw.slice(colonIdx + 1).trim(),
    };
  }
  return {
    methodCode: 'bank',
    bankName: '',
    accountNumber: raw,
  };
}

export function formatStructuredBankSummary(
  emp: {
    paymentMethodId?: number | null;
    bankName?: string;
    accountNumber?: string;
    bankInfo?: string;
  },
  paymentMethods: PaymentMethodDefinition[]
): string {
  const method = emp.paymentMethodId
    ? paymentMethods.find((m) => m.id === emp.paymentMethodId)
    : undefined;
  const acc = (emp.accountNumber || '').trim();
  const bank = (emp.bankName || '').trim();

  if (!method) {
    if (acc && bank) return `${bank}: ${acc}`;
    if (acc) return acc;
    return (emp.bankInfo || '').trim();
  }
  if (method.category === 'cash') {
    return 'Cash';
  }
  if (method.category === 'bank') {
    if (bank && acc) return `${bank}: ${acc}`;
    if (acc) return `${method.nameEn}: ${acc}`;
    if (bank) return bank;
    return method.nameEn;
  }
  if (acc) {
    const providerLabel = bank || method.nameEn;
    return `${providerLabel}: ${acc}`;
  }
  return bank || method.nameEn;
}

export function maskAccountValue(value: string | undefined | null, showFull = false): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '—';
  if (showFull) return trimmed;
  if (/^(cash|নগদ|হাতে\s*নগদ|cash\s*in\s*hand)$/i.test(trimmed)) return trimmed;
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length <= 4) return trimmed;
  const tail = compact.slice(-4);
  return `•••• ${tail}`;
}

export interface ResolvedEmployeePayment {
  methodId: number | null;
  methodCode: string;
  category: PaymentMethodCategory;
  labelEn: string;
  labelBn: string;
  bankOrProvider: string;
  branchName: string;
  accountHolderName: string;
  accountNumber: string;
  routingNumber: string;
  isMfs: boolean;
  isComplete: boolean;
  summaryText: string;
}

export function resolveEmployeePaymentDisplay(
  emp: Pick<
    Employee,
    | 'name'
    | 'bankInfo'
    | 'paymentMethodId'
    | 'bankName'
    | 'branchName'
    | 'accountHolderName'
    | 'accountNumber'
    | 'routingNumber'
  >,
  paymentMethods: PaymentMethodDefinition[]
): ResolvedEmployeePayment {
  const method =
    emp.paymentMethodId != null
      ? paymentMethods.find((m) => m.id === emp.paymentMethodId)
      : undefined;

  if (method) {
    const accountNumber = (emp.accountNumber || '').trim();
    const bankOrProvider =
      (emp.bankName || '').trim() ||
      (method.category === 'mfs' ? method.nameEn : method.category === 'cash' ? 'Cash' : '');
    const branchName = (emp.branchName || '').trim();
    const routingNumber = (emp.routingNumber || '').trim();
    const accountHolderName = (emp.accountHolderName || '').trim() || emp.name || '';
    const isComplete = method.requiresAccountNumber ? Boolean(accountNumber) : true;
    return {
      methodId: method.id,
      methodCode: method.code,
      category: method.category,
      labelEn: method.nameEn,
      labelBn: method.nameBn,
      bankOrProvider,
      branchName,
      accountHolderName,
      accountNumber: method.category === 'cash' ? '' : accountNumber,
      routingNumber,
      isMfs: method.category === 'mfs',
      isComplete,
      summaryText: formatStructuredBankSummary(emp, paymentMethods),
    };
  }

  const legacy = parsePaymentChannel(emp.bankInfo);
  const parsedParts = parseLegacyBankInfo(emp.bankInfo);
  const matchedLegacyMethod = paymentMethods.find((m) => m.code === parsedParts.methodCode);
  const category: PaymentMethodCategory =
    matchedLegacyMethod?.category ||
    (legacy.channel === 'Cash' ? 'cash' : legacy.isMfs ? 'mfs' : 'bank');
  const accountNumber =
    (emp.accountNumber || '').trim() ||
    (category === 'cash' ? '' : parsedParts.accountNumber);

  return {
    methodId: matchedLegacyMethod?.id ?? null,
    methodCode: matchedLegacyMethod?.code || parsedParts.methodCode,
    category,
    labelEn: matchedLegacyMethod?.nameEn || legacy.labelEn,
    labelBn: matchedLegacyMethod?.nameBn || legacy.labelBn,
    bankOrProvider:
      (emp.bankName || '').trim() ||
      parsedParts.bankName ||
      (category === 'cash' ? 'Cash' : legacy.labelEn),
    branchName: (emp.branchName || '').trim(),
    accountHolderName: (emp.accountHolderName || '').trim() || emp.name || '',
    accountNumber,
    routingNumber: (emp.routingNumber || '').trim(),
    isMfs: category === 'mfs',
    isComplete: category === 'cash' ? true : Boolean(accountNumber),
    summaryText: (emp.bankInfo || '').trim() || (category === 'cash' ? 'Cash' : ''),
  };
}

export function numberToWordsForAdvice(amount: number, currency = 'BDT'): string {
  const num = Math.max(0, round2(Number.isFinite(amount) ? amount : 0));
  const whole = Math.floor(num);
  const frac = Math.round((num - whole) * 100);

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r ? `${tens[t]} ${ones[r]}` : tens[t];
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const r = n % 100;
    const parts: string[] = [];
    if (h) parts.push(`${ones[h]} Hundred`);
    if (r) parts.push(twoDigits(r));
    return parts.join(' ');
  };

  let words = '';
  if (whole === 0) {
    words = 'Zero';
  } else if (currency.toUpperCase() === 'BDT') {
    const parts: string[] = [];
    const crore = Math.floor(whole / 10000000);
    let rem = whole % 10000000;
    const lakh = Math.floor(rem / 100000);
    rem %= 100000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;
    if (crore) parts.push(`${threeDigits(crore)} Crore`);
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rem) parts.push(threeDigits(rem));
    words = parts.join(' ');
  } else {
    const parts: string[] = [];
    const billion = Math.floor(whole / 1000000000);
    let rem = whole % 1000000000;
    const million = Math.floor(rem / 1000000);
    rem %= 1000000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;
    if (billion) parts.push(`${threeDigits(billion)} Billion`);
    if (million) parts.push(`${threeDigits(million)} Million`);
    if (thousand) parts.push(`${threeDigits(thousand)} Thousand`);
    if (rem) parts.push(threeDigits(rem));
    words = parts.join(' ');
  }

  const unit = currency.toUpperCase() === 'BDT' ? 'Taka' : currency.toUpperCase();
  const subUnit = currency.toUpperCase() === 'BDT' ? 'Paisa' : 'Cents';
  if (frac > 0) {
    return `${unit} ${words} and ${twoDigits(frac)} ${subUnit} Only`;
  }
  return `${unit} ${words} Only`;
}

export function parsePaymentChannel(rawBankInfo: string | undefined): ParsedPaymentInfo {
  const raw = (rawBankInfo || '').trim();
  if (!raw || /^(cash|নগদ|হাতে\s*নগদ)$/i.test(raw)) {
    return {
      channel: 'Cash',
      labelBn: 'নগদ ক্যাশ',
      labelEn: 'Cash in Hand',
      accountNumber: 'হাতে নগদ',
      accountNumberEn: 'Cash in Hand',
      isMfs: false,
    };
  }
  const stripLabel = (s: string) =>
    s.replace(/^(bkash|বিকাশ|nagad|নগদ|rocket|রকেট)\s*[:\-–]?\s*/i, '').trim() || s;

  if (/bkash|বিকাশ/i.test(raw)) {
    return {
      channel: 'bKash',
      labelBn: 'বিকাশ (bKash)',
      labelEn: 'bKash',
      accountNumber: stripLabel(raw),
      isMfs: true,
    };
  }
  if (/nagad/i.test(raw) || /নগদ\s*[:\-]?\s*01\d/.test(raw)) {
    return {
      channel: 'Nagad',
      labelBn: 'নগদ (Nagad)',
      labelEn: 'Nagad',
      accountNumber: stripLabel(raw),
      isMfs: true,
    };
  }
  if (/rocket|রকেট/i.test(raw)) {
    return {
      channel: 'Rocket',
      labelBn: 'রকেট (Rocket)',
      labelEn: 'Rocket',
      accountNumber: stripLabel(raw),
      isMfs: true,
    };
  }
  return {
    channel: 'Bank',
    labelBn: 'ব্যাংক ট্রান্সফার',
    labelEn: 'Bank Transfer',
    accountNumber: raw,
    isMfs: false,
  };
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

export function round2(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function getMonthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function getMonthCalendarStats(
  year: number,
  month: number,
  weeklyHolidays: number[],
  payableDaysMode: PayableDaysMode,
  customPayableDays: number
): MonthCalendarStats {
  const totalCalendarDays = getDaysInMonth(year, month);
  const holidaySet = new Set(weeklyHolidays);
  const holidayDates: number[] = [];

  for (let d = 1; d <= totalCalendarDays; d++) {
    const dayOfWeek = new Date(year, month - 1, d).getDay();
    if (holidaySet.has(dayOfWeek)) {
      holidayDates.push(d);
    }
  }

  const weeklyHolidayCount = holidayDates.length;
  const workingDays = Math.max(0, totalCalendarDays - weeklyHolidayCount);

  let payableDaysUsed = 30;
  if (payableDaysMode === 'calendar_days') {
    payableDaysUsed = totalCalendarDays;
  } else if (payableDaysMode === 'working_days') {
    payableDaysUsed = Math.max(1, workingDays);
  } else if (payableDaysMode === 'custom') {
    payableDaysUsed = Math.max(1, Number(customPayableDays) || 30);
  }

  return {
    totalCalendarDays,
    weeklyHolidayCount,
    workingDays,
    payableDaysUsed,
    holidayDates,
  };
}

export function getDefaultStatusForDay(
  year: number,
  month: number,
  day: number,
  weeklyHolidays: number[]
): AttendanceStatus {
  const dow = new Date(year, month - 1, day).getDay();
  return weeklyHolidays.includes(dow) ? 'W' : 'P';
}

export function resolveEmployeeDayRoster(params: {
  year: number;
  month: number;
  day: number;
  employee: Pick<Employee, 'employeeId' | 'defaultShiftId' | 'defaultOffDays'>;
  monthWeeklyHolidays: number[];
  rosterEntry?: RosterEntry;
  shiftById: Map<number, ShiftDefinition>;
}): ResolvedDayRoster {
  const {year, month, day, employee, monthWeeklyHolidays, rosterEntry, shiftById} = params;
  if (rosterEntry) {
    if (rosterEntry.isWeeklyOff) {
      return {
        shift: null,
        isWeeklyOff: true,
        isOverride: true,
        note: rosterEntry.note || '',
      };
    }
    const shift = rosterEntry.shiftId != null ? shiftById.get(rosterEntry.shiftId) || null : null;
    return {
      shift,
      isWeeklyOff: false,
      isOverride: true,
      note: rosterEntry.note || '',
    };
  }

  const dow = new Date(year, month - 1, day).getDay();
  const effectiveOffDays =
    Array.isArray(employee.defaultOffDays) && employee.defaultOffDays.length > 0
      ? employee.defaultOffDays
      : monthWeeklyHolidays;
  const isWeeklyOff = effectiveOffDays.includes(dow);
  const shift =
    !isWeeklyOff && employee.defaultShiftId != null
      ? shiftById.get(employee.defaultShiftId) || null
      : null;

  return {
    shift,
    isWeeklyOff,
    isOverride: false,
    note: '',
  };
}

export function calculateEmployeeRosterNightSummary(params: {
  employee: Pick<Employee, 'employeeId' | 'defaultShiftId' | 'defaultOffDays' | 'isNightAllowanceEligible'>;
  config: Pick<MonthConfig, 'year' | 'month' | 'weeklyHolidays'>;
  attendanceList: AttendanceRecord[];
  rosterEntries: RosterEntry[];
  shifts: ShiftDefinition[];
}): EmployeeRosterNightSummary {
  const {employee, config, attendanceList, rosterEntries, shifts} = params;
  const totalDays = getDaysInMonth(config.year, config.month);
  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const attByDay = new Map<number, AttendanceRecord>();
  for (const rec of attendanceList) {
    if (rec.employeeId === employee.employeeId) {
      attByDay.set(rec.day, rec);
    }
  }

  const rosterByDay = new Map<number, RosterEntry>();
  for (const entry of rosterEntries) {
    if (entry.employeeId === employee.employeeId) {
      rosterByDay.set(entry.day, entry);
    }
  }

  let nightShiftCount = 0;
  let nightAllowanceAmount = 0;
  let weeklyOffDaysCount = 0;

  for (let d = 1; d <= totalDays; d++) {
    const resolved = resolveEmployeeDayRoster({
      year: config.year,
      month: config.month,
      day: d,
      employee,
      monthWeeklyHolidays: config.weeklyHolidays,
      rosterEntry: rosterByDay.get(d),
      shiftById,
    });
    if (resolved.isWeeklyOff) weeklyOffDaysCount++;

    const rec = attByDay.get(d);
    const status: AttendanceStatus = rec ? rec.status : resolved.isWeeklyOff ? 'W' : 'P';
    if (!resolved.isWeeklyOff && resolved.shift?.isNightShift) {
      if (status === 'P') {
        nightShiftCount += 1;
        if (employee.isNightAllowanceEligible !== false) {
          nightAllowanceAmount += Number(resolved.shift.nightAllowanceRate) || 0;
        }
      } else if (status === 'H') {
        nightShiftCount += 0.5;
        if (employee.isNightAllowanceEligible !== false) {
          nightAllowanceAmount += (Number(resolved.shift.nightAllowanceRate) || 0) * 0.5;
        }
      }
    }
  }

  return {
    nightShiftCount: round2(nightShiftCount),
    nightAllowanceAmount: round2(nightAllowanceAmount),
    weeklyOffDaysCount,
  };
}

export interface AttendanceTimeMetrics {
  inTime: string;
  outTime: string;
  lateMinutes: number;
  isLate: boolean;
  earlyOutMinutes: number;
  isEarlyOut: boolean;
  workedMinutes: number;
  workedHours: number;
  regularOtHours: number;
  holidayOtHours: number;
}

export function parseTimeToMinutes(hhmm: string | undefined | null): number | null {
  if (typeof hhmm !== 'string') return null;
  const trimmed = hhmm.trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function normalizeTimeHHMM(hhmm: string | undefined | null): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function calculateAttendanceTimeMetrics(params: {
  status: AttendanceStatus;
  inTime?: string | null;
  outTime?: string | null;
  shift?: Pick<
    ShiftDefinition,
    'startTime' | 'endTime' | 'breakMinutes' | 'graceMinutes' | 'isNightShift'
  > | null;
}): AttendanceTimeMetrics {
  const {status, shift} = params;
  const inTime = normalizeTimeHHMM(params.inTime);
  const outTime = normalizeTimeHHMM(params.outTime);

  if (status === 'A') {
    return {
      inTime: '',
      outTime: '',
      lateMinutes: 0,
      isLate: false,
      earlyOutMinutes: 0,
      isEarlyOut: false,
      workedMinutes: 0,
      workedHours: 0,
      regularOtHours: 0,
      holidayOtHours: 0,
    };
  }

  const inM = parseTimeToMinutes(inTime);
  const outM = parseTimeToMinutes(outTime);

  const schedStart = shift ? (parseTimeToMinutes(shift.startTime) ?? 8 * 60) : 8 * 60;
  const schedEndRaw = shift ? (parseTimeToMinutes(shift.endTime) ?? 17 * 60) : 17 * 60;
  const schedEnd = schedEndRaw <= schedStart ? schedEndRaw + 1440 : schedEndRaw;
  const graceMinutes = shift ? Math.max(0, Math.round(Number(shift.graceMinutes) || 0)) : 15;
  const breakMinutes = shift ? Math.max(0, Math.round(Number(shift.breakMinutes) || 0)) : 60;

  let lateMinutes = 0;
  let earlyOutMinutes = 0;
  const isWorkingStatus = status === 'P' || status === 'H';
  if (isWorkingStatus && inM !== null) {
    let arrivalDiff = inM - schedStart;
    if (arrivalDiff < -720) arrivalDiff += 1440;
    else if (arrivalDiff > 720) arrivalDiff -= 1440;
    if (arrivalDiff > graceMinutes) {
      lateMinutes = Math.min(720, Math.round(arrivalDiff));
    }
  }

  let workedMinutes = 0;
  let regularOtHours = 0;
  let holidayOtHours = 0;

  if (inM !== null && outM !== null) {
    let alignedIn = inM;
    if (schedStart - alignedIn > 720) {
      alignedIn += 1440;
    } else if (alignedIn - schedStart > 720) {
      alignedIn -= 1440;
    }

    let alignedOut = outM;
    while (alignedOut < alignedIn) {
      alignedOut += 1440;
    }

    const rawSpanMinutes = Math.max(0, alignedOut - alignedIn);
    const appliedBreak = rawSpanMinutes >= 360 ? Math.min(breakMinutes, rawSpanMinutes) : 0;
    workedMinutes = Math.max(0, rawSpanMinutes - appliedBreak);

    if (status === 'W' || status === 'L' || status === 'G') {
      holidayOtHours = Math.min(24, round2(workedMinutes / 60));
      regularOtHours = 0;
    } else {
      const extraMinutes = Math.max(0, alignedOut - schedEnd);
      regularOtHours = Math.min(24, round2(extraMinutes / 60));
      holidayOtHours = 0;
      if (alignedOut < schedEnd) {
        earlyOutMinutes = Math.min(720, Math.round(schedEnd - alignedOut));
      }
    }
  } else if (isWorkingStatus && outM !== null) {
    let alignedOut = outM;
    if (schedEnd - alignedOut > 720) {
      alignedOut += 1440;
    } else if (alignedOut - schedEnd > 720) {
      alignedOut -= 1440;
    }
    if (alignedOut < schedEnd) {
      earlyOutMinutes = Math.min(720, Math.round(schedEnd - alignedOut));
    }
  }

  return {
    inTime,
    outTime,
    lateMinutes,
    isLate: lateMinutes > 0,
    earlyOutMinutes,
    isEarlyOut: earlyOutMinutes > 0,
    workedMinutes,
    workedHours: round2(workedMinutes / 60),
    regularOtHours,
    holidayOtHours,
  };
}

export function resolveShiftDefaultTimes(
  primaryShift?: Pick<ShiftDefinition, 'startTime' | 'endTime'> | null,
  fallbackShift?: Pick<ShiftDefinition, 'startTime' | 'endTime'> | null
): {inTime: string; outTime: string} {
  const activeShift = primaryShift || fallbackShift || null;
  const inTime = normalizeTimeHHMM(activeShift?.startTime) || '08:00';
  const outTime = normalizeTimeHHMM(activeShift?.endTime) || '17:00';
  return {inTime, outTime};
}

export function calculateGrossSalary(emp: Pick<Employee, 'basicSalary' | 'houseRent' | 'medicalAllowance' | 'transportAllowance' | 'otherAllowance'>): number {
  return round2(
    (Number(emp.basicSalary) || 0) +
      (Number(emp.houseRent) || 0) +
      (Number(emp.medicalAllowance) || 0) +
      (Number(emp.transportAllowance) || 0) +
      (Number(emp.otherAllowance) || 0)
  );
}

export function computeLoanDeductionForMonth(
  loan: Pick<EmployeeLoan, 'principalAmount' | 'monthlyInstallment' | 'paidAmount' | 'startMonthKey' | 'status'>,
  monthKey: string,
  repayments?: Pick<LoanRepayment, 'monthKey' | 'amount' | 'source'>[]
): {amount: number; posted: boolean; remainingAfter: number} {
  const remainingBefore = round2(Math.max(0, Number(loan.principalAmount) - Number(loan.paidAmount)));
  if (Array.isArray(repayments)) {
    const postedSum = round2(
      repayments
        .filter((r) => r.monthKey === monthKey && r.source === 'payroll')
        .reduce((acc, r) => acc + (Number(r.amount) || 0), 0)
    );
    if (postedSum > 0) {
      return {
        amount: postedSum,
        posted: true,
        remainingAfter: remainingBefore,
      };
    }
  }

  if (loan.status !== 'active') {
    return {amount: 0, posted: false, remainingAfter: remainingBefore};
  }
  if (!monthKey || monthKey < loan.startMonthKey) {
    return {amount: 0, posted: false, remainingAfter: remainingBefore};
  }
  if (remainingBefore <= 0) {
    return {amount: 0, posted: false, remainingAfter: 0};
  }
  const scheduled = round2(Math.min(Math.max(0, Number(loan.monthlyInstallment) || 0), remainingBefore));
  return {
    amount: scheduled,
    posted: false,
    remainingAfter: round2(Math.max(0, remainingBefore - scheduled)),
  };
}

export function computeMonthlyTds(
  employee: Employee,
  taxConfig: TaxConfig | undefined,
  grossSalary: number
): number {
  if (!taxConfig?.enabled) return 0;
  if (employee.isTaxExempt) return 0;
  if (
    employee.monthlyTaxOverride !== null &&
    employee.monthlyTaxOverride !== undefined &&
    Number.isFinite(Number(employee.monthlyTaxOverride))
  ) {
    return round2(Math.max(0, Number(employee.monthlyTaxOverride)));
  }
  const monthlyBase = taxConfig.basis === 'basic' ? employee.basicSalary : grossSalary;
  const annualIncome = Math.max(0, monthlyBase * 12);
  let remaining = Math.max(0, annualIncome - Math.max(0, Number(taxConfig.annualExemptionAmount) || 0));
  if (remaining <= 0) return 0;

  let annualTax = 0;
  const slabs = Array.isArray(taxConfig.slabs) && taxConfig.slabs.length > 0
    ? taxConfig.slabs
    : DEFAULT_TAX_CONFIG.slabs;
  for (const slab of slabs) {
    if (remaining <= 0) break;
    const rate = Math.max(0, Math.min(100, Number(slab.ratePercent) || 0));
    const width =
      slab.upToAnnualAmount === null || slab.upToAnnualAmount === undefined || slab.upToAnnualAmount <= 0
        ? remaining
        : Math.min(remaining, Number(slab.upToAnnualAmount));
    annualTax += width * (rate / 100);
    remaining -= width;
  }
  return round2(annualTax / 12);
}

export function computeMonthlyPfContribution(
  employee: Employee,
  pfConfig: PfConfig | undefined,
  grossSalary: number
): {employeeShare: number; employerShare: number} {
  if (!pfConfig?.enabled || employee.isPfEnrolled === false) {
    return {employeeShare: 0, employerShare: 0};
  }
  const base = pfConfig.basis === 'gross' ? grossSalary : employee.basicSalary;
  const empPct = Math.max(0, Math.min(100, Number(pfConfig.employeeContributionPercent) || 0));
  const erPct = Math.max(0, Math.min(100, Number(pfConfig.employerContributionPercent) || 0));
  return {
    employeeShare: round2(Math.max(0, base) * (empPct / 100)),
    employerShare: round2(Math.max(0, base) * (erPct / 100)),
  };
}

export function computeLatePenalty(
  lateDays: number,
  employee: Employee,
  grossSalary: number,
  payableDaysUsed: number,
  latePolicy: LatePolicyConfig | undefined
): {penaltyDays: number; penaltyAmount: number} {
  if (!latePolicy?.enabled) return {penaltyDays: 0, penaltyAmount: 0};
  const threshold = Math.max(1, Math.floor(Number(latePolicy.lateDaysPerPenalty) || 3));
  const deductPerUnit = Math.max(0, Number(latePolicy.deductDaysPerPenalty) || 0);
  if (lateDays < threshold || deductPerUnit <= 0) {
    return {penaltyDays: 0, penaltyAmount: 0};
  }
  const units = Math.floor(lateDays / threshold);
  let penaltyDays = round2(units * deductPerUnit);
  if (
    latePolicy.maxPenaltyDaysPerMonth !== null &&
    latePolicy.maxPenaltyDaysPerMonth !== undefined &&
    Number.isFinite(Number(latePolicy.maxPenaltyDaysPerMonth)) &&
    Number(latePolicy.maxPenaltyDaysPerMonth) >= 0
  ) {
    penaltyDays = Math.min(penaltyDays, round2(Number(latePolicy.maxPenaltyDaysPerMonth)));
  }
  const base = latePolicy.basis === 'gross' ? grossSalary : employee.basicSalary;
  const safeDays = Math.max(1, payableDaysUsed);
  return {
    penaltyDays,
    penaltyAmount: round2((base / safeDays) * penaltyDays),
  };
}

export function computeRecurringTotalsForMonth(
  items: EmployeeRecurringItem[],
  employee: Employee,
  monthKey: string
): {recurringAllowance: number; recurringDeduction: number} {
  let recurringAllowance = 0;
  let recurringDeduction = 0;
  for (const item of items) {
    if (!item.isActive || item.employeeId !== employee.employeeId) continue;
    if (monthKey < item.startMonthKey) continue;
    if (item.endMonthKey && monthKey > item.endMonthKey) continue;
    const value =
      item.calcMode === 'percent_basic'
        ? round2((Math.max(0, employee.basicSalary) * Math.max(0, Number(item.amount) || 0)) / 100)
        : round2(Math.max(0, Number(item.amount) || 0));
    if (item.itemType === 'allowance') recurringAllowance = round2(recurringAllowance + value);
    else recurringDeduction = round2(recurringDeduction + value);
  }
  return {recurringAllowance, recurringDeduction};
}

export function calculateEmployeeSalary(
  serial: number,
  employee: Employee,
  config: MonthConfig,
  attendanceList: AttendanceRecord[],
  adjustment: MonthlyAdjustment | undefined,
  rosterOptions?: {
    rosterEntries?: RosterEntry[];
    shifts?: ShiftDefinition[];
    loanDeduction?: number;
    recurringAllowance?: number;
    recurringDeduction?: number;
    arrearAmount?: number;
    taxConfig?: TaxConfig;
    pfConfig?: PfConfig;
    latePolicyConfig?: LatePolicyConfig;
  }
): CalculatedSalaryRow {
  const stats = getMonthCalendarStats(
    config.year,
    config.month,
    config.weeklyHolidays,
    config.payableDaysMode,
    config.customPayableDays
  );

  const grossSalary = calculateGrossSalary(employee);

  // Build day map 1..totalCalendarDays with default status for missing days
  const recordByDay = new Map<number, AttendanceRecord>();
  for (const rec of attendanceList) {
    recordByDay.set(rec.day, rec);
  }

  const rosterByDay = new Map<number, RosterEntry>();
  if (rosterOptions?.rosterEntries) {
    for (const r of rosterOptions.rosterEntries) {
      if (r.employeeId === employee.employeeId) {
        rosterByDay.set(r.day, r);
      }
    }
  }
  const shiftById = new Map<number, ShiftDefinition>();
  if (rosterOptions?.shifts) {
    for (const s of rosterOptions.shifts) {
      shiftById.set(s.id, s);
    }
  }

  let presentDays = 0;
  let absentDays = 0;
  let halfDays = 0;
  let weeklyHolidayDays = 0;
  let paidLeaveDays = 0;
  let publicHolidayDays = 0;
  let dailyRegularOtHours = 0;
  let dailyHolidayOtHours = 0;
  let lateDays = 0;
  let totalLateMinutes = 0;

  let rosterNightShifts = 0;

  for (let d = 1; d <= stats.totalCalendarDays; d++) {
    const rec = recordByDay.get(d);
    const resolved = resolveEmployeeDayRoster({
      year: config.year,
      month: config.month,
      day: d,
      employee,
      monthWeeklyHolidays: config.weeklyHolidays,
      rosterEntry: rosterByDay.get(d),
      shiftById,
    });
    const status: AttendanceStatus = rec
      ? rec.status
      : resolved.isWeeklyOff
        ? 'W'
        : 'P';

    if (status === 'P') presentDays++;
    else if (status === 'A') absentDays++;
    else if (status === 'H') halfDays++;
    else if (status === 'W') weeklyHolidayDays++;
    else if (status === 'L') paidLeaveDays++;
    else if (status === 'G') publicHolidayDays++;

    if (!resolved.isWeeklyOff && resolved.shift?.isNightShift) {
      if (status === 'P') rosterNightShifts += 1;
      else if (status === 'H') rosterNightShifts += 0.5;
    }

    if (rec) {
      dailyRegularOtHours += Number(rec.regularOtHours) || 0;
      dailyHolidayOtHours += Number(rec.holidayOtHours) || 0;
      const recLate = Math.max(0, Math.round(Number(rec.lateMinutes) || 0));
      if ((status === 'P' || status === 'H') && recLate > 0) {
        lateDays += 1;
        totalLateMinutes += recLate;
      }
    }
  }

  dailyRegularOtHours = round2(dailyRegularOtHours);
  dailyHolidayOtHours = round2(dailyHolidayOtHours);

  const effectivePresentDays = round2(presentDays + halfDays * 0.5);
  // Weekly Holiday (W), Paid Leave (L), Public Holiday (G) are paid and never counted as absent
  const effectiveAbsentDays = round2(absentDays + halfDays * 0.5);

  const extraRegularOtHours = round2(adjustment?.extraRegularOtHours ?? 0);
  const extraHolidayOtHours = round2(adjustment?.extraHolidayOtHours ?? 0);

  const totalRegularOtHours = round2(dailyRegularOtHours + extraRegularOtHours);
  const totalHolidayOtHours = round2(dailyHolidayOtHours + extraHolidayOtHours);

  const isOtEligible = employee.isOvertimeEligible !== false;
  const effectiveRegularOtRate =
    config.otFormulaMode === 'basic_based'
      ? round2((employee.basicSalary / 208) * 2)
      : round2(config.regularOtRate);

  const effectiveHolidayOtRate =
    config.holidayOtMode === 'multiplier'
      ? round2(effectiveRegularOtRate * (config.holidayOtMultiplier || 2))
      : round2(config.holidayOtRate);

  const regularOtAmount = isOtEligible
    ? round2(totalRegularOtHours * effectiveRegularOtRate)
    : 0;
  const holidayOtAmount = isOtEligible
    ? round2(totalHolidayOtHours * effectiveHolidayOtRate)
    : 0;
  const totalOtAmount = round2(regularOtAmount + holidayOtAmount);

  let attendanceBonus = 0;
  let attendanceBonusSource: CalculatedSalaryRow['attendanceBonusSource'] = 'auto';
  if (employee.isAttendanceBonusEligible === false) {
    attendanceBonus = 0;
    attendanceBonusSource = 'ineligible';
  } else if (
    adjustment?.attendanceBonusOverride !== null &&
    adjustment?.attendanceBonusOverride !== undefined &&
    Number.isFinite(Number(adjustment.attendanceBonusOverride))
  ) {
    attendanceBonus = round2(Math.max(0, Number(adjustment.attendanceBonusOverride)));
    attendanceBonusSource = 'manual';
  } else if (effectiveAbsentDays === 0) {
    const configuredRate =
      employee.attendanceBonusAmount !== null &&
      employee.attendanceBonusAmount !== undefined &&
      Number.isFinite(Number(employee.attendanceBonusAmount))
        ? Number(employee.attendanceBonusAmount)
        : Number(config.defaultAttendanceBonus ?? 0);
    attendanceBonus = round2(Math.max(0, configuredRate));
    attendanceBonusSource = 'auto';
  } else {
    attendanceBonus = 0;
    attendanceBonusSource = 'absent';
  }

  const festivalBonus = round2(adjustment?.festivalBonus ?? 0);
  const productionBonus = round2(adjustment?.productionBonus ?? 0);
  const nightAllowance = employee.isNightAllowanceEligible === false ? 0 : round2(adjustment?.nightAllowance ?? 0);
  const otherBonus = round2(adjustment?.otherBonus ?? 0);
  const totalBonus = round2(
    attendanceBonus + festivalBonus + productionBonus + nightAllowance + otherBonus
  );

  const deductionBase = config.deductionBasis === 'gross' ? grossSalary : round2(employee.basicSalary);
  const perDayDeductionRate = round2(deductionBase / stats.payableDaysUsed);

  const attendanceDeduction = config.attendanceDeductionEnabled
    ? round2((deductionBase / stats.payableDaysUsed) * effectiveAbsentDays)
    : 0;

  const otherDeduction = round2(adjustment?.otherDeduction ?? 0);
  const loanDeduction = round2(Math.max(0, Number(rosterOptions?.loanDeduction ?? 0) || 0));
  const recurringAllowance = round2(Math.max(0, Number(rosterOptions?.recurringAllowance ?? 0) || 0));
  const recurringDeduction = round2(Math.max(0, Number(rosterOptions?.recurringDeduction ?? 0) || 0));
  const arrearAmount = round2(Math.max(0, Number(rosterOptions?.arrearAmount ?? 0) || 0));

  const latePen = computeLatePenalty(
    lateDays,
    employee,
    grossSalary,
    stats.payableDaysUsed,
    rosterOptions?.latePolicyConfig
  );
  const latePenaltyDays = latePen.penaltyDays;
  const latePenaltyAmount = latePen.penaltyAmount;

  const taxDeduction = computeMonthlyTds(employee, rosterOptions?.taxConfig, grossSalary);
  const pf = computeMonthlyPfContribution(employee, rosterOptions?.pfConfig, grossSalary);
  const pfEmployeeDeduction = pf.employeeShare;
  const pfEmployerContribution = pf.employerShare;

  const totalDeduction = round2(
    attendanceDeduction +
      latePenaltyAmount +
      otherDeduction +
      recurringDeduction +
      loanDeduction +
      taxDeduction +
      pfEmployeeDeduction
  );

  const netSalary = round2(
    Math.max(0, grossSalary + totalOtAmount + totalBonus + recurringAllowance + arrearAmount - totalDeduction)
  );

  const hasDoubleOtRisk =
    (dailyRegularOtHours > 0 && extraRegularOtHours > 0) ||
    (dailyHolidayOtHours > 0 && extraHolidayOtHours > 0);

  return {
    serial,
    employee,
    grossSalary,
    presentDays,
    absentDays,
    halfDays,
    weeklyHolidayDays,
    paidLeaveDays,
    publicHolidayDays,
    effectivePresentDays,
    effectiveAbsentDays,
    dailyRegularOtHours,
    extraRegularOtHours,
    totalRegularOtHours,
    regularOtRate: effectiveRegularOtRate,
    regularOtAmount,
    dailyHolidayOtHours,
    extraHolidayOtHours,
    totalHolidayOtHours,
    holidayOtRate: effectiveHolidayOtRate,
    holidayOtAmount,
    totalOtAmount,
    attendanceBonus,
    attendanceBonusSource,
    festivalBonus,
    productionBonus,
    nightAllowance,
    otherBonus,
    totalBonus,
    recurringAllowance,
    arrearAmount,
    payableDaysUsed: stats.payableDaysUsed,
    perDayDeductionRate,
    attendanceDeduction,
    latePenaltyDays,
    latePenaltyAmount,
    otherDeduction,
    recurringDeduction,
    loanDeduction,
    taxDeduction,
    pfEmployeeDeduction,
    pfEmployerContribution,
    deductionNote: adjustment?.deductionNote ?? '',
    totalDeduction,
    netSalary,
    hasDoubleOtRisk,
    rosterNightShifts: round2(rosterNightShifts),
    lateDays,
    totalLateMinutes,
  };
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
