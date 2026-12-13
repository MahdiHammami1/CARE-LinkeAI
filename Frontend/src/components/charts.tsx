import type { ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { LucideIcon } from 'lucide-react'

/** Categorical slots in fixed order (validated reference palette); single series use brand teal. */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600']
export const BRAND = '#0d9488'
const axis = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false }

function TooltipBox({ active, payload, label, unit }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; unit?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl bg-white px-3 py-2 text-sm shadow-lg ring-1 ring-slate-200 dark:bg-navy-800 dark:ring-white/10">
      <p className="font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} aria-hidden />
          {payload.length > 1 && <span className="text-slate-500">{p.name}</span>}
          <span className="font-semibold">{p.value.toLocaleString()}{unit ? ` ${unit}` : ''}</span>
        </p>
      ))}
    </div>
  )
}

export function ChartCard({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="card p-5">
      <h3 className="mb-4 font-bold">{title}</h3>
      {children}
      {footer && <div className="mt-3 text-xs text-slate-500">{footer}</div>}
    </section>
  )
}

export function Bars({ data, x, series, unit, height = 240, layout = 'horizontal' }: { data: Record<string, unknown>[]; x: string; series: { key: string; name: string }[]; unit?: string; height?: number; layout?: 'horizontal' | 'vertical' }) {
  const vertical = layout === 'vertical'
  return (
    <div style={{ height }} role="img" aria-label={series.map((s) => s.name).join(', ')}>
      <ResponsiveContainer>
        <BarChart data={data} layout={layout} barGap={2} margin={{ top: 4, right: 8, bottom: 0, left: vertical ? 8 : -16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={vertical} horizontal={!vertical} />
          {vertical ? <><XAxis type="number" {...axis} /><YAxis type="category" dataKey={x} width={130} {...axis} /></> : <><XAxis dataKey={x} {...axis} /><YAxis {...axis} allowDecimals={false} /></>}
          <Tooltip cursor={{ fill: '#94a3b822' }} content={<TooltipBox unit={unit} />} />
          {series.length > 1 && <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={series.length > 1 ? SERIES[i] : BRAND} radius={vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function Trend({ data, x, y, name, unit, height = 240 }: { data: Record<string, unknown>[]; x: string; y: string; name: string; unit?: string; height?: number }) {
  return (
    <div style={{ height }} role="img" aria-label={name}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
          <defs>
            <linearGradient id={`g-${y}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={BRAND} stopOpacity={0.25} />
              <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" vertical={false} />
          <XAxis dataKey={x} {...axis} />
          <YAxis {...axis} allowDecimals={false} />
          <Tooltip content={<TooltipBox unit={unit} />} cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }} />
          <Area type="monotone" dataKey={y} name={name} stroke={BRAND} strokeWidth={2} fill={`url(#g-${y})`} dot={{ r: 4, strokeWidth: 2, fill: '#fff' }} activeDot={{ r: 6 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function StatTile({ icon: I, label, value, hint, tone = 'text-brand-600' }: { icon: LucideIcon; label: string; value: ReactNode; hint?: ReactNode; tone?: string }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        <I className={`h-5 w-5 ${tone}`} aria-hidden />
      </div>
      <p className="mt-2 text-3xl font-extrabold tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

/** Last N months as keys "YYYY-MM" with short labels */
export function lastMonths(n: number, locale: string) {
  const out: { key: string; label: string }[] = []
  const d = new Date()
  d.setDate(1)
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push({ key: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`, label: x.toLocaleDateString(locale, { month: 'short' }) })
  }
  return out
}
