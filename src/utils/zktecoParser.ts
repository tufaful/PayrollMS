import {excelSerialToDateParts, readSpreadsheetWorkbook} from './spreadsheet';
import type {Employee, RosterEntry, ShiftDefinition} from '../shared/payrollEngine';

export type ZkDetectedFormat =
  | 'zkteco_dat'
  | 'zkteco_txt_no_header'
  | 'zkteco_excel_log'
  | 'zkteco_daily_inout'
  | 'attendgate_erp'
  | 'attendgate_daily'
  | 'generic_csv_excel';

export type DateOrderPreference = 'auto_dmy' | 'auto_mdy';

export interface ParsedPunchEvent {
  lineNumber: number;
  rawIdentifier: string;
  matchedEmployee?: Employee;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  punchType?: 'IN' | 'OUT';
  verifyMode?: string;
  deviceId?: string;
  isValid: boolean;
  errorReason?: string;
}

export interface ProcessedPunchDaySummary {
  employeeId: string;
  punchCardId: string;
  employeeName: string;
  department: string;
  date: string; // YYYY-MM-DD
  inTime: string; // HH:MM or ''
  outTime: string; // HH:MM or ''
  punchCount: number;
  isSinglePunch: boolean;
  inMonth: boolean;
  isCrossDayOut?: boolean;
  outDate?: string;
}

export interface ZkParseResult {
  detectedFormat: ZkDetectedFormat;
  detectedFormatLabelBn: string;
  detectedFormatLabelEn: string;
  totalRawLines: number;
  validPunchEvents: number;
  skippedSupersededCount: number;
  activeMonthSummaries: ProcessedPunchDaySummary[];
  otherMonthSummariesCount: number;
  otherMonthKeys: string[];
  unmatchedIdentifiers: string[];
  singlePunchCount: number;
  crossDayPairedCount?: number;
  parseError?: string;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const ZK_VERIFY_MODE_LABELS: Record<string, string> = {
  '0': 'Password',
  '1': 'Fingerprint',
  '2': 'Card',
  '3': 'Pwd/FP',
  '4': 'FP/Card',
  '15': 'Face',
  '25': 'Palm',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Decode ArrayBuffer to string, supporting UTF-8 BOM, UTF-16 LE BOM, UTF-16 BE BOM, and plain ASCII/UTF-8.
 */
function decodeTextBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2) {
    // UTF-16 LE BOM (FF FE)
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    // UTF-16 BE BOM (FE FF)
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    // UTF-8 BOM (EF BB BF)
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
  }
  // Heuristic check for BOM-less UTF-16LE (many null bytes on odd positions)
  if (bytes.length >= 20) {
    let oddNulls = 0;
    const sample = Math.min(bytes.length, 200);
    for (let i = 1; i < sample; i += 2) {
      if (bytes[i] === 0) oddNulls++;
    }
    if (oddNulls > sample * 0.3) {
      return new TextDecoder('utf-16le').decode(bytes);
    }
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * Parse a time string (24h or 12h AM/PM) or Excel numeric time fraction into HH:MM.
 */
export function parseFlexibleTime(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';

  if (val instanceof Date && !isNaN(val.getTime())) {
    return `${pad2(val.getHours())}:${pad2(val.getMinutes())}`;
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    const frac = val >= 1 ? val - Math.floor(val) : val;
    if (frac <= 0 && val < 1) return '00:00';
    if (frac > 0 && frac < 1) {
      const totalMins = Math.round(frac * 24 * 60) % (24 * 60);
      return `${pad2(Math.floor(totalMins / 60))}:${pad2(totalMins % 60)}`;
    }
    return '';
  }

  const raw = String(val).trim();
  if (!raw) return '';

  // Match HH:MM(:SS)? with optional AM/PM
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i.exec(raw);
  if (!m) return '';

  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = m[4]?.toLowerCase();

  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return '';
  }

  if (meridiem) {
    if (hour < 1 || hour > 12) return '';
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return '';
  }

  return `${pad2(hour)}:${pad2(minute)}`;
}

/**
 * Parse a date or combined date+time cell (string, Date, or Excel serial number).
 */
export function parseFlexibleDateTime(
  val: unknown,
  dateOrder: DateOrderPreference = 'auto_dmy'
): {date: string; time: string} {
  if (val === null || val === undefined || val === '') {
    return {date: '', time: ''};
  }

  if (val instanceof Date && !isNaN(val.getTime())) {
    const date = formatYmd(val.getFullYear(), val.getMonth() + 1, val.getDate());
    const hasTime = val.getHours() !== 0 || val.getMinutes() !== 0 || val.getSeconds() !== 0;
    const time = hasTime ? `${pad2(val.getHours())}:${pad2(val.getMinutes())}` : '';
    return {date, time};
  }

  // Excel serial date (e.g., 46357 or 46357.345138889)
  if (typeof val === 'number' && Number.isFinite(val) && val > 25000 && val < 90000) {
    const parsed = excelSerialToDateParts(val);
    if (parsed && isValidYmd(parsed.y, parsed.m, parsed.d)) {
      const date = formatYmd(parsed.y, parsed.m, parsed.d);
      const frac = val - Math.floor(val);
      const time = frac > 0.0001 ? parseFlexibleTime(frac) : '';
      return {date, time};
    }
  }

  const raw = String(val).trim();
  if (!raw) return {date: '', time: ''};

  // Pure numeric string representing Excel serial
  if (/^\d{5}(\.\d+)?$/.test(raw)) {
    return parseFlexibleDateTime(Number(raw), dateOrder);
  }

  let datePart = raw;
  let timePart = '';

  // Extract time portion if present (handles "2026-12-01 08:02:15", "01/12/2026 8:02:15 AM", "2026-12-01T08:02:15")
  const timeInStr = /[\sT]+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?)/i.exec(raw);
  if (timeInStr) {
    timePart = parseFlexibleTime(timeInStr[1]);
    datePart = raw.slice(0, timeInStr.index).trim();
  }

  // 1. YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(datePart);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (isValidYmd(y, m, d)) {
      return {date: formatYmd(y, m, d), time: timePart};
    }
  }

  // 2. DD-MMM-YYYY or DD MMM YYYY (e.g. 01-Dec-2026 or 01-Dec-26)
  const dMonY = /^(\d{1,2})[-\s/]([a-zA-Z]{3,9})[-\s/](\d{2,4})$/.exec(datePart);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_NAME_MAP[dMonY[2].toLowerCase()];
    const yRaw = Number(dMonY[3]);
    const y = yRaw < 100 ? 2000 + yRaw : yRaw;
    if (m && isValidYmd(y, m, d)) {
      return {date: formatYmd(y, m, d), time: timePart};
    }
  }

  // 3. DD/MM/YYYY or MM/DD/YYYY (supports 2-digit or 4-digit year)
  const dmyOrMdy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(datePart);
  if (dmyOrMdy) {
    const a = Number(dmyOrMdy[1]);
    const b = Number(dmyOrMdy[2]);
    const yRaw = Number(dmyOrMdy[3]);
    const y = yRaw < 100 ? 2000 + yRaw : yRaw;

    let day: number;
    let month: number;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    } else if (b > 12 && a <= 12) {
      month = a;
      day = b;
    } else if (dateOrder === 'auto_mdy') {
      month = a;
      day = b;
    } else {
      day = a;
      month = b;
    }

    if (isValidYmd(y, month, day)) {
      return {date: formatYmd(y, month, day), time: timePart};
    }
  }

  return {date: '', time: timePart};
}

function parseZkInOutState(rawVal: unknown): 'IN' | 'OUT' | undefined {
  if (rawVal === null || rawVal === undefined) return undefined;
  const s = String(rawVal).trim().toUpperCase();
  if (!s) return undefined;
  // Standard ZKTeco status codes: 0=Check-In, 1=Check-Out, 2=Break-Out, 3=Break-In, 4=OT-In, 5=OT-Out
  // Also handles AttendGate "IN @ 00:49 (FACE)" / "OUT @ 02:08 (FACE)" and ERP event_type "IN" / "OUT"
  if (
    s === '0' ||
    s === '3' ||
    s === '4' ||
    s === 'I' ||
    s === 'IN' ||
    s === 'C/IN' ||
    s === 'C_IN' ||
    /^IN\b/.test(s) ||
    s.includes('CHECK-IN') ||
    s.includes('CHECK IN') ||
    s.includes('CLOCK IN') ||
    s.includes('OT-IN') ||
    s.includes('OVERTIME IN')
  ) {
    return 'IN';
  }
  if (
    s === '1' ||
    s === '2' ||
    s === '5' ||
    s === 'O' ||
    s === 'OUT' ||
    s === 'C/OUT' ||
    s === 'C_OUT' ||
    /^OUT\b/.test(s) ||
    s.includes('CHECK-OUT') ||
    s.includes('CHECK OUT') ||
    s.includes('CLOCK OUT') ||
    s.includes('OT-OUT') ||
    s.includes('OVERTIME OUT')
  ) {
    return 'OUT';
  }
  return undefined;
}

function isRowSupersededOrIneffective(
  effectiveVal: unknown,
  rowStatusVal: unknown
): boolean {
  if (effectiveVal !== undefined && effectiveVal !== null && String(effectiveVal).trim() !== '') {
    const eff = String(effectiveVal).trim().toLowerCase();
    if (eff === 'false' || eff === '0' || eff === 'no' || eff === 'f' || eff === 'n') {
      return true;
    }
  }
  if (rowStatusVal !== undefined && rowStatusVal !== null && String(rowStatusVal).trim() !== '') {
    const st = String(rowStatusVal).trim().toLowerCase();
    if (/superseded|void|cancel|invalid|deleted|rejected|duplicate|ignored/.test(st)) {
      return true;
    }
  }
  return false;
}

/**
 * Build fast lookup index for matching ZKTeco UserID / EnrollNumber / AC-No. to employees.
 */
function buildEmployeeMatcher(employees: Employee[]) {
  const byExactCard = new Map<string, Employee>();
  const byExactEmpId = new Map<string, Employee>();
  const byNumericCard = new Map<string, Employee | 'AMBIGUOUS'>();
  const byNumericEmpId = new Map<string, Employee | 'AMBIGUOUS'>();

  const registerNumeric = (map: Map<string, Employee | 'AMBIGUOUS'>, key: string, emp: Employee) => {
    const existing = map.get(key);
    if (!existing) map.set(key, emp);
    else if (existing !== emp) map.set(key, 'AMBIGUOUS');
  };

  for (const emp of employees) {
    const idNorm = emp.employeeId.trim().toLowerCase();
    if (idNorm) {
      byExactEmpId.set(idNorm, emp);
      if (/^\d+$/.test(idNorm)) {
        registerNumeric(byNumericEmpId, String(Number(idNorm)), emp);
      }
    }

    const cardNorm = (emp.punchCardId || '').trim().toLowerCase();
    if (cardNorm) {
      byExactCard.set(cardNorm, emp);
      if (/^\d+$/.test(cardNorm)) {
        registerNumeric(byNumericCard, String(Number(cardNorm)), emp);
      }
    }
  }

  return (rawId: string): Employee | undefined => {
    const clean = rawId.trim().toLowerCase();
    if (!clean) return undefined;

    // 1. Exact punchCardId match (primary for ZKTeco Enroll ID)
    const exactCard = byExactCard.get(clean);
    if (exactCard) return exactCard;

    // 2. Exact employeeId match
    const exactEmp = byExactEmpId.get(clean);
    if (exactEmp) return exactEmp;

    // 3. Leading-zero normalized numeric match (e.g. "00101" <-> "101")
    if (/^\d+$/.test(clean)) {
      const stripped = String(Number(clean));
      const numCard = byNumericCard.get(stripped);
      if (numCard && numCard !== 'AMBIGUOUS') return numCard;
      const numEmp = byNumericEmpId.get(stripped);
      if (numEmp && numEmp !== 'AMBIGUOUS') return numEmp;
    }

    return undefined;
  };
}

/**
 * Try parsing a raw ZKTeco USB attendance log line (attlog.dat / .txt without headers).
 * Standard ZKTeco firmware USB format:
 *   <TAB?><PIN>\t<YYYY-MM-DD HH:MM:SS>\t<DeviceID>\t<InOutState>\t<VerifyMode>\t<WorkCode>
 * Also handles space-separated or comma-separated raw lines.
 */
function parseRawZktecoLine(
  line: string,
  dateOrder: DateOrderPreference
): {
  rawId: string;
  date: string;
  time: string;
  punchType?: 'IN' | 'OUT';
  deviceId?: string;
  verifyMode?: string;
} | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Split by tab first (canonical ZKTeco attlog.dat delimiter)
  let cols = trimmed.split('\t').map((c) => c.trim()).filter((c) => c.length > 0);

  // If no tabs, try comma or semicolon
  if (cols.length < 2) {
    if (trimmed.includes(',')) {
      cols = trimmed.split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
    } else if (trimmed.includes(';')) {
      cols = trimmed.split(';').map((c) => c.trim().replace(/^["']|["']$/g, ''));
    }
  }

  // Case A: Standard ZKTeco tab-separated: [PIN, "YYYY-MM-DD HH:MM:SS", DeviceID?, InOutState?, VerifyMode?, WorkCode?]
  if (cols.length >= 2) {
    const dt = parseFlexibleDateTime(cols[1], dateOrder);
    if (dt.date && dt.time) {
      const deviceId = cols[2];
      const punchType = parseZkInOutState(cols[3]);
      const verifyMode = cols[4] ? ZK_VERIFY_MODE_LABELS[cols[4]] || cols[4] : undefined;
      return {
        rawId: cols[0],
        date: dt.date,
        time: dt.time,
        punchType,
        deviceId,
        verifyMode,
      };
    }

    // Case B: Separate date and time columns: [PIN, "YYYY-MM-DD", "HH:MM:SS", ...]
    if (cols.length >= 3) {
      const dOnly = parseFlexibleDateTime(cols[1], dateOrder);
      const tOnly = parseFlexibleTime(cols[2]);
      if (dOnly.date && tOnly) {
        const punchType = parseZkInOutState(cols[4]) ?? parseZkInOutState(cols[3]);
        return {
          rawId: cols[0],
          date: dOnly.date,
          time: tOnly,
          punchType,
          deviceId: cols[3],
        };
      }
    }
  }

  // Case C: Pure whitespace-separated (e.g. "101  2026-12-01 08:02:15  1  0  1  0")
  const wsMatch =
    /^([^\s,;]+)\s+(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:am|pm))?)(?:\s+(\S+))?(?:\s+(\S+))?(?:\s+(\S+))?/i.exec(
      trimmed
    );
  if (wsMatch) {
    const dt = parseFlexibleDateTime(wsMatch[2], dateOrder);
    const time = parseFlexibleTime(wsMatch[3]);
    if (dt.date && time) {
      return {
        rawId: wsMatch[1],
        date: dt.date,
        time,
        deviceId: wsMatch[4],
        punchType: parseZkInOutState(wsMatch[5]) ?? parseZkInOutState(wsMatch[4]),
        verifyMode: wsMatch[6] ? ZK_VERIFY_MODE_LABELS[wsMatch[6]] || wsMatch[6] : undefined,
      };
    }
  }

  return null;
}

/**
 * Detect whether a text file is a headerless ZKTeco raw attendance log (.dat / .txt).
 */
function looksLikeRawZktecoLog(lines: string[], dateOrder: DateOrderPreference): boolean {
  let checked = 0;
  let matched = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    checked++;
    if (parseRawZktecoLine(t, dateOrder)) matched++;
    if (checked >= 10) break;
  }
  return checked > 0 && matched >= Math.max(1, Math.ceil(checked * 0.6));
}

interface DetectedColumns {
  headerRowIndex: number;
  idIdx: number;
  dateIdx: number;
  timeIdx: number;
  inTimeIdx: number;
  outTimeIdx: number;
  stateIdx: number;
  effectiveIdx: number;
  rowStatusIdx: number;
  mode: 'daily_inout' | 'punch_log';
  detectedSubtype?: 'attendgate_erp' | 'attendgate_daily';
}

function detectHeaderAndColumns(rows: unknown[][]): DetectedColumns | null {
  const maxScan = Math.min(rows.length, 15);
  for (let rowIdx = 0; rowIdx < maxScan; rowIdx++) {
    const row = rows[rowIdx];
    if (!Array.isArray(row) || row.length < 2) continue;

    const headers = row.map((cell) =>
      String(cell ?? '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')
    );

    const idIdx = headers.findIndex(
      (h) =>
        /^(ac-?no\.?|en\.?\s*no\.?|enroll\s*(id|no\.?)?|badge\s*(number|no\.?)?|user[\s_-]*id|emp(loyee)?[\s_-]*(id|code|no\.?)?|punch[\s_-]*(id|card|no\.?)?|card[\s_-]*(id|no\.?)?|pin|id|no\.?|staff[\s_-]*id|worker[\s_-]*id)$/i.test(
          h
        ) ||
        /ac-?no|badgenumber|userid|enroll|punch[\s_-]*id|emp.*[\s_-](id|code)|employee_code|card[\s_-]*id/i.test(
          h
        )
    );

    if (idIdx === -1) continue;

    // Check for pre-summarized Daily IN/OUT columns (e.g. ZKTeco Attendance Report: Date + Clock In + Clock Out)
    const inTimeIdx = headers.findIndex(
      (h, idx) =>
        idx !== idIdx &&
        /(clock\s*in|check[\s-]*in|in[\s_-]*time|first[\s_-]*punch|time[\s_-]*in|punch[\s_-]*in|entry[\s_-]*time|^in$)/i.test(
          h
        )
    );
    const outTimeIdx = headers.findIndex(
      (h, idx) =>
        idx !== idIdx &&
        idx !== inTimeIdx &&
        /(clock\s*out|check[\s-]*out|out[\s_-]*time|last[\s_-]*punch|time[\s_-]*out|punch[\s_-]*out|exit[\s_-]*time|^out$)/i.test(
          h
        )
    );

    // Date column detection with strict priority:
    // 1. Explicit attendance/business date column (handles ERP attendance_date / punch_date_local before time columns)
    // 2. Generic date-only column
    // 3. Combined datetime / timestamp column
    let dateIdx = headers.findIndex(
      (h, idx) =>
        idx !== idIdx &&
        idx !== inTimeIdx &&
        idx !== outTimeIdx &&
        /^(attendance[\s_-]*date|att[\s_-]*date|work[\s_-]*date|shift[\s_-]*date|punch[\s_-]*date([\s_-]*local)?|log[\s_-]*date|date)$/i.test(
          h
        )
    );
    if (dateIdx === -1) {
      dateIdx = headers.findIndex(
        (h, idx) =>
          idx !== idIdx &&
          idx !== inTimeIdx &&
          idx !== outTimeIdx &&
          /date/i.test(h) &&
          !/update|birth|join|create/i.test(h)
      );
    }
    if (dateIdx === -1) {
      dateIdx = headers.findIndex(
        (h, idx) =>
          idx !== idIdx &&
          idx !== inTimeIdx &&
          idx !== outTimeIdx &&
          /(date[\s/_-]*time|punch[\s_-]*time|timestamp|check[\s_-]*time|att[\s_-]*time|^time$)/i.test(
            h
          )
      );
    }

    // Time column detection with priority for local/event time over UTC timestamp
    let timeIdx = headers.findIndex(
      (h, idx) =>
        idx !== idIdx &&
        idx !== dateIdx &&
        idx !== inTimeIdx &&
        idx !== outTimeIdx &&
        /^(punch[\s_-]*time([\s_-]*local)?|event\s*\/\s*time|event[\s_-]*time|clock[\s_-]*time|att[\s_-]*time|time[\s_-]*local|time)$/i.test(
          h
        )
    );
    if (timeIdx === -1) {
      timeIdx = headers.findIndex(
        (h, idx) =>
          idx !== idIdx &&
          idx !== dateIdx &&
          idx !== inTimeIdx &&
          idx !== outTimeIdx &&
          /(event[\s/_-]*time|punch[\s_-]*time|clock[\s_-]*time|att[\s_-]*time|hour)/i.test(h) &&
          !/overtime|late|early|utc/i.test(h)
      );
    }

    // Effective flag (e.g. ERP "is_effective") & Row status (e.g. AttendGate "Status" = LOCAL / SUPERSEDED)
    const effectiveIdx = headers.findIndex(
      (h, idx) => idx !== idIdx && /^(is[\s_-]*)?effective$/i.test(h)
    );
    const rowStatusIdx = headers.findIndex(
      (h, idx) =>
        idx !== idIdx &&
        idx !== dateIdx &&
        idx !== timeIdx &&
        /^(row[\s_-]*)?status$/i.test(h)
    );

    // Direction/State column (prefer explicit event_type / punch_state / in/out over generic status)
    let stateIdx = headers.findIndex(
      (h, idx) =>
        idx !== idIdx &&
        idx !== dateIdx &&
        idx !== timeIdx &&
        idx !== effectiveIdx &&
        /^(event[\s_-]*type|punch[\s_-]*(state|type|direction)|c\/in|in\/out|i\/o|direction|state|type)$/i.test(
          h
        )
    );
    if (stateIdx === -1) {
      stateIdx = headers.findIndex(
        (h, idx) =>
          idx !== idIdx &&
          idx !== dateIdx &&
          idx !== timeIdx &&
          idx !== effectiveIdx &&
          /(punch[\s_-]*state|c\/in|in\/out|i\/o|status|direction|mode)/i.test(h) &&
          !/verif/i.test(h)
      );
    }

    const hasErpMarkers =
      headers.includes('attendance_date') ||
      headers.includes('punch_time_local') ||
      headers.includes('is_effective');
    const hasAttendGateDailyMarkers =
      headers.some((h) => /^event\s*\/\s*time$/i.test(h)) && rowStatusIdx !== -1;

    const detectedSubtype: DetectedColumns['detectedSubtype'] = hasErpMarkers
      ? 'attendgate_erp'
      : hasAttendGateDailyMarkers
        ? 'attendgate_daily'
        : undefined;

    if (dateIdx !== -1 && (inTimeIdx !== -1 || outTimeIdx !== -1)) {
      return {
        headerRowIndex: rowIdx,
        idIdx,
        dateIdx,
        timeIdx: -1,
        inTimeIdx,
        outTimeIdx,
        stateIdx,
        effectiveIdx,
        rowStatusIdx,
        mode: 'daily_inout',
        detectedSubtype,
      };
    }

    if (dateIdx !== -1) {
      return {
        headerRowIndex: rowIdx,
        idIdx,
        dateIdx,
        timeIdx,
        inTimeIdx: -1,
        outTimeIdx: -1,
        stateIdx,
        effectiveIdx,
        rowStatusIdx,
        mode: 'punch_log',
        detectedSubtype,
      };
    }
  }

  return null;
}

function timeStrToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function getNextCalendarDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return '';
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function isShiftOvernight(shift?: ShiftDefinition | null): boolean {
  if (!shift) return false;
  if (shift.isNightShift) return true;
  const s = timeStrToMinutes(shift.startTime);
  const e = timeStrToMinutes(shift.endTime);
  return e <= s;
}

function summarizePunchEvents(
  events: ParsedPunchEvent[],
  activeMonthKey: string,
  options?: {
    shifts?: ShiftDefinition[];
    rosterEntries?: RosterEntry[];
    allowCrossDayPairing?: boolean;
  }
): {
  activeMonthSummaries: ProcessedPunchDaySummary[];
  otherMonthSummariesCount: number;
  otherMonthKeys: string[];
  singlePunchCount: number;
  crossDayPairedCount: number;
} {
  interface DayBucket {
    employee: Employee;
    date: string;
    punches: Array<{time: string; punchType?: 'IN' | 'OUT'}>;
    pairedOut?: string;
    pairedOutDate?: string;
    pairedOutCount?: number;
  }

  const shifts = options?.shifts ?? [];
  const rosterEntries = options?.rosterEntries ?? [];
  const allowCrossDayPairing = options?.allowCrossDayPairing ?? true;

  const shiftById = new Map<number, ShiftDefinition>();
  for (const s of shifts) shiftById.set(s.id, s);

  const rosterByEmpDay = new Map<string, RosterEntry>();
  for (const r of rosterEntries) {
    rosterByEmpDay.set(`${r.employeeId}_${r.day}`, r);
  }

  const resolveNightShiftForDate = (emp: Employee, date: string): ShiftDefinition | null => {
    if (date.startsWith(activeMonthKey)) {
      const dayNum = Number(date.slice(8, 10));
      const rEntry = rosterByEmpDay.get(`${emp.employeeId}_${dayNum}`);
      if (rEntry) {
        if (rEntry.isWeeklyOff) return null;
        if (rEntry.shiftId != null) {
          const rShift = shiftById.get(rEntry.shiftId);
          return isShiftOvernight(rShift) ? rShift! : null;
        }
      }
    }
    if (emp.defaultShiftId != null) {
      const dShift = shiftById.get(emp.defaultShiftId);
      return isShiftOvernight(dShift) ? dShift! : null;
    }
    return null;
  };

  const map = new Map<string, DayBucket>();

  for (const ev of events) {
    if (!ev.isValid || !ev.matchedEmployee || !ev.date || !ev.time) continue;
    const key = `${ev.matchedEmployee.employeeId}_${ev.date}`;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        employee: ev.matchedEmployee,
        date: ev.date,
        punches: [],
      };
      map.set(key, bucket);
    }
    bucket.punches.push({time: ev.time, punchType: ev.punchType});
  }

  // Sort & deduplicate punches inside each bucket first so cross-day pairing sees clean timelines
  for (const bucket of map.values()) {
    bucket.punches.sort((a, b) => a.time.localeCompare(b.time));
  }

  let crossDayPairedCount = 0;

  if (allowCrossDayPairing && shifts.length > 0) {
    const sortedKeys = Array.from(map.keys()).sort((ka, kb) => {
      const ba = map.get(ka)!;
      const bb = map.get(kb)!;
      if (ba.employee.employeeId !== bb.employee.employeeId) {
        return ba.employee.employeeId.localeCompare(bb.employee.employeeId, undefined, {
          numeric: true,
        });
      }
      return ba.date.localeCompare(bb.date);
    });

    for (const key of sortedKeys) {
      const bucket = map.get(key);
      if (!bucket || bucket.punches.length === 0) continue;

      const nightShift = resolveNightShiftForDate(bucket.employee, bucket.date);
      if (!nightShift) continue;

      const schedStartM = timeStrToMinutes(nightShift.startTime);
      const schedEndM = timeStrToMinutes(nightShift.endTime);
      // Evening/night window starts up to 4 hours before shift start (or 17:00)
      const eveningFloorM = Math.max(12 * 60, Math.min(schedStartM - 240, 17 * 60));
      // Morning window on next calendar day runs up to 5 hours past scheduled end (capped before 15:00)
      const morningCeilM = Math.min(15 * 60, Math.max(schedEndM + 300, 12 * 60));

      const hasExplicitIn = bucket.punches.some((p) => p.punchType === 'IN');
      const hasExplicitOut = bucket.punches.some((p) => p.punchType === 'OUT');
      if (hasExplicitIn && hasExplicitOut) {
        // Already explicitly paired on same attendance_date
        continue;
      }

      const eveningPunches = bucket.punches.filter(
        (p) => p.punchType !== 'OUT' && timeStrToMinutes(p.time) >= eveningFloorM
      );
      if (eveningPunches.length === 0) continue;

      const nextDate = getNextCalendarDate(bucket.date);
      if (!nextDate) continue;
      const nextKey = `${bucket.employee.employeeId}_${nextDate}`;
      const nextBucket = map.get(nextKey);
      if (!nextBucket || nextBucket.punches.length === 0) continue;

      // Prefer explicit morning OUT punches; on raw ZKTeco devices where staff just tap fingerprint
      // (emitting default state '0' / 'IN' on every punch), allow morning-window punches as the exit
      // as long as the next day doesn't already have its own explicit IN+OUT pair in the morning.
      const explicitMorningOuts = nextBucket.punches.filter(
        (p) => p.punchType === 'OUT' && timeStrToMinutes(p.time) <= morningCeilM
      );
      const nextHasExplicitOut = nextBucket.punches.some((p) => p.punchType === 'OUT');
      const nextHasExplicitIn = nextBucket.punches.some((p) => p.punchType === 'IN');
      const morningCandidates =
        explicitMorningOuts.length > 0
          ? explicitMorningOuts
          : nextHasExplicitIn && nextHasExplicitOut
            ? []
            : nextBucket.punches.filter((p) => timeStrToMinutes(p.time) <= morningCeilM);
      if (morningCandidates.length === 0) continue;

      // Take the latest morning punch inside the morning exit window (handles double-tap exit)
      const chosenOut = morningCandidates[morningCandidates.length - 1];
      bucket.pairedOut = chosenOut.time;
      bucket.pairedOutDate = nextDate;
      bucket.pairedOutCount = morningCandidates.length;

      // Remove consumed morning punch(es) from next day's bucket
      const consumedSet = new Set(morningCandidates);
      nextBucket.punches = nextBucket.punches.filter((p) => !consumedSet.has(p));
      if (nextBucket.punches.length === 0) {
        map.delete(nextKey);
      }

      if (bucket.date.startsWith(activeMonthKey)) {
        crossDayPairedCount++;
      }
    }
  }

  const activeMonthSummaries: ProcessedPunchDaySummary[] = [];
  const otherMonthKeySet = new Set<string>();
  let otherMonthSummariesCount = 0;
  let singlePunchCount = 0;

  for (const bucket of map.values()) {
    if (bucket.punches.length === 0 && !bucket.pairedOut) continue;

    // Sort chronologically and deduplicate exact same HH:MM punches
    bucket.punches.sort((a, b) => a.time.localeCompare(b.time));
    const uniquePunches: Array<{time: string; punchType?: 'IN' | 'OUT'}> = [];
    for (const p of bucket.punches) {
      const prev = uniquePunches[uniquePunches.length - 1];
      if (!prev || prev.time !== p.time) {
        uniquePunches.push(p);
      }
    }

    const nightShift = resolveNightShiftForDate(bucket.employee, bucket.date);
    const rawCount = bucket.punches.length + (bucket.pairedOutCount || 0);
    let inTime = '';
    let outTime = '';
    let isSingle = false;
    let isCrossDayOut = false;

    if (bucket.pairedOut) {
      const inPool = uniquePunches.filter((p) => p.punchType !== 'OUT');
      inTime = (inPool.length > 0 ? inPool[0] : uniquePunches[0])?.time || '';
      outTime = bucket.pairedOut;
      isSingle = !inTime || !outTime;
      isCrossDayOut = Boolean(inTime && outTime);
    } else if (uniquePunches.length === 1) {
      isSingle = true;
      const only = uniquePunches[0];
      if (only.punchType === 'OUT') {
        outTime = only.time;
      } else {
        inTime = only.time;
      }
    } else if (uniquePunches.length >= 2) {
      // If both explicit IN and OUT punches exist (e.g. ERP / AttendGate logs), use earliest IN and latest OUT
      // so overnight night-shift punches under the same attendance_date keep IN and OUT in the right order.
      const explicitIns = uniquePunches.filter((p) => p.punchType === 'IN');
      const explicitOuts = uniquePunches.filter((p) => p.punchType === 'OUT');
      if (explicitIns.length > 0 && explicitOuts.length > 0) {
        inTime = explicitIns[0].time;
        outTime = explicitOuts[explicitOuts.length - 1].time;
      } else if (nightShift) {
        // For unlabeled same-day punches on a night shift (e.g. 08:00 & 20:00 stored on one date),
        // treat evening punch as IN and morning punch as OUT when spread spans overnight.
        const schedStartM = timeStrToMinutes(nightShift.startTime);
        const eveningFloorM = Math.max(12 * 60, Math.min(schedStartM - 240, 17 * 60));
        const firstM = timeStrToMinutes(uniquePunches[0].time);
        const lastM = timeStrToMinutes(uniquePunches[uniquePunches.length - 1].time);
        if (firstM <= 12 * 60 && lastM >= eveningFloorM) {
          inTime = uniquePunches[uniquePunches.length - 1].time;
          outTime = uniquePunches[0].time;
        } else {
          inTime = uniquePunches[0].time;
          outTime = uniquePunches[uniquePunches.length - 1].time;
        }
      } else {
        inTime = uniquePunches[0].time;
        outTime = uniquePunches[uniquePunches.length - 1].time;
      }
    }

    const inMonth = bucket.date.startsWith(activeMonthKey);
    if (inMonth) {
      if (isSingle) singlePunchCount++;
      activeMonthSummaries.push({
        employeeId: bucket.employee.employeeId,
        punchCardId: bucket.employee.punchCardId || '',
        employeeName: bucket.employee.name,
        department: bucket.employee.department,
        date: bucket.date,
        inTime,
        outTime,
        punchCount: rawCount,
        isSinglePunch: isSingle,
        inMonth: true,
        ...(isCrossDayOut ? {isCrossDayOut: true, outDate: bucket.pairedOutDate} : {}),
      });
    } else {
      otherMonthSummariesCount++;
      otherMonthKeySet.add(bucket.date.slice(0, 7));
    }
  }

  activeMonthSummaries.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.employeeId.localeCompare(b.employeeId, undefined, {numeric: true});
  });

  return {
    activeMonthSummaries,
    otherMonthSummariesCount,
    otherMonthKeys: Array.from(otherMonthKeySet).sort().reverse(),
    singlePunchCount,
    crossDayPairedCount,
  };
}

/**
 * Main entry point: parses original ZKTeco `.dat` / `.txt` USB logs as well as
 * ZKBioTime / ZKTime.Net / Attendance Management `.xlsx`, `.xls`, `.csv`, `.tsv` files.
 */
export async function parseZktecoPunchFile(params: {
  fileName: string;
  buffer: ArrayBuffer;
  employees: Employee[];
  activeMonthKey: string;
  dateOrder?: DateOrderPreference;
  isEn?: boolean;
  shifts?: ShiftDefinition[];
  rosterEntries?: RosterEntry[];
}): Promise<ZkParseResult> {
  const {
    fileName,
    buffer,
    employees,
    activeMonthKey,
    dateOrder = 'auto_dmy',
    isEn = false,
    shifts = [],
    rosterEntries = [],
  } = params;
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const matchEmployee = buildEmployeeMatcher(employees);

  const isBinaryExcel = ext === 'xlsx' || ext === 'xls';

  // 1. Text-based files (.dat, .txt, .log, .tsv, .csv): first check for native headerless ZKTeco attlog.dat format
  if (!isBinaryExcel) {
    const text = decodeTextBuffer(buffer);
    const lines = text.split(/\r?\n/);

    if (looksLikeRawZktecoLog(lines, dateOrder)) {
      const events: ParsedPunchEvent[] = [];
      const unmatchedSet = new Set<string>();
      let nonEmptyCount = 0;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        nonEmptyCount++;

        const parsed = parseRawZktecoLine(line, dateOrder);
        if (!parsed) continue;

        const emp = matchEmployee(parsed.rawId);
        if (!emp) unmatchedSet.add(parsed.rawId);

        events.push({
          lineNumber: i + 1,
          rawIdentifier: parsed.rawId,
          matchedEmployee: emp,
          date: parsed.date,
          time: parsed.time,
          punchType: parsed.punchType,
          deviceId: parsed.deviceId,
          verifyMode: parsed.verifyMode,
          isValid: Boolean(emp && parsed.date && parsed.time),
        });
      }

      const summary = summarizePunchEvents(events, activeMonthKey, {
        shifts,
        rosterEntries,
        allowCrossDayPairing: true,
      });
      const isDatExt = ext === 'dat' || fileName.toLowerCase().includes('attlog');

      return {
        detectedFormat: isDatExt ? 'zkteco_dat' : 'zkteco_txt_no_header',
        detectedFormatLabelBn: isDatExt
          ? 'অরিজিনাল ZKTeco USB লগ (attlog.dat)'
          : 'ZKTeco র-টেক্সট পাঞ্চ লগ (.txt/.log)',
        detectedFormatLabelEn: isDatExt
          ? 'Original ZKTeco USB Log (attlog.dat)'
          : 'ZKTeco Raw Text Punch Log (.txt/.log)',
        totalRawLines: nonEmptyCount,
        validPunchEvents: events.filter((e) => e.isValid).length,
        skippedSupersededCount: 0,
        activeMonthSummaries: summary.activeMonthSummaries,
        otherMonthSummariesCount: summary.otherMonthSummariesCount,
        otherMonthKeys: summary.otherMonthKeys,
        unmatchedIdentifiers: Array.from(unmatchedSet),
        singlePunchCount: summary.singlePunchCount,
        crossDayPairedCount: summary.crossDayPairedCount,
      };
    }
  }

  // 2. Tabular files (.xlsx, .csv, .tsv, or headered .txt) via safe ExcelJS / pure-JS CSV parser
  let rows: unknown[][] = [];
  try {
    const workbook = await readSpreadsheetWorkbook(buffer, fileName);
    const firstSheetName = workbook.sheetNames[0];
    if (!firstSheetName) {
      throw new Error('Empty workbook');
    }
    rows = workbook.sheets[firstSheetName] || [];
  } catch (err) {
    const isLegacyXls = err instanceof Error && err.message === 'LEGACY_XLS_UNSUPPORTED';
    return {
      detectedFormat: 'generic_csv_excel',
      detectedFormatLabelBn: isLegacyXls ? 'পুরোনো .xls ফরম্যাট' : 'অজানা ফাইল ফরম্যাট',
      detectedFormatLabelEn: isLegacyXls ? 'Legacy .xls Format' : 'Unknown File Format',
      totalRawLines: 0,
      validPunchEvents: 0,
      skippedSupersededCount: 0,
      activeMonthSummaries: [],
      otherMonthSummariesCount: 0,
      otherMonthKeys: [],
      unmatchedIdentifiers: [],
      singlePunchCount: 0,
      parseError: isLegacyXls
        ? isEn
          ? 'Legacy .xls format is disabled for security. Please re-save the file as .xlsx or .csv and upload again.'
          : 'নিরাপত্তার জন্য পুরোনো .xls ফরম্যাট বন্ধ রাখা হয়েছে। ফাইলটি .xlsx বা .csv হিসেবে সেভ করে আবার আপলোড করুন।'
        : isEn
          ? 'Could not read the file. Please upload a valid ZKTeco (.dat, .txt) or Excel/CSV (.xlsx, .csv) punch file.'
          : 'ফাইলটি পড়া যায়নি। সঠিক ZKTeco (.dat, .txt) অথবা Excel/CSV (.xlsx, .csv) পাঞ্চ ফাইল আপলোড করুন।',
    };
  }

  if (rows.length < 2) {
    return {
      detectedFormat: 'generic_csv_excel',
      detectedFormatLabelBn: 'অপর্যাপ্ত ডাটা',
      detectedFormatLabelEn: 'Insufficient Data',
      totalRawLines: rows.length,
      validPunchEvents: 0,
      skippedSupersededCount: 0,
      activeMonthSummaries: [],
      otherMonthSummariesCount: 0,
      otherMonthKeys: [],
      unmatchedIdentifiers: [],
      singlePunchCount: 0,
      parseError: isEn
        ? 'Not enough data rows found in the uploaded file.'
        : 'আপলোড করা ফাইলে পর্যাপ্ত ডাটা সারি পাওয়া যায়নি।',
    };
  }

  const detected = detectHeaderAndColumns(rows);
  if (!detected) {
    return {
      detectedFormat: 'generic_csv_excel',
      detectedFormatLabelBn: 'কলাম সনাক্ত হয়নি',
      detectedFormatLabelEn: 'Columns Not Detected',
      totalRawLines: rows.length,
      validPunchEvents: 0,
      skippedSupersededCount: 0,
      activeMonthSummaries: [],
      otherMonthSummariesCount: 0,
      otherMonthKeys: [],
      unmatchedIdentifiers: [],
      singlePunchCount: 0,
      parseError: isEn
        ? 'Could not detect required columns (e.g. AC-No./UserID/Punch ID and Date/Time) or raw ZKTeco attlog.dat format.'
        : 'ফাইলে প্রয়োজনীয় কলাম (যেমন AC-No./UserID/Punch ID এবং Date/Time) অথবা ZKTeco attlog.dat ফরম্যাট সনাক্ত করা যায়নি।',
    };
  }

  const events: ParsedPunchEvent[] = [];
  const unmatchedSet = new Set<string>();
  let totalDataRows = 0;
  let skippedSupersededCount = 0;

  for (let i = detected.headerRowIndex + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length === 0) continue;

    const rawId = String(r[detected.idIdx] ?? '').trim();
    if (!rawId) continue;
    totalDataRows++;

    // Skip superseded / ineffective punch rows (e.g., AttendGate SUPERSEDED or ERP is_effective=false)
    const effVal = detected.effectiveIdx !== -1 ? r[detected.effectiveIdx] : undefined;
    const statusVal = detected.rowStatusIdx !== -1 ? r[detected.rowStatusIdx] : undefined;
    if (isRowSupersededOrIneffective(effVal, statusVal)) {
      skippedSupersededCount++;
      continue;
    }

    const emp = matchEmployee(rawId);
    if (!emp) unmatchedSet.add(rawId);

    const parsedDt = parseFlexibleDateTime(r[detected.dateIdx], dateOrder);
    const date = parsedDt.date;

    if (detected.mode === 'daily_inout') {
      const inT = detected.inTimeIdx !== -1 ? parseFlexibleTime(r[detected.inTimeIdx]) : '';
      const outT = detected.outTimeIdx !== -1 ? parseFlexibleTime(r[detected.outTimeIdx]) : '';

      if (inT) {
        events.push({
          lineNumber: i + 1,
          rawIdentifier: rawId,
          matchedEmployee: emp,
          date,
          time: inT,
          punchType: 'IN',
          isValid: Boolean(emp && date),
        });
      }
      if (outT) {
        events.push({
          lineNumber: i + 1,
          rawIdentifier: rawId,
          matchedEmployee: emp,
          date,
          time: outT,
          punchType: 'OUT',
          isValid: Boolean(emp && date),
        });
      }
    } else {
      const rawTimeCell = detected.timeIdx !== -1 ? r[detected.timeIdx] : '';
      const separateTime = detected.timeIdx !== -1 ? parseFlexibleTime(rawTimeCell) : '';
      const time = separateTime || parsedDt.time;
      const stateFromCol =
        detected.stateIdx !== -1 ? parseZkInOutState(r[detected.stateIdx]) : undefined;
      const punchType = stateFromCol ?? parseZkInOutState(rawTimeCell);

      events.push({
        lineNumber: i + 1,
        rawIdentifier: rawId,
        matchedEmployee: emp,
        date,
        time,
        punchType,
        isValid: Boolean(emp && date && time),
      });
    }
  }

  const summary = summarizePunchEvents(events, activeMonthKey, {
    shifts,
    rosterEntries,
    allowCrossDayPairing: detected.mode !== 'daily_inout',
  });
  const formatType: ZkDetectedFormat =
    detected.detectedSubtype === 'attendgate_erp'
      ? 'attendgate_erp'
      : detected.detectedSubtype === 'attendgate_daily'
        ? 'attendgate_daily'
        : detected.mode === 'daily_inout'
          ? 'zkteco_daily_inout'
          : isBinaryExcel
            ? 'zkteco_excel_log'
            : 'generic_csv_excel';

  const formatLabels: Record<ZkDetectedFormat, {bn: string; en: string}> = {
    zkteco_dat: {
      bn: 'অরিজিনাল ZKTeco USB লগ (attlog.dat)',
      en: 'Original ZKTeco USB Log (attlog.dat)',
    },
    zkteco_txt_no_header: {
      bn: 'ZKTeco র-টেক্সট পাঞ্চ লগ (.txt/.log)',
      en: 'ZKTeco Raw Text Punch Log (.txt/.log)',
    },
    zkteco_daily_inout: {
      bn: 'ZKTeco দৈনিক ইন-আউট রিপোর্ট (Clock In / Clock Out)',
      en: 'ZKTeco Daily IN/OUT Report (Clock In / Clock Out)',
    },
    attendgate_erp: {
      bn: 'AttendGate / ERP পাঞ্চ লগ (.csv)',
      en: 'AttendGate / ERP Punch Log (.csv)',
    },
    attendgate_daily: {
      bn: 'AttendGate দৈনিক পাঞ্চ রিপোর্ট (.csv)',
      en: 'AttendGate Daily Punch Report (.csv)',
    },
    zkteco_excel_log: {
      bn: 'ZKTeco / Excel পাঞ্চ লগ (.xlsx/.xls)',
      en: 'ZKTeco / Excel Punch Log (.xlsx/.xls)',
    },
    generic_csv_excel: {
      bn: 'ZKTeco / CSV পাঞ্চ লগ (.csv)',
      en: 'ZKTeco / CSV Punch Log (.csv)',
    },
  };

  return {
    detectedFormat: formatType,
    detectedFormatLabelBn: formatLabels[formatType].bn,
    detectedFormatLabelEn: formatLabels[formatType].en,
    totalRawLines: totalDataRows,
    validPunchEvents: events.filter((e) => e.isValid).length,
    skippedSupersededCount,
    activeMonthSummaries: summary.activeMonthSummaries,
    otherMonthSummariesCount: summary.otherMonthSummariesCount,
    otherMonthKeys: summary.otherMonthKeys,
    unmatchedIdentifiers: Array.from(unmatchedSet),
    singlePunchCount: summary.singlePunchCount,
  };
}

/**
 * Generates an authentic ZKTeco USB `1_attlog.dat` sample file using actual active employees
 * for the selected month so HR can verify or test ZKTeco import immediately.
 */
export function buildSampleZktecoDatContent(employees: Employee[], year: number, month: number): string {
  const active = employees.filter((e) => e.status === 'Active').slice(0, 6);
  const ym = `${year}-${pad2(month)}`;
  const lines: string[] = [];

  const targetList =
    active.length > 0
      ? active.map((e, idx) => ({
          pin: (e.punchCardId || e.employeeId).trim() || String(101 + idx),
        }))
      : [{pin: '101'}, {pin: '102'}];

  targetList.forEach((item, idx) => {
    const inMin = pad2((idx * 3) % 12);
    const outHour = idx % 2 === 0 ? '17' : '19';
    const outMin = pad2(5 + ((idx * 4) % 20));
    // Standard ZKTeco firmware USB attlog.dat format: \tPIN\tYYYY-MM-DD HH:MM:SS\tDeviceID\tState(0=IN,1=OUT)\tVerify(1=FP)\tWorkCode(0)
    lines.push(`\t${item.pin}\t${ym}-01 08:${inMin}:12\t1\t0\t1\t0`);
    lines.push(`\t${item.pin}\t${ym}-01 ${outHour}:${outMin}:44\t1\t1\t1\t0`);
    lines.push(`\t${item.pin}\t${ym}-02 08:${pad2((idx * 5) % 18)}:05\t1\t0\t1\t0`);
    lines.push(`\t${item.pin}\t${ym}-02 17:${pad2(10 + idx * 2)}:31\t1\t1\t1\t0`);
  });

  return `${lines.join('\r\n')}\r\n`;
}
