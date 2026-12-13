import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useI18n } from '../context/I18n'

export interface Col<T> {
  key: string
  label: string
  render: (row: T) => ReactNode
  className?: string
}

export function DataTable<T>({ rows, cols, rowKey, onRow, empty }: { rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; onRow?: (r: T) => void; empty?: string }) {
  const { t } = useI18n()
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-start text-xs uppercase tracking-wide text-slate-500 dark:border-white/10">
            {cols.map((c) => <th key={c.key} scope="col" className={`px-4 py-3 text-start font-semibold ${c.className ?? ''}`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={cols.length} className="px-4 py-10 text-center text-slate-500">{empty ?? t('search.no_results')}</td></tr>}
          {rows.map((r) => (
            <tr key={rowKey(r)} className={`border-b border-slate-100 last:border-0 dark:border-white/5 ${onRow ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5' : ''}`} onClick={onRow ? () => onRow(r) : undefined} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => e.key === 'Enter' && onRow(r) : undefined}>
              {cols.map((c) => <td key={c.key} className={`px-4 py-3 align-middle ${c.className ?? ''}`}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Toolbar({ q, setQ, children, placeholder }: { q: string; setQ: (s: string) => void; children?: ReactNode; placeholder?: string }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex min-w-60 flex-1 items-center gap-2 rounded-2xl bg-white px-3 shadow-sm ring-1 ring-slate-200 dark:bg-navy-800 dark:ring-white/10" role="search">
        <Search className="h-4 w-4 text-slate-400" aria-hidden />
        <input aria-label={placeholder ?? t('common.search')} className="min-h-11 flex-1 bg-transparent outline-none" placeholder={placeholder ?? t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {children}
    </div>
  )
}

export function AdminHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold">{title}</h1>
        {sub && <p className="text-slate-500">{sub}</p>}
      </div>
      {actions}
    </header>
  )
}

export function AccountBadge({ status }: { status: string }) {
  const { t } = useI18n()
  return <span className={`badge ${status === 'active' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200' : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'}`}>{t(`account.${status}`)}</span>
}
