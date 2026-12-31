import {useEffect, useMemo, useState} from 'react';
import {formatMonthLabel} from '../shared/formatters';
import {
  resolveEmployeePaymentDisplay,
  type AppSettings,
  type CalculatedSalaryRow,
  type CompanyPaymentAccount,
  type EmployeeModuleDeepLink,
  type MonthConfig,
  type PaymentMethodDefinition,
  type RosterEntry,
  type SalaryDisbursement,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import BankDisbursementPanel from './BankDisbursementPanel';
import WorkerFilterBar, {
  buildRosterShiftMap,
  createDefaultWorkerFilters,
  matchesWorkerFilters,
  type ConditionFilterOption,
  type WorkerFilterState,
} from './WorkerFilterBar';

interface DisbursementModuleViewProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  paymentMethods: PaymentMethodDefinition[];
  companyPaymentAccounts: CompanyPaymentAccount[];
  disbursements: SalaryDisbursement[];
  canManage: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void>;
  onNavigateToSettings?: (subTab: 'banking') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function DisbursementModuleView({
  settings,
  monthConfig,
  salaryRows,
  shifts = [],
  rosterEntries = [],
  paymentMethods,
  companyPaymentAccounts,
  disbursements,
  canManage,
  deepLink = null,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
}: DisbursementModuleViewProps) {
  const isEn = settings.language === 'en';
  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'disbursement' || !deepLink.employeeId) return;
    setFilters((prev) => ({...prev, search: deepLink.employeeId}));
  }, [deepLink]);

  const allEmployees = useMemo(() => salaryRows.map((r) => r.employee), [salaryRows]);
  const rosterShiftMap = useMemo(() => buildRosterShiftMap(rosterEntries), [rosterEntries]);

  const conditionOptions: ConditionFilterOption[] = useMemo(
    () => [
      {
        value: 'BANK_ONLY',
        label: isEn ? 'Bank Transfer Staff' : 'ব্যাংক ট্রান্সফার',
      },
      {
        value: 'MFS_ONLY',
        label: isEn ? 'Mobile Wallet (MFS)' : 'মোবাইল ব্যাংকিং (MFS)',
      },
      {
        value: 'CASH_ONLY',
        label: isEn ? 'Cash Payment' : 'ক্যাশ / নগদ',
      },
      {
        value: 'MISSING_ACC',
        label: isEn ? 'Incomplete Account Info' : 'অসম্পূর্ণ অ্যাকাউন্ট তথ্য',
      },
    ],
    [isEn]
  );

  const filteredSalaryRows = useMemo(() => {
    return salaryRows.filter((row) => {
      if (!matchesWorkerFilters(row.employee, filters, rosterShiftMap)) return false;
      if (!filters.conditionFilter || filters.conditionFilter === 'ALL') return true;
      const pay = resolveEmployeePaymentDisplay(row.employee, paymentMethods);
      if (filters.conditionFilter === 'BANK_ONLY') return pay.category === 'bank';
      if (filters.conditionFilter === 'MFS_ONLY') return pay.category === 'mfs';
      if (filters.conditionFilter === 'CASH_ONLY') return pay.category === 'cash';
      if (filters.conditionFilter === 'MISSING_ACC') return !pay.isComplete;
      return true;
    });
  }, [salaryRows, filters, rosterShiftMap, paymentMethods]);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isEn
              ? 'Salary Disbursement & Bank/MFS Payouts'
              : 'বেতন পরিশোধ ও ব্যাংক / MFS ডিসবার্সমেন্ট'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {isEn
              ? `Disburse monthly salaries via Bank, MFS or Cash, issue official Bank Advice letters, and track paid vs due balances — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`
              : `ব্যাংক, বিকাশ/নগদ বা ক্যাশে মাসিক বেতন পরিশোধ করুন, ব্যাংক অ্যাডভাইস লেটার তৈরি করুন এবং পরিশোধিত বনাম বকেয়া হিসাব ট্র্যাক করুন — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`}
          </p>
        </div>

        <WorkerFilterBar
          language={settings.language}
          employees={allEmployees}
          shifts={shifts}
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(createDefaultWorkerFilters())}
          conditionOptions={conditionOptions}
          conditionDefaultLabel={isEn ? 'All Payment Channels' : 'সকল পেমেন্ট মাধ্যম'}
          totalCount={salaryRows.length}
          filteredCount={filteredSalaryRows.length}
          countUnitLabel={isEn ? 'staff' : 'জন'}
        />
      </div>

      <BankDisbursementPanel
        settings={settings}
        monthConfig={monthConfig}
        salaryRows={filteredSalaryRows}
        paymentMethods={paymentMethods}
        companyPaymentAccounts={companyPaymentAccounts}
        disbursements={disbursements}
        canManage={canManage}
        onRefresh={onRefresh}
        onNavigateToSettings={onNavigateToSettings}
        onOpenEmployeeProfile={onOpenEmployeeProfile}
      />
    </div>
  );
}
