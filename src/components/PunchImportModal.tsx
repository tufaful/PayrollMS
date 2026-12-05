import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import {useRef, useState} from 'react';
import * as XLSX from 'xlsx';
import {apiFetch} from '../utils/authClient';
import {formatMonthLabel} from '../shared/formatters';
import type {
  AppSettings,
  Employee,
  MonthConfig,
  ShiftDefinition,
} from '../shared/payrollEngine';

interface PunchImportModalProps {
  open: boolean;
  settings: AppSettings;
  employees: Employee[];
  monthConfig: MonthConfig;
  shifts: ShiftDefinition[];
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

interface ParsedPunchRow {
  rowIdx: number;
  rawIdentifier: string;
  matchedEmployee?: Employee;
  date: string;
  time: string;
  punchType?: 'IN' | 'OUT';
  isValid: boolean;
  errorReason?: string;
}

interface ProcessedDaySummary {
  employeeId: string;
  employeeName: string;
  date: string;
  inTime: string;
  outTime: string;
  punchCount: number;
}

export default function PunchImportModal({
  open,
  settings,
  employees,
  monthConfig,
  shifts: _shifts,
  onClose,
  onSuccess,
}: PunchImportModalProps) {
  const isEn = settings.language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [parsedPunches, setParsedPunches] = useState<ParsedPunchRow[]>([]);
  const [daySummaries, setDaySummaries] = useState<ProcessedDaySummary[]>([]);
  const [unmatchedIdentifiers, setUnmatchedIdentifiers] = useState<string[]>([]);

  if (!open) return null;

  const empByCardId = new Map<string, Employee>();
  const empById = new Map<string, Employee>();
  employees.forEach((e) => {
    empById.set(e.employeeId.toLowerCase().trim(), e);
    if (e.punchCardId) {
      empByCardId.set(e.punchCardId.toLowerCase().trim(), e);
    }
  });

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    setSuccessMsg('');
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setLoading(true);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, {type: 'array'});
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {header: 1});

        if (rows.length < 2) {
          setErrorMsg(
            isEn
              ? 'Not enough data in file (missing header or rows).'
              : 'ফাইলে যথেষ্ট ডাটা নেই (হেডার বা রো অনুপস্থিত)।'
          );
          setLoading(false);
          return;
        }

        const headers = (rows[0] as unknown[]).map((h) => String(h || '').trim().toLowerCase());
        
        // Find column indices
        const idIdx = headers.findIndex((h) =>
          /id|emp|punch|card|no|code|badgenumber|userid/i.test(h)
        );
        const dateIdx = headers.findIndex((h) =>
          /date|day|time|timestamp|datetime/i.test(h)
        );
        const timeIdx = headers.findIndex((h) =>
          /time|hour|clock/i.test(h) && h !== 'date'
        );
        const typeIdx = headers.findIndex((h) =>
          /state|type|status|in\/out|io|mode/i.test(h)
        );

        if (idIdx === -1 || dateIdx === -1) {
          setErrorMsg(
            isEn
              ? 'Could not detect required columns (e.g., Employee ID / Punch ID and Date) in the file.'
              : 'ফাইলে প্রয়োজনীয় কলাম (যেমন Employee ID / Punch ID এবং Date) সনাক্ত করা যায়নি।'
          );
          setLoading(false);
          return;
        }

        const parsed: ParsedPunchRow[] = [];
        const unmatchedSet = new Set<string>();

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i] as unknown[];
          if (!r || r.length === 0) continue;

          const rawId = String(r[idIdx] ?? '').trim();
          if (!rawId) continue;

          let rawDateVal = String(r[dateIdx] ?? '').trim();
          let timeVal = timeIdx !== -1 ? String(r[timeIdx] ?? '').trim() : '';

          // If date column has full timestamp (e.g., "2026-12-01 08:30:00")
          let dateVal = rawDateVal;
          if (rawDateVal.includes(' ') || rawDateVal.includes('T')) {
            const parts = rawDateVal.split(/[\sT]+/);
            dateVal = parts[0];
            if (!timeVal && parts[1]) {
              timeVal = parts[1];
            }
          }

          // Normalize date to YYYY-MM-DD
          const dateMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(dateVal);
          let normalizedDate = dateVal;
          if (dateMatch) {
            normalizedDate = `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`;
          }

          // Normalize time to HH:MM
          let normalizedTime = '08:00';
          if (timeVal) {
            const timeMatch = /(\d{1,2}):(\d{2})/.exec(timeVal);
            if (timeMatch) {
              normalizedTime = `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
            }
          }

          // Determine punch type
          let punchType: 'IN' | 'OUT' | undefined = undefined;
          if (typeIdx !== -1) {
            const tStr = String(r[typeIdx] ?? '').toUpperCase();
            if (tStr.includes('IN') || tStr === '0' || tStr === 'C_IN') punchType = 'IN';
            else if (tStr.includes('OUT') || tStr === '1' || tStr === 'C_OUT') punchType = 'OUT';
          }

          const matched =
            empById.get(rawId.toLowerCase()) ||
            empByCardId.get(rawId.toLowerCase());

          if (!matched) {
            unmatchedSet.add(rawId);
          }

          parsed.push({
            rowIdx: i + 1,
            rawIdentifier: rawId,
            matchedEmployee: matched,
            date: normalizedDate,
            time: normalizedTime,
            punchType,
            isValid: Boolean(matched && normalizedDate),
            errorReason: !matched
              ? isEn
                ? 'Employee or punch ID mismatch'
                : 'শ্রমিক বা পাঞ্চ আইডি মিলছে না'
              : !normalizedDate
                ? isEn
                  ? 'Invalid date'
                  : 'তারিখ ভুল'
                : undefined,
          });
        }

        setParsedPunches(parsed);
        setUnmatchedIdentifiers(Array.from(unmatchedSet));

        // Group by employee and date to build summaries (Earliest IN, Latest OUT)
        const summaryMap = new Map<string, {employeeId: string; employeeName: string; date: string; times: string[]}>();
        for (const p of parsed) {
          if (!p.isValid || !p.matchedEmployee) continue;
          const key = `${p.matchedEmployee.employeeId}_${p.date}`;
          let cur = summaryMap.get(key);
          if (!cur) {
            cur = {
              employeeId: p.matchedEmployee.employeeId,
              employeeName: p.matchedEmployee.name,
              date: p.date,
              times: [],
            };
            summaryMap.set(key, cur);
          }
          cur.times.push(p.time);
        }

        const summaries: ProcessedDaySummary[] = Array.from(summaryMap.values()).map((s) => {
          s.times.sort();
          return {
            employeeId: s.employeeId,
            employeeName: s.employeeName,
            date: s.date,
            inTime: s.times[0] || '08:00',
            outTime: s.times[s.times.length - 1] || '17:00',
            punchCount: s.times.length,
          };
        });

        setDaySummaries(summaries);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to read file. Please upload a valid CSV or Excel file.'
              : 'ফাইল রিড করতে সমস্যা হয়েছে। সঠিক CSV বা Excel ফাইল আপলোড করুন।'
        );
      } finally {
        setLoading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleConfirmImport = async () => {
    if (daySummaries.length === 0) return;
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await apiFetch('/api/attendance/import-punch', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          monthKey: monthConfig.monthKey,
          summaries: daySummaries,
        }),
      });
      const data = (await res.json()) as {updatedCount?: number; error?: string};
      if (!res.ok) {
        setErrorMsg(
          data.error ||
            (isEn ? 'Failed to import punch data.' : 'পাঞ্চ ডাটা ইমপোর্ট ব্যর্থ হয়েছে।')
        );
        return;
      }

      const cnt = data.updatedCount || daySummaries.length;
      setSuccessMsg(
        isEn
          ? `Successfully updated attendance and IN/OUT times for ${cnt} day record(s)!`
          : `সফলভাবে ${cnt}টি দিনের হাজিরা ও ইন-আউট টাইম আপডেট করা হয়েছে!`
      );
      await onSuccess();
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch {
      setErrorMsg(
        isEn ? 'Could not connect to server.' : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
      );
    } finally {
      setSubmitting(false);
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
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-teal-400" />
            <div>
              <h3 className="text-base font-bold">
                {isEn
                  ? 'Biometric Punch Machine Import'
                  : 'বায়োমেট্রিক পাঞ্চ মেশিন ফাইল ইমপোর্ট (Punch Machine Import)'}
              </h3>
              <p className="text-xs text-slate-400">
                {isEn ? 'Month: ' : 'মাস: '}
                {formatMonthLabel(monthConfig.year, monthConfig.month, settings.language)} ·{' '}
                {isEn
                  ? 'ZKTeco or Excel/CSV Punch Log'
                  : 'ZKTeco বা Excel/CSV পাঞ্চ লগ'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label={isEn ? 'Close' : 'বন্ধ করুন'}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Upload Box */}
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 text-teal-800">
              <Upload className="h-6 w-6" />
            </div>
            <div>
              <h4 className="font-bold text-slate-800 text-base">
                {isEn ? 'Select Punch Log File' : 'পাঞ্চ লগ ফাইল নির্বাচন করুন'}
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                {isEn
                  ? 'Supported formats: .csv, .xlsx, .xls (must include Employee ID / Punch ID and Date/Time columns)'
                  : 'ফাইল ফরম্যাট: .csv, .xlsx, .xls (যাতে Employee ID / Punch ID এবং Date/Time কলাম থাকে)'}
              </p>
            </div>
            <div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 shadow-sm">
                <FileSpreadsheet className="h-4 w-4" />
                {fileName
                  ? isEn
                    ? `Change File (${fileName})`
                    : `ফাইল বদলান (${fileName})`
                  : isEn
                    ? 'Upload File'
                    : 'ফাইল আপলোড করুন'}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
            {fileName && (
              <div className="text-xs text-slate-600 font-mono">
                {isEn ? 'Selected File: ' : 'নির্বাচিত ফাইল: '}
                <span className="font-semibold text-slate-900">{fileName}</span>
              </div>
            )}
          </div>

          {/* Summary Preview */}
          {daySummaries.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-900 text-sm">
                  {isEn
                    ? `Import Preview (${daySummaries.length} daily attendance records ready)`
                    : `ইমপোর্ট প্রিভিউ (মোট ${daySummaries.length}টি দৈনিক হাজিরা রেকর্ড প্রস্তুত)`}
                </h4>
                {unmatchedIdentifiers.length > 0 && (
                  <span className="rounded bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                    {isEn
                      ? `Warning: ${unmatchedIdentifiers.length} unknown ID(s) not matched (${unmatchedIdentifiers.slice(0, 5).join(', ')}...)`
                      : `সতর্কতা: ${unmatchedIdentifiers.length}টি অজানা আইডি পাওয়া যায়নি (${unmatchedIdentifiers.slice(0, 5).join(', ')}...)`}
                  </span>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-700 font-semibold">
                    <tr>
                      <th className="px-3 py-2.5">{isEn ? 'Date' : 'তারিখ'}</th>
                      <th className="px-3 py-2.5">{isEn ? 'Employee ID' : 'শ্রমিক আইডি'}</th>
                      <th className="px-3 py-2.5">{isEn ? 'Name' : 'নাম'}</th>
                      <th className="px-3 py-2.5">{isEn ? 'IN Time' : 'ইন টাইম (IN)'}</th>
                      <th className="px-3 py-2.5">{isEn ? 'OUT Time' : 'আউট টাইম (OUT)'}</th>
                      <th className="px-3 py-2.5 text-right">
                        {isEn ? 'Punch Count' : 'পাঞ্চ সংখ্যা'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {daySummaries.slice(0, 50).map((s, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        <td className="font-mono-num px-3 py-2 font-medium">{s.date}</td>
                        <td className="font-mono-num px-3 py-2 text-teal-800 font-bold">{s.employeeId}</td>
                        <td className="px-3 py-2 text-slate-900">{s.employeeName}</td>
                        <td className="font-mono-num px-3 py-2 text-emerald-700 font-semibold">{s.inTime}</td>
                        <td className="font-mono-num px-3 py-2 text-rose-700 font-semibold">{s.outTime}</td>
                        <td className="font-mono-num px-3 py-2 text-right">
                          {s.punchCount} {isEn ? 'punches' : 'বার'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {daySummaries.length > 50 && (
                <p className="text-xs text-slate-500 text-center">
                  {isEn
                    ? `... and ${daySummaries.length - 50} more records.`
                    : `... এবং আরও ${daySummaries.length - 50}টি রেকর্ড।`}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {isEn ? 'Cancel' : 'বাতিল করুন'}
          </button>
          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={daySummaries.length === 0 || submitting || loading}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 shadow-sm"
          >
            <Download className={`h-4 w-4 ${submitting ? 'animate-bounce' : ''}`} />
            {submitting
              ? isEn
                ? 'Saving...'
                : 'সংরক্ষণ হচ্ছে...'
              : isEn
                ? 'Sync Attendance & IN/OUT to Database'
                : 'ডাটাবেসে হাজিরা ও ইন-আউট সিঙ্ক করুন'}
          </button>
        </div>
      </div>
    </div>
  );
}
