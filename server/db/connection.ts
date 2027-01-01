import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, {recursive: true});
}

const DB_PATH = process.env.PAYROLL_DB_PATH
  ? path.resolve(process.env.PAYROLL_DB_PATH)
  : path.join(DATA_DIR, 'payroll.db');
const DB_DIR = path.dirname(DB_PATH);
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, {recursive: true});
}
export const db = new DatabaseSync(DB_PATH);

// SQLite tuning for high-volume HR/Payroll workloads (5,000+ employees, 150k+ rows/month)
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA busy_timeout = 15000;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA cache_size = -64000;'); // ~64 MB page cache
db.exec('PRAGMA temp_store = MEMORY;');
db.exec('PRAGMA wal_autocheckpoint = 1000;');
try {
  db.exec('PRAGMA mmap_size = 268435456;'); // 256 MB memory-mapped reads when supported
} catch {
  // Ignore on restricted containers/filesystems that disallow mmap
}

db.exec(`
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export const DATA_DOMAINS = [
  'settings',
  'org',
  'employees',
  'attendance',
  'roster',
  'adjustments',
  'disbursements',
  'loans',
  'leaves',
  'increments',
  'settlements',
  'compliance',
  'audit',
] as const;

export type DataDomain = (typeof DATA_DOMAINS)[number];

const initialRev = Date.now();
let appDataRevision = initialRev;
let lastDataModifiedAt = new Date(initialRev).toISOString();
const domainRevisions: Record<DataDomain, number> = {
  settings: initialRev,
  org: initialRev,
  employees: initialRev,
  attendance: initialRev,
  roster: initialRev,
  adjustments: initialRev,
  disbursements: initialRev,
  loans: initialRev,
  leaves: initialRev,
  increments: initialRev,
  settlements: initialRev,
  compliance: initialRev,
  audit: initialRev,
};

export function bumpDataRevision(domains?: DataDomain | readonly DataDomain[]): number {
  const nextRev = Math.max(Date.now(), appDataRevision + 1);
  appDataRevision = nextRev;
  lastDataModifiedAt = new Date().toISOString();

  if (!domains) {
    for (const d of DATA_DOMAINS) {
      domainRevisions[d] = nextRev;
    }
  } else if (typeof domains === 'string') {
    domainRevisions[domains] = nextRev;
  } else {
    for (const d of domains) {
      domainRevisions[d] = nextRev;
    }
  }
  return appDataRevision;
}

export function getCurrentDataRevision(): {
  revision: number;
  lastModifiedAt: string;
  revisions: Record<DataDomain, number>;
} {
  return {
    revision: appDataRevision,
    lastModifiedAt: lastDataModifiedAt,
    revisions: {...domainRevisions},
  };
}
