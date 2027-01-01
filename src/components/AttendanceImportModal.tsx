import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {useMemo, useRef, useState, type ChangeEvent} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {
  readSpreadsheetWorkbook,
  type ParsedSpreadsheetWorkbook,
} from '../utils/spreadsheet';
import {apiFetch} from '../utils/authClient';
import {formatHours, formatMonthLabel} from '../shared/formatters';
import {
  getMonthCalendarStats,
  type AppSettings,
  type AttendanceRecord,
  type Employee,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';
import {
  autoDetectColumnMapping,
  detectBestHeaderRow,
  detectImportFormat,
  generateUniversalAttendanceTemplateXlsx,
  parseUniversalAttendanceRows,
  type ImportConflictMode,
  type UniversalColumnMapping,
  type UniversalImportFormat,
} from '../utils/attendanceImportUtils';

interface AttendanceImportModalProps {
  open: boolean;
  settings: AppSettings;
  monthConfig: MonthConfig;
  employees: Employee[];
  visibleEmployees: Employee[];
  attendance: AttendanceRecord[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
  lockedMonthSet: Set<string>;
  isRangeMode: boolean;
  onClose: () => void;
  onSuccess: (summary: {updatedCount: number; skippedCount: number}) => Promise<void>;
}

const FORMAT_LABELS_BN: Record<UniversalImportFormat, string> = {
  row_per_day: 'Row-per-Day (দৈনিক সারি)',
  monthly_matrix: 'Monthly Matrix (মাসিক ম্যাট্রিক্স)',
  punch_log: 'Raw Punch Log (পাঞ্চ লগ)',
};

const FORMAT_LABELS_EN: Record<UniversalImportFormat, string> = {
  row_per_day: 'Row-per-Day',
  monthly_matrix: 'Monthly Matrix',
  punch_log: 'Raw Punch Log',
};

export default function AttendanceImportModal({
  open,
  settings,
  monthConfig,
  employees,
  visibleEmployees,
  attendance,
  shifts,
  rosterEntries,
  lockedMonthSet,
  isRangeMode,
  onClose,
  onSuccess,
}: AttendanceImportModalProps) {
  const isEn = settings.language === 'en';
  const formatLabels = isEn ? FORMAT_LABELS_EN : FORMAT_LABELS_BN;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [templateFormat, setTemplateFormat] = useState<UniversalImportFormat>('row_per_day');
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  const [fileName, setFileName] = useState('');
  const [workbookRef, setWorkbookRef] = useState<ParsedSpreadsheetWorkbook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawMatrix, setRawMatrix] = useState<unknown[][]>([]);
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [detectedFormat, setDetectedFormat] = useState<UniversalImportFormat>('row_per_day');
  const [importFormat, setImportFormat] = useState<UniversalImportFormat>('row_per_day');
  const [columnMapping, setColumnMapping] = useState<UniversalColumnMapping>({
    employeeIdCol: -1,
    dateCol: -1,
    statusCol: -1,
    inTimeCol: -1,
    outTimeCol: -1,
    regularOtCol: -1,
    holidayOtCol: -1,
    punchTimeCol: -1,
    punchStateCol: -1,
    matrixDateCols: [],
  });
  const [conflictMode, setConflictMode] = useState<ImportConflictMode>('overwrite');
  const [submitting, setSubmitting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    batch: number;
    totalBatches: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEscapeKey(open && !submitting, onClose);

  const monthStats = useMemo(
    () =>
      getMonthCalendarStats(
        monthConfig.year,
        monthConfig.month,
        monthConfig.weeklyHolidays,
        monthConfig.payableDaysMode,
        monthConfig.customPayableDays
      ),
    [
      monthConfig.year,
      monthConfig.month,
      monthConfig.weeklyHolidays,
      monthConfig.payableDaysMode,
      monthConfig.customPayableDays,
    ]
  );

  const monthLabel = useMemo(
    () => formatMonthLabel(monthConfig.year, monthConfig.month, settings.language),
    [monthConfig.year, monthConfig.month, settings.language]
  );

  const empByLookup = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const emp of employees) {
      map.set(emp.employeeId.toLowerCase().trim(), emp);
      if (emp.punchCardId) {
        map.set(emp.punchCardId.toLowerCase().trim(), emp);
      }
    }
    return map;
  }, [employees]);

  const effectiveLockedSet = useMemo(() => {
    const set = new Set(lockedMonthSet);
    if (monthConfig.isLocked) set.add(monthConfig.monthKey);
    return set;
  }, [lockedMonthSet, monthConfig.isLocked, monthConfig.monthKey]);

  const headers = useMemo(() => {
    if (rawMatrix.length === 0 || !rawMatrix[headerRowIdx]) return [];
    const row = rawMatrix[headerRowIdx];
    return row.map((cell, idx) => {
      const s = String(cell ?? '').trim();
      return s || `Column ${idx + 1}`;
    });
  }, [rawMatrix, headerRowIdx]);

  const parseResult = useMemo(() => {
    if (rawMatrix.length === 0 || headers.length === 0) {
      return {
        rows: [],
        blankSkippedCount: 0,
        duplicateCount: 0,
        unmatchedIds: [],
        lockedMonthsFound: [],
        rawPunchCount: 0,
      };
    }
    return parseUniversalAttendanceRows({
      matrix: rawMatrix,
      headerRowIdx,
      format: importFormat,
      mapping: columnMapping,
      defaultMonthKey: monthConfig.monthKey,
      empByLookup,
      lockedMonthSet: effectiveLockedSet,
      language: settings.language,
    });
  }, [
    rawMatrix,
    headers.length,
    headerRowIdx,
    importFormat,
    columnMapping,
    monthConfig.monthKey,
    empByLookup,
    effectiveLockedSet,
    settings.language,
  ]);

  if (!open) return null;

  const validRows = parseResult.rows.filter((r) => r.isValid && r.matchedEmployee && r.status);
  const invalidRows = parseResult.rows.filter((r) => !r.isValid);

  const loadSheetIntoState = (wb: ParsedSpreadsheetWorkbook, sheetName: string) => {
    const matrix = wb.sheets[sheetName];
    if (!matrix) {
      setRawMatrix([]);
      return;
    }
    if (matrix.length < 2) {
      setRawMatrix([]);
      setErrorMsg(
        isEn
          ? 'The selected sheet does not have enough data (missing header or rows).'
          : 'নির্বাচিত শিটে পর্যাপ্ত ডাটা নেই (হেডার বা সারি অনুপস্থিত)।'
      );
      return;
    }
    const bestHeader = detectBestHeaderRow(matrix, monthConfig.monthKey);
    const hdrRow = (matrix[bestHeader] || []).map((c, idx) => {
      const s = String(c ?? '').trim();
      return s || `Column ${idx + 1}`;
    });
    const autoMap = autoDetectColumnMapping(hdrRow, monthConfig.monthKey);
    const autoFormat = detectImportFormat(hdrRow, autoMap);

    setErrorMsg('');
    setSelectedSheet(sheetName);
    setRawMatrix(matrix);
    setHeaderRowIdx(bestHeader);
    setColumnMapping(autoMap);
    setDetectedFormat(autoFormat);
    setImportFormat(autoFormat);
  };

  const handleHeaderRowChange = (nextIdx: number) => {
    setHeaderRowIdx(nextIdx);
    const hdrRow = (rawMatrix[nextIdx] || []).map((c, idx) => {
      const s = String(c ?? '').trim();
      return s || `Column ${idx + 1}`;
    });
    const autoMap = autoDetectColumnMapping(hdrRow, monthConfig.monthKey);
    const autoFormat = detectImportFormat(hdrRow, autoMap);
    setColumnMapping(autoMap);
    setDetectedFormat(autoFormat);
    setImportFormat(autoFormat);
  };

  const handleDownloadTemplate = async () => {
    if (visibleEmployees.length === 0) {
      setErrorMsg(
        isEn
          ? 'No employees match the current filter. Adjust the filters to download a template.'
          : 'বর্তমান ফিল্টারে কোনো কর্মী নেই। টেমপ্লেট ডাউনলোড করতে ফিল্টার পরিবর্তন করুন।'
      );
      return;
    }
    setErrorMsg('');
    setDownloadingTemplate(true);
    try {
      await generateUniversalAttendanceTemplateXlsx({
        format: templateFormat,
        settings,
        monthConfig,
        filteredEmployees: visibleEmployees,
        attendance,
        shifts,
        rosterEntries,
      });
    } catch {
      setErrorMsg(
        isEn
          ? 'Failed to generate the sample Excel template.'
          : 'নমুনা Excel টেমপ্লেট তৈরি করতে সমস্যা হয়েছে।'
      );
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setErrorMsg(
        isEn ? 'File size must be 50 MB or smaller.' : 'ফাইলের আকার সর্বোচ্চ ৫০ MB হতে পারবে।'
      );
      e.target.value = '';
      return;
    }
    setErrorMsg('');
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const buffer = ev.target?.result;
        if (!(buffer instanceof ArrayBuffer)) {
          throw new Error('Invalid buffer');
        }
        const wb = await readSpreadsheetWorkbook(buffer, file.name);
        if (!wb.sheetNames || wb.sheetNames.length === 0) {
          setErrorMsg(
            isEn ? 'No sheets found in the uploaded file.' : 'ফাইলে কোনো শিট পাওয়া যায়নি।'
          );
          return;
        }
        setWorkbookRef(wb);
        setSheetNames(wb.sheetNames);
        loadSheetIntoState(wb, wb.sheetNames[0]);
      } catch (err) {
        const isLegacyXls = err instanceof Error && err.message === 'LEGACY_XLS_UNSUPPORTED';
        setErrorMsg(
          isLegacyXls
            ? isEn
              ? 'Legacy .xls format is disabled for security. Please re-save as .xlsx or .csv and upload again.'
              : 'নিরাপত্তার জন্য পুরোনো .xls ফরম্যাট বন্ধ রাখা হয়েছে। ফাইলটি .xlsx বা .csv হিসেবে সেভ করে আবার আপলোড করুন।'
            : isEn
              ? 'Could not read the Excel/CSV file. Please upload a valid .xlsx or .csv file.'
              : 'Excel/CSV ফাইলটি পড়া যায়নি। সঠিক .xlsx বা .csv ফাইল আপলোড করুন।'
        );
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const updateMapCol = (field: keyof Omit<UniversalColumnMapping, 'matrixDateCols'>, value: number) => {
    setColumnMapping((prev) => ({...prev, [field]: value}));
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0) {
      setErrorMsg(
        isEn
          ? 'No valid entries available to import.'
          : 'ইমপোর্ট করার মতো কোনো বৈধ এন্ট্রি নেই।'
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    const CHUNK_SIZE = 5000;
    const total = validRows.length;
    const totalBatches = Math.ceil(total / CHUNK_SIZE);
    let totalUpdated = 0;
    let totalSkipped = 0;
    try {
      const items = validRows.map((row) => ({
        date: row.date,
        employeeId: row.employeeId,
        status: row.status,
        inTime: row.inTime,
        outTime: row.outTime,
        regularOtHours: row.regularOtHours,
        holidayOtHours: row.holidayOtHours,
      }));

      for (let i = 0; i < totalBatches; i++) {
        const start = i * CHUNK_SIZE;
        const slice = items.slice(start, start + CHUNK_SIZE);
        const isLast = i === totalBatches - 1;
        setImportProgress({
          done: start,
          total,
          batch: i + 1,
          totalBatches,
        });
        const res = await apiFetch('/api/attendance/bulk-cells', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            items: slice,
            conflictMode,
            deferHashRefresh: !isLast,
            ...(isLast && totalBatches > 1
              ? {
                  summaryUpdatedTotal: totalUpdated + slice.length,
                  summarySkippedTotal: totalSkipped,
                }
              : {}),
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          updatedCount?: number;
          skippedCount?: number;
        };
        if (!res.ok) {
          setErrorMsg(
            (data.error ||
              (isEn ? 'Failed to save imported attendance.' : 'হাজিরা ইমপোর্ট সংরক্ষণ ব্যর্থ হয়েছে।')) +
              (totalUpdated > 0
                ? isEn
                  ? ` (Saved ${totalUpdated} earlier rows before batch ${i + 1}/${totalBatches}.)`
                  : ` (ব্যাচ ${i + 1}/${totalBatches}-এর আগে ${totalUpdated}টি সারি সংরক্ষিত হয়েছে।)`
                : '')
          );
          return;
        }
        totalUpdated += data.updatedCount ?? slice.length;
        totalSkipped += data.skippedCount ?? 0;
        setImportProgress({
          done: Math.min(total, start + slice.length),
          total,
          batch: i + 1,
          totalBatches,
        });
      }

      await onSuccess({
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
      });
      setRawMatrix([]);
      setWorkbookRef(null);
      setSheetNames([]);
      setFileName('');
      onClose();
    } catch {
      setErrorMsg(
        isEn ? 'Failed to connect to server.' : 'সার্ভারে সংযোগ করতে সমস্যা হয়েছে।'
      );
    } finally {
      setSubmitting(false);
      setImportProgress(null);
    }
  };

  const headerOptions = headers.map((h, idx) => ({label: `${idx + 1}. ${h}`, idx}));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 overflow-hidden no-print"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {isEn
                ? 'Universal Attendance Import & 1-Month Template'
                : 'সর্বজনীন হাজিরা ইমপোর্ট ও ১-মাসের নমুনা টেমপ্লেট'}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? 'Automatically detects Row-per-Day, Monthly Matrix, and Raw Punch Log formats with custom column mapping.'
                : 'Row-per-Day, Monthly Matrix ও Raw Punch Log — তিনটি স্ট্যান্ডার্ড ফরম্যাটই স্বয়ংক্রিয়ভাবে চিনে কলাম ম্যাপ করে।'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 1-Month Filtered Template Section */}
          <div className="space-y-3 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-900">
                  {isEn ? '1. Download Sample Template (.xlsx)' : '১. নমুনা টেমপ্লেট ডাউনলোড (.xlsx)'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isEn ? 'Period: ' : 'সময়কাল: '}
                  <strong className="text-slate-800">{monthLabel}</strong> (
                  {monthStats.totalCalendarDays}{' '}
                  {isEn ? 'days · 1 full month' : 'দিন · ১ পূর্ণ মাস'})
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isEn ? 'Filtered Employees: ' : 'ফিল্টারকৃত কর্মী: '}
                  <strong className="font-mono-num text-teal-800">
                    {visibleEmployees.length} {isEn ? 'staff' : 'জন'}
                  </strong>
                </span>
              </div>
              {isRangeMode && (
                <span className="text-[11px] text-slate-500">
                  {isEn
                    ? `Even with Date-Range active, template generates full month ${monthConfig.monthKey}`
                    : `তারিখ-রেঞ্জ চালু থাকলেও টেমপ্লেটটি ${monthConfig.monthKey} (১ পূর্ণ মাস) অনুযায়ী তৈরি হবে`}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="grid grid-cols-3 w-full sm:inline-flex sm:w-auto gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                {(['row_per_day', 'monthly_matrix', 'punch_log'] as UniversalImportFormat[]).map(
                  (fmt) => {
                    const shortLabel =
                      fmt === 'row_per_day'
                        ? isEn
                          ? 'Row/Day'
                          : 'রো/দিন'
                        : fmt === 'monthly_matrix'
                          ? isEn
                            ? 'Matrix'
                            : 'ম্যাট্রিক্স'
                          : isEn
                            ? 'Punch'
                            : 'পাঞ্চ লগ';
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setTemplateFormat(fmt)}
                        className={`min-w-0 rounded-md px-2 sm:px-3 py-1.5 text-xs font-medium transition-colors truncate ${
                          templateFormat === fmt
                            ? 'bg-white text-teal-800 shadow-xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <span className="sm:hidden">{shortLabel}</span>
                        <span className="hidden sm:inline">{formatLabels[fmt]}</span>
                      </button>
                    );
                  }
                )}
              </div>

              <div className="flex flex-col gap-2 w-full sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                <span className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Includes Instructions sheet & dropdown validation'
                    : 'নির্দেশিকা শিট ও ড্রপডাউন ভ্যালিডেশনসহ'}
                </span>
                <button
                  type="button"
                  disabled={downloadingTemplate || visibleEmployees.length === 0}
                  onClick={handleDownloadTemplate}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-teal-700 shrink-0" />
                  {downloadingTemplate
                    ? isEn
                      ? 'Generating...'
                      : 'তৈরি হচ্ছে...'
                    : isEn
                      ? 'Download Sample Template (.xlsx)'
                      : 'নমুনা টেমপ্লেট ডাউনলোড (.xlsx)'}
                </button>
              </div>
            </div>

            {visibleEmployees.length === 0 && (
              <p className="text-xs text-amber-700">
                {isEn
                  ? 'Warning: No employees match the active filters on the main page. Keep at least one employee visible to download a template.'
                  : 'সতর্কতা: মূল পেজের সক্রিয় ফিল্টারে কোনো কর্মী নেই। টেমপ্লেট ডাউনলোড করতে অন্তত একজন কর্মী ফিল্টারে রাখুন।'}
              </p>
            )}
          </div>

          {/* Upload Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {isEn ? '2. Upload Attendance File & Map Columns' : '২. হাজিরা ফাইল আপলোড ও ম্যাপিং'}
              </span>
              <span className="ml-2 text-slate-500">
                {isEn
                  ? '(Supports single or multi-month .xlsx / .csv files)'
                  : '(এক বা একাধিক মাসের .xlsx / .csv ফাইল আপলোড করা যাবে)'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                {fileName
                  ? isEn
                    ? 'Choose Another File'
                    : 'অন্য ফাইল নির্বাচন করুন'
                  : isEn
                    ? 'Upload Excel / CSV File'
                    : 'Excel / CSV ফাইল আপলোড'}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Column Mapper & Preview Section */}
          {rawMatrix.length > 0 && headers.length > 0 && (
            <div className="space-y-4">
              {/* Sheet, Format & Header Row Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-b border-slate-100 pb-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isEn ? 'Workbook Sheet' : 'ওয়ার্কবুক শিট (Sheet)'}
                  </label>
                  <select
                    value={selectedSheet}
                    onChange={(e) => workbookRef && loadSheetIntoState(workbookRef, e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    {sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isEn ? 'Detected Format ' : 'শনাক্তকৃত ফরম্যাট '}
                    <span className="font-normal text-teal-700">
                      ({isEn ? 'Auto' : 'অটো'}: {formatLabels[detectedFormat]})
                    </span>
                  </label>
                  <select
                    value={importFormat}
                    onChange={(e) => setImportFormat(e.target.value as UniversalImportFormat)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="row_per_day">{formatLabels.row_per_day}</option>
                    <option value="monthly_matrix">{formatLabels.monthly_matrix}</option>
                    <option value="punch_log">{formatLabels.punch_log}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isEn ? 'Header Row Number' : 'হেডার সারি নম্বর'}
                  </label>
                  <select
                    value={headerRowIdx}
                    onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    {Array.from({length: Math.min(rawMatrix.length - 1, 10)}, (_, i) => (
                      <option key={i} value={i}>
                        {isEn ? `Row #${i + 1}` : `সারি #${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Interactive Column Mapper */}
              <div className="space-y-2.5 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-teal-700" />
                  <span>
                    {isEn
                      ? 'Column Mapping (adjust if needed — preview updates live)'
                      : 'কলাম ম্যাপিং (প্রয়োজনে বদলে নিন — প্রিভিউ সাথে সাথে আপডেট হবে)'}
                  </span>
                </div>

                {importFormat === 'row_per_day' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Employee ID *' : 'কর্মী আইডি *'}
                      </label>
                      <select
                        value={columnMapping.employeeIdCol}
                        onChange={(e) => updateMapCol('employeeIdCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Select --' : '-- নির্বাচন --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Date *' : 'তারিখ *'}
                      </label>
                      <select
                        value={columnMapping.dateCol}
                        onChange={(e) => updateMapCol('dateCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Select --' : '-- নির্বাচন --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Status' : 'স্ট্যাটাস'}
                      </label>
                      <select
                        value={columnMapping.statusCol}
                        onChange={(e) => updateMapCol('statusCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Auto (P) --' : '-- অটো (P) --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'IN Time' : 'ইন টাইম'}
                      </label>
                      <select
                        value={columnMapping.inTimeCol}
                        onChange={(e) => updateMapCol('inTimeCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- None --' : '-- নেই --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'OUT Time' : 'আউট টাইম'}
                      </label>
                      <select
                        value={columnMapping.outTimeCol}
                        onChange={(e) => updateMapCol('outTimeCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- None --' : '-- নেই --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Regular OT</label>
                      <select
                        value={columnMapping.regularOtCol}
                        onChange={(e) => updateMapCol('regularOtCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Auto --' : '-- অটো --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Holiday OT</label>
                      <select
                        value={columnMapping.holidayOtCol}
                        onChange={(e) => updateMapCol('holidayOtCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Auto --' : '-- অটো --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {importFormat === 'monthly_matrix' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Employee ID Column *' : 'কর্মী আইডি কলাম *'}
                      </label>
                      <select
                        value={columnMapping.employeeIdCol}
                        onChange={(e) => updateMapCol('employeeIdCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Select --' : '-- নির্বাচন --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2 text-xs text-slate-600 pb-1">
                      {isEn ? 'Detected Date Columns: ' : 'শনাক্তকৃত তারিখ কলাম: '}
                      <strong className="font-mono-num text-slate-900">
                        {columnMapping.matrixDateCols.length}
                        {isEn ? '' : 'টি'}
                      </strong>
                      {columnMapping.matrixDateCols.length > 0 && (
                        <span className="font-mono-num text-slate-500 ml-1.5">
                          ({columnMapping.matrixDateCols[0].date}{' '}
                          {isEn ? 'to' : 'থেকে'}{' '}
                          {columnMapping.matrixDateCols[columnMapping.matrixDateCols.length - 1].date})
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {importFormat === 'punch_log' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Employee / Punch ID *' : 'কর্মী / পাঞ্চ আইডি *'}
                      </label>
                      <select
                        value={columnMapping.employeeIdCol}
                        onChange={(e) => updateMapCol('employeeIdCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Select --' : '-- নির্বাচন --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Date / Timestamp *' : 'তারিখ / টাইমস্ট্যাম্প *'}
                      </label>
                      <select
                        value={columnMapping.dateCol}
                        onChange={(e) => updateMapCol('dateCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>{isEn ? '-- Select --' : '-- নির্বাচন --'}</option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'Punch Time' : 'পাঞ্চ সময়'}
                      </label>
                      <select
                        value={columnMapping.punchTimeCol}
                        onChange={(e) => updateMapCol('punchTimeCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>
                          {isEn ? '-- From Date Column --' : '-- তারিখ কলাম থেকেই --'}
                        </option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">
                        {isEn ? 'IN/OUT State' : 'IN/OUT ধরন'}
                      </label>
                      <select
                        value={columnMapping.punchStateCol}
                        onChange={(e) => updateMapCol('punchStateCol', Number(e.target.value))}
                        className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      >
                        <option value={-1}>
                          {isEn ? '-- First IN / Last OUT --' : '-- প্রথম IN / শেষ OUT --'}
                        </option>
                        {headerOptions.map((o) => (
                          <option key={o.idx} value={o.idx}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Summary & Conflict Policy Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
                  <span className="font-semibold text-slate-900">{fileName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isEn ? 'Valid: ' : 'বৈধ: '}
                    <span className="font-mono-num">
                      {validRows.length}
                      {isEn ? '' : 'টি'}
                    </span>
                  </span>
                  {invalidRows.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-700 font-semibold">
                        {isEn ? 'Invalid: ' : 'ত্রুটিপূর্ণ: '}
                        <span className="font-mono-num">
                          {invalidRows.length}
                          {isEn ? '' : 'টি'}
                        </span>
                      </span>
                    </>
                  )}
                  {parseResult.duplicateCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700 font-semibold">
                        {isEn ? 'Duplicates: ' : 'ডুপ্লিকেট: '}
                        <span className="font-mono-num">
                          {parseResult.duplicateCount}
                          {isEn ? '' : 'টি'}
                        </span>
                      </span>
                    </>
                  )}
                  {parseResult.blankSkippedCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500">
                        {isEn ? 'Blank Skipped: ' : 'খালি বাদ: '}
                        <span className="font-mono-num">
                          {parseResult.blankSkippedCount}
                          {isEn ? '' : 'টি'}
                        </span>
                      </span>
                    </>
                  )}
                  {importFormat === 'punch_log' && parseResult.rawPunchCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500">
                        {isEn ? 'Total Punches: ' : 'মোট পাঞ্চ: '}
                        <span className="font-mono-num">
                          {parseResult.rawPunchCount}
                          {isEn ? '' : 'টি'}
                        </span>
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                    {isEn ? 'If Existing Data:' : 'বিদ্যমান ডাটা থাকলে:'}
                  </label>
                  <select
                    value={conflictMode}
                    onChange={(e) => setConflictMode(e.target.value as ImportConflictMode)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="overwrite">
                      {isEn ? 'Overwrite Existing' : 'আগের ডাটা আপডেট (Overwrite)'}
                    </option>
                    <option value="skip_existing">
                      {isEn ? 'Fill Missing Only' : 'শুধু ফাঁকা দিন পূরণ (Fill Missing Only)'}
                    </option>
                  </select>
                </div>
              </div>

              {(parseResult.lockedMonthsFound.length > 0 || parseResult.unmatchedIds.length > 0) && (
                <div className="text-xs text-amber-800 space-y-1">
                  {parseResult.lockedMonthsFound.length > 0 && (
                    <p>
                      {isEn
                        ? `Rows for locked months (${parseResult.lockedMonthsFound.join(', ')}) will be skipped for security.`
                        : `লক করা মাস (${parseResult.lockedMonthsFound.join(', ')}) এর সারিগুলো নিরাপত্তা কারণে বাদ থাকবে।`}
                    </p>
                  )}
                  {parseResult.unmatchedIds.length > 0 && (
                    <p>
                      {isEn
                        ? `Unmatched IDs (${parseResult.unmatchedIds.length}): `
                        : `অমিল আইডি (${parseResult.unmatchedIds.length}টি): `}
                      <span className="font-mono-num">
                        {parseResult.unmatchedIds.slice(0, 8).join(', ')}
                        {parseResult.unmatchedIds.length > 8 ? '...' : ''}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {/* Preview Table */}
              {parseResult.rows.length > 0 ? (
                <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-3 py-2">{isEn ? 'Row' : 'সারি'}</th>
                        <th className="px-3 py-2">{isEn ? 'Date' : 'তারিখ'}</th>
                        <th className="px-3 py-2">{isEn ? 'Employee' : 'কর্মী'}</th>
                        <th className="px-3 py-2 text-center">{isEn ? 'Status' : 'স্ট্যাটাস'}</th>
                        <th className="px-3 py-2 text-center">{isEn ? 'IN' : 'ইন'}</th>
                        <th className="px-3 py-2 text-center">{isEn ? 'OUT' : 'আউট'}</th>
                        <th className="px-3 py-2 text-right">Reg. OT</th>
                        <th className="px-3 py-2 text-right">Hol. OT</th>
                        <th className="px-3 py-2">{isEn ? 'State' : 'অবস্থা'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parseResult.rows.slice(0, 120).map((row, idx) => (
                        <tr
                          key={`${row.rowNum}-${row.date}-${row.employeeId}-${idx}`}
                          className="hover:bg-slate-50/70"
                        >
                          <td className="font-mono-num px-3 py-2 text-slate-500">{row.rowNum}</td>
                          <td className="font-mono-num px-3 py-2 text-slate-700">{row.date || '--'}</td>
                          <td className="px-3 py-2">
                            <div className="font-mono-num font-semibold text-slate-900">
                              {row.employeeId || '--'}
                            </div>
                            {row.matchedEmployee && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[140px]">
                                {row.matchedEmployee.name}
                              </div>
                            )}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-center font-semibold">
                            {row.status || '--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-center text-slate-700">
                            {row.inTime || '--:--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-center text-slate-700">
                            {row.outTime || '--:--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.regularOtHours !== undefined
                              ? formatHours(row.regularOtHours)
                              : isEn
                                ? 'Auto'
                                : 'অটো'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.holidayOtHours !== undefined
                              ? formatHours(row.holidayOtHours)
                              : isEn
                                ? 'Auto'
                                : 'অটো'}
                          </td>
                          <td className="px-3 py-2">
                            {row.isValid ? (
                              <span
                                className={
                                  row.isDuplicate
                                    ? 'text-amber-700 font-medium'
                                    : 'text-emerald-700 font-medium'
                                }
                              >
                                {row.isDuplicate
                                  ? isEn
                                    ? 'Duplicate'
                                    : 'ডুপ্লিকেট'
                                  : row.sourceNote || (isEn ? 'Ready' : 'প্রস্তুত')}
                              </span>
                            ) : (
                              <span className="text-rose-700 font-medium">{row.errorReason}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                  {isEn
                    ? 'All rows are blank or do not match column mapping. Please check the column mapping above.'
                    : 'সব সারি খালি বা কলাম ম্যাপিং মিলছে না। উপরের কলাম ম্যাপিং পরীক্ষা করুন।'}
                </div>
              )}
              {parseResult.rows.length > 120 && (
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? `Showing first 120 entries (total ${parseResult.rows.length} entries parsed).`
                    : `প্রথম ১২০টি এন্ট্রি প্রদর্শিত হচ্ছে (মোট ${parseResult.rows.length}টি এন্ট্রি পার্স হয়েছে)।`}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row shrink-0 sm:items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5">
          <div className="min-w-0 flex-1">
            {importProgress && importProgress.totalBatches > 1 ? (
              <div className="space-y-1 max-w-md">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                  <span>
                    {isEn
                      ? `Batch ${importProgress.batch} / ${importProgress.totalBatches}`
                      : `ব্যাচ ${importProgress.batch} / ${importProgress.totalBatches}`}
                  </span>
                  <span>
                    {importProgress.done.toLocaleString()} / {importProgress.total.toLocaleString()}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-teal-600 transition-all duration-150"
                    style={{
                      width: `${Math.round((importProgress.done / Math.max(1, importProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <span className="text-[11px] text-slate-500">
                {isEn
                  ? 'If OT is left blank and IN/OUT times are provided, OT will be auto-calculated from shift rules.'
                  : 'OT ঘর খালি থাকলে এবং ইন-আউট সময় দিলে শিফট অনুযায়ী স্বয়ংক্রিয়ভাবে OT গণনা হবে।'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {isEn ? 'Cancel' : 'বাতিল'}
            </button>
            <button
              type="button"
              disabled={submitting || validRows.length === 0}
              onClick={handleConfirmImport}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              {submitting
                ? importProgress && importProgress.totalBatches > 1
                  ? isEn
                    ? `Importing ${importProgress.batch}/${importProgress.totalBatches}...`
                    : `ইমপোর্ট ${importProgress.batch}/${importProgress.totalBatches}...`
                  : isEn
                    ? 'Importing...'
                    : 'ইমপোর্ট হচ্ছে...'
                : isEn
                  ? `Save ${validRows.length} Attendance Entries`
                  : `${validRows.length}টি হাজিরা এন্ট্রি সংরক্ষণ করুন`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
