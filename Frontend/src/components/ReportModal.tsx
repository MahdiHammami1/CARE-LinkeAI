import { useState } from 'react'
import { Paperclip } from 'lucide-react'
import { useI18n } from '../context/I18n'
import { Field, Modal, Spinner, useAction } from './ui'
import { REPORT_CATEGORIES } from '../lib/a11y'
import { backend } from '../lib/backend'
import type { Attachment } from '../lib/types'

export function ReportModal({ open, onClose, bookingId, conversationId, targetUserId, defaultCategory }: { open: boolean; onClose: () => void; bookingId?: string | null; conversationId?: string | null; targetUserId?: string | null; defaultCategory?: string }) {
  const { t } = useI18n()
  const { busy, run } = useAction()
  const [category, setCategory] = useState(defaultCategory ?? '')
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!category) return setErr(t('report.pick_category'))
    if (description.trim().length < 10) return setErr(t('report.min_desc'))
    setErr('')
    const ok = await run(async () => {
      const attachments: Attachment[] = []
      for (const f of files) attachments.push({ name: f.name, type: f.type, size: f.size, url: await backend.upload('report-attachments', `${Date.now()}-${f.name}`, f) })
      await backend.rpc('submit_report', { category, description, booking_id: bookingId ?? null, conversation_id: conversationId ?? null, target_user_id: targetUserId ?? null, attachments })
      return true
    }, t('report.sent'))
    if (ok) {
      setDescription('')
      setFiles([])
      onClose()
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('report.title')}>
      <div className="space-y-4">
        <fieldset>
          <legend className="label">{t('report.category')}</legend>
          <div className="flex flex-wrap gap-2">
            {REPORT_CATEGORIES.map((c) => (
              <button key={c} type="button" className="chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
                {t(`report.cat.${c}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <Field label={t('report.description')}>
          <textarea className="input min-h-28" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <label className="btn btn-outline w-full cursor-pointer">
          <Paperclip className="h-4 w-4" aria-hidden /> {files.length ? files.map((f) => f.name).join(', ') : t('report.attach')}
          <input type="file" multiple className="sr-only" accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
        </label>
        {bookingId && <p className="text-xs text-slate-500">{t('report.linked_booking')}</p>}
        {category === 'safety' && <p className="rounded-2xl bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-900/30 dark:text-rose-200">{t('safety.not_emergency')}</p>}
        {err && <p role="alert" className="text-sm font-medium text-rose-600">{err}</p>}
        <button className="btn btn-primary w-full py-3.5" onClick={submit} disabled={busy}>
          {busy && <Spinner />} {t('report.submit')}
        </button>
      </div>
    </Modal>
  )
}
