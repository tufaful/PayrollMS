import QRCode from 'qrcode';
import {useEffect, useState} from 'react';
import {getDaysInMonth, round2, type DeductionBasis, type Employee, type EmployeeLeaveBalance, type EmployeeLoan, type EmployeeRecurringItem, type EmploymentType, type OtFormulaMode, type PfLedgerEntry, type SalaryArrear, type StaffCategory} from '../shared/payrollEngine';

export interface PayslipCustomizationState {
  // Display Mode
  hideZeroRows: boolean;

  // Header & Metadata
  showFactoryLogoName: boolean;
  showFactoryAddress: boolean;
  showPayslipTitleMonth: boolean;
  showLockedBadge: boolean;
  showPayPeriod: boolean;
  showSerialNo: boolean;
  showPrintTimestamp: boolean;
  showVerificationHash: boolean;

  // Emp Details
  showEmpIdJoin: boolean;
  showEmpName: boolean;
  showEmpPhoto: boolean;
  showEmpDesignation: boolean;
  showEmpDeptSection: boolean;
  showEmploymentMeta: boolean;
  showEmpContactId: boolean;
  showEmpPayment: boolean;
  showBankBranchDetails: boolean;
  showEmpStatutoryIds: boolean;
  showStatutoryExtra: boolean;

  // Attendance & Policy
  showAttendanceStrip: boolean;
  showEffectiveAttendance: boolean;
  showRosterNightShifts: boolean;
  showLateSummary: boolean;
  showPayableDaysRate: boolean;
  showCalcBasis: boolean;

  // Salary Components
  showBasic: boolean;
  showHouseRent: boolean;
  showMedical: boolean;
  showTransport: boolean;
  showOtherAllowance: boolean;
  showGrossSalary: boolean;

  // OT & Bonuses
  showRegularOt: boolean;
  showHolidayOt: boolean;
  showOtBreakdown: boolean;
  showAttendanceBonus: boolean;
  showAttendanceBonusSource: boolean;
  showFestivalBonus: boolean;
  showProductionBonus: boolean;
  showNightAllowance: boolean;
  showOtherBonus: boolean;
  showRecurringAllowance: boolean;
  showArrears: boolean;
  showAdjustmentDetails: boolean;
  showTotalOtBonus: boolean;

  // Deductions
  showAttendanceDeduction: boolean;
  showOtherDeduction: boolean;
  showLoanDeduction: boolean;
  showLatePenalty: boolean;
  showRecurringDeduction: boolean;
  showTaxDeduction: boolean;
  showPfEmployee: boolean;
  showPfEmployer: boolean;
  showDeductionNote: boolean;
  showTotalDeduction: boolean;

  // Balances & YTD
  showLeaveBalance: boolean;
  showLoanBalance: boolean;
  showPfBalance: boolean;
  showYtdSummary: boolean;

  // Net & Words & Verification
  showNetPayable: boolean;
  showAmountInWords: boolean;
  showPaymentStatus: boolean;
  showDisbursementNote: boolean;
  showQrCode: boolean;

  // Signatures
  showEmployeeSignature: boolean;
  showAuthorizedSignature: boolean;

  customText: string;
}

export const PAYSLIP_STORAGE_KEY = 'garments_payroll_payslip_customization_v2';

export const DEFAULT_CUSTOMIZATION: PayslipCustomizationState = {
  hideZeroRows: false,
  showFactoryLogoName: true,
  showFactoryAddress: true,
  showPayslipTitleMonth: true,
  showLockedBadge: true,
  showPayPeriod: true,
  showSerialNo: true,
  showPrintTimestamp: true,
  showVerificationHash: true,
  showEmpIdJoin: true,
  showEmpName: true,
  showEmpPhoto: true,
  showEmpDesignation: true,
  showEmpDeptSection: true,
  showEmploymentMeta: true,
  showEmpContactId: true,
  showEmpPayment: true,
  showBankBranchDetails: true,
  showEmpStatutoryIds: true,
  showStatutoryExtra: true,
  showAttendanceStrip: true,
  showEffectiveAttendance: true,
  showRosterNightShifts: true,
  showLateSummary: true,
  showPayableDaysRate: true,
  showCalcBasis: true,
  showBasic: true,
  showHouseRent: true,
  showMedical: true,
  showTransport: true,
  showOtherAllowance: true,
  showGrossSalary: true,
  showRegularOt: true,
  showHolidayOt: true,
  showOtBreakdown: true,
  showAttendanceBonus: true,
  showAttendanceBonusSource: true,
  showFestivalBonus: true,
  showProductionBonus: true,
  showNightAllowance: true,
  showOtherBonus: true,
  showRecurringAllowance: true,
  showArrears: true,
  showAdjustmentDetails: true,
  showTotalOtBonus: true,
  showAttendanceDeduction: true,
  showOtherDeduction: true,
  showLoanDeduction: true,
  showLatePenalty: true,
  showRecurringDeduction: true,
  showTaxDeduction: true,
  showPfEmployee: true,
  showPfEmployer: true,
  showDeductionNote: true,
  showTotalDeduction: true,
  showLeaveBalance: true,
  showLoanBalance: true,
  showPfBalance: true,
  showYtdSummary: true,
  showNetPayable: true,
  showAmountInWords: true,
  showPaymentStatus: true,
  showDisbursementNote: true,
  showQrCode: true,
  showEmployeeSignature: true,
  showAuthorizedSignature: true,
  customText: '',
};

export const COMPACT_THERMAL_CUSTOMIZATION: Omit<PayslipCustomizationState, 'customText'> = {
  hideZeroRows: true,
  showFactoryLogoName: true,
  showFactoryAddress: false,
  showPayslipTitleMonth: true,
  showLockedBadge: true,
  showPayPeriod: false,
  showSerialNo: false,
  showPrintTimestamp: false,
  showVerificationHash: false,
  showEmpIdJoin: true,
  showEmpName: true,
  showEmpPhoto: false,
  showEmpDesignation: true,
  showEmpDeptSection: false,
  showEmploymentMeta: false,
  showEmpContactId: false,
  showEmpPayment: true,
  showBankBranchDetails: false,
  showEmpStatutoryIds: false,
  showStatutoryExtra: false,
  showAttendanceStrip: true,
  showEffectiveAttendance: false,
  showRosterNightShifts: false,
  showLateSummary: false,
  showPayableDaysRate: false,
  showCalcBasis: false,
  showBasic: true,
  showHouseRent: false,
  showMedical: false,
  showTransport: false,
  showOtherAllowance: false,
  showGrossSalary: true,
  showRegularOt: true,
  showHolidayOt: true,
  showOtBreakdown: false,
  showAttendanceBonus: true,
  showAttendanceBonusSource: false,
  showFestivalBonus: true,
  showProductionBonus: true,
  showNightAllowance: true,
  showOtherBonus: true,
  showRecurringAllowance: true,
  showArrears: true,
  showAdjustmentDetails: false,
  showTotalOtBonus: true,
  showAttendanceDeduction: true,
  showOtherDeduction: true,
  showLoanDeduction: true,
  showLatePenalty: true,
  showRecurringDeduction: true,
  showTaxDeduction: true,
  showPfEmployee: true,
  showPfEmployer: false,
  showDeductionNote: false,
  showTotalDeduction: true,
  showLeaveBalance: false,
  showLoanBalance: false,
  showPfBalance: false,
  showYtdSummary: false,
  showNetPayable: true,
  showAmountInWords: true,
  showPaymentStatus: true,
  showDisbursementNote: false,
  showQrCode: false,
  showEmployeeSignature: true,
  showAuthorizedSignature: true,
};

export function loadSavedCustomization(): PayslipCustomizationState {
  try {
    const raw = localStorage.getItem(PAYSLIP_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOMIZATION;
    const parsed = JSON.parse(raw);
    return {...DEFAULT_CUSTOMIZATION, ...parsed};
  } catch {
    return DEFAULT_CUSTOMIZATION;
  }
}

export interface PayslipYtdSummary {
  totalGross: number;
  totalTaxDeducted: number;
}

export interface PayslipRecurringDetailItem {
  id: number;
  name: string;
  itemType: 'allowance' | 'deduction';
  amount: number;
}

export interface PayslipLoanSummary {
  activeCount: number;
  remainingBalance: number;
  remainingInstallments: number;
}

export interface PayslipPfSummary {
  totalBalance: number;
  ytdEmployee: number;
  ytdEmployer: number;
  ytdTotal: number;
}

export interface EmployeePayslipExtras {
  recurringAllowances: PayslipRecurringDetailItem[];
  recurringDeductions: PayslipRecurringDetailItem[];
  arrearItems: SalaryArrear[];
  loanSummary: PayslipLoanSummary;
  pfSummary: PayslipPfSummary;
  leaveBalance: EmployeeLeaveBalance | null;
}

export function computeEmployeePayslipExtras(
  employee: Employee,
  monthKey: string,
  year: number,
  params: {
    recurringItems?: EmployeeRecurringItem[];
    salaryArrears?: SalaryArrear[];
    loans?: EmployeeLoan[];
    pfLedger?: PfLedgerEntry[];
    leaveBalances?: EmployeeLeaveBalance[];
    singleLeaveBalance?: EmployeeLeaveBalance | null;
  }
): EmployeePayslipExtras {
  const recurringAllowances: PayslipRecurringDetailItem[] = [];
  const recurringDeductions: PayslipRecurringDetailItem[] = [];

  for (const item of params.recurringItems || []) {
    if (!item.isActive || item.employeeId !== employee.employeeId) continue;
    if (monthKey < item.startMonthKey) continue;
    if (item.endMonthKey && monthKey > item.endMonthKey) continue;
    const value =
      item.calcMode === 'percent_basic'
        ? round2((Math.max(0, employee.basicSalary) * Math.max(0, Number(item.amount) || 0)) / 100)
        : round2(Math.max(0, Number(item.amount) || 0));
    if (value <= 0) continue;
    const entry: PayslipRecurringDetailItem = {
      id: item.id,
      name: item.name,
      itemType: item.itemType,
      amount: value,
    };
    if (item.itemType === 'allowance') recurringAllowances.push(entry);
    else recurringDeductions.push(entry);
  }

  const arrearItems = (params.salaryArrears || []).filter(
    (a) => a.employeeId === employee.employeeId && a.targetMonthKey === monthKey && a.amount > 0
  );

  const activeLoans = (params.loans || []).filter(
    (l) => l.employeeId === employee.employeeId && (l.status === 'active' || l.status === 'paused') && (l.remainingBalance || 0) > 0
  );
  const remainingBalance = activeLoans.reduce(
    (sum, l) => round2(sum + Math.max(0, Number(l.remainingBalance) || 0)),
    0
  );
  const remainingInstallments = activeLoans.reduce((sum, l) => {
    const emi = Math.max(0, Number(l.monthlyInstallment) || 0);
    if (emi <= 0) return sum;
    return sum + Math.ceil(Math.max(0, Number(l.remainingBalance) || 0) / emi);
  }, 0);

  let totalBalance = 0;
  let ytdEmployee = 0;
  let ytdEmployer = 0;
  const yearPrefix = `${year}-`;
  for (const entry of params.pfLedger || []) {
    if (entry.employeeId !== employee.employeeId) continue;
    if (entry.monthKey > monthKey) continue;
    const empShare = Number(entry.employeeShare) || 0;
    const erShare = Number(entry.employerShare) || 0;
    totalBalance = round2(totalBalance + empShare + erShare);
    if (entry.monthKey.startsWith(yearPrefix)) {
      ytdEmployee = round2(ytdEmployee + empShare);
      ytdEmployer = round2(ytdEmployer + erShare);
    }
  }

  const leaveBalance =
    params.singleLeaveBalance !== undefined
      ? params.singleLeaveBalance
      : (params.leaveBalances || []).find(
          (b) => b.employeeId === employee.employeeId && b.year === year
        ) ||
        (params.leaveBalances || []).find((b) => b.employeeId === employee.employeeId) ||
        null;

  return {
    recurringAllowances,
    recurringDeductions,
    arrearItems,
    loanSummary: {
      activeCount: activeLoans.length,
      remainingBalance,
      remainingInstallments,
    },
    pfSummary: {
      totalBalance,
      ytdEmployee,
      ytdEmployer,
      ytdTotal: round2(ytdEmployee + ytdEmployer),
    },
    leaveBalance,
  };
}

export function formatPayPeriodLabel(year: number, month: number, isEn: boolean): string {
  const days = getDaysInMonth(year, month);
  const mm = String(month).padStart(2, '0');
  if (isEn) return `01/${mm}/${year} – ${String(days).padStart(2, '0')}/${mm}/${year}`;
  return `০১/${mm}/${year} – ${String(days).padStart(2, '0')}/${mm}/${year}`;
}

export function getEmploymentTypeLabel(type: EmploymentType | undefined, isEn: boolean): string {
  switch (type) {
    case 'permanent':
      return isEn ? 'Permanent' : 'স্থায়ী';
    case 'probation':
      return isEn ? 'Probation' : 'প্রবেশন';
    case 'contractual':
      return isEn ? 'Contractual' : 'চুক্তিভিত্তিক';
    case 'intern':
      return isEn ? 'Intern' : 'ইন্টার্ন';
    case 'part_time':
      return isEn ? 'Part-Time' : 'খণ্ডকালীন';
    case 'daily_wage':
      return isEn ? 'Daily Wage' : 'দৈনিক মজুরি';
    default:
      return '';
  }
}

export function getStaffCategoryLabel(cat: StaffCategory | undefined, isEn: boolean): string {
  if (!cat) return '';
  if (cat === 'worker') return isEn ? 'Worker' : 'শ্রমিক';
  if (cat === 'staff') return isEn ? 'Staff' : 'স্টাফ';
  if (cat === 'officer') return isEn ? 'Officer' : 'অফিসার';
  return cat;
}

export function getDeductionBasisLabel(basis: DeductionBasis | undefined, isEn: boolean): string {
  if (!basis) return '';
  return basis === 'basic'
    ? isEn
      ? 'Basic'
      : 'মূল বেতন'
    : isEn
      ? 'Gross'
      : 'মোট বেতন';
}

export function getOtFormulaLabel(mode: OtFormulaMode | undefined, isEn: boolean): string {
  if (!mode) return '';
  if (mode === 'basic_based') return isEn ? 'Basic-Based' : 'মূল বেতন ভিত্তিক';
  if (mode === 'fixed_rate') return isEn ? 'Fixed Rate' : 'নির্ধারিত হার';
  return mode;
}

export function getAttendanceBonusSourceLabel(
  source: 'auto' | 'absent' | 'ineligible' | 'manual' | undefined,
  isEn: boolean
): string {
  switch (source) {
    case 'auto':
      return isEn ? 'Auto' : 'স্বয়ংক্রিয়';
    case 'manual':
      return isEn ? 'Manual' : 'ম্যানুয়াল';
    case 'absent':
      return isEn ? 'Absent' : 'অনুপস্থিত';
    case 'ineligible':
      return isEn ? 'Ineligible' : 'অযোগ্য';
    default:
      return '';
  }
}

export function formatPrintTimestamp(value: string | undefined, isEn: boolean): string {
  try {
    const dt = value ? new Date(value) : new Date();
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString(isEn ? 'en-GB' : 'bn-BD', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function getShortVerificationCode(
  dataHash: string | undefined,
  monthKey: string,
  employeeId: string,
  netSalary: number
): string {
  if (dataHash && dataHash.trim().length >= 8) {
    return dataHash.trim().slice(0, 12).toUpperCase();
  }
  const input = `${monthKey}|${employeeId}|${Math.round(netSalary * 100)}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `PS-${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export function PayslipQrCode({
  payload,
  sizeClass = 'h-16 w-16',
  alt,
}: {
  payload: string;
  sizeClass?: string;
  alt: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(payload, {
      width: 128,
      margin: 1,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [payload]);

  if (!dataUrl) return null;
  return (
    <img
      src={dataUrl}
      alt={alt}
      className={`${sizeClass} shrink-0 rounded border border-slate-300 bg-white p-0.5 object-contain print:border-slate-700 print:rounded-none`}
    />
  );
}
