import { Check } from 'lucide-react'
import { A11Y_GROUPS } from '../lib/a11y'
import { useI18n } from '../context/I18n'
import { DynIcon } from './ui'

export function A11yModesPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { t } = useI18n()
  const toggle = (m: string) => onChange(value.includes(m) ? value.filter((x) => x !== m) : [...value, m])
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">{t('a11y.modes_intro')}</p>
      {A11Y_GROUPS.map((g) => (
        <fieldset key={g.key} className="card p-4">
          <legend className="sr-only">{t(`a11y.group.${g.key}`)}</legend>
          <div className="mb-3 flex items-center gap-2 font-bold" aria-hidden>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
              <DynIcon name={g.icon} className="h-5 w-5" />
            </span>
            {t(`a11y.group.${g.key}`)}
          </div>
          <div className="flex flex-wrap gap-2">
            {g.modes.map((m) => (
              <button type="button" key={m} aria-pressed={value.includes(m)} onClick={() => toggle(m)} className="chip">
                {value.includes(m) && <Check className="h-4 w-4" aria-hidden />}
                {t(`mode.${m}`)}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}
