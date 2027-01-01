import type ExcelJS from 'exceljs';
import {neutralizeFormulaCell} from './exportUtils';
import {excelSerialToDateParts} from './spreadsheet';
import {
  ATTENDANCE_STATUS_INFO,
  BENGALI_WEEKDAYS,
  ENGLISH_WEEKDAYS,
  formatHours,
  formatMonthLabel,
} from '../shared/formatters';
import {
  getMonthCalendarStats,
  resolveEmployeeDayRoster,
  resolveShiftDefaultTimes,
  round2,
  type AppLanguage,
  type AppSettings,
  type AttendanceRecord,
  type AttendanceStatus,
  type Employee,
  type MonthConfig,
  type RosterEntry,
  type ShiftDefinition,
} from '../shared/payrollEngine';

export type UniversalImportFormat = 'row_per_day' | 'monthly_matrix' | 'punch_log';
export type ImportConflictMode = 'overwrite' | 'skip_existing';

export interface MatrixDateColumnMapping {
  colIdx: number;
  headerLabel: string;
  date: string;
}

export interface UniversalColumnMapping {
  employeeIdCol: number;
  dateCol: number;
  statusCol: number;
  inTimeCol: number;
  outTimeCol: number;
  regularOtCol: number;
  holidayOtCol: number;
  punchTimeCol: number;
  punchStateCol: number;
  matrixDateCols: MatrixDateColumnMapping[];
}

export interface ParsedAttendanceImportRow {
  rowNum: number;
  date: string;
  employeeId: string;
  matchedEmployee?: Employee;
  status?: AttendanceStatus;
  inTime: string;
  outTime: string;
  regularOtHours?: number;
  holidayOtHours?: number;
  isValid: boolean;
  errorReason?: string;
  isDuplicate?: boolean;
  isMonthLocked?: boolean;
  sourceNote?: string;
}

export interface UniversalParseResult {
  rows: ParsedAttendanceImportRow[];
  blankSkippedCount: number;
  duplicateCount: number;
  unmatchedIds: string[];
  lockedMonthsFound: string[];
  rawPunchCount: number;
}

export function normalizeHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[\s_()৳/.-]+/g, '')
    .trim();
}

export function buildFullMonthCalendarDays(
  monthConfig: MonthConfig,
  language: AppLanguage = 'bn'
) {
  const calStats = getMonthCalendarStats(
    monthConfig.year,
    monthConfig.month,
    monthConfig.weeklyHolidays,
    monthConfig.payableDaysMode,
    monthConfig.customPayableDays
  );
  const days: Array<{
    day: number;
    date: string;
    weekday: string;
    weekdayBn: string;
    isWeeklyHoliday: boolean;
  }> = [];

  for (let d = 1; d <= calStats.totalCalendarDays; d++) {
    const dateObj = new Date(monthConfig.year, monthConfig.month - 1, d);
    const dow = dateObj.getDay();
    const ymd = `${monthConfig.year}-${String(monthConfig.month).padStart(2, '0')}-${String(
      d
    ).padStart(2, '0')}`;
    days.push({
      day: d,
      date: ymd,
      weekday: (language === 'en' ? ENGLISH_WEEKDAYS : BENGALI_WEEKDAYS)[dow],
      weekdayBn: BENGALI_WEEKDAYS[dow],
      isWeeklyHoliday: monthConfig.weeklyHolidays.includes(dow),
    });
  }
  return days;
}

export function parseExcelOrTextDate(raw: unknown, defaultMonthKey: string): string | null {
  if (raw === undefined || raw === null) return null;

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw >= 1 && raw <= 31 && Number.isInteger(raw)) {
      return `${defaultMonthKey}-${String(raw).padStart(2, '0')}`;
    }
    const parsed = excelSerialToDateParts(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
    return null;
  }

  let s = String(raw).trim();
  if (!s) return null;

  // Strip trailing weekday annotation e.g. "2026-12-01 (মঙ্গল)" or "01 (মঙ্গল)"
  s = s.replace(/\s*\([^)]*\)\s*$/, '').trim();

  // If timestamp e.g. "2026-12-01 08:30:00" or "2026-12-01T08:30:00"
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}[\sT]+/.test(s)) {
    s = s.split(/[\sT]+/)[0];
  } else if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}[\sT]+/.test(s)) {
    s = s.split(/[\sT]+/)[0];
  }

  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (iso) {
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${iso[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${dmy[3]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  if (/^\d{1,2}$/.test(s)) {
    const d = Number(s);
    if (d >= 1 && d <= 31) {
      return `${defaultMonthKey}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM or DD-MM without year -> assume year from defaultMonthKey
  const dmShort = /^(\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (dmShort) {
    const d = Number(dmShort[1]);
    const m = Number(dmShort[2]);
    const [yr] = defaultMonthKey.split('-');
    if (yr && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${yr}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseExcelOrTextTime(
  raw: unknown,
  language: AppLanguage = 'bn'
): {value: string; error?: string} {
  const isEn = language === 'en';
  if (raw === undefined || raw === null) return {value: ''};

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return {
      value: `${String(raw.getHours()).padStart(2, '0')}:${String(raw.getMinutes()).padStart(2, '0')}`,
    };
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const frac = raw >= 0 && raw < 1 ? raw : raw - Math.floor(raw);
    const totalMinutes = Math.round(frac * 24 * 60);
    const hh = Math.floor(totalMinutes / 60) % 24;
    const mm = totalMinutes % 60;
    return {value: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`};
  }

  let s = String(raw).trim();
  if (!s || s === '-' || s === '--' || s === '--:--') return {value: ''};

  // Extract time part if full timestamp was passed
  const tsMatch = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}[\sT]+(.+)$/.exec(s);
  if (tsMatch) {
    s = tsMatch[1].trim();
  } else {
    const dmyTs = /^\d{1,2}[-/]\d{1,2}[-/]\d{4}[\sT]+(.+)$/.exec(s);
    if (dmyTs) s = dmyTs[1].trim();
  }

  const ampm = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i.exec(s);
  if (ampm) {
    let hh = Number(ampm[1]);
    const mm = Number(ampm[2]);
    const period = ampm[3].toUpperCase();
    if (hh < 1 || hh > 12 || mm < 0 || mm > 59) {
      return {value: '', error: isEn ? `Invalid time: "${s}"` : `অবৈধ সময়: "${s}"`};
    }
    if (period === 'PM' && hh !== 12) hh += 12;
    if (period === 'AM' && hh === 12) hh = 0;
    return {value: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`};
  }

  const m24 = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s);
  if (m24) {
    const hh = Number(m24[1]);
    const mm = Number(m24[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      return {value: '', error: isEn ? `Invalid time: "${s}"` : `অবৈধ সময়: "${s}"`};
    }
    return {value: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`};
  }

  return {
    value: '',
    error: isEn ? `Invalid time format: "${s}"` : `অবৈধ সময় ফরম্যাট: "${s}"`,
  };
}

export function parseAttendanceStatus(raw: unknown): AttendanceStatus | null {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (!s || s === '-' || s === '--') return null;
  if (s === 'P' || s.startsWith('PRESENT') || s.includes('উপস্থিত')) return 'P';
  if (s === 'A' || s.startsWith('ABSENT') || s.includes('অনুপস্থিত')) return 'A';
  if (s === 'H' || s.startsWith('HALF') || s.includes('অর্ধদিবস')) return 'H';
  if (s === 'W' || s.startsWith('WEEKLY') || s.includes('সাপ্তাহিক')) return 'W';
  if (s === 'L' || s.startsWith('LEAVE') || s.includes('সবেতন')) return 'L';
  if (s === 'G' || s.startsWith('GOV') || s.startsWith('PUBLIC') || s.includes('সরকারি')) return 'G';
  return null;
}

export function parseOptionalHours(
  raw: unknown,
  language: AppLanguage = 'bn'
): {provided: boolean; value?: number; error?: string} {
  const isEn = language === 'en';
  if (raw === undefined || raw === null) return {provided: false};
  const s = String(raw).trim();
  if (!s || s === '-' || s === '--') return {provided: false};
  const cleaned = s.replace(/[,\s]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 24) {
    return {
      provided: true,
      error: isEn ? `OT hours must be 0–24 ("${s}")` : `OT ঘণ্টা ০-২৪ হতে হবে ("${s}")`,
    };
  }
  return {provided: true, value: round2(n)};
}

/**
 * Parses a Monthly Matrix cell string, supporting:
 * - Bare status: "P", "A", "H", "W", "L", "G"
 * - Bare time range: "08:00-17:30" or "08:00 - 17:30"
 * - App export compound string: "P (08:05-17:30 | OT:1.5 | L:5m)"
 */
export function parseMatrixCellValue(
  raw: unknown,
  language: AppLanguage = 'bn'
): {
  isEmpty: boolean;
  status?: AttendanceStatus;
  inTime: string;
  outTime: string;
  regularOtHours?: number;
  holidayOtHours?: number;
  error?: string;
} {
  const isEn = language === 'en';
  const str = String(raw ?? '').trim();
  if (!str || str === '-' || str === '--') {
    return {isEmpty: true, inTime: '', outTime: ''};
  }

  // Case 1: Bare status code or Bengali/English label
  const directStatus = parseAttendanceStatus(str);
  if (directStatus) {
    return {isEmpty: false, status: directStatus, inTime: '', outTime: ''};
  }

  // Case 2: Compound format e.g. "P (08:05-17:30 | OT:1.5 | L:5m)"
  const compoundMatch = /^([PAHWLG])\s*\(([^)]+)\)$/i.exec(str);
  if (compoundMatch) {
    const status = compoundMatch[1].toUpperCase() as AttendanceStatus;
    const inner = compoundMatch[2];
    const segments = inner.split('|').map((p) => p.trim());
    let inTime = '';
    let outTime = '';
    let otVal: number | undefined = undefined;

    for (const seg of segments) {
      const timeRange = /^(\d{1,2}:\d{2}|--:--)\s*-\s*(\d{1,2}:\d{2}|--:--)$/.exec(seg);
      if (timeRange) {
        if (timeRange[1] !== '--:--') {
          const pIn = parseExcelOrTextTime(timeRange[1], language);
          if (pIn.error) return {isEmpty: false, inTime: '', outTime: '', error: pIn.error};
          inTime = pIn.value;
        }
        if (timeRange[2] !== '--:--') {
          const pOut = parseExcelOrTextTime(timeRange[2], language);
          if (pOut.error) return {isEmpty: false, inTime: '', outTime: '', error: pOut.error};
          outTime = pOut.value;
        }
        continue;
      }
      const otMatch = /^OT\s*:\s*([0-9.]+)$/i.exec(seg);
      if (otMatch) {
        const parsedOt = parseOptionalHours(otMatch[1], language);
        if (parsedOt.error) {
          return {isEmpty: false, inTime: '', outTime: '', error: parsedOt.error};
        }
        if (parsedOt.provided) otVal = parsedOt.value;
      }
    }

    const isHol = status === 'W' || status === 'G';
    return {
      isEmpty: false,
      status,
      inTime: status === 'A' ? '' : inTime,
      outTime: status === 'A' ? '' : outTime,
      regularOtHours: status === 'A' ? 0 : isHol ? undefined : otVal,
      holidayOtHours: status === 'A' ? 0 : isHol ? otVal : undefined,
    };
  }

  // Case 3: Bare time range "08:00-17:00"
  const bareRange = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(str);
  if (bareRange) {
    const pIn = parseExcelOrTextTime(bareRange[1], language);
    const pOut = parseExcelOrTextTime(bareRange[2], language);
    if (pIn.error || pOut.error) {
      return {isEmpty: false, inTime: '', outTime: '', error: pIn.error || pOut.error};
    }
    return {isEmpty: false, status: 'P', inTime: pIn.value, outTime: pOut.value};
  }

  return {
    isEmpty: false,
    inTime: '',
    outTime: '',
    error: isEn ? `Invalid matrix cell: "${str}"` : `অবৈধ ম্যাট্রিক্স সেল: "${str}"`,
  };
}

export function detectBestHeaderRow(matrix: unknown[][], defaultMonthKey: string): number {
  const maxScan = Math.min(matrix.length, 10);
  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r] || [];
    const cells = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (cells.length < 2) continue;

    let score = 0;
    let dateColCount = 0;
    for (const c of cells) {
      const norm = normalizeHeaderKey(c);
      if (
        norm.includes('employeeid') ||
        norm.includes('empid') ||
        norm.includes('punchcard') ||
        norm.includes('কর্মীআইডি') ||
        norm.includes('পাঞ্চকার্ড') ||
        norm.includes('badgenumber') ||
        norm === 'id'
      ) {
        score += 5;
      } else if (
        norm.includes('date') ||
        norm.includes('তারিখ') ||
        norm.includes('status') ||
        norm.includes('অবস্থা') ||
        norm.includes('intime') ||
        norm.includes('outtime') ||
        norm.includes('punchtime') ||
        norm.includes('ইনটাইম') ||
        norm.includes('আউটটাইম') ||
        norm.includes('regularot') ||
        norm.includes('name') ||
        norm.includes('নাম')
      ) {
        score += 2;
      }
      if (parseExcelOrTextDate(c, defaultMonthKey)) {
        dateColCount += 1;
      }
    }
    if (dateColCount >= 4) score += dateColCount * 2;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  return bestIdx;
}

export function autoDetectColumnMapping(
  headers: string[],
  defaultMonthKey: string
): UniversalColumnMapping {
  const matchHeader = (patterns: RegExp[]): number => {
    for (const rx of patterns) {
      const idx = headers.findIndex((h) => rx.test(h.trim()));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const employeeIdCol = matchHeader([
    /^employee\s*\/?\s*punch\s*id$/i,
    /^employee\s*id$/i,
    /^emp\s*id$/i,
    /^কর্মী\s*আইডি$/i,
    /^punch\s*card$/i,
    /^পাঞ্চ\s*কার্ড$/i,
    /employee.*id|emp.*id|badge|userid|card.*no|কর্মী.*আইডি|পাঞ্চ.*আইডি/i,
    /^id$/i,
  ]);

  const dateCol = matchHeader([
    /^date\s*\(yyyy-mm-dd\)$/i,
    /^date$/i,
    /^তারিখ$/i,
    /datetime|timestamp|punch.*date|তারিখ/i,
    /^day$/i,
  ]);

  const statusCol = matchHeader([
    /^status\s*\(/i,
    /^status$/i,
    /^অবস্থা\s*\(status\)$/i,
    /^অবস্থা$/i,
    /স্ট্যাটাস|attendance.*status/i,
  ]);

  const inTimeCol = matchHeader([
    /^in\s*time/i,
    /^ইন\s*টাইম$/i,
    /^check\s*in/i,
    /^clock\s*in/i,
    /^in$/i,
    /প্রবেশ/i,
  ]);

  const outTimeCol = matchHeader([
    /^out\s*time/i,
    /^আউট\s*টাইম$/i,
    /^check\s*out/i,
    /^clock\s*out/i,
    /^out$/i,
    /বাহির/i,
  ]);

  const regularOtCol = matchHeader([
    /^regular\s*ot/i,
    /^reg\.?\s*ot/i,
    /^নিয়মিত\s*ot/i,
    /^ot\s*\(hours?\)$/i,
    /^ot$/i,
  ]);

  const holidayOtCol = matchHeader([
    /^holiday\s*ot/i,
    /^hol\.?\s*ot/i,
    /^ছুটির\s*ot/i,
  ]);

  const punchTimeCol = matchHeader([
    /^punch\s*time/i,
    /^time$/i,
    /^সময়$/i,
    /clock|hour|time/i,
  ]);

  const punchStateCol = matchHeader([
    /^state\s*\(in\/out\)$/i,
    /^state$/i,
    /^punch\s*type$/i,
    /^in\/out$/i,
    /^mode$/i,
    /^type$/i,
    /^i\/o$/i,
    /পাঞ্চ.*ধরন/i,
  ]);

  const matrixDateCols: MatrixDateColumnMapping[] = [];
  headers.forEach((h, colIdx) => {
    // Avoid misidentifying an Employee ID or numeric summary header as a day column
    if (
      colIdx === employeeIdCol ||
      /id|নাম|name|বিভাগ|department|পদবি|designation|section|লাইন|উপস্থিত|অনুপস্থিত|অর্ধদিবস|ছুটি|কার্যকর|নাইট|বিলম্ব|ot|মোট|total/i.test(
        h
      )
    ) {
      return;
    }
    const parsed = parseExcelOrTextDate(h, defaultMonthKey);
    if (parsed) {
      matrixDateCols.push({
        colIdx,
        headerLabel: h,
        date: parsed,
      });
    }
  });

  return {
    employeeIdCol,
    dateCol,
    statusCol,
    inTimeCol,
    outTimeCol,
    regularOtCol,
    holidayOtCol,
    punchTimeCol: punchTimeCol !== -1 ? punchTimeCol : inTimeCol,
    punchStateCol,
    matrixDateCols,
  };
}

export function detectImportFormat(
  headers: string[],
  mapping: UniversalColumnMapping
): UniversalImportFormat {
  if (mapping.matrixDateCols.length >= 4 && mapping.employeeIdCol !== -1) {
    return 'monthly_matrix';
  }
  const hasExplicitStatusOrOt =
    mapping.statusCol !== -1 ||
    mapping.regularOtCol !== -1 ||
    mapping.holidayOtCol !== -1 ||
    (mapping.inTimeCol !== -1 && mapping.outTimeCol !== -1);

  if (
    !hasExplicitStatusOrOt &&
    (mapping.punchStateCol !== -1 ||
      headers.some((h) => /punch|badge|timestamp|clock|state|i\/o/i.test(h)))
  ) {
    return 'punch_log';
  }
  return 'row_per_day';
}

export function parseUniversalAttendanceRows(params: {
  matrix: unknown[][];
  headerRowIdx: number;
  format: UniversalImportFormat;
  mapping: UniversalColumnMapping;
  defaultMonthKey: string;
  empByLookup: Map<string, Employee>;
  lockedMonthSet: Set<string>;
  language?: AppLanguage;
}): UniversalParseResult {
  const {
    matrix,
    headerRowIdx,
    format,
    mapping,
    defaultMonthKey,
    empByLookup,
    lockedMonthSet,
    language = 'bn',
  } = params;
  const isEn = language === 'en';

  const rows: ParsedAttendanceImportRow[] = [];
  let blankSkippedCount = 0;
  const unmatchedSet = new Set<string>();
  const lockedFound = new Set<string>();
  let rawPunchCount = 0;

  const getCell = (row: unknown[], colIdx: number): unknown =>
    colIdx >= 0 && colIdx < row.length ? row[colIdx] : '';

  if (format === 'row_per_day') {
    for (let rIdx = headerRowIdx + 1; rIdx < matrix.length; rIdx++) {
      const r = matrix[rIdx] || [];
      if (r.every((cell) => String(cell ?? '').trim() === '')) {
        continue;
      }

      const rawId = String(getCell(r, mapping.employeeIdCol) ?? '').trim();
      const rawDate = getCell(r, mapping.dateCol);
      const rawStatus = getCell(r, mapping.statusCol);
      const rawIn = getCell(r, mapping.inTimeCol);
      const rawOut = getCell(r, mapping.outTimeCol);
      const rawReg = getCell(r, mapping.regularOtCol);
      const rawHol = getCell(r, mapping.holidayOtCol);

      // Skip blank template rows gracefully (status, in, out, regularOt, holidayOt all empty)
      const hasAnyAttendanceData = [rawStatus, rawIn, rawOut, rawReg, rawHol].some((v) => {
        const s = String(v ?? '').trim();
        return s !== '' && s !== '-' && s !== '--' && s !== '--:--';
      });
      if (!hasAnyAttendanceData && rawId && rawDate !== '') {
        blankSkippedCount += 1;
        continue;
      }

      const rowNum = rIdx + 1;
      const parsedDate = parseExcelOrTextDate(rawDate, defaultMonthKey);

      if (!rawId) {
        rows.push({
          rowNum,
          date: parsedDate || '',
          employeeId: '',
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason: isEn ? 'Employee ID is empty' : 'কর্মী আইডি খালি',
        });
        continue;
      }

      const matchedEmployee = empByLookup.get(rawId.toLowerCase());
      if (!matchedEmployee) {
        unmatchedSet.add(rawId);
        rows.push({
          rowNum,
          date: parsedDate || '',
          employeeId: rawId,
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason: isEn ? `ID "${rawId}" not found` : `আইডি "${rawId}" পাওয়া যায়নি`,
        });
        continue;
      }

      if (!parsedDate) {
        rows.push({
          rowNum,
          date: '',
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason: isEn ? 'Valid date (YYYY-MM-DD) missing' : 'সঠিক তারিখ (YYYY-MM-DD) নেই',
        });
        continue;
      }

      const monthKey = parsedDate.slice(0, 7);
      const isMonthLocked = lockedMonthSet.has(monthKey);
      if (isMonthLocked) lockedFound.add(monthKey);

      const inParsed = parseExcelOrTextTime(rawIn, language);
      const outParsed = parseExcelOrTextTime(rawOut, language);
      if (inParsed.error || outParsed.error) {
        rows.push({
          rowNum,
          date: parsedDate,
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          inTime: '',
          outTime: '',
          isValid: false,
          isMonthLocked,
          errorReason: inParsed.error || outParsed.error,
        });
        continue;
      }

      const statusStr = String(rawStatus ?? '').trim();
      let status: AttendanceStatus | null = parseAttendanceStatus(rawStatus);
      if (!statusStr || statusStr === '-' || statusStr === '--') {
        status = 'P';
      } else if (!status) {
        rows.push({
          rowNum,
          date: parsedDate,
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          inTime: '',
          outTime: '',
          isValid: false,
          isMonthLocked,
          errorReason: isEn
            ? `Invalid status: "${statusStr}"`
            : `অবৈধ স্ট্যাটাস: "${statusStr}"`,
        });
        continue;
      }

      const regParsed = parseOptionalHours(rawReg, language);
      const holParsed = parseOptionalHours(rawHol, language);
      if (regParsed.error || holParsed.error) {
        rows.push({
          rowNum,
          date: parsedDate,
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          status,
          inTime: inParsed.value,
          outTime: outParsed.value,
          isValid: false,
          isMonthLocked,
          errorReason: regParsed.error || holParsed.error,
        });
        continue;
      }

      rows.push({
        rowNum,
        date: parsedDate,
        employeeId: matchedEmployee.employeeId,
        matchedEmployee,
        status,
        inTime: status === 'A' ? '' : inParsed.value,
        outTime: status === 'A' ? '' : outParsed.value,
        regularOtHours: status === 'A' ? 0 : regParsed.provided ? regParsed.value : undefined,
        holidayOtHours: status === 'A' ? 0 : holParsed.provided ? holParsed.value : undefined,
        isValid: !isMonthLocked,
        isMonthLocked,
        errorReason: isMonthLocked
          ? isEn
            ? `Month ${monthKey} is locked`
            : `${monthKey} মাস লক করা`
          : undefined,
      });
    }
  } else if (format === 'monthly_matrix') {
    for (let rIdx = headerRowIdx + 1; rIdx < matrix.length; rIdx++) {
      const r = matrix[rIdx] || [];
      if (r.every((cell) => String(cell ?? '').trim() === '')) continue;

      const rawId = String(getCell(r, mapping.employeeIdCol) ?? '').trim();
      if (!rawId) continue;

      const matchedEmployee = empByLookup.get(rawId.toLowerCase());
      const rowNum = rIdx + 1;

      if (!matchedEmployee) {
        unmatchedSet.add(rawId);
        rows.push({
          rowNum,
          date: defaultMonthKey,
          employeeId: rawId,
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason: isEn ? `ID "${rawId}" not found` : `আইডি "${rawId}" পাওয়া যায়নি`,
        });
        continue;
      }

      for (const dCol of mapping.matrixDateCols) {
        const rawCell = getCell(r, dCol.colIdx);
        const parsedCell = parseMatrixCellValue(rawCell, language);
        if (parsedCell.isEmpty) {
          blankSkippedCount += 1;
          continue;
        }

        const monthKey = dCol.date.slice(0, 7);
        const isMonthLocked = lockedMonthSet.has(monthKey);
        if (isMonthLocked) lockedFound.add(monthKey);

        if (parsedCell.error || !parsedCell.status) {
          rows.push({
            rowNum,
            date: dCol.date,
            employeeId: matchedEmployee.employeeId,
            matchedEmployee,
            inTime: '',
            outTime: '',
            isValid: false,
            isMonthLocked,
            errorReason: parsedCell.error || (isEn ? 'Invalid matrix data' : 'অবৈধ ম্যাট্রিক্স ডাটা'),
          });
          continue;
        }

        rows.push({
          rowNum,
          date: dCol.date,
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          status: parsedCell.status,
          inTime: parsedCell.inTime,
          outTime: parsedCell.outTime,
          regularOtHours: parsedCell.regularOtHours,
          holidayOtHours: parsedCell.holidayOtHours,
          isValid: !isMonthLocked,
          isMonthLocked,
          errorReason: isMonthLocked
            ? isEn
              ? `Month ${monthKey} is locked`
              : `${monthKey} মাস লক করা`
            : undefined,
        });
      }
    }
  } else {
    // punch_log: group raw punches by (employeeId, date)
    interface PunchGroup {
      employee: Employee;
      date: string;
      firstRowNum: number;
      allTimes: string[];
      inTimes: string[];
      outTimes: string[];
    }
    const groups = new Map<string, PunchGroup>();

    for (let rIdx = headerRowIdx + 1; rIdx < matrix.length; rIdx++) {
      const r = matrix[rIdx] || [];
      if (r.every((cell) => String(cell ?? '').trim() === '')) continue;

      const rawId = String(getCell(r, mapping.employeeIdCol) ?? '').trim();
      if (!rawId) continue;

      const rowNum = rIdx + 1;
      const matchedEmployee = empByLookup.get(rawId.toLowerCase());
      const rawDate = getCell(r, mapping.dateCol);
      const parsedDate = parseExcelOrTextDate(rawDate, defaultMonthKey);

      if (!matchedEmployee) {
        unmatchedSet.add(rawId);
        rows.push({
          rowNum,
          date: parsedDate || '',
          employeeId: rawId,
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason: isEn ? `ID "${rawId}" not found` : `আইডি "${rawId}" পাওয়া যায়নি`,
        });
        continue;
      }

      if (!parsedDate) {
        rows.push({
          rowNum,
          date: '',
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason: isEn ? 'Valid date not found' : 'সঠিক তারিখ পাওয়া যায়নি',
        });
        continue;
      }

      // Extract time from punchTimeCol (or fallback to dateCol if full timestamp)
      const rawTimeCell =
        mapping.punchTimeCol >= 0 ? getCell(r, mapping.punchTimeCol) : rawDate;
      const timeParsed = parseExcelOrTextTime(
        String(rawTimeCell ?? '').trim() !== '' ? rawTimeCell : rawDate,
        language
      );
      if (timeParsed.error || !timeParsed.value) {
        rows.push({
          rowNum,
          date: parsedDate,
          employeeId: matchedEmployee.employeeId,
          matchedEmployee,
          inTime: '',
          outTime: '',
          isValid: false,
          errorReason:
            timeParsed.error ||
            (isEn ? 'Punch time (HH:mm) not found' : 'পাঞ্চ সময় (HH:mm) পাওয়া যায়নি'),
        });
        continue;
      }

      rawPunchCount += 1;
      const stateRaw =
        mapping.punchStateCol >= 0
          ? String(getCell(r, mapping.punchStateCol) ?? '')
              .trim()
              .toUpperCase()
          : '';
      const isInHint =
        stateRaw === 'IN' || stateRaw === '0' || stateRaw === 'C_IN' || stateRaw.includes('CHECK IN');
      const isOutHint =
        stateRaw === 'OUT' || stateRaw === '1' || stateRaw === 'C_OUT' || stateRaw.includes('CHECK OUT');

      const key = `${matchedEmployee.employeeId}__${parsedDate}`;
      let grp = groups.get(key);
      if (!grp) {
        grp = {
          employee: matchedEmployee,
          date: parsedDate,
          firstRowNum: rowNum,
          allTimes: [],
          inTimes: [],
          outTimes: [],
        };
        groups.set(key, grp);
      }
      grp.allTimes.push(timeParsed.value);
      if (isInHint) grp.inTimes.push(timeParsed.value);
      if (isOutHint) grp.outTimes.push(timeParsed.value);
    }

    const sortedGroups = Array.from(groups.values()).sort((a, b) =>
      a.date === b.date
        ? a.employee.employeeId.localeCompare(b.employee.employeeId)
        : a.date.localeCompare(b.date)
    );

    for (const grp of sortedGroups) {
      grp.allTimes.sort();
      grp.inTimes.sort();
      grp.outTimes.sort();

      const inTime = grp.inTimes[0] || grp.allTimes[0] || '';
      const outTime =
        grp.outTimes.length > 0
          ? grp.outTimes[grp.outTimes.length - 1]
          : grp.allTimes.length > 1
            ? grp.allTimes[grp.allTimes.length - 1]
            : '';

      const monthKey = grp.date.slice(0, 7);
      const isMonthLocked = lockedMonthSet.has(monthKey);
      if (isMonthLocked) lockedFound.add(monthKey);

      rows.push({
        rowNum: grp.firstRowNum,
        date: grp.date,
        employeeId: grp.employee.employeeId,
        matchedEmployee: grp.employee,
        status: 'P',
        inTime,
        outTime,
        isValid: !isMonthLocked,
        isMonthLocked,
        errorReason: isMonthLocked
          ? isEn
            ? `Month ${monthKey} is locked`
            : `${monthKey} মাস লক করা`
          : undefined,
        sourceNote: isEn
          ? `From ${grp.allTimes.length} punch(es)`
          : `${grp.allTimes.length}টি পাঞ্চ থেকে`,
      });
    }
  }

  // Mark duplicate (employeeId + date) entries among valid rows
  const seenKeys = new Map<string, number>();
  let duplicateCount = 0;
  rows.forEach((row) => {
    if (!row.isValid || !row.date || !row.employeeId) return;
    const key = `${row.employeeId}__${row.date}`;
    const count = (seenKeys.get(key) || 0) + 1;
    seenKeys.set(key, count);
    if (count > 1) {
      row.isDuplicate = true;
      duplicateCount += 1;
    }
  });

  return {
    rows,
    blankSkippedCount,
    duplicateCount,
    unmatchedIds: Array.from(unmatchedSet),
    lockedMonthsFound: Array.from(lockedFound),
    rawPunchCount,
  };
}

function addInstructionsSheet(
  workbook: ExcelJS.Workbook,
  params: {
    templateFormat: UniversalImportFormat;
    monthLabel: string;
    monthKey: string;
    totalDays: number;
    employeeCount: number;
    companyName: string;
    language: AppLanguage;
  }
) {
  const isEn = params.language === 'en';
  const guide = workbook.addWorksheet(isEn ? 'Instructions' : 'নির্দেশিকা (Instructions)');
  guide.columns = [
    {width: 28},
    {width: 34},
    {width: 58},
  ];

  const titleRow = guide.addRow([
    isEn
      ? `${params.companyName || 'Company'} — Universal Attendance Import Guide`
      : `${params.companyName || 'প্রতিষ্ঠান'} — সর্বজনীন হাজিরা ইমপোর্ট নির্দেশিকা (Universal Attendance Guide)`,
  ]);
  titleRow.font = {bold: true, size: 13, color: {argb: 'FF0F766E'}};
  guide.mergeCells('A1:C1');

  guide.addRow([
    isEn ? 'Active Month Period' : 'টেমপ্লেট সময়কাল (Active Month)',
    `${params.monthLabel} (${params.monthKey})`,
    isEn
      ? `1 Full Month (${params.totalDays} days) — Day 1 to ${params.totalDays}`
      : `১ পূর্ণ মাস (${params.totalDays} দিন) — ১ থেকে ${params.totalDays} তারিখ পর্যন্ত`,
  ]);
  guide.addRow([
    isEn ? 'Filtered Employee Scope' : 'অন্তর্ভুক্ত কর্মী (Filtered Scope)',
    isEn ? `${params.employeeCount} filtered employee(s)` : `${params.employeeCount} জন ফিল্টারকৃত কর্মী`,
    isEn
      ? 'Generated strictly from active department/section/search filters on the Attendance page'
      : 'মূল হাজিরা পেজের সক্রিয় ফিল্টার (বিভাগ/সেকশন/সার্চ) অনুযায়ী কেবল বাছাইকৃত কর্মীদের নিয়ে তৈরি',
  ]);
  guide.addRow([
    isEn ? 'Selected Template Format' : 'নির্বাচিত টেমপ্লেট ফরম্যাট',
    isEn
      ? params.templateFormat === 'row_per_day'
        ? 'Row-per-Day'
        : params.templateFormat === 'monthly_matrix'
          ? 'Monthly Matrix'
          : 'Raw Punch Log'
      : params.templateFormat === 'row_per_day'
        ? 'Row-per-Day (দৈনিক সারি)'
        : params.templateFormat === 'monthly_matrix'
          ? 'Monthly Matrix (মাসিক ম্যাট্রিক্স)'
          : 'Raw Punch Log (বায়োমেট্রিক পাঞ্চ লগ)',
    isEn
      ? 'The importer auto-detects all 3 formats and supports manual column mapping'
      : 'ইমপোর্ট করার সময় সিস্টেম স্বয়ংক্রিয়ভাবে ৩টি ফরম্যাটই চিনতে পারে ও ম্যানুয়াল ম্যাপিং সাপোর্ট করে',
  ]);

  guide.addRow([]);
  const sec1 = guide.addRow(
    isEn
      ? ['Attendance Status Codes', 'Meaning', 'Description & Behavior']
      : ['হাজিরা স্ট্যাটাস কোড (Status Codes)', 'অর্থ (বাংলা / English)', 'বিবরণ ও ব্যবহার']
  );
  sec1.eachCell((cell) => {
    cell.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF0F766E'}};
  });

  const statuses: AttendanceStatus[] = ['P', 'A', 'H', 'W', 'L', 'G'];
  statuses.forEach((code) => {
    const info = ATTENDANCE_STATUS_INFO[code];
    const desc = isEn
      ? code === 'P'
        ? 'Normal present day — late time & OT are auto-calculated from IN/OUT times using the employee shift'
        : code === 'A'
          ? 'Absent day — IN/OUT times and OT are treated as zero (0)'
          : code === 'H'
            ? 'Half-day attendance (counted as 0.5 effective present day)'
            : code === 'W'
              ? 'Weekly off day — OT hours worked on this day count as Holiday OT'
              : code === 'L'
                ? 'Approved paid leave'
                : 'Public / Festival holiday — OT hours worked on this day count as Holiday OT'
      : code === 'P'
        ? 'স্বাভাবিক উপস্থিত দিন — ইন/আউট দিলে শিফট অনুযায়ী লেট ও OT স্বয়ংক্রিয়ভাবে হিসাব হবে'
        : code === 'A'
          ? 'অনুপস্থিত দিন — ইন-আউট ও OT শূন্য (০) ধরা হবে'
          : code === 'H'
            ? 'অর্ধদিবস হাজিরা (০.৫ দিন কার্যকর উপস্থিতি)'
            : code === 'W'
              ? 'সাপ্তাহিক ছুটি — এই দিনে কাজ করলে OT ঘণ্টা Holiday OT হিসেবে গণ্য হবে'
              : code === 'L'
                ? 'অনুমোদিত সবেতন ছুটি'
                : 'সরকারি / উৎসব ছুটি — এই দিনে কাজ করলে OT ঘণ্টা Holiday OT হিসেবে গণ্য হবে';
    guide.addRow([code, isEn ? info.en : `${info.bn} (${info.en})`, desc]);
  });

  guide.addRow([]);
  const sec2 = guide.addRow(
    isEn
      ? ['Field / Rule', 'Accepted Formats', 'Examples & Tips']
      : ['ফিল্ড / নিয়ম', 'গ্রহণযোগ্য ফরম্যাট', 'উদাহরণ ও বিশেষ টিপস']
  );
  sec2.eachCell((cell) => {
    cell.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF334155'}};
  });

  const tips: Array<[string, string, string]> = isEn
    ? [
        [
          'Employee ID / Punch Card',
          'Employee ID or Punch Card No.',
          'e.g. EMP-001 or 10045 — either identifier matches the worker',
        ],
        [
          'Date',
          'YYYY-MM-DD / DD-MM-YYYY / Excel Date',
          `e.g. ${params.monthKey}-01 or 01-12-${params.monthKey.slice(0, 4)}`,
        ],
        [
          'IN & OUT Time',
          '24-hr (HH:mm) or 12-hr (AM/PM)',
          'e.g. 08:00, 17:30 or 08:00 AM, 05:30 PM',
        ],
        [
          'Regular OT & Holiday OT',
          '0 to 24 (decimals supported)',
          'Leave blank to auto-calculate OT from shift + IN/OUT times; enter a number to override explicitly',
        ],
        [
          'Monthly Matrix Compound Cells',
          'Code / Time Range / Export Format',
          'e.g. P, 08:00-17:30, or exported format like "P (08:05-17:30 | OT:1.5)"',
        ],
        [
          'Blank Rows / Blank Days',
          'Left unchanged if empty',
          'Rows or day cells with empty status, IN/OUT, and OT are safely skipped without creating errors',
        ],
      ]
    : [
        [
          'Employee ID / Punch Card',
          'কর্মী আইডি অথবা পাঞ্চ কার্ড নম্বর',
          'যেমন EMP-001 বা 10045 — উভয় আইডি দিয়েই কর্মী ম্যাচ করা যাবে',
        ],
        [
          'Date (তারিখ)',
          'YYYY-MM-DD / DD-MM-YYYY / Excel Date',
          `যেমন ${params.monthKey}-01 অথবা 01-12-${params.monthKey.slice(0, 4)}`,
        ],
        [
          'IN & OUT Time',
          '24-ঘণ্টা (HH:mm) বা 12-ঘণ্টা (AM/PM)',
          'যেমন 08:00, 17:30 অথবা 08:00 AM, 05:30 PM',
        ],
        [
          'Regular OT & Holiday OT',
          '০ থেকে ২৪ (দশমিক সমর্থিত)',
          'ঘর খালি রেখে শুধু ইন-আউট দিলে শিফট অনুযায়ী অটো OT হিসাব হবে; সংখ্যা দিলে সেটিই সেভ হবে',
        ],
        [
          'Monthly Matrix যৌগিক সেল',
          'কোড / সময় / এক্সপোর্ট ফরম্যাট',
          'যেমন P অথবা 08:00-17:30 অথবা এই সফটওয়্যার থেকে এক্সপোর্ট করা "P (08:05-17:30 | OT:1.5)"',
        ],
        [
          'খালি সারি / খালি দিন',
          'ফাঁকা রাখলে অপরিবর্তিত',
          'যেসব দিন বা সারির স্ট্যাটাস, ইন-আউট ও OT সব খালি থাকবে, সেগুলো ইমপোর্টে বাদ যাবে (ভুল এন্ট্রি হবে না)',
        ],
      ];
  tips.forEach((t) => guide.addRow(t));

  guide.eachRow((row) => {
    row.eachCell((cell) => {
      cell.alignment = {vertical: 'middle', wrapText: true};
      cell.border = {
        top: {style: 'thin', color: {argb: 'FFE2E8F0'}},
        bottom: {style: 'thin', color: {argb: 'FFE2E8F0'}},
        left: {style: 'thin', color: {argb: 'FFE2E8F0'}},
        right: {style: 'thin', color: {argb: 'FFE2E8F0'}},
      };
    });
  });
}

export async function generateUniversalAttendanceTemplateXlsx(params: {
  format: UniversalImportFormat;
  settings: AppSettings;
  monthConfig: MonthConfig;
  filteredEmployees: Employee[];
  attendance: AttendanceRecord[];
  shifts: ShiftDefinition[];
  rosterEntries: RosterEntry[];
}): Promise<void> {
  const {
    format,
    settings,
    monthConfig,
    filteredEmployees,
    attendance,
    shifts,
    rosterEntries,
  } = params;

  if (filteredEmployees.length === 0) return;

  const isEn = settings.language === 'en';
  const monthDays = buildFullMonthCalendarDays(monthConfig, settings.language);
  const monthLabel = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);
  const shiftById = new Map<number, ShiftDefinition>();
  shifts.forEach((s) => shiftById.set(s.id, s));

  const rosterMap = new Map<string, RosterEntry>();
  rosterEntries.forEach((r) => rosterMap.set(`${r.employeeId}__${r.day}`, r));

  const attMap = new Map<string, AttendanceRecord>();
  attendance.forEach((a) => attMap.set(`${a.employeeId}__${a.day}`, a));

  const {default: ExcelJS} = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.factoryName || 'Attendance System';
  workbook.created = new Date();

  const statusValidation: ExcelJS.DataValidation = {
    type: 'list',
    allowBlank: true,
    formulae: ['"P,A,H,W,L,G"'],
    showInputMessage: true,
    promptTitle: 'Status Code',
    prompt: isEn
      ? 'P=Present, A=Absent, H=Half Day, W=Weekly Off, L=Paid Leave, G=Public Holiday'
      : 'P=উপস্থিত, A=অনুপস্থিত, H=অর্ধদিবস, W=সাপ্তাহিক ছুটি, L=সবেতন ছুটি, G=সরকারি ছুটি',
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: isEn ? 'Invalid Status' : 'অবৈধ স্ট্যাটাস',
    error: isEn
      ? 'Please select P, A, H, W, L, or G from the list.'
      : 'তালিকা থেকে P, A, H, W, L অথবা G নির্বাচন করুন।',
  };

  const otValidation: ExcelJS.DataValidation = {
    type: 'decimal',
    operator: 'between',
    allowBlank: true,
    formulae: [0, 24],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: isEn ? 'OT Limit' : 'OT সীমা',
    error: isEn
      ? 'OT hours must be between 0 and 24.'
      : 'OT ঘণ্টা ০ থেকে ২৪ এর মধ্যে হতে হবে।',
  };

  const sheetName =
    format === 'row_per_day'
      ? 'Daily_Attendance_1M'
      : format === 'monthly_matrix'
        ? 'Monthly_Matrix_1M'
        : 'Punch_Log_1M';

  const sheet = workbook.addWorksheet(sheetName, {
    views: [{state: 'frozen', ySplit: 1}],
  });

  if (format === 'row_per_day') {
    const headers = [
      'Date (YYYY-MM-DD)',
      'Weekday',
      'Employee ID',
      'Name',
      'Department',
      'Shift',
      'Status (P/A/H/W/L/G)',
      'IN Time (HH:mm)',
      'OUT Time (HH:mm)',
      'Regular OT',
      'Holiday OT',
    ];
    const headerRow = sheet.addRow(headers);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 10};
      cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF0F766E'}};
      cell.alignment = {horizontal: 'center', vertical: 'middle'};
    });

    sheet.columns = [
      {width: 16},
      {width: 14},
      {width: 15},
      {width: 24},
      {width: 18},
      {width: 16},
      {width: 20},
      {width: 16},
      {width: 16},
      {width: 13},
      {width: 13},
    ];

    for (const emp of filteredEmployees) {
      const defaultShift =
        emp.defaultShiftId != null ? shiftById.get(emp.defaultShiftId) || null : null;

      for (const dInfo of monthDays) {
        const existing = attMap.get(`${emp.employeeId}__${dInfo.day}`);
        const resolved = resolveEmployeeDayRoster({
          year: monthConfig.year,
          month: monthConfig.month,
          day: dInfo.day,
          employee: emp,
          monthWeeklyHolidays: monthConfig.weeklyHolidays,
          rosterEntry: rosterMap.get(`${emp.employeeId}__${dInfo.day}`),
          shiftById,
        });
        const shiftLabel = resolved.isWeeklyOff
          ? 'OFF'
          : resolved.shift?.name || defaultShift?.name || '-';

        let statusCellVal = '';
        let inTimeVal = '';
        let outTimeVal = '';
        let regOtVal: number | string = '';
        let holOtVal: number | string = '';

        if (existing) {
          statusCellVal = existing.status;
          inTimeVal = existing.status === 'A' ? '' : existing.inTime || '';
          outTimeVal = existing.status === 'A' ? '' : existing.outTime || '';
          regOtVal = existing.status === 'A' ? 0 : round2(Number(existing.regularOtHours) || 0);
          holOtVal = existing.status === 'A' ? 0 : round2(Number(existing.holidayOtHours) || 0);
        } else if (resolved.isWeeklyOff) {
          statusCellVal = 'W';
        }

        const dataRow = sheet.addRow([
          dInfo.date,
          dInfo.weekday,
          neutralizeFormulaCell(emp.employeeId),
          neutralizeFormulaCell(emp.name),
          neutralizeFormulaCell(emp.department),
          neutralizeFormulaCell(shiftLabel),
          statusCellVal,
          inTimeVal,
          outTimeVal,
          regOtVal,
          holOtVal,
        ]);
        dataRow.getCell(7).dataValidation = statusValidation;
        dataRow.getCell(10).dataValidation = otValidation;
        dataRow.getCell(11).dataValidation = otValidation;
      }
    }
  } else if (format === 'monthly_matrix') {
    const headers = [
      'Employee ID',
      'Name',
      'Department',
      ...monthDays.map((d) => d.date),
    ];
    const headerRow = sheet.addRow(headers);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 10};
      cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF0F766E'}};
      cell.alignment = {horizontal: 'center', vertical: 'middle'};
    });

    sheet.columns = [
      {width: 15},
      {width: 24},
      {width: 18},
      ...monthDays.map(() => ({width: 13})),
    ];
    sheet.views = [{state: 'frozen', xSplit: 3, ySplit: 1}];

    for (const emp of filteredEmployees) {
      const dayValues: string[] = monthDays.map((dInfo) => {
        const existing = attMap.get(`${emp.employeeId}__${dInfo.day}`);
        const resolved = resolveEmployeeDayRoster({
          year: monthConfig.year,
          month: monthConfig.month,
          day: dInfo.day,
          employee: emp,
          monthWeeklyHolidays: monthConfig.weeklyHolidays,
          rosterEntry: rosterMap.get(`${emp.employeeId}__${dInfo.day}`),
          shiftById,
        });

        if (!existing) {
          return resolved.isWeeklyOff ? 'W' : '';
        }

        const parts: string[] = [existing.status];
        if (existing.status !== 'A' && (existing.inTime || existing.outTime)) {
          parts.push(`${existing.inTime || '--:--'}-${existing.outTime || '--:--'}`);
        }
        const totOt = round2(
          (Number(existing.regularOtHours) || 0) + (Number(existing.holidayOtHours) || 0)
        );
        if (existing.status !== 'A' && totOt > 0) {
          parts.push(`OT:${formatHours(totOt)}`);
        }
        return parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(' | ')})` : parts[0];
      });

      const dataRow = sheet.addRow([
        neutralizeFormulaCell(emp.employeeId),
        neutralizeFormulaCell(emp.name),
        neutralizeFormulaCell(emp.department),
        ...dayValues,
      ]);

      for (let c = 4; c <= 3 + monthDays.length; c++) {
        dataRow.getCell(c).dataValidation = statusValidation;
        dataRow.getCell(c).alignment = {horizontal: 'center', vertical: 'middle'};
      }
    }
  } else {
    // punch_log sample for 1st 3 working days of the active month for filtered employees
    const headers = [
      'Employee / Punch ID',
      'Name',
      'Date (YYYY-MM-DD)',
      'Punch Time (HH:mm)',
      'State (IN/OUT)',
    ];
    const headerRow = sheet.addRow(headers);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = {bold: true, color: {argb: 'FFFFFFFF'}, size: 10};
      cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF0F766E'}};
      cell.alignment = {horizontal: 'center', vertical: 'middle'};
    });

    sheet.columns = [
      {width: 20},
      {width: 24},
      {width: 18},
      {width: 18},
      {width: 16},
    ];

    const stateValidation: ExcelJS.DataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"IN,OUT"'],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: isEn ? 'Invalid Punch State' : 'অবৈধ পাঞ্চ ধরন',
      error: isEn ? 'Please select IN or OUT.' : 'IN অথবা OUT নির্বাচন করুন।',
    };

    const workingDays = monthDays.filter((d) => !d.isWeeklyHoliday).slice(0, 3);
    const sampleDays = workingDays.length > 0 ? workingDays : monthDays.slice(0, 3);

    for (const dInfo of sampleDays) {
      for (const emp of filteredEmployees) {
        const defaultShift =
          emp.defaultShiftId != null ? shiftById.get(emp.defaultShiftId) || null : null;
        const resolved = resolveEmployeeDayRoster({
          year: monthConfig.year,
          month: monthConfig.month,
          day: dInfo.day,
          employee: emp,
          monthWeeklyHolidays: monthConfig.weeklyHolidays,
          rosterEntry: rosterMap.get(`${emp.employeeId}__${dInfo.day}`),
          shiftById,
        });
        const defaults = resolveShiftDefaultTimes(resolved.shift, defaultShift);
        const existing = attMap.get(`${emp.employeeId}__${dInfo.day}`);
        const sampleIn = existing?.inTime || defaults.inTime || '08:00';
        const sampleOut = existing?.outTime || defaults.outTime || '17:00';
        const idVal = emp.punchCardId || emp.employeeId;

        const rIn = sheet.addRow([neutralizeFormulaCell(idVal), neutralizeFormulaCell(emp.name), dInfo.date, sampleIn, 'IN']);
        rIn.getCell(5).dataValidation = stateValidation;

        const rOut = sheet.addRow([neutralizeFormulaCell(idVal), neutralizeFormulaCell(emp.name), dInfo.date, sampleOut, 'OUT']);
        rOut.getCell(5).dataValidation = stateValidation;
      }
    }
  }

  addInstructionsSheet(workbook, {
    templateFormat: format,
    monthLabel,
    monthKey: monthConfig.monthKey,
    totalDays: monthDays.length,
    employeeCount: filteredEmployees.length,
    companyName: settings.factoryName,
    language: settings.language,
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const formatSlug =
    format === 'row_per_day'
      ? 'RowPerDay'
      : format === 'monthly_matrix'
        ? 'MonthlyMatrix'
        : 'PunchLog';
  a.href = url;
  a.download = `Attendance_Template_${formatSlug}_${monthConfig.monthKey}_${filteredEmployees.length}emp.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
