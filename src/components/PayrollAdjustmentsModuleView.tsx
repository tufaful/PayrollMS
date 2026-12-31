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
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 self-start">
            <button
              type="button"
              onClick={() => setSubTab('recurring')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'recurring'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>{isEn ? 'Recurring Items' : 'স্থায়ী ভাতা ও কর্তন'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('arrears')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'arrears'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <CalendarClock className="h-3.5 w-3.5 shrink-0" />
              <span>{isEn ? 'Salary Arrears' : 'বেতন বকেয়া (Arrears)'}</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 border-t border-slate-100 pt-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5">
            <div className="text-xs text-emerald-800">
              {isEn ? 'Active Recurring Allowances' : 'সক্রিয় স্থায়ী ভাতা'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-lg font-bold text-emerald-900">
              +{formatBDT(summary.activeAllowancesValue, settings.currency)}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-emerald-700">
              {summary.activeAllowancesCount} {isEn ? 'active rules' : 'টি সক্রিয় নিয়ম'}
            </div>
          </div>

          <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3.5">
            <div className="text-xs text-rose-800">
              {isEn ? 'Active Recurring Deductions' : 'সক্রিয় স্থায়ী কর্তন'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-lg font-bold text-rose-900">
              -{formatBDT(summary.activeDeductionsValue, settings.currency)}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-rose-700">
              {summary.activeDeductionsCount} {isEn ? 'active rules' : 'টি সক্রিয় নিয়ম'}
            </div>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5">
            <div className="text-xs text-amber-800">
              {isEn ? 'Pending Arrears' : 'অমীমাংসিত বকেয়া (Pending)'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-lg font-bold text-amber-900">
              {formatBDT(summary.pendingArrearsAmount, settings.currency)}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-amber-700">
              {summary.pendingArrearsCount} {isEn ? 'pending entries' : 'টি বকেয়া এন্ট্রি'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-xs text-slate-600">
              {isEn ? 'Targeted This Month' : 'চলতি মাসে প্রযোজ্য এরিয়া'}
            </div>
            <div className="font-mono-num tabular-nums mt-1 text-lg font-bold text-slate-900">
              {formatBDT(summary.monthArrearsAmount, settings.currency)}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
              {summary.monthArrearsCount} {isEn ? 'entries in month' : 'টি এন্ট্রি'}
            </div>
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
