import crypto from 'node:crypto';
import {
  getMonthKey,
  round2,
  DEFAULT_LATE_POLICY_CONFIG,
  DEFAULT_PF_CONFIG,
  DEFAULT_TAX_CONFIG,
  type AppSettings,
  type MonthConfig,
} from '../../src/shared/payrollEngine.ts';
import {db} from './connection.ts';

export const DEFAULT_SETTINGS: AppSettings = {
  factoryName: 'Corporate HR & Payroll',
  factoryAddress: '',
  factoryLogo: '',
  defaultWeeklyHolidays: [5], // Friday
  regularOtRate: 65,
  holidayOtRate: 130,
  holidayOtMode: 'multiplier',
  holidayOtMultiplier: 2,
  payableDaysMode: 'fixed_30',
  customPayableDays: 30,
  attendanceDeductionEnabled: true,
  deductionBasis: 'basic',
  otFormulaMode: 'fixed_rate',
  defaultAttendanceBonus: 1000,
  currency: 'BDT',
  currencySymbol: '',
  language: 'en',
  idleTimeoutMinutes: 15,
  bankAdvice: {
    preparedByName: '',
    preparedByTitle: 'HR & Payroll Officer',
    checkedByName: '',
    checkedByTitle: 'Accounts Manager',
    authorizedByName: '',
    authorizedByTitle: 'Managing Director / Director',
    defaultSubject: 'Request for Salary Disbursement via Bank Transfer / MFS',
    defaultFooterNote: 'Please debit our company account and credit the respective employee accounts as listed above.',
  },
  taxConfig: {...DEFAULT_TAX_CONFIG, slabs: DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s}))},
  pfConfig: {...DEFAULT_PF_CONFIG},
  latePolicyConfig: {...DEFAULT_LATE_POLICY_CONFIG},
};

export function normalizeIdleTimeoutMinutes(value: unknown): number {
  const num = Number(value);
  if (num === 0 || num === 5 || num === 10 || num === 15 || num === 30 || num === 60) {
    return num;
  }
  return 15;
}

export function normalizeTaxConfig(raw: unknown): AppSettings['taxConfig'] {
  if (!raw || typeof raw !== 'object') {
    return {...DEFAULT_TAX_CONFIG, slabs: DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s}))};
  }
  const obj = raw as Record<string, unknown>;
  const slabs = Array.isArray(obj.slabs)
    ? obj.slabs
        .map((s) => {
          const item = s as Record<string, unknown>;
          const upTo =
            item.upToAnnualAmount === null || item.upToAnnualAmount === undefined || String(item.upToAnnualAmount).trim() === ''
              ? null
              : Math.max(0, Number(item.upToAnnualAmount) || 0);
          return {
            upToAnnualAmount: upTo === 0 ? null : upTo,
            ratePercent: Math.max(0, Math.min(100, Number(item.ratePercent) || 0)),
          };
        })
        .slice(0, 12)
    : DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s}));
  const femaleRaw =
    obj.femaleAnnualExemptionAmount !== undefined &&
    obj.femaleAnnualExemptionAmount !== null &&
    String(obj.femaleAnnualExemptionAmount).trim() !== ''
      ? Math.max(0, Number(obj.femaleAnnualExemptionAmount) || 0)
      : undefined;
  const rebateRaw =
    obj.rebatePercent !== undefined &&
    obj.rebatePercent !== null &&
    String(obj.rebatePercent).trim() !== ''
      ? Math.max(0, Math.min(100, Number(obj.rebatePercent) || 0))
      : 0;
  return {
    enabled: Boolean(obj.enabled),
    basis: obj.basis === 'basic' ? 'basic' : 'gross',
    annualExemptionAmount: Math.max(0, Number(obj.annualExemptionAmount) || 0),
    femaleAnnualExemptionAmount: femaleRaw,
    includeBonusAndOtInAnnual: Boolean(obj.includeBonusAndOtInAnnual),
    rebatePercent: rebateRaw,
    prorateByAttendance: Boolean(obj.prorateByAttendance),
    slabs: slabs.length > 0 ? slabs : DEFAULT_TAX_CONFIG.slabs.map((s) => ({...s})),
  };
}

export function normalizePfConfig(raw: unknown): AppSettings['pfConfig'] {
  if (!raw || typeof raw !== 'object') return {...DEFAULT_PF_CONFIG};
  const obj = raw as Record<string, unknown>;
  return {
    enabled: Boolean(obj.enabled),
    basis: obj.basis === 'gross' ? 'gross' : 'basic',
    employeeContributionPercent: Math.max(0, Math.min(100, Number(obj.employeeContributionPercent) || 0)),
    employerContributionPercent: Math.max(0, Math.min(100, Number(obj.employerContributionPercent) || 0)),
    prorateByAttendance: Boolean(obj.prorateByAttendance),
  };
}

export function normalizeLatePolicyConfig(raw: unknown): AppSettings['latePolicyConfig'] {
  if (!raw || typeof raw !== 'object') return {...DEFAULT_LATE_POLICY_CONFIG};
  const obj = raw as Record<string, unknown>;
  const maxRaw =
    obj.maxPenaltyDaysPerMonth === null || obj.maxPenaltyDaysPerMonth === undefined || String(obj.maxPenaltyDaysPerMonth).trim() === ''
      ? null
      : Math.max(0, Number(obj.maxPenaltyDaysPerMonth) || 0);
  return {
    enabled: Boolean(obj.enabled),
    lateDaysPerPenalty: Math.max(1, Math.floor(Number(obj.lateDaysPerPenalty) || 3)),
    deductDaysPerPenalty: Math.max(0, Number(obj.deductDaysPerPenalty) || 0),
    basis: obj.basis === 'gross' ? 'gross' : 'basic',
    maxPenaltyDaysPerMonth: maxRaw,
  };
}

export function getSettings(): AppSettings {
  const row = db.prepare('SELECT data FROM settings WHERE id = 1').get() as {data: string} | undefined;
  if (!row) {
    const defaultSettings = {...DEFAULT_SETTINGS, language: 'en' as const};
    db.prepare('INSERT INTO settings (id, data) VALUES (1, ?)').run(JSON.stringify(defaultSettings));
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_lang_en_v1', '1')").run();
    return defaultSettings;
  }
  try {
    const parsed = JSON.parse(row.data) as Partial<AppSettings>;
    const langMigrated = db
      .prepare("SELECT value FROM meta WHERE key = 'default_lang_en_v1'")
      .get();
    if (!langMigrated) {
      const merged = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        language: 'en' as const,
        idleTimeoutMinutes: normalizeIdleTimeoutMinutes(parsed.idleTimeoutMinutes),
        taxConfig: normalizeTaxConfig(parsed.taxConfig),
        pfConfig: normalizePfConfig(parsed.pfConfig),
        latePolicyConfig: normalizeLatePolicyConfig(parsed.latePolicyConfig),
      };
      db.prepare(
        'INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'
      ).run(JSON.stringify(merged));
      db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_lang_en_v1', '1')").run();
      return merged;
    }
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      language: parsed.language === 'bn' ? 'bn' : 'en',
      idleTimeoutMinutes: normalizeIdleTimeoutMinutes(parsed.idleTimeoutMinutes),
      taxConfig: normalizeTaxConfig(parsed.taxConfig),
      pfConfig: normalizePfConfig(parsed.pfConfig),
      latePolicyConfig: normalizeLatePolicyConfig(parsed.latePolicyConfig),
    };
  } catch {
    return {...DEFAULT_SETTINGS, language: 'en'};
  }
}

export function saveSettings(next: AppSettings): AppSettings {
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...next,
    language: next.language === 'bn' ? 'bn' : 'en',
    currency: (next.currency || 'BDT').trim().toUpperCase() || 'BDT',
    currencySymbol: (next.currencySymbol || '').trim(),
    idleTimeoutMinutes: normalizeIdleTimeoutMinutes(next.idleTimeoutMinutes),
    taxConfig: normalizeTaxConfig(next.taxConfig),
    pfConfig: normalizePfConfig(next.pfConfig),
    latePolicyConfig: normalizeLatePolicyConfig(next.latePolicyConfig),
  };
  db.prepare(
    'INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'
  ).run(JSON.stringify(merged));
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('default_lang_en_v1', '1')").run();
  return merged;
}


const monthHashCache = new Map<string, string>();

export function invalidateMonthHashCache(monthKey?: string): void {
  if (monthKey) {
    monthHashCache.delete(monthKey);
  } else {
    monthHashCache.clear();
  }
}

export function computeMonthDataHash(monthKey: string): string {
  const cfg = db
    .prepare(
      'SELECT monthKey, year, month, weeklyHolidays, regularOtRate, holidayOtRate, holidayOtMode, holidayOtMultiplier, payableDaysMode, customPayableDays, attendanceDeductionEnabled, deductionBasis, otFormulaMode FROM month_configs WHERE monthKey = ?'
    )
    .get(monthKey);

  // Stream rows directly into SHA-256 so 150k+ attendance rows never allocate a giant JS array/JSON string,
  // while remaining byte-for-byte identical to JSON.stringify({cfg, att, adj}).
  const hash = crypto.createHash('sha256');
  hash.update('{');
  if (cfg !== undefined) {
    hash.update('"cfg":');
    hash.update(JSON.stringify(cfg));
    hash.update(',');
  }
  hash.update('"att":[');

  const attStmt = db.prepare(
    "SELECT employeeId, day, status, regularOtHours, holidayOtHours, COALESCE(inTime, '') as inTime, COALESCE(outTime, '') as outTime, COALESCE(lateMinutes, 0) as lateMinutes, COALESCE(compOffDays, 0) as compOffDays FROM attendance WHERE monthKey = ? ORDER BY employeeId, day"
  );
  let firstAtt = true;
  for (const row of attStmt.iterate(monthKey)) {
    if (!firstAtt) hash.update(',');
    else firstAtt = false;
    hash.update(JSON.stringify(row));
  }

  hash.update('],"adj":[');
  const adjStmt = db.prepare(
    'SELECT employeeId, extraRegularOtHours, extraHolidayOtHours, attendanceBonus, festivalBonus, productionBonus, nightAllowance, otherBonus, otherDeduction, deductionNote FROM monthly_adjustments WHERE monthKey = ? ORDER BY employeeId'
  );
  let firstAdj = true;
  for (const row of adjStmt.iterate(monthKey)) {
    if (!firstAdj) hash.update(',');
    else firstAdj = false;
    hash.update(JSON.stringify(row));
  }

  hash.update(']}');
  const digest = hash.digest('hex');
  monthHashCache.set(monthKey, digest);
  return digest;
}

export function refreshMonthHashIfUnlocked(monthKey: string): void {
  const row = db
    .prepare('SELECT isLocked FROM month_configs WHERE monthKey = ?')
    .get(monthKey) as {isLocked: number} | undefined;
  monthHashCache.delete(monthKey);
  if (row && !row.isLocked) {
    const hash = computeMonthDataHash(monthKey);
    db.prepare('UPDATE month_configs SET dataHash = ? WHERE monthKey = ?').run(hash, monthKey);
  }
}

export function getOrCreateMonthConfig(year: number, month: number): MonthConfig {
  const monthKey = getMonthKey(year, month);
  const row = db
    .prepare('SELECT * FROM month_configs WHERE monthKey = ?')
    .get(monthKey) as Record<string, unknown> | undefined;

  if (!row) {
    const settings = getSettings();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO month_configs (
        monthKey, year, month, weeklyHolidays, regularOtRate, holidayOtRate,
        holidayOtMode, holidayOtMultiplier, payableDaysMode, customPayableDays,
        attendanceDeductionEnabled, deductionBasis, otFormulaMode, defaultAttendanceBonus, isLocked, dataHash, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?)`
    ).run(
      monthKey,
      year,
      month,
      JSON.stringify(settings.defaultWeeklyHolidays),
      round2(settings.regularOtRate),
      round2(settings.holidayOtRate),
      settings.holidayOtMode,
      round2(settings.holidayOtMultiplier),
      settings.payableDaysMode,
      settings.customPayableDays,
      settings.attendanceDeductionEnabled ? 1 : 0,
      settings.deductionBasis,
      settings.otFormulaMode,
      round2(settings.defaultAttendanceBonus),
      now
    );
    const hash = computeMonthDataHash(monthKey);
    db.prepare('UPDATE month_configs SET dataHash = ? WHERE monthKey = ?').run(hash, monthKey);
    return getOrCreateMonthConfig(year, month);
  }

  const isLocked = Boolean(row.isLocked);
  const storedHash = String(row.dataHash || '');
  const currentHash = monthHashCache.get(monthKey) ?? computeMonthDataHash(monthKey);
  const integrityValid = !storedHash || storedHash === currentHash;

  return {
    monthKey: String(row.monthKey),
    year: Number(row.year),
    month: Number(row.month),
    weeklyHolidays: JSON.parse(String(row.weeklyHolidays || '[5]')) as number[],
    regularOtRate: Number(row.regularOtRate),
    holidayOtRate: Number(row.holidayOtRate),
    holidayOtMode: row.holidayOtMode as MonthConfig['holidayOtMode'],
    holidayOtMultiplier: Number(row.holidayOtMultiplier),
    payableDaysMode: row.payableDaysMode as MonthConfig['payableDaysMode'],
    customPayableDays: Number(row.customPayableDays),
    attendanceDeductionEnabled: Boolean(row.attendanceDeductionEnabled),
    deductionBasis: row.deductionBasis as MonthConfig['deductionBasis'],
    otFormulaMode: (row.otFormulaMode as MonthConfig['otFormulaMode']) || 'fixed_rate',
    defaultAttendanceBonus:
      row.defaultAttendanceBonus != null
        ? Number(row.defaultAttendanceBonus)
        : getSettings().defaultAttendanceBonus,
    isLocked,
    dataHash: storedHash,
    integrityValid,
    updatedAt: String(row.updatedAt || ''),
  };
}



export function ensureEnglishLabelsMigrationV1(): void {
  const done = db.prepare("SELECT value FROM meta WHERE key = 'english_labels_migrated_v1'").get();
  if (done) return;

  const now = new Date().toISOString();
  const deptMap: Array<[string, string]> = [
    ['Sewing (সুইং)', 'Sewing'],
    ['Cutting (কাটিং)', 'Cutting'],
    ['Finishing (ফিনিশিং)', 'Finishing'],
    ['Quality (কোয়ালিটি)', 'Quality'],
    ['Iron (আয়রন)', 'Iron'],
    ['Packing (প্যাকিং)', 'Packing'],
    ['Store (স্টোর)', 'Store'],
    ['Maintenance (মেইনটেন্যান্স)', 'Maintenance'],
    ['Admin & Compliance (অ্যাডমিন)', 'Admin & Compliance'],
  ];

  const desigMap: Array<[string, string]> = [
    ['Helper (হেল্পার)', 'Helper'],
    ['Junior Operator (জুনিয়র অপারেটর)', 'Junior Operator'],
    ['Operator (অপারেটর)', 'Operator'],
    ['Senior Operator (সিনিয়র অপারেটর)', 'Senior Operator'],
    ['Cutting Master (কাটিং মাস্টার)', 'Cutting Master'],
    ['Quality Inspector (কোয়ালিটি ইন্সপেক্টর)', 'Quality Inspector'],
    ['Iron Man (আয়রন ম্যান)', 'Iron Man'],
    ['Folder / Packer (ফোল্ডার / প্যাকার)', 'Folder / Packer'],
    ['Store Keeper (স্টোর কিপার)', 'Store Keeper'],
    ['Mechanic / Electrician (মেকানিক / ইলেকট্রিশিয়ান)', 'Mechanic / Electrician'],
    ['Senior Technician (সিনিয়র টেকনিশিয়ান)', 'Senior Technician'],
    ['Office Assistant / Security (অফিস সহায়ক / সিকিউরিটি)', 'Office Assistant / Security'],
    ['Supervisor (সুপারভাইজার)', 'Supervisor'],
    ['Line Chief (লাইন চিফ)', 'Line Chief'],
    ['Floor In-Charge (ফ্লোর ইনচার্জ)', 'Floor In-Charge'],
    ['Junior Officer (জুনিয়র অফিসার)', 'Junior Officer'],
    ['Officer (অফিসার)', 'Officer'],
    ['Senior Officer (সিনিয়র অফিসার)', 'Senior Officer'],
    ['Assistant Manager (সহকারী ব্যবস্থাপক)', 'Assistant Manager'],
    ['Manager (ব্যবস্থাপক)', 'Manager'],
  ];

  const gradeRenames: Array<[string, string, string, string]> = [
    ['worker', 'গ্রেড-১ (Grade 1)', 'Grade 1', 'Senior Operator, Senior Cutter, Senior Quality Inspector'],
    ['worker', 'গ্রেড-২ (Grade 2)', 'Grade 2', 'Operator, Cutter Man, Quality Inspector, Iron Man'],
    ['worker', 'গ্রেড-৩ (Grade 3)', 'Grade 3', 'Junior Operator, Assistant Cutter, Folder / Packer'],
    ['worker', 'গ্রেড-৪ (Grade 4)', 'Grade 4', 'Helper / Probationary General Worker'],
    ['staff', 'গ্রেড-১ (Staff Grade 1)', 'Staff Grade 1', 'Senior Accountant, Head Storekeeper, Senior Officer'],
    ['staff', 'গ্রেড-২ (Staff Grade 2)', 'Staff Grade 2', 'Supervisor, Senior Clerk, QC In-Charge'],
    ['staff', 'গ্রেড-৩ (Staff Grade 3)', 'Staff Grade 3', 'Junior Clerk, Store Assistant, Office Assistant'],
    ['staff', 'গ্রেড-৪ (Staff Grade 4)', 'Staff Grade 4', 'Office Helper, Peon, Security Guard'],
    ['officer', 'অফিসার গ্রেড-১ (Manager)', 'Officer Grade 1 (Manager)', 'Manager, Production Manager, Factory In-Charge'],
    ['officer', 'অফিসার গ্রেড-২ (Senior Officer)', 'Officer Grade 2 (Senior Officer)', 'Assistant Manager, Senior Officer, Compliance Officer'],
    ['officer', 'অফিসার গ্রেড-৩ (Officer)', 'Officer Grade 3 (Officer)', 'Admin Officer, HR/Accounts Officer, IE Officer'],
    ['officer', 'অফিসার গ্রেড-৪ (Junior Officer)', 'Officer Grade 4 (Junior Officer)', 'Junior Officer, Trainee Executive'],
  ];

  const shiftRenames: Array<[string, string, string]> = [
    ['D', 'সকাল / জেনারেল শিফট (Day)', 'Morning / General Shift (Day)'],
    ['E', 'বিকাল শিফট (Evening)', 'Evening Shift'],
    ['N', 'নাইট শিফট (Night)', 'Night Shift'],
  ];

  db.exec('BEGIN');
  try {
    // 1. Departments
    for (const [oldName, newName] of deptMap) {
      db.prepare('UPDATE employees SET department = ? WHERE department = ?').run(newName, oldName);
      const existsNew = db.prepare('SELECT id FROM departments WHERE name = ?').get(newName);
      if (existsNew) {
        db.prepare('DELETE FROM departments WHERE name = ?').run(oldName);
      } else {
        db.prepare('UPDATE departments SET name = ?, updatedAt = ? WHERE name = ?').run(newName, now, oldName);
      }
    }

    // 2. Designations
    for (const [oldName, newName] of desigMap) {
      db.prepare('UPDATE employees SET designation = ? WHERE designation = ?').run(newName, oldName);
      const existsNew = db.prepare('SELECT id FROM designations WHERE name = ?').get(newName);
      if (existsNew) {
        db.prepare('DELETE FROM designations WHERE name = ?').run(oldName);
      } else {
        db.prepare('UPDATE designations SET name = ?, updatedAt = ? WHERE name = ?').run(newName, now, oldName);
      }
    }

    // 3. Salary Grades
    for (const [cat, oldGrade, newGrade, newHint] of gradeRenames) {
      const existsNew = db
        .prepare('SELECT id FROM salary_grades WHERE category = ? AND gradeName = ?')
        .get(cat, newGrade) as {id: number} | undefined;
      const oldRow = db
        .prepare('SELECT id FROM salary_grades WHERE category = ? AND gradeName = ?')
        .get(cat, oldGrade) as {id: number} | undefined;
      if (oldRow && existsNew) {
        db.prepare('UPDATE employees SET salaryGradeId = ? WHERE salaryGradeId = ?').run(existsNew.id, oldRow.id);
        db.prepare('DELETE FROM salary_grades WHERE id = ?').run(oldRow.id);
      } else if (oldRow) {
        db.prepare(
          'UPDATE salary_grades SET gradeName = ?, designationHint = ?, updatedAt = ? WHERE id = ?'
        ).run(newGrade, newHint, now, oldRow.id);
      }
    }

    // 4. Shifts
    for (const [code, oldName, newName] of shiftRenames) {
      db.prepare('UPDATE shifts SET name = ?, updatedAt = ? WHERE code = ? AND name = ?').run(
        newName,
        now,
        code,
        oldName
      );
    }


    // 6. Settings factory name & address if matching old Bengali defaults
    const sRow = db.prepare('SELECT data FROM settings WHERE id = 1').get() as {data: string} | undefined;
    if (sRow) {
      try {
        const parsed = JSON.parse(sRow.data) as Partial<AppSettings>;
        let changed = false;
        if (parsed.factoryName === 'পদ্মা অ্যাপারেলস লিমিটেড (Padma Apparels Ltd.)') {
          parsed.factoryName = DEFAULT_SETTINGS.factoryName;
          changed = true;
        }
        if (parsed.factoryAddress === 'প্লট-৪২, আশুলিয়া শিল্প এলাকা, সাভার, ঢাকা-১৩৪১') {
          parsed.factoryAddress = DEFAULT_SETTINGS.factoryAddress;
          changed = true;
        }
        if (changed) {
          db.prepare('UPDATE settings SET data = ? WHERE id = 1').run(JSON.stringify(parsed));
        }
      } catch {
        // ignore invalid settings JSON
      }
    }

    // 7. Monthly adjustments deductionNote
    db.prepare(
      "UPDATE monthly_adjustments SET deductionNote = 'Advance Adjustment' WHERE deductionNote = 'অ্যাডভান্স সমন্বয়'"
    ).run();

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')").run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}


export function ensureNumericPunchCardIdsV1(): void {
  const alreadyMigrated = db
    .prepare("SELECT value FROM meta WHERE key = 'zkteco_numeric_punch_card_v1'")
    .get();
  if (alreadyMigrated) return;

  const rows = db
    .prepare("SELECT employeeId, punchCardId FROM employees WHERE TRIM(COALESCE(punchCardId, '')) != ''")
    .all() as Array<{employeeId: string; punchCardId: string}>;

  const now = new Date().toISOString();
  const updateStmt = db.prepare(
    'UPDATE employees SET punchCardId = ?, updatedAt = ? WHERE employeeId = ?'
  );

  db.exec('BEGIN');
  try {
    for (const row of rows) {
      const m = /^(?:PC|P)-(\d+)$/i.exec(row.punchCardId.trim());
      if (m) {
        updateStmt.run(m[1], now, row.employeeId);
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('zkteco_numeric_punch_card_v1', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
