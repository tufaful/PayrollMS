import type ExcelJS from 'exceljs';
import {neutralizeFormulaCell} from './exportUtils';
import {formatMonthLabel} from '../shared/formatters';
import {
  round2,
  type AppLanguage,
  type AppSettings,
  type CalculatedSalaryRow,
  type MonthConfig,
  type MonthlyAdjustment,
} from '../shared/payrollEngine';

export type PayrollConflictMode = 'overwrite' | 'skip_existing';

export interface OtColumnMapping {
  employeeIdCol: number;
  extraRegularOtCol: number;
  extraHolidayOtCol: number;
}

export interface BonusColumnMapping {
  employeeIdCol: number;
  attendanceBonusCol: number;
  festivalBonusCol: number;
  productionBonusCol: number;
  nightAllowanceCol: number;
  otherBonusCol: number;
  otherDeductionCol: number;
  deductionNoteCol: number;
}

export interface ParsedOtRow {
  rowNum: number;
  employeeId: string;
  matchedRow?: CalculatedSalaryRow;
  importedExtraReg?: number;
  importedExtraHol?: number;
  mergedExtraReg: number;
  mergedExtraHol: number;
  updatedFieldCount: number;
  skippedFieldCount: number;
  isValid: boolean;
  isDuplicate?: boolean;
  isSkippedAll?: boolean;
  errorReason?: string;
}

export interface ParsedOtResult {
  rows: ParsedOtRow[];
  duplicateCount: number;
  blankSkippedCount: number;
  unmatchedIds: string[];
}

export interface ParsedBonusRow {
  rowNum: number;
  employeeId: string;
  matchedRow?: CalculatedSalaryRow;
  importedAttBonus?: number;
  importedFestBonus?: number;
  importedProdBonus?: number;
  importedNightAllow?: number;
  importedOtherBonus?: number;
  importedOtherDed?: number;
  importedDedNote?: string;
  mergedPayload: {
    extraRegularOtHours: number;
    extraHolidayOtHours: number;
    attendanceBonus: number;
    attendanceBonusOverride: number | null;
    festivalBonus: number;
    productionBonus: number;
    nightAllowance: number;
    otherBonus: number;
    otherDeduction: number;
    deductionNote: string;
  };
  updatedFieldCount: number;
  skippedFieldCount: number;
  isValid: boolean;
  isDuplicate?: boolean;
  isSkippedAll?: boolean;
  errorReason?: string;
}

export interface ParsedBonusResult {
  rows: ParsedBonusRow[];
  duplicateCount: number;
  blankSkippedCount: number;
  unmatchedIds: string[];
}

function isSummaryOrTotalRow(rawId: string): boolean {
  const s = rawId.trim().toLowerCase();
  return (
    s === 'total' ||
    s === 'grand total' ||
    s.startsWith('সর্বমোট') ||
    s.startsWith('মোট') ||
    s.startsWith('total (')
  );
}

export function parseOptionalNonNegNumber(
  raw: unknown,
  options?: {max?: number; label?: string; language?: AppLanguage}
): {provided: boolean; value?: number; error?: string} {
  const isEn = (options?.language ?? 'bn') === 'en';
  if (raw === undefined || raw === null) return {provided: false};
  const s = String(raw).trim();
  if (!s || s === '-' || s === '--') return {provided: false};
  const cleaned = s.replace(/[৳$,€£₹,\s]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) {
    return {
      provided: true,
      error: isEn
        ? `${options?.label || 'Value'} cannot be negative ("${s}")`
        : `${options?.label || 'সংখ্যা'} ঋণাত্মক হতে পারবে না ("${s}")`,
    };
  }
  if (options?.max !== undefined && n > options.max) {
    return {
      provided: true,
      error: isEn
        ? `${options.label || 'Value'} must be at most ${options.max} ("${s}")`
        : `${options.label || 'মান'} সর্বোচ্চ ${options.max} হতে হবে ("${s}")`,
    };
  }
  return {provided: true, value: round2(n)};
}

export function detectBestPayrollHeaderRow(
  matrix: unknown[][],
  kind: 'ot' | 'bonus'
): number {
  const maxScan = Math.min(matrix.length, 10);
  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = matrix[r] || [];
    const cells = row.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (cells.length < 2) continue;

    let score = 0;
    for (const c of cells) {
      const lower = c.toLowerCase();
      if (/employee.*id|emp.*id|কর্মী.*আইডি|punch.*card|পাঞ্চ.*কার্ড|^id$/i.test(lower)) {
        score += 5;
      } else if (kind === 'ot') {
        if (/extra.*ot|regular.*ot|holiday.*ot|অতিরিক্ত.*ot|নিয়মিত.*ot|ছুটির.*ot/i.test(lower)) {
          score += 3;
        }
      } else {
        if (
          /attendance.*bonus|festival.*bonus|production.*bonus|night.*allow|other.*bonus|deduction|হাজিরা.*বোনাস|উৎসব.*বোনাস|প্রোডাকশন|নাইট.*ভাতা|অন্যান্য.*বোনাস|কর্তন/i.test(
            lower
          )
        ) {
          score += 3;
        }
      }
      if (/name|নাম|department|ডিপার্টমেন্ট/i.test(lower)) {
        score += 1;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  return bestIdx;
}

function matchHeaderByPatterns(headers: string[], patterns: RegExp[], exclude?: RegExp): number {
  for (const rx of patterns) {
    const idx = headers.findIndex((h) => {
      const t = h.trim();
      if (exclude && exclude.test(t)) return false;
      return rx.test(t);
    });
    if (idx !== -1) return idx;
  }
  return -1;
}

export function autoDetectOtMapping(headers: string[]): OtColumnMapping {
  const employeeIdCol = matchHeaderByPatterns(headers, [
    /^employee\s*id$/i,
    /^emp\s*id$/i,
    /^কর্মী\s*আইডি$/i,
    /^punch\s*card$/i,
    /^পাঞ্চ\s*কার্ড$/i,
    /employee.*id|emp.*id|কর্মী.*আইডি|punch.*card/i,
    /^id$/i,
  ]);

  const extraRegularOtCol = matchHeaderByPatterns(
    headers,
    [
      /^extra\s*regular\s*ot/i,
      /^অতিরিক্ত\s*reg\.?\s*ot/i,
      /^অতিরিক্ত\s*regular\s*ot/i,
      /^extra\s*reg\.?\s*ot/i,
      /^regular\s*ot$/i,
    ],
    /daily|দৈনিক|rate|রেট|amount|টাকা|মোট/i
  );

  const extraHolidayOtCol = matchHeaderByPatterns(
    headers,
    [
      /^extra\s*holiday\s*ot/i,
      /^অতিরিক্ত\s*hol\.?\s*ot/i,
      /^অতিরিক্ত\s*holiday\s*ot/i,
      /^extra\s*hol\.?\s*ot/i,
      /^holiday\s*ot$/i,
    ],
    /daily|দৈনিক|rate|রেট|amount|টাকা|মোট/i
  );

  return {employeeIdCol, extraRegularOtCol, extraHolidayOtCol};
}

export function autoDetectBonusMapping(headers: string[]): BonusColumnMapping {
  const employeeIdCol = matchHeaderByPatterns(headers, [
    /^employee\s*id$/i,
    /^emp\s*id$/i,
    /^কর্মী\s*আইডি$/i,
    /^punch\s*card$/i,
    /^পাঞ্চ\s*কার্ড$/i,
    /employee.*id|emp.*id|কর্মী.*আইডি|punch.*card/i,
    /^id$/i,
  ]);

  const attendanceBonusCol = matchHeaderByPatterns(headers, [
    /^attendance\s*bonus/i,
    /^হাজিরা\s*বোনাস/i,
    /attendance.*bonus/i,
  ]);

  const festivalBonusCol = matchHeaderByPatterns(headers, [
    /^festival\s*bonus/i,
    /^উৎসব\s*বোনাস/i,
    /festival/i,
  ]);

  const productionBonusCol = matchHeaderByPatterns(headers, [
    /^production\s*bonus/i,
    /^প্রোডাকশন\s*বোনাস/i,
    /production/i,
  ]);

  const nightAllowanceCol = matchHeaderByPatterns(headers, [
    /^night\s*allowance/i,
    /^নাইট\s*ভাতা/i,
    /night/i,
  ]);

  const otherBonusCol = matchHeaderByPatterns(
    headers,
    [/^other\s*bonus/i, /^অন্যান্য\s*বোনাস/i],
    /total|মোট/i
  );

  const otherDeductionCol = matchHeaderByPatterns(headers, [
    /^other\s*deduction/i,
    /^অন্যান্য\s*কর্তন/i,
    /^অগ্রিম\s*কর্তন/i,
    /^deduction$/i,
  ]);

  const deductionNoteCol = matchHeaderByPatterns(headers, [
    /^deduction\s*note/i,
    /^কর্তনের\s*নোট/i,
    /^কর্তনের\s*কারণ/i,
    /^note$/i,
    /^নোট$/i,
  ]);

  return {
    employeeIdCol,
    attendanceBonusCol,
    festivalBonusCol,
    productionBonusCol,
    nightAllowanceCol,
    otherBonusCol,
    otherDeductionCol,
    deductionNoteCol,
  };
}

export function parseOtImportMatrix(params: {
  matrix: unknown[][];
  headerRowIdx: number;
  mapping: OtColumnMapping;
  conflictMode: PayrollConflictMode;
  rowByEmpLookup: Map<string, CalculatedSalaryRow>;
  adjustmentByEmp: Map<string, MonthlyAdjustment>;
  language?: AppLanguage;
}): ParsedOtResult {
  const {
    matrix,
    headerRowIdx,
    mapping,
    conflictMode,
    rowByEmpLookup,
    adjustmentByEmp,
    language = 'bn',
  } = params;
  const isEn = language === 'en';
  const rows: ParsedOtRow[] = [];
  let blankSkippedCount = 0;
  const unmatchedSet = new Set<string>();
  const seenEmpIds = new Map<string, number>();

  const getCell = (row: unknown[], colIdx: number) =>
    colIdx >= 0 && colIdx < row.length ? row[colIdx] : '';

  for (let rIdx = headerRowIdx + 1; rIdx < matrix.length; rIdx++) {
    const r = matrix[rIdx] || [];
    if (r.every((c) => String(c ?? '').trim() === '')) continue;

    const rawId = String(getCell(r, mapping.employeeIdCol) ?? '').trim();
    if (isSummaryOrTotalRow(rawId)) continue;

    const rawReg = getCell(r, mapping.extraRegularOtCol);
    const rawHol = getCell(r, mapping.extraHolidayOtCol);

    const hasInput = [rawReg, rawHol].some((v) => {
      const s = String(v ?? '').trim();
      return s !== '' && s !== '-' && s !== '--';
    });

    if (!rawId) {
      if (!hasInput) continue;
      rows.push({
        rowNum: rIdx + 1,
        employeeId: '',
        mergedExtraReg: 0,
        mergedExtraHol: 0,
        updatedFieldCount: 0,
        skippedFieldCount: 0,
        isValid: false,
        errorReason: isEn ? 'Employee ID is empty' : 'কর্মী আইডি খালি',
      });
      continue;
    }

    const matchedRow = rowByEmpLookup.get(rawId.toLowerCase());
    if (!matchedRow) {
      unmatchedSet.add(rawId);
      rows.push({
        rowNum: rIdx + 1,
        employeeId: rawId,
        mergedExtraReg: 0,
        mergedExtraHol: 0,
        updatedFieldCount: 0,
        skippedFieldCount: 0,
        isValid: false,
        errorReason: isEn ? `ID "${rawId}" not found` : `আইডি "${rawId}" পাওয়া যায়নি`,
      });
      continue;
    }

    if (!hasInput) {
      blankSkippedCount += 1;
      continue;
    }

    const regParsed = parseOptionalNonNegNumber(rawReg, {
      max: 744,
      label: 'Extra Regular OT',
      language,
    });
    const holParsed = parseOptionalNonNegNumber(rawHol, {
      max: 744,
      label: 'Extra Holiday OT',
      language,
    });

    if (regParsed.error || holParsed.error) {
      rows.push({
        rowNum: rIdx + 1,
        employeeId: matchedRow.employee.employeeId,
        matchedRow,
        mergedExtraReg: 0,
        mergedExtraHol: 0,
        updatedFieldCount: 0,
        skippedFieldCount: 0,
        isValid: false,
        errorReason: regParsed.error || holParsed.error,
      });
      continue;
    }

    const existing = adjustmentByEmp.get(matchedRow.employee.employeeId);
    const existingReg = round2(existing?.extraRegularOtHours ?? 0);
    const existingHol = round2(existing?.extraHolidayOtHours ?? 0);

    let mergedExtraReg = existingReg;
    let mergedExtraHol = existingHol;
    let updatedFieldCount = 0;
    let skippedFieldCount = 0;

    if (regParsed.provided && regParsed.value !== undefined) {
      if (conflictMode === 'skip_existing' && existingReg > 0) {
        skippedFieldCount += 1;
      } else {
        mergedExtraReg = regParsed.value;
        updatedFieldCount += 1;
      }
    }

    if (holParsed.provided && holParsed.value !== undefined) {
      if (conflictMode === 'skip_existing' && existingHol > 0) {
        skippedFieldCount += 1;
      } else {
        mergedExtraHol = holParsed.value;
        updatedFieldCount += 1;
      }
    }

    const prevSeen = seenEmpIds.get(matchedRow.employee.employeeId) || 0;
    seenEmpIds.set(matchedRow.employee.employeeId, prevSeen + 1);

    rows.push({
      rowNum: rIdx + 1,
      employeeId: matchedRow.employee.employeeId,
      matchedRow,
      importedExtraReg: regParsed.provided ? regParsed.value : undefined,
      importedExtraHol: holParsed.provided ? holParsed.value : undefined,
      mergedExtraReg,
      mergedExtraHol,
      updatedFieldCount,
      skippedFieldCount,
      isValid: true,
      isDuplicate: prevSeen > 0,
      isSkippedAll: updatedFieldCount === 0 && skippedFieldCount > 0,
    });
  }

  return {
    rows,
    duplicateCount: rows.filter((r) => r.isDuplicate).length,
    blankSkippedCount,
    unmatchedIds: Array.from(unmatchedSet),
  };
}

export function parseBonusImportMatrix(params: {
  matrix: unknown[][];
  headerRowIdx: number;
  mapping: BonusColumnMapping;
  conflictMode: PayrollConflictMode;
  rowByEmpLookup: Map<string, CalculatedSalaryRow>;
  adjustmentByEmp: Map<string, MonthlyAdjustment>;
  language?: AppLanguage;
}): ParsedBonusResult {
  const {
    matrix,
    headerRowIdx,
    mapping,
    conflictMode,
    rowByEmpLookup,
    adjustmentByEmp,
    language = 'bn',
  } = params;
  const isEn = language === 'en';
  const rows: ParsedBonusRow[] = [];
  let blankSkippedCount = 0;
  const unmatchedSet = new Set<string>();
  const seenEmpIds = new Map<string, number>();

  const getCell = (row: unknown[], colIdx: number) =>
    colIdx >= 0 && colIdx < row.length ? row[colIdx] : '';

  const emptyPayload = {
    extraRegularOtHours: 0,
    extraHolidayOtHours: 0,
    attendanceBonus: 0,
    attendanceBonusOverride: null as number | null,
    festivalBonus: 0,
    productionBonus: 0,
    nightAllowance: 0,
    otherBonus: 0,
    otherDeduction: 0,
    deductionNote: '',
  };

  for (let rIdx = headerRowIdx + 1; rIdx < matrix.length; rIdx++) {
    const r = matrix[rIdx] || [];
    if (r.every((c) => String(c ?? '').trim() === '')) continue;

    const rawId = String(getCell(r, mapping.employeeIdCol) ?? '').trim();
    if (isSummaryOrTotalRow(rawId)) continue;

    const rawAtt = getCell(r, mapping.attendanceBonusCol);
    const rawFest = getCell(r, mapping.festivalBonusCol);
    const rawProd = getCell(r, mapping.productionBonusCol);
    const rawNight = getCell(r, mapping.nightAllowanceCol);
    const rawOther = getCell(r, mapping.otherBonusCol);
    const rawDed = getCell(r, mapping.otherDeductionCol);
    const rawNote = getCell(r, mapping.deductionNoteCol);

    const hasInput = [rawAtt, rawFest, rawProd, rawNight, rawOther, rawDed, rawNote].some((v) => {
      const s = String(v ?? '').trim();
      return s !== '' && s !== '-' && s !== '--';
    });

    if (!rawId) {
      if (!hasInput) continue;
      rows.push({
        rowNum: rIdx + 1,
        employeeId: '',
        mergedPayload: emptyPayload,
        updatedFieldCount: 0,
        skippedFieldCount: 0,
        isValid: false,
        errorReason: isEn ? 'Employee ID is empty' : 'কর্মী আইডি খালি',
      });
      continue;
    }

    const matchedRow = rowByEmpLookup.get(rawId.toLowerCase());
    if (!matchedRow) {
      unmatchedSet.add(rawId);
      rows.push({
        rowNum: rIdx + 1,
        employeeId: rawId,
        mergedPayload: emptyPayload,
        updatedFieldCount: 0,
        skippedFieldCount: 0,
        isValid: false,
        errorReason: isEn ? `ID "${rawId}" not found` : `আইডি "${rawId}" পাওয়া যায়নি`,
      });
      continue;
    }

    if (!hasInput) {
      blankSkippedCount += 1;
      continue;
    }

    const attParsed = parseOptionalNonNegNumber(rawAtt, {label: 'Attendance Bonus', language});
    const festParsed = parseOptionalNonNegNumber(rawFest, {label: 'Festival Bonus', language});
    const prodParsed = parseOptionalNonNegNumber(rawProd, {label: 'Production Bonus', language});
    const nightParsed = parseOptionalNonNegNumber(rawNight, {label: 'Night Allowance', language});
    const otherParsed = parseOptionalNonNegNumber(rawOther, {label: 'Other Bonus', language});
    const dedParsed = parseOptionalNonNegNumber(rawDed, {label: 'Other Deduction', language});

    const firstErr = [
      attParsed.error,
      festParsed.error,
      prodParsed.error,
      nightParsed.error,
      otherParsed.error,
      dedParsed.error,
    ].find(Boolean);

    if (firstErr) {
      rows.push({
        rowNum: rIdx + 1,
        employeeId: matchedRow.employee.employeeId,
        matchedRow,
        mergedPayload: emptyPayload,
        updatedFieldCount: 0,
        skippedFieldCount: 0,
        isValid: false,
        errorReason: firstErr,
      });
      continue;
    }

    const existing = adjustmentByEmp.get(matchedRow.employee.employeeId);
    const existingAttOverride = existing?.attendanceBonusOverride ?? null;
    const existingAtt = existing?.attendanceBonus ?? 0;
    const existingFest = existing?.festivalBonus ?? 0;
    const existingProd = existing?.productionBonus ?? 0;
    const existingNight = existing?.nightAllowance ?? 0;
    const existingOther = existing?.otherBonus ?? 0;
    const existingDed = existing?.otherDeduction ?? 0;
    const existingNote = existing?.deductionNote ?? '';

    let mergedAttOverride = existingAttOverride;
    let mergedAtt = existingAtt;
    let mergedFest = existingFest;
    let mergedProd = existingProd;
    let mergedNight = existingNight;
    let mergedOther = existingOther;
    let mergedDed = existingDed;
    let mergedNote = existingNote;

    let updatedFieldCount = 0;
    let skippedFieldCount = 0;

    if (attParsed.provided && attParsed.value !== undefined) {
      if (conflictMode === 'skip_existing' && existingAttOverride !== null) {
        skippedFieldCount += 1;
      } else {
        mergedAttOverride = attParsed.value;
        mergedAtt = attParsed.value;
        updatedFieldCount += 1;
      }
    }

    const mergeNumField = (
      parsed: {provided: boolean; value?: number},
      current: number,
      assign: (val: number) => void
    ) => {
      if (!parsed.provided || parsed.value === undefined) return;
      if (conflictMode === 'skip_existing' && current > 0) {
        skippedFieldCount += 1;
      } else {
        assign(parsed.value);
        updatedFieldCount += 1;
      }
    };

    mergeNumField(festParsed, existingFest, (v) => (mergedFest = v));
    mergeNumField(prodParsed, existingProd, (v) => (mergedProd = v));
    mergeNumField(nightParsed, existingNight, (v) => (mergedNight = v));
    mergeNumField(otherParsed, existingOther, (v) => (mergedOther = v));
    mergeNumField(dedParsed, existingDed, (v) => (mergedDed = v));

    const noteStr = String(rawNote ?? '').trim();
    if (noteStr !== '' && noteStr !== '-' && noteStr !== '--') {
      if (conflictMode === 'skip_existing' && existingNote.trim() !== '') {
        skippedFieldCount += 1;
      } else {
        mergedNote = noteStr;
        updatedFieldCount += 1;
      }
    }

    const prevSeen = seenEmpIds.get(matchedRow.employee.employeeId) || 0;
    seenEmpIds.set(matchedRow.employee.employeeId, prevSeen + 1);

    rows.push({
      rowNum: rIdx + 1,
      employeeId: matchedRow.employee.employeeId,
      matchedRow,
      importedAttBonus: attParsed.provided ? attParsed.value : undefined,
      importedFestBonus: festParsed.provided ? festParsed.value : undefined,
      importedProdBonus: prodParsed.provided ? prodParsed.value : undefined,
      importedNightAllow: nightParsed.provided ? nightParsed.value : undefined,
      importedOtherBonus: otherParsed.provided ? otherParsed.value : undefined,
      importedOtherDed: dedParsed.provided ? dedParsed.value : undefined,
      importedDedNote: noteStr || undefined,
      mergedPayload: {
        extraRegularOtHours: existing?.extraRegularOtHours ?? 0,
        extraHolidayOtHours: existing?.extraHolidayOtHours ?? 0,
        attendanceBonus: mergedAtt,
        attendanceBonusOverride: mergedAttOverride,
        festivalBonus: mergedFest,
        productionBonus: mergedProd,
        nightAllowance: mergedNight,
        otherBonus: mergedOther,
        otherDeduction: mergedDed,
        deductionNote: mergedNote,
      },
      updatedFieldCount,
      skippedFieldCount,
      isValid: true,
      isDuplicate: prevSeen > 0,
      isSkippedAll: updatedFieldCount === 0 && skippedFieldCount > 0,
    });
  }

  return {
    rows,
    duplicateCount: rows.filter((r) => r.isDuplicate).length,
    blankSkippedCount,
    unmatchedIds: Array.from(unmatchedSet),
  };
}

async function downloadExcelJsWorkbook(workbook: ExcelJS.Workbook, fileName: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function generateOtTemplateXlsx(params: {
  settings: AppSettings;
  monthConfig: MonthConfig;
  filteredRows: CalculatedSalaryRow[];
}): Promise<void> {
  const {settings, monthConfig, filteredRows} = params;
  if (filteredRows.length === 0) return;

  const isEn = settings.language === 'en';
  const monthLabel = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);
  const {default: ExcelJS} = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.factoryName || 'Overtime Management';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('OT_Import_Template', {
    views: [{state: 'frozen', xSplit: 2, ySplit: 1}],
  });

  const headers = [
    'Employee ID',
    'Punch Card',
    'Name',
    'Department',
    'Designation',
    'Daily Regular OT (ReadOnly)',
    'Daily Holiday OT (ReadOnly)',
    'Extra Regular OT',
    'Extra Holiday OT',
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
    {width: 15},
    {width: 24},
    {width: 18},
    {width: 20},
    {width: 22},
    {width: 22},
    {width: 18},
    {width: 18},
  ];

  const otHoursValidation: ExcelJS.DataValidation = {
    type: 'decimal',
    operator: 'between',
    allowBlank: true,
    formulae: [0, 744],
    showInputMessage: true,
    promptTitle: 'Extra OT Hours',
    prompt: isEn
      ? 'Enter extra monthly OT hours between 0 and 744 (leave blank to keep existing value)'
      : '০ থেকে ৭৪৪ এর মধ্যে অতিরিক্ত মাসিক OT ঘণ্টা লিখুন (খালি রাখলে আগের মান থাকবে)',
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: isEn ? 'Invalid OT Hours' : 'অবৈধ OT ঘণ্টা',
    error: isEn
      ? 'Extra OT hours must be between 0 and 744.'
      : 'অতিরিক্ত OT ঘণ্টা অবশ্যই ০ থেকে ৭৪৪ এর মধ্যে হতে হবে।',
  };

  for (const r of filteredRows) {
    const dataRow = sheet.addRow([
      neutralizeFormulaCell(r.employee.employeeId),
      neutralizeFormulaCell(r.employee.punchCardId || ''),
      neutralizeFormulaCell(r.employee.name),
      neutralizeFormulaCell(r.employee.department),
      neutralizeFormulaCell(r.employee.designation),
      r.dailyRegularOtHours,
      r.dailyHolidayOtHours,
      r.extraRegularOtHours,
      r.extraHolidayOtHours,
    ]);

    for (let c = 6; c <= 7; c++) {
      dataRow.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {argb: 'FFF8FAFC'},
      };
      dataRow.getCell(c).font = {color: {argb: 'FF64748B'}};
    }
    dataRow.getCell(8).dataValidation = otHoursValidation;
    dataRow.getCell(9).dataValidation = otHoursValidation;
  }

  // Instructions Sheet
  const guide = workbook.addWorksheet(isEn ? 'Instructions' : 'নির্দেশিকা (Instructions)');
  guide.columns = [{width: 30}, {width: 32}, {width: 58}];
  const tRow = guide.addRow([
    isEn
      ? `${settings.factoryName || 'Company'} — Extra Monthly Overtime (OT) Import Guide`
      : `${settings.factoryName || 'প্রতিষ্ঠান'} — অতিরিক্ত মাসিক ওভারটাইম (OT) ইমপোর্ট নির্দেশিকা`,
  ]);
  tRow.font = {bold: true, size: 13, color: {argb: 'FF0F766E'}};
  guide.mergeCells('A1:C1');

  guide.addRow([
    isEn ? 'Active Month' : 'সক্রিয় মাস (Active Month)',
    `${monthLabel} (${monthConfig.monthKey})`,
    isEn
      ? 'Data in this template applies exclusively to the selected month'
      : 'এই টেমপ্লেটের ডাটা শুধুমাত্র নির্বাচিত মাসের জন্য প্রযোজ্য',
  ]);
  guide.addRow([
    isEn ? 'Filtered Scope' : 'অন্তর্ভুক্ত কর্মী (Filtered Scope)',
    isEn
      ? `${filteredRows.length} filtered employee(s)`
      : `${filteredRows.length} জন ফিল্টারকৃত কর্মী`,
    isEn
      ? 'Generated from the currently active filters on the Overtime Management page'
      : 'ওভারটাইম পেজের সক্রিয় ফিল্টার অনুযায়ী বাছাইকৃত কর্মীদের নিয়ে তৈরি',
  ]);
  guide.addRow([]);

  const sec = guide.addRow(
    isEn
      ? ['Column / Rule', 'Accepted Values', 'Detailed Instructions']
      : ['কলাম / নিয়ম', 'গ্রহণযোগ্য মান', 'বিস্তারিত নির্দেশনা']
  );
  sec.eachCell((cell) => {
    cell.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF0F766E'}};
  });

  const rows: Array<[string, string, string]> = isEn
    ? [
        [
          'Employee ID / Punch Card',
          'Employee ID or Punch Card',
          'Either identifier can match the worker; do not modify these ID columns',
        ],
        [
          'Daily Regular / Holiday OT (ReadOnly)',
          'Daily attendance OT reference',
          'Auto-calculated from daily attendance logs — these columns are not overwritten on import',
        ],
        [
          'Extra Regular OT & Extra Holiday OT',
          '0 to 744 (decimals supported)',
          'Enter only extra monthly OT hours outside daily logs to avoid double counting',
        ],
        [
          'Blank Cells',
          'Previous value preserved',
          'Leaving a cell blank preserves the worker’s existing saved OT and bonus/allowance values',
        ],
        [
          'Conflict Policy (Overwrite vs Fill Missing)',
          'Two modes supported',
          'Selecting Fill Missing Only keeps existing values > 0 untouched and only fills empty/zero cells',
        ],
      ]
    : [
        [
          'Employee ID / Punch Card',
          'কর্মী আইডি বা পাঞ্চ কার্ড',
          'উভয় আইডি দিয়েই কর্মী ম্যাচ করা যাবে; এই কলাম পরিবর্তন করবেন না',
        ],
        [
          'Daily Regular / Holiday OT (ReadOnly)',
          'দৈনিক হাজিরার OT রেফারেন্স',
          'এগুলো দৈনিক হাজিরা থেকে স্বয়ংক্রিয় গণনাকৃত OT — ইমপোর্টে এগুলো পরিবর্তিত হবে না',
        ],
        [
          'Extra Regular OT & Extra Holiday OT',
          '০ থেকে ৭৪৪ (দশমিক সমর্থিত)',
          'দৈনিক হাজিরার বাইরে শুধুমাত্র অতিরিক্ত মাসিক OT ঘণ্টা এখানে দিন; দুইবার গণনা এড়ান',
        ],
        [
          'খালি ঘর (Blank Cells)',
          'আগের মান সুরক্ষিত থাকে',
          'যে ঘর খালি রাখবেন তাতে কর্মীর আগের সেভ করা মান বা বোনাস-ভাতা সম্পূর্ণ অপরিবর্তিত থাকবে',
        ],
        [
          'কনফ্লিক্ট পলিসি (Overwrite vs Fill Missing)',
          'দুটি মোড সমর্থিত',
          'Fill Missing Only বেছে নিলে আগে থেকেই >০ থাকা OT ঘর অক্ষত রেখে কেবল ০/ফাঁকা ঘর পূরণ করবে',
        ],
      ];
  rows.forEach((item) => guide.addRow(item));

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

  await downloadExcelJsWorkbook(
    workbook,
    `OT_Import_Template_${monthConfig.monthKey}_${filteredRows.length}emp.xlsx`
  );
}

export async function generateBonusTemplateXlsx(params: {
  settings: AppSettings;
  monthConfig: MonthConfig;
  filteredRows: CalculatedSalaryRow[];
  adjustments: MonthlyAdjustment[];
}): Promise<void> {
  const {settings, monthConfig, filteredRows, adjustments} = params;
  if (filteredRows.length === 0) return;

  const isEn = settings.language === 'en';
  const monthLabel = formatMonthLabel(monthConfig.year, monthConfig.month, settings.language);
  const adjMap = new Map<string, MonthlyAdjustment>();
  adjustments.forEach((a) => adjMap.set(a.employeeId, a));

  const {default: ExcelJS} = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.factoryName || 'Bonus & Allowance Management';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Bonus_Allowance_Template', {
    views: [{state: 'frozen', xSplit: 2, ySplit: 1}],
  });

  const headers = [
    'Employee ID',
    'Punch Card',
    'Name',
    'Department',
    'Basic Salary (ReadOnly)',
    'Gross Salary (ReadOnly)',
    'Attendance Bonus',
    'Festival Bonus',
    'Production Bonus',
    'Night Allowance',
    'Other Bonus',
    'Other Deduction',
    'Deduction Note',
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
    {width: 15},
    {width: 24},
    {width: 18},
    {width: 18},
    {width: 18},
    {width: 18},
    {width: 16},
    {width: 17},
    {width: 16},
    {width: 15},
    {width: 16},
    {width: 26},
  ];

  const nonNegMoneyValidation: ExcelJS.DataValidation = {
    type: 'decimal',
    operator: 'greaterThanOrEqual',
    allowBlank: true,
    formulae: [0],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: isEn ? 'Invalid Amount' : 'অবৈধ টাকার পরিমাণ',
    error: isEn
      ? 'Bonus or deduction amount must be zero or a positive number.'
      : 'বোনাস বা কর্তনের পরিমাণ শূন্য বা ধনাত্মক সংখ্যা হতে হবে।',
  };

  for (const r of filteredRows) {
    const adj = adjMap.get(r.employee.employeeId);
    const dataRow = sheet.addRow([
      neutralizeFormulaCell(r.employee.employeeId),
      neutralizeFormulaCell(r.employee.punchCardId || ''),
      neutralizeFormulaCell(r.employee.name),
      neutralizeFormulaCell(r.employee.department),
      r.employee.basicSalary,
      r.grossSalary,
      adj?.attendanceBonusOverride != null ? adj.attendanceBonusOverride : '',
      r.festivalBonus || 0,
      r.productionBonus || 0,
      r.nightAllowance || 0,
      r.otherBonus || 0,
      r.otherDeduction || 0,
      neutralizeFormulaCell(r.deductionNote || ''),
    ]);

    for (let c = 5; c <= 6; c++) {
      dataRow.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {argb: 'FFF8FAFC'},
      };
      dataRow.getCell(c).font = {color: {argb: 'FF64748B'}};
    }
    for (let c = 7; c <= 12; c++) {
      dataRow.getCell(c).dataValidation = nonNegMoneyValidation;
    }
  }

  // Instructions Sheet
  const guide = workbook.addWorksheet(isEn ? 'Instructions' : 'নির্দেশিকা (Instructions)');
  guide.columns = [{width: 30}, {width: 32}, {width: 58}];
  const tRow = guide.addRow([
    isEn
      ? `${settings.factoryName || 'Company'} — Bonus, Allowance & Deduction Import Guide`
      : `${settings.factoryName || 'প্রতিষ্ঠান'} — বোনাস, ভাতা ও কর্তন ইমপোর্ট নির্দেশিকা`,
  ]);
  tRow.font = {bold: true, size: 13, color: {argb: 'FF0F766E'}};
  guide.mergeCells('A1:C1');

  guide.addRow([
    isEn ? 'Active Month' : 'সক্রিয় মাস (Active Month)',
    `${monthLabel} (${monthConfig.monthKey})`,
    isEn
      ? 'Bonuses and allowances in this template are saved strictly for the selected month'
      : 'এই টেমপ্লেটের বোনাস ও ভাতা শুধুমাত্র নির্বাচিত মাসের জন্য সংরক্ষিত হবে',
  ]);
  guide.addRow([
    isEn ? 'Filtered Scope' : 'অন্তর্ভুক্ত কর্মী (Filtered Scope)',
    isEn
      ? `${filteredRows.length} filtered employee(s)`
      : `${filteredRows.length} জন ফিল্টারকৃত কর্মী`,
    isEn
      ? 'Generated from the currently active filters on the Bonus & Allowance page'
      : 'বেতন ও বোনাস পেজের সক্রিয় ফিল্টার অনুযায়ী বাছাইকৃত কর্মীদের নিয়ে তৈরি',
  ]);
  guide.addRow([]);

  const sec = guide.addRow(
    isEn
      ? ['Column / Rule', 'Accepted Values', 'Detailed Instructions']
      : ['কলাম / নিয়ম', 'গ্রহণযোগ্য মান', 'বিস্তারিত নির্দেশনা']
  );
  sec.eachCell((cell) => {
    cell.font = {bold: true, color: {argb: 'FFFFFFFF'}};
    cell.fill = {type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF0F766E'}};
  });

  const rows: Array<[string, string, string]> = isEn
    ? [
        [
          'Basic & Gross Salary (ReadOnly)',
          'Salary reference columns',
          'Included for easy percentage (%) bonus formulas — not overwritten on import',
        ],
        [
          'Attendance Bonus',
          'Blank or number ≥ 0',
          'Leave blank to keep automatic full-attendance bonus logic; enter 0 or an amount for a manual override',
        ],
        [
          'Festival, Production, Night, Other Bonus',
          'Amount ≥ 0',
          'Enter the bonus or allowance amount; leave blank to keep the existing saved value unchanged',
        ],
        [
          'Other Deduction & Deduction Note',
          'Amount ≥ 0 + short reason',
          'Enter advance/other deduction amount and reason (up to 200 characters)',
        ],
        [
          'Field-Level Conflict Policy',
          'Overwrite / Fill Missing Only',
          'In Fill Missing Only mode, existing bonuses > 0 are preserved and only blank/zero cells are filled',
        ],
      ]
    : [
        [
          'Basic & Gross Salary (ReadOnly)',
          'বেতন রেফারেন্স কলাম',
          'শতাংশ (%) ভিত্তিক বোনাস ফর্মুলা লেখার সুবিধার্থে বেসিক ও মোট বেতন দেখানো হয়েছে (ইমপোর্টে বদলাবে না)',
        ],
        [
          'Attendance Bonus',
          'খালি অথবা ≥ ০ সংখ্যা',
          'খালি রাখলে পূর্ণ-হাজিরার স্বয়ংক্রিয় নিয়ম বহাল থাকবে; ০ বা নির্দিষ্ট টাকা লিখলে ম্যানুয়াল ওভাররাইড সেভ হবে',
        ],
        [
          'Festival, Production, Night, Other Bonus',
          '≥ ০ (টাকা)',
          'নির্দিষ্ট বোনাস বা ভাতার টাকার পরিমাণ লিখুন; খালি রাখলে আগের মান অপরিবর্তিত থাকবে',
        ],
        [
          'Other Deduction & Deduction Note',
          '≥ ০ (টাকা) + সংক্ষিপ্ত কারণ',
          'অগ্রিম বা অন্যান্য কর্তনের পরিমাণ এবং কারণ (সর্বোচ্চ ২০০ অক্ষর) লিখুন',
        ],
        [
          'ফিল্ড-ভিত্তিক কনফ্লিক্ট পলিসি',
          'Overwrite / Fill Missing Only',
          'Fill Missing Only মোডে আগে থেকেই >০ থাকা বোনাস অক্ষত রেখে কেবল ফাঁকা/০ ঘরগুলো পূরণ করা হবে',
        ],
      ];
  rows.forEach((item) => guide.addRow(item));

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

  await downloadExcelJsWorkbook(
    workbook,
    `Bonus_Allowance_Template_${monthConfig.monthKey}_${filteredRows.length}emp.xlsx`
  );
}
