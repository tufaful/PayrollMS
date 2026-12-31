import {CalendarRange, Clock, Moon} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {formatBDT, formatMonthLabel, formatShiftTime12h, SHIFT_COLOR_STYLES} from '../shared/formatters';
import type {
  AppSettings,
  AttendanceRecord,
  Department,
  Employee,
  EmployeeModuleDeepLink,
  MonthConfig,
  RosterEntry,
  ShiftDefinition,
} from '../shared/payrollEngine';
import RosterPanel from './RosterPanel';
import SettingsShiftsTab from './SettingsShiftsTab';

type RosterShiftSubTab = 'roster' | 'shifts';

interface RosterShiftModuleViewProps {
  settings: AppSettings;
  employees: Employee[];
  departments: Department[];
  monthConfig: MonthConfig;
  attendance: AttendanceRecord[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  canManageRoster: boolean;
  canManageShifts: boolean;
  deepLink?: EmployeeModuleDeepLink | null;
  onRefresh: () => Promise<void>;
  onNavigateToSettings?: (subTab: 'shifts') => void;
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export default function RosterShiftModuleView({
  settings,
  employees,
  departments,
  monthConfig,
  attendance,
  shifts,
  rosterEntries,
  canManageRoster,
  canManageShifts,
  deepLink = null,
  onRefresh,
  onNavigateToSettings,
  onOpenEmployeeProfile,
}: RosterShiftModuleViewProps) {
  const isEn = settings.language === 'en';
  const [subTab, setSubTab] = useState<RosterShiftSubTab>('roster');

  useEffect(() => {
    if (!deepLink || deepLink.tab !== 'roster') return;
    if (deepLink.subTab === 'shifts') {
      setSubTab('shifts');
    } else {
      setSubTab('roster');
    }
  }, [deepLink]);

  const activeCountByShift = useMemo(() => {
    const map = new Map<number, number>();
    for (const e of employees) {
      if (e.status !== 'Active' || !e.defaultShiftId) continue;
      map.set(e.defaultShiftId, (map.get(e.defaultShiftId) || 0) + 1);
    }
    return map;
  }, [employees]);

  return (
    <div className="space-y-5">
      {/* Header & Single-Line Segmented Switch */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 no-print">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isEn ? 'Shifts & Duty Roster Management' : 'শিফট ও ডিউটি রোস্টার ব্যবস্থাপনা'}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {isEn
                ? `Schedule weekly/monthly employee shift rotations, night-shift allowances, and shift timing rules — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`
                : `কর্মীদের সাপ্তাহিক ও মাসিক শিফট রোটেশন, নাইট শিফট ভাতা এবং শিফট সময়সূচি পরিচালনা করুন — ${formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)}`}
            </p>
          </div>
          <div
            role="tablist"
            aria-label={isEn ? 'Roster and Shift Sections' : 'রোস্টার ও শিফট বিভাগ'}
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'roster'}
              onClick={() => setSubTab('roster')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'roster'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarRange className={`h-3.5 w-3.5 shrink-0 ${subTab === 'roster' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
              <span>{isEn ? 'Duty Roster Calendar' : 'ডিউটি রোস্টার ক্যালেন্ডার'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'shifts'}
              onClick={() => setSubTab('shifts')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                subTab === 'shifts'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className={`h-3.5 w-3.5 shrink-0 ${subTab === 'shifts' ? 'text-teal-700' : 'text-slate-400'}`} aria-hidden="true" />
              <span>
                {canManageShifts
                  ? isEn
                    ? 'Shift Definitions'
                    : 'শিফট সেটিংস ও সময়সূচি'
                  : isEn
                    ? 'Shift Directory'
                    : 'শিফট তালিকা'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {subTab === 'roster' ? (
        <RosterPanel
          settings={settings}
          employees={employees}
          monthConfig={monthConfig}
          shifts={shifts}
          rosterEntries={rosterEntries}
          attendance={attendance}
          readOnly={!canManageRoster}
          initialSearch={deepLink?.tab === 'roster' ? deepLink.employeeId : undefined}
          deepLinkNonce={deepLink?.tab === 'roster' ? deepLink.nonce : undefined}
          onRefresh={onRefresh}
          onNavigateToSettings={(target) => {
            if (target === 'shifts' && canManageShifts) {
              setSubTab('shifts');
            } else {
              onNavigateToSettings?.(target);
            }
          }}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : canManageShifts ? (
        <SettingsShiftsTab
          shifts={shifts}
          employees={employees}
          departments={departments}
          monthConfig={monthConfig}
          settings={settings}
          onRefresh={onRefresh}
          onOpenEmployeeProfile={onOpenEmployeeProfile}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">
              {isEn ? 'Active Shift Definitions (View Only)' : 'সক্রিয় শিফট সময়সূচি (শুধু দেখার অনুমতি)'}
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-left font-semibold">{isEn ? 'Code' : 'কোড'}</th>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-left font-semibold">{isEn ? 'Shift Name' : 'শিফটের নাম'}</th>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-left font-semibold">{isEn ? 'Hours' : 'সময়সূচি'}</th>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-right font-semibold">{isEn ? 'Break' : 'বিরতি'}</th>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-right font-semibold">{isEn ? 'Grace' : 'গ্রেস সময়'}</th>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-left font-semibold">{isEn ? 'Night Allowance' : 'নাইট ভাতা'}</th>
                  <th className="border-b border-slate-200 px-4 py-2.5 text-right font-semibold">{isEn ? 'Assigned Staff' : 'নির্ধারিত কর্মী'}</th>
                </tr>
              </thead>
              <tbody>
                {shifts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      {isEn ? 'No shifts configured yet.' : 'এখনও কোনো শিফট তৈরি করা হয়নি।'}
                    </td>
                  </tr>
                ) : (
                  shifts.map((s) => {
                    const style = SHIFT_COLOR_STYLES[s.colorKey] || SHIFT_COLOR_STYLES.teal;
                    return (
                      <tr key={s.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="px-4 py-2.5">
                          <span className={`inline-flex rounded border px-2 py-0.5 font-mono-num text-[11px] font-bold ${style.cellClass}`}>
                            {s.code}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{s.name}</td>
                        <td className="px-4 py-2.5 font-mono-num text-slate-700">
                          {formatShiftTime12h(s.startTime)} – {formatShiftTime12h(s.endTime)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-slate-600">
                          {s.breakMinutes} {isEn ? 'min' : 'মিনিট'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num text-slate-600">
                          {s.graceMinutes ?? 15} {isEn ? 'min' : 'মিনিট'}
                        </td>
                        <td className="px-4 py-2.5">
                          {s.isNightShift ? (
                            <span className="inline-flex items-center gap-1 text-indigo-700 font-medium">
                              <Moon className="h-3.5 w-3.5" />
                              <span className="font-mono-num">{formatBDT(s.nightAllowanceRate, settings.currency)}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-slate-900">
                          {activeCountByShift.get(s.id) || 0}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
