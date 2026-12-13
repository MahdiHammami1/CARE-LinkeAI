/**
 * Intelligent nurse matching — configurable weighted algorithm (prototype).
 * Hard constraints (eligibility) are applied BEFORE ranking:
 *   verified professional + provides the requested service + available + within service radius.
 * The patient's disability is never a negative factor: accessibility needs only ever ADD
 * compatibility to nurses who have matching competencies; they never lower anyone's priority
 * as a patient and never change price.
 *
 * `MatchingProvider` is the interface a future AI matching service (FastAPI) will implement.
 */
import type { MatchResult, MatchingWeights, NurseView } from './types'
import { DEFAULT_SETTINGS } from './pricing'

export interface MatchContext {
  serviceId?: string
  patientModes: string[]
  preferredCommunication?: string
  pastNurseIds: string[]
  maxPrice?: number
  weights?: MatchingWeights
}

export interface MatchingProvider {
  rank(nurses: NurseView[], ctx: MatchContext): Promise<NurseView[]>
}

/** Maps patient accessibility modes → nurse competency keys */
const MODE_TO_SKILL: Record<string, string> = {
  sign_language: 'deaf_hoh', transcription: 'deaf_hoh', visual_notifications: 'deaf_hoh', text_comm: 'deaf_hoh',
  screen_reader: 'visual', tts: 'visual', high_contrast: 'visual', font_large: 'visual', voice_navigation: 'visual',
  large_buttons: 'motor', voice_commands: 'motor', reduced_interaction: 'motor', assistive_nav: 'motor',
  pictograms: 'speech', assisted_sentences: 'speech', tts_speak: 'speech',
  simplified_ui: 'cognitive', step_by_step: 'cognitive', reminders: 'cognitive', clear_instructions: 'cognitive',
  reduced_motion: 'sensory', no_animations: 'sensory', sound_off: 'sensory', visual_preparation: 'sensory',
}

export function neededSkills(modes: string[]) {
  return [...new Set(modes.map((m) => MODE_TO_SKILL[m]).filter(Boolean))]
}

export function matchNurse(n: NurseView, ctx: MatchContext): MatchResult {
  const w = ctx.weights ?? DEFAULT_SETTINGS.matching_weights
  const reasons: string[] = []
  const eligible =
    n.nurse.verification_status === 'verified' &&
    n.profile.account_status === 'active' &&
    !!n.availableNow &&
    (!ctx.serviceId || n.specialties.includes(ctx.serviceId)) &&
    (n.distanceKm ?? 0) <= n.nurse.service_radius_km + 5

  const dist = Math.max(0, 1 - (n.distanceKm ?? 10) / 25)
  const rating = n.nurse.rating_count ? (n.nurse.rating_avg / 5) * Math.min(1, 0.6 + n.nurse.rating_count / 25) : 0.5
  const price = ctx.serviceId && n.nurse.prices[ctx.serviceId] && ctx.maxPrice ? Math.max(0, 1 - Math.max(0, n.nurse.prices[ctx.serviceId] - ctx.maxPrice) / ctx.maxPrice) : 0.7
  const need = neededSkills(ctx.patientModes)
  const acc = need.length ? need.filter((s) => n.nurse.accessibility_skills.includes(s)).length / need.length : 1
  let comm = 0.6
  if (ctx.preferredCommunication === 'sign_language') comm = n.nurse.sign_language ? 1 : n.nurse.communication_methods.includes('text') ? 0.4 : 0
  else if (ctx.preferredCommunication) comm = n.nurse.communication_methods.includes(ctx.preferredCommunication) ? 1 : 0.5
  const continuity = ctx.pastNurseIds.includes(n.nurse.id) ? 1 : 0
  const exp = Math.min(1, n.nurse.years_experience / 12)

  const breakdown = { distance: dist, rating, price, accessibility: acc, communication: comm, continuity, experience: exp }
  const total = Object.entries(w).reduce((s, [k, v]) => s + v * (breakdown as Record<string, number>)[k], 0)
  const sumW = Object.values(w).reduce((a, b) => a + b, 0) || 1
  const score = Math.round((total / sumW) * 100)

  if (ctx.preferredCommunication === 'sign_language' && n.nurse.sign_language) reasons.push('reason.sign_language')
  if (need.length && acc === 1) reasons.push('reason.accessibility_full')
  else if (acc >= 0.5 && need.length) reasons.push('reason.accessibility_partial')
  if (continuity) reasons.push('reason.continuity')
  if (dist > 0.7) reasons.push('reason.close')
  if (n.nurse.rating_avg >= 4.7 && n.nurse.rating_count >= 5) reasons.push('reason.top_rated')
  if (n.nurse.years_experience >= 10) reasons.push('reason.experienced')
  if (ctx.serviceId && n.specialties.includes(ctx.serviceId)) reasons.push('reason.specialty')
  return { eligible, score: eligible ? score : 0, reasons, breakdown }
}

export const localMatchingProvider: MatchingProvider = {
  async rank(nurses, ctx) {
    return nurses
      .map((n) => ({ ...n, match: matchNurse(n, ctx) }))
      .sort((a, b) => Number(b.match!.eligible) - Number(a.match!.eligible) || b.match!.score - a.match!.score)
  },
}
