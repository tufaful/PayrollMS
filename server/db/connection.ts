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

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

let appDataRevision = Date.now();
let lastDataModifiedAt = new Date().toISOString();

export function bumpDataRevision(): number {
  appDataRevision = Math.max(Date.now(), appDataRevision + 1);
  lastDataModifiedAt = new Date().toISOString();
  return appDataRevision;
}

export function getCurrentDataRevision(): {revision: number; lastModifiedAt: string} {
  return {
    revision: appDataRevision,
    lastModifiedAt: lastDataModifiedAt,
  };
}
