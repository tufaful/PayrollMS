import {getMonthKey} from '../../src/shared/payrollEngine.ts';
import {ensureRolesInitialized} from './authSessions.ts';
import {db} from './connection.ts';
import {addAuditLog} from './logsAndAudit.ts';
import {
  ensureDepartmentsInitialized,
  ensureDesignationsInitialized,
  ensureSalaryGradesInitialized,
} from './organization.ts';
import {ensureLegacyBankInfoMigratedV1, ensurePaymentMethodsInitialized} from './payments.ts';
import {
  DEFAULT_SETTINGS,
  ensureEnglishLabelsMigrationV1,
  ensureNumericPunchCardIdsV1,
  saveSettings,
} from './settingsAndConfig.ts';
import {ensureShiftsInitialized} from './shiftsRoster.ts';

export function seedInitialDataIfNeeded(): void {
  ensureRolesInitialized();
  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
  ensureSalaryGradesInitialized();
  ensureShiftsInitialized();
  ensurePaymentMethodsInitialized();
  ensureEnglishLabelsMigrationV1();
  ensureNumericPunchCardIdsV1();
  ensureLegacyBankInfoMigratedV1();

  const seeded = db.prepare("SELECT value FROM meta WHERE key = 'seeded_v1'").get();
  if (seeded) {
    return;
  }

  const today = new Date();
  const monthKey = getMonthKey(today.getFullYear(), today.getMonth() + 1);

  db.exec('BEGIN');
  try {
    const existingSettings = db.prepare('SELECT id FROM settings WHERE id = 1').get();
    if (!existingSettings) {
      saveSettings(DEFAULT_SETTINGS);
    }

    addAuditLog(
      monthKey,
      'SYSTEM_INIT',
      'Initialized clean production database with master defaults'
    );

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_v1', '1')").run();
    db.prepare(
      "INSERT OR REPLACE INTO meta (key, value) VALUES ('english_labels_migrated_v1', '1')"
    ).run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  ensureDepartmentsInitialized();
  ensureDesignationsInitialized();
}
