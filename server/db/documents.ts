import fs from 'node:fs';
import path from 'node:path';
import {DATA_DIR, db, bumpDataRevision} from './connection.ts';

// ===== Employee Documents (Confined Disk Store + SQLite Metadata) =====
export const EMPLOYEE_DOCS_DIR = path.resolve(DATA_DIR, 'employee-documents');

export function resolveConfinedDocumentPath(storedFilename: string): string | null {
  const safeBase = path.basename(String(storedFilename || '').trim());
  if (!safeBase || safeBase !== storedFilename || !/^[a-zA-Z0-9._-]+$/.test(safeBase)) {
    return null;
  }
  const baseDir = path.resolve(EMPLOYEE_DOCS_DIR);
  const resolved = path.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

export interface StoredEmployeeDocumentRow {
  id: number;
  employeeId: string;
  docType: string;
  title: string;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

export function listEmployeeDocuments(employeeId: string): Array<Omit<StoredEmployeeDocumentRow, 'storedFilename'>> {
  const rows = db
    .prepare(
      `SELECT id, employeeId, docType, title, originalFilename, mimeType, sizeBytes, uploadedBy, uploadedAt
       FROM employee_documents
       WHERE employeeId = ?
       ORDER BY id DESC`
    )
    .all(employeeId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    employeeId: String(r.employeeId),
    docType: String(r.docType || 'other'),
    title: String(r.title || ''),
    originalFilename: String(r.originalFilename || ''),
    mimeType: String(r.mimeType || 'application/octet-stream'),
    sizeBytes: Number(r.sizeBytes) || 0,
    uploadedBy: String(r.uploadedBy || ''),
    uploadedAt: String(r.uploadedAt || ''),
  }));
}

export function listEmployeeDocumentSummary(): Array<{
  employeeId: string;
  totalCount: number;
  docTypes: string[];
}> {
  const rows = db
    .prepare(
      `SELECT employeeId, COUNT(*) AS totalCount, GROUP_CONCAT(DISTINCT docType) AS docTypesCsv
       FROM employee_documents
       GROUP BY employeeId`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    employeeId: String(r.employeeId),
    totalCount: Number(r.totalCount) || 0,
    docTypes: String(r.docTypesCsv || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  }));
}

export function getEmployeeDocumentById(id: number): StoredEmployeeDocumentRow | null {
  const r = db
    .prepare('SELECT * FROM employee_documents WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: Number(r.id),
    employeeId: String(r.employeeId),
    docType: String(r.docType || 'other'),
    title: String(r.title || ''),
    originalFilename: String(r.originalFilename || ''),
    storedFilename: String(r.storedFilename || ''),
    mimeType: String(r.mimeType || 'application/octet-stream'),
    sizeBytes: Number(r.sizeBytes) || 0,
    uploadedBy: String(r.uploadedBy || ''),
    uploadedAt: String(r.uploadedAt || ''),
  };
}

export function saveEmployeeDocument(input: {
  employeeId: string;
  docType: string;
  title: string;
  originalFilename: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
}): Omit<StoredEmployeeDocumentRow, 'storedFilename'> {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO employee_documents (
        employeeId, docType, title, originalFilename, storedFilename, mimeType, sizeBytes, uploadedBy, uploadedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.employeeId,
      input.docType,
      input.title,
      input.originalFilename,
      input.storedFilename,
      input.mimeType,
      input.sizeBytes,
      input.uploadedBy,
      now
    );
  bumpDataRevision();
  return {
    id: Number(info.lastInsertRowid),
    employeeId: input.employeeId,
    docType: input.docType,
    title: input.title,
    originalFilename: input.originalFilename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    uploadedBy: input.uploadedBy,
    uploadedAt: now,
  };
}

export function deleteEmployeeDocument(id: number): StoredEmployeeDocumentRow | null {
  const existing = getEmployeeDocumentById(id);
  if (!existing) return null;
  db.prepare('DELETE FROM employee_documents WHERE id = ?').run(id);
  const resolved = resolveConfinedDocumentPath(existing.storedFilename);
  if (resolved && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore filesystem unlink errors
    }
  }
  bumpDataRevision();
  return existing;
}

// =========================================================================
// FROZEN MONTHLY PAYROLL SNAPSHOTS
// =========================================================================
