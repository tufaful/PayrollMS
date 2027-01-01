import {useCallback, useEffect, useMemo, useState} from 'react';
import {formatMonthLabel} from '../shared/formatters';
import {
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
import BankDisbursementPanel, {type DisbursementServerMeta} from './BankDisbursementPanel';
import WorkerFilterBar, {
  createDefaultWorkerFilters,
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
  revision?: number;
  onRefresh: () => Promise<void>;
  onNavigateToSettings?: (subTab: 'banking') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function DisbursementModuleView({
  settings,
  monthConfig,
  salaryRows,
  shifts = [],
  rosterEntries: _rosterEntries = [],
  paymentMethods,
  companyPaymentAccounts,
  disbursements,
  canManage,
  deepLink = null,
  revision = 0,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
}: DisbursementModuleViewProps) {
  const isEn = settings.language === 'en';
  const [filters, setFilters] = useState<WorkerFilterState>(() => createDefaultWorkerFilters());
  const [serverMeta, setServerMeta] = useState<DisbursementServerMeta>({
    workerFilteredTotal: salaryRows.length,
    overallTotal: salaryRows.length,
    departments: [],
    sections: [],
    designations: [],
  });

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'disbursement' || !deepLink.employeeId) return;
    setFilters((prev) => ({...prev, search: deepLink.employeeId}));
  }, [deepLink]);

  const allEmployees = useMemo(() => salaryRows.map((r) => r.employee), [salaryRows]);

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

  const handleServerMetaChange = useCallback((meta: DisbursementServerMeta) => {
    setServerMeta(meta);
  }, []);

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
          departmentsList={serverMeta.departments}
          sectionsList={serverMeta.sections}
          designationsList={serverMeta.designations}
          shifts={shifts}
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(createDefaultWorkerFilters())}
          conditionOptions={conditionOptions}
          conditionDefaultLabel={isEn ? 'All Payment Channels' : 'সকল পেমেন্ট মাধ্যম'}
          totalCount={serverMeta.overallTotal}
          filteredCount={serverMeta.workerFilteredTotal}
          countUnitLabel={isEn ? 'staff' : 'জন'}
        />
      </div>

      <BankDisbursementPanel
        settings={settings}
        monthConfig={monthConfig}
        salaryRows={salaryRows}
        paymentMethods={paymentMethods}
        companyPaymentAccounts={companyPaymentAccounts}
        disbursements={disbursements}
        canManage={canManage}
        serverMode={true}
        workerFilters={filters}
        revision={revision}
        onServerMetaChange={handleServerMetaChange}
        onRefresh={onRefresh}
        onNavigateToSettings={onNavigateToSettings}
        onOpenEmployeeProfile={onOpenEmployeeProfile}
      />
    </div>
  );
}
