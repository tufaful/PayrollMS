import {Calendar, Lock, LockOpen, LogOut, Menu, RefreshCw, User} from 'lucide-react';
import {BENGALI_MONTHS, ENGLISH_MONTHS} from '../../shared/formatters';
import {type AuthUser, type MonthConfig} from '../../shared/payrollEngine';
import {canAccessNavTab, canAccessSettingsTab} from '../../utils/authClient';
import {type NavTab} from '../DashboardView';
import {type SettingsTab} from '../SettingsView';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
  title: string;
  activeTab: NavTab;
  settingsSubTab: SettingsTab;
  selectedMonth: number;
  onChangeMonth: (month: number) => void;
  selectedYear: number;
  onChangeYear: (year: number) => void;
  monthConfig?: MonthConfig | null;
  currentUser: AuthUser;
  onOpenMonthlySettings: () => void;
  syncStatus: 'synced' | 'syncing' | 'offline';
  lastSyncTime: Date;
  onRefreshSync: () => void;
  lang: 'en' | 'bn';
  langSaving: boolean;
  onToggleLanguage: (nextLang: 'en' | 'bn') => void;
  onOpenAccountModal: () => void;
  roleLabel: string;
  deptScopeText: string;
  onSignOut: () => void;
}

export default function AppHeader({
  onOpenMobileMenu,
  title,
  activeTab,
  settingsSubTab,
  selectedMonth,
  onChangeMonth,
  selectedYear,
  onChangeYear,
  monthConfig,
  currentUser,
  onOpenMonthlySettings,
  syncStatus,
  lastSyncTime,
  onRefreshSync,
  lang,
  langSaving,
  onToggleLanguage,
  onOpenAccountModal,
  roleLabel,
  deptScopeText,
  onSignOut,
}: AppHeaderProps) {
  const isEn = lang === 'en';
  const showMonthControls =
    activeTab !== 'backup' && (activeTab !== 'settings' || settingsSubTab === 'monthly');
  const yearOptions = Array.from(
    new Set([...Array.from({length: 101}, (_, i) => 2000 + i), selectedYear])
  ).sort((a, b) => a - b);
  const canOpenMonthly =
    canAccessNavTab(currentUser, 'settings') && canAccessSettingsTab(currentUser, 'monthly');
  const isMonthLocked = Boolean(monthConfig?.isLocked);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-6 lg:py-3 no-print">
      <div className="flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 lg:hidden"
            aria-label={isEn ? 'Open menu' : 'মেনু খুলুন'}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-bold text-slate-900 truncate sm:text-base lg:text-lg">
              {title}
            </h1>
          </div>
        </div>

        {/* Right Controls: Full desktop bar (lg+) + compact Row 1 controls (< lg) */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Desktop inline Month/Year/Lock/Sync controls */}
          <div className="hidden lg:flex items-center gap-1.5">
            {showMonthControls && (
              <>
                <Calendar className="h-4 w-4 text-slate-400" />
                <select
                  aria-label={isEn ? 'Select month' : 'মাস নির্বাচন'}
                  value={selectedMonth}
                  onChange={(e) => onChangeMonth(Number(e.target.value))}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  {(lang === 'en' ? ENGLISH_MONTHS : BENGALI_MONTHS).map((mName, idx) => (
                    <option key={mName} value={idx + 1}>
                      {mName}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={isEn ? 'Select year' : 'বছর নির্বাচন'}
                  value={selectedYear}
                  onChange={(e) => onChangeYear(Number(e.target.value))}
                  className="font-mono-num rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>

                {monthConfig && (
                  <button
                    type="button"
                    disabled={!canOpenMonthly}
                    onClick={() => {
                      if (!canOpenMonthly) return;
                      onOpenMonthlySettings();
                    }}
                    title={
                      isMonthLocked
                        ? isEn
                          ? 'This month is locked. Click to manage in Monthly Settings.'
                          : 'এই মাসটি লক করা আছে। মাসিক সেটিংসে দেখতে ক্লিক করুন।'
                        : isEn
                          ? 'This month is open for edits. Click to manage lock status.'
                          : 'এই মাসটি সম্পাদনার জন্য খোলা আছে। লক অবস্থা পরিচালনা করতে ক্লিক করুন।'
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isMonthLocked
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-teal-200 bg-teal-50/70 text-teal-800 hover:bg-teal-100/70'
                    } ${canOpenMonthly ? 'cursor-pointer' : 'cursor-default opacity-90'}`}
                  >
                    {isMonthLocked ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <LockOpen className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {isMonthLocked
                        ? isEn
                          ? 'Locked'
                          : 'লকড'
                        : isEn
                          ? 'Open'
                          : 'খোলা'}
                    </span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={onRefreshSync}
              disabled={syncStatus === 'syncing'}
              title={
                syncStatus === 'syncing'
                  ? isEn
                    ? 'Syncing...'
                    : 'সিঙ্ক হচ্ছে...'
                  : syncStatus === 'offline'
                    ? isEn
                      ? 'Offline / Reconnecting. Click to retry.'
                      : 'অফলাইন। পুনরায় চেষ্টা করতে ক্লিক করুন।'
                    : isEn
                      ? `Live synced at ${lastSyncTime.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}. Click to refresh.`
                      : `শেষ সিঙ্ক: ${lastSyncTime.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}। রিফ্রেশ করতে ক্লিক করুন।`
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 focus:outline-none transition-colors"
              aria-label={isEn ? 'Sync live data' : 'লাইভ ডাটা সিঙ্ক'}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${
                  syncStatus === 'syncing'
                    ? 'animate-spin text-teal-600'
                    : syncStatus === 'offline'
                      ? 'text-amber-500'
                      : 'text-slate-500'
                }`}
              />
              <span className="hidden xl:inline text-[11px] text-slate-600 tabular-nums">
                {syncStatus === 'syncing'
                  ? isEn
                    ? 'Syncing...'
                    : 'সিঙ্ক...'
                  : syncStatus === 'offline'
                    ? isEn
                      ? 'Offline'
                      : 'অফলাইন'
                    : lastSyncTime.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
              </span>
            </button>
          </div>

          {/* Quick Language Toggle */}
          <div
            role="group"
            aria-label={isEn ? 'Interface language' : 'ভাষা নির্বাচন'}
            className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold shrink-0"
          >
            <button
              type="button"
              disabled={langSaving}
              aria-pressed={lang === 'en'}
              onClick={() => onToggleLanguage('en')}
              className={`min-h-[30px] rounded-md px-2 py-1 leading-none transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                lang === 'en'
                  ? 'bg-white text-teal-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              disabled={langSaving}
              aria-pressed={lang === 'bn'}
              onClick={() => onToggleLanguage('bn')}
              className={`min-h-[30px] rounded-md px-2 py-1 leading-none transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                lang === 'bn'
                  ? 'bg-white text-teal-800 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              বাংলা
            </button>
          </div>

          {currentUser.id > 0 ? (
            <>
              <button
                type="button"
                onClick={onOpenAccountModal}
                title={
                  isEn
                    ? 'Open your account, password, 2FA, and sessions'
                    : 'আপনার অ্যাকাউন্ট, পাসওয়ার্ড, ২এফএ ও সেশন খুলুন'
                }
                aria-label={
                  isEn
                    ? 'Open your account and security settings'
                    : 'আপনার অ্যাকাউন্ট ও নিরাপত্তা সেটিংস খুলুন'
                }
                className="hidden lg:inline-flex items-center gap-2 border-l border-slate-200 pl-3 pr-2 py-1 rounded-r-lg text-xs text-slate-600 whitespace-nowrap hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <User className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                <span className="font-semibold text-slate-800 max-w-[140px] truncate">
                  {currentUser.displayName}
                </span>
                <span aria-hidden="true">·</span>
                <span>{roleLabel}</span>
                {deptScopeText && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500">{deptScopeText}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onOpenAccountModal}
                title={
                  isEn
                    ? `${currentUser.displayName} — Account & Security`
                    : `${currentUser.displayName} — অ্যাকাউন্ট ও নিরাপত্তা`
                }
                aria-label={
                  isEn
                    ? 'Open your account and security settings'
                    : 'আপনার অ্যাকাউন্ট ও নিরাপত্তা সেটিংস খুলুন'
                }
                className="inline-flex h-9 w-9 sm:w-auto lg:hidden items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white sm:px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <User className="h-4 w-4 shrink-0 text-teal-700" />
                <span className="hidden sm:inline max-w-[100px] truncate">
                  {currentUser.displayName}
                </span>
              </button>
            </>
          ) : (
            <div className="hidden lg:flex items-center gap-2 border-l border-slate-200 pl-3 text-xs text-slate-600 whitespace-nowrap">
              <span className="font-semibold text-slate-800 max-w-[140px] truncate">
                {currentUser.displayName}
              </span>
              <span aria-hidden="true">·</span>
              <span>{roleLabel}</span>
              {deptScopeText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500">{deptScopeText}</span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onSignOut}
            aria-label={isEn ? 'Sign Out' : 'লগআউট'}
            className="inline-flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white sm:px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">{isEn ? 'Sign Out' : 'লগআউট'}</span>
          </button>
        </div>
      </div>

      {/* Mobile/Tablet Row 2: Contextual Month / Year / Lock / Live Sync */}
      <div className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2 lg:hidden">
        {showMonthControls ? (
          <>
            <select
              aria-label={isEn ? 'Select month' : 'মাস নির্বাচন'}
              value={selectedMonth}
              onChange={(e) => onChangeMonth(Number(e.target.value))}
              className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-semibold text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
            >
              {(lang === 'en' ? ENGLISH_MONTHS : BENGALI_MONTHS).map((mName, idx) => (
                <option key={mName} value={idx + 1}>
                  {mName}
                </option>
              ))}
            </select>
            <select
              aria-label={isEn ? 'Select year' : 'বছর নির্বাচন'}
              value={selectedYear}
              onChange={(e) => onChangeYear(Number(e.target.value))}
              className="font-mono-num min-h-[38px] w-[88px] shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm font-semibold text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            {monthConfig && (
              <button
                type="button"
                disabled={!canOpenMonthly}
                onClick={() => {
                  if (!canOpenMonthly) return;
                  onOpenMonthlySettings();
                }}
                aria-label={
                  isMonthLocked
                    ? isEn
                      ? 'Locked month settings'
                      : 'লকড মাসের সেটিংস'
                    : isEn
                      ? 'Open month settings'
                      : 'খোলা মাসের সেটিংস'
                }
                className={`inline-flex h-[38px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap ${
                  isMonthLocked
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-teal-200 bg-teal-50/70 text-teal-800'
                }`}
              >
                {isMonthLocked ? (
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <LockOpen className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {isMonthLocked ? (isEn ? 'Locked' : 'লকড') : isEn ? 'Open' : 'খোলা'}
                </span>
              </button>
            )}
          </>
        ) : (
          <span className="flex-1 text-xs text-slate-500 truncate">
            {currentUser.displayName} · {roleLabel}
          </span>
        )}

        <button
          type="button"
          onClick={onRefreshSync}
          disabled={syncStatus === 'syncing'}
          title={
            syncStatus === 'syncing'
              ? isEn
                ? 'Syncing...'
                : 'সিঙ্ক হচ্ছে...'
              : syncStatus === 'offline'
                ? isEn
                  ? 'Offline. Click to retry.'
                  : 'অফলাইন। পুনরায় চেষ্টা করতে ক্লিক করুন।'
                : isEn
                  ? `Last synced at ${lastSyncTime.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}`
                  : `শেষ সিঙ্ক: ${lastSyncTime.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}`
          }
          aria-label={isEn ? 'Sync live data' : 'লাইভ ডাটা সিঙ্ক'}
          className="inline-flex h-[38px] w-[38px] sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 sm:px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${
              syncStatus === 'syncing'
                ? 'animate-spin text-teal-600'
                : syncStatus === 'offline'
                  ? 'text-amber-500'
                  : 'text-slate-500'
            }`}
          />
          <span className="hidden sm:inline tabular-nums">
            {syncStatus === 'syncing'
              ? isEn
                ? 'Syncing...'
                : 'সিঙ্ক...'
              : syncStatus === 'offline'
                ? isEn
                  ? 'Offline'
                  : 'অফলাইন'
                : lastSyncTime.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
          </span>
        </button>
      </div>
    </header>
  );
}
