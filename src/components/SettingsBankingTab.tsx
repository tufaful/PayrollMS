import {
  Building2,
  Check,
  CreditCard,
  Edit2,
  Plus,
  Save,
  ShieldAlert,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {apiFetch, ensureReauthenticated} from '../utils/authClient';
import {
  type AppSettings,
  type BankAdviceSettings,
  type CompanyPaymentAccount,
  type PaymentMethodCategory,
  type PaymentMethodDefinition,
} from '../shared/payrollEngine';
import ConfirmDialog from './ConfirmDialog';

interface SettingsBankingTabProps {
  settings: AppSettings;
  paymentMethods: PaymentMethodDefinition[];
  companyPaymentAccounts: CompanyPaymentAccount[];
  onRefresh: () => Promise<void>;
}

const CATEGORY_OPTIONS: Array<{
  value: PaymentMethodCategory;
  labelEn: string;
  labelBn: string;
}> = [
  {value: 'bank', labelEn: 'Bank Transfer', labelBn: 'ব্যাংক ট্রান্সফার'},
  {value: 'mfs', labelEn: 'Mobile Banking (MFS)', labelBn: 'মোবাইল ব্যাংকিং (MFS)'},
  {value: 'cash', labelEn: 'Cash', labelBn: 'নগদ ক্যাশ'},
  {value: 'other', labelEn: 'Other / Custom', labelBn: 'অন্যান্য / কাস্টম'},
];

export default function SettingsBankingTab({
  settings,
  paymentMethods,
  companyPaymentAccounts,
  onRefresh,
}: SettingsBankingTabProps) {
  const isEn = settings.language === 'en';

  // --- Payment Methods State ---
  const [pmNameEn, setPmNameEn] = useState('');
  const [pmNameBn, setPmNameBn] = useState('');
  const [pmCode, setPmCode] = useState('');
  const [pmCategory, setPmCategory] = useState<PaymentMethodCategory>('mfs');
  const [pmReqAccount, setPmReqAccount] = useState(true);
  const [pmReqBank, setPmReqBank] = useState(false);
  const [pmSaving, setPmSaving] = useState(false);
  const [pmMsg, setPmMsg] = useState('');
  const [pmError, setPmError] = useState('');

  const [editingPmId, setEditingPmId] = useState<number | null>(null);
  const [editPmNameEn, setEditPmNameEn] = useState('');
  const [editPmNameBn, setEditPmNameBn] = useState('');
  const [editPmReqAccount, setEditPmReqAccount] = useState(true);
  const [editPmReqBank, setEditPmReqBank] = useState(false);
  const [deletingPm, setDeletingPm] = useState<PaymentMethodDefinition | null>(null);

  // --- Company Payment Accounts State ---
  const activeMethods = paymentMethods.filter((m) => m.isActive);
  const defaultMethodId = activeMethods[0]?.id ?? paymentMethods[0]?.id ?? 0;

  const [accFormOpen, setAccFormOpen] = useState(false);
  const [editingAccId, setEditingAccId] = useState<number | null>(null);
  const [accLabel, setAccLabel] = useState('');
  const [accMethodId, setAccMethodId] = useState<string>(defaultMethodId ? String(defaultMethodId) : '');
  const [accProvider, setAccProvider] = useState('');
  const [accBranch, setAccBranch] = useState('');
  const [accHolder, setAccHolder] = useState(settings.factoryName || '');
  const [accNumber, setAccNumber] = useState('');
  const [accRouting, setAccRouting] = useState('');
  const [accDefault, setAccDefault] = useState(companyPaymentAccounts.length === 0);
  const [accActive, setAccActive] = useState(true);
  const [accSaving, setAccSaving] = useState(false);
  const [accMsg, setAccMsg] = useState('');
  const [accError, setAccError] = useState('');
  const [deletingAcc, setDeletingAcc] = useState<CompanyPaymentAccount | null>(null);

  // --- Bank Advice Signatories State ---
  const initialAdvice: BankAdviceSettings = settings.bankAdvice || {};
  const [preparedByName, setPreparedByName] = useState(initialAdvice.preparedByName || '');
  const [preparedByTitle, setPreparedByTitle] = useState(
    initialAdvice.preparedByTitle || 'HR & Payroll Officer'
  );
  const [checkedByName, setCheckedByName] = useState(initialAdvice.checkedByName || '');
  const [checkedByTitle, setCheckedByTitle] = useState(
    initialAdvice.checkedByTitle || 'Accounts Manager'
  );
  const [authorizedByName, setAuthorizedByName] = useState(initialAdvice.authorizedByName || '');
  const [authorizedByTitle, setAuthorizedByTitle] = useState(
    initialAdvice.authorizedByTitle || 'Managing Director / Director'
  );
  const [defaultSubject, setDefaultSubject] = useState(
    initialAdvice.defaultSubject || 'Request for Salary Disbursement via Bank Transfer / MFS'
  );
  const [defaultFooterNote, setDefaultFooterNote] = useState(
    initialAdvice.defaultFooterNote ||
      'Please debit our company account and credit the respective employee accounts as listed above.'
  );
  const [adviceSaving, setAdviceSaving] = useState(false);
  const [adviceMsg, setAdviceMsg] = useState('');
  const [adviceError, setAdviceError] = useState('');

  useEffect(() => {
    const adv = settings.bankAdvice || {};
    setPreparedByName(adv.preparedByName || '');
    setPreparedByTitle(adv.preparedByTitle || 'HR & Payroll Officer');
    setCheckedByName(adv.checkedByName || '');
    setCheckedByTitle(adv.checkedByTitle || 'Accounts Manager');
    setAuthorizedByName(adv.authorizedByName || '');
    setAuthorizedByTitle(adv.authorizedByTitle || 'Managing Director / Director');
    setDefaultSubject(adv.defaultSubject || 'Request for Salary Disbursement via Bank Transfer / MFS');
    setDefaultFooterNote(
      adv.defaultFooterNote ||
        'Please debit our company account and credit the respective employee accounts as listed above.'
    );
  }, [settings.bankAdvice]);

  const selectedAccMethod = paymentMethods.find((m) => String(m.id) === accMethodId);

  const resetAccountForm = () => {
    setEditingAccId(null);
    setAccLabel('');
    setAccMethodId(defaultMethodId ? String(defaultMethodId) : '');
    setAccProvider('');
    setAccBranch('');
    setAccHolder(settings.factoryName || '');
    setAccNumber('');
    setAccRouting('');
    setAccDefault(companyPaymentAccounts.length === 0);
    setAccActive(true);
    setAccFormOpen(false);
  };

  const openEditAccount = (acc: CompanyPaymentAccount) => {
    setEditingAccId(acc.id);
    setAccLabel(acc.label);
    setAccMethodId(String(acc.paymentMethodId));
    setAccProvider(acc.bankOrProviderName);
    setAccBranch(acc.branchName);
    setAccHolder(acc.accountName);
    setAccNumber(acc.accountNumber);
    setAccRouting(acc.routingNumber);
    setAccDefault(acc.isDefault);
    setAccActive(acc.isActive);
    setAccError('');
    setAccMsg('');
    setAccFormOpen(true);
  };

  const handleAddPaymentMethod = async (e: FormEvent) => {
    e.preventDefault();
    setPmMsg('');
    setPmError('');
    if (!pmNameEn.trim()) {
      setPmError(isEn ? 'Enter payment method name (English).' : 'পেমেন্ট মেথডের নাম (ইংরেজি) লিখুন।');
      return;
    }
    setPmSaving(true);
    try {
      const res = await apiFetch('/api/payment-methods', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          nameEn: pmNameEn.trim(),
          nameBn: pmNameBn.trim() || pmNameEn.trim(),
          code: pmCode.trim(),
          category: pmCategory,
          requiresAccountNumber: pmCategory === 'cash' ? false : pmReqAccount,
          requiresBankDetails: pmCategory === 'bank' ? true : pmReqBank,
          isActive: true,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setPmError(data.error || (isEn ? 'Could not add payment method.' : 'পেমেন্ট মেথড যোগ করা যায়নি।'));
        return;
      }
      setPmNameEn('');
      setPmNameBn('');
      setPmCode('');
      setPmCategory('mfs');
      setPmReqAccount(true);
      setPmReqBank(false);
      setPmMsg(isEn ? 'Custom payment method added.' : 'নতুন পেমেন্ট মেথড যোগ হয়েছে।');
      await onRefresh();
    } catch {
      setPmError(isEn ? 'Network error while saving payment method.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setPmSaving(false);
    }
  };

  const handleSavePmEdit = async (pm: PaymentMethodDefinition) => {
    setPmMsg('');
    setPmError('');
    try {
      const res = await apiFetch(`/api/payment-methods/${pm.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          nameEn: editPmNameEn.trim(),
          nameBn: editPmNameBn.trim() || editPmNameEn.trim(),
          requiresAccountNumber: pm.category === 'cash' ? false : editPmReqAccount,
          requiresBankDetails: pm.category === 'bank' ? true : editPmReqBank,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setPmError(data.error || (isEn ? 'Could not update method.' : 'আপডেট করা যায়নি।'));
        return;
      }
      setEditingPmId(null);
      setPmMsg(isEn ? 'Payment method updated.' : 'পেমেন্ট মেথড আপডেট হয়েছে।');
      await onRefresh();
    } catch {
      setPmError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    }
  };

  const handleTogglePmActive = async (pm: PaymentMethodDefinition) => {
    setPmMsg('');
    setPmError('');
    try {
      const res = await apiFetch(`/api/payment-methods/${pm.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({isActive: !pm.isActive}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setPmError(data.error || (isEn ? 'Could not change status.' : 'স্ট্যাটাস পরিবর্তন করা যায়নি।'));
        return;
      }
      await onRefresh();
    } catch {
      setPmError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    }
  };

  const confirmDeletePm = async () => {
    if (!deletingPm) return;
    setPmMsg('');
    setPmError('');
    try {
      const res = await apiFetch(`/api/payment-methods/${deletingPm.id}`, {method: 'DELETE'});
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setPmError(data.error || (isEn ? 'Could not delete payment method.' : 'ডিলিট করা যায়নি।'));
      } else {
        setPmMsg(isEn ? 'Payment method deleted.' : 'পেমেন্ট মেথড ডিলিট করা হয়েছে।');
        await onRefresh();
      }
    } catch {
      setPmError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setDeletingPm(null);
    }
  };

  const handleSaveAccount = async (e: FormEvent) => {
    e.preventDefault();
    setAccMsg('');
    setAccError('');
    if (!accLabel.trim() || !accMethodId) {
      setAccError(isEn ? 'Account label and payment method are required.' : 'অ্যাকাউন্ট লেবেল ও পেমেন্ট মেথড নির্বাচন করুন।');
      return;
    }
    setAccSaving(true);
    try {
      const url = editingAccId
        ? `/api/company-payment-accounts/${editingAccId}`
        : '/api/company-payment-accounts';
      const method = editingAccId ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          label: accLabel.trim(),
          paymentMethodId: Number(accMethodId),
          bankOrProviderName: accProvider.trim(),
          branchName: accBranch.trim(),
          accountName: accHolder.trim(),
          accountNumber: accNumber.trim(),
          routingNumber: accRouting.trim(),
          isDefault: accDefault,
          isActive: accActive,
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setAccError(data.error || (isEn ? 'Could not save account.' : 'অ্যাকাউন্ট সংরক্ষণ করা যায়নি।'));
        return;
      }
      setAccMsg(
        editingAccId
          ? isEn
            ? 'Company account updated.'
            : 'কোম্পানির অ্যাকাউন্ট আপডেট হয়েছে।'
          : isEn
            ? 'Company payroll account added.'
            : 'কোম্পানির নতুন পেরোল অ্যাকাউন্ট যোগ হয়েছে।'
      );
      resetAccountForm();
      await onRefresh();
    } catch {
      setAccError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setAccSaving(false);
    }
  };

  const handleSetDefaultAccount = async (acc: CompanyPaymentAccount) => {
    setAccMsg('');
    setAccError('');
    try {
      const res = await apiFetch(`/api/company-payment-accounts/${acc.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({isDefault: true}),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setAccError(data.error || (isEn ? 'Could not update default account.' : 'ডিফল্ট অ্যাকাউন্ট সেট করা যায়নি।'));
        return;
      }
      await onRefresh();
    } catch {
      setAccError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    }
  };

  const confirmDeleteAccount = async () => {
    if (!deletingAcc) return;
    setAccMsg('');
    setAccError('');
    try {
      const res = await apiFetch(`/api/company-payment-accounts/${deletingAcc.id}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setAccError(data.error || (isEn ? 'Could not delete account.' : 'অ্যাকাউন্ট ডিলিট করা যায়নি।'));
      } else {
        setAccMsg(isEn ? 'Company account deleted.' : 'কোম্পানির অ্যাকাউন্ট ডিলিট করা হয়েছে।');
        await onRefresh();
      }
    } catch {
      setAccError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setDeletingAcc(null);
    }
  };

  const handleSaveAdviceSettings = async (e: FormEvent) => {
    e.preventDefault();
    setAdviceMsg('');
    setAdviceError('');
    const verified = await ensureReauthenticated({
      actionLabel: isEn ? 'Save Bank Advice Defaults' : 'ব্যাংক অ্যাডভাইস তথ্য সংরক্ষণ',
    });
    if (!verified) {
      setAdviceError(isEn ? 'Identity verification was cancelled.' : 'পরিচয় যাচাই বাতিল করা হয়েছে।');
      return;
    }
    setAdviceSaving(true);
    try {
      const res = await apiFetch('/api/bank-advice-settings', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          preparedByName: preparedByName.trim(),
          preparedByTitle: preparedByTitle.trim(),
          checkedByName: checkedByName.trim(),
          checkedByTitle: checkedByTitle.trim(),
          authorizedByName: authorizedByName.trim(),
          authorizedByTitle: authorizedByTitle.trim(),
          defaultSubject: defaultSubject.trim(),
          defaultFooterNote: defaultFooterNote.trim(),
        }),
      });
      const data = (await res.json()) as {error?: string};
      if (!res.ok) {
        setAdviceError(data.error || (isEn ? 'Could not save signatories.' : 'স্বাক্ষরকারী তথ্য সংরক্ষণ করা যায়নি।'));
        return;
      }
      setAdviceMsg(isEn ? 'Bank advice letter defaults saved.' : 'ব্যাংক অ্যাডভাইস লেটারের ডিফল্ট তথ্য সংরক্ষিত হয়েছে।');
      await onRefresh();
    } catch {
      setAdviceError(isEn ? 'Server connection error.' : 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setAdviceSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Custom Payment Methods Section */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn ? 'Custom Payment Methods' : 'কাস্টম পেমেন্ট মেথড তালিকা (Payment Methods)'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Configure Bank, MFS, Cash, or custom channels (e.g., Upay, CellFin, Cheque). Methods assigned to employees can be deactivated rather than deleted.'
                : 'ব্যাংক, MFS, ক্যাশ অথবা নতুন কাস্টম মাধ্যম (যেমন: Upay, CellFin, Cheque) যোগ করুন। কর্মীদের সাথে যুক্ত মাধ্যম ডিলিট না করে নিষ্ক্রিয় করা যাবে।'}
            </p>
          </div>
          <span className="font-mono-num text-xs font-medium text-slate-500 whitespace-nowrap">
            {isEn ? `${paymentMethods.length} methods` : `মোট ${paymentMethods.length}টি মাধ্যম`}
          </span>
        </div>

        <form onSubmit={handleAddPaymentMethod} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                {isEn ? 'Name (EN) *' : 'নাম (ইংরেজি) *'}
              </label>
              <input
                type="text"
                value={pmNameEn}
                onChange={(e) => setPmNameEn(e.target.value)}
                placeholder="e.g., Upay"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                {isEn ? 'Name (BN)' : 'নাম (বাংলা)'}
              </label>
              <input
                type="text"
                value={pmNameBn}
                onChange={(e) => setPmNameBn(e.target.value)}
                placeholder="যেমন: উপায় (Upay)"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                {isEn ? 'Short Code' : 'শর্ট কোড'}
              </label>
              <input
                type="text"
                value={pmCode}
                onChange={(e) => setPmCode(e.target.value)}
                placeholder="upay"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">
                {isEn ? 'Category' : 'ধরন'}
              </label>
              <select
                value={pmCategory}
                onChange={(e) => {
                  const cat = e.target.value as PaymentMethodCategory;
                  setPmCategory(cat);
                  if (cat === 'cash') {
                    setPmReqAccount(false);
                    setPmReqBank(false);
                  } else if (cat === 'bank') {
                    setPmReqAccount(true);
                    setPmReqBank(true);
                  } else {
                    setPmReqAccount(true);
                    setPmReqBank(false);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {isEn ? opt.labelEn : opt.labelBn}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              {pmCategory !== 'cash' && (
                <>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={pmReqAccount}
                      onChange={(e) => setPmReqAccount(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                    />
                    {isEn ? 'Account/Wallet No.' : 'অ্যাকাউন্ট/ওয়ালেট নম্বর'}
                  </label>
                  {pmCategory !== 'bank' && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={pmReqBank}
                        onChange={(e) => setPmReqBank(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                      />
                      {isEn ? 'Branch & Routing' : 'শাখা ও রাউটিং'}
                    </label>
                  )}
                </>
              )}
            </div>
            <button
              type="submit"
              disabled={pmSaving}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              {pmSaving ? (isEn ? 'Adding...' : 'যোগ হচ্ছে...') : isEn ? 'Add Method' : 'যোগ করুন'}
            </button>
          </div>
        </form>

        {pmMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {pmMsg}
          </div>
        )}
        {pmError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{pmError}</span>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-2.5">{isEn ? 'Payment Method' : 'পেমেন্ট মেথড'}</th>
                <th className="px-4 py-2.5">{isEn ? 'Code' : 'কোড'}</th>
                <th className="px-4 py-2.5">{isEn ? 'Category' : 'ধরন'}</th>
                <th className="px-4 py-2.5">{isEn ? 'Required Fields' : 'প্রয়োজনীয় তথ্য'}</th>
                <th className="px-4 py-2.5 text-right">{isEn ? 'Employees' : 'কর্মী'}</th>
                <th className="px-4 py-2.5 text-center">{isEn ? 'Status' : 'অবস্থা'}</th>
                <th className="px-4 py-2.5 text-right">{isEn ? 'Actions' : 'অ্যাকশন'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paymentMethods.map((pm) => {
                const isEditing = editingPmId === pm.id;
                const catLabel = CATEGORY_OPTIONS.find((c) => c.value === pm.category);
                return (
                  <tr key={pm.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      {isEditing ? (
                        <div className="flex flex-col gap-1.5 sm:flex-row">
                          <input
                            type="text"
                            value={editPmNameEn}
                            onChange={(e) => setEditPmNameEn(e.target.value)}
                            className="rounded border border-slate-300 px-2 py-1 text-xs focus:border-teal-600 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editPmNameBn}
                            onChange={(e) => setEditPmNameBn(e.target.value)}
                            className="rounded border border-slate-300 px-2 py-1 text-xs focus:border-teal-600 focus:outline-none"
                          />
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold text-slate-900">
                            {isEn ? pm.nameEn : pm.nameBn}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {isEn ? pm.nameBn : pm.nameEn}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono-num text-xs text-slate-600">{pm.code}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">
                      {isEn ? catLabel?.labelEn : catLabel?.labelBn}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {isEditing && pm.category !== 'cash' ? (
                        <div className="flex flex-wrap gap-3">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editPmReqAccount}
                              onChange={(e) => setEditPmReqAccount(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                            />
                            {isEn ? 'Acc No.' : 'নম্বর'}
                          </label>
                          {pm.category !== 'bank' && (
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editPmReqBank}
                                onChange={(e) => setEditPmReqBank(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700"
                              />
                              {isEn ? 'Branch/Routing' : 'শাখা/রাউটিং'}
                            </label>
                          )}
                        </div>
                      ) : pm.category === 'cash' ? (
                        <span className="text-slate-400">{isEn ? 'None' : 'প্রযোজ্য নয়'}</span>
                      ) : (
                        [
                          pm.requiresAccountNumber ? (isEn ? 'Account/Wallet No.' : 'অ্যাকাউন্ট নম্বর') : '',
                          pm.requiresBankDetails ? (isEn ? 'Bank/Branch/Routing' : 'ব্যাংক/শাখা/রাউটিং') : '',
                        ]
                          .filter(Boolean)
                          .join(', ') || (isEn ? 'Optional' : 'ঐচ্ছিক')
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-xs font-semibold text-slate-700">
                      {pm.employeeCount || 0}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleTogglePmActive(pm)}
                        className={`text-xs font-semibold whitespace-nowrap ${
                          pm.isActive ? 'text-emerald-700 hover:text-emerald-800' : 'text-slate-400 hover:text-slate-600'
                        }`}
                      >
                        {pm.isActive ? (isEn ? 'Active' : 'সক্রিয়') : isEn ? 'Inactive' : 'নিষ্ক্রিয়'}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleSavePmEdit(pm)}
                            className="rounded-md bg-teal-700 p-1.5 text-white hover:bg-teal-800"
                            title={isEn ? 'Save' : 'সংরক্ষণ'}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPmId(null)}
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title={isEn ? 'Cancel' : 'বাতিল'}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPmId(pm.id);
                              setEditPmNameEn(pm.nameEn);
                              setEditPmNameBn(pm.nameBn);
                              setEditPmReqAccount(pm.requiresAccountNumber);
                              setEditPmReqBank(pm.requiresBankDetails);
                            }}
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title={isEn ? 'Edit' : 'সম্পাদনা'}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          {!pm.isSystem && (
                            <button
                              type="button"
                              onClick={() => setDeletingPm(pm)}
                              className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                              title={isEn ? 'Delete' : 'ডিলিট'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Company Payroll Bank & MFS Accounts */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                {isEn ? 'Company Payroll Bank & MFS Accounts' : 'কোম্পানির পেরোল ব্যাংক ও MFS অ্যাকাউন্ট'}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Source accounts used for salary disbursement, Bank Advice letters, and payment reference logs.'
                : 'যে অ্যাকাউন্ট থেকে কর্মীদের বেতন পাঠানো হবে তা সংরক্ষণ করুন; ব্যাংক অ্যাডভাইস লেটার ও পেমেন্ট ট্র্যাকিংয়ে এগুলো স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে।'}
            </p>
          </div>
          {!accFormOpen && (
            <button
              type="button"
              onClick={() => {
                setEditingAccId(null);
                setAccMethodId(defaultMethodId ? String(defaultMethodId) : '');
                setAccHolder(settings.factoryName || '');
                setAccDefault(companyPaymentAccounts.length === 0);
                setAccFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              {isEn ? 'Add Company Account' : 'কোম্পানি অ্যাকাউন্ট যোগ করুন'}
            </button>
          )}
        </div>

        {accFormOpen && (
          <form onSubmit={handleSaveAccount} className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                {editingAccId
                  ? isEn
                    ? 'Edit Company Payroll Account'
                    : 'কোম্পানি অ্যাকাউন্ট সম্পাদনা'
                  : isEn
                    ? 'New Company Payroll Account'
                    : 'নতুন কোম্পানি অ্যাকাউন্ট'}
              </h4>
              <button
                type="button"
                onClick={resetAccountForm}
                className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200"
              aria-label={isEn ? 'Close form' : 'ফর্ম বন্ধ করুন'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Account Label *' : 'অ্যাকাউন্ট লেবেল *'}
                </label>
                <input
                  type="text"
                  value={accLabel}
                  onChange={(e) => setAccLabel(e.target.value)}
                  placeholder={isEn ? 'e.g., Main Payroll — DBBL' : 'যেমন: মূল পেরোল — DBBL'}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Payment Method *' : 'পেমেন্ট মেথড *'}
                </label>
                <select
                  value={accMethodId}
                  onChange={(e) => setAccMethodId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  {paymentMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {isEn ? m.nameEn : m.nameBn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Bank / MFS Provider Name' : 'ব্যাংক / MFS প্রতিষ্ঠানের নাম'}
                </label>
                <input
                  type="text"
                  value={accProvider}
                  onChange={(e) => setAccProvider(e.target.value)}
                  placeholder={selectedAccMethod?.category === 'mfs' ? selectedAccMethod.nameEn : 'e.g., Dutch-Bangla Bank PLC'}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  {isEn ? 'Account Holder / Title' : 'অ্যাকাউন্টের নাম (Title)'}
                </label>
                <input
                  type="text"
                  value={accHolder}
                  onChange={(e) => setAccHolder(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              {selectedAccMethod?.category !== 'cash' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    {isEn ? 'Account / Wallet Number *' : 'অ্যাকাউন্ট / ওয়ালেট নম্বর *'}
                  </label>
                  <input
                    type="text"
                    value={accNumber}
                    onChange={(e) => setAccNumber(e.target.value)}
                    placeholder={selectedAccMethod?.category === 'mfs' ? '017XXXXXXXX' : '105.101.XXXXXXX'}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
              )}
              {(selectedAccMethod?.requiresBankDetails || selectedAccMethod?.category === 'bank') && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Branch Name' : 'শাখার নাম (Branch)'}
                    </label>
                    <input
                      type="text"
                      value={accBranch}
                      onChange={(e) => setAccBranch(e.target.value)}
                      placeholder="e.g., Ashulia / Savar Branch"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      {isEn ? 'Routing Number' : 'রাউটিং নম্বর (Routing No.)'}
                    </label>
                    <input
                      type="text"
                      value={accRouting}
                      onChange={(e) => setAccRouting(e.target.value)}
                      placeholder="9-digit routing number"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono-num text-sm focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accDefault}
                    onChange={(e) => setAccDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  {isEn ? 'Default payroll disbursement account' : 'ডিফল্ট পেরোল অ্যাকাউন্ট হিসেবে রাখুন'}
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accActive}
                    onChange={(e) => setAccActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  {isEn ? 'Active' : 'সক্রিয়'}
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetAccountForm}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {isEn ? 'Cancel' : 'বাতিল'}
                </button>
                <button
                  type="submit"
                  disabled={accSaving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {accSaving ? (isEn ? 'Saving...' : 'সংরক্ষণ হচ্ছে...') : isEn ? 'Save Account' : 'অ্যাকাউন্ট সংরক্ষণ করুন'}
                </button>
              </div>
            </div>
          </form>
        )}

        {accMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {accMsg}
          </div>
        )}
        {accError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{accError}</span>
          </div>
        )}

        {companyPaymentAccounts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-5 py-8 text-center">
            <CreditCard className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              {isEn ? 'No company payroll accounts added yet' : 'এখনো কোনো কোম্পানির পেরোল অ্যাকাউন্ট যোগ করা হয়নি'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {isEn
                ? 'Add your company bank or corporate MFS account to auto-fill Bank Advice letters and payment tracking.'
                : 'ব্যাংক অ্যাডভাইস লেটার ও পেমেন্ট ট্র্যাকিংয়ে ব্যবহার করতে কোম্পানির ব্যাংক বা কর্পোরেট MFS অ্যাকাউন্ট যোগ করুন।'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">{isEn ? 'Label & Provider' : 'লেবেল ও প্রতিষ্ঠান'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Method' : 'মাধ্যম'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Account / Wallet No.' : 'অ্যাকাউন্ট / ওয়ালেট নম্বর'}</th>
                  <th className="px-4 py-2.5">{isEn ? 'Branch / Routing' : 'শাখা / রাউটিং'}</th>
                  <th className="px-4 py-2.5 text-center">{isEn ? 'Default' : 'ডিফল্ট'}</th>
                  <th className="px-4 py-2.5 text-right">{isEn ? 'Actions' : 'অ্যাকশন'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {companyPaymentAccounts.map((acc) => {
                  const pm = paymentMethods.find((m) => m.id === acc.paymentMethodId);
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{acc.label}</div>
                        <div className="text-[11px] text-slate-500">
                          {acc.bankOrProviderName || '—'}
                          {acc.accountName ? ` · ${acc.accountName}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-700">
                        {pm ? (isEn ? pm.nameEn : pm.nameBn) : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono-num text-xs font-medium text-slate-800">
                        {acc.accountNumber || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        <div>{acc.branchName || '—'}</div>
                        {acc.routingNumber && (
                          <div className="font-mono-num text-[11px] text-slate-400">
                            RT: {acc.routingNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        {acc.isDefault ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700">
                            <Star className="h-3.5 w-3.5 fill-teal-700" />
                            {isEn ? 'Default' : 'ডিফল্ট'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultAccount(acc)}
                            className="text-xs text-slate-500 hover:text-teal-700"
                          >
                            {isEn ? 'Set default' : 'ডিফল্ট করুন'}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditAccount(acc)}
                            className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title={isEn ? 'Edit' : 'সম্পাদনা'}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingAcc(acc)}
                            className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title={isEn ? 'Delete' : 'ডিলিট'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3. Bank Advice Letter Signatories & Defaults */}
      <form
        onSubmit={handleSaveAdviceSettings}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div>
          <h3 className="text-base font-bold text-slate-900">
            {isEn ? 'Bank Advice Letter Signatories & Defaults' : 'ব্যাংক অ্যাডভাইস লেটার স্বাক্ষরকারী ও ডিফল্ট'}
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {isEn
              ? 'These names and titles appear automatically on printed/PDF Bank Advice letters.'
              : 'প্রিন্ট বা PDF ব্যাংক অ্যাডভাইস লেটারে এই স্বাক্ষরকারী নাম, পদবি ও বার্তা স্বয়ংক্রিয়ভাবে যুক্ত হবে।'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
            <div className="text-xs font-bold text-slate-700">
              {isEn ? 'Prepared By' : 'প্রস্তুতকারী (Prepared By)'}
            </div>
            <input
              type="text"
              value={preparedByName}
              onChange={(e) => setPreparedByName(e.target.value)}
              placeholder={isEn ? 'Full name (optional)' : 'পূর্ণ নাম (ঐচ্ছিক)'}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
            <input
              type="text"
              value={preparedByTitle}
              onChange={(e) => setPreparedByTitle(e.target.value)}
              placeholder={isEn ? 'Designation' : 'পদবি'}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
            <div className="text-xs font-bold text-slate-700">
              {isEn ? 'Checked By' : 'যাচাইকারী (Checked By)'}
            </div>
            <input
              type="text"
              value={checkedByName}
              onChange={(e) => setCheckedByName(e.target.value)}
              placeholder={isEn ? 'Full name (optional)' : 'পূর্ণ নাম (ঐচ্ছিক)'}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
            <input
              type="text"
              value={checkedByTitle}
              onChange={(e) => setCheckedByTitle(e.target.value)}
              placeholder={isEn ? 'Designation' : 'পদবি'}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
            <div className="text-xs font-bold text-slate-700">
              {isEn ? 'Authorized Signatory' : 'অনুমোদিত স্বাক্ষরকারী'}
            </div>
            <input
              type="text"
              value={authorizedByName}
              onChange={(e) => setAuthorizedByName(e.target.value)}
              placeholder={isEn ? 'Full name (optional)' : 'পূর্ণ নাম (ঐচ্ছিক)'}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
            <input
              type="text"
              value={authorizedByTitle}
              onChange={(e) => setAuthorizedByTitle(e.target.value)}
              placeholder={isEn ? 'Designation' : 'পদবি'}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Default Letter Subject' : 'চিঠির ডিফল্ট বিষয় (Subject)'}
            </label>
            <input
              type="text"
              value={defaultSubject}
              onChange={(e) => setDefaultSubject(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              {isEn ? 'Default Body / Footer Note' : 'ডিফল্ট অনুরোধ বার্তা / নোট'}
            </label>
            <input
              type="text"
              value={defaultFooterNote}
              onChange={(e) => setDefaultFooterNote(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {adviceMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            {adviceMsg}
          </div>
        )}
        {adviceError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{adviceError}</span>
          </div>
        )}

        <div className="flex justify-end border-t border-slate-100 pt-4">
          <button
            type="submit"
            disabled={adviceSaving}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {adviceSaving
              ? isEn
                ? 'Saving...'
                : 'সংরক্ষণ হচ্ছে...'
              : isEn
                ? 'Save Bank Advice Defaults'
                : 'ব্যাংক অ্যাডভাইস ডিফল্ট সংরক্ষণ করুন'}
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={Boolean(deletingPm)}
        title={isEn ? 'Delete Payment Method?' : 'পেমেন্ট মেথড ডিলিট করবেন?'}
        message={
          isEn
            ? `Are you sure you want to delete "${deletingPm?.nameEn}"?`
            : `আপনি কি নিশ্চিতভাবে "${deletingPm?.nameBn}" ডিলিট করতে চান?`
        }
        confirmLabel={isEn ? 'Delete' : 'ডিলিট করুন'}
        language={settings.language}
        danger
        onConfirm={confirmDeletePm}
        onCancel={() => setDeletingPm(null)}
      />
      <ConfirmDialog
        open={Boolean(deletingAcc)}
        title={isEn ? 'Delete Company Account?' : 'কোম্পানি অ্যাকাউন্ট ডিলিট করবেন?'}
        message={
          isEn
            ? `Are you sure you want to delete "${deletingAcc?.label}"?`
            : `আপনি কি নিশ্চিতভাবে "${deletingAcc?.label}" ডিলিট করতে চান?`
        }
        confirmLabel={isEn ? 'Delete' : 'ডিলিট করুন'}
        language={settings.language}
        danger
        onConfirm={confirmDeleteAccount}
        onCancel={() => setDeletingAcc(null)}
      />
    </div>
  );
}
