import {CheckCircle2, ChevronLeft, ChevronRight, Clock, Printer, SlidersHorizontal, Users, X} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {usePagination} from '../hooks/usePagination';
import TablePagination from './TablePagination';
import {
  formatAmountInWords,
  formatBDT,
  formatHours,
  formatMonthLabel,
  getCurrencySymbol,
} from '../shared/formatters';
import {
  resolveEmployeePaymentDisplay,
  type AppSettings,
  type CalculatedSalaryRow,
  type CompanyPaymentAccount,
  type MonthConfig,
  type PaymentMethodDefinition,
  type RosterEntry,
  type SalaryDisbursement,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {triggerPrintPdf} from '../utils/exportUtils';
import ClickableWorkerTrigger from './ClickableWorkerTrigger';
import WorkerFilterBar, {
  buildRosterShiftMap,
  createDefaultWorkerFilters,
  FilteredEmptyState,
  hasActiveWorkerFilters,
  matchesWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

const getPayslipConditionOptionsBn = (sym: string): ConditionFilterOption[] => [
  {value: 'STATUS_PAID', label: 'সম্পূর্ণ পরিশোধিত (Paid)'},
  {value: 'STATUS_PARTIAL', label: 'আংশিক পরিশোধিত (Partial Paid)'},
  {value: 'STATUS_UNPAID', label: 'বাকি (Unpaid)'},
  {value: 'HAS_OT', label: 'ওভারটাইম (OT) আছে'},
  {value: 'HAS_BONUS', label: `বোনাস / অতিরিক্ত ভাতা (${sym} > 0)`},
  {value: 'HAS_DEDUCTION', label: 'কর্তন (অনুপস্থিতি/লোন/ট্যাক্স/PF/অন্যান্য)'},
  {value: 'FULL_ATTENDANCE', label: 'পূর্ণ হাজিরা (অনুপস্থিতি নেই)'},
  {value: 'PAYMENT_CASH', label: 'ক্যাশ পেমেন্ট (হাতে নগদ)'},
  {value: 'PAYMENT_DIGITAL', label: 'ব্যাংক / MFS (সকল ডিজিটাল)'},
];

const getPayslipConditionOptionsEn = (sym: string): ConditionFilterOption[] => [
  {value: 'STATUS_PAID', label: 'Paid (Full)'},
  {value: 'STATUS_PARTIAL', label: 'Partial Paid'},
  {value: 'STATUS_UNPAID', label: 'Unpaid (Pending)'},
  {value: 'HAS_OT', label: 'Has Overtime (OT)'},
  {value: 'HAS_BONUS', label: `Has Bonus / Additions (${sym} > 0)`},
  {value: 'HAS_DEDUCTION', label: 'Has Deduction (Absence/Loan/Tax/PF/Other)'},
  {value: 'FULL_ATTENDANCE', label: 'Full Attendance (No Absence)'},
  {value: 'PAYMENT_CASH', label: 'Cash Payment (Cash in Hand)'},
  {value: 'PAYMENT_DIGITAL', label: 'Bank / MFS (All Digital)'},
];

export interface PayslipCustomizationState {
  // Header
  showFactoryLogoName: boolean;
  showFactoryAddress: boolean;
  showPayslipTitleMonth: boolean;

  // Emp Details
  showEmpIdJoin: boolean;
  showEmpName: boolean;
  showEmpDesignation: boolean;
  showEmpDeptSection: boolean;
  showEmpPayment: boolean;
  showEmpStatutoryIds: boolean;

  // Attendance
  showAttendanceStrip: boolean;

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
  showAttendanceBonus: boolean;
  showFestivalBonus: boolean;
  showProductionBonus: boolean;
  showNightAllowance: boolean;
  showOtherBonus: boolean;
  showRecurringAllowance: boolean;
  showArrears: boolean;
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
  showTotalDeduction: boolean;

  // Net & Words
  showNetPayable: boolean;
  showAmountInWords: boolean;
  showPaymentStatus: boolean;

  // Signatures
  showEmployeeSignature: boolean;
  showAuthorizedSignature: boolean;

  customText: string;
}

const STORAGE_KEY = 'garments_payroll_payslip_customization_v2';

const DEFAULT_CUSTOMIZATION: PayslipCustomizationState = {
  showFactoryLogoName: true,
  showFactoryAddress: true,
  showPayslipTitleMonth: true,
  showEmpIdJoin: true,
  showEmpName: true,
  showEmpDesignation: true,
  showEmpDeptSection: true,
  showEmpPayment: true,
  showEmpStatutoryIds: true,
  showAttendanceStrip: true,
  showBasic: true,
  showHouseRent: true,
  showMedical: true,
  showTransport: true,
  showOtherAllowance: true,
  showGrossSalary: true,
  showRegularOt: true,
  showHolidayOt: true,
  showAttendanceBonus: true,
  showFestivalBonus: true,
  showProductionBonus: true,
  showNightAllowance: true,
  showOtherBonus: true,
  showRecurringAllowance: true,
  showArrears: true,
  showTotalOtBonus: true,
  showAttendanceDeduction: true,
  showOtherDeduction: true,
  showLoanDeduction: true,
  showLatePenalty: true,
  showRecurringDeduction: true,
  showTaxDeduction: true,
  showPfEmployee: true,
  showPfEmployer: true,
  showTotalDeduction: true,
  showNetPayable: true,
  showAmountInWords: true,
  showPaymentStatus: true,
  showEmployeeSignature: true,
  showAuthorizedSignature: true,
  customText: '',
};

function loadSavedCustomization(): PayslipCustomizationState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOMIZATION;
    const parsed = JSON.parse(raw);
    return {...DEFAULT_CUSTOMIZATION, ...parsed};
  } catch {
    return DEFAULT_CUSTOMIZATION;
  }
}

interface SalarySlipViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  paymentMethods?: PaymentMethodDefinition[];
  companyPaymentAccounts?: CompanyPaymentAccount[];
  disbursements?: SalaryDisbursement[];
  initialEmployeeId?: string;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

function PayslipCard({
  row,
  settings,
  monthConfig,
  customization,
  paymentMethods = [],
  disbursement = null,
  companyAccount = null,
  onOpenEmployeeProfile,
}: {
  row: CalculatedSalaryRow;
  settings: AppSettings;
  monthConfig: MonthConfig;
  customization: PayslipCustomizationState;
  paymentMethods?: PaymentMethodDefinition[];
  disbursement?: SalaryDisbursement | null;
  companyAccount?: CompanyPaymentAccount | null;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}) {
  const isEn = settings.language === 'en';
  const resolvedPay = resolveEmployeePaymentDisplay(row.employee, paymentMethods);
  const paymentLabel = isEn ? resolvedPay.labelEn : resolvedPay.labelBn;
  const paymentDisplay =
    resolvedPay.category === 'cash' || !resolvedPay.accountNumber
      ? paymentLabel
      : `${resolvedPay.bankOrProvider || paymentLabel} · ${resolvedPay.accountNumber}`;

  // Calculate dynamic visible total based on user checkboxes
  const visibleGross =
    (customization.showBasic ? row.employee.basicSalary : 0) +
    (customization.showHouseRent ? row.employee.houseRent : 0) +
    (customization.showMedical ? row.employee.medicalAllowance : 0) +
    (customization.showTransport ? row.employee.transportAllowance : 0) +
    (customization.showOtherAllowance ? row.employee.otherAllowance : 0);

  const visibleOtBonus =
    (customization.showRegularOt ? row.regularOtAmount : 0) +
    (customization.showHolidayOt ? row.holidayOtAmount : 0) +
    (customization.showAttendanceBonus ? row.attendanceBonus : 0) +
    (customization.showFestivalBonus ? row.festivalBonus : 0) +
    (customization.showProductionBonus ? row.productionBonus : 0) +
    (customization.showNightAllowance ? row.nightAllowance : 0) +
    (customization.showOtherBonus ? row.otherBonus : 0) +
    (customization.showRecurringAllowance ? row.recurringAllowance || 0 : 0) +
    (customization.showArrears ? row.arrearAmount || 0 : 0);

  const visibleDeductions =
    (customization.showAttendanceDeduction ? row.attendanceDeduction : 0) +
    (customization.showOtherDeduction ? row.otherDeduction : 0) +
    (customization.showLoanDeduction ? row.loanDeduction || 0 : 0) +
    (customization.showLatePenalty ? row.latePenaltyAmount || 0 : 0) +
    (customization.showRecurringDeduction ? row.recurringDeduction || 0 : 0) +
    (customization.showTaxDeduction ? row.taxDeduction || 0 : 0) +
    (customization.showPfEmployee ? row.pfEmployeeDeduction || 0 : 0);

  const visibleNet = visibleGross + visibleOtBonus - visibleDeductions;
  const hasHiddenAmountFields =
    !customization.showBasic ||
    !customization.showHouseRent ||
    !customization.showMedical ||
    !customization.showTransport ||
    !customization.showOtherAllowance ||
    !customization.showRegularOt ||
    !customization.showHolidayOt ||
    !customization.showAttendanceBonus ||
    !customization.showFestivalBonus ||
    !customization.showProductionBonus ||
    !customization.showNightAllowance ||
    !customization.showOtherBonus ||
    (!customization.showRecurringAllowance && (row.recurringAllowance || 0) > 0) ||
    (!customization.showArrears && (row.arrearAmount || 0) > 0) ||
    !customization.showAttendanceDeduction ||
    !customization.showOtherDeduction ||
    (!customization.showLoanDeduction && (row.loanDeduction || 0) > 0) ||
    (!customization.showLatePenalty && (row.latePenaltyAmount || 0) > 0) ||
    (!customization.showRecurringDeduction && (row.recurringDeduction || 0) > 0) ||
    (!customization.showTaxDeduction && (row.taxDeduction || 0) > 0) ||
    (!customization.showPfEmployee && (row.pfEmployeeDeduction || 0) > 0);

  const hasHeader =
    customization.showFactoryLogoName ||
    customization.showFactoryAddress ||
    customization.showPayslipTitleMonth;

  const hasEmpDetails =
    customization.showEmpIdJoin ||
    customization.showEmpName ||
    customization.showEmpDesignation ||
    customization.showEmpDeptSection ||
    customization.showEmpPayment ||
    (customization.showEmpStatutoryIds && Boolean(row.employee.tinNumber || row.employee.pfMemberId));

  const hasSalaryComp =
    customization.showBasic ||
    customization.showHouseRent ||
    customization.showMedical ||
    customization.showTransport ||
    customization.showOtherAllowance ||
    customization.showGrossSalary;

  const hasOtBonus =
    customization.showRegularOt ||
    customization.showHolidayOt ||
    customization.showAttendanceBonus ||
    customization.showFestivalBonus ||
    customization.showProductionBonus ||
    customization.showNightAllowance ||
    customization.showOtherBonus ||
    customization.showTotalOtBonus ||
    (customization.showRecurringAllowance && (row.recurringAllowance || 0) > 0) ||
    (customization.showArrears && (row.arrearAmount || 0) > 0);

  const hasDeductions =
    customization.showAttendanceDeduction ||
    customization.showOtherDeduction ||
    customization.showTotalDeduction ||
    (customization.showLoanDeduction && (row.loanDeduction || 0) > 0) ||
    (customization.showLatePenalty && (row.latePenaltyAmount || 0) > 0) ||
    (customization.showRecurringDeduction && (row.recurringDeduction || 0) > 0) ||
    (customization.showTaxDeduction && (row.taxDeduction || 0) > 0) ||
    (customization.showPfEmployee && (row.pfEmployeeDeduction || 0) > 0) ||
    (customization.showPfEmployer && (row.pfEmployerContribution || 0) > 0);

  const hasSignatures =
    customization.showEmployeeSignature || customization.showAuthorizedSignature;

  return (
    <div className="payslip-80mm-page mx-auto w-full max-w-[80mm] rounded-lg border border-slate-300 bg-white p-3 text-slate-900 print-avoid-break print:rounded-none print:border-slate-800 print:p-2 print:shadow-none space-y-2">
      {/* 1. Factory Header */}
      {hasHeader && (
        <div className="border-b border-dashed border-slate-400 pb-2 text-center">
          {customization.showFactoryLogoName && (
            <div className="flex items-center justify-center gap-2">
              {settings.factoryLogo && (
                <img
                  src={settings.factoryLogo}
                  alt={settings.factoryName}
                  className="h-8 w-8 shrink-0 rounded border border-slate-200 object-contain"
                />
              )}
              <h3 className="text-[13px] font-bold leading-tight text-slate-900 break-words">
                {settings.factoryName}
              </h3>
            </div>
          )}
          {customization.showFactoryAddress && settings.factoryAddress && (
            <p className="mt-0.5 text-[10px] leading-snug text-slate-600 break-words">
              {settings.factoryAddress}
            </p>
          )}
          {customization.showPayslipTitleMonth && (
            <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-200 pt-1 text-[10px]">
              <span className="font-bold uppercase tracking-wide text-slate-900">
                {isEn ? 'PAYSLIP' : 'বেতন স্লিপ / PAYSLIP'}
              </span>
              <span className="font-semibold text-slate-700 shrink-0">
                {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
              </span>
            </div>
          )}
        </div>
      )}

      {/* 2. Employee Details */}
      {hasEmpDetails && (
        <div className="space-y-0.5 text-[10.5px] leading-tight">
          {customization.showEmpIdJoin && (
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <span className="text-slate-500">{isEn ? 'ID: ' : 'আইডি: '}</span>
                <ClickableWorkerTrigger
                  employeeId={row.employee.employeeId}
                  label={row.employee.employeeId}
                  variant="id"
                  onOpenProfile={onOpenEmployeeProfile}
                  language={settings.language}
                />
              </div>
              <div className="shrink-0 text-[10px] text-slate-600 font-mono-num">
                {isEn ? 'Joined: ' : 'যোগদান: '}{row.employee.joiningDate || '—'}
              </div>
            </div>
          )}
          {customization.showEmpName && (
            <div className="min-w-0 break-words">
              <span className="text-slate-500">{isEn ? 'Name: ' : 'নাম: '}</span>
              <ClickableWorkerTrigger
                employeeId={row.employee.employeeId}
                label={row.employee.name}
                variant="name"
                onOpenProfile={onOpenEmployeeProfile}
                language={settings.language}
                className="font-bold break-words"
              />
            </div>
          )}
          {customization.showEmpDesignation && (
            <div className="min-w-0 break-words">
              <span className="text-slate-500">{isEn ? 'Designation: ' : 'পদবি: '}</span>
              <span className="font-medium text-slate-800">{row.employee.designation || '—'}</span>
            </div>
          )}
          {customization.showEmpDeptSection && (
            <div className="min-w-0 break-words">
              <span className="text-slate-500">{isEn ? 'Dept / Section: ' : 'বিভাগ / সেকশন: '}</span>
              <span className="font-medium text-slate-800">
                {row.employee.department}
                {row.employee.section ? ` · ${row.employee.section}` : ''}
              </span>
            </div>
          )}
          {customization.showEmpPayment && (
            <div className="min-w-0 break-words">
              <span className="text-slate-500">{isEn ? 'Payment: ' : 'পেমেন্ট: '}</span>
              <span className="font-semibold text-slate-900">{paymentDisplay}</span>
            </div>
          )}
          {customization.showEmpStatutoryIds && (row.employee.tinNumber || row.employee.pfMemberId) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] text-slate-600 font-mono-num">
              {row.employee.tinNumber && <span>e-TIN: {row.employee.tinNumber}</span>}
              {row.employee.pfMemberId && <span>PF: {row.employee.pfMemberId}</span>}
            </div>
          )}
        </div>
      )}

      {/* 3. Attendance Summary Strip */}
      {customization.showAttendanceStrip && (
        <div className="grid grid-cols-3 gap-x-2 gap-y-0.5 border-y border-dashed border-slate-400 py-1.5 text-[10px]">
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-600">{isEn ? 'Present (P)' : 'উপস্থিত(P)'}</span>
            <span className="font-mono-num font-bold text-slate-900">{row.presentDays}</span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-600">{isEn ? 'Absent (A)' : 'অনুপঃ(A)'}</span>
            <span className="font-mono-num font-bold text-rose-700 print:text-slate-900">
              {row.absentDays}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-600">{isEn ? 'Half Day (H)' : 'অর্ধ(H)'}</span>
            <span className="font-mono-num font-bold text-amber-700 print:text-slate-900">
              {row.halfDays}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-600">{isEn ? 'Weekly (W)' : 'সাপ্তাঃ(W)'}</span>
            <span className="font-mono-num font-bold text-sky-700 print:text-slate-900">
              {row.weeklyHolidayDays}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-600">{isEn ? 'Leave (L)' : 'সবেতন(L)'}</span>
            <span className="font-mono-num font-bold text-indigo-700 print:text-slate-900">
              {row.paidLeaveDays}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1">
            <span className="text-slate-600">{isEn ? 'Public (G)' : 'সরকারি(G)'}</span>
            <span className="font-mono-num font-bold text-violet-700 print:text-slate-900">
              {row.publicHolidayDays}
            </span>
          </div>
        </div>
      )}

      {/* Stacked Receipt Sections */}
      <div className="space-y-2 text-[10.5px] leading-snug">
        {/* 4. Salary Components */}
        {hasSalaryComp && (
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 border-b border-slate-200 pb-0.5 text-[10px]">
              {isEn ? 'Regular Salary & Allowances' : 'নির্ধারিত বেতন ও ভাতা'}
            </div>
            {customization.showBasic && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.basicSalary, settings.currency)}
                </span>
              </div>
            )}
            {customization.showHouseRent && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'House Rent' : 'বাড়িভাড়া (House Rent)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.houseRent, settings.currency)}
                </span>
              </div>
            )}
            {customization.showMedical && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.medicalAllowance, settings.currency)}
                </span>
              </div>
            )}
            {customization.showTransport && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.transportAllowance, settings.currency)}
                </span>
              </div>
            )}
            {customization.showOtherAllowance && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Other Allowance' : 'অন্যান্য ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.employee.otherAllowance, settings.currency)}
                </span>
              </div>
            )}
            {customization.showGrossSalary && (
              <div className="flex items-start justify-between gap-2 border-t border-slate-300 pt-0.5 font-bold text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(visibleGross, settings.currency)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 5. OT & Bonuses */}
        {hasOtBonus && (
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 border-b border-slate-200 pb-0.5 text-[10px]">
              {isEn ? 'Overtime & Bonuses' : 'ওভারটাইম ও বোনাস'}
            </div>
            {customization.showRegularOt && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">
                  {isEn ? 'Regular OT' : 'সাধারণ OT'} ({formatHours(row.totalRegularOtHours)} {isEn ? 'hrs' : 'ঘ.'} × {row.regularOtRate})
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.regularOtAmount, settings.currency)}
                </span>
              </div>
            )}
            {customization.showHolidayOt && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">
                  {isEn ? 'Holiday OT' : 'ছুটির দিনের OT'} ({formatHours(row.totalHolidayOtHours)} {isEn ? 'hrs' : 'ঘ.'} × {row.holidayOtRate})
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.holidayOtAmount, settings.currency)}
                </span>
              </div>
            )}
            {customization.showAttendanceBonus && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস (Attendance)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.attendanceBonus, settings.currency)}
                </span>
              </div>
            )}
            {customization.showFestivalBonus && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Festival Bonus' : 'উৎসব বোনাস (Festival)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.festivalBonus, settings.currency)}
                </span>
              </div>
            )}
            {customization.showProductionBonus && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস (Production)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.productionBonus, settings.currency)}
                </span>
              </div>
            )}
            {customization.showNightAllowance && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">
                  {isEn
                    ? `Night Allowance${row.rosterNightShifts ? ` (${row.rosterNightShifts} nights)` : ''}`
                    : `নাইট ভাতা${row.rosterNightShifts ? ` (${row.rosterNightShifts} রাত)` : ''}`}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.nightAllowance, settings.currency)}
                </span>
              </div>
            )}
            {customization.showOtherBonus && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Other Bonus' : 'অন্যান্য বোনাস (Other)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.otherBonus, settings.currency)}
                </span>
              </div>
            )}
            {customization.showRecurringAllowance && (row.recurringAllowance || 0) > 0 && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Recurring Allowance' : 'স্থায়ী ভাতা'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.recurringAllowance || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showArrears && (row.arrearAmount || 0) > 0 && (
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-slate-600">{isEn ? 'Salary Arrears' : 'বকেয়া এরিয়া'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(row.arrearAmount || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showTotalOtBonus && (
              <div className="flex items-start justify-between gap-2 border-t border-slate-300 pt-0.5 font-bold text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Total OT + Bonus' : 'মোট OT + বোনাস'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  {formatBDT(visibleOtBonus, settings.currency)}
                </span>
              </div>
            )}
          </div>
        )}

        {/* 6. Deductions */}
        {hasDeductions && (
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 border-b border-slate-200 pb-0.5 text-[10px]">
              {isEn ? 'Deductions' : 'কর্তন (Deductions)'}
            </div>
            {customization.showAttendanceDeduction && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">
                  {isEn
                    ? `Absence (${formatHours(row.effectiveAbsentDays)} days)`
                    : `অনুপস্থিতি (${formatHours(row.effectiveAbsentDays)} দিন)`}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.attendanceDeduction, settings.currency)}
                </span>
              </div>
            )}
            {customization.showOtherDeduction && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.otherDeduction, settings.currency)}
                </span>
              </div>
            )}
            {customization.showLoanDeduction && (row.loanDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Advance / Loan EMI' : 'অগ্রিম / লোন কিস্তি'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.loanDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showLatePenalty && (row.latePenaltyAmount || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">
                  {isEn
                    ? `Late Penalty (${row.latePenaltyDays || 0}d)`
                    : `লেইট পেনাল্টি (${row.latePenaltyDays || 0} দিন)`}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.latePenaltyAmount || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showRecurringDeduction && (row.recurringDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Recurring Deduction' : 'স্থায়ী কর্তন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.recurringDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showTaxDeduction && (row.taxDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Income Tax (TDS)' : 'আয়কর (TDS)'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.taxDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showPfEmployee && (row.pfEmployeeDeduction || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-rose-700 print:text-slate-900">
                <span className="min-w-0 break-words">
                  {isEn ? 'Provident Fund (Emp)' : 'প্রভিডেন্ট ফান্ড (কর্মী)'}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(row.pfEmployeeDeduction || 0, settings.currency)}
                </span>
              </div>
            )}
            {customization.showPfEmployer && (row.pfEmployerContribution || 0) > 0 && (
              <div className="flex items-start justify-between gap-2 text-[9.5px] text-teal-800 print:text-slate-700">
                <span className="min-w-0 break-words">
                  {isEn ? 'Employer PF (info)' : 'কোম্পানি PF অংশ (তথ্য)'}
                </span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  +{formatBDT(row.pfEmployerContribution || 0, settings.currency)}
                </span>
              </div>
            )}
            {row.deductionNote && (
              <div className="text-[9.5px] text-slate-600 break-words">
                {isEn ? 'Note: ' : 'নোট: '}{row.deductionNote}
              </div>
            )}
            {customization.showTotalDeduction && (
              <div className="flex items-start justify-between gap-2 border-t border-slate-300 pt-0.5 font-semibold text-rose-800 print:text-slate-900">
                <span className="min-w-0 break-words">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</span>
                <span className="font-mono-num shrink-0 whitespace-nowrap">
                  -{formatBDT(visibleDeductions, settings.currency)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 7. Net Payable & Amount in Words */}
      {customization.showNetPayable && (
        <div className="rounded border border-slate-800 bg-teal-50/70 px-2.5 py-1.5 print:bg-white">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-900">
              {hasHiddenAmountFields
                ? isEn
                  ? 'Visible Net Payable'
                  : 'দৃশ্যমান নিট প্রদেয়'
                : isEn
                  ? 'Net Payable'
                  : 'নিট প্রদেয় বেতন'}
            </span>
            <span className="font-mono-num text-[15px] font-bold text-teal-900 print:text-slate-950 shrink-0 whitespace-nowrap">
              {formatBDT(visibleNet, settings.currency)}
            </span>
          </div>
          {customization.showAmountInWords && (
            <div className="mt-1 border-t border-dashed border-slate-400 pt-1 text-[9.5px] leading-snug text-slate-800 break-words">
              <span className="font-semibold">{isEn ? 'In Words: ' : 'কথায়: '}</span>
              {formatAmountInWords(visibleNet, settings.currency, settings.language)}
            </div>
          )}
          {customization.showPaymentStatus && (() => {
            const isPaidStatus = disbursement?.status === 'paid';
            const paidAmt = isPaidStatus
              ? (disbursement?.paidAmount ?? 0) > 0
                ? disbursement!.paidAmount
                : row.netSalary
              : 0;
            const dueAmt = Math.max(0, row.netSalary - paidAmt);
            const isPartialPaid = isPaidStatus && paidAmt > 0.01 && dueAmt > 0.01;
            return (
              <div className="mt-1 space-y-0.5 border-t border-slate-300/80 pt-1 text-[9.5px] text-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    {isPartialPaid ? (
                      <>
                        <Clock className="h-3 w-3 text-amber-600" />
                        <span className="text-amber-800 print:text-slate-900">
                          {isEn ? 'Status: Partial Paid' : 'অবস্থা: আংশিক পরিশোধিত'}
                        </span>
                      </>
                    ) : isPaidStatus ? (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-700" />
                        <span className="text-emerald-800 print:text-slate-900">
                          {isEn ? 'Status: Paid' : 'অবস্থা: পরিশোধিত (Paid)'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-3 w-3 text-amber-600" />
                        <span className="text-amber-800 print:text-slate-700">
                          {isEn ? 'Status: Unpaid' : 'অবস্থা: বাকি (Unpaid)'}
                        </span>
                      </>
                    )}
                  </span>
                  {isPaidStatus && (
                    <span className="font-mono-num text-[9px] text-slate-600">
                      {disbursement.paymentDate}
                      {disbursement.referenceNo ? ` · ${isEn ? 'Ref' : 'রেফ'}: ${disbursement.referenceNo}` : ''}
                      {companyAccount ? ` · ${companyAccount.label}` : ''}
                    </span>
                  )}
                </div>
                {isPartialPaid && (
                  <div className="font-mono-num text-[9px] text-slate-700">
                    {isEn ? 'Paid:' : 'পরিশোধ:'} {formatBDT(paidAmt, settings.currency)} ·{' '}
                    <span className="font-semibold text-amber-800 print:text-slate-900">
                      {isEn ? 'Due:' : 'বাকি:'} {formatBDT(dueAmt, settings.currency)}
                    </span>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Custom Text Note */}
      {customization.customText.trim() && (
        <div className="rounded border border-dashed border-slate-400 bg-slate-50 p-2 text-[10px] text-slate-700 break-words">
          <div className="font-semibold text-slate-900 mb-0.5">
            {isEn ? 'Special Note / Message:' : 'বিশেষ নোট / বার্তা:'}
          </div>
          <p className="whitespace-pre-wrap leading-tight">{customization.customText.trim()}</p>
        </div>
      )}

      {/* 8. Signatures */}
      {hasSignatures && (
        <div className="grid grid-cols-2 gap-3 pt-2 text-[9.5px] text-slate-700">
          {customization.showEmployeeSignature ? (
            <div className="min-w-0 text-center">
              <div className="border-t border-slate-400 pt-1 font-medium">
                {isEn ? 'Employee Signature' : 'শ্রমিকের স্বাক্ষর'}
              </div>
            </div>
          ) : (
            <div />
          )}
          {customization.showAuthorizedSignature ? (
            <div className="min-w-0 text-center">
              <div className="border-t border-slate-400 pt-1 font-medium">
                {isEn ? 'Authorized Signature' : 'অনুমোদিত স্বাক্ষর'}
              </div>
            </div>
          ) : (
            <div />
          )}
        </div>
      )}
    </div>
  );
}

export default function SalarySlipView({
  settings,
  monthConfig,
  salaryRows,
  shifts = [],
  rosterEntries = [],
  paymentMethods = [],
  companyPaymentAccounts = [],
  disbursements = [],
  initialEmployeeId,
  onOpenEmployeeProfile,
}: SalarySlipViewProps) {
  const disbByEmpId = useMemo(() => {
    const map = new Map<string, SalaryDisbursement>();
    for (const d of disbursements) map.set(d.employeeId, d);
    return map;
  }, [disbursements]);
  const accById = useMemo(() => {
    const map = new Map<number, CompanyPaymentAccount>();
    for (const a of companyPaymentAccounts) map.set(a.id, a);
    return map;
  }, [companyPaymentAccounts]);
  const isEn = settings.language === 'en';
  const currSym = getCurrencySymbol(settings.currency);
  const conditionOptions = useMemo(
    () => (isEn ? getPayslipConditionOptionsEn(currSym) : getPayslipConditionOptionsBn(currSym)),
    [isEn, currSym]
  );

  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());
  const [selectedEmpId, setSelectedEmpId] = useState<string>(
    initialEmployeeId || salaryRows[0]?.employee.employeeId || ''
  );
  const [printAllMode, setPrintAllMode] = useState(false);
  const [customizationOpen, setCustomizationOpen] = useState(false);
  const [customization, setCustomization] = useState<PayslipCustomizationState>(loadSavedCustomization);

  const customizationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customization));
    } catch {}
  }, [customization]);

  useEffect(() => {
    if (!customizationOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (customizationRef.current && !customizationRef.current.contains(e.target as Node)) {
        setCustomizationOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [customizationOpen]);

  const allEmployees = useMemo(() => salaryRows.map((r) => r.employee), [salaryRows]);
  const rosterShiftMap = useMemo(() => buildRosterShiftMap(rosterEntries), [rosterEntries]);
  const hasActiveFilters = hasActiveWorkerFilters(filters);

  const filteredRows = useMemo(() => {
    return salaryRows.filter((r) => {
      if (!matchesWorkerFilters(r.employee, filters, rosterShiftMap)) return false;
      if (filters.conditionFilter === 'STATUS_PAID') {
        const d = disbByEmpId.get(r.employee.employeeId);
        if (d?.status !== 'paid') return false;
        const paidAmt = (d.paidAmount ?? 0) > 0 ? d.paidAmount : r.netSalary;
        return paidAmt >= r.netSalary - 0.01;
      }
      if (filters.conditionFilter === 'STATUS_PARTIAL') {
        const d = disbByEmpId.get(r.employee.employeeId);
        if (d?.status !== 'paid') return false;
        const paidAmt = (d.paidAmount ?? 0) > 0 ? d.paidAmount : r.netSalary;
        return paidAmt > 0.01 && paidAmt < r.netSalary - 0.01;
      }
      if (filters.conditionFilter === 'STATUS_UNPAID') {
        return disbByEmpId.get(r.employee.employeeId)?.status !== 'paid';
      }
      if (filters.conditionFilter === 'HAS_OT') {
        return r.totalOtAmount > 0;
      }
      if (filters.conditionFilter === 'HAS_BONUS') {
        return r.totalBonus > 0 || (r.recurringAllowance || 0) > 0 || (r.arrearAmount || 0) > 0;
      }
      if (filters.conditionFilter === 'HAS_DEDUCTION') {
        return r.totalDeduction > 0;
      }
      if (filters.conditionFilter === 'FULL_ATTENDANCE') {
        return r.absentDays === 0 && r.halfDays === 0;
      }
      if (filters.conditionFilter === 'PAYMENT_CASH') {
        return resolveEmployeePaymentDisplay(r.employee, paymentMethods).category === 'cash';
      }
      if (filters.conditionFilter === 'PAYMENT_DIGITAL') {
        return resolveEmployeePaymentDisplay(r.employee, paymentMethods).category !== 'cash';
      }
      return true;
    });
  }, [salaryRows, filters, rosterShiftMap, paymentMethods, disbByEmpId]);

  const payslipResetKey = `${monthConfig.monthKey}|${JSON.stringify(filters)}|${printAllMode ? 'all' : 'single'}`;
  const payslipPagination = usePagination(filteredRows, {
    resetKey: payslipResetKey,
  });

  useEffect(() => {
    if (initialEmployeeId) {
      setSelectedEmpId(initialEmployeeId);
    }
  }, [initialEmployeeId]);

  useEffect(() => {
    if (filteredRows.length === 0) return;
    if (!filteredRows.some((r) => r.employee.employeeId === selectedEmpId)) {
      setSelectedEmpId(filteredRows[0].employee.employeeId);
    }
  }, [filteredRows, selectedEmpId]);

  const currentIndex = Math.max(
    0,
    filteredRows.findIndex((r) => r.employee.employeeId === selectedEmpId)
  );
  const currentRow = filteredRows[currentIndex] || filteredRows[0];

  const toggleField = (key: keyof Omit<PayslipCustomizationState, 'customText'>) => {
    setCustomization((prev) => ({...prev, [key]: !prev[key]}));
  };

  return (
    <div className="space-y-5 print:space-y-0">
      {/* Controls & Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Salary Slip / Payslip' : 'বেতন স্লিপ (Salary Slip / Payslip)'}
            </h2>
            <p className="text-sm text-slate-500">
              {isEn
                ? '80mm thermal printer friendly — print directly or choose "Save as PDF".'
                : '৮০ মিমি (80mm) থার্মাল প্রিন্টার উপযোগী — প্রিন্ট করুন অথবা “Save as PDF” বেছে নিন।'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center shrink-0">
            {/* Customization Popover Toggle */}
            <div ref={customizationRef} className="relative order-1">
              <button
                type="button"
                onClick={() => setCustomizationOpen((v) => !v)}
                className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shadow-sm transition-colors"
              >
                <SlidersHorizontal className="h-4 w-4 text-teal-700 shrink-0" />
                <span>{isEn ? 'Print Fields' : 'প্রিন্ট ফিল্ডস'}</span>
              </button>

              {customizationOpen && (
                <div className="absolute left-0 sm:left-auto sm:right-0 top-full z-50 mt-1.5 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-900">
                      {isEn ? 'Payslip Field Customization' : 'পে স্লিপ সূক্ষ্ম কাস্টমাইজেশন'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomizationOpen(false)}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                    {/* Header Group */}
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Header Section' : 'হেডার অংশ'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showFactoryLogoName}
                          onChange={() => toggleField('showFactoryLogoName')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Company Logo & Name' : 'প্রতিষ্ঠানের লোগো ও নাম'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showFactoryAddress}
                          onChange={() => toggleField('showFactoryAddress')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Company Address' : 'প্রতিষ্ঠানের ঠিকানা'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showPayslipTitleMonth}
                          onChange={() => toggleField('showPayslipTitleMonth')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Month & Year Title' : 'মাস ও বছর শিরোনাম'}</span>
                      </label>
                    </div>

                    {/* Emp Details Group */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Employee Details' : 'কর্মী বিবরণ অংশ'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmpIdJoin}
                          onChange={() => toggleField('showEmpIdJoin')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Employee ID & Joining Date' : 'শ্রমিক আইডি ও যোগদান'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmpName}
                          onChange={() => toggleField('showEmpName')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Employee Name' : 'শ্রমিকের নাম'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmpDesignation}
                          onChange={() => toggleField('showEmpDesignation')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Designation' : 'পদবি (Designation)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmpDeptSection}
                          onChange={() => toggleField('showEmpDeptSection')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Department & Section' : 'বিভাগ ও সেকশন'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmpPayment}
                          onChange={() => toggleField('showEmpPayment')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Payment Method & Account' : 'পেমেন্ট মাধ্যম ও অ্যাকাউন্ট'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmpStatutoryIds}
                          onChange={() => toggleField('showEmpStatutoryIds')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'e-TIN / PF Member ID' : 'e-TIN / PF সদস্য আইডি'}</span>
                      </label>
                    </div>

                    {/* Attendance Strip */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Attendance Summary' : 'হাজিরা সারাংশ'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showAttendanceStrip}
                          onChange={() => toggleField('showAttendanceStrip')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">
                          {isEn ? 'Attendance Strip (P, A, H, W, L, G)' : 'উপস্থিতি স্ট্রিপ (P, A, H, W, L, G)'}
                        </span>
                      </label>
                    </div>

                    {/* Salary Components Group */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Regular Salary & Allowances' : 'নির্ধারিত বেতন ও ভাতা'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showBasic}
                          onChange={() => toggleField('showBasic')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Basic Salary' : 'মূল বেতন (Basic)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showHouseRent}
                          onChange={() => toggleField('showHouseRent')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'House Rent' : 'বাড়িভাড়া (House Rent)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showMedical}
                          onChange={() => toggleField('showMedical')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Medical Allowance' : 'চিকিৎসা ভাতা'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showTransport}
                          onChange={() => toggleField('showTransport')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Transport Allowance' : 'যাতায়াত ভাতা'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showOtherAllowance}
                          onChange={() => toggleField('showOtherAllowance')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Other Allowance' : 'অন্যান্য ভাতা'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showGrossSalary}
                          onChange={() => toggleField('showGrossSalary')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Gross Salary' : 'মোট বেতন (Gross)'}</span>
                      </label>
                    </div>

                    {/* OT & Bonuses Group */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Overtime & Bonuses' : 'ওভারটাইম ও বোনাস'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showRegularOt}
                          onChange={() => toggleField('showRegularOt')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Regular OT' : 'সাধারণ OT'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showHolidayOt}
                          onChange={() => toggleField('showHolidayOt')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Holiday OT' : 'ছুটির দিনের OT'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showAttendanceBonus}
                          onChange={() => toggleField('showAttendanceBonus')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showFestivalBonus}
                          onChange={() => toggleField('showFestivalBonus')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Festival Bonus' : 'উৎসব বোনাস'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showProductionBonus}
                          onChange={() => toggleField('showProductionBonus')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showNightAllowance}
                          onChange={() => toggleField('showNightAllowance')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Night Allowance' : 'নাইট ভাতা'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showOtherBonus}
                          onChange={() => toggleField('showOtherBonus')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Other Bonus' : 'অন্যান্য বোনাস'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showRecurringAllowance}
                          onChange={() => toggleField('showRecurringAllowance')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Recurring Allowance' : 'স্থায়ী ভাতা'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showArrears}
                          onChange={() => toggleField('showArrears')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Salary Arrears' : 'বকেয়া এরিয়া'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showTotalOtBonus}
                          onChange={() => toggleField('showTotalOtBonus')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Total OT + Bonus' : 'মোট OT + বোনাস'}</span>
                      </label>
                    </div>

                    {/* Deductions Group */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Deductions' : 'কর্তন হিসাব'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showAttendanceDeduction}
                          onChange={() => toggleField('showAttendanceDeduction')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Absence Deduction' : 'অনুপস্থিতি কর্তন'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showOtherDeduction}
                          onChange={() => toggleField('showOtherDeduction')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showLoanDeduction}
                          onChange={() => toggleField('showLoanDeduction')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Advance / Loan EMI' : 'অগ্রিম / লোন কিস্তি'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showLatePenalty}
                          onChange={() => toggleField('showLatePenalty')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Late Penalty' : 'লেইট পেনাল্টি'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showRecurringDeduction}
                          onChange={() => toggleField('showRecurringDeduction')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Recurring Deduction' : 'স্থায়ী কর্তন'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showTaxDeduction}
                          onChange={() => toggleField('showTaxDeduction')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Income Tax (TDS)' : 'আয়কর (TDS)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showPfEmployee}
                          onChange={() => toggleField('showPfEmployee')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Provident Fund (Emp)' : 'প্রভিডেন্ট ফান্ড (কর্মী)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showPfEmployer}
                          onChange={() => toggleField('showPfEmployer')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Employer PF (info)' : 'কোম্পানি PF অংশ (তথ্য)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showTotalDeduction}
                          onChange={() => toggleField('showTotalDeduction')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Total Deduction' : 'মোট কর্তন'}</span>
                      </label>
                    </div>

                    {/* Net Payable & Words Group */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Net Payable & Status' : 'নিট প্রদেয় ও অবস্থা'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showNetPayable}
                          onChange={() => toggleField('showNetPayable')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Net Payable Salary' : 'নিট প্রদেয় বেতন (Net)'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showAmountInWords}
                          onChange={() => toggleField('showAmountInWords')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Amount in Words' : 'কথায় টাকার পরিমাণ'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showPaymentStatus}
                          onChange={() => toggleField('showPaymentStatus')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Payment Status (Paid / Unpaid)' : 'পেমেন্ট অবস্থা (Paid / Unpaid)'}</span>
                      </label>
                    </div>

                    {/* Signatures Group */}
                    <div className="space-y-1.5 border-t border-slate-100 pt-2">
                      <div className="font-semibold text-slate-500 text-[11px] uppercase tracking-wider">
                        {isEn ? 'Signature Section' : 'স্বাক্ষর অংশ'}
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showEmployeeSignature}
                          onChange={() => toggleField('showEmployeeSignature')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Employee Signature' : 'শ্রমিকের স্বাক্ষর'}</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 p-1 rounded">
                        <input
                          type="checkbox"
                          checked={customization.showAuthorizedSignature}
                          onChange={() => toggleField('showAuthorizedSignature')}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 h-3.5 w-3.5"
                        />
                        <span className="text-slate-800">{isEn ? 'Authorized Signature' : 'অনুমোদিত স্বাক্ষর'}</span>
                      </label>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-2 space-y-1.5">
                    <label className="block font-semibold text-slate-700">
                      {isEn ? 'Custom Text / Note:' : 'কাস্টম টেক্সট / নোট:'}
                    </label>
                    <textarea
                      value={customization.customText}
                      onChange={(e) =>
                        setCustomization((prev) => ({...prev, customText: e.target.value}))
                      }
                      placeholder={
                        isEn
                          ? 'Write a special note to show on payslips...'
                          : 'স্লিপে প্রদর্শনের জন্য বিশেষ বার্তা লিখুন...'
                      }
                      rows={2}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => setCustomization(DEFAULT_CUSTOMIZATION)}
                      className="text-[11px] font-medium text-rose-600 hover:underline"
                    >
                      {isEn ? 'Reset Default' : 'রিসেট ডিফল্ট'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomizationOpen(false)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      {isEn ? 'Done' : 'সম্পন্ন'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPrintAllMode((v) => !v)}
              disabled={filteredRows.length === 0}
              className={`col-span-2 sm:col-span-1 order-3 sm:order-2 inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap disabled:opacity-50 ${
                printAllMode
                  ? 'border-teal-700 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="h-4 w-4 shrink-0" />
              {printAllMode
                ? isEn
                  ? 'Single Payslip'
                  : 'একক স্লিপ দেখুন'
                : hasActiveFilters
                  ? isEn
                    ? `All Filtered Payslips (${filteredRows.length})`
                    : `ফিল্টারকৃত সব স্লিপ (${filteredRows.length}টি)`
                  : isEn
                    ? `All Staff Payslips (${filteredRows.length})`
                    : `সব শ্রমিকের স্লিপ (${filteredRows.length}টি)`}
            </button>

            <button
              type="button"
              onClick={triggerPrintPdf}
              disabled={filteredRows.length === 0}
              className="order-2 sm:order-3 inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 sm:px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              title={isEn ? 'Print or choose "Save as PDF" in the print dialog' : 'প্রিন্ট করুন অথবা প্রিন্ট ডায়ালগে "Save as PDF" নির্বাচন করুন'}
            >
              <Printer className="h-4 w-4 shrink-0" />
              {isEn ? 'Print / Save PDF' : 'প্রিন্ট / PDF সেভ'}
            </button>
          </div>
        </div>

        <WorkerFilterBar
          className="border-t border-slate-100 pt-4"
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(createDefaultWorkerFilters())}
          employees={allEmployees}
          shifts={shifts}
          conditionOptions={conditionOptions}
          conditionDefaultLabel={isEn ? 'All Salary & Payment Statuses' : 'সকল বেতন ও পেমেন্ট অবস্থা'}
          totalCount={salaryRows.length}
          filteredCount={filteredRows.length}
          language={settings.language}
        />
      </div>

      {/* Payslip Preview */}
      {filteredRows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <FilteredEmptyState
            hasActiveFilters={hasActiveFilters}
            onReset={() => setFilters(createDefaultWorkerFilters())}
            language={settings.language}
          />
        </div>
      ) : printAllMode ? (
        <>
          {filteredRows.length > payslipPagination.pagedItems.length && (
            <div className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-2 text-xs text-teal-900 no-print">
              {isEn
                ? `Showing ${payslipPagination.startIndex + 1}–${payslipPagination.endIndex} of ${filteredRows.length} payslips on screen for fast browsing. Clicking "Print / Save PDF" will include all ${filteredRows.length} filtered payslips.`
                : `দ্রুত দেখার জন্য পর্দায় ${payslipPagination.startIndex + 1}–${payslipPagination.endIndex}টি স্লিপ (মোট ${filteredRows.length}টি) দেখানো হচ্ছে। "প্রিন্ট / PDF সেভ" চাপলে ফিল্টার করা সব ${filteredRows.length}টি স্লিপই প্রিন্ট হবে।`}
            </div>
          )}
          <div className="flex flex-col gap-5 print:block print:space-y-0">
            {filteredRows.map((row, globalIdx) => {
              const onCurrentPage =
                globalIdx >= payslipPagination.startIndex && globalIdx < payslipPagination.endIndex;
              return (
                <div
                  key={row.employee.employeeId}
                  className={`${onCurrentPage ? '' : 'hidden print:block'} ${
                    globalIdx < filteredRows.length - 1 ? 'print-break-after' : ''
                  }`}
                >
                  <PayslipCard
                    row={row}
                    settings={settings}
                    monthConfig={monthConfig}
                    customization={customization}
                    paymentMethods={paymentMethods}
                    disbursement={disbByEmpId.get(row.employee.employeeId) || null}
                    companyAccount={
                      (() => {
                        const d = disbByEmpId.get(row.employee.employeeId);
                        return d?.companyAccountId ? accById.get(d.companyAccountId) || null : null;
                      })()
                    }
                    onOpenEmployeeProfile={onOpenEmployeeProfile}
                  />
                </div>
              );
            })}
          </div>
          <TablePagination
            page={payslipPagination.page}
            pageSize={payslipPagination.pageSize}
            totalItems={payslipPagination.totalItems}
            totalPages={payslipPagination.totalPages}
            startIndex={payslipPagination.startIndex}
            endIndex={payslipPagination.endIndex}
            onPageChange={payslipPagination.setPage}
            onPageSizeChange={payslipPagination.setPageSize}
            isEn={isEn}
          />
        </>
      ) : (
        currentRow && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 no-print">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  disabled={currentIndex <= 0}
                  onClick={() => {
                    const prev = filteredRows[currentIndex - 1];
                    if (prev) setSelectedEmpId(prev.employee.employeeId);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">{isEn ? 'Previous' : 'পূর্ববর্তী'}</span>
                </button>

                <select
                  aria-label={isEn ? 'Select employee payslip' : 'কর্মীর পে-স্লিপ নির্বাচন করুন'}
                  value={currentRow.employee.employeeId}
                  onChange={(e) => setSelectedEmpId(e.target.value)}
                  className="min-h-[38px] min-w-0 flex-1 max-w-md rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  {filteredRows.map((row) => (
                    <option key={row.employee.employeeId} value={row.employee.employeeId}>
                      {row.employee.employeeId} — {row.employee.name} ({row.employee.department})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={currentIndex >= filteredRows.length - 1}
                  onClick={() => {
                    const next = filteredRows[currentIndex + 1];
                    if (next) setSelectedEmpId(next.employee.employeeId);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <span className="hidden sm:inline">{isEn ? 'Next' : 'পরবর্তী'}</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="font-mono-num text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0">
                {currentIndex + 1} / {filteredRows.length}{' '}
                <span className="font-normal text-slate-400">
                  {isEn ? 'employees' : 'জন'}
                </span>
              </div>
            </div>

            <PayslipCard
              row={currentRow}
              settings={settings}
              monthConfig={monthConfig}
              customization={customization}
              paymentMethods={paymentMethods}
              disbursement={disbByEmpId.get(currentRow.employee.employeeId) || null}
              companyAccount={
                (() => {
                  const d = disbByEmpId.get(currentRow.employee.employeeId);
                  return d?.companyAccountId ? accById.get(d.companyAccountId) || null : null;
                })()
              }
              onOpenEmployeeProfile={onOpenEmployeeProfile}
            />
          </div>
        )
      )}
    </div>
  );
}
