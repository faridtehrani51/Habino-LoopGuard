import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Pencil, Send, X } from 'lucide-react';
import { useAccounting } from '../lib/store';
import { getSupabaseClient } from '../lib/supabase';
import { ModalPortal } from './common/ModalPortal';

type DocumentNote = {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  mentions: string[];
  created_at: string;
};

interface DocumentNotesPanelProps {
  documentType: 'invoice' | 'accounting_entry';
  documentId: string;
  tenantId: string;
  title: string;
  onClose: () => void;
  onOpenCrm?: () => void;
}

export const DocumentNotesPanel: React.FC<DocumentNotesPanelProps> = ({
  documentType,
  documentId,
  tenantId,
  title,
  onClose,
  onOpenCrm
}) => {
  const { activeTenant, currentUser, tenantUsers, canMutateData, hasAddon } = useAccounting();
  const [notes, setNotes] = useState<DocumentNote[]>([]);
  const [body, setBody] = useState('');
  const [mentionedUserId, setMentionedUserId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const supabase = getSupabaseClient();
  const plan = activeTenant?.subscription?.plan;
  const allowedByPlan = plan === 'professional' || plan === 'enterprise';
  const canWrite = canMutateData('create').allowed;
  const isTenantMember = Boolean(
    currentUser &&
    currentUser.role !== 'super_admin' &&
    currentUser.tenantId === tenantId &&
    tenantId !== 'all'
  );
  const knownUsers = useMemo(
    () => tenantUsers.filter(user => user.tenantId === tenantId && user.id !== currentUser?.id),
    [tenantUsers, tenantId, currentUser?.id]
  );

  useEffect(() => {
    let active = true;
    const loadNotes = async () => {
      if (!isTenantMember || !allowedByPlan && !hasAddon('addon_internal_document_notes')) {
        setIsLoading(false);
        return;
      }
      const { data, error: queryError } = await supabase
        .from('document_notes')
        .select('id, author_id, author_name, body, mentions, created_at')
        .eq('tenant_id', tenantId)
        .eq('document_type', documentType)
        .eq('document_id', documentId)
        .order('created_at', { ascending: true });
      if (!active) return;
      if (queryError) {
        setError(`دریافت یادداشت‌ها ناموفق بود: ${queryError.message}`);
      } else {
        setNotes((data || []) as DocumentNote[]);
      }
      setIsLoading(false);
    };
    void loadNotes();
    return () => { active = false; };
  }, [supabase, tenantId, documentType, documentId, allowedByPlan, hasAddon, isTenantMember]);

  const saveNote = async (event: React.FormEvent) => {
    event.preventDefault();
    const content = body.trim();
    if (!content || content.length > 4000) {
      setError('یادداشت باید بین ۱ تا ۴۰۰۰ نویسه باشد.');
      return;
    }
    if (!canWrite) {
      setError('در نشست فقط‌خواندنی امکان ثبت یادداشت وجود ندارد.');
      return;
    }
    if (!supabase || !isTenantMember || !currentUser) {
      setError('فقط عضو مجاز همان مستأجر می‌تواند یادداشت ثبت کند.');
      return;
    }
    const mentionedUser = knownUsers.find(user => user.id === mentionedUserId);
    setIsSaving(true);
    setError('');
    const values = { body: content, mentions: mentionedUser ? [mentionedUser.id] : [] };
    const result = editingId
      ? await supabase
          .from('document_notes')
          .update(values)
          .eq('tenant_id', tenantId)
          .eq('document_type', documentType)
          .eq('document_id', documentId)
          .eq('id', editingId)
          .eq('author_id', currentUser.id)
          .select('id, author_id, author_name, body, mentions, created_at')
          .single()
      : await supabase
          .from('document_notes')
          .insert({
            id: crypto.randomUUID(),
            tenant_id: tenantId,
            document_type: documentType,
            document_id: documentId,
            author_id: currentUser.id,
            author_name: currentUser.fullName || currentUser.email,
            ...values
          })
          .select('id, author_id, author_name, body, mentions, created_at')
          .single();
    if (result.error) {
      setError(`${editingId ? 'ویرایش' : 'ذخیره'} یادداشت ناموفق بود: ${result.error.message}`);
      setIsSaving(false);
      return;
    }
    if (!result.data) {
      setError('پایگاه داده پس از ارسال یادداشت، رکوردی برنگرداند.');
      setIsSaving(false);
      return;
    }
    setNotes(previous => editingId
      ? previous.map(note => note.id === editingId ? result.data as DocumentNote : note)
      : [...previous, result.data as DocumentNote]);
    setBody('');
    setMentionedUserId('');
    setEditingId(null);
    setNotice(editingId ? 'یادداشت ویرایش شد.' : 'یادداشت با موفقیت ثبت شد.');
    setIsSaving(false);
  };

  if (!allowedByPlan && !hasAddon('addon_internal_document_notes')) {
    return (
      <ModalPortal onClose={onClose} className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-4">
        <section dir="rtl" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">یادداشت و پیگیری داخلی</h2>
            <button type="button" onClick={onClose} aria-label="بستن"><X className="h-4 w-4" /></button>
          </div>
          <p className="mt-4 text-sm text-slate-600">این قابلیت برای پلن‌های حرفه‌ای و سازمانی یا افزونهٔ یادداشت داخلی در دسترس است.</p>
        </section>
      </ModalPortal>
    );
  }

  if (!isTenantMember) {
    return (
      <ModalPortal onClose={onClose} className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-4">
        <section dir="rtl" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">دسترسی به یادداشت‌ها</h2>
            <button type="button" onClick={onClose} aria-label="بستن"><X className="h-4 w-4" /></button>
          </div>
          <p role="alert" className="mt-4 text-sm text-rose-700">این بخش فقط برای اعضای همان مستأجر در دسترس است.</p>
        </section>
      </ModalPortal>
    );
  }

  return (
    <ModalPortal onClose={onClose} className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 p-4">
      <section dir="rtl" aria-label="یادداشت‌های سند" className="flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 p-4">
          <div>
            <h2 className="font-bold text-slate-900">یادداشت و پیگیری داخلی</h2>
            <p className="text-xs text-slate-500">{title}</p>
          </div>
          <div className="flex items-center gap-2">
            {onOpenCrm && documentType === 'invoice' && (
              <button
                type="button"
                onClick={onOpenCrm}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                <ArrowUpRight className="h-3.5 w-3.5" /> ارجاع به CRM
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="بستن یادداشت‌ها"><X className="h-4 w-4" /></button>
          </div>
        </header>
        <div className="min-h-24 flex-1 space-y-3 overflow-y-auto p-4">
          {isLoading ? <p className="text-sm text-slate-500">در حال دریافت یادداشت‌ها…</p> : null}
          {!isLoading && notes.length === 0 ? <p className="text-sm text-slate-500">هنوز یادداشتی ثبت نشده است.</p> : null}
          {notes.map(note => (
            <article key={note.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex justify-between gap-3 text-xs">
                <strong className="text-slate-800">{note.author_name}</strong>
                <time className="text-slate-500">{new Date(note.created_at).toLocaleString('fa-IR')}</time>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{note.body}</p>
              {note.author_id === currentUser?.id && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(note.id);
                    setBody(note.body);
                    setMentionedUserId(note.mentions[0] || '');
                    setNotice('');
                    setError('');
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700"
                >
                  <Pencil className="h-3 w-3" /> ویرایش یادداشت
                </button>
              )}
            </article>
          ))}
        </div>
        {error && <p role="alert" className="mx-4 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{error}</p>}
        {notice && <p role="status" className="mx-4 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700">{notice}</p>}
        <form onSubmit={saveNote} className="space-y-2 border-t border-slate-200 p-4">
          <label htmlFor="document-note-assignee" className="text-xs font-semibold text-slate-700">ارجاع به همکار (اختیاری)</label>
          <select
            id="document-note-assignee"
            value={mentionedUserId}
            onChange={event => setMentionedUserId(event.target.value)}
            disabled={knownUsers.length === 0}
            className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm disabled:bg-slate-100"
          >
            <option value="">بدون ارجاع</option>
            {knownUsers.map(user => (
              <option key={user.id} value={user.id}>{user.fullName || user.email}</option>
            ))}
          </select>
          <label htmlFor="document-internal-note" className="text-xs font-semibold text-slate-700">{editingId ? 'ویرایش یادداشت' : 'یادداشت جدید'}</label>
          <textarea
            id="document-internal-note"
            value={body}
            onChange={event => setBody(event.target.value)}
            maxLength={4000}
            rows={3}
            placeholder="متن یادداشت داخلی را وارد کنید"
            className="w-full resize-y rounded-xl border border-slate-200 p-3 text-sm"
          />
          <div className="flex items-center justify-between gap-3">
            <button type="submit" disabled={isSaving || !canWrite || !body.trim()} className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
              <Send className="h-3.5 w-3.5" />{isSaving ? 'در حال ثبت…' : editingId ? 'ذخیره ویرایش' : 'ثبت یادداشت'}
            </button>
            {editingId && <button type="button" onClick={() => { setEditingId(null); setBody(''); setMentionedUserId(''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">انصراف از ویرایش</button>}
          </div>
        </form>
      </section>
    </ModalPortal>
  );
};
