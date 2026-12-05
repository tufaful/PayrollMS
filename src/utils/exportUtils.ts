import * as XLSX from 'xlsx';

export interface MultiSheetExcelInput {
  sheetName: string;
  headers: string[];
  rows: (string | number)[][];
}

function buildWorksheet(headers: string[], rows: (string | number)[][]): XLSX.WorkSheet {
  const worksheetData = [headers, ...rows];
  const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);

  worksheet['!cols'] = headers.map((header, colIdx) => {
    const maxLen = Math.max(
      header.length,
      ...rows.map((r) => String(r[colIdx] ?? '').length)
    );
    return {wch: Math.min(38, Math.max(12, maxLen + 3))};
  });

  return worksheet;
}

function sanitizeFilename(filename: string, ext: string): string {
  const cleaned = filename.replace(/[<>:"/\\|?*]/g, '_').trim() || `export${ext}`;
  return cleaned.endsWith(ext) ? cleaned : `${cleaned}${ext}`;
}

export function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const worksheet = buildWorksheet(headers, rows);
  const workbook = XLSX.utils.book_new();
  const safeName = sheetName.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet1';
  XLSX.utils.book_append_sheet(workbook, worksheet, safeName);
  XLSX.writeFile(workbook, sanitizeFilename(filename, '.xlsx'));
}

export function exportMultiSheetExcel(
  filename: string,
  sheets: MultiSheetExcelInput[]
): void {
  if (sheets.length === 0) return;
  const workbook = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  sheets.forEach((sheet, idx) => {
    const base =
      sheet.sheetName.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 28) ||
      `Sheet ${idx + 1}`;
    let candidate = base.slice(0, 31);
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${base.slice(0, 27)}_${suffix}`;
      suffix++;
    }
    usedNames.add(candidate.toLowerCase());

    const worksheet = buildWorksheet(sheet.headers, sheet.rows);
    XLSX.utils.book_append_sheet(workbook, worksheet, candidate);
  });

  XLSX.writeFile(workbook, sanitizeFilename(filename, '.xlsx'));
}

export function exportToCSV(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const escapeCsvCell = (cell: string | number): string => {
    let str = String(cell ?? '');
    if (typeof cell === 'string' && /^[=@\t\r]/.test(str)) {
      str = `'${str}`;
    } else if (typeof cell === 'string' && /^[+-](?![\d.\s৳])/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];

  // UTF-8 BOM ensures Excel opens Bengali Unicode characters properly
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = sanitizeFilename(filename, '.csv');
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function triggerPrintPdf(): void {
  window.print();
}
