import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Gift,
  Lock,
  Receipt,
  UserCheck,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import {formatBDT, formatHours, formatMonthLabel} from '../../shared/formatters';
import {
  getMonthCalendarStats,
  round2,
  type AppSettings,
  type AuthUser,
  type MonthConfig,
  type UserRole,
} from '../../shared/payrollEngine';
import {canAccessNavTab} from '../../utils/authClient';
import {type DashboardMonthlyDeptRow, type NavTab} from './dashboardTypes';

interface DashboardMonthlySectionProps {
  settings: AppSettings;
  monthConfig: MonthConfig;
  isEn: boolean;
  effectiveUser: AuthUser | UserRole;
  calStats: ReturnType<typeof getMonthCalendarStats>;
  activeCount: number;
  inactiveCount: number;
  totalEmpCount: number;
  totalGrossSalary: number;
  totalPresentDays: number;
  totalAbsentDays: number;
  workersWithPresence: number;
  workersWithAbsences: number;
  monthlyOtHours: number;
  monthlyRegularOtHours: number;
  monthlyHolidayOtHours: number;
  totalOtAmount: number;
  totalBonus: number;
  totalDeduction: number;
  totalNetPayable: number;
  monthlyDeptRows: DashboardMonthlyDeptRow[];
  onNavigate: (tab: NavTab) => void;
}

export default function DashboardMonthlySection({
  settings,
  monthConfig,
  isEn,
  effectiveUser,
  calStats,
  activeCount,
  inactiveCount,
  totalEmpCount,
  totalGrossSalary,
  totalPresentDays,
  totalAbsentDays,
  workersWithPresence,
  workersWithAbsences,
  monthlyOtHours,
  monthlyRegularOtHours,
  monthlyHolidayOtHours,
  totalOtAmount,
  totalBonus,
  totalDeduction,
  totalNetPayable,
  monthlyDeptRows,
  onNavigate,
}: DashboardMonthlySectionProps) {
  const workflowItems = [
    {
      title: isEn ? 'Worker Management' : 'শ্রমিক তথ্য হালনাগাদ',
      desc: isEn
        ? 'Add new workers or update basic salaries'
        : 'নতুন শ্রমিক যোগ বা মূল বেতন পরিবর্তন করুন',
      tab: 'employees' as NavTab,
    },
    {
      title: isEn ? 'Holidays & Policy Settings' : 'মাসিক ছুটি ও নিয়ম সেটিংস',
      desc: isEn
        ? 'Configure weekly holidays, OT rates & deduction rules'
        : 'সেটিংস থেকে সাপ্তাহিক ছুটি, OT হার ও কর্তন নিয়ম ঠিক করুন',
      tab: 'settings' as NavTab,
    },
    {
      title: isEn ? 'Shifts & Duty Roster' : 'শিফট ও ডিউটি রোস্টার',
      desc: isEn
        ? 'Assign monthly duty rosters, night shifts & shift rules'
        : 'মাসিক ডিউটি রোস্টার, নাইট শিফট ও শিফটের সময়সূচি সাজান',
      tab: 'roster' as NavTab,
    },
    {
      title: isEn ? 'Daily Attendance Calendar' : 'দৈনিক হাজিরা ক্যালেন্ডার',
      desc: isEn
        ? 'Record present, absent, half-day & daily OT'
        : 'উপস্থিতি, অনুপস্থিতি, হাফ-ডে ও দৈনিক OT দিন',
      tab: 'attendance' as NavTab,
    },
    {
      title: isEn ? 'Leave Requests & Balances' : 'ছুটি ব্যবস্থাপনা ও ব্যালেন্স',
      desc: isEn
        ? 'Approve annual, casual, sick & half-day leave requests'
        : 'বার্ষিক, নৈমিত্তিক, অসুস্থতা ও হাফ-ডে ছুটি অনুমোদন করুন',
      tab: 'leaves' as NavTab,
    },
    {
      title: isEn ? 'Advances & Loan EMI Recovery' : 'অগ্রিম বেতন ও লোন কিস্তি',
      desc: isEn
        ? 'Disburse advances/loans and post monthly EMI deductions'
        : 'অগ্রিম বা লোন প্রদান এবং মাসিক কিস্তি সমন্বয় করুন',
      tab: 'loans' as NavTab,
    },
    {
      title: isEn ? 'Overtime & Bonus Adjustments' : 'ওভারটাইম ও বোনাস সমন্বয়',
      desc: isEn
        ? 'Add Regular/Holiday OT and 5 types of bonuses'
        : 'Regular/Holiday OT ও ৫ ধরনের বোনাস যুক্ত করুন',
      tab: 'bonus' as NavTab,
    },
    {
      title: isEn ? 'Salary Increments & Promotions' : 'বেতন বৃদ্ধি ও পদোন্নতি',
      desc: isEn
        ? 'Schedule or apply salary increments, grades & transfers'
        : 'ইনক্রিমেন্ট, পদোন্নতি ও গ্রেড পরিবর্তন রেকর্ড করুন',
      tab: 'increments' as NavTab,
    },
    {
      title: isEn ? 'Recurring Allowances & Arrears' : 'স্থায়ী ভাতা ও বকেয়া বেতন',
      desc: isEn
        ? 'Manage ongoing allowances/deductions and backdated arrears'
        : 'মাসিক স্থায়ী ভাতা/কর্তন এবং বকেয়া বেতন সমন্বয় করুন',
      tab: 'adjustments' as NavTab,
    },
    {
      title: isEn ? 'Salary Sheet & Payslips' : 'স্যালারি শিট ও পে-স্লিপ',
      desc: isEn ? 'Print and export in Excel, CSV or PDF' : 'Excel, CSV বা PDF আকারে প্রিন্ট ও এক্সপোর্ট করুন',
      tab: 'salary-sheet' as NavTab,
    },
    {
      title: isEn ? 'Salary Disbursement (Bank & MFS)' : 'বেতন পরিশোধ ও ব্যাংক তালিকা',
      desc: isEn
        ? 'Confirm payouts, generate bank advice & track due balances'
        : 'বেতন পরিশোধ নিশ্চিত করুন, ব্যাংক অ্যাডভাইস তৈরি ও বকেয়া ট্র্যাক করুন',
      tab: 'disbursement' as NavTab,
    },
    {
      title: isEn ? 'Provident Fund & Income Tax (TDS)' : 'প্রভিডেন্ট ফান্ড ও আয়কর (TDS)',
      desc: isEn
        ? 'Post PF ledger, profit share, TDS challans & tax certificates'
        : 'PF লেজার, মুনাফা বণ্টন, TDS চালান ও বাৎসরিক কর সনদ দেখুন',
      tab: 'pf-tax' as NavTab,
    },
    {
      title: isEn ? 'Full & Final Settlement' : 'চূড়ান্ত হিসাব (F&F)',
      desc: isEn
        ? 'Calculate exit dues, leave encashment & loan recovery'
        : 'চাকরি ছাড়ার পর বকেয়া, ছুটি ও লোন সমন্বয় করে চূড়ান্ত বিল তৈরি করুন',
      tab: 'settlements' as NavTab,
    },
  ].filter((item) => canAccessNavTab(effectiveUser, item.tab));

  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

  return (
    <>
      {/* Monthly Focal Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
              <span>{settings.factoryName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {monthConfig.isLocked
                  ? isEn
                    ? 'Payroll Finalized & Locked'
                    : 'হিসাব চূড়ান্ত ও লক করা (Locked)'
                  : isEn
                    ? 'Active Payroll Month (Editable)'
                    : 'চলমান বেতন মাস (Editable)'}
              </span>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)} —{' '}
              {isEn ? 'Monthly Salary Summary' : 'মাসিক বেতন সারসংক্ষেপ'}
            </h2>
            <p className="text-sm text-slate-600">
              {isEn ? 'Total Calendar Days: ' : 'মোট ক্যালেন্ডার দিন: '}
              <span className="font-mono-num font-semibold text-slate-900">
                {calStats.totalCalendarDays}
              </span>{' '}
              {isEn ? 'days' : 'দিন'}
              <span className="mx-2 text-slate-300">|</span>
              {isEn ? 'Weekly Holidays (Paid): ' : 'সাপ্তাহিক ছুটি (সবেতন): '}
              <span className="font-mono-num font-semibold text-slate-900">
                {calStats.weeklyHolidayCount}
              </span>{' '}
              {isEn ? 'days' : 'দিন'}
              <span className="mx-2 text-slate-300">|</span>
              {isEn ? 'Working Days: ' : 'কর্মদিবস: '}
              <span className="font-mono-num font-semibold text-slate-900">
                {calStats.workingDays}
              </span>{' '}
              {isEn ? 'days' : 'দিন'}
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end">
            <div className="text-left lg:text-right">
              <div className="text-xs font-medium text-slate-500">
                {isEn ? 'Total Net Payable Salary' : 'মোট বেতন প্রদানযোগ্য টাকা (Net Payable)'}
              </div>
              <div className="font-mono-num mt-0.5 text-3xl font-bold tracking-tight text-teal-700">
                {formatBDT(totalNetPayable, settings.currency)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {canAccessNavTab(effectiveUser, 'salary-sheet') && (
                <button
                  type="button"
                  onClick={() => onNavigate('salary-sheet')}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  {isEn ? 'View Salary Sheet' : 'বেতন শিট দেখুন'}
                </button>
              )}
              {canAccessNavTab(effectiveUser, 'salary-slip') && (
                <button
                  type="button"
                  onClick={() => onNavigate('salary-slip')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Receipt className="h-4 w-4" />
                  {isEn ? 'Salary Slip' : 'স্যালারি স্লিপ'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Primary Monthly KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Total Workers' : 'মোট শ্রমিক সংখ্যা'}</span>
            <Users className="h-4 w-4 text-teal-700" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
            {activeCount} {isEn ? 'workers' : 'জন'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn
              ? `Active: ${activeCount} · Inactive: ${inactiveCount} (Total ${totalEmpCount})`
              : `সক্রিয়: ${activeCount} · নিষ্ক্রিয়: ${inactiveCount} (মোট ${totalEmpCount})`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Total Gross Salary' : 'মোট মাসিক বেতন (Gross)'}</span>
            <Wallet className="h-4 w-4 text-slate-600" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
            {formatBDT(totalGrossSalary, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? 'Includes Basic & All Allowances' : 'মূল বেতন ও সব নির্ধারিত ভাতাসহ'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Present Workers' : 'মোট উপস্থিত শ্রমিক'}</span>
            <UserCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-emerald-700">
            {workersWithPresence} {isEn ? 'workers' : 'জন'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? 'Total Present Mandays: ' : 'মোট উপস্থিত শ্রমদিবস: '}
            <span className="font-mono-num font-medium text-slate-700">
              {formatHours(totalPresentDays)}
            </span>{' '}
            {isEn ? 'days' : 'দিন'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Absent Workers' : 'মোট অনুপস্থিত শ্রমিক'}</span>
            <UserX className="h-4 w-4 text-rose-600" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-rose-700">
            {workersWithAbsences} {isEn ? 'workers' : 'জন'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? 'Total Absent Days (incl. half-day): ' : 'মোট অনুপস্থিত দিন (অর্ধদিবসসহ): '}
            <span className="font-mono-num font-medium text-slate-700">
              {formatHours(totalAbsentDays)}
            </span>{' '}
            {isEn ? 'days' : 'দিন'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Total Overtime Hours' : 'মোট ওভারটাইম ঘণ্টা'}</span>
            <Clock className="h-4 w-4 text-sky-700" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
            {formatHours(monthlyOtHours)} {isEn ? 'hrs' : 'ঘণ্টা'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn
              ? `Regular: ${formatHours(monthlyRegularOtHours)} hrs · Holiday: ${formatHours(monthlyHolidayOtHours)} hrs`
              : `সাধারণ: ${formatHours(monthlyRegularOtHours)} ঘ. · ছুটির দিন: ${formatHours(monthlyHolidayOtHours)} ঘ.`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Total Overtime Amount' : 'মোট ওভারটাইম টাকা'}</span>
            <Clock className="h-4 w-4 text-teal-700" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
            {formatBDT(totalOtAmount, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn ? 'Combined Regular + Holiday OT' : 'Regular + Holiday OT সম্মিলিত'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Total Bonus & Allowance' : 'মোট বোনাস ও ভাতা'}</span>
            <Gift className="h-4 w-4 text-amber-600" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-slate-900">
            {formatBDT(totalBonus, settings.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isEn
              ? 'Attendance, Festival, Production & Night Allowance'
              : 'হাজিরা, উৎসব, প্রোডাকশন ও নাইট ভাতা'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{isEn ? 'Selected Month & Year' : 'নির্বাচিত মাস ও বছর'}</span>
            <Calendar className="h-4 w-4 text-slate-600" />
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900">
            {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
            {monthConfig.isLocked ? (
              <>
                <Lock className="h-3.5 w-3.5 text-amber-600" />
                <span>
                  {isEn
                    ? `Locked · Deduction: ${formatBDT(totalDeduction, settings.currency)}`
                    : `লক করা · কর্তন: ${formatBDT(totalDeduction, settings.currency)}`}
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span>
                  {isEn
                    ? `Active · Total Deduction: ${formatBDT(totalDeduction, settings.currency)}`
                    : `সক্রিয় · মোট কর্তন: ${formatBDT(totalDeduction, settings.currency)}`}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Department-wise Summary & Quick Workflow */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {isEn ? 'Department-wise Salary Summary' : 'ডিপার্টমেন্ট ভিত্তিক বেতন সারাংশ'}
              </h3>
              <p className="text-xs text-slate-500">
                {isEn
                  ? 'Monthly expense breakdown by section and department'
                  : 'প্রতিটি সেকশন ও ডিপার্টমেন্টের মাসিক ব্যয়ের হিসাব'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap cursor-pointer"
            >
              {isEn ? 'Detailed Reports' : 'বিস্তারিত রিপোর্ট'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {monthlyDeptRows.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-500">
                {isEn ? 'No active workers found.' : 'কোনো সক্রিয় শ্রমিক পাওয়া যায়নি।'}
              </p>
              {canAccessNavTab(effectiveUser, 'employees') && (
                <button
                  type="button"
                  onClick={() => onNavigate('employees')}
                  className="mt-3 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 cursor-pointer"
                >
                  {isEn ? 'Add First Worker' : 'প্রথম শ্রমিক যোগ করুন'}
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{isEn ? 'Department' : 'ডিপার্টমেন্ট'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'Workers' : 'শ্রমিক'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'Gross Salary' : 'মোট বেতন'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'OT Hours' : 'OT ঘণ্টা'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'OT Amount' : 'OT টাকা'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'Bonus' : 'বোনাস'}</th>
                    <th className="px-4 py-3 text-right">{isEn ? 'Net Payable' : 'নিট প্রদেয়'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyDeptRows.map((d) => {
                    const sharePct =
                      totalNetPayable > 0 ? round2((d.net / totalNetPayable) * 100) : 0;
                    return (
                      <tr key={d.department} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <div>{d.department}</div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-teal-600"
                                style={{width: `${Math.min(100, sharePct)}%`}}
                              />
                            </div>
                            <span className="font-mono-num text-[11px] text-slate-400">
                              {sharePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                          {d.count}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                          {formatBDT(d.gross, settings.currency)}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                          {formatHours(d.otHours)}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                          {formatBDT(d.otAmount, settings.currency)}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right text-slate-700">
                          {formatBDT(d.bonus, settings.currency)}
                        </td>
                        <td className="font-mono-num px-4 py-3 text-right font-semibold text-teal-700">
                          {formatBDT(d.net, settings.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Quick Workflow Panel */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {isEn ? 'Quick Payroll Workflow' : 'দ্রুত বেতন প্রক্রিয়াকরণ'}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn ? 'Complete monthly payroll step by step' : 'ধাপে ধাপে মাসিক পেরোল সম্পন্ন করুন'}
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {workflowItems.map((item, idx) => {
              const stepNum = isEn
                ? String(idx + 1)
                : String(idx + 1).replace(/\d/g, (d) => bnDigits[Number(d)]);
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => onNavigate(item.tab)}
                  className="flex w-full items-center justify-between py-3 text-left hover:bg-slate-50 rounded-lg px-2 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      {stepNum}. {item.title}
                    </div>
                    <div className="text-xs text-slate-500">{item.desc}</div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
