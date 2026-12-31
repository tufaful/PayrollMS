import {CalendarClock, Layers} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {formatBDT, formatMonthLabel} from '../shared/formatters';
import {
  getMonthKey,
  round2,
  type AppSettings,
  type CalculatedSalaryRow,
  type Employee,
  type EmployeeModuleDeepLink,
  type EmployeeRecurringItem,
  type EmployeeSettlement,
  type MonthConfig,
  type PfLedgerEntry,
  type SalaryArrear,
  type TdsChallan,
} from '../shared/payrollEngine';
import PayrollCompliancePanel from './PayrollCompliancePanel';

type AdjustmentsSubTab = 'recurring' | 'arrears';

interface PayrollAdjustmentsModuleViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  employees: Employee[];
  salaryRows: CalculatedSalaryRow[];
  recurringItems: EmployeeRecurringItem[];
  salaryArrears: SalaryArrear[];
  pfLedger: PfLedgerEntry[];
  tdsChallans: TdsChallan[];
  settlements: EmployeeSettlement[];
  canManagePayroll: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void>;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function PayrollAdjustmentsModuleView({
  settings,
  monthConfig,
  employees,
  salaryRows,
  recurringItems,
  salaryArrears,
  pfLedger,
  tdsChallans,
  settlements,
  canManagePayroll,
  deepLink = null,
  onRefresh,
  onOpenEmployeeProfile,
}: PayrollAdjustmentsModuleViewProps) {
  const isEn = settings.language === 'en';
  const [subTab, setSubTab] = useState<AdjustmentsSubTab>('recurring');
  const currentMonthKey = getMonthKey(monthConfig.year, monthConfig.month);

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'adjustments') return;
    if (deepLink.subTab === 'arrears') {
      setSubTab('arrears');
    } else {
      setSubTab('recurring');
    }
  }, [deepLink]);

  const empMap = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const e of employees) map.set(e.employeeId, e);
    return map;
  }, [employees]);

  const summary = useMemo(() => {
    let activeAllowancesCount = 0;
    let activeAllowancesValue = 0;
    let activeDeductionsCount = 0;
    let activeDeductionsValue = 0;

    for (const item of recurringItems) {
      if (!item.isActive) continue;
      if (currentMonthKey < item.startMonthKey) continue;
      if (item.endMonthKey && currentMonthKey > item.endMonthKey) continue;
      const emp = empMap.get(item.employeeId);
      const resolvedAmt =
        item.calcMode === 'percent_basic' && emp
          ? round2((Math.max(0, emp.basicSalary) * Math.max(0, item.amount)) / 100)
          : round2(Math.max(0, item.amount));
      if (item.itemType === 'allowance') {
        activeAllowancesCount += 1;
        activeAllowancesValue = round2(activeAllowancesValue + resolvedAmt);
      } else {
        activeDeductionsCount += 1;
        activeDeductionsValue = round2(activeDeductionsValue + resolvedAmt);
      }
    }

    let pendingArrearsCount = 0;
    let pendingArrearsAmount = 0;
    let monthArrearsCount = 0;
    let monthArrearsAmount = 0;

    for (const arr of salaryArrears) {
      if (arr.status === 'pending') {
        pendingArrearsCount += 1;
        pendingArrearsAmount = round2(pendingArrearsAmount + arr.amount);
      }
      if (arr.targetMonthKey === currentMonthKey) {
        monthArrearsCount += 1;
        monthArrearsAmount = round2(monthArrearsAmount + arr.amount);
      }
    }

    return {
      activeAllowancesCount,
      activeAllowancesValue,
      activeDeductionsCount,
      activeDeductionsValue,
      pendingArrearsCount,
      pendingArrearsAmount,
      monthArrearsCount,
      monthArrearsAmount,
    };
  }, [recurringItems, salaryArrears, currentMonthKey, empMap]);

  return (
    <div className="space-y-5">
      {/* Header & Single-Line Segmented Switch */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn
                ? 'Recurring Allowances, Deductions & Salary Arrears'
                : 'স্থায়ী ভাতা-কর্তন ও বকেয়া বেতন (Recurring & Arrears)'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {isEn
                ? `Configure recurring monthly items and post backdated increment or correction arrears — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`
                : `কর্মীদের নিয়মিত মাসিক ভাতা/কর্তন এবং পুরোনো মাসের বকেয়া বা এরিয়া সমন্বয় করুন — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`}
            </p>
          </div>
          <div
            role="tablist"
            aria-label={isEn ? 'Recurring and Arrears Sections' : 'স্থায়ী ভাতা ও বকেয়া বিভাগ'}
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'recurring'}
              onClick={() => setSubTab('recurring')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'recurring'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className={`h-3.5 w-3.5 shrink-0 ${subTab === 'recurring' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
              <span>{isEn ? 'Recurring Items' : 'স্থায়ী ভাতা ও কর্তন'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'arrears'}
              onClick={() => setSubTab('arrears')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'arrears'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarClock className={`h-3.5 w-3.5 shrink-0 ${subTab === 'arrears' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
              <span>{isEn ? 'Salary Arrears' : 'বেতন বকেয়া'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 no-print">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Active Recurring Allowances' : 'সক্রিয় স্থায়ী ভাতা'}
          </div>
          <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-emerald-700">
            +{formatBDT(summary.activeAllowancesValue, settings.currency)}
          </div>
          <div className="mt-1 font-mono-num text-xs text-slate-500">
            {summary.activeAllowancesCount} {isEn ? 'active rules' : 'টি সক্রিয় নিয়ম'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Active Recurring Deductions' : 'সক্রিয় স্থায়ী কর্তন'}
          </div>
          <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-rose-700">
            -{formatBDT(summary.activeDeductionsValue, settings.currency)}
          </div>
          <div className="mt-1 font-mono-num text-xs text-slate-500">
            {summary.activeDeductionsCount} {isEn ? 'active rules' : 'টি সক্রিয় নিয়ম'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Pending Arrears' : 'অমীমাংসিত বকেয়া (Pending)'}
          </div>
          <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-amber-700">
            {formatBDT(summary.pendingArrearsAmount, settings.currency)}
          </div>
          <div className="mt-1 font-mono-num text-xs text-slate-500">
            {summary.pendingArrearsCount} {isEn ? 'pending entries' : 'টি বকেয়া এন্ট্রি'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">
            {isEn ? 'Targeted This Month' : 'চলতি মাসে প্রযোজ্য এরিয়া'}
          </div>
          <div className="font-mono-num tabular-nums mt-1 text-xl font-bold text-slate-900">
            {formatBDT(summary.monthArrearsAmount, settings.currency)}
          </div>
          <div className="mt-1 font-mono-num text-xs text-slate-500">
            {summary.monthArrearsCount} {isEn ? 'entries in month' : 'টি এন্ট্রি'}
          </div>
        </div>
      </div>

      <PayrollCompliancePanel
        activeTab={subTab}
        settings={settings}
        monthConfig={monthConfig}
        employees={employees}
        salaryRows={salaryRows}
        recurringItems={recurringItems}
        salaryArrears={salaryArrears}
        pfLedger={pfLedger}
        tdsChallans={tdsChallans}
        settlements={settlements}
        canManage={canManagePayroll}
        canManageTdsChallans={canManagePayroll}
        initialSearch={deepLink?.tab === 'adjustments' ? deepLink.employeeId : undefined}
        deepLinkNonce={deepLink?.tab === 'adjustments' ? deepLink.nonce : undefined}
        onRefresh={onRefresh}
        onOpenEmployeeProfile={onOpenEmployeeProfile}
      />
    </div>
  );
}
