import {ChevronDown, ChevronRight, X, type LucideIcon} from 'lucide-react';
import {type NavTab} from '../DashboardView';
import {type AuthUser} from '../../shared/payrollEngine';

export interface SidebarNavItem {
  id: NavTab;
  labelBn: string;
  labelEn: string;
  icon: LucideIcon;
}

export interface SidebarNavGroup {
  id: string;
  labelBn: string;
  labelEn: string;
  items: SidebarNavItem[];
}

interface AppSidebarProps {
  mobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
  factoryLogo?: string;
  factoryName?: string;
  navGroups: SidebarNavGroup[];
  expandedNavGroups: Record<string, boolean>;
  onToggleNavGroup: (groupId: string) => void;
  activeTab: NavTab;
  onSelectNav: (tab: NavTab) => void;
  currentUser: AuthUser;
  roleLabel: string;
  deptScopeText: string;
  lang: 'en' | 'bn';
}

export default function AppSidebar({
  mobileMenuOpen,
  onCloseMobileMenu,
  factoryLogo,
  factoryName,
  navGroups,
  expandedNavGroups,
  onToggleNavGroup,
  activeTab,
  onSelectNav,
  currentUser,
  roleLabel,
  deptScopeText,
  lang,
}: AppSidebarProps) {
  const isEn = lang === 'en';

  return (
    <>
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden no-print"
          onClick={onCloseMobileMenu}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 shrink-0 border-r border-slate-200 bg-white transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:z-20 lg:translate-x-0 no-print ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-full flex-col">
          {/* Brand Header */}
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              {factoryLogo ? (
                <img
                  src={factoryLogo}
                  alt={factoryName || 'Company Logo'}
                  className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                />
              ) : null}
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-slate-900 truncate">
                  {factoryName || (isEn ? 'Corporate Payroll' : 'কর্পোরেট পেরোল')}
                </div>
                <div className="text-[11px] font-medium text-slate-500 truncate">
                  {isEn ? 'HR & Payroll System' : 'মানবসম্পদ ও বেতন সিস্টেম'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseMobileMenu}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
              aria-label={isEn ? 'Close menu' : 'মেনু বন্ধ করুন'}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Nav Links — 5 Collapsible Category Groups */}
          <nav
            aria-label={isEn ? 'Main navigation' : 'প্রধান মেনু'}
            className="flex-1 overflow-y-auto px-3 py-3 space-y-2"
          >
            {navGroups.map((group) => {
              const isExpanded = Boolean(expandedNavGroups[group.id]);
              const hasActiveChild = group.items.some((item) => item.id === activeTab);
              const groupListId = `nav-group-${group.id}`;
              return (
                <div key={group.id} className="space-y-0.5">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={groupListId}
                    onClick={() => onToggleNavGroup(group.id)}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-semibold tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                      hasActiveChild
                        ? 'text-teal-800 hover:bg-teal-50/70'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                    }`}
                  >
                    <span className="truncate">
                      {lang === 'en' ? group.labelEn : group.labelBn}
                    </span>
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                    )}
                  </button>
                  {isExpanded && (
                    <div id={groupListId} className="space-y-0.5 pl-1">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const isActive = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => onSelectNav(item.id)}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                              isActive
                                ? 'bg-teal-700 text-white'
                                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                isActive ? 'text-white' : 'text-slate-500'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="truncate">
                              {lang === 'en' ? item.labelEn : item.labelBn}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Factory Footer Note */}
          <div className="border-t border-slate-200 px-4 py-3 text-xs text-slate-500">
            <div className="font-semibold text-slate-800 truncate">
              {factoryName || (isEn ? 'Corporate HR & Payroll' : 'কর্পোরেট এইচআর ও পেরোল')}
            </div>
            <div className="mt-0.5 text-[11px] truncate">
              {currentUser.displayName} · {roleLabel}
              {deptScopeText ? ` · ${deptScopeText}` : ''}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
