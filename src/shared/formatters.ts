import type {AppLanguage, AttendanceStatus} from './payrollEngine.ts';

export const BENGALI_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

export const ENGLISH_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const BENGALI_WEEKDAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

export const BENGALI_WEEKDAYS_SHORT = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

export const ENGLISH_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const ENGLISH_WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface CurrencyConfig {
  code: string;
  symbol: string;
  labelEn: string;
  labelBn: string;
  unitEn: string;
  subUnitEn: string;
  unitBn: string;
  subUnitBn: string;
  useSouthAsianScale: boolean;
}

export const CURRENCY_OPTIONS: CurrencyConfig[] = [
  {
    code: 'BDT',
    symbol: '৳',
    labelEn: 'BDT (৳ — Bangladeshi Taka)',
    labelBn: 'BDT (৳ বাংলাদেশি টাকা)',
    unitEn: 'Taka',
    subUnitEn: 'Paisa',
    unitBn: 'টাকা',
    subUnitBn: 'পয়সা',
    useSouthAsianScale: true,
  },
  {
    code: 'USD',
    symbol: '$',
    labelEn: 'USD ($ — US Dollar)',
    labelBn: 'USD ($ মার্কিন ডলার)',
    unitEn: 'Dollars',
    subUnitEn: 'Cents',
    unitBn: 'ডলার',
    subUnitBn: 'সেন্ট',
    useSouthAsianScale: false,
  },
  {
    code: 'EUR',
    symbol: '€',
    labelEn: 'EUR (€ — Euro)',
    labelBn: 'EUR (€ ইউরো)',
    unitEn: 'Euros',
    subUnitEn: 'Cents',
    unitBn: 'ইউরো',
    subUnitBn: 'সেন্ট',
    useSouthAsianScale: false,
  },
  {
    code: 'GBP',
    symbol: '£',
    labelEn: 'GBP (£ — British Pound)',
    labelBn: 'GBP (£ ব্রিটিশ পাউন্ড)',
    unitEn: 'Pounds',
    subUnitEn: 'Pence',
    unitBn: 'পাউন্ড',
    subUnitBn: 'পেন্স',
    useSouthAsianScale: false,
  },
  {
    code: 'INR',
    symbol: '₹',
    labelEn: 'INR (₹ — Indian Rupee)',
    labelBn: 'INR (₹ ভারতীয় রুপি)',
    unitEn: 'Rupees',
    subUnitEn: 'Paise',
    unitBn: 'রুপি',
    subUnitBn: 'পয়সা',
    useSouthAsianScale: true,
  },
  {
    code: 'AED',
    symbol: 'AED',
    labelEn: 'AED (UAE Dirham)',
    labelBn: 'AED (দিরহাম)',
    unitEn: 'Dirhams',
    subUnitEn: 'Fils',
    unitBn: 'দিরহাম',
    subUnitBn: 'ফিলস',
    useSouthAsianScale: false,
  },
  {
    code: 'SAR',
    symbol: 'SAR',
    labelEn: 'SAR (Saudi Riyal)',
    labelBn: 'SAR (সৌদি রিয়াল)',
    unitEn: 'Riyals',
    subUnitEn: 'Halalas',
    unitBn: 'রিয়াল',
    subUnitBn: 'হালালা',
    useSouthAsianScale: false,
  },
  {
    code: 'MYR',
    symbol: 'RM',
    labelEn: 'MYR (RM — Malaysian Ringgit)',
    labelBn: 'MYR (RM মালয়েশিয়ান রিঙ্গিত)',
    unitEn: 'Ringgit',
    subUnitEn: 'Sen',
    unitBn: 'রিঙ্গিত',
    subUnitBn: 'সেন',
    useSouthAsianScale: false,
  },
  {
    code: 'SGD',
    symbol: 'S$',
    labelEn: 'SGD (S$ — Singapore Dollar)',
    labelBn: 'SGD (S$ সিঙ্গাপুর ডলার)',
    unitEn: 'Singapore Dollars',
    subUnitEn: 'Cents',
    unitBn: 'সিঙ্গাপুর ডলার',
    subUnitBn: 'সেন্ট',
    useSouthAsianScale: false,
  },
];

const CURRENCY_BY_CODE = new Map<string, CurrencyConfig>(
  CURRENCY_OPTIONS.map((c) => [c.code.toUpperCase(), c])
);

let activeCustomCurrencySymbol = '';

export function setActiveCustomCurrencySymbol(symbol?: string): void {
  activeCustomCurrencySymbol = (symbol || '').trim();
}

export function getCurrencyInfo(currency = 'BDT', customSymbol?: string): CurrencyConfig {
  const code = (currency || 'BDT').trim().toUpperCase() || 'BDT';
  const effectiveCustom = (customSymbol ?? activeCustomCurrencySymbol).trim();
  const preset = CURRENCY_BY_CODE.get(code);
  if (preset) {
    return effectiveCustom ? {...preset, symbol: effectiveCustom} : preset;
  }
  const sym = effectiveCustom || code;
  return {
    code,
    symbol: sym,
    labelEn: `${code} (${sym})`,
    labelBn: `${code} (${sym})`,
    unitEn: code,
    subUnitEn: 'Cents',
    unitBn: code,
    subUnitBn: 'সেন্ট',
    useSouthAsianScale: false,
  };
}

export function getCurrencySymbol(currency = 'BDT', customSymbol?: string): string {
  return getCurrencyInfo(currency, customSymbol).symbol;
}

export const ATTENDANCE_STATUS_INFO: Record<
  AttendanceStatus,
  {
    code: AttendanceStatus;
    bn: string;
    en: string;
    shortBn: string;
    shortEn: string;
    colorClass: string;
    badgeBg: string;
  }
> = {
  P: {
    code: 'P',
    bn: 'উপস্থিত (P)',
    en: 'Present (P)',
    shortBn: 'উপস্থিত',
    shortEn: 'Present',
    colorClass: 'text-emerald-700',
    badgeBg: 'bg-emerald-50 border-emerald-200 text-emerald-800',
  },
  A: {
    code: 'A',
    bn: 'অনুপস্থিত (A)',
    en: 'Absent (A)',
    shortBn: 'অনুপস্থিত',
    shortEn: 'Absent',
    colorClass: 'text-rose-700',
    badgeBg: 'bg-rose-50 border-rose-200 text-rose-800',
  },
  H: {
    code: 'H',
    bn: 'অর্ধদিবস (H)',
    en: 'Half Day (H)',
    shortBn: 'অর্ধদিবস',
    shortEn: 'Half Day',
    colorClass: 'text-amber-700',
    badgeBg: 'bg-amber-50 border-amber-200 text-amber-800',
  },
  W: {
    code: 'W',
    bn: 'সাপ্তাহিক ছুটি (W)',
    en: 'Weekly Holiday (W)',
    shortBn: 'সাপ্তাহিক ছুটি',
    shortEn: 'Weekly Off',
    colorClass: 'text-sky-700',
    badgeBg: 'bg-sky-50 border-sky-200 text-sky-800',
  },
  L: {
    code: 'L',
    bn: 'সবেতন ছুটি (L)',
    en: 'Paid Leave (L)',
    shortBn: 'সবেতন ছুটি',
    shortEn: 'Paid Leave',
    colorClass: 'text-indigo-700',
    badgeBg: 'bg-indigo-50 border-indigo-200 text-indigo-800',
  },
  G: {
    code: 'G',
    bn: 'সরকারি ছুটি (G)',
    en: 'Public Holiday (G)',
    shortBn: 'সরকারি ছুটি',
    shortEn: 'Public Holiday',
    colorClass: 'text-violet-700',
    badgeBg: 'bg-violet-50 border-violet-200 text-violet-800',
  },
};

export const DEPARTMENT_OPTIONS = [
  'Sewing',
  'Cutting',
  'Finishing',
  'Quality',
  'Iron',
  'Packing',
  'Store',
  'Maintenance',
  'Admin & Compliance',
];

export const DESIGNATION_OPTIONS = [
  'Helper',
  'Junior Operator',
  'Operator',
  'Senior Operator',
  'Cutting Master',
  'Quality Inspector',
  'Iron Man',
  'Folder / Packer',
  'Supervisor',
  'Line Chief',
  'Floor In-Charge',
  'Junior Officer',
  'Officer',
  'Senior Officer',
  'Assistant Manager',
  'Manager',
];

export function formatMonthLabel(year: number, month: number, lang: AppLanguage = 'bn'): string {
  const mName = lang === 'bn' ? BENGALI_MONTHS[month - 1] : ENGLISH_MONTHS[month - 1];
  return `${mName} ${year}`;
}

export function formatBDT(amount: number, currency = 'BDT', customSymbol?: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const symbol = getCurrencySymbol(currency, customSymbol);
  return `${symbol} ${formatted}`;
}

export function formatNum(val: number, decimals = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export const SHIFT_COLOR_STYLES: Record<
  'teal' | 'sky' | 'indigo' | 'amber' | 'violet' | 'rose' | 'slate',
  {labelBn: string; labelEn: string; cellClass: string; swatchClass: string}
> = {
  teal: {
    labelBn: 'টিল (সবুজ)',
    labelEn: 'Teal (Green)',
    cellClass: 'bg-teal-50 border-teal-200 text-teal-800',
    swatchClass: 'bg-teal-600',
  },
  sky: {
    labelBn: 'নীল',
    labelEn: 'Sky Blue',
    cellClass: 'bg-sky-50 border-sky-200 text-sky-800',
    swatchClass: 'bg-sky-600',
  },
  indigo: {
    labelBn: 'ইন্ডিগো (রাত)',
    labelEn: 'Indigo (Night)',
    cellClass: 'bg-indigo-50 border-indigo-200 text-indigo-900',
    swatchClass: 'bg-indigo-600',
  },
  amber: {
    labelBn: 'কমলা/হলুদ',
    labelEn: 'Amber / Yellow',
    cellClass: 'bg-amber-50 border-amber-200 text-amber-800',
    swatchClass: 'bg-amber-500',
  },
  violet: {
    labelBn: 'বেগুনি',
    labelEn: 'Violet',
    cellClass: 'bg-violet-50 border-violet-200 text-violet-800',
    swatchClass: 'bg-violet-600',
  },
  rose: {
    labelBn: 'গোলাপি',
    labelEn: 'Rose',
    cellClass: 'bg-rose-50 border-rose-200 text-rose-800',
    swatchClass: 'bg-rose-600',
  },
  slate: {
    labelBn: 'স্লেট (ধূসর)',
    labelEn: 'Slate (Gray)',
    cellClass: 'bg-slate-100 border-slate-300 text-slate-800',
    swatchClass: 'bg-slate-600',
  },
};

export function formatShiftTime12h(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return hhmm || '—';
  const h24 = Number(m[1]);
  const min = m[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${min} ${period}`;
}

export function formatTimeDisplay12h(hhmm: string | undefined | null): string {
  if (!hhmm || !hhmm.trim()) return '—';
  return formatShiftTime12h(hhmm.trim());
}

export function formatLateMinutes(
  minutes: number | undefined | null,
  lang: AppLanguage = 'bn'
): string {
  const safe = Math.max(0, Math.round(Number(minutes) || 0));
  if (safe <= 0) return '—';
  return lang === 'en' ? `${safe} min` : `${safe} মি.`;
}

export function formatWorkedMinutes(
  minutes: number | undefined | null,
  lang: AppLanguage = 'bn'
): string {
  const safe = Math.max(0, Math.round(Number(minutes) || 0));
  if (safe <= 0) return '—';
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (lang === 'en') {
    return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  }
  return mins > 0 ? `${hrs}ঘ ${mins}মি.` : `${hrs}ঘ`;
}

export function formatHours(hours: number): string {
  const safe = Number.isFinite(hours) ? hours : 0;
  return safe % 1 === 0 ? `${safe}` : safe.toFixed(2);
}

export function calculateShiftDurationHours(
  startTime: string,
  endTime: string,
  breakMinutes = 0,
  lang: AppLanguage = 'bn'
): {
  totalMinutes: number;
  netMinutes: number;
  netHoursDecimal: number;
  formattedDuration: string;
} {
  const parseM = (t: string) => {
    const parts = (t || '').split(':').map((x) => Number(x));
    const h = Number.isFinite(parts[0]) ? parts[0] : 0;
    const m = Number.isFinite(parts[1]) ? parts[1] : 0;
    return h * 60 + m;
  };
  const startM = parseM(startTime);
  let endM = parseM(endTime);
  if (endM <= startM) {
    endM += 24 * 60; // overnight shift
  }
  const totalMinutes = Math.max(0, endM - startM);
  const netMinutes = Math.max(0, totalMinutes - (Number(breakMinutes) || 0));
  const netHoursDecimal = Math.round((netMinutes / 60) * 100) / 100;
  const hours = Math.floor(netMinutes / 60);
  const mins = netMinutes % 60;
  const formattedDuration =
    lang === 'en'
      ? mins > 0
        ? `${hours} hrs ${mins} min`
        : `${hours} hrs`
      : mins > 0
        ? `${hours} ঘণ্টা ${mins} মি.`
        : `${hours} ঘণ্টা`;
  return {
    totalMinutes,
    netMinutes,
    netHoursDecimal,
    formattedDuration,
  };
}

const BN_NUM_0_TO_99 = [
  'শূন্য',
  'এক',
  'দুই',
  'তিন',
  'চার',
  'পাঁচ',
  'ছয়',
  'সাত',
  'আট',
  'নয়',
  'দশ',
  'এগারো',
  'বারো',
  'তেরো',
  'চৌদ্দ',
  'পনেরো',
  'ষোলো',
  'সতেরো',
  'আঠারো',
  'উনিশ',
  'বিশ',
  'একুশ',
  'বাইশ',
  'তেইশ',
  'চব্বিশ',
  'পঁচিশ',
  'ছাব্বিশ',
  'সাতাশ',
  'আটাশ',
  'ঊনত্রিশ',
  'ত্রিশ',
  'একত্রিশ',
  'বত্রিশ',
  'তেত্রিশ',
  'চৌত্রিশ',
  'পঁয়ত্রিশ',
  'ছত্রিশ',
  'সাঁইত্রিশ',
  'আটত্রিশ',
  'ঊনচল্লিশ',
  'চল্লিশ',
  'একচল্লিশ',
  'বিয়াল্লিশ',
  'তেতাল্লিশ',
  'চুয়াল্লিশ',
  'পঁয়তাল্লিশ',
  'ছেচল্লিশ',
  'সাতচল্লিশ',
  'আটচল্লিশ',
  'ঊনপঞ্চাশ',
  'পঞ্চাশ',
  'একান্ন',
  'বাহান্ন',
  'তিপ্পান্ন',
  'চুয়ান্ন',
  'পঞ্চান্ন',
  'ছাপ্পান্ন',
  'সাতান্ন',
  'আটান্ন',
  'ঊনষাট',
  'ষাট',
  'একষট্টি',
  'বাষট্টি',
  'তেষট্টি',
  'চৌষট্টি',
  'পঁয়ষট্টি',
  'ছেষট্টি',
  'সাতষট্টি',
  'আটষট্টি',
  'ঊনসত্তর',
  'সত্তর',
  'একাত্তর',
  'বাহাত্তর',
  'তিয়াত্তর',
  'চুয়াত্তর',
  'পঁচাত্তর',
  'ছিয়াত্তর',
  'সাতাত্তর',
  'আটাত্তর',
  'ঊনআশি',
  'আশি',
  'একাশি',
  'বিরাশি',
  'তিরাশি',
  'চুরাশি',
  'পঁচাশি',
  'ছিয়াশি',
  'সাতাশি',
  'আটাশি',
  'ঊননব্বই',
  'নব্বই',
  'একানব্বই',
  'বিরানব্বই',
  'তিরানব্বই',
  'চুরানব্বই',
  'পঁচানব্বই',
  'ছিয়ানব্বই',
  'সাতানব্বই',
  'আটানব্বই',
  'নিরানব্বই',
];

const EN_ONES_1_TO_19 = [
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

const EN_TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function intToBengaliWords(n: number): string {
  if (n === 0) return BN_NUM_0_TO_99[0];
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  if (crore > 0) {
    parts.push(`${intToBengaliWords(crore)} কোটি`);
  }
  const lakh = Math.floor((n % 10000000) / 100000);
  if (lakh > 0) {
    parts.push(`${BN_NUM_0_TO_99[lakh]} লক্ষ`);
  }
  const thousand = Math.floor((n % 100000) / 1000);
  if (thousand > 0) {
    parts.push(`${BN_NUM_0_TO_99[thousand]} হাজার`);
  }
  const hundred = Math.floor((n % 1000) / 100);
  if (hundred > 0) {
    parts.push(`${BN_NUM_0_TO_99[hundred]} শত`);
  }
  const rest = n % 100;
  if (rest > 0) {
    parts.push(BN_NUM_0_TO_99[rest]);
  }
  return parts.join(' ');
}

function twoDigitToEnglish(n: number): string {
  if (n < 20) return EN_ONES_1_TO_19[n];
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one > 0 ? `${EN_TENS[ten]} ${EN_ONES_1_TO_19[one]}` : EN_TENS[ten];
}

function threeDigitToEnglish(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundred > 0) parts.push(`${EN_ONES_1_TO_19[hundred]} Hundred`);
  if (rest > 0) parts.push(twoDigitToEnglish(rest));
  return parts.join(' ');
}

function intToEnglishWords(n: number, useSouthAsianScale = true): string {
  if (n === 0) return 'Zero';
  if (!useSouthAsianScale) {
    const parts: string[] = [];
    const billion = Math.floor(n / 1000000000);
    if (billion > 0) parts.push(`${intToEnglishWords(billion, false)} Billion`);
    const million = Math.floor((n % 1000000000) / 1000000);
    if (million > 0) parts.push(`${threeDigitToEnglish(million)} Million`);
    const thousand = Math.floor((n % 1000000) / 1000);
    if (thousand > 0) parts.push(`${threeDigitToEnglish(thousand)} Thousand`);
    const rest = n % 1000;
    if (rest > 0) parts.push(threeDigitToEnglish(rest));
    return parts.join(' ');
  }

  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  if (crore > 0) {
    parts.push(`${intToEnglishWords(crore, true)} Crore`);
  }
  const lakh = Math.floor((n % 10000000) / 100000);
  if (lakh > 0) {
    parts.push(`${twoDigitToEnglish(lakh)} Lakh`);
  }
  const thousand = Math.floor((n % 100000) / 1000);
  if (thousand > 0) {
    parts.push(`${twoDigitToEnglish(thousand)} Thousand`);
  }
  const hundred = Math.floor((n % 1000) / 100);
  if (hundred > 0) {
    parts.push(`${EN_ONES_1_TO_19[hundred]} Hundred`);
  }
  const rest = n % 100;
  if (rest > 0) {
    parts.push(twoDigitToEnglish(rest));
  }
  return parts.join(' ');
}

export function formatAmountInWords(
  amount: number,
  currency = 'BDT',
  lang: AppLanguage = 'bn'
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isNegative = safe < 0;
  const absRounded = Math.round(Math.abs(safe) * 100);
  const whole = Math.floor(absRounded / 100);
  const paisa = absRounded % 100;
  const info = getCurrencyInfo(currency);

  if (lang === 'en') {
    const mainWords = `${intToEnglishWords(whole, info.useSouthAsianScale)} ${info.unitEn}`;
    const paisaWords = paisa > 0 ? ` and ${twoDigitToEnglish(paisa)} ${info.subUnitEn}` : '';
    const prefix = isNegative ? 'Minus ' : '';
    return `${prefix}${mainWords}${paisaWords} Only`;
  }

  const mainWords = `${intToBengaliWords(whole)} ${info.unitBn}`;
  const paisaWords = paisa > 0 ? ` ${BN_NUM_0_TO_99[paisa]} ${info.subUnitBn}` : '';
  const prefix = isNegative ? 'ঋণাত্মক ' : '';
  return `${prefix}${mainWords}${paisaWords} মাত্র`;
}
