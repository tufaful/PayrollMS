import {type Express} from 'express';
import {
  getAllowedDepartmentSet,
  requireReauth,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  addAuditLog,
  bumpDataRevision,
  db,
  getAuthoritativeMonthNetSalaryMap,
  getMonthDisbursements,
  getPaymentMethodById,
  getSettings,
  listCompanyPaymentAccounts,
  listDisbursementsPaged,
  listEmployees,
  listPaymentMethods,
  normalizeIdleTimeoutMinutes,
  normalizeLatePolicyConfig,
  normalizePfConfig,
  normalizeTaxConfig,
  refreshMonthHashIfUnlocked,
  saveSettings,
  upsertDisbursementsBatch,
} from '../db.ts';
import {
  getEmployeeVisibilityForUser,
  isValidMonthKey,
  isValidYmdDate,
  redactEmployeeByPermissions,
  sanitizeImageDataUrl,
  sanitizeString,
  validateDisbursementPaidAmount,
} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {
  getMonthKey,
  round2,
  type AppSettings,
  type AuthUser,
  type BankAdviceSettings,
  type DisbursementStatus,
  type Employee,
  type PaymentMethodCategory,
} from '../../src/shared/payrollEngine.ts';

export interface SettingsPaymentsRouteDeps {
  msg: MessageFn;
  assertNonNegativeNumber: (val: unknown, fieldName: string) => number;
  filterEmployeesForUser: (user: AuthUser | undefined, employees: Employee[]) => Employee[];
}

export function registerSettingsPaymentsRoutes(
  app: Express,
  deps: SettingsPaymentsRouteDeps
): void {
  const {msg, assertNonNegativeNumber, filterEmployeesForUser} = deps;
  const denyScopedGlobalChange = (req: AuthenticatedRequest, res: import('express').Response): boolean => {
    if (getAllowedDepartmentSet(req.authUser)) {
      res.status(403).json({
        error: msg(
          'ডিপার্টমেন্ট-সীমিত ব্যবহারকারীরা গ্লোবাল প্রতিষ্ঠান সেটিংস বা পেমেন্ট অ্যাকাউন্ট পরিবর্তন করতে পারবেন না।',
          'Department-scoped users cannot modify global company settings or payment accounts.'
        ),
      });
      return true;
    }
    return false;
  };

  // 3. Settings
  app.put('/api/settings', requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const body = req.body as Partial<AppSettings>;
      const factoryName = sanitizeString(body.factoryName, 160);
      const factoryAddress = sanitizeString(body.factoryAddress, 250);
      if (!factoryName) {
        res.status(400).json({error: msg('ফ্যাক্টরির নাম খালি রাখা যাবে না।', 'Factory/Company name cannot be empty.')});
        return;
      }

      const regularOtRate = assertNonNegativeNumber(body.regularOtRate ?? 65, 'Regular OT Rate');
      const holidayOtRate = assertNonNegativeNumber(body.holidayOtRate ?? 130, 'Holiday OT Rate');
      const holidayOtMultiplier = assertNonNegativeNumber(body.holidayOtMultiplier ?? 2, 'Holiday OT Multiplier');
      const customPayableDays = Math.max(1, Math.min(31, Math.round(Number(body.customPayableDays) || 30)));
      const defaultAttendanceBonus = assertNonNegativeNumber(
        body.defaultAttendanceBonus ?? 1000,
        msg('ডিফল্ট হাজিরা বোনাস', 'Default Attendance Bonus')
      );

      const weeklyHolidays = Array.isArray(body.defaultWeeklyHolidays)
        ? body.defaultWeeklyHolidays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        : [5];

      const currentSettings = getSettings();
      const saved = saveSettings({
        factoryName,
        factoryAddress,
        factoryLogo:
          body.factoryLogo !== undefined
            ? sanitizeImageDataUrl(body.factoryLogo, 1_500_000)
            : currentSettings.factoryLogo,
        defaultWeeklyHolidays: weeklyHolidays,
        regularOtRate,
        holidayOtRate,
        holidayOtMode: body.holidayOtMode === 'fixed' ? 'fixed' : 'multiplier',
        holidayOtMultiplier: holidayOtMultiplier || 2,
        payableDaysMode: ['fixed_30', 'calendar_days', 'working_days', 'custom'].includes(
          String(body.payableDaysMode)
        )
          ? (body.payableDaysMode as AppSettings['payableDaysMode'])
          : 'fixed_30',
        customPayableDays,
        attendanceDeductionEnabled: Boolean(body.attendanceDeductionEnabled),
        deductionBasis: body.deductionBasis === 'gross' ? 'gross' : 'basic',
        otFormulaMode: body.otFormulaMode === 'basic_based' ? 'basic_based' : 'fixed_rate',
        defaultAttendanceBonus,
        currency: sanitizeString(body.currency, 10) || 'BDT',
        currencySymbol: sanitizeString(body.currencySymbol, 12),
        language: body.language === 'bn' ? 'bn' : 'en',
        idleTimeoutMinutes: normalizeIdleTimeoutMinutes(
          body.idleTimeoutMinutes !== undefined
            ? body.idleTimeoutMinutes
            : currentSettings.idleTimeoutMinutes
        ),
        bankAdvice: body.bankAdvice
          ? {
              preparedByName: sanitizeString(body.bankAdvice.preparedByName, 100),
              preparedByTitle: sanitizeString(body.bankAdvice.preparedByTitle, 100),
              checkedByName: sanitizeString(body.bankAdvice.checkedByName, 100),
              checkedByTitle: sanitizeString(body.bankAdvice.checkedByTitle, 100),
              authorizedByName: sanitizeString(body.bankAdvice.authorizedByName, 100),
              authorizedByTitle: sanitizeString(body.bankAdvice.authorizedByTitle, 100),
              defaultSubject: sanitizeString(body.bankAdvice.defaultSubject, 180),
              defaultFooterNote: sanitizeString(body.bankAdvice.defaultFooterNote, 300),
            }
          : currentSettings.bankAdvice,
        taxConfig:
          body.taxConfig !== undefined
            ? normalizeTaxConfig(body.taxConfig)
            : currentSettings.taxConfig,
        pfConfig:
          body.pfConfig !== undefined
            ? normalizePfConfig(body.pfConfig)
            : currentSettings.pfConfig,
        latePolicyConfig:
          body.latePolicyConfig !== undefined
            ? normalizeLatePolicyConfig(body.latePolicyConfig)
            : currentSettings.latePolicyConfig,
      });

      // Keep unlocked month configs synced with global defaultAttendanceBonus
      const unlockedMonths = db
        .prepare('SELECT monthKey FROM month_configs WHERE isLocked = 0')
        .all() as {monthKey: string}[];
      db.prepare('UPDATE month_configs SET defaultAttendanceBonus = ? WHERE isLocked = 0').run(
        defaultAttendanceBonus
      );
      for (const row of unlockedMonths) {
        refreshMonthHashIfUnlocked(row.monthKey);
      }

      res.json({settings: saved});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('সেটিংস সংরক্ষণ করা যায়নি।', 'Failed to save settings.')});
    }
  });

  app.put('/api/settings/language', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const requestedLang = (req.body as {language?: unknown})?.language;
      if (requestedLang !== 'en' && requestedLang !== 'bn') {
        res.status(400).json({error: msg('সঠিক ভাষা (en বা bn) নির্বাচন করুন।', 'Valid language (en or bn) is required.')});
        return;
      }
      const currentSettings = getSettings();
      if (currentSettings.language === requestedLang) {
        res.json({settings: currentSettings});
        return;
      }
      const saved = saveSettings({
        ...currentSettings,
        language: requestedLang,
      });
      res.json({settings: saved});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : msg('ভাষা সংরক্ষণ করা যায়নি।', 'Failed to save language preference.'),
      });
    }
  });

  // 3b. Payment Methods CRUD (Custom & System)
  app.get('/api/payment-methods', (_req, res) => {
    try {
      res.json({paymentMethods: listPaymentMethods()});
    } catch {
      res.status(500).json({error: msg('পেমেন্ট মেথড তালিকা লোড করা যায়নি।', 'Failed to load payment methods.')});
    }
  });

  app.post('/api/payment-methods', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const body = req.body as Partial<{
        code: string;
        nameEn: string;
        nameBn: string;
        category: PaymentMethodCategory;
        requiresAccountNumber: boolean;
        requiresBankDetails: boolean;
        isActive: boolean;
      }>;
      const nameEn = sanitizeString(body.nameEn, 60);
      if (!nameEn) {
        res.status(400).json({error: msg('পেমেন্ট মেথডের নাম (ইংরেজি) দিন।', 'Payment method name (English) is required.')});
        return;
      }
      const nameBn = sanitizeString(body.nameBn, 60) || nameEn;
      const rawCode = sanitizeString(body.code, 30) || nameEn;
      const code = rawCode
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 30);
      if (!code) {
        res.status(400).json({error: msg('সঠিক শর্ট কোড দিন।', 'Please provide a valid short code.')});
        return;
      }
      const dup = db.prepare('SELECT id FROM payment_methods WHERE LOWER(code) = LOWER(?)').get(code);
      if (dup) {
        res.status(409).json({error: msg('এই কোডের পেমেন্ট মেথড ইতোমধ্যে আছে।', 'A payment method with this code already exists.')});
        return;
      }
      const category: PaymentMethodCategory =
        body.category === 'bank' || body.category === 'mfs' || body.category === 'cash'
          ? body.category
          : 'other';
      const requiresAccountNumber =
        category === 'cash' ? 0 : body.requiresAccountNumber !== false ? 1 : 0;
      const requiresBankDetails =
        category === 'bank' ? 1 : body.requiresBankDetails === true ? 1 : 0;
      const isActive = body.isActive !== false ? 1 : 0;
      const maxSort = (db.prepare('SELECT COALESCE(MAX(sortOrder), 0) as m FROM payment_methods').get() as {m: number}).m;
      const now = new Date().toISOString();

      const info = db
        .prepare(
          `INSERT INTO payment_methods (
            code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails,
            isActive, isSystem, sortOrder, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
        )
        .run(code, nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails, isActive, maxSort + 1, now, now);

      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'PAYMENT_METHOD_ADD',
        `Added payment method "${nameEn}" (${category})`,
        req.authUser?.username || ''
      );
      const created = getPaymentMethodById(Number(info.lastInsertRowid));
      res.status(201).json({paymentMethod: created, paymentMethods: listPaymentMethods()});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('পেমেন্ট মেথড যোগ করা যায়নি।', 'Failed to add payment method.')});
    }
  });

  app.put('/api/payment-methods/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const id = Number(req.params.id);
      const existing = getPaymentMethodById(id);
      if (!existing) {
        res.status(404).json({error: msg('পেমেন্ট মেথড পাওয়া যায়নি।', 'Payment method not found.')});
        return;
      }
      const body = req.body as Partial<{
        nameEn: string;
        nameBn: string;
        category: PaymentMethodCategory;
        requiresAccountNumber: boolean;
        requiresBankDetails: boolean;
        isActive: boolean;
        sortOrder: number;
      }>;
      const nameEn = sanitizeString(body.nameEn ?? existing.nameEn, 60);
      if (!nameEn) {
        res.status(400).json({error: msg('পেমেন্ট মেথডের নাম খালি রাখা যাবে না।', 'Payment method name cannot be empty.')});
        return;
      }
      const nameBn = sanitizeString(body.nameBn ?? existing.nameBn, 60) || nameEn;
      const category: PaymentMethodCategory = existing.isSystem
        ? existing.category
        : body.category === 'bank' || body.category === 'mfs' || body.category === 'cash' || body.category === 'other'
          ? body.category
          : existing.category;
      const requiresAccountNumber =
        category === 'cash' ? 0 : body.requiresAccountNumber !== undefined ? (body.requiresAccountNumber ? 1 : 0) : existing.requiresAccountNumber ? 1 : 0;
      const requiresBankDetails =
        category === 'bank' ? 1 : body.requiresBankDetails !== undefined ? (body.requiresBankDetails ? 1 : 0) : existing.requiresBankDetails ? 1 : 0;
      const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
      const sortOrder = body.sortOrder !== undefined ? Math.max(0, Math.round(Number(body.sortOrder) || 0)) : existing.sortOrder;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE payment_methods
         SET nameEn = ?, nameBn = ?, category = ?, requiresAccountNumber = ?, requiresBankDetails = ?,
             isActive = ?, sortOrder = ?, updatedAt = ?
         WHERE id = ?`
      ).run(nameEn, nameBn, category, requiresAccountNumber, requiresBankDetails, isActive, sortOrder, now, id);

      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'PAYMENT_METHOD_UPDATE',
        `Updated payment method "${nameEn}" (active=${Boolean(isActive)})`,
        req.authUser?.username || ''
      );
      res.json({paymentMethod: getPaymentMethodById(id), paymentMethods: listPaymentMethods()});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('পেমেন্ট মেথড আপডেট করা যায়নি।', 'Failed to update payment method.')});
    }
  });

  app.delete('/api/payment-methods/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const id = Number(req.params.id);
      const existing = getPaymentMethodById(id);
      if (!existing) {
        res.status(404).json({error: msg('পেমেন্ট মেথড পাওয়া যায়নি।', 'Payment method not found.')});
        return;
      }
      if (existing.isSystem) {
        res.status(400).json({error: msg('ডিফল্ট পেমেন্ট মেথড ডিলিট করা যাবে না; চাইলে নিষ্ক্রিয় (Inactive) করুন।', 'Built-in payment methods cannot be deleted. You can deactivate them instead.')});
        return;
      }
      const empCount = (db.prepare('SELECT COUNT(*) as cnt FROM employees WHERE paymentMethodId = ?').get(id) as {cnt: number}).cnt;
      const accCount = (db.prepare('SELECT COUNT(*) as cnt FROM company_payment_accounts WHERE paymentMethodId = ?').get(id) as {cnt: number}).cnt;
      const disbCount = (db.prepare('SELECT COUNT(*) as cnt FROM salary_disbursements WHERE paymentMethodId = ?').get(id) as {cnt: number}).cnt;
      if (empCount > 0 || accCount > 0 || disbCount > 0) {
        res.status(409).json({
          error: msg(
            `এই মাধ্যমটি ${empCount} জন কর্মী বা অ্যাকাউন্ট/পেমেন্ট রেকর্ডে ব্যবহৃত হচ্ছে। ডিলিট না করে নিষ্ক্রিয় করুন।`,
            `This method is in use (${empCount} employee(s), ${accCount} company account(s), ${disbCount} disbursement(s)). Deactivate it instead of deleting.`
          ),
        });
        return;
      }
      db.prepare('DELETE FROM payment_methods WHERE id = ?').run(id);
      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'PAYMENT_METHOD_DELETE',
        `Deleted custom payment method "${existing.nameEn}"`,
        req.authUser?.username || ''
      );
      res.json({paymentMethods: listPaymentMethods()});
    } catch {
      res.status(500).json({error: msg('পেমেন্ট মেথড ডিলিট করা যায়নি।', 'Failed to delete payment method.')});
    }
  });

  // 3c. Company Payroll Payment Accounts CRUD
  app.get('/api/company-payment-accounts', (_req, res) => {
    try {
      res.json({companyPaymentAccounts: listCompanyPaymentAccounts()});
    } catch {
      res.status(500).json({error: msg('কোম্পানির অ্যাকাউন্ট তালিকা লোড করা যায়নি।', 'Failed to load company payment accounts.')});
    }
  });

  app.post('/api/company-payment-accounts', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const body = req.body as Partial<{
        label: string;
        paymentMethodId: number;
        bankOrProviderName: string;
        branchName: string;
        accountName: string;
        accountNumber: string;
        routingNumber: string;
        isDefault: boolean;
        isActive: boolean;
      }>;
      const label = sanitizeString(body.label, 100);
      const paymentMethodId = Number(body.paymentMethodId);
      const pm = getPaymentMethodById(paymentMethodId);
      if (!label) {
        res.status(400).json({error: msg('অ্যাকাউন্টের নাম (Label) দিন।', 'Account label is required.')});
        return;
      }
      if (!pm) {
        res.status(400).json({error: msg('সঠিক পেমেন্ট মেথড নির্বাচন করুন।', 'Please select a valid payment method.')});
        return;
      }
      const accountNumber = sanitizeString(body.accountNumber, 80);
      if (pm.requiresAccountNumber && !accountNumber) {
        res.status(400).json({error: msg('অ্যাকাউন্ট / ওয়ালেট নম্বর দিন।', 'Account or wallet number is required.')});
        return;
      }
      const isDefault = body.isDefault === true ? 1 : 0;
      const isActive = body.isActive !== false ? 1 : 0;
      const now = new Date().toISOString();

      db.exec('BEGIN IMMEDIATE;');
      try {
        if (isDefault === 1) {
          db.prepare('UPDATE company_payment_accounts SET isDefault = 0').run();
        }
        db.prepare(
          `INSERT INTO company_payment_accounts (
            label, paymentMethodId, bankOrProviderName, branchName, accountName, accountNumber,
            routingNumber, isDefault, isActive, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          label,
          paymentMethodId,
          sanitizeString(body.bankOrProviderName, 100) || pm.nameEn,
          sanitizeString(body.branchName, 100),
          sanitizeString(body.accountName, 120),
          accountNumber,
          sanitizeString(body.routingNumber, 30),
          isDefault,
          isActive,
          now,
          now
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'COMPANY_ACCOUNT_ADD',
        `Added company payroll account "${label}"`,
        req.authUser?.username || ''
      );
      res.status(201).json({companyPaymentAccounts: listCompanyPaymentAccounts()});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('কোম্পানির অ্যাকাউন্ট যোগ করা যায়নি।', 'Failed to add company account.')});
    }
  });

  app.put('/api/company-payment-accounts/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const id = Number(req.params.id);
      const existing = listCompanyPaymentAccounts().find((a) => a.id === id);
      if (!existing) {
        res.status(404).json({error: msg('কোম্পানির অ্যাকাউন্ট পাওয়া যায়নি।', 'Company account not found.')});
        return;
      }
      const body = req.body as Partial<{
        label: string;
        paymentMethodId: number;
        bankOrProviderName: string;
        branchName: string;
        accountName: string;
        accountNumber: string;
        routingNumber: string;
        isDefault: boolean;
        isActive: boolean;
      }>;
      const label = sanitizeString(body.label ?? existing.label, 100);
      const paymentMethodId = body.paymentMethodId !== undefined ? Number(body.paymentMethodId) : existing.paymentMethodId;
      const pm = getPaymentMethodById(paymentMethodId);
      if (!label || !pm) {
        res.status(400).json({error: msg('সঠিক লেবেল ও পেমেন্ট মেথড দিন।', 'Valid label and payment method are required.')});
        return;
      }
      const accountNumber = body.accountNumber !== undefined ? sanitizeString(body.accountNumber, 80) : existing.accountNumber;
      if (pm.requiresAccountNumber && !accountNumber) {
        res.status(400).json({error: msg('অ্যাকাউন্ট / ওয়ালেট নম্বর দিন।', 'Account or wallet number is required.')});
        return;
      }
      const isDefault = body.isDefault !== undefined ? (body.isDefault ? 1 : 0) : existing.isDefault ? 1 : 0;
      const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : existing.isActive ? 1 : 0;
      const now = new Date().toISOString();

      db.exec('BEGIN IMMEDIATE;');
      try {
        if (isDefault === 1) {
          db.prepare('UPDATE company_payment_accounts SET isDefault = 0 WHERE id != ?').run(id);
        }
        db.prepare(
          `UPDATE company_payment_accounts
           SET label = ?, paymentMethodId = ?, bankOrProviderName = ?, branchName = ?, accountName = ?,
               accountNumber = ?, routingNumber = ?, isDefault = ?, isActive = ?, updatedAt = ?
           WHERE id = ?`
        ).run(
          label,
          paymentMethodId,
          body.bankOrProviderName !== undefined ? sanitizeString(body.bankOrProviderName, 100) : existing.bankOrProviderName,
          body.branchName !== undefined ? sanitizeString(body.branchName, 100) : existing.branchName,
          body.accountName !== undefined ? sanitizeString(body.accountName, 120) : existing.accountName,
          accountNumber,
          body.routingNumber !== undefined ? sanitizeString(body.routingNumber, 30) : existing.routingNumber,
          isDefault,
          isActive,
          now,
          id
        );
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }

      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'COMPANY_ACCOUNT_UPDATE',
        `Updated company payroll account "${label}"`,
        req.authUser?.username || ''
      );
      res.json({companyPaymentAccounts: listCompanyPaymentAccounts()});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('কোম্পানির অ্যাকাউন্ট আপডেট করা যায়নি।', 'Failed to update company account.')});
    }
  });

  app.delete('/api/company-payment-accounts/:id', (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const id = Number(req.params.id);
      const existing = listCompanyPaymentAccounts().find((a) => a.id === id);
      if (!existing) {
        res.status(404).json({error: msg('কোম্পানির অ্যাকাউন্ট পাওয়া যায়নি।', 'Company account not found.')});
        return;
      }
      const usedCount = (db.prepare('SELECT COUNT(*) as cnt FROM salary_disbursements WHERE companyAccountId = ?').get(id) as {cnt: number}).cnt;
      if (usedCount > 0) {
        res.status(409).json({
          error: msg(
            `এই অ্যাকাউন্টটি ${usedCount}টি পেমেন্ট রেকর্ডে ব্যবহৃত হয়েছে। ডিলিট না করে নিষ্ক্রিয় করুন।`,
            `This account is referenced by ${usedCount} disbursement record(s). Deactivate it instead of deleting.`
          ),
        });
        return;
      }
      db.prepare('DELETE FROM company_payment_accounts WHERE id = ?').run(id);
      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'COMPANY_ACCOUNT_DELETE',
        `Deleted company payroll account "${existing.label}"`,
        req.authUser?.username || ''
      );
      res.json({companyPaymentAccounts: listCompanyPaymentAccounts()});
    } catch {
      res.status(500).json({error: msg('কোম্পানির অ্যাকাউন্ট ডিলিট করা যায়নি।', 'Failed to delete company account.')});
    }
  });

  // 3d. Bank Advice Signatory Settings (accessible to payroll:manage and system:manage)
  app.put('/api/bank-advice-settings', requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      if (denyScopedGlobalChange(req, res)) return;
      const body = req.body as Partial<BankAdviceSettings>;
      const current = getSettings();
      const saved = saveSettings({
        ...current,
        bankAdvice: {
          preparedByName: sanitizeString(body.preparedByName, 100),
          preparedByTitle: sanitizeString(body.preparedByTitle, 100),
          checkedByName: sanitizeString(body.checkedByName, 100),
          checkedByTitle: sanitizeString(body.checkedByTitle, 100),
          authorizedByName: sanitizeString(body.authorizedByName, 100),
          authorizedByTitle: sanitizeString(body.authorizedByTitle, 100),
          defaultSubject: sanitizeString(body.defaultSubject, 180),
          defaultFooterNote: sanitizeString(body.defaultFooterNote, 300),
        },
      });
      bumpDataRevision();
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'BANK_ADVICE_SETTINGS_UPDATE',
        'Updated Bank Advice signatories and defaults',
        req.authUser?.username || ''
      );
      res.json({settings: saved});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('স্বাক্ষরকারী তথ্য সংরক্ষণ করা যায়নি।', 'Failed to save bank advice settings.')});
    }
  });

  // 3e. Monthly Salary Disbursement Tracking (independent from calculation lock!)
  app.get('/api/disbursements', (req: AuthenticatedRequest, res) => {
    try {
      const monthKey = sanitizeString(req.query.monthKey, 10);
      if (!/^\d{4}-\d{2}$/.test(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Valid monthKey (YYYY-MM) is required.')});
        return;
      }
      const allDisb = getMonthDisbursements(monthKey);
      const allowedDepts = getAllowedDepartmentSet(req.authUser);
      if (!allowedDepts) {
        res.json({disbursements: allDisb});
        return;
      }
      const allowedEmpIds = new Set(filterEmployeesForUser(req.authUser, listEmployees()).map((e) => e.employeeId));
      res.json({disbursements: allDisb.filter((d) => allowedEmpIds.has(d.employeeId))});
    } catch {
      res.status(500).json({error: msg('পেমেন্ট স্ট্যাটাস লোড করা যায়নি।', 'Failed to load disbursement records.')});
    }
  });

  app.get('/api/disbursements/paged', (req: AuthenticatedRequest, res) => {
    try {
      const now = new Date();
      const rawMonthKey = sanitizeString(req.query.monthKey, 10);
      const year = Math.min(2100, Math.max(2000, Number(req.query.year) || now.getFullYear()));
      const month = Math.min(12, Math.max(1, Number(req.query.month) || now.getMonth() + 1));
      const monthKey = /^\d{4}-\d{2}$/.test(rawMonthKey) ? rawMonthKey : getMonthKey(year, month);
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Valid monthKey (YYYY-MM) is required.')});
        return;
      }

      const rawPageSize = String(req.query.pageSize || '25').trim().toLowerCase();
      const pageSize: number | 'all' = rawPageSize === 'all' ? 'all' : Number(rawPageSize);
      const page = Number(req.query.page) || 1;
      const allowedDepartments = getAllowedDepartmentSet(req.authUser);
      const empVisibility = getEmployeeVisibilityForUser(req.authUser);

      const result = listDisbursementsPaged({
        monthKey,
        page,
        pageSize,
        channel: sanitizeString(req.query.channel, 40) || 'ALL',
        status: sanitizeString(req.query.status, 20) || 'ALL',
        search: sanitizeString(req.query.search, 120),
        department: sanitizeString(req.query.department, 80),
        section: sanitizeString(req.query.section, 80),
        designation: sanitizeString(req.query.designation, 80),
        category: sanitizeString(req.query.category, 20),
        shift: sanitizeString(req.query.shift, 24),
        condition: sanitizeString(req.query.condition, 24),
        allowedDepartments,
      });

      res.json({
        items: result.items.map((item) => ({
          ...item,
          row: {
            ...item.row,
            employee: redactEmployeeByPermissions(item.row.employee, empVisibility),
          },
        })),
        channelSummary: result.channelSummary,
        filteredTotalNet: result.filteredTotalNet,
        total: result.total,
        workerFilteredTotal: result.workerFilteredTotal,
        overallTotal: result.overallTotal,
        page: result.page,
        pageSize: result.pageSize,
        totalPages: result.totalPages,
        departments: result.departments,
        sections: result.sections,
        designations: result.designations,
        isLocked: result.isLocked,
      });
    } catch {
      res.status(500).json({error: msg('পেমেন্ট তালিকা লোড করা যায়নি।', 'Failed to load disbursement list.')});
    }
  });

  app.put('/api/disbursements/batch', requireReauth(), (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        monthKey?: string;
        status?: DisbursementStatus;
        companyAccountId?: number | null;
        paymentDate?: string;
        referenceNo?: string;
        note?: string;
        items?: Array<{
          employeeId?: string;
          paidAmount?: number;
          paymentMethodId?: number | null;
        }>;
      };
      const monthKey = sanitizeString(body.monthKey, 10);
      if (!isValidMonthKey(monthKey)) {
        res.status(400).json({error: msg('সঠিক মাস নির্বাচন করুন।', 'Valid monthKey (YYYY-MM) is required.')});
        return;
      }
      const status: DisbursementStatus = body.status === 'paid' ? 'paid' : 'unpaid';
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        res.status(400).json({error: msg('কমপক্ষে একজন কর্মী নির্বাচন করুন।', 'Select at least one employee.')});
        return;
      }

      const rawPaymentDate = sanitizeString(body.paymentDate, 20);
      const paymentDate = rawPaymentDate || new Date().toISOString().slice(0, 10);
      if (status === 'paid' && !isValidYmdDate(paymentDate)) {
        res.status(400).json({error: msg('সঠিক পেমেন্ট তারিখ (YYYY-MM-DD) দিন।', 'Valid payment date (YYYY-MM-DD) is required.')});
        return;
      }
      const referenceNo = sanitizeString(body.referenceNo, 100);
      const note = sanitizeString(body.note, 250);
      let companyAccountId: number | null = null;
      if (body.companyAccountId != null && Number.isInteger(Number(body.companyAccountId)) && Number(body.companyAccountId) > 0) {
        const exists = listCompanyPaymentAccounts().some((a) => a.id === Number(body.companyAccountId));
        if (exists) companyAccountId = Number(body.companyAccountId);
      }

      const allowedEmployees = filterEmployeesForUser(req.authUser, listEmployees());
      const allowedEmpMap = new Map(allowedEmployees.map((e) => [e.employeeId, e]));
      const pmIds = new Set(listPaymentMethods().map((m) => m.id));
      const authoritativeNetMap =
        status === 'paid' ? getAuthoritativeMonthNetSalaryMap(monthKey) : null;

      const entries: Array<{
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
      }> = [];

      for (const item of items) {
        const empId = sanitizeString(item.employeeId, 40);
        const emp = allowedEmpMap.get(empId);
        if (!emp) continue;

        let paidAmount = 0;
        if (status === 'paid') {
          const check = validateDisbursementPaidAmount(
            item.paidAmount,
            authoritativeNetMap?.get(empId)
          );
          if (!check.ok) {
            if (check.reason === 'invalid') {
              res.status(400).json({
                error: msg(
                  `কর্মী ${empId}-এর পরিশোধিত টাকার পরিমাণ শূন্যের বেশি সঠিক সংখ্যা হতে হবে।`,
                  `Paid amount for ${empId} must be a valid number greater than zero.`
                ),
              });
              return;
            }
            if (check.reason === 'no_payable') {
              res.status(400).json({
                error: msg(
                  `${monthKey} মাসে কর্মী ${empId}-এর কোনো প্রদেয় নিট বেতন নেই।`,
                  `Employee ${empId} has no payable net salary for ${monthKey}.`
                ),
              });
              return;
            }
            res.status(400).json({
              error: msg(
                `কর্মী ${empId}-এর পরিশোধিত টাকা (${check.paid?.toFixed(2)}) প্রদেয় নিট বেতন (${check.maxNet?.toFixed(2)})-এর বেশি হতে পারবে না।`,
                `Paid amount (${check.paid?.toFixed(2)}) for ${empId} exceeds payable net salary (${check.maxNet?.toFixed(2)}).`
              ),
            });
            return;
          }
          paidAmount = check.paidAmount;
        }

        const rawPmId = item.paymentMethodId != null ? Number(item.paymentMethodId) : emp.paymentMethodId ?? null;
        const paymentMethodId = rawPmId && pmIds.has(rawPmId) ? rawPmId : emp.paymentMethodId ?? null;
        entries.push({
          monthKey,
          employeeId: empId,
          status,
          paidAmount,
          paymentMethodId,
          companyAccountId: status === 'paid' ? companyAccountId : null,
          paymentDate: status === 'paid' ? paymentDate : '',
          referenceNo: status === 'paid' ? referenceNo : '',
          note,
          updatedBy: req.authUser?.username || '',
        });
      }

      if (entries.length === 0) {
        res.status(403).json({error: msg('নির্বাচিত কর্মীদের পেমেন্ট আপডেট করার অনুমতি নেই।', 'No permitted employees found in selection.')});
        return;
      }

      const count = upsertDisbursementsBatch(entries);
      addAuditLog(
        monthKey,
        status === 'paid' ? 'DISBURSEMENT_MARK_PAID' : 'DISBURSEMENT_MARK_UNPAID',
        status === 'paid'
          ? `Marked ${count} employee(s) as Paid (Total: ${round2(entries.reduce((s, e) => s + e.paidAmount, 0))})${referenceNo ? ` (Ref: ${referenceNo})` : ''}`
          : `Reverted ${count} employee(s) to Unpaid${note ? ` (Note: ${note})` : ''}`,
        req.authUser?.username || ''
      );
      const updatedAll = getMonthDisbursements(monthKey);
      const visible = updatedAll.filter((d) => allowedEmpMap.has(d.employeeId));
      res.json({updatedCount: count, disbursements: visible});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : msg('পেমেন্ট স্ট্যাটাস আপডেট করা যায়নি।', 'Failed to update disbursement status.')});
    }
  });
}
