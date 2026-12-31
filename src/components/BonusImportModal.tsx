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
import {formatBDT, formatMonthLabel} from '../shared/formatters';
import {
  type AppSettings,
  type CalculatedSalaryRow,
  type MonthConfig,
  type MonthlyAdjustment,
} from '../shared/payrollEngine';
import {
  autoDetectBonusMapping,
  detectBestPayrollHeaderRow,
  generateBonusTemplateXlsx,
  parseBonusImportMatrix,
  type BonusColumnMapping,
  type PayrollConflictMode,
} from '../utils/payrollImportUtils';

interface BonusImportModalProps {
  open: boolean;
  settings: AppSettings;
  monthConfig: MonthConfig;
  salaryRows: CalculatedSalaryRow[];
  filteredRows: CalculatedSalaryRow[];
  adjustments: MonthlyAdjustment[];
  onClose: () => void;
  onSuccess: (summary: {updatedCount: number; skippedCount: number}) => Promise<void>;
}

export default function BonusImportModal({
  open,
  settings,
  monthConfig,
  salaryRows,
  filteredRows,
  adjustments,
  onClose,
  onSuccess,
}: BonusImportModalProps) {
  const isEn = settings.language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  const [fileName, setFileName] = useState('');
  const [workbookRef, setWorkbookRef] = useState<ParsedSpreadsheetWorkbook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawMatrix, setRawMatrix] = useState<unknown[][]>([]);
  const [headerRowIdx, setHeaderRowIdx] = useState(0);
  const [columnMapping, setColumnMapping] = useState<BonusColumnMapping>({
    employeeIdCol: -1,
    attendanceBonusCol: -1,
    festivalBonusCol: -1,
    productionBonusCol: -1,
    nightAllowanceCol: -1,
    otherBonusCol: -1,
    otherDeductionCol: -1,
    deductionNoteCol: -1,
  });
  const [conflictMode, setConflictMode] = useState<PayrollConflictMode>('overwrite');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEscapeKey(open && !submitting, onClose);

  const monthLabel = useMemo(
    () => formatMonthLabel(monthConfig.year, monthConfig.month, settings.language),
    [monthConfig.year, monthConfig.month, settings.language]
  );

  const rowByEmpLookup = useMemo(() => {
    const map = new Map<string, CalculatedSalaryRow>();
    for (const r of salaryRows) {
      map.set(r.employee.employeeId.toLowerCase().trim(), r);
      if (r.employee.punchCardId) {
        map.set(r.employee.punchCardId.toLowerCase().trim(), r);
      }
    }
    return map;
  }, [salaryRows]);

  const adjustmentByEmp = useMemo(() => {
    const map = new Map<string, MonthlyAdjustment>();
    for (const a of adjustments) {
      map.set(a.employeeId, a);
    }
    return map;
  }, [adjustments]);

  const headers = useMemo(() => {
    if (rawMatrix.length === 0 || !rawMatrix[headerRowIdx]) return [];
    return rawMatrix[headerRowIdx].map((cell, idx) => {
      const s = String(cell ?? '').trim();
      return s || `Column ${idx + 1}`;
    });
  }, [rawMatrix, headerRowIdx]);

  const parseResult = useMemo(() => {
    if (rawMatrix.length === 0 || headers.length === 0) {
      return {rows: [], duplicateCount: 0, blankSkippedCount: 0, unmatchedIds: []};
    }
    return parseBonusImportMatrix({
      matrix: rawMatrix,
      headerRowIdx,
      mapping: columnMapping,
      conflictMode,
      rowByEmpLookup,
      adjustmentByEmp,
      language: settings.language,
    });
  }, [rawMatrix, headers.length, headerRowIdx, columnMapping, conflictMode, rowByEmpLookup, adjustmentByEmp, settings.language]);

  if (!open) return null;

  const validRows = parseResult.rows.filter((r) => r.isValid && r.matchedRow);
  const rowsToApply = validRows.filter((r) => !r.isSkippedAll);
  const skippedExistingRows = validRows.filter((r) => r.isSkippedAll);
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
    const bestHeader = detectBestPayrollHeaderRow(matrix, 'bonus');
    const hdrRow = (matrix[bestHeader] || []).map((c, idx) => {
      const s = String(c ?? '').trim();
      return s || `Column ${idx + 1}`;
    });
    const autoMap = autoDetectBonusMapping(hdrRow);

    setErrorMsg('');
    setSelectedSheet(sheetName);
    setRawMatrix(matrix);
    setHeaderRowIdx(bestHeader);
    setColumnMapping(autoMap);
  };

  const handleHeaderRowChange = (nextIdx: number) => {
    setHeaderRowIdx(nextIdx);
    const hdrRow = (rawMatrix[nextIdx] || []).map((c, idx) => {
      const s = String(c ?? '').trim();
      return s || `Column ${idx + 1}`;
    });
    setColumnMapping(autoDetectBonusMapping(hdrRow));
  };

  const handleDownloadTemplate = async () => {
    if (filteredRows.length === 0) {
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
      await generateBonusTemplateXlsx({settings, monthConfig, filteredRows, adjustments});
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
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg(
        isEn ? 'File size must be 15 MB or smaller.' : 'ফাইলের আকার সর্বোচ্চ ১৫ MB হতে পারবে।'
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

  const updateMapCol = (field: keyof BonusColumnMapping, value: number) => {
    setColumnMapping((prev) => ({...prev, [field]: value}));
  };

  const handleConfirmImport = async () => {
    if (monthConfig.isLocked) {
      setErrorMsg(
        isEn
          ? 'This month is locked. Unlock it first to import.'
          : 'মাসটি লক করা আছে। ইমপোর্ট করতে আনলক করুন।'
      );
      return;
    }
    if (rowsToApply.length === 0) {
      setErrorMsg(
        isEn
          ? 'No new or modified bonus/allowance rows to apply.'
          : 'আপডেট করার মতো কোনো নতুন বা পরিবর্তিত বোনাস-ভাতা সারি নেই।'
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const deduped = new Map<string, (typeof rowsToApply)[number]>();
      for (const row of rowsToApply) {
        const empId = row.matchedRow!.employee.employeeId;
        if (conflictMode === 'skip_existing' && deduped.has(empId)) continue;
        deduped.set(empId, row);
      }

      const items = Array.from(deduped.values()).map((row) => ({
        employeeId: row.matchedRow!.employee.employeeId,
        ...row.mergedPayload,
      }));

      const res = await apiFetch('/api/adjustments/bulk', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({monthKey: monthConfig.monthKey, items}),
      });
      const data = (await res.json()) as {error?: string; updatedCount?: number};
      if (!res.ok) {
        setErrorMsg(
          data.error || (isEn ? 'Failed to save import.' : 'ইমপোর্ট সংরক্ষণ ব্যর্থ হয়েছে।')
        );
        return;
      }

      await onSuccess({
        updatedCount: data.updatedCount ?? items.length,
        skippedCount: skippedExistingRows.length,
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
                ? `Universal Bonus, Allowance & Deduction Import — ${monthLabel}`
                : `সর্বজনীন বোনাস, ভাতা ও কর্তন ইমপোর্ট — ${monthLabel}`}
            </h3>
            <p className="text-xs text-slate-500">
              {isEn
                ? '1 row per employee · Auto-detect & column mapping · .xlsx template with instructions & validation.'
                : 'কর্মী প্রতি ১ সারি · অটো-ডিটেক্ট ও কলাম ম্যাপিং · নির্দেশিকা ও ভ্যালিডেশনসহ .xlsx টেমপ্লেট।'}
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 1. Template Scope & Download */}
          <div className="space-y-2.5 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-900">
                  {isEn ? '1. Download Sample Template (.xlsx)' : '১. নমুনা টেমপ্লেট ডাউনলোড (.xlsx)'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isEn ? 'Active Month: ' : 'সক্রিয় মাস: '}
                  <strong className="text-slate-800">{monthLabel}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isEn ? 'Filtered Employees: ' : 'ফিল্টারকৃত কর্মী: '}
                  <strong className="font-mono-num text-teal-800">
                    {filteredRows.length} {isEn ? 'staff' : 'জন'}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[11px] text-slate-500">
                  {isEn
                    ? 'Includes Instructions sheet, Basic/Gross reference & validation'
                    : 'নির্দেশিকা শিট, Basic/Gross রেফারেন্স ও ভ্যালিডেশনসহ'}
                </span>
                <button
                  type="button"
                  disabled={downloadingTemplate || filteredRows.length === 0}
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-teal-700" />
                  {downloadingTemplate
                    ? isEn
                      ? 'Generating...'
                      : 'তৈরি হচ্ছে...'
                    : isEn
                      ? 'Download Sample Bonus Template (.xlsx)'
                      : 'নমুনা বোনাস টেমপ্লেট ডাউনলোড (.xlsx)'}
                </button>
              </div>
            </div>

            {filteredRows.length === 0 && (
              <p className="text-xs text-amber-700">
                {isEn
                  ? 'Warning: No employees match the current filter. Keep at least one employee visible to download a template.'
                  : 'সতর্কতা: বর্তমান ফিল্টারে কোনো কর্মী নেই। টেমপ্লেট ডাউনলোড করতে অন্তত একজন কর্মী ফিল্টারে রাখুন।'}
              </p>
            )}
          </div>

          {/* 2. Upload Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="text-xs text-slate-600">
              <span className="font-semibold text-slate-900">
                {isEn ? '2. Upload File & Map Columns' : '২. ফাইল আপলোড ও কলাম ম্যাপিং'}
              </span>
              <span className="ml-2 text-slate-500">
                {isEn
                  ? '(Upload any Excel/CSV or exported Bonus sheet)'
                  : '(যেকোনো Excel/CSV বা এক্সপোর্টকৃত বোনাস শিট আপলোড করুন)'}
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

          {rawMatrix.length > 0 && headers.length > 0 && (
            <div className="space-y-4">
              {/* Sheet & Header Selectors */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-slate-100 pb-4">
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

              {/* Column Mapper */}
              <div className="space-y-2.5 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-teal-700" />
                  <span>
                    {isEn
                      ? 'Column Mapping (adjust if needed — preview updates live)'
                      : 'কলাম ম্যাপিং (প্রয়োজনে বদলে নিন — প্রিভিউ সাথে সাথে আপডেট হবে)'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Employee ID / Punch *' : 'কর্মী আইডি / পাঞ্চ *'}
                    </label>
                    <select
                      value={columnMapping.employeeIdCol}
                      onChange={(e) => updateMapCol('employeeIdCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Select --' : '-- নির্বাচন করুন --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Attendance Bonus' : 'হাজিরা বোনাস'}
                    </label>
                    <select
                      value={columnMapping.attendanceBonusCol}
                      onChange={(e) => updateMapCol('attendanceBonusCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>
                        {isEn ? '-- Auto/Unchanged --' : '-- অটো/অপরিবর্তিত --'}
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
                      {isEn ? 'Festival Bonus' : 'উৎসব বোনাস'}
                    </label>
                    <select
                      value={columnMapping.festivalBonusCol}
                      onChange={(e) => updateMapCol('festivalBonusCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Unchanged --' : '-- অপরিবর্তিত --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Production Bonus' : 'প্রোডাকশন বোনাস'}
                    </label>
                    <select
                      value={columnMapping.productionBonusCol}
                      onChange={(e) => updateMapCol('productionBonusCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Unchanged --' : '-- অপরিবর্তিত --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Night Allowance' : 'নাইট ভাতা'}
                    </label>
                    <select
                      value={columnMapping.nightAllowanceCol}
                      onChange={(e) => updateMapCol('nightAllowanceCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Unchanged --' : '-- অপরিবর্তিত --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Other Bonus' : 'অন্যান্য বোনাস'}
                    </label>
                    <select
                      value={columnMapping.otherBonusCol}
                      onChange={(e) => updateMapCol('otherBonusCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Unchanged --' : '-- অপরিবর্তিত --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Other Deduction' : 'অন্যান্য কর্তন'}
                    </label>
                    <select
                      value={columnMapping.otherDeductionCol}
                      onChange={(e) => updateMapCol('otherDeductionCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Unchanged --' : '-- অপরিবর্তিত --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      {isEn ? 'Deduction Note' : 'কর্তনের নোট'}
                    </label>
                    <select
                      value={columnMapping.deductionNoteCol}
                      onChange={(e) => updateMapCol('deductionNoteCol', Number(e.target.value))}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    >
                      <option value={-1}>{isEn ? '-- Unchanged --' : '-- অপরিবর্তিত --'}</option>
                      {headerOptions.map((o) => (
                        <option key={o.idx} value={o.idx}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Summary & Conflict Policy */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-teal-700 shrink-0" />
                  <span className="font-semibold text-slate-900">{fileName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isEn ? 'Will Update: ' : 'আপডেট হবে: '}
                    <span className="font-mono-num">
                      {rowsToApply.length}
                      {isEn ? '' : 'টি'}
                    </span>
                  </span>
                  {skippedExistingRows.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-600 font-medium">
                        {isEn ? 'Skipped Existing: ' : 'বিদ্যমান স্কিপ: '}
                        <span className="font-mono-num">
                          {skippedExistingRows.length}
                          {isEn ? '' : 'টি'}
                        </span>
                      </span>
                    </>
                  )}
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
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                    {isEn ? 'If Existing Bonus:' : 'বিদ্যমান বোনাস থাকলে:'}
                  </label>
                  <select
                    value={conflictMode}
                    onChange={(e) => setConflictMode(e.target.value as PayrollConflictMode)}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="overwrite">
                      {isEn ? 'Overwrite Existing' : 'আগের মান আপডেট (Overwrite)'}
                    </option>
                    <option value="skip_existing">
                      {isEn ? 'Fill Missing Only' : 'শুধু ফাঁকা ঘর পূরণ (Fill Missing Only)'}
                    </option>
                  </select>
                </div>
              </div>

              {parseResult.unmatchedIds.length > 0 && (
                <p className="text-xs text-amber-800">
                  {isEn
                    ? `Unmatched IDs (${parseResult.unmatchedIds.length}): `
                    : `অমিল আইডি (${parseResult.unmatchedIds.length}টি): `}
                  <span className="font-mono-num">
                    {parseResult.unmatchedIds.slice(0, 8).join(', ')}
                    {parseResult.unmatchedIds.length > 8 ? '...' : ''}
                  </span>
                </p>
              )}

              {/* Preview Table */}
              {parseResult.rows.length > 0 ? (
                <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-3 py-2">{isEn ? 'Row' : 'সারি'}</th>
                        <th className="px-3 py-2">{isEn ? 'Employee' : 'কর্মী'}</th>
                        <th className="px-3 py-2 text-right">{isEn ? 'Attendance' : 'হাজিরা'}</th>
                        <th className="px-3 py-2 text-right">{isEn ? 'Festival' : 'উৎসব'}</th>
                        <th className="px-3 py-2 text-right">{isEn ? 'Production' : 'প্রোডাকশন'}</th>
                        <th className="px-3 py-2 text-right">{isEn ? 'Night' : 'নাইট'}</th>
                        <th className="px-3 py-2 text-right">{isEn ? 'Other' : 'অন্যান্য'}</th>
                        <th className="px-3 py-2 text-right text-rose-700">
                          {isEn ? 'Deduction' : 'কর্তন'}
                        </th>
                        <th className="px-3 py-2">{isEn ? 'Status' : 'অবস্থা'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parseResult.rows.slice(0, 120).map((row, idx) => (
                        <tr key={`${row.rowNum}-${row.employeeId}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="font-mono-num px-3 py-2 text-slate-500">{row.rowNum}</td>
                          <td className="px-3 py-2">
                            <div className="font-mono-num font-semibold text-slate-900">
                              {row.employeeId || '--'}
                            </div>
                            {row.matchedRow && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[140px]">
                                {row.matchedRow.employee.name}
                              </div>
                            )}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.isValid
                              ? row.mergedPayload.attendanceBonusOverride !== null
                                ? formatBDT(row.mergedPayload.attendanceBonusOverride, settings.currency)
                                : isEn
                                  ? 'Auto'
                                  : 'অটো'
                              : '--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.isValid
                              ? formatBDT(row.mergedPayload.festivalBonus, settings.currency)
                              : '--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.isValid
                              ? formatBDT(row.mergedPayload.productionBonus, settings.currency)
                              : '--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.isValid
                              ? formatBDT(row.mergedPayload.nightAllowance, settings.currency)
                              : '--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right">
                            {row.isValid
                              ? formatBDT(row.mergedPayload.otherBonus, settings.currency)
                              : '--'}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-rose-700">
                            {row.isValid
                              ? formatBDT(row.mergedPayload.otherDeduction, settings.currency)
                              : '--'}
                          </td>
                          <td className="px-3 py-2">
                            {!row.isValid ? (
                              <span className="text-rose-700 font-medium">{row.errorReason}</span>
                            ) : row.isDuplicate ? (
                              <span className="text-amber-700 font-medium">
                                {isEn ? 'Duplicate' : 'ডুপ্লিকেট'}
                              </span>
                            ) : row.isSkippedAll ? (
                              <span className="text-slate-500 font-medium">
                                {isEn ? 'Skipped Existing' : 'বিদ্যমান স্কিপ'}
                              </span>
                            ) : row.skippedFieldCount > 0 ? (
                              <span className="text-teal-700 font-medium">
                                {isEn ? 'Partial Fill' : 'আংশিক পূরণ'}
                              </span>
                            ) : (
                              <span className="text-emerald-700 font-medium">
                                {isEn ? 'Ready' : 'প্রস্তুত'}
                              </span>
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
                    ? 'No bonus or deduction inputs found matching the column mapping in the uploaded sheet.'
                    : 'আপলোডকৃত শিটে কলাম ম্যাপিং অনুযায়ী কোনো বোনাস বা কর্তন ইনপুট পাওয়া যায়নি।'}
                </div>
              )}
              {parseResult.rows.length > 120 && (
                <p className="text-[11px] text-slate-500">
                  {isEn
                    ? `Showing first 120 rows (total ${parseResult.rows.length} rows parsed).`
                    : `প্রথম ১২০টি সারি প্রদর্শিত হচ্ছে (মোট ${parseResult.rows.length}টি সারি পার্স হয়েছে)।`}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5">
          <span className="text-[11px] text-slate-500">
            {isEn
              ? 'Field-level conflict protection ensures existing overtime (OT) hours remain completely untouched.'
              : 'ফিল্ড-ভিত্তিক কনফ্লিক্ট সুরক্ষার কারণে পূর্বের ওভারটাইম (OT) সম্পূর্ণ অপরিবর্তিত থাকবে।'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {isEn ? 'Cancel' : 'বাতিল'}
            </button>
            <button
              type="button"
              disabled={submitting || rowsToApply.length === 0 || monthConfig.isLocked}
              onClick={handleConfirmImport}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
            >
              {submitting
                ? isEn
                  ? 'Importing...'
                  : 'ইমপোর্ট হচ্ছে...'
                : isEn
                  ? `Save Bonus/Allowance for ${rowsToApply.length} Employee(s)`
                  : `${rowsToApply.length} জন কর্মীর বোনাস-ভাতা সংরক্ষণ করুন`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
