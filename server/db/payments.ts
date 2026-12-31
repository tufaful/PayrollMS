import {
  formatStructuredBankSummary,
  parseLegacyBankInfo,
  round2,
  type CompanyPaymentAccount,
  type DisbursementStatus,
  type PaymentMethodCategory,
  type PaymentMethodDefinition,
  type SalaryDisbursement,
} from '../../src/shared/payrollEngine.ts';
import {db, bumpDataRevision} from './connection.ts';

export const DEFAULT_PAYMENT_METHODS: Array<Omit<PaymentMethodDefinition, 'id' | 'employeeCount' | 'createdAt' | 'updatedAt'>> = [
  {
    code: 'bank',
    nameEn: 'Bank Transfer',
    nameBn: 'ব্যাংক ট্রান্সফার',
    category: 'bank',
    requiresAccountNumber: true,
    requiresBankDetails: true,
    isActive: true,
    isSystem: true,
    sortOrder: 1,
  },
  {
    code: 'bkash',
    nameEn: 'bKash',
    nameBn: 'বিকাশ (bKash)',
    category: 'mfs',
    requiresAccountNumber: true,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 2,
  },
  {
    code: 'nagad',
    nameEn: 'Nagad',
    nameBn: 'নগদ (Nagad)',
    category: 'mfs',
    requiresAccountNumber: true,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 3,
  },
  {
    code: 'rocket',
    nameEn: 'Rocket',
    nameBn: 'রকেট (Rocket)',
    category: 'mfs',
    requiresAccountNumber: true,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 4,
  },
  {
    code: 'cash',
    nameEn: 'Cash in Hand',
    nameBn: 'নগদ ক্যাশ',
    category: 'cash',
    requiresAccountNumber: false,
    requiresBankDetails: false,
    isActive: true,
    isSystem: true,
    sortOrder: 5,
  },
];

export function ensurePaymentMethodsInitialized(): void {
  const now = new Date().toISOString();
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM payment_methods').get() as {cnt: number};
  if (countRow.cnt === 0) {
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO payment_methods (
        code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails,
        isActive, isSystem, sortOrder, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const pm of DEFAULT_PAYMENT_METHODS) {
      insertStmt.run(
        pm.code,
        pm.nameEn,
        pm.nameBn,
        pm.category,
        pm.requiresAccountNumber ? 1 : 0,
        pm.requiresBankDetails ? 1 : 0,
        pm.isActive ? 1 : 0,
        pm.isSystem ? 1 : 0,
        pm.sortOrder,
        now,
        now
      );
    }
  }
}

export function ensureLegacyBankInfoMigratedV1(): void {
  const rows = db
    .prepare(
      `SELECT id, employeeId, name, bankInfo, paymentMethodId, bankName, accountHolderName, accountNumber
       FROM employees
       WHERE paymentMethodId IS NULL`
    )
    .all() as unknown as Array<{
      id: number;
      employeeId: string;
      name: string;
      bankInfo: string;
      paymentMethodId: number | null;
      bankName: string;
      accountHolderName: string;
      accountNumber: string;
    }>;

  if (rows.length === 0) return;

  const methods = listPaymentMethods();
  const byCode = new Map(methods.map((m) => [m.code.toLowerCase(), m]));
  const updateStmt = db.prepare(`
    UPDATE employees
    SET paymentMethodId = ?,
        bankName = ?,
        accountHolderName = ?,
        accountNumber = ?,
        bankInfo = ?
    WHERE id = ?
  `);

  db.exec('SAVEPOINT sp_legacy_bank_v1;');
  try {
    for (const row of rows) {
      const parsed = parseLegacyBankInfo(row.bankInfo);
      const matched = byCode.get(parsed.methodCode) || byCode.get('cash') || methods[0];
      if (!matched) continue;
      const bankName = (row.bankName || '').trim() || parsed.bankName || (matched.category === 'mfs' ? matched.nameEn : '');
      const accountNumber =
        matched.category === 'cash'
          ? ''
          : (row.accountNumber || '').trim() || parsed.accountNumber;
      const accountHolderName =
        matched.category === 'cash'
          ? ''
          : (row.accountHolderName || '').trim() || row.name;
      const summary = formatStructuredBankSummary(
        {
          paymentMethodId: matched.id,
          bankName,
          accountNumber,
          bankInfo: row.bankInfo,
        },
        methods
      );
      updateStmt.run(matched.id, bankName, accountHolderName, accountNumber, summary || row.bankInfo || '', row.id);
    }
    db.exec('RELEASE SAVEPOINT sp_legacy_bank_v1;');
  } catch (err) {
    db.exec('ROLLBACK TO SAVEPOINT sp_legacy_bank_v1; RELEASE SAVEPOINT sp_legacy_bank_v1;');
    throw err;
  }
}

export function listPaymentMethods(): PaymentMethodDefinition[] {
  const counts = db
    .prepare(
      `SELECT paymentMethodId, COUNT(*) as cnt
       FROM employees
       WHERE paymentMethodId IS NOT NULL
       GROUP BY paymentMethodId`
    )
    .all() as unknown as Array<{paymentMethodId: number; cnt: number}>;
  const countMap = new Map(counts.map((c) => [Number(c.paymentMethodId), Number(c.cnt)]));

  const rows = db
    .prepare('SELECT * FROM payment_methods ORDER BY sortOrder ASC, id ASC')
    .all() as unknown as Array<Record<string, unknown>>;

  return rows.map((row) => {
    const id = Number(row.id);
    const cat = String(row.category || 'other');
    const category: PaymentMethodCategory =
      cat === 'bank' || cat === 'mfs' || cat === 'cash' ? cat : 'other';
    return {
      id,
      code: String(row.code || ''),
      nameEn: String(row.nameEn || ''),
      nameBn: String(row.nameBn || ''),
      category,
      requiresAccountNumber: row.requiresAccountNumber !== 0,
      requiresBankDetails: row.requiresBankDetails === 1,
      isActive: row.isActive !== 0,
      isSystem: row.isSystem === 1,
      sortOrder: Number(row.sortOrder) || 0,
      employeeCount: countMap.get(id) || 0,
      createdAt: String(row.createdAt || ''),
      updatedAt: String(row.updatedAt || ''),
    };
  });
}

export function getPaymentMethodById(id: number): PaymentMethodDefinition | null {
  return listPaymentMethods().find((m) => m.id === id) || null;
}

export function listCompanyPaymentAccounts(): CompanyPaymentAccount[] {
  const rows = db
    .prepare('SELECT * FROM company_payment_accounts ORDER BY isDefault DESC, isActive DESC, id ASC')
    .all() as unknown as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: Number(row.id),
    label: String(row.label || ''),
    paymentMethodId: Number(row.paymentMethodId),
    bankOrProviderName: String(row.bankOrProviderName || ''),
    branchName: String(row.branchName || ''),
    accountName: String(row.accountName || ''),
    accountNumber: String(row.accountNumber || ''),
    routingNumber: String(row.routingNumber || ''),
    isDefault: row.isDefault === 1,
    isActive: row.isActive !== 0,
    createdAt: String(row.createdAt || ''),
    updatedAt: String(row.updatedAt || ''),
  }));
}

export function getMonthDisbursements(monthKey: string): SalaryDisbursement[] {
  const rows = db
    .prepare(
      `SELECT id, monthKey, employeeId, status, paidAmount, paymentMethodId, companyAccountId,
              COALESCE(paymentDate, '') as paymentDate,
              COALESCE(referenceNo, '') as referenceNo,
              COALESCE(note, '') as note,
              COALESCE(updatedBy, '') as updatedBy,
              updatedAt
       FROM salary_disbursements
       WHERE monthKey = ?
       ORDER BY employeeId ASC`
    )
    .all(monthKey) as unknown as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: Number(row.id),
    monthKey: String(row.monthKey),
    employeeId: String(row.employeeId),
    status: row.status === 'paid' ? 'paid' : 'unpaid',
    paidAmount: Number(row.paidAmount) || 0,
    paymentMethodId: row.paymentMethodId != null ? Number(row.paymentMethodId) : null,
    companyAccountId: row.companyAccountId != null ? Number(row.companyAccountId) : null,
    paymentDate: String(row.paymentDate || ''),
    referenceNo: String(row.referenceNo || ''),
    note: String(row.note || ''),
    updatedBy: String(row.updatedBy || ''),
    updatedAt: String(row.updatedAt || ''),
  }));
}

export function upsertDisbursementsBatch(
  entries: Array<{
    monthKey: string;
    employeeId: string;
    status: DisbursementStatus;
    paidAmount: number;
    paymentMethodId: number | null;
    companyAccountId: number | null;
    paymentDate: string;
    referenceNo: string;
    note: string;
    updatedBy: string;
  }>
): number {
  if (entries.length === 0) return 0;
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO salary_disbursements (
      monthKey, employeeId, status, paidAmount, paymentMethodId, companyAccountId,
      paymentDate, referenceNo, note, updatedBy, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(monthKey, employeeId) DO UPDATE SET
      status = excluded.status,
      paidAmount = excluded.paidAmount,
      paymentMethodId = excluded.paymentMethodId,
      companyAccountId = excluded.companyAccountId,
      paymentDate = excluded.paymentDate,
      referenceNo = excluded.referenceNo,
      note = excluded.note,
      updatedBy = excluded.updatedBy,
      updatedAt = excluded.updatedAt
  `);
  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const e of entries) {
      stmt.run(
        e.monthKey,
        e.employeeId,
        e.status === 'paid' ? 'paid' : 'unpaid',
        e.status === 'paid' ? Math.max(0, round2(Number(e.paidAmount) || 0)) : 0,
        e.paymentMethodId,
        e.companyAccountId,
        e.status === 'paid' ? e.paymentDate : '',
        e.status === 'paid' ? e.referenceNo : '',
        e.note,
        e.updatedBy,
        now
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  bumpDataRevision();
  return entries.length;
}
