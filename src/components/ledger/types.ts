export type LedgerViewId =
  | 'overview'
  | 'manual'
  | 'journal'
  | 'ledger'
  | 'tafsili'
  | 'trial'
  | 'contacts'
  | 'chart'
  | 'closing'
  | 'ocr'
  | 'verification';

export const LEDGER_VIEW_LABELS_FA: Record<LedgerViewId, string> = {
  overview: 'داشبورد و میانبرهای مالی',
  manual: 'صدور سند حسابداری دستی',
  journal: 'دفتر روزنامه ترتیبی',
  ledger: 'دفتر کل حساب‌ها',
  tafsili: 'تفصیلی شناور',
  trial: 'تراز آزمایشی (۲، ۴، ۶ ستونی)',
  contacts: 'مرور طرف‌های حساب',
  chart: 'سرفصل‌های سه‌سطحی (کدینگ حساب‌ها)',
  closing: 'بستن حساب‌ها و سال مالی',
  ocr: 'اتوماسیون و OCR اسناد',
  verification: 'آزمون خودکار تراز و دفتر کل'
};
