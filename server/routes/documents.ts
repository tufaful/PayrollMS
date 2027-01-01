import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {type Express, type Response} from 'express';
import {getAllowedDepartmentSet, type AuthenticatedRequest} from '../auth.ts';
import {
  addAuditLog,
  db,
  deleteEmployeeDocument,
  detectAllowedDocumentType,
  EMPLOYEE_DOCS_DIR,
  getEmployeeDocumentById,
  listEmployeeDocuments,
  MAX_EMPLOYEE_DOC_BYTES,
  resolveConfinedDocumentPath,
  saveEmployeeDocument,
} from '../db.ts';
import {sanitizeString} from '../httpHelpers.ts';
import type {MessageFn} from '../rbac.ts';
import {getMonthKey, type EmployeeDocumentType} from '../../src/shared/payrollEngine.ts';

// 2A-Docs. Secure Employee Document Uploads (Confined Disk Storage + Magic-Byte Check + RBAC)
const ALLOWED_EMPLOYEE_DOC_TYPES: EmployeeDocumentType[] = [
  'nid',
  'passport',
  'appointment_letter',
  'etin',
  'education_cert',
  'medical_cert',
  'other',
];

function sanitizeDownloadFilename(rawName: string, fallbackExt: string): string {
  const base = path.basename(String(rawName || 'document')).replace(/[\r\n"\\/:*?<>|]+/g, '_').trim();
  const clean = base.slice(0, 120) || `document${fallbackExt}`;
  return clean.toLowerCase().endsWith(fallbackExt) ? clean : `${clean}${fallbackExt}`;
}

export interface DocumentRouteDeps {
  msg: MessageFn;
  assertDepartmentAccess: (
    req: AuthenticatedRequest,
    res: Response,
    department: string
  ) => boolean;
}

export function registerDocumentRoutes(app: Express, deps: DocumentRouteDeps): void {
  const {msg, assertDepartmentAccess} = deps;

  app.get('/api/employee-documents', (req: AuthenticatedRequest, res) => {
    try {
      const employeeId = sanitizeString(req.query.employeeId, 40);
      if (!employeeId) {
        res.status(400).json({error: msg('কর্মী আইডি প্রয়োজন।', 'Employee ID is required.')});
        return;
      }
      const emp = db
        .prepare('SELECT employeeId, department FROM employees WHERE employeeId = ?')
        .get(employeeId) as {employeeId: string; department: string} | undefined;
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;
      res.json({documents: listEmployeeDocuments(emp.employeeId)});
    } catch {
      res.status(500).json({error: msg('ডকুমেন্ট তালিকা লোড করা যায়নি।', 'Failed to load documents.')});
    }
  });

  app.post('/api/employee-documents', (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        employeeId?: unknown;
        docType?: unknown;
        title?: unknown;
        filename?: unknown;
        contentBase64?: unknown;
      };
      const employeeId = sanitizeString(body.employeeId, 40);
      if (!employeeId) {
        res.status(400).json({error: msg('কর্মী আইডি প্রয়োজন।', 'Employee ID is required.')});
        return;
      }
      const emp = db
        .prepare('SELECT employeeId, name, department FROM employees WHERE employeeId = ?')
        .get(employeeId) as {employeeId: string; name: string; department: string} | undefined;
      if (!emp) {
        res.status(404).json({error: msg('কর্মী পাওয়া যায়নি।', 'Employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const rawDocType = sanitizeString(body.docType, 40) as EmployeeDocumentType;
      const docType: EmployeeDocumentType = ALLOWED_EMPLOYEE_DOC_TYPES.includes(rawDocType)
        ? rawDocType
        : 'other';
      const rawBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64.trim() : '';
      if (!rawBase64) {
        res.status(400).json({error: msg('ফাইলের তথ্য পাওয়া যায়নি।', 'File content is required.')});
        return;
      }
      const stripped = rawBase64.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
        res.status(400).json({error: msg('অবৈধ ফাইল ফরম্যাট।', 'Invalid base64 file encoding.')});
        return;
      }
      const buffer = Buffer.from(stripped, 'base64');
      if (buffer.length === 0) {
        res.status(400).json({error: msg('খালি ফাইল আপলোড করা যাবে না।', 'Empty files are not allowed.')});
        return;
      }
      if (buffer.length > MAX_EMPLOYEE_DOC_BYTES) {
        res.status(413).json({
          error: msg('ফাইলের আকার সর্বোচ্চ ৫ এমবি হতে পারবে।', 'File size must not exceed 5 MB.'),
        });
        return;
      }
      const detected = detectAllowedDocumentType(buffer);
      if (!detected) {
        res.status(400).json({
          error: msg(
            'শুধুমাত্র PDF, JPG, PNG বা WEBP ফাইল আপলোড করা যাবে।',
            'Only valid PDF, JPG, PNG, or WEBP files are allowed.'
          ),
        });
        return;
      }

      const originalFilename = sanitizeDownloadFilename(
        sanitizeString(body.filename, 140) || `document${detected.ext}`,
        detected.ext
      );
      const title = sanitizeString(body.title, 120) || originalFilename;
      const storedFilename = `${crypto.randomUUID()}${detected.ext}`;
      fs.mkdirSync(EMPLOYEE_DOCS_DIR, {recursive: true});
      const targetPath = resolveConfinedDocumentPath(storedFilename);
      if (!targetPath) {
        res.status(400).json({error: msg('নিরাপদ ফাইল পাথ তৈরি করা যায়নি।', 'Invalid document storage path.')});
        return;
      }
      fs.writeFileSync(targetPath, buffer, {flag: 'wx'});

      let doc;
      try {
        doc = saveEmployeeDocument({
          employeeId: emp.employeeId,
          docType,
          title,
          originalFilename,
          storedFilename,
          mimeType: detected.mimeType,
          sizeBytes: buffer.length,
          uploadedBy: req.authUser?.username || '',
        });
      } catch (dbErr) {
        fs.rmSync(targetPath, {force: true});
        throw dbErr;
      }

      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'EMPLOYEE_DOC_UPLOAD',
        msg(
          `${emp.employeeId} (${emp.name})-এর ডকুমেন্ট আপলোড: ${title}`,
          `Uploaded document for ${emp.employeeId} (${emp.name}): ${title}`
        ),
        req.authUser?.username || ''
      );
      res.status(201).json({document: doc});
    } catch {
      res.status(500).json({error: msg('ডকুমেন্ট আপলোড করা যায়নি।', 'Failed to upload document.')});
    }
  });

  app.get('/api/employee-documents/:id/download', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ডকুমেন্ট আইডি।', 'Invalid document ID.')});
        return;
      }
      const doc = getEmployeeDocumentById(id);
      if (!doc) {
        res.status(404).json({error: msg('ডকুমেন্ট পাওয়া যায়নি।', 'Document not found.')});
        return;
      }
      const emp = db
        .prepare('SELECT department FROM employees WHERE employeeId = ?')
        .get(doc.employeeId) as {department: string} | undefined;
      if (!emp) {
        res.status(404).json({error: msg('সংশ্লিষ্ট কর্মী পাওয়া যায়নি।', 'Associated employee not found.')});
        return;
      }
      if (!assertDepartmentAccess(req, res, emp.department)) return;

      const resolvedPath = resolveConfinedDocumentPath(doc.storedFilename);
      if (!resolvedPath || !fs.existsSync(resolvedPath)) {
        res.status(404).json({error: msg('ফাইলটি সার্ভারে পাওয়া যায়নি।', 'Document file not found on server.')});
        return;
      }

      const ext = path.extname(doc.storedFilename) || '';
      const safeName = sanitizeDownloadFilename(doc.originalFilename, ext);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName.replace(/[^A-Za-z0-9._ -]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
      const stream = fs.createReadStream(resolvedPath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(404).json({error: msg('ফাইলটি সার্ভারে পড়া যায়নি।', 'Could not read document file.')});
        } else if (!res.destroyed) {
          res.end();
        }
      });
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
    } catch {
      res.status(500).json({error: msg('ডকুমেন্ট ডাউনলোড করা যায়নি।', 'Failed to download document.')});
    }
  });

  app.delete('/api/employee-documents/:id', (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({error: msg('অবৈধ ডকুমেন্ট আইডি।', 'Invalid document ID.')});
        return;
      }
      const doc = getEmployeeDocumentById(id);
      if (!doc) {
        res.status(404).json({error: msg('ডকুমেন্ট পাওয়া যায়নি।', 'Document not found.')});
        return;
      }
      const emp = db
        .prepare('SELECT employeeId, name, department FROM employees WHERE employeeId = ?')
        .get(doc.employeeId) as {employeeId: string; name: string; department: string} | undefined;
      if (emp) {
        if (!assertDepartmentAccess(req, res, emp.department)) return;
      } else if (getAllowedDepartmentSet(req.authUser)) {
        res.status(403).json({
          error: msg(
            'অরফ্যানড ডকুমেন্ট মুছে ফেলার অনুমতি আপনার নেই।',
            'You do not have permission to delete orphaned documents.'
          ),
        });
        return;
      }

      deleteEmployeeDocument(id);
      addAuditLog(
        getMonthKey(new Date().getFullYear(), new Date().getMonth() + 1),
        'EMPLOYEE_DOC_DELETE',
        msg(
          `${doc.employeeId}-এর ডকুমেন্ট মুছে ফেলা হয়েছে: ${doc.title}`,
          `Deleted document for ${doc.employeeId}: ${doc.title}`
        ),
        req.authUser?.username || ''
      );
      res.json({success: true});
    } catch {
      res.status(500).json({error: msg('ডকুমেন্ট মুছে ফেলা যায়নি।', 'Failed to delete document.')});
    }
  });
}
