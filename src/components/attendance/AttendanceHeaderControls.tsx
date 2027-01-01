import React from 'react';
import {
  CalendarCheck,
  Clock,
  CalendarRange,
  ClipboardList,
  CalendarDays,
  Printer,
  FileSpreadsheet,
  Download,
} from 'lucide-react';

export type AttendanceSubTab = 'attendance' | 'time-sheet' | 'roster' | 'list';

interface AttendanceHeaderControlsProps {
  activeSubTab: AttendanceSubTab;
  setActiveSubTab: (tab: AttendanceSubTab) => void;
  isEn: boolean;
  monthLabel: string;
  onOpenRoster?: () => void;
  onOpenLeaves?: () => void;
  onPrintSheet: () => void;
  onExportExcel: () => void;
  onExportCsv: () => void;
  rangeLoading: boolean;
  employeeCount: number;
}

export const AttendanceHeaderControls: React.FC<AttendanceHeaderControlsProps> = ({
  activeSubTab,
  setActiveSubTab,
  isEn,
  monthLabel,
  onOpenRoster,
  onOpenLeaves,
  onPrintSheet,
  onExportExcel,
  onExportCsv,
  rangeLoading,
  employeeCount,
}) => {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between no-print">
      <div
        role="tablist"
        aria-label={isEn ? 'Attendance Views' : 'হাজিরা ভিউ'}
        className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:items-center sm:overflow-x-auto w-full lg:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'attendance'}
          onClick={() => setActiveSubTab('attendance')}
          className={`inline-flex min-w-0 min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
            activeSubTab === 'attendance'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <CalendarCheck
            className={`h-3.5 w-3.5 shrink-0 ${activeSubTab === 'attendance' ? 'text-teal-700' : 'text-slate-400'}`}
            aria-hidden="true"
          />
          <span className="truncate sm:hidden">{isEn ? 'Attendance' : 'হাজিরা'}</span>
          <span className="hidden sm:inline">{isEn ? 'Daily Attendance' : 'দৈনিক হাজিরা'}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'time-sheet'}
          onClick={() => setActiveSubTab('time-sheet')}
          className={`inline-flex min-w-0 min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
            activeSubTab === 'time-sheet'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Clock
            className={`h-3.5 w-3.5 shrink-0 ${activeSubTab === 'time-sheet' ? 'text-teal-700' : 'text-slate-400'}`}
            aria-hidden="true"
          />
          <span className="truncate sm:hidden">{isEn ? 'In-Out' : 'ইন-আউট'}</span>
          <span className="hidden sm:inline">{isEn ? 'In-Out Sheet' : 'ইন-আউট শীট'}</span>
        </button>
        {!onOpenRoster && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'roster'}
            onClick={() => setActiveSubTab('roster')}
            className={`inline-flex min-w-0 min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
              activeSubTab === 'roster'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarRange
              className={`h-3.5 w-3.5 shrink-0 ${activeSubTab === 'roster' ? 'text-teal-700' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span className="truncate sm:hidden">{isEn ? 'Roster' : 'রোস্টার'}</span>
            <span className="hidden sm:inline">{isEn ? 'Roster Chart' : 'রোস্টার চার্ট'}</span>
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'list'}
          onClick={() => setActiveSubTab('list')}
          className={`inline-flex min-w-0 min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
            activeSubTab === 'list'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ClipboardList
            className={`h-3.5 w-3.5 shrink-0 ${activeSubTab === 'list' ? 'text-teal-700' : 'text-slate-400'}`}
            aria-hidden="true"
          />
          <span className="truncate sm:hidden">{isEn ? 'Staff List' : 'হাজিরা লিস্ট'}</span>
          <span className="hidden sm:inline">{isEn ? 'Staff Attendance List' : 'কর্মী হাজিরা লিস্ট'}</span>
        </button>
      </div>

      <div className="w-full lg:w-auto flex flex-wrap items-center justify-between lg:justify-end gap-2">
        {onOpenRoster && (
          <button
            type="button"
            onClick={onOpenRoster}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            title={isEn ? 'Open Shifts & Duty Roster module' : 'শিফট ও ডিউটি রোস্টার মডিউলে যান'}
          >
            <CalendarRange className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>{isEn ? 'Roster' : 'রোস্টার'}</span>
          </button>
        )}
        {onOpenLeaves && (
          <button
            type="button"
            onClick={onOpenLeaves}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
            title={isEn ? 'Open Leave Management & Approvals' : 'ছুটির আবেদন ও ব্যালেন্স মডিউলে যান'}
          >
            <CalendarDays className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            <span>{isEn ? 'Leaves' : 'ছুটির আবেদন'}</span>
          </button>
        )}
        {activeSubTab === 'attendance' ? (
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:items-center">
            <button
              type="button"
              onClick={onPrintSheet}
              disabled={rangeLoading || employeeCount === 0}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              title={
                isEn
                  ? 'Print or save PDF of detailed attendance, IN-OUT time & OT sheet'
                  : 'বিস্তারিত হাজিরা, ইন-আউট টাইম ও OT শিট প্রিন্ট বা PDF সেভ করুন'
              }
            >
              <Printer className="h-3.5 w-3.5 text-slate-600 shrink-0" />
              <span>{isEn ? 'Print / PDF' : 'প্রিন্ট / PDF'}</span>
            </button>
            <button
              type="button"
              onClick={onExportExcel}
              disabled={rangeLoading || employeeCount === 0}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              title={
                isEn
                  ? 'Download Excel file with attendance matrix and detailed IN-OUT/OT'
                  : 'হাজিরা ম্যাট্রিক্স ও বিস্তারিত ইন-আউট/OT সহ Excel ফাইল ডাউনলোড করুন'
              }
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-700 shrink-0" aria-hidden="true" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              disabled={rangeLoading || employeeCount === 0}
              className="col-span-2 sm:col-span-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40"
              title={
                isEn
                  ? 'Download CSV file with detailed IN-OUT time & OT'
                  : 'বিস্তারিত ইন-আউট টাইম ও OT সহ CSV ফাইল ডাউনলোড করুন'
              }
            >
              <Download className="h-3.5 w-3.5 text-slate-600 shrink-0" aria-hidden="true" />
              <span>CSV</span>
            </button>
          </div>
        ) : (
          <div className="text-xs text-slate-500">
            {isEn ? 'Month: ' : 'মাস: '}
            <strong className="text-slate-800">{monthLabel}</strong>
          </div>
        )}
      </div>
    </div>
  );
};
