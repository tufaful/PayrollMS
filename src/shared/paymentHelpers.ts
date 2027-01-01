import type {
  Employee,
  PaymentChannel,
  PaymentMethodCategory,
  PaymentMethodDefinition,
  ParsedPaymentInfo,
} from './payrollEngine.ts';
import {round2} from './payrollCalculations.ts';

export interface ParsedLegacyBankInfo {
  methodCode: 'bank' | 'bkash' | 'nagad' | 'rocket' | 'cash';
  bankName: string;
  accountNumber: string;
}

export function parseLegacyBankInfo(rawBankInfo: string | undefined): ParsedLegacyBankInfo {
  const raw = (rawBankInfo || '').trim();
  if (!raw || /^(cash|নগদ|হাতে\s*নগদ|cash\s*in\s*hand)$/i.test(raw)) {
    return {methodCode: 'cash', bankName: '', accountNumber: ''};
  }
  const stripLabel = (s: string) =>
    s.replace(/^(bkash|বিকাশ|nagad|নগদ|rocket|রকেট)\s*[:\-–]?\s*/i, '').trim();

  if (/bkash|বিকাশ/i.test(raw)) {
    return {
      methodCode: 'bkash',
      bankName: 'bKash',
      accountNumber: stripLabel(raw),
    };
  }
  if (/nagad/i.test(raw) || /নগদ\s*[:\-]?\s*01\d/.test(raw)) {
    return {
      methodCode: 'nagad',
      bankName: 'Nagad',
      accountNumber: stripLabel(raw),
    };
  }
  if (/rocket|রকেট/i.test(raw)) {
    return {
      methodCode: 'rocket',
      bankName: 'Rocket',
      accountNumber: stripLabel(raw),
    };
  }

  const colonIdx = raw.indexOf(':');
  if (colonIdx > 0 && colonIdx < 50) {
    return {
      methodCode: 'bank',
      bankName: raw.slice(0, colonIdx).trim(),
      accountNumber: raw.slice(colonIdx + 1).trim(),
    };
  }
  return {
    methodCode: 'bank',
    bankName: '',
    accountNumber: raw,
  };
}

export function formatStructuredBankSummary(
  emp: {
    paymentMethodId?: number | null;
    bankName?: string;
    accountNumber?: string;
    bankInfo?: string;
  },
  paymentMethods: PaymentMethodDefinition[]
): string {
  const method = emp.paymentMethodId
    ? paymentMethods.find((m) => m.id === emp.paymentMethodId)
    : undefined;
  const acc = (emp.accountNumber || '').trim();
  const bank = (emp.bankName || '').trim();

  if (!method) {
    if (acc && bank) return `${bank}: ${acc}`;
    if (acc) return acc;
    return (emp.bankInfo || '').trim();
  }
  if (method.category === 'cash') {
    return 'Cash';
  }
  if (method.category === 'bank') {
    if (bank && acc) return `${bank}: ${acc}`;
    if (acc) return `${method.nameEn}: ${acc}`;
    if (bank) return bank;
    return method.nameEn;
  }
  if (acc) {
    const providerLabel = bank || method.nameEn;
    return `${providerLabel}: ${acc}`;
  }
  return bank || method.nameEn;
}

export function maskAccountValue(value: string | undefined | null, showFull = false): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '—';
  if (showFull) return trimmed;
  if (/^(cash|নগদ|হাতে\s*নগদ|cash\s*in\s*hand)$/i.test(trimmed)) return trimmed;
  const compact = trimmed.replace(/\s+/g, '');
  if (compact.length <= 4) return trimmed;
  const tail = compact.slice(-4);
  return `•••• ${tail}`;
}

export interface ResolvedEmployeePayment {
  methodId: number | null;
  methodCode: string;
  category: PaymentMethodCategory;
  labelEn: string;
  labelBn: string;
  bankOrProvider: string;
  branchName: string;
  accountHolderName: string;
  accountNumber: string;
  routingNumber: string;
  isMfs: boolean;
  isComplete: boolean;
  summaryText: string;
}

export function resolveEmployeePaymentDisplay(
  emp: Pick<
    Employee,
    | 'name'
    | 'bankInfo'
    | 'paymentMethodId'
    | 'bankName'
    | 'branchName'
    | 'accountHolderName'
    | 'accountNumber'
    | 'routingNumber'
  >,
  paymentMethods: PaymentMethodDefinition[]
): ResolvedEmployeePayment {
  const method =
    emp.paymentMethodId != null
      ? paymentMethods.find((m) => m.id === emp.paymentMethodId)
      : undefined;

  if (method) {
    const accountNumber = (emp.accountNumber || '').trim();
    const bankOrProvider =
      (emp.bankName || '').trim() ||
      (method.category === 'mfs' ? method.nameEn : method.category === 'cash' ? 'Cash' : '');
    const branchName = (emp.branchName || '').trim();
    const routingNumber = (emp.routingNumber || '').trim();
    const accountHolderName = (emp.accountHolderName || '').trim() || emp.name || '';
    const isComplete = method.requiresAccountNumber ? Boolean(accountNumber) : true;
    return {
      methodId: method.id,
      methodCode: method.code,
      category: method.category,
      labelEn: method.nameEn,
      labelBn: method.nameBn,
      bankOrProvider,
      branchName,
      accountHolderName,
      accountNumber: method.category === 'cash' ? '' : accountNumber,
      routingNumber,
      isMfs: method.category === 'mfs',
      isComplete,
      summaryText: formatStructuredBankSummary(emp, paymentMethods),
    };
  }

  const legacy = parsePaymentChannel(emp.bankInfo);
  const parsedParts = parseLegacyBankInfo(emp.bankInfo);
  const matchedLegacyMethod = paymentMethods.find((m) => m.code === parsedParts.methodCode);
  const category: PaymentMethodCategory =
    matchedLegacyMethod?.category ||
    (legacy.channel === 'Cash' ? 'cash' : legacy.isMfs ? 'mfs' : 'bank');
  const accountNumber =
    (emp.accountNumber || '').trim() ||
    (category === 'cash' ? '' : parsedParts.accountNumber);

  return {
    methodId: matchedLegacyMethod?.id ?? null,
    methodCode: matchedLegacyMethod?.code || parsedParts.methodCode,
    category,
    labelEn: matchedLegacyMethod?.nameEn || legacy.labelEn,
    labelBn: matchedLegacyMethod?.nameBn || legacy.labelBn,
    bankOrProvider:
      (emp.bankName || '').trim() ||
      parsedParts.bankName ||
      (category === 'cash' ? 'Cash' : legacy.labelEn),
    branchName: (emp.branchName || '').trim(),
    accountHolderName: (emp.accountHolderName || '').trim() || emp.name || '',
    accountNumber,
    routingNumber: (emp.routingNumber || '').trim(),
    isMfs: category === 'mfs',
    isComplete: category === 'cash' ? true : Boolean(accountNumber),
    summaryText: (emp.bankInfo || '').trim() || (category === 'cash' ? 'Cash' : ''),
  };
}

export function numberToWordsForAdvice(amount: number, currency = 'BDT'): string {
  const num = Math.max(0, round2(Number.isFinite(amount) ? amount : 0));
  const whole = Math.floor(num);
  const frac = Math.round((num - whole) * 100);

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const r = n % 10;
    return r ? `${tens[t]} ${ones[r]}` : tens[t];
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const r = n % 100;
    const parts: string[] = [];
    if (h) parts.push(`${ones[h]} Hundred`);
    if (r) parts.push(twoDigits(r));
    return parts.join(' ');
  };

  let words = '';
  if (whole === 0) {
    words = 'Zero';
  } else if (currency.toUpperCase() === 'BDT') {
    const parts: string[] = [];
    const crore = Math.floor(whole / 10000000);
    let rem = whole % 10000000;
    const lakh = Math.floor(rem / 100000);
    rem %= 100000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;
    if (crore) parts.push(`${threeDigits(crore)} Crore`);
    if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rem) parts.push(threeDigits(rem));
    words = parts.join(' ');
  } else {
    const parts: string[] = [];
    const billion = Math.floor(whole / 1000000000);
    let rem = whole % 1000000000;
    const million = Math.floor(rem / 1000000);
    rem %= 1000000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;
    if (billion) parts.push(`${threeDigits(billion)} Billion`);
    if (million) parts.push(`${threeDigits(million)} Million`);
    if (thousand) parts.push(`${threeDigits(thousand)} Thousand`);
    if (rem) parts.push(threeDigits(rem));
    words = parts.join(' ');
  }

  const unit = currency.toUpperCase() === 'BDT' ? 'Taka' : currency.toUpperCase();
  const subUnit = currency.toUpperCase() === 'BDT' ? 'Paisa' : 'Cents';
  if (frac > 0) {
    return `${unit} ${words} and ${twoDigits(frac)} ${subUnit} Only`;
  }
  return `${unit} ${words} Only`;
}

export function parsePaymentChannel(rawBankInfo: string | undefined): ParsedPaymentInfo {
  const raw = (rawBankInfo || '').trim();
  if (!raw || /^(cash|নগদ|হাতে\s*নগদ)$/i.test(raw)) {
    return {
      channel: 'Cash',
      labelBn: 'নগদ ক্যাশ',
      labelEn: 'Cash in Hand',
      accountNumber: 'হাতে নগদ',
      accountNumberEn: 'Cash in Hand',
      isMfs: false,
    };
  }
  const stripLabel = (s: string) =>
    s.replace(/^(bkash|বিকাশ|nagad|নগদ|rocket|রকেট)\s*[:\-–]?\s*/i, '').trim() || s;

  if (/bkash|বিকাশ/i.test(raw)) {
    return {
      channel: 'bKash',
      labelBn: 'বিকাশ (bKash)',
      labelEn: 'bKash',
      accountNumber: stripLabel(raw),
      isMfs: true,
    };
  }
  if (/nagad/i.test(raw) || /নগদ\s*[:\-]?\s*01\d/.test(raw)) {
    return {
      channel: 'Nagad',
      labelBn: 'নগদ (Nagad)',
      labelEn: 'Nagad',
      accountNumber: stripLabel(raw),
      isMfs: true,
    };
  }
  if (/rocket|রকেট/i.test(raw)) {
    return {
      channel: 'Rocket',
      labelBn: 'রকেট (Rocket)',
      labelEn: 'Rocket',
      accountNumber: stripLabel(raw),
      isMfs: true,
    };
  }
  return {
    channel: 'Bank',
    labelBn: 'ব্যাংক ট্রান্সফার',
    labelEn: 'Bank Transfer',
    accountNumber: raw,
    isMfs: false,
  };
}
