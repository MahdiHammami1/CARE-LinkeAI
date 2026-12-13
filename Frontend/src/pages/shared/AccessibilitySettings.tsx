import { useEffect, useState } from 'react'
import { useI18n } from '../../context/I18n'
import { useAuth } from '../../context/Auth'
import { usePrefs } from '../../context/Prefs'
import { Field, PageHeader, Spinner, Toggle, useAction } from '../../components/ui'
import { A11yModesPicker } from '../../components/A11yModesPicker'
import { COMM_METHODS } from '../../lib/a11y'

export default function AccessibilitySettings() {
  const { t } = useI18n()
  const { profile } = useAuth()
  const { prefs, modes, savePrefs } = usePrefs()
  const { busy, run } = useAction()
  const [draft, setDraft] = useState({ modes, notes: prefs?.notes ?? '', share: prefs?.share_with_nurse ?? true, comm: prefs?.preferred_communication ?? 'text' })
  useEffect(() => {
    setDraft({ modes, notes: prefs?.notes ?? '', share: prefs?.share_with_nurse ?? true, comm: prefs?.preferred_communication ?? 'text' })
  }, [prefs]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <PageHeader title={t('a11y.settings_title')} back />
      <div className="space-y-4 px-4 pb-6">
        <A11yModesPicker value={draft.modes} onChange={(m) => setDraft({ ...draft, modes: m })} />
        <div className="card space-y-4 p-5">
          <Field label={t('book.comm_method')}>
            <select className="input" value={draft.comm} onChange={(e) => setDraft({ ...draft, comm: e.target.value })}>
              {COMM_METHODS.map((c) => <option key={c} value={c}>{t(`comm.${c}`)}</option>)}
            </select>
          </Field>
          {profile?.role === 'patient' && (
            <>
              <Field label={t('a11y.notes')} hint={t('a11y.notes_hint')}>
                <textarea className="input min-h-24" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              </Field>
              <Toggle checked={draft.share} onChange={(b) => setDraft({ ...draft, share: b })} label={t('a11y.share_title')} description={t('a11y.share_consent')} />
            </>
          )}
        </div>
        <button className="btn btn-primary w-full py-3.5" disabled={busy} onClick={() => run(() => savePrefs({ modes: draft.modes, notes: draft.notes, share_with_nurse: draft.share, preferred_communication: draft.comm }), t('common.saved'))}>
          {busy && <Spinner />} {t('common.save')}
        </button>
        <p className="text-center text-xs text-slate-500">{t('a11y.no_diagnosis')}</p>
      </div>
    </div>
  )
}
