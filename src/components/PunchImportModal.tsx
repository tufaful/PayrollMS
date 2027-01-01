import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileDown,
  Fingerprint,
  Info,
  Upload,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {useEscapeKey} from '../hooks/useEscapeKey';
import {apiFetch} from '../utils/authClient';
import {
  buildSampleZktecoDatContent,
  parseZktecoPunchFile,
  type DateOrderPreference,
  type ZkParseResult,
} from '../utils/zktecoParser';
import {formatMonthLabel} from '../shared/formatters';
import type {
  AppSettings,
  Employee,
  MonthConfig,
  RosterEntry,
  ShiftDefinition,
} from '../shared/payrollEngine';

interface PunchImportModalProps {
  open: boolean;
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  shifts: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

type ConflictPolicy = 'overwrite' | 'fill_missing';

export default function PunchImportModal({
  open,
  settings,
  employees,
  monthConfig,
  shifts,
  rosterEntries = [],
  onClose,
  onSuccess,
}: PunchImportModalProps) {
  const isEn = settings.language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fileName, setFileName] = useState('');
  const [rawBuffer, setRawBuffer] = useState<ArrayBuffer | null>(null);
  const [dateOrder, setDateOrder] = useState<DateOrderPreference>('auto_dmy');
  const [conflictPolicy, setConflictPolicy] = useState<ConflictPolicy>('overwrite');
  const [parseResult, setParseResult] = useState<ZkParseResult | null>(null);

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    batch: number;
    totalBatches: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEscapeKey(open && !submitting, onClose);

  const runParse = async (
    name: string,
    buffer: ArrayBuffer,
    order: DateOrderPreference
  ) => {
    setErrorMsg('');
    setSuccessMsg('');
    const result = await parseZktecoPunchFile({
      fileName: name,
      buffer,
      employees,
      activeMonthKey: monthConfig.monthKey,
      dateOrder: order,
      isEn,
      shifts,
      rosterEntries,
    });
    setParseResult(result);
    if (result.parseError) {
      setErrorMsg(result.parseError);
    }
  };

  useEffect(() => {
    if (!open || !rawBuffer || !fileName) return;
    void runParse(fileName, rawBuffer, dateOrder);
    // Re-parse only if shift/roster context updates while previewing an already-loaded file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shifts, rosterEntries]);

  if (!open) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    setSuccessMsg('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setErrorMsg(
        isEn ? 'File size must be 50 MB or smaller.' : 'ফাইলের আকার সর্বোচ্চ ৫০ MB হতে পারবে।'
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setFileName(file.name);
    setLoading(true);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const buffer = evt.target?.result;
        if (!(buffer instanceof ArrayBuffer)) {
          throw new Error(
            isEn ? 'Could not read uploaded file.' : 'আপলোড করা ফাইলটি পড়া যায়নি।'
          );
        }
        setRawBuffer(buffer);
        await runParse(file.name, buffer, dateOrder);
      } catch (err) {
        setParseResult(null);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to read file. Please upload a valid ZKTeco (.dat, .txt) or Excel/CSV file.'
              : 'ফাইল রিড করতে সমস্যা হয়েছে। সঠিক ZKTeco (.dat, .txt) অথবা Excel/CSV ফাইল আপলোড করুন।'
        );
      } finally {
        setLoading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      setLoading(false);
      setErrorMsg(
        isEn ? 'Error reading file from device.' : 'ডিভাইস থেকে ফাইল পড়তে ত্রুটি হয়েছে।'
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsArrayBuffer(file);
  };

  const handleDateOrderChange = (nextOrder: DateOrderPreference) => {
    setDateOrder(nextOrder);
    if (rawBuffer && fileName) {
      void runParse(fileName, rawBuffer, nextOrder);
    }
  };

  const handleDownloadSampleDat = () => {
    const content = buildSampleZktecoDatContent(
      employees,
      monthConfig.year,
      monthConfig.month
    );
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `1_attlog_${monthConfig.monthKey}.dat`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const activeSummaries = parseResult?.activeMonthSummaries ?? [];

  const handleConfirmImport = async () => {
    if (activeSummaries.length === 0) return;
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    const CHUNK_SIZE = 5000;
    const total = activeSummaries.length;
    const totalBatches = Math.ceil(total / CHUNK_SIZE);
    let totalUpdated = 0;
    let totalSkipped = 0;
    try {
      for (let i = 0; i < totalBatches; i++) {
        const start = i * CHUNK_SIZE;
        const slice = activeSummaries.slice(start, start + CHUNK_SIZE);
        const isLast = i === totalBatches - 1;
        setImportProgress({
          done: start,
          total,
          batch: i + 1,
          totalBatches,
        });
        const res = await apiFetch('/api/attendance/import-punch', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            monthKey: monthConfig.monthKey,
            conflictPolicy,
            deferHashRefresh: !isLast,
            compactResponse: true,
            ...(isLast
              ? {
                  summaryUpdatedTotal: totalUpdated + slice.length,
                  summarySkippedTotal: totalSkipped,
                }
              : {}),
            summaries: slice.map((s) => ({
              employeeId: s.employeeId,
              date: s.date,
              inTime: s.inTime,
              outTime: s.outTime,
            })),
          }),
        });
        const data = (await res.json()) as {
          updatedCount?: number;
          skippedCount?: number;
          error?: string;
        };
        if (!res.ok) {
          setErrorMsg(
            (data.error ||
              (isEn
                ? 'Failed to import punch data.'
                : 'পাঞ্চ ডাটা ইমপোর্ট ব্যর্থ হয়েছে।')) +
              (totalUpdated > 0
                ? isEn
                  ? ` (Saved ${totalUpdated} earlier records before batch ${i + 1}/${totalBatches}.)`
                  : ` (ব্যাচ ${i + 1}/${totalBatches}-এর আগে ${totalUpdated}টি রেকর্ড সংরক্ষিত হয়েছে।)`
                : '')
          );
          return;
        }
        totalUpdated += data.updatedCount ?? 0;
        totalSkipped += data.skippedCount ?? 0;
        setImportProgress({
          done: Math.min(total, start + slice.length),
          total,
          batch: i + 1,
          totalBatches,
        });
      }

      setSuccessMsg(
        isEn
          ? totalSkipped > 0
            ? `Updated ${totalUpdated} attendance record(s) and skipped ${totalSkipped} existing record(s).`
            : `Successfully synced attendance & IN/OUT times for ${totalUpdated} day record(s)!`
          : totalSkipped > 0
            ? `সফলভাবে ${totalUpdated}টি হাজিরা রেকর্ড আপডেট হয়েছে এবং বিদ্যমান ${totalSkipped}টি রেকর্ড অপরিবর্তিত রাখা হয়েছে।`
            : `সফলভাবে ${totalUpdated}টি দিনের হাজিরা ও ইন-আউট টাইম সিঙ্ক করা হয়েছে!`
      );
      await onSuccess();
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch {
      setErrorMsg(
        isEn
          ? 'Could not connect to server.'
          : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setSubmitting(false);
      setImportProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 overflow-hidden backdrop-blur-xs no-print"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <Fingerprint className="h-5 w-5 shrink-0 text-teal-400" />
            <div className="min-w-0">
              <h3 className="text-base font-bold truncate">
                {isEn
                  ? 'Biometric Punch Machine Import (ZKTeco)'
                  : 'বায়োমেট্রিক পাঞ্চ মেশিন ইমপোর্ট (ZKTeco)'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {isEn ? 'Month: ' : 'মাস: '}
                {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)} ·{' '}
                {isEn
                  ? 'Native ZKTeco USB (.dat/.txt) & ZKBioTime Excel/CSV'
                  : 'অরিজিনাল ZKTeco USB (.dat/.txt) ও ZKBioTime Excel/CSV'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-sm">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Upload Zone */}
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-5 text-center space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-teal-50 border border-teal-200 text-teal-700">
              <Upload className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h4 className="font-bold text-slate-800 text-base">
                {isEn
                  ? 'Upload ZKTeco Punch File'
                  : 'ZKTeco বা বায়োমেট্রিক পাঞ্চ ফাইল নির্বাচন করুন'}
              </h4>
              <p className="text-xs text-slate-600 max-w-2xl mx-auto leading-relaxed">
                {isEn
                  ? 'Directly supports original ZKTeco USB attlog.dat / .txt / .log files, AttendGate Daily & ERP Punches CSV, and ZKBioTime / ZKTime.Net / Excel (.xlsx, .xls, .csv) exports.'
                  : 'সরাসরি অরিজিনাল ZKTeco USB (attlog.dat, 1_attlog.dat, .txt, .log), AttendGate / ERP পাঞ্চ CSV এবং ZKBioTime / ZKTime.Net / Excel (.xlsx, .xls, .csv) ফাইল সাপোর্ট করে।'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
              <label className="inline-flex min-h-[44px] w-full sm:w-auto cursor-pointer items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 shadow-xs">
                <Upload className="h-4 w-4 shrink-0" />
                <span className="truncate max-w-[220px]">
                  {loading
                    ? isEn
                      ? 'Reading file...'
                      : 'ফাইল পড়া হচ্ছে...'
                    : fileName
                      ? isEn
                        ? `Change File (${fileName})`
                        : `ফাইল বদলান (${fileName})`
                      : isEn
                        ? 'Choose Punch File'
                        : 'পাঞ্চ ফাইল আপলোড করুন'}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".dat,.txt,.log,.csv,.tsv,.xlsx,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleDownloadSampleDat}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <FileDown className="h-4 w-4 shrink-0 text-teal-700" />
                <span>
                  {isEn
                    ? 'Download Sample ZKTeco .dat'
                    : 'নমুনা ZKTeco .dat ডাউনলোড'}
                </span>
              </button>
            </div>
          </div>

          {/* Import Settings Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isEn ? 'Conflict Policy (Existing Attendance)' : 'বিদ্যমান হাজিরা নীতি'}
              </label>
              <select
                value={conflictPolicy}
                onChange={(e) => setConflictPolicy(e.target.value as ConflictPolicy)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="overwrite">
                  {isEn
                    ? 'Update existing attendance (Overwrite)'
                    : 'বিদ্যমান হাজিরা আপডেট করুন (Overwrite)'}
                </option>
                <option value="fill_missing">
                  {isEn
                    ? 'Fill blank days only (Keep manual edits)'
                    : 'শুধু ফাঁকা দিনের হাজিরা পূরণ করুন (Fill Missing Only)'}
                </option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isEn ? 'Ambiguous Date Format (DD/MM vs MM/DD)' : 'তারিখের ফরম্যাট (DD/MM বনাম MM/DD)'}
              </label>
              <select
                value={dateOrder}
                onChange={(e) =>
                  handleDateOrderChange(e.target.value as DateOrderPreference)
                }
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="auto_dmy">
                  {isEn
                    ? 'DD/MM/YYYY (Standard / Bangladesh)'
                    : 'DD/MM/YYYY (বাংলাদেশ / স্ট্যান্ডার্ড)'}
                </option>
                <option value="auto_mdy">
                  {isEn
                    ? 'MM/DD/YYYY (US Excel Export)'
                    : 'MM/DD/YYYY (US Excel ফরম্যাট)'}
                </option>
              </select>
            </div>
          </div>

          {/* Parsed Format & Stats Summary */}
          {parseResult && !parseResult.parseError && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                  <div className="text-[11px] font-medium text-slate-500">
                    {isEn ? 'Detected Format' : 'সনাক্তকৃত ফরম্যাট'}
                  </div>
                  <div className="text-xs font-bold text-slate-900 mt-0.5 leading-snug">
                    {isEn
                      ? parseResult.detectedFormatLabelEn
                      : parseResult.detectedFormatLabelBn}
                  </div>
                </div>
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 px-3 py-2.5">
                  <div className="text-[11px] font-medium text-teal-800">
                    {isEn ? 'Ready for Active Month' : 'চলতি মাসের প্রস্তুত রেকর্ড'}
                  </div>
                  <div className="font-mono-num text-base font-bold text-teal-900 mt-0.5">
                    {activeSummaries.length}{' '}
                    <span className="text-[11px] font-normal text-teal-700">
                      ({parseResult.totalRawLines} {isEn ? 'lines' : 'লাইন'})
                    </span>
                  </div>
                </div>
                <div
                  className={`rounded-lg border px-3 py-2.5 ${
                    parseResult.singlePunchCount > 0
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-600">
                    {isEn ? 'Single-Punch Days' : 'একক পাঞ্চ দিন'}
                  </div>
                  <div
                    className={`font-mono-num text-base font-bold mt-0.5 ${
                      parseResult.singlePunchCount > 0
                        ? 'text-amber-800'
                        : 'text-slate-800'
                    }`}
                  >
                    {parseResult.singlePunchCount}
                  </div>
                </div>
                <div
                  className={`rounded-lg border px-3 py-2.5 ${
                    parseResult.unmatchedIdentifiers.length > 0
                      ? 'border-rose-200 bg-rose-50/70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-600">
                    {isEn ? 'Unmatched Machine IDs' : 'অমিল মেশিন আইডি'}
                  </div>
                  <div
                    className={`font-mono-num text-base font-bold mt-0.5 ${
                      parseResult.unmatchedIdentifiers.length > 0
                        ? 'text-rose-700'
                        : 'text-slate-800'
                    }`}
                  >
                    {parseResult.unmatchedIdentifiers.length}
                  </div>
                </div>
              </div>

              {/* Out-of-month records info */}
              {parseResult.otherMonthSummariesCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-sky-600" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      {isEn
                        ? `${parseResult.otherMonthSummariesCount} day record(s) from other month(s) (${parseResult.otherMonthKeys.join(', ')}) were automatically excluded.`
                        : `অন্য মাসের (${parseResult.otherMonthKeys.join(', ')}) মোট ${parseResult.otherMonthSummariesCount}টি দিনের রেকর্ড স্বয়ংক্রিয়ভাবে বাদ দেওয়া হয়েছে।`}
                    </p>
                    {activeSummaries.length === 0 && (
                      <p className="text-sky-800">
                        {isEn
                          ? 'No records matched the currently selected month. Switch the active month from the top bar to import those dates.'
                          : 'বর্তমান নির্বাচিত মাসের কোনো রেকর্ড এই ফাইলে পাওয়া যায়নি। ওই তারিখগুলো ইমপোর্ট করতে উপরের বার থেকে সংশ্লিষ্ট মাস নির্বাচন করুন।'}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Unmatched IDs warning */}
              {parseResult.unmatchedIdentifiers.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      {isEn
                        ? `${parseResult.unmatchedIdentifiers.length} ZKTeco ID(s) did not match any employee: `
                        : `মোট ${parseResult.unmatchedIdentifiers.length}টি ZKTeco আইডির সাথে কোনো কর্মীর মিল পাওয়া যায়নি: `}
                      <span className="font-mono-num">
                        {parseResult.unmatchedIdentifiers.slice(0, 8).join(', ')}
                        {parseResult.unmatchedIdentifiers.length > 8
                          ? ` (+${parseResult.unmatchedIdentifiers.length - 8})`
                          : ''}
                      </span>
                    </p>
                    <p className="text-amber-800">
                      {isEn
                        ? 'Tip: Enter each employee’s ZKTeco Enroll ID in the "Punch Card ID" field inside Employee Management.'
                        : 'টিপস: কর্মী ব্যবস্থাপনায় গিয়ে সংশ্লিষ্ট কর্মীর প্রোফাইলে "Punch Card ID" ঘরে ZKTeco মেশিনের আইডিটি যুক্ত করুন।'}
                    </p>
                  </div>
                </div>
              )}

              {/* Superseded / ineffective punches info */}
              {parseResult.skippedSupersededCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-teal-600" />
                  <span>
                    {isEn
                      ? `${parseResult.skippedSupersededCount} superseded / ineffective punch row(s) were automatically excluded so only final effective punches are imported.`
                      : `${parseResult.skippedSupersededCount}টি পুরোনো/বাতিল (Superseded / Ineffective) পাঞ্চ স্বয়ংক্রিয়ভাবে বাদ দেওয়া হয়েছে এবং কেবল চূড়ান্ত কার্যকর পাঞ্চগুলো নেওয়া হয়েছে।`}
                  </span>
                </div>
              )}

              {/* Cross-day night-shift pairing info */}
              {(parseResult.crossDayPairedCount ?? 0) > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-900">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-indigo-600" />
                  <span>
                    {isEn
                      ? `${parseResult.crossDayPairedCount} night-shift record(s) automatically paired an evening IN punch with the next morning's OUT punch (+1d OUT).`
                      : `${parseResult.crossDayPairedCount}টি নাইট শিফট রেকর্ডে রাতের IN পাঞ্চের সাথে পরদিন সকালের OUT পাঞ্চ স্বয়ংক্রিয়ভাবে জোড়া লাগানো হয়েছে (+1d OUT)।`}
                  </span>
                </div>
              )}

              {/* Single-punch explanation */}
              {parseResult.singlePunchCount > 0 && (
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  <Info className="h-4 w-4 shrink-0 mt-0.5 text-slate-500" />
                  <span>
                    {isEn
                      ? `${parseResult.singlePunchCount} day record(s) have only 1 punch. Missing IN or OUT times are kept blank (never fabricated) so you can review them in Daily IN/OUT.`
                      : `${parseResult.singlePunchCount}টি রেকর্ডে মাত্র ১ বার পাঞ্চ পাওয়া গেছে। অনুপস্থিত ইন বা আউট টাইম ফাঁকা রাখা হয়েছে যাতে আপনি ডেইলি ইন-আউট শিটে সহজে যাচাই করতে পারেন।`}
                  </span>
                </div>
              )}

              {/* Preview Table */}
              {activeSummaries.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-900 text-sm">
                      {isEn
                        ? `Import Preview (${activeSummaries.length} daily records)`
                        : `ইমপোর্ট প্রিভিউ (মোট ${activeSummaries.length}টি দৈনিক রেকর্ড)`}
                    </h4>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                        <tr>
                          <th className="px-3 py-2.5">{isEn ? 'Date' : 'তারিখ'}</th>
                          <th className="px-3 py-2.5">
                            {isEn ? 'Employee ID' : 'কর্মী আইডি'}
                          </th>
                          <th className="px-3 py-2.5">{isEn ? 'Name' : 'নাম'}</th>
                          <th className="px-3 py-2.5">
                            {isEn ? 'IN Time' : 'ইন টাইম (IN)'}
                          </th>
                          <th className="px-3 py-2.5">
                            {isEn ? 'OUT Time' : 'আউট টাইম (OUT)'}
                          </th>
                          <th className="px-3 py-2.5 text-right">
                            {isEn ? 'Punches' : 'পাঞ্চ'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeSummaries.slice(0, 50).map((s) => (
                          <tr
                            key={`${s.employeeId}_${s.date}`}
                            className={`hover:bg-slate-50 ${
                              s.isSinglePunch ? 'bg-amber-50/40' : ''
                            }`}
                          >
                            <td className="font-mono-num px-3 py-2 font-medium whitespace-nowrap">
                              {s.date}
                            </td>
                            <td className="font-mono-num px-3 py-2 whitespace-nowrap">
                              <span className="font-bold text-teal-800">
                                {s.employeeId}
                              </span>
                              {s.punchCardId &&
                                s.punchCardId.toLowerCase() !==
                                  s.employeeId.toLowerCase() && (
                                  <span className="ml-1.5 text-[11px] text-slate-500">
                                    (#{s.punchCardId})
                                  </span>
                                )}
                            </td>
                            <td className="px-3 py-2 text-slate-900">
                              {s.employeeName}
                            </td>
                            <td className="font-mono-num px-3 py-2 font-semibold whitespace-nowrap">
                              {s.inTime ? (
                                <span className="text-emerald-700">{s.inTime}</span>
                              ) : (
                                <span className="text-amber-700 font-normal">
                                  {isEn ? 'Missing' : 'অনুপস্থিত'}
                                </span>
                              )}
                            </td>
                            <td className="font-mono-num px-3 py-2 font-semibold whitespace-nowrap">
                              {s.outTime ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="text-rose-700">{s.outTime}</span>
                                  {s.isCrossDayOut && (
                                    <span
                                      className="text-[11px] font-semibold text-indigo-700"
                                      title={
                                        s.outDate
                                          ? isEn
                                            ? `Paired from next day (${s.outDate})`
                                            : `পরের দিনের পাঞ্চ (${s.outDate})`
                                          : undefined
                                      }
                                    >
                                      +1d OUT
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-amber-700 font-normal">
                                  {isEn ? 'Missing' : 'অনুপস্থিত'}
                                </span>
                              )}
                            </td>
                            <td className="font-mono-num px-3 py-2 text-right whitespace-nowrap text-slate-700">
                              {s.punchCount} {isEn ? 'x' : 'বার'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {activeSummaries.length > 50 && (
                    <p className="text-xs text-slate-500 text-center">
                      {isEn
                        ? `Showing first 50 of ${activeSummaries.length} records.`
                        : `মোট ${activeSummaries.length}টি রেকর্ডের মধ্যে প্রথম ৫০টি দেখানো হচ্ছে।`}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row shrink-0 sm:items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50 px-4 sm:px-5 py-3.5">
          <div className="min-w-0 flex-1">
            {importProgress && importProgress.totalBatches > 1 && (
              <div className="space-y-1">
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
            )}
          </div>
          <div className="grid grid-cols-2 sm:flex shrink-0 items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              {isEn ? 'Cancel' : 'বাতিল করুন'}
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={activeSummaries.length === 0 || submitting || loading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 sm:px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 shadow-xs"
            >
              <Download className={`h-4 w-4 shrink-0 ${submitting ? 'animate-bounce' : ''}`} />
              <span className="truncate">
                {submitting
                  ? importProgress && importProgress.totalBatches > 1
                    ? isEn
                      ? `Syncing ${importProgress.batch}/${importProgress.totalBatches}...`
                      : `সিঙ্ক ${importProgress.batch}/${importProgress.totalBatches}...`
                    : isEn
                      ? 'Syncing...'
                      : 'সংরক্ষণ হচ্ছে...'
                  : isEn
                    ? 'Sync to Database'
                    : 'ডাটাবেসে সিঙ্ক করুন'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
