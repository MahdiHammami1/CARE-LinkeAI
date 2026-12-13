import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { backend } from '../lib/backend'
import type { Nurse, Patient, Profile } from '../lib/types'

interface AuthCtx {
  loading: boolean
  userId: string | null
  profile: Profile | null
  patient: Patient | null
  nurse: Nurse | null
  refresh: () => Promise<void>
  signIn: (email: string, password: string) => Promise<Profile>
  signOut: () => Promise<void>
}

const Ctx = createContext<AuthCtx>(null as never)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [patient, setPatient] = useState<Patient | null>(null)
  const [nurse, setNurse] = useState<Nurse | null>(null)

  const load = useCallback(async (id: string | null) => {
    setUserId(id)
    if (!id) {
      setProfile(null)
      setPatient(null)
      setNurse(null)
      setLoading(false)
      return null
    }
    const p = await backend.get('profiles', id)
    setProfile(p)
    if (p?.role === 'patient') setPatient(await backend.get('patients', id))
    if (p?.role === 'nurse') setNurse(await backend.get('nurses', id))
    setLoading(false)
    return p
  }, [])

  useEffect(() => {
    backend.currentUserId().then(load)
    const off = backend.onAuthChange((id) => load(id))
    return off
  }, [load])

  // keep own records live (verification status, online switch, suspension…)
  useEffect(() => {
    if (!userId) return
    return backend.subscribe(['profiles', 'nurses', 'patients'], (c) => {
      if ((c.row as { id?: string })?.id === userId) load(userId)
    })
  }, [userId, load])

  const value: AuthCtx = {
    loading, userId, profile, patient, nurse,
    refresh: async () => {
      // read the live session: callers may hold a closure from before sign-up
      await load(await backend.currentUserId())
    },
    signIn: async (email, password) => {
      const id = await backend.signIn(email, password)
      const p = await load(id)
      if (!p) throw new Error('Profile not found')
      if (p.account_status === 'suspended') {
        await backend.signOut()
        throw new Error('This account is suspended. Please contact support.')
      }
      return p
    },
    signOut: async () => {
      await backend.signOut()
      await load(null)
    },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useAuth = () => useContext(Ctx)
