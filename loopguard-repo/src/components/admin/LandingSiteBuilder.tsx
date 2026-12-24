import React, { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Palette,
  Quote,
  Redo2,
  RemoveFormatting,
  RotateCcw,
  Save,
  Sparkles,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
  Unlink,
  X
} from 'lucide-react';
import {
  DEFAULT_LANDING_SITE_CONFIG,
  isSafeLinkUrl,
  isSafeMediaUrl,
  LANDING_SECTION_LABELS,
  LandingSectionId,
  LandingSiteConfig,
  loadLandingSiteConfig,
  fetchPublicLandingSiteConfig,
  normalizeLandingSiteConfig,
  sanitizeLandingHtml,
  saveLandingSiteConfig
} from '../../lib/landingSiteConfig';
import HabinoLandingPage from '../HabinoLandingPage';

type BuilderTab = 'layout' | 'hero' | 'editorial' | 'catalog' | 'seo';

const EDITOR_COLOR_SWATCHES = [
  { label: 'متن پیش‌فرض', hex: '' },
  { label: 'سبزآبی هابینو', hex: '#1e877d' },
  { label: 'نارنجی مدرن', hex: '#ea580c' },
  { label: 'کهربایی', hex: '#d97706' },
  { label: 'سرمه‌ای تیره', hex: '#0f172a' },
  { label: 'خاکستری میانه', hex: '#475569' }
];

export const LandingSiteBuilder: React.FC = () => {
  const [draft, setDraft] = useState<LandingSiteConfig>(() => loadLandingSiteConfig());
  const [activeSubTab, setActiveSubTab] = useState<BuilderTab>('layout');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [heroImageError, setHeroImageError] = useState<string | null>(null);
  const heroImageFileRef = useRef<HTMLInputElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        link: {
          openOnClick: false,
          autolink: true,
          protocols: ['https', 'http', 'mailto']
        }
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph']
      }),
      TextStyle,
      Color
    ],
    content: draft.editorialHtml,
    editorProps: {
      attributes: {
        dir: 'rtl',
        class:
          'min-h-[260px] px-4 py-3 text-sm leading-7 text-[var(--habino-ink)] focus:outline-none prose prose-sm max-w-none'
      }
    },
    onUpdate: ({ editor: activeEditor }) => {
      const cleanHtml = sanitizeLandingHtml(activeEditor.getHTML());
      setDraft(prev => ({ ...prev, editorialHtml: cleanHtml }));
    }
  });

  useEffect(() => {
    let cancelled = false;
    void fetchPublicLandingSiteConfig().then(serverConfig => {
      if (!cancelled && serverConfig) {
        setDraft(serverConfig);
        if (editor && !editor.isDestroyed) {
          editor.commands.setContent(serverConfig.editorialHtml || '');
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [editor]);

  const moveSection = (index: number, direction: -1 | 1) => {
    setDraft(prev => {
      const next = [...prev.sectionOrder];
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= next.length) return prev;
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return { ...prev, sectionOrder: next };
    });
  };

  const toggleSectionVisibility = (id: LandingSectionId) => {
    setDraft(prev => ({
      ...prev,
      visibleSections: {
        ...prev.visibleSections,
        [id]: !prev.visibleSections[id]
      }
    }));
  };

  const handleApplyLink = () => {
    if (!editor) return;
    const trimmed = linkUrlInput.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      setLinkPopoverOpen(false);
      setLinkError(null);
      return;
    }
    if (!isSafeLinkUrl(trimmed)) {
      setLinkError('فقط لینک‌های امن با پیشوند https://، http://، / یا # مجاز هستند.');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
    setLinkPopoverOpen(false);
    setLinkUrlInput('');
    setLinkError(null);
  };

  const handleHeroImageUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setHeroImageError(null);

    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowed.has(file.type)) {
      setHeroImageError('فقط فایل تصویری PNG، JPG یا WebP مجاز است.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setHeroImageError('حجم تصویر نباید بیشتر از ۳ مگابایت باشد.');
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => setHeroImageError('خواندن فایل تصویر ناموفق بود.');
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      const img = new window.Image();
      img.onerror = () => setHeroImageError('تصویر انتخاب‌شده معتبر نیست.');
      img.onload = () => {
        const maxWidth = 720;
        const maxHeight = 520;
        const scale = Math.min(1, maxWidth / Math.max(img.width || maxWidth, 1), maxHeight / Math.max(img.height || maxHeight, 1));
        const w = Math.max(1, Math.round((img.width || maxWidth) * scale));
        const h = Math.max(1, Math.round((img.height || maxHeight) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setHeroImageError('مرورگر از پردازش تصویر پشتیبانی نمی‌کند.');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/webp', 0.85);
        setDraft(prev => ({ ...prev, heroImageUrl: compressed }));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const nextPayload = normalizeLandingSiteConfig({
        ...draft,
        editorialHtml: editor ? sanitizeLandingHtml(editor.getHTML()) : sanitizeLandingHtml(draft.editorialHtml)
      });
      const result = await saveLandingSiteConfig(nextPayload);
      setDraft(result.config);
      setFeedback({
        type: result.success ? (result.savedToServer ? 'success' : 'info') : 'error',
        text: result.message
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    const resetConfig = normalizeLandingSiteConfig(DEFAULT_LANDING_SITE_CONFIG);
    setDraft(resetConfig);
    if (editor && !editor.isDestroyed) {
      editor.commands.setContent(resetConfig.editorialHtml);
    }
    setConfirmResetOpen(false);
    setIsSaving(true);
    try {
      const result = await saveLandingSiteConfig(resetConfig);
      setFeedback({
        type: result.success ? (result.savedToServer ? 'success' : 'info') : 'error',
        text: result.message
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header & Primary Controls */}
      <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-[var(--habino-canvas)] text-[var(--habino-ink)]">
              <Globe className="w-5 h-5" />
            </div>
            <h2 className="text-base sm:text-lg font-black text-[var(--habino-ink)]">
              سایت‌ساز حرفه‌ای لندینگ پیج هابینو
            </h2>
          </div>
          <p className="text-xs text-[var(--habino-ink-muted)]">
            مدیریت متون، چیدمان بخش‌ها، تعرفه‌ها، سئو و ادیتور پیشرفته محتوا برای صفحه اصلی معرفی هابینو حسابداری (مخصوص بنیان‌گذار)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] hover:bg-[var(--habino-canvas)] text-[var(--habino-ink)] text-xs font-bold cursor-pointer"
          >
            <Eye className="w-4 h-4 text-[var(--habino-ink)]" />
            <span>پیش‌نمایش زنده</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] hover:bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>بازگردانی به پیش‌فرض</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--habino-accent)] hover:bg-[var(--habino-accent-hover)] text-[var(--habino-accent-contrast)] text-xs font-bold shadow-xs disabled:opacity-60 cursor-pointer"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{isSaving ? 'در حال ذخیره...' : 'ذخیره و انتشار تغییرات'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3 rounded-2xl border text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-[var(--habino-canvas)] border-[var(--habino-border)] text-[var(--habino-ink)]'
              : feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-[var(--habino-canvas)] border-[var(--habino-border)] text-[var(--habino-ink)]'
          }`}
        >
          <span className="font-medium">{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="p-1 hover:opacity-75 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {confirmResetOpen && (
        <div className="p-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <span className="font-semibold text-[var(--habino-ink)]">
            آیا تمام بخش‌های لندینگ پیج به محتوای پیش‌فرض استاندارد هابینو حسابداری بازگردانی شود؟
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] font-semibold cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmReset()}
              className="px-3 py-1.5 rounded-lg bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] font-bold cursor-pointer"
            >
              تأیید بازگردانی
            </button>
          </div>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[var(--habino-border)] pb-2">
        {([
          ['layout', 'چیدمان و نمایش بخش‌ها', LayoutGrid],
          ['hero', 'بخش اول (Hero) و متریک‌ها', Sparkles],
          ['editorial', 'ادیتور پیشرفته محتوا (TipTap)', Bold],
          ['catalog', 'امکانات و بسته‌های تعرفه', CheckCircle2],
          ['seo', 'سئو و فراخوان پایانی', Globe]
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveSubTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeSubTab === id
                ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]'
                : 'bg-[var(--habino-surface)] border border-[var(--habino-border)] text-[var(--habino-ink)] hover:bg-[var(--habino-canvas)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 1. LAYOUT & VISIBILITY */}
      {activeSubTab === 'layout' && (
        <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-[var(--habino-ink)]">ترتیب و وضعیت نمایش بخش‌های صفحه اصلی</h3>
            <p className="text-xs text-[var(--habino-ink-muted)] mt-1">
              می‌توانید بخش‌های صفحه را جابه‌جا کنید یا نمایش بخش محتوای ویژه (ادیتور) و سایر بلوک‌ها را روشن/خاموش نمایید.
            </p>
          </div>

          <div className="space-y-2">
            {draft.sectionOrder.map((sectionId, idx) => {
              const isVisible = draft.visibleSections[sectionId];
              return (
                <div
                  key={sectionId}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
                    isVisible ? 'border-[var(--habino-border)] bg-[var(--habino-surface)]' : 'border-[var(--habino-border)] bg-[var(--habino-canvas)] opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-lg bg-[var(--habino-surface-secondary)] text-[var(--habino-ink)] font-mono text-xs font-bold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <div>
                      <p className="text-xs font-bold text-[var(--habino-ink)]">{LANDING_SECTION_LABELS[sectionId]}</p>
                      <p className="text-[11px] text-[var(--habino-ink-muted)]">
                        {sectionId === 'editorial'
                          ? 'محتوای HTML پاکسازی‌شده ساخته‌شده در تب ادیتور پیشرفته'
                          : isVisible
                          ? 'در صفحه اصلی نمایش داده می‌شود'
                          : 'در صفحه اصلی مخفی است'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                      aria-label="انتقال به بالا"
                      className="p-2 rounded-lg border border-[var(--habino-border)] text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draft.sectionOrder.length - 1}
                      onClick={() => moveSection(idx, 1)}
                      aria-label="انتقال به پایین"
                      className="p-2 rounded-lg border border-[var(--habino-border)] text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSectionVisibility(sectionId)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                        isVisible
                          ? 'bg-[var(--habino-canvas)] border-[var(--habino-border)] text-[var(--habino-ink)]'
                          : 'bg-[var(--habino-surface-secondary)] border-[var(--habino-border)] text-[var(--habino-ink)]'
                      }`}
                    >
                      {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{isVisible ? 'فعال' : 'مخفی'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. HERO & METRICS */}
      {activeSubTab === 'hero' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--habino-ink)]">هویت برند و بخش معرفی اصلی (Hero)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="sm:col-span-2 text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>نام برند در نوار بالا</span>
                <input
                  value={draft.brandName}
                  onChange={e => setDraft(prev => ({ ...prev, brandName: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>نشان کوتاه برند</span>
                <input
                  maxLength={4}
                  value={draft.brandMark}
                  onChange={e => setDraft(prev => ({ ...prev, brandMark: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs text-center font-bold"
                />
              </label>
            </div>

            <label className="block text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>برچسب بالای تیتر</span>
              <input
                value={draft.heroBadge}
                onChange={e => setDraft(prev => ({ ...prev, heroBadge: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>

            <label className="block text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>تیتر اصلی (H1)</span>
              <input
                value={draft.heroTitle}
                onChange={e => setDraft(prev => ({ ...prev, heroTitle: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-bold"
              />
            </label>

            <label className="block text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>توضیح زیر تیتر</span>
              <textarea
                rows={3}
                value={draft.heroSubtitle}
                onChange={e => setDraft(prev => ({ ...prev, heroSubtitle: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs leading-relaxed"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>متن دکمه اصلی</span>
                <input
                  value={draft.heroPrimaryCta}
                  onChange={e => setDraft(prev => ({ ...prev, heroPrimaryCta: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>متن دکمه دوم</span>
                <input
                  value={draft.heroSecondaryCta}
                  onChange={e => setDraft(prev => ({ ...prev, heroSecondaryCta: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
                />
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--habino-border)]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--habino-ink)]">تصویر اختیاری بخش Hero (جایگزین کارت نمودار)</span>
                {draft.heroImageUrl && (
                  <button
                    type="button"
                    onClick={() => setDraft(prev => ({ ...prev, heroImageUrl: '' }))}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    بازگشت به ویجت نمودار پیش‌فرض
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={heroImageFileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleHeroImageUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => heroImageFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-surface)] hover:bg-[var(--habino-canvas)] text-xs font-semibold text-[var(--habino-ink)] cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[var(--habino-ink)]" />
                  <span>آپلود بنر یا اسکرین‌شات</span>
                </button>
                <input
                  type="url"
                  dir="ltr"
                  value={draft.heroImageUrl.startsWith('data:') ? '' : draft.heroImageUrl}
                  onChange={e => {
                    const nextUrl = e.target.value.trim();
                    if (!nextUrl || isSafeMediaUrl(nextUrl)) {
                      setHeroImageError(null);
                      setDraft(prev => ({ ...prev, heroImageUrl: nextUrl }));
                    } else {
                      setHeroImageError('نشانی تصویر باید با https:// یا / شروع شود.');
                    }
                  }}
                  placeholder="https://example.com/hero.webp"
                  className="flex-1 min-w-44 p-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs text-left font-mono"
                />
              </div>
              {heroImageError && <p className="text-[11px] font-semibold text-rose-600">{heroImageError}</p>}
              {draft.heroImageUrl && isSafeMediaUrl(draft.heroImageUrl) && (
                <img
                  src={draft.heroImageUrl}
                  alt="پیش‌نمایش تصویر Hero"
                  className="w-full max-h-40 object-cover rounded-xl border border-[var(--habino-border)]"
                />
              )}
            </div>
          </div>

          <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-5">
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-[var(--habino-ink)]">نکات سریع زیر دکمه‌ها</h3>
              {draft.heroHighlights.map((item, idx) => (
                <input
                  key={idx}
                  value={item}
                  onChange={e =>
                    setDraft(prev => {
                      const next = [...prev.heroHighlights];
                      next[idx] = e.target.value;
                      return { ...prev, heroHighlights: next };
                    })
                  }
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
                />
              ))}
            </div>

            <div className="space-y-3 pt-3 border-t border-[var(--habino-border)]">
              <h3 className="text-sm font-bold text-[var(--habino-ink)]">نوار ۴ شاخص عددی زیر Hero</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {draft.metrics.map((metric, idx) => (
                  <div key={idx} className="p-3 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] space-y-2">
                    <input
                      value={metric.value}
                      onChange={e =>
                        setDraft(prev => {
                          const next = [...prev.metrics];
                          next[idx] = { ...next[idx], value: e.target.value };
                          return { ...prev, metrics: next };
                        })
                      }
                      placeholder="مقدار برجسته"
                      className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs font-black"
                    />
                    <input
                      value={metric.label}
                      onChange={e =>
                        setDraft(prev => {
                          const next = [...prev.metrics];
                          next[idx] = { ...next[idx], label: e.target.value };
                          return { ...prev, metrics: next };
                        })
                      }
                      placeholder="توضیح شاخص"
                      className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. TIPTAP RICH EDITOR */}
      {activeSubTab === 'editorial' && (
        <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--habino-ink)]">ادیتور پیشرفته محتوای اختصاصی (TipTap RTL)</h3>
              <p className="text-xs text-[var(--habino-ink-muted)] mt-0.5">
                محتوای این بخش با DOMPurify ایمن‌سازی می‌شود. برای نمایش در لندینگ، وضعیت بخش را از پایین یا تب چیدمان فعال کنید.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] cursor-pointer text-xs font-bold text-[var(--habino-ink)]">
              <input
                type="checkbox"
                checked={draft.visibleSections.editorial}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    visibleSections: { ...prev.visibleSections, editorial: e.target.checked }
                  }))
                }
                className="rounded text-[var(--habino-ink)]"
              />
              <span>نمایش این بخش در صفحه لندینگ</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>برچسب بخش محتوا</span>
              <input
                value={draft.editorialBadge}
                onChange={e => setDraft(prev => ({ ...prev, editorialBadge: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>تیتر بخش محتوا</span>
              <input
                value={draft.editorialTitle}
                onChange={e => setDraft(prev => ({ ...prev, editorialTitle: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-bold"
              />
            </label>
          </div>

          {/* TipTap Toolbar */}
          {editor && (
            <div className="rounded-2xl border border-[var(--habino-border)] overflow-hidden bg-[var(--habino-surface)]">
              <div className="flex flex-wrap items-center gap-1 p-2 border-b border-[var(--habino-border)] bg-[var(--habino-canvas)]">
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBold().run()}
                  aria-label="ضخیم"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('bold') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleItalic().run()}
                  aria-label="مورب"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('italic') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleUnderline().run()}
                  aria-label="زیرخط"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('underline') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleStrike().run()}
                  aria-label="خط‌خورده"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('strike') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Strikethrough className="w-3.5 h-3.5" />
                </button>

                <span className="h-5 w-px bg-[var(--habino-border)] mx-1" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
                  aria-label="سرتیتر ۲"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('heading', { level: 2 }) ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Heading2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
                  aria-label="سرتیتر ۳"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('heading', { level: 3 }) ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Heading3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBulletList().run()}
                  aria-label="فهرست نقطه‌ای"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('bulletList') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleOrderedList().run()}
                  aria-label="فهرست شماره‌دار"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('orderedList') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleBlockquote().run()}
                  aria-label="نقل‌قول"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('blockquote') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Quote className="w-3.5 h-3.5" />
                </button>

                <span className="h-5 w-px bg-[var(--habino-border)] mx-1" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => editor.chain().focus().setTextAlign('right').run()}
                  aria-label="چینش راست"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive({ textAlign: 'right' }) ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().setTextAlign('center').run()}
                  aria-label="چینش وسط"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive({ textAlign: 'center' }) ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <AlignCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => editor.chain().focus().setTextAlign('left').run()}
                  aria-label="چینش چپ"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive({ textAlign: 'left' }) ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>

                <span className="h-5 w-px bg-[var(--habino-border)] mx-1" aria-hidden="true" />

                <div className="flex items-center gap-1 px-1" title="رنگ متن">
                  <Palette className="w-3.5 h-3.5 text-[var(--habino-ink-muted)] ml-1" />
                  {EDITOR_COLOR_SWATCHES.map(swatch => (
                    <button
                      key={swatch.label}
                      type="button"
                      title={swatch.label}
                      onClick={() => {
                        if (!swatch.hex) {
                          editor.chain().focus().unsetColor().run();
                        } else {
                          editor.chain().focus().setColor(swatch.hex).run();
                        }
                      }}
                      className="w-4 h-4 rounded-full border border-[var(--habino-border)] cursor-pointer"
                      style={{ backgroundColor: swatch.hex || '#ffffff' }}
                    />
                  ))}
                </div>

                <span className="h-5 w-px bg-[var(--habino-border)] mx-1" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => {
                    const currentHref = editor.getAttributes('link').href || '';
                    setLinkUrlInput(currentHref);
                    setLinkError(null);
                    setLinkPopoverOpen(open => !open);
                  }}
                  aria-label="افزودن لینک"
                  className={`p-2 rounded-lg text-xs cursor-pointer ${editor.isActive('link') ? 'bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)]' : 'text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)]'}`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
                {editor.isActive('link') && (
                  <button
                    type="button"
                    onClick={() => editor.chain().focus().unsetLink().run()}
                    aria-label="حذف لینک"
                    className="p-2 rounded-lg text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                  </button>
                )}

                <span className="h-5 w-px bg-[var(--habino-border)] mx-1" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
                  aria-label="پاکسازی فرمت"
                  className="p-2 rounded-lg text-xs text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] cursor-pointer"
                >
                  <RemoveFormatting className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!editor.can().undo()}
                  onClick={() => editor.chain().focus().undo().run()}
                  aria-label="بازگشت"
                  className="p-2 rounded-lg text-xs text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!editor.can().redo()}
                  onClick={() => editor.chain().focus().redo().run()}
                  aria-label="انجام مجدد"
                  className="p-2 rounded-lg text-xs text-[var(--habino-ink)] hover:bg-[var(--habino-surface-secondary)] disabled:opacity-40 cursor-pointer"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {linkPopoverOpen && (
                <div className="p-2.5 border-b border-[var(--habino-border)] bg-[var(--habino-surface-secondary)] flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="url"
                    dir="ltr"
                    value={linkUrlInput}
                    onChange={e => setLinkUrlInput(e.target.value)}
                    placeholder="https://habino.ir/..."
                    className="flex-1 min-w-52 p-1.5 px-2.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-left font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleApplyLink}
                    className="px-3 py-1.5 rounded-lg bg-[var(--habino-accent)] text-[var(--habino-accent-contrast)] font-bold cursor-pointer"
                  >
                    اعمال لینک
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLinkPopoverOpen(false);
                      setLinkError(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[var(--habino-ink)] cursor-pointer"
                  >
                    بستن
                  </button>
                  {linkError && <span className="w-full text-[11px] font-semibold text-rose-600">{linkError}</span>}
                </div>
              )}

              <EditorContent editor={editor} />
            </div>
          )}

          {/* Sanitized Preview */}
          <div className="p-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] space-y-2">
            <span className="text-[11px] font-bold text-[var(--habino-ink-muted)] block">پیش‌نمایش ایمن (Sanitized HTML):</span>
            <div
              className="prose prose-sm max-w-none text-[var(--habino-ink)] leading-7 [&_h2]:text-lg [&_h2]:font-black [&_h3]:text-base [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pr-5 [&_ol]:list-decimal [&_ol]:pr-5 [&_blockquote]:border-r-4 [&_blockquote]:border-[var(--habino-accent)] [&_blockquote]:pr-3 [&_a]:text-[var(--habino-accent)] [&_a]:underline"
              dangerouslySetInnerHTML={{ __html: sanitizeLandingHtml(draft.editorialHtml) }}
            />
          </div>
        </div>
      )}

      {/* 4. CAPABILITIES & PLANS */}
      {activeSubTab === 'catalog' && (
        <div className="space-y-5">
          <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--habino-ink)]">امکانات هسته حسابداری</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>تیتر بخش امکانات</span>
                <input
                  value={draft.capabilitiesTitle}
                  onChange={e => setDraft(prev => ({ ...prev, capabilitiesTitle: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-bold"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>زیرتیتر بخش امکانات</span>
                <input
                  value={draft.capabilitiesSubtitle}
                  onChange={e => setDraft(prev => ({ ...prev, capabilitiesSubtitle: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {draft.capabilities.map((cap, idx) => (
                <div key={idx} className="p-3.5 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-[var(--habino-ink)]">{cap.index}</span>
                    <input
                      value={cap.title}
                      onChange={e =>
                        setDraft(prev => {
                          const next = [...prev.capabilities];
                          next[idx] = { ...next[idx], title: e.target.value };
                          return { ...prev, capabilities: next };
                        })
                      }
                      className="flex-1 p-1.5 px-2.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs font-bold"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={cap.description}
                    onChange={e =>
                      setDraft(prev => {
                        const next = [...prev.capabilities];
                        next[idx] = { ...next[idx], description: e.target.value };
                        return { ...prev, capabilities: next };
                      })
                    }
                    className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs leading-relaxed"
                  />
                  <input
                    value={cap.detail}
                    onChange={e =>
                      setDraft(prev => {
                        const next = [...prev.capabilities];
                        next[idx] = { ...next[idx], detail: e.target.value };
                        return { ...prev, capabilities: next };
                      })
                    }
                    className="w-full p-1.5 px-2.5 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-[11px]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-4">
            <h3 className="text-sm font-bold text-[var(--habino-ink)]">بسته‌های اشتراک و تعرفه‌ها</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>تیتر بخش تعرفه‌ها</span>
                <input
                  value={draft.pricingTitle}
                  onChange={e => setDraft(prev => ({ ...prev, pricingTitle: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-bold"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
                <span>زیرتیتر بخش تعرفه‌ها</span>
                <input
                  value={draft.pricingSubtitle}
                  onChange={e => setDraft(prev => ({ ...prev, pricingSubtitle: e.target.value }))}
                  className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {draft.plans.map((plan, idx) => (
                <div key={idx} className="p-4 rounded-2xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      value={plan.name}
                      onChange={e =>
                        setDraft(prev => {
                          const next = [...prev.plans];
                          next[idx] = { ...next[idx], name: e.target.value };
                          return { ...prev, plans: next };
                        })
                      }
                      className="flex-1 p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs font-bold"
                    />
                    <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--habino-ink)] cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={plan.highlighted}
                        onChange={e =>
                          setDraft(prev => {
                            const next = [...prev.plans];
                            next[idx] = { ...next[idx], highlighted: e.target.checked };
                            return { ...prev, plans: next };
                          })
                        }
                        className="rounded text-[var(--habino-ink)]"
                      />
                      برجسته
                    </label>
                  </div>
                  <input
                    value={plan.price}
                    onChange={e =>
                      setDraft(prev => {
                        const next = [...prev.plans];
                        next[idx] = { ...next[idx], price: e.target.value };
                        return { ...prev, plans: next };
                      })
                    }
                    placeholder="قیمت یا عنوان تعرفه"
                    className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs font-black"
                  />
                  <input
                    value={plan.cadence}
                    onChange={e =>
                      setDraft(prev => {
                        const next = [...prev.plans];
                        next[idx] = { ...next[idx], cadence: e.target.value };
                        return { ...prev, plans: next };
                      })
                    }
                    placeholder="دوره"
                    className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs"
                  />
                  <input
                    value={plan.audience}
                    onChange={e =>
                      setDraft(prev => {
                        const next = [...prev.plans];
                        next[idx] = { ...next[idx], audience: e.target.value };
                        return { ...prev, plans: next };
                      })
                    }
                    placeholder="مخاطب هدف"
                    className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs"
                  />
                  <label className="block text-[11px] font-semibold text-[var(--habino-ink)] space-y-1">
                    <span>ویژگی‌ها (هر خط یک مورد)</span>
                    <textarea
                      rows={4}
                      value={plan.features.join('\n')}
                      onChange={e =>
                        setDraft(prev => {
                          const next = [...prev.plans];
                          next[idx] = {
                            ...next[idx],
                            features: e.target.value.split('\n').map(s => s.trim()).filter(Boolean)
                          };
                          return { ...prev, plans: next };
                        })
                      }
                      className="w-full p-2 rounded-lg border border-[var(--habino-border)] bg-[var(--habino-surface)] text-xs leading-relaxed"
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. SEO & FOOTER */}
      {activeSubTab === 'seo' && (
        <div className="bg-[var(--habino-surface)] rounded-3xl border border-[var(--habino-border)] p-5 space-y-4">
          <h3 className="text-sm font-bold text-[var(--habino-ink)]">تنظیمات سئو (SEO)، فراخوان پایانی و فوتر</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>عنوان سئو صفحه (Title)</span>
              <input
                value={draft.seoTitle}
                onChange={e => setDraft(prev => ({ ...prev, seoTitle: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>شعار کوتاه فوتر</span>
              <input
                value={draft.footerTagline}
                onChange={e => setDraft(prev => ({ ...prev, footerTagline: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>
            <label className="md:col-span-2 text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>توضیحات متا (Meta Description)</span>
              <textarea
                rows={2}
                value={draft.seoDescription}
                onChange={e => setDraft(prev => ({ ...prev, seoDescription: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>تیتر فراخوان پایانی</span>
              <input
                value={draft.securityCtaTitle}
                onChange={e => setDraft(prev => ({ ...prev, securityCtaTitle: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs font-bold"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>دکمه فراخوان پایانی</span>
              <input
                value={draft.securityCtaButton}
                onChange={e => setDraft(prev => ({ ...prev, securityCtaButton: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>
            <label className="md:col-span-2 text-xs font-semibold text-[var(--habino-ink)] space-y-1">
              <span>توضیحات فراخوان پایانی</span>
              <textarea
                rows={2}
                value={draft.securityCtaSubtitle}
                onChange={e => setDraft(prev => ({ ...prev, securityCtaSubtitle: e.target.value }))}
                className="w-full p-2.5 rounded-xl border border-[var(--habino-border)] bg-[var(--habino-canvas)] text-xs"
              />
            </label>
          </div>
        </div>
      )}

      {/* Live Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex flex-col" dir="rtl">
          <div className="bg-[var(--habino-surface)] text-[var(--habino-ink)] px-4 py-3 flex items-center justify-between border-b border-[var(--habino-border)] shrink-0">
            <div className="flex items-center gap-2 text-xs font-bold">
              <Eye className="w-4 h-4 text-[var(--habino-ink-muted)]" />
              <span>پیش‌نمایش زنده صفحه لندینگ هابینو حسابداری</span>
            </div>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--habino-surface-secondary)] hover:bg-[var(--habino-surface-secondary)] text-xs font-bold cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>بستن پیش‌نمایش</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-[var(--habino-canvas)]">
            <HabinoLandingPage
              previewConfig={draft}
              onEnterAccounting={() => setPreviewOpen(false)}
              onOpenLogin={() => setPreviewOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default LandingSiteBuilder;
