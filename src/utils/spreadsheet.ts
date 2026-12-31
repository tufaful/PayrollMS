export interface ParsedSpreadsheetWorkbook {
  sheetNames: string[];
  sheets: Record<string, unknown[][]>;
}

export interface ExcelDateParts {
  y: number;
  m: number;
  d: number;
  H: number;
  M: number;
  S: number;
}

/**
 * Pure-JS Excel 1900 serial date decoder (matches SheetJS SSF.parse_date_code
 * including the historical Lotus 1-2-3 1900 leap-year offset).
 */
export function excelSerialToDateParts(serial: number): ExcelDateParts | null {
  if (!Number.isFinite(serial) || serial < 0) return null;
  let wholeDays = Math.floor(serial);
  const fracDay = serial - wholeDays;

  let totalSeconds = Math.round(fracDay * 86400);
  if (totalSeconds >= 86400) {
    totalSeconds -= 86400;
    wholeDays += 1;
  }

  const H = Math.floor(totalSeconds / 3600);
  const M = Math.floor((totalSeconds % 3600) / 60);
  const S = totalSeconds % 60;

  if (wholeDays === 60) {
    return {y: 1900, m: 2, d: 29, H, M, S};
  }
  if (wholeDays < 60) {
    // 1899-12-31 + wholeDays
    const dt = new Date(Date.UTC(1899, 11, 31 + wholeDays));
    return {
      y: dt.getUTCFullYear(),
      m: dt.getUTCMonth() + 1,
      d: dt.getUTCDate(),
      H,
      M,
      S,
    };
  }
  // 1899-12-30 + wholeDays (accounting for skipped 1900-02-29)
  const dt = new Date(Date.UTC(1899, 11, 30 + wholeDays));
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
    H,
    M,
    S,
  };
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/, 5).join('\n');
  const counts = [
    {d: '\t', c: (sample.match(/\t/g) || []).length},
    {d: ',', c: (sample.match(/,/g) || []).length},
    {d: ';', c: (sample.match(/;/g) || []).length},
  ];
  counts.sort((a, b) => b.c - a.c);
  return counts[0].c > 0 ? counts[0].d : ',';
}

/**
 * RFC-4180 aware CSV/TSV parser supporting quoted cells, escaped quotes,
 * BOM stripping, and CRLF/LF line endings.
 */
export function parseDelimitedText(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  if (!text.trim()) return [];
  const delim = detectDelimiter(text);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function unwrapExcelCellValue(val: unknown): unknown {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    // ExcelJS reads spreadsheet dates in UTC to avoid local timezone drift
    return new Date(
      val.getUTCFullYear(),
      val.getUTCMonth(),
      val.getUTCDate(),
      val.getUTCHours(),
      val.getUTCMinutes(),
      val.getUTCSeconds()
    );
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return (obj.richText as Array<{text?: string}>)
        .map((part) => part.text || '')
        .join('');
    }
    if ('result' in obj) {
      return unwrapExcelCellValue(obj.result);
    }
    if (typeof obj.text === 'string') {
      return obj.text;
    }
    if (obj.error) {
      return '';
    }
  }
  return val;
}

function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function hasLegacyXlsSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  );
}

export function decodeSpreadsheetText(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', {fatal: false}).decode(buffer);
  } catch {
    return new TextDecoder().decode(buffer);
  }
}

/**
 * Safely reads `.xlsx`, `.csv`, `.tsv`, or delimited `.txt` files into row matrices
 * using lazy-loaded ExcelJS for `.xlsx` (avoiding legacy vulnerable SheetJS dependency).
 */
export async function readSpreadsheetWorkbook(
  buffer: ArrayBuffer,
  fileName = ''
): Promise<ParsedSpreadsheetWorkbook> {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const bytes = new Uint8Array(buffer);

  if (ext === 'xls' || hasLegacyXlsSignature(bytes)) {
    throw new Error('LEGACY_XLS_UNSUPPORTED');
  }

  const isTextFormat =
    ext === 'csv' || ext === 'tsv' || ext === 'txt' || (!hasZipSignature(bytes) && ext !== 'xlsx');

  if (isTextFormat) {
    const text = decodeSpreadsheetText(buffer);
    const matrix = parseDelimitedText(text);
    const sheetName = fileName ? fileName.replace(/\.[^.]+$/, '').slice(0, 31) || 'Sheet1' : 'Sheet1';
    return {
      sheetNames: [sheetName],
      sheets: {[sheetName]: matrix},
    };
  }

  const {default: ExcelJS} = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheetNames: string[] = [];
  const sheets: Record<string, unknown[][]> = {};

  wb.worksheets.forEach((ws) => {
    const matrix: unknown[][] = [];
    let maxCols = 0;

    ws.eachRow({includeEmpty: true}, (row) => {
      const values = row.values as unknown[];
      // ExcelJS row.values is 1-indexed (index 0 is always empty)
      const normalized = values.slice(1).map(unwrapExcelCellValue);
      if (normalized.length > maxCols) maxCols = normalized.length;
      matrix.push(normalized);
    });

    // Pad rows to uniform width matching previous SheetJS {header: 1, defval: ''} behavior
    const padded = matrix.map((r) => {
      if (r.length >= maxCols) return r;
      const copy = [...r];
      while (copy.length < maxCols) copy.push('');
      return copy;
    });

    sheetNames.push(ws.name);
    sheets[ws.name] = padded;
  });

  if (sheetNames.length === 0) {
    throw new Error('Empty workbook');
  }

  return {sheetNames, sheets};
}
