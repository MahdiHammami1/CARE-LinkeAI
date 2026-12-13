import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { List, Map as MapIcon, RotateCcw, Search, SlidersHorizontal } from 'lucide-react'
import { useI18n } from '../../context/I18n'
import { PageHeader, Modal, Empty, ErrorState, Skeleton, Toggle } from '../../components/ui'
import { NurseCard } from '../../components/NurseCard'
import { MapView } from '../../components/MapView'
import { usePatientMatching } from '../../lib/usePatientMatching'
import { isAvailableAt } from '../../lib/api'
import { LANGUAGES, NURSE_SKILLS } from '../../lib/a11y'

interface Filters {
  radius: number
  availableNow: boolean
  date: string
  minRating: number
  maxPrice: number
  minYears: number
  gender: '' | 'female' | 'male'
  skills: string[]
  signLanguage: boolean
  languages: string[]
}
const DEFAULT: Filters = { radius: 30, availableNow: false, date: '', minRating: 0, maxPrice: 200, minYears: 0, gender: '', skills: [], signLanguage: false, languages: [] }
type Sort = 'compat' | 'distance' | 'rating' | 'price'

export default function SearchPage() {
  const { t, svc } = useI18n()
  const [params, setParams] = useSearchParams()
  const nav = useNavigate()
  const service = params.get('service') ?? ''
  const view = params.get('view') === 'map' ? 'map' : 'list'
  const [q, setQ] = useState(params.get('q') ?? '')
  const [filters, setFilters] = useState<Filters>(DEFAULT)
  const [draft, setDraft] = useState<Filters>(DEFAULT)
  const [open, setOpen] = useState(false)
  const [sort, setSort] = useState<Sort>('compat')
  const { data, loading, error, reload, origin } = usePatientMatching(service || undefined)

  const results = useMemo(() => {
    if (!data) return []
    const ql = q.trim().toLowerCase()
    // a nurse without a personal price (e.g. newly registered) charges the service's average price, like the server-side estimate
    const priceFor = (n: (typeof data.nurses)[number], s: string) => n.nurse.prices?.[s] ?? data.services.find((x) => x.id === s)?.avg_price ?? 0
    const lowest = (n: (typeof data.nurses)[number]) => (n.specialties.length ? Math.min(...n.specialties.map((s) => priceFor(n, s))) : 0)
    const priceOf = (n: (typeof data.nurses)[number]) => (service ? priceFor(n, service) : lowest(n))
    const out = data.nurses.filter((n) => {
      const price = priceOf(n)
      return (
        (!ql || n.profile.full_name.toLowerCase().includes(ql)) &&
        (!service || n.specialties.includes(service)) &&
        (n.distanceKm ?? 0) <= filters.radius &&
        (!filters.availableNow || n.availableNow) &&
        (!filters.date || isAvailableAt(n.availability, new Date(filters.date))) &&
        n.nurse.rating_avg >= filters.minRating &&
        price <= filters.maxPrice &&
        n.nurse.years_experience >= filters.minYears &&
        (!filters.gender || n.nurse.gender === filters.gender) &&
        filters.skills.every((s) => n.nurse.accessibility_skills.includes(s)) &&
        (!filters.signLanguage || n.nurse.sign_language) &&
        filters.languages.every((l) => n.nurse.languages.includes(l))
      )
    })
    return [...out].sort((a, b) =>
      sort === 'distance' ? (a.distanceKm ?? 0) - (b.distanceKm ?? 0)
      : sort === 'rating' ? b.nurse.rating_avg - a.nurse.rating_avg
      : sort === 'price' ? priceOf(a) - priceOf(b)
      : Number(b.match?.eligible) - Number(a.match?.eligible) || (b.match?.score ?? 0) - (a.match?.score ?? 0),
    )
  }, [data, q, service, filters, sort])

  const activeCount = Object.entries(filters).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(DEFAULT[k as keyof Filters])).length
  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }
  const toggleIn = (arr: string[], v: string) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  return (
    <div>
      <PageHeader
        title={t('search.title')}
        actions={
          <div className="flex rounded-2xl bg-white p-1 shadow-sm dark:bg-navy-800" role="group" aria-label={t('search.view')}>
            <button aria-pressed={view === 'list'} aria-label={t('search.list')} onClick={() => setParam('view', '')} className={`grid h-10 w-10 place-items-center rounded-xl ${view === 'list' ? 'bg-brand-600 text-white' : ''}`}>
              <List className="h-5 w-5" aria-hidden />
            </button>
            <button aria-pressed={view === 'map'} aria-label={t('search.map')} onClick={() => setParam('view', 'map')} className={`grid h-10 w-10 place-items-center rounded-xl ${view === 'map' ? 'bg-brand-600 text-white' : ''}`}>
              <MapIcon className="h-5 w-5" aria-hidden />
            </button>
          </div>
        }
      />
      <div className="space-y-3 px-4">
        <div className="flex gap-2">
          <div role="search" className="flex flex-1 items-center gap-2 rounded-2xl bg-white px-3 shadow-sm dark:bg-navy-800">
            <Search className="h-5 w-5 text-slate-400" aria-hidden />
            <label htmlFor="q" className="sr-only">{t('search.placeholder')}</label>
            <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search.placeholder')} className="min-h-12 flex-1 bg-transparent outline-none" />
          </div>
          <button className="btn btn-outline relative h-12 w-12 !px-0" aria-label={t('search.filters')} onClick={() => { setDraft(filters); setOpen(true) }}>
            <SlidersHorizontal className="h-5 w-5" aria-hidden />
            {activeCount > 0 && <span className="absolute -end-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-brand-600 text-[10px] text-white">{activeCount}</span>}
          </button>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label={t('nurse.specialties')}>
          <button className="chip shrink-0" aria-pressed={!service} onClick={() => setParam('service', '')}>{t('common.all')}</button>
          {data?.services.map((s) => (
            <button key={s.id} className="chip shrink-0" aria-pressed={service === s.id} onClick={() => setParam('service', s.id)}>{svc(s)}</button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-slate-500" aria-live="polite">{t('search.count', { n: results.length })}</p>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-slate-500">{t('search.sort')}</span>
            <select className="input !min-h-10 !w-auto !py-1.5 text-sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="compat">{t('sort.compat')}</option>
              <option value="distance">{t('sort.distance')}</option>
              <option value="rating">{t('sort.rating')}</option>
              <option value="price">{t('sort.price')}</option>
            </select>
          </label>
        </div>

        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && !data && <><Skeleton className="h-32" /><Skeleton className="h-32" /></>}

        {data && view === 'map' && (
          <MapView
            label={t('search.map')}
            height="55vh"
            center={origin ?? undefined}
            radiusKm={filters.radius < 30 ? filters.radius : undefined}
            markers={[
              ...(origin ? [{ id: 'me', pos: origin, kind: 'me' as const, label: t('search.you') }] : []),
              ...results.map((n) => ({
                id: n.nurse.id,
                pos: [n.nurse.base_lat, n.nurse.base_lng] as [number, number],
                kind: 'nurse' as const,
                label: n.profile.full_name,
                initials: n.profile.full_name.split(' ').map((x) => x[0]).join('').slice(0, 2),
                popup: (
                  <button className="font-semibold text-brand-700" onClick={() => nav(`/patient/nurses/${n.nurse.id}`)}>
                    {n.profile.full_name} · ★ {n.nurse.rating_avg} · {n.distanceKm?.toFixed(1)} km →
                  </button>
                ),
              })),
            ]}
          />
        )}
        {data && (
          <div className="space-y-3">
            {results.length === 0 ? (
              <Empty
                title={t('search.no_results')}
                text={t('search.no_results_hint')}
                action={<button className="btn btn-secondary" onClick={() => { setFilters(DEFAULT); setQ(''); setParam('service', '') }}><RotateCcw className="h-4 w-4" aria-hidden /> {t('search.reset')}</button>}
              />
            ) : (
              (view === 'map' ? results.slice(0, 5) : results).map((n) => <NurseCard key={n.nurse.id} n={n} services={data.services} serviceId={service || undefined} />)
            )}
          </div>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={t('search.filters')}>
        <div className="space-y-5">
          <div>
            <label className="label" htmlFor="radius">{t('filter.radius')}: {draft.radius} km</label>
            <input id="radius" type="range" min={1} max={30} value={draft.radius} onChange={(e) => setDraft({ ...draft, radius: +e.target.value })} className="w-full accent-brand-600" />
          </div>
          <Toggle checked={draft.availableNow} onChange={(b) => setDraft({ ...draft, availableNow: b })} label={t('filter.available_now')} />
          <div>
            <label className="label" htmlFor="fdate">{t('filter.date')}</label>
            <input id="fdate" type="datetime-local" className="input" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </div>
          <div>
            <p className="label">{t('filter.min_rating')}</p>
            <div className="flex flex-wrap gap-2">
              {[0, 3, 4, 4.5].map((r) => (
                <button key={r} className="chip" aria-pressed={draft.minRating === r} onClick={() => setDraft({ ...draft, minRating: r })}>{r === 0 ? t('common.all') : `★ ${r}+`}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="maxp">{t('filter.max_price')}: {draft.maxPrice} TND</label>
            <input id="maxp" type="range" min={10} max={200} step={5} value={draft.maxPrice} onChange={(e) => setDraft({ ...draft, maxPrice: +e.target.value })} className="w-full accent-brand-600" />
          </div>
          <div>
            <label className="label" htmlFor="years">{t('filter.min_years')}: {draft.minYears}</label>
            <input id="years" type="range" min={0} max={15} value={draft.minYears} onChange={(e) => setDraft({ ...draft, minYears: +e.target.value })} className="w-full accent-brand-600" />
          </div>
          <div>
            <p className="label">{t('filter.gender')}</p>
            <div className="flex gap-2">
              {(['', 'female', 'male'] as const).map((g) => (
                <button key={g} className="chip" aria-pressed={draft.gender === g} onClick={() => setDraft({ ...draft, gender: g })}>{g ? t(`gender.${g}`) : t('common.no_preference')}</button>
              ))}
            </div>
          </div>
          <Toggle checked={draft.signLanguage} onChange={(b) => setDraft({ ...draft, signLanguage: b })} label={t('filter.sign_language')} />
          <div>
            <p className="label">{t('nurse.a11y_skills')}</p>
            <div className="flex flex-wrap gap-2">
              {NURSE_SKILLS.map((s) => (
                <button key={s} className="chip" aria-pressed={draft.skills.includes(s)} onClick={() => setDraft({ ...draft, skills: toggleIn(draft.skills, s) })}>{t(`skill.${s}`)}</button>
              ))}
            </div>
          </div>
          <div>
            <p className="label">{t('nurse.languages')}</p>
            <div className="flex flex-wrap gap-2">
              {LANGUAGES.map((l) => (
                <button key={l} className="chip" aria-pressed={draft.languages.includes(l)} onClick={() => setDraft({ ...draft, languages: toggleIn(draft.languages, l) })}>{t(`lang.${l}`)}</button>
              ))}
            </div>
          </div>
          <div className="flex gap-3">
            <button className="btn btn-outline flex-1" onClick={() => setDraft(DEFAULT)}>{t('search.reset')}</button>
            <button className="btn btn-primary flex-1" onClick={() => { setFilters(draft); setOpen(false) }}>{t('search.apply')}</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
