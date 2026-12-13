import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useAuth } from './Auth'
import { getA11yPrefs, saveA11yPrefs } from '../lib/api'
import type { AccessibilityPreferences } from '../lib/types'

type Theme = 'light' | 'dark' | 'system'

interface PrefsCtx {
  theme: Theme
  setTheme: (t: Theme) => void
  modes: string[]
  has: (m: string) => boolean
  toggleMode: (m: string) => void
  setModes: (m: string[]) => void
  fontScale: number
  setFontScale: (n: number) => void
  prefs: AccessibilityPreferences | null
  savePrefs: (patch: Partial<AccessibilityPreferences>) => Promise<void>
  panelOpen: boolean
  setPanelOpen: (b: boolean) => void
}

const Ctx = createContext<PrefsCtx>(null as never)
const LOCAL = 'carelink-a11y-local'

export function PrefsProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth()
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem('carelink-theme') as Theme) || 'light')
  const [prefs, setPrefs] = useState<AccessibilityPreferences | null>(null)
  const [localModes, setLocalModes] = useState<string[]>(() => JSON.parse(localStorage.getItem(LOCAL) || '{"modes":[]}').modes)
  const [localScale, setLocalScale] = useState<number>(() => JSON.parse(localStorage.getItem(LOCAL) || '{"scale":1}').scale ?? 1)
  const [panelOpen, setPanelOpen] = useState(false)

  useEffect(() => {
    if (!userId) return setPrefs(null)
    getA11yPrefs(userId).then(setPrefs).catch(() => setPrefs(null))
  }, [userId])

  const modes = userId && prefs ? prefs.modes : localModes
  const fontScale = userId && prefs ? prefs.font_scale : localScale

  const persist = useCallback(
    async (patch: Partial<AccessibilityPreferences>) => {
      if (userId) {
        const next = { ...(prefs ?? { user_id: userId, modes: [], font_scale: 1, preferred_communication: 'text', share_with_nurse: true, notes: '', updated_at: '' }), ...patch }
        setPrefs(next as AccessibilityPreferences)
        await saveA11yPrefs(userId, patch)
      } else {
        const m = patch.modes ?? localModes
        const s = patch.font_scale ?? localScale
        setLocalModes(m)
        setLocalScale(s)
        localStorage.setItem(LOCAL, JSON.stringify({ modes: m, scale: s }))
      }
    },
    [userId, prefs, localModes, localScale],
  )

  // Apply preferences to the document
  useEffect(() => {
    const root = document.documentElement
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    root.classList.toggle('dark', theme === 'dark' || (theme === 'system' && sysDark))
    root.classList.toggle('hc', modes.includes('high_contrast'))
    root.classList.toggle('big-targets', modes.includes('large_buttons') || modes.includes('reduced_interaction'))
    root.classList.toggle('reduce-motion', modes.includes('reduced_motion') || modes.includes('no_animations'))
    root.classList.toggle('simplified', modes.includes('simplified_ui'))
    const scale = Math.max(fontScale, modes.includes('font_large') ? 1.2 : 1)
    root.style.fontSize = `${scale * 100}%`
    localStorage.setItem('carelink-theme', theme)
  }, [theme, modes, fontScale])

  const value: PrefsCtx = {
    theme, setTheme: setThemeState, modes, has: (m) => modes.includes(m),
    toggleMode: (m) => persist({ modes: modes.includes(m) ? modes.filter((x) => x !== m) : [...modes, m] }),
    setModes: (m) => persist({ modes: m }),
    fontScale, setFontScale: (n) => persist({ font_scale: n }),
    prefs, savePrefs: persist, panelOpen, setPanelOpen,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const usePrefs = () => useContext(Ctx)
