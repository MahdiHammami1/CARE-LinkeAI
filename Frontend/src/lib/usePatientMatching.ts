import { useMemo } from 'react'
import { useAuth } from '../context/Auth'
import { usePrefs } from '../context/Prefs'
import { getNurseViews, getServices, getSettings, useLive } from './api'
import { backend } from './backend'
import { localMatchingProvider } from './matching'
import type { NurseView } from './types'

/** Loads nurses + services and ranks them for the current patient. Live-updates on nurse/availability changes. */
export function usePatientMatching(serviceId?: string) {
  const { patient, userId } = useAuth()
  const { prefs, modes } = usePrefs()
  const origin = useMemo<[number, number] | null>(() => (patient ? [patient.lat, patient.lng] : null), [patient])
  const res = useLive(
    async () => {
      const [nurses, services, settings, past] = await Promise.all([
        getNurseViews(origin),
        getServices(),
        getSettings(),
        userId ? backend.select('bookings', { eq: { patient_id: userId, status: 'completed' } }) : Promise.resolve([]),
      ])
      const ranked: NurseView[] = await localMatchingProvider.rank(nurses, {
        serviceId,
        patientModes: modes,
        preferredCommunication: prefs?.preferred_communication,
        pastNurseIds: [...new Set(past.map((b) => b.nurse_id))],
        weights: settings.matching_weights,
      })
      return { nurses: ranked, services, settings }
    },
    [origin?.[0], origin?.[1], serviceId, modes.join(','), prefs?.preferred_communication, userId],
    ['nurses', 'nurse_availability', 'nurse_specialties', 'services', 'profiles'],
  )
  return { ...res, origin }
}
