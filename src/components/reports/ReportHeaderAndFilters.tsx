import React from 'react';
import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  Layers,
  Printer,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { STAFF_CATEGORY_LABELS, type StaffCategory } from '../../shared/payrollEngine';
import type { ReportTab } from './reportTypes';

interface ReportHeaderAndFiltersProps {
  isEn: boolean;
  monthLabel: string;
  activeTab: ReportTab;
  setActiveTab: (tab: ReportTab) => void;
  reportGroups: Array<{ key: string; label: string }>;
  flatReportOptions: Array<{ id: ReportTab; label: string; group: string }>;
  exportMenuOpen: boolean;
  setExportMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  exportMenuRef: React.RefObject<HTMLDivElement | null>;
  hasActiveRows: boolean;
  onExcel: () => void;
  onCsv: () => void;
  onMultiSheetExcel: () => void;
  onPrintPdf: () => void;
  showUnifiedFilters: boolean;
  search: string;
  setSearch: (val: string) => void;
  filtersOpen: boolean;
  setFiltersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  activeFilterCount: number;
  categoryFilter: 'ALL' | StaffCategory;
  setCategoryFilter: (val: 'ALL' | StaffCategory) => void;
  deptFilter: string;
  setDeptFilter: (val: string) => void;
  departments: string[];
  hasActiveFilter: boolean;
  onResetFilters: () => void;
  children?: React.ReactNode;
}

export const ReportHeaderAndFilters: React.FC<ReportHeaderAndFiltersProps> = ({
  isEn,
  monthLabel,
  activeTab,
  setActiveTab,
  reportGroups,
  flatReportOptions,
  exportMenuOpen,
  setExportMenuOpen,
  exportMenuRef,
  hasActiveRows,
  onExcel,
  onCsv,
  onMultiSheetExcel,
  onPrintPdf,
  showUnifiedFilters,
  search,
  setSearch,
  filtersOpen,
  setFiltersOpen,
  activeFilterCount,
  categoryFilter,
  setCategoryFilter,
  deptFilter,
  setDeptFilter,
  departments,
  hasActiveFilter,
  onResetFilters,
  children,
}) => {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 no-print">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
          {isEn ? 'Reports & Export' : 'রিপোর্ট ও এক্সপোর্ট'} — {monthLabel}
        </h2>
        <p className="hidden sm:block text-xs text-slate-500">
          {isEn
            ? 'Select any report below to view, export, or print A4 sheets with signatures.'
            : 'যেকোনো রিপোর্ট নির্বাচন করে দেখুন, এক্সপোর্ট করুন অথবা স্বাক্ষরসহ A4 প্রিন্ট করুন।'}
        </p>
      </div>

      {/* Row 1: Single Flat Report Selector + Export Dropdown + Print */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1 sm:max-w-sm">
          <label htmlFor="report-selector" className="sr-only">
            {isEn ? 'Select Report' : 'রিপোর্ট নির্বাচন করুন'}
          </label>
          <select
            id="report-selector"
            value={activeTab}
            onChange={(e) => setActiveTab(e.target.value as ReportTab)}
            className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none cursor-pointer"
          >
            {reportGroups.map((grp) => {
              const items = flatReportOptions.filter((opt) => opt.group === grp.key);
              if (items.length === 0) return null;
              return (
                <optgroup key={grp.key} label={grp.label}>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              onClick={() => setExportMenuOpen((prev) => !prev)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>{isEn ? 'Export' : 'এক্সপোর্ট'}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  exportMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasActiveRows}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onExcel();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {isEn ? 'Excel (.xlsx)' : 'Excel (.xlsx) ডাউনলোড'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isEn ? 'Current active report' : 'বর্তমান নির্বাচিত রিপোর্ট'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasActiveRows}
                  onClick={() => {
                    setExportMenuOpen(false);
                    onCsv();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Download className="h-4 w-4 text-slate-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {isEn ? 'CSV Spreadsheet' : 'CSV ফাইল ডাউনলোড'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isEn ? 'Plain comma-separated table' : 'কমা-সেপারেটেড ডাটা শিট'}
                    </div>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-100" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    onMultiSheetExcel();
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Layers className="h-4 w-4 text-slate-900 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {isEn ? 'All Reports (Multi-Sheet)' : 'সব রিপোর্ট (Multi-Sheet Excel)'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isEn ? 'Combined workbook for the month' : 'একটি Excel ফাইলে সব শিট'}
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onPrintPdf}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-4 w-4 text-slate-600" />
            <span>{isEn ? 'PDF / Print' : 'প্রিন্ট / PDF'}</span>
          </button>
        </div>
      </div>

      {/* Inline Search + Collapsible Filter Drawer */}
      {showUnifiedFilters && (
        <div className="space-y-2.5 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  isEn
                    ? 'Search ID, name, punch card, line or account...'
                    : 'শ্রমিক আইডি, নাম, পাঞ্চ কার্ড, লাইন বা অ্যাকাউন্ট খুঁজুন...'
                }
                className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-8 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={isEn ? 'Clear search' : 'সার্চ মুছুন'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((prev) => !prev)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filtersOpen || activeFilterCount > 0
                  ? 'border-teal-700 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{isEn ? 'Filters' : 'ফিল্টার'}</span>
              {activeFilterCount > 0 && (
                <span className="font-mono-num text-[11px] font-bold">
                  ({activeFilterCount})
                </span>
              )}
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  filtersOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {filtersOpen && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 pt-0.5">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | StaffCategory)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">
                  {isEn
                    ? 'All Categories (Worker/Staff/Officer)'
                    : 'সকল বিভাগ (শ্রমিক/কর্মচারী/কর্মকর্তা)'}
                </option>
                <option value="worker">
                  {isEn ? STAFF_CATEGORY_LABELS.worker.enFull : 'শ্রমিক বিভাগ (তফসিল ‘ক’)'}
                </option>
                <option value="staff">
                  {isEn ? STAFF_CATEGORY_LABELS.staff.enFull : 'কর্মচারী বিভাগ (তফসিল ‘খ’)'}
                </option>
                <option value="officer">
                  {isEn ? STAFF_CATEGORY_LABELS.officer.enFull : 'কর্মকর্তা বিভাগ (Officer)'}
                </option>
              </select>

              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm text-slate-700 focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All Departments' : 'সকল ডিপার্টমেন্ট'}</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              {hasActiveFilter && (
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    {isEn ? 'Reset Filters' : 'ফিল্টার রিসেট করুন'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {children}
    </div>
  );
};
