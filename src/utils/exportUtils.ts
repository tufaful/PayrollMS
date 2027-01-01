import type ExcelJS from 'exceljs';

export interface MultiSheetExcelInput {
  sheetName: string;
  headers: string[];
  rows: (string | number)[][];
}

export function neutralizeFormulaCell(val: string | number): string | number {
  if (typeof val !== 'string') return val;
  if (/^[=@\t\r]/.test(val)) {
    return `'${val}`;
  }
  // Block formulas like +1+1+cmd|... or -2+3 while allowing plain signed numbers (+500, -12.50)
  if (/^[+-]/.test(val) && !/^[+-]?\s*৳?\s*[\d,]+(\.\d+)?\s*%?$/.test(val.trim())) {
    return `'${val}`;
  }
  return val;
}

function sanitizeFilename(filename: string, ext: string): string {
  const cleaned = filename.replace(/[<>:"/\\|?*]/g, '_').trim() || `export${ext}`;
  return cleaned.endsWith(ext) ? cleaned : `${cleaned}${ext}`;
}

function populateWorksheet(
  worksheet: ExcelJS.Worksheet,
  headers: string[],
  rows: (string | number)[][]
): void {
  const safeHeaders = headers.map((h) => String(neutralizeFormulaCell(h)));
  const headerRow = worksheet.addRow(safeHeaders);
  headerRow.font = {bold: true};

  rows.forEach((row) => {
    worksheet.addRow(row.map(neutralizeFormulaCell));
  });

  worksheet.columns = headers.map((header, colIdx) => {
    const maxLen = Math.max(
      header.length,
      ...rows.map((r) => String(r[colIdx] ?? '').length)
    );
    return {width: Math.min(38, Math.max(12, maxLen + 3))};
  });
}

async function triggerExcelDownload(
  workbook: ExcelJS.Workbook,
  filename: string
): Promise<void> {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', sanitizeFilename(filename, '.xlsx'));
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number)[][]
): Promise<void> {
  const {default: ExcelJS} = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const safeName = sheetName.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet1';
  const worksheet = workbook.addWorksheet(safeName);
  populateWorksheet(worksheet, headers, rows);
  await triggerExcelDownload(workbook, filename);
}

export async function exportMultiSheetExcel(
  filename: string,
  sheets: MultiSheetExcelInput[]
): Promise<void> {
  if (sheets.length === 0) return;
  const {default: ExcelJS} = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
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

    const worksheet = workbook.addWorksheet(candidate);
    populateWorksheet(worksheet, sheet.headers, sheet.rows);
  });

  await triggerExcelDownload(workbook, filename);
}

export function exportToCSV(
  filename: string,
  headers: string[],
  rows: (string | number)[][]
): void {
  const escapeCsvCell = (cell: string | number): string => {
    const str = String(neutralizeFormulaCell(cell ?? ''));
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];

  // UTF-8 BOM ensures Excel opens Bengali characters properly
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', sanitizeFilename(filename, '.csv'));
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function triggerPrintPdf(): void {
  window.print();
}
