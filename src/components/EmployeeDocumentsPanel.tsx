import {Download, Eye, FileText, Trash2, Upload, X} from 'lucide-react';
import {useCallback, useEffect, useRef, useState, type ChangeEvent} from 'react';
import {apiFetch} from '../utils/authClient';
import {useEscapeKey} from '../hooks/useEscapeKey';
import type {
  AppSettings,
  EmployeeDocument,
  EmployeeDocumentType,
} from '../shared/payrollEngine';

const MAX_DOC_BYTES = 5 * 1024 * 1024;

const DOC_TYPE_OPTIONS: Array<{value: EmployeeDocumentType; labelEn: string; labelBn: string}> = [
  {value: 'nid', labelEn: 'National ID (NID)', labelBn: 'জাতীয় পরিচয়পত্র (NID)'},
  {value: 'appointment_letter', labelEn: 'Appointment Letter', labelBn: 'নিয়োগপত্র'},
  {value: 'etin', labelEn: 'e-TIN Certificate', labelBn: 'ই-টিন সার্টিফিকেট'},
  {value: 'passport', labelEn: 'Passport / Birth Cert.', labelBn: 'পাসপোর্ট / জন্ম নিবন্ধন'},
  {value: 'education_cert', labelEn: 'Education Certificate', labelBn: 'শিক্ষাগত সনদ'},
  {value: 'medical_cert', labelEn: 'Medical Certificate', labelBn: 'মেডিকেল সার্টিফিকেট'},
  {value: 'other', labelEn: 'Other Document', labelBn: 'অন্যান্য নথি'},
];

const DOC_TYPE_LABEL_MAP = new Map(DOC_TYPE_OPTIONS.map((o) => [o.value, o]));

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

interface EmployeeDocumentsPanelProps {
  employeeId: string;
  settings: AppSettings;
  canManage: boolean;
  compact?: boolean;
}

export default function EmployeeDocumentsPanel({
  employeeId,
  settings,
  canManage,
  compact = false,
}: EmployeeDocumentsPanelProps) {
  const isEn = settings.language === 'en';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [docs, setDocs] = useState<EmployeeDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [docType, setDocType] = useState<EmployeeDocumentType>('nid');
  const [title, setTitle] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{
    doc: EmployeeDocument;
    url: string;
    mimeType: string;
  } | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const fetchDocs = useCallback(async () => {
    if (!employeeId) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(
        `/api/employee-documents?employeeId=${encodeURIComponent(employeeId)}`
      );
      const data = (await res.json()) as {documents?: EmployeeDocument[]; error?: string};
      if (!res.ok) {
        setError(
          data.error ||
            (isEn ? 'Failed to load documents.' : 'ডকুমেন্ট তালিকা লোড করা যায়নি।')
        );
        return;
      }
      setDocs(data.documents || []);
    } catch {
      setError(
        isEn
          ? 'Network error while loading documents.'
          : 'ডকুমেন্ট লোড করতে নেটওয়ার্ক ত্রুটি হয়েছে।'
      );
    } finally {
      setLoading(false);
    }
  }, [employeeId, isEn]);

  const closePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewDoc(null);
  }, []);

  useEscapeKey(Boolean(previewDoc), closePreview);

  useEffect(() => {
    fetchDocs();
    setConfirmDeleteId(null);
    setNotice('');
    closePreview();
  }, [fetchDocs, closePreview]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!previewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closePreview();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [previewDoc, closePreview]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    setNotice('');
    if (file.size === 0) {
      setError(isEn ? 'Empty files are not allowed.' : 'খালি ফাইল আপলোড করা যাবে না।');
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setError(
        isEn
          ? 'File size must not exceed 5 MB.'
          : 'ফাইলের আকার সর্বোচ্চ ৫ এমবি হতে পারবে।'
      );
      return;
    }
    const lowerName = file.name.toLowerCase();
    const okExt =
      lowerName.endsWith('.pdf') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp');
    if (!okExt) {
      setError(
        isEn
          ? 'Only PDF, JPG, PNG, or WEBP files are allowed.'
          : 'শুধুমাত্র PDF, JPG, PNG বা WEBP ফাইল আপলোড করা যাবে।'
      );
      return;
    }

    setUploading(true);
    try {
      const contentBase64 = await readFileAsDataUrl(file);
      const res = await apiFetch('/api/employee-documents', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          employeeId,
          docType,
          title: title.trim() || file.name,
          filename: file.name,
          contentBase64,
        }),
      });
      const data = (await res.json()) as {document?: EmployeeDocument; error?: string};
      if (!res.ok || !data.document) {
        setError(
          data.error || (isEn ? 'Failed to upload document.' : 'ডকুমেন্ট আপলোড করা যায়নি।')
        );
        return;
      }
      setDocs((prev) => [data.document!, ...prev]);
      setTitle('');
      setNotice(
        isEn ? 'Document uploaded securely.' : 'ডকুমেন্টটি নিরাপদে সংরক্ষণ করা হয়েছে।'
      );
    } catch {
      setError(
        isEn
          ? 'Failed to upload document.'
          : 'ডকুমেন্ট আপলোড করতে সমস্যা হয়েছে।'
      );
    } finally {
      setUploading(false);
    }
  };

  const ALLOWED_PREVIEW_MIMES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
  ]);

  const handlePreview = async (doc: EmployeeDocument) => {
    setError('');
    setBusyId(doc.id);
    try {
      const res = await apiFetch(`/api/employee-documents/${doc.id}/download`);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {error?: string};
        setError(
          data.error ||
            (isEn ? 'Failed to load document preview.' : 'ডকুমেন্ট প্রিভিউ লোড করা যায়নি।')
        );
        return;
      }
      const rawBlob = await res.blob();
      const candidateMime = (doc.mimeType || rawBlob.type || '').toLowerCase();
      if (!ALLOWED_PREVIEW_MIMES.has(candidateMime)) {
        setError(
          isEn
            ? 'Preview is only available for PDF, JPG, PNG, and WEBP files.'
            : 'শুধুমাত্র PDF, JPG, PNG ও WEBP ফাইল প্রিভিউ করা যাবে।'
        );
        return;
      }
      const safeBlob = new Blob([rawBlob], {type: candidateMime});
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      const url = URL.createObjectURL(safeBlob);
      previewUrlRef.current = url;
      setPreviewDoc({doc, url, mimeType: candidateMime});
    } catch {
      setError(
        isEn ? 'Network error while loading preview.' : 'প্রিভিউ লোড করতে নেটওয়ার্ক ত্রুটি হয়েছে।'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (doc: EmployeeDocument) => {
    setError('');
    setBusyId(doc.id);
    try {
      const res = await apiFetch(`/api/employee-documents/${doc.id}/download`);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {error?: string};
        setError(
          data.error ||
            (isEn ? 'Failed to download document.' : 'ডকুমেন্ট ডাউনলোড করা যায়নি।')
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.originalFilename || `document-${doc.id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError(
        isEn ? 'Network error while downloading.' : 'ডাউনলোডে নেটওয়ার্ক ত্রুটি হয়েছে।'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (docId: number) => {
    setError('');
    setNotice('');
    setBusyId(docId);
    try {
      const res = await apiFetch(`/api/employee-documents/${docId}`, {method: 'DELETE'});
      const data = (await res.json().catch(() => ({}))) as {error?: string};
      if (!res.ok) {
        setError(
          data.error || (isEn ? 'Failed to delete document.' : 'ডকুমেন্ট মুছে ফেলা যায়নি।')
        );
        return;
      }
      setDocs((prev) => prev.filter((d) => d.id !== docId));
      setConfirmDeleteId(null);
      setNotice(isEn ? 'Document deleted.' : 'ডকুমেন্ট মুছে ফেলা হয়েছে।');
    } catch {
      setError(
        isEn ? 'Network error while deleting.' : 'মুছে ফেলতে নেটওয়ার্ক ত্রুটি হয়েছে।'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">
          {notice}
        </div>
      )}

      {canManage && (
        <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-700">
              {isEn ? 'Document Type' : 'ডকুমেন্টের ধরন'}
            </label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as EmployeeDocumentType)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none"
            >
              {DOC_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isEn ? opt.labelEn : opt.labelBn}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-semibold text-slate-700">
              {isEn ? 'Document Title (Optional)' : 'ডকুমেন্টের শিরোনাম (ঐচ্ছিক)'}
            </label>
            <input
              type="text"
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isEn ? 'e.g., NID Front & Back' : 'যেমন: এনআইডি সামনের ও পেছনের কপি'}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              {uploading
                ? isEn
                  ? 'Uploading...'
                  : 'আপলোড হচ্ছে...'
                : isEn
                  ? 'Upload File'
                  : 'ফাইল আপলোড'}
            </button>
          </div>
          <div className="sm:col-span-12 text-[11px] text-slate-500">
            {isEn
              ? 'Allowed: PDF, JPG, PNG, WEBP · Max size: 5 MB · Stored securely on server.'
              : 'অনুমোদিত ফরম্যাট: PDF, JPG, PNG, WEBP · সর্বোচ্চ আকার: ৫ এমবি · সার্ভারে নিরাপদভাবে সংরক্ষিত।'}
          </div>
        </div>
      )}

      {loading ? (
        <div className="h-14 rounded-lg border border-slate-200 bg-slate-100/80 animate-pulse" />
      ) : docs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-4 text-center text-xs text-slate-500">
          {isEn
            ? 'No documents uploaded for this employee yet.'
            : 'এই কর্মীর কোনো ডকুমেন্ট এখনো আপলোড করা হয়নি।'}
        </div>
      ) : (
        <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white">
          {docs.map((doc) => {
            const typeMeta = DOC_TYPE_LABEL_MAP.get(doc.docType);
            const typeLabel = typeMeta
              ? isEn
                ? typeMeta.labelEn
                : typeMeta.labelBn
              : isEn
                ? 'Document'
                : 'নথি';
            const isBusy = busyId === doc.id;
            return (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-slate-50/70"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900">
                      {doc.title || doc.originalFilename}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      <span>{typeLabel}</span>
                      {' · '}
                      <span className="font-mono-num">{formatFileSize(doc.sizeBytes)}</span>
                      {doc.uploadedAt && (
                        <>
                          {' · '}
                          <span className="font-mono-num">{doc.uploadedAt.slice(0, 10)}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handlePreview(doc)}
                    className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50"
                  >
                    <Eye className="h-3 w-3" />
                    {isEn ? 'View' : 'ভিউ'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDownload(doc)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50 disabled:opacity-50"
                  >
                    <Download className="h-3 w-3" />
                    {isEn ? 'Download' : 'ডাউনলোড'}
                  </button>
                  {canManage &&
                    (confirmDeleteId === doc.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(doc.id)}
                          className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isEn ? 'Confirm' : 'নিশ্চিত'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                        >
                          {isEn ? 'Cancel' : 'না'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(doc.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        aria-label={isEn ? 'Delete document' : 'ডকুমেন্ট মুছুন'}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewDoc && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/70 p-3 sm:p-6 no-print"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            e.stopPropagation();
            closePreview();
          }}
        >
          <div
            className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h4 className="truncate text-sm font-bold text-slate-900">
                  {previewDoc.doc.title || previewDoc.doc.originalFilename}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {DOC_TYPE_LABEL_MAP.get(previewDoc.doc.docType)
                    ? isEn
                      ? DOC_TYPE_LABEL_MAP.get(previewDoc.doc.docType)!.labelEn
                      : DOC_TYPE_LABEL_MAP.get(previewDoc.doc.docType)!.labelBn
                    : isEn
                      ? 'Document'
                      : 'নথি'}
                  {' · '}
                  <span className="font-mono-num">{formatFileSize(previewDoc.doc.sizeBytes)}</span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(previewDoc.doc)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {isEn ? 'Download' : 'ডাউনলোড'}
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label={isEn ? 'Close preview' : 'প্রিভিউ বন্ধ করুন'}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-3 sm:p-4">
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.doc.title || previewDoc.doc.originalFilename}
                  className="h-[72dvh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.doc.title || previewDoc.doc.originalFilename}
                  className="max-h-[75dvh] max-w-full rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
