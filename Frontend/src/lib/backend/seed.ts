/** Fictional Tunisian demonstration data. No real person, patient or medical record. */
import type {
  AccessibilityPreferences, AppSettings, Booking, BookingStatus, Nurse, NurseAvailability, Patient, Profile, Service, SignVocabulary, TableMap, TableName,
} from '../types'
import { DEFAULT_SETTINGS } from '../pricing'
import { CITIES } from '../geo'
import { LST_VOCABULARY } from './tslVocabulary'

let seedState = 42
const rnd = () => {
  seedState = (seedState * 1664525 + 1013904223) % 4294967296
  return seedState / 4294967296
}
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]
const sample = <T,>(a: T[], n: number) => [...a].sort(() => rnd() - 0.5).slice(0, n)
let idc = 0
const sid = (p: string) => `${p}-${(++idc).toString(16).padStart(8, '0')}-demo`
const iso = (d: Date) => d.toISOString()
const daysAgo = (d: number, h = 10) => {
  const x = new Date()
  x.setDate(x.getDate() - d)
  x.setHours(h, 0, 0, 0)
  return x
}

export const SERVICES: Service[] = [
  { id: 'dressing', slug: 'dressing', name_fr: 'Changement de pansement', name_en: 'Dressing change', name_ar: 'تغيير الضمادة', icon: 'Bandage', avg_price: 25, min_price: 15, max_price: 60, duration_min: 30, requires_prescription: false, active: true, sort_order: 1 },
  { id: 'injection', slug: 'injection', name_fr: 'Injection', name_en: 'Injection', name_ar: 'حقنة', icon: 'Syringe', avg_price: 20, min_price: 10, max_price: 50, duration_min: 20, requires_prescription: true, active: true, sort_order: 2 },
  { id: 'blood_pressure', slug: 'blood_pressure', name_fr: 'Surveillance tension artérielle', name_en: 'Blood pressure monitoring', name_ar: 'مراقبة ضغط الدم', icon: 'HeartPulse', avg_price: 15, min_price: 10, max_price: 40, duration_min: 20, requires_prescription: false, active: true, sort_order: 3 },
  { id: 'glucose', slug: 'glucose', name_fr: 'Contrôle de la glycémie', name_en: 'Blood glucose monitoring', name_ar: 'مراقبة السكر في الدم', icon: 'Droplet', avg_price: 15, min_price: 10, max_price: 40, duration_min: 20, requires_prescription: false, active: true, sort_order: 4 },
  { id: 'postop', slug: 'postop', name_fr: 'Soins post-opératoires', name_en: 'Postoperative care', name_ar: 'رعاية ما بعد العملية', icon: 'Stethoscope', avg_price: 45, min_price: 30, max_price: 120, duration_min: 60, requires_prescription: true, active: true, sort_order: 5 },
  { id: 'elderly', slug: 'elderly', name_fr: 'Soins aux personnes âgées', name_en: 'Elderly care', name_ar: 'رعاية كبار السن', icon: 'HandHeart', avg_price: 40, min_price: 25, max_price: 100, duration_min: 90, requires_prescription: false, active: true, sort_order: 6 },
  { id: 'followup', slug: 'followup', name_fr: 'Suivi infirmier à domicile', name_en: 'Home nursing follow-up', name_ar: 'متابعة تمريضية منزلية', icon: 'ClipboardList', avg_price: 30, min_price: 20, max_price: 80, duration_min: 45, requires_prescription: false, active: true, sort_order: 7 },
  { id: 'other', slug: 'other', name_fr: 'Autres soins infirmiers', name_en: 'Other nursing services', name_ar: 'خدمات تمريضية أخرى', icon: 'Plus', avg_price: 30, min_price: 15, max_price: 100, duration_min: 45, requires_prescription: false, active: true, sort_order: 8 },
]

// LST vocabulary: 14 medical expressions + 55 TunSL dataset signs (oui/non merged into yes/no).
// Generated from the same source as Backend/ai-service/app/vocabulary.json by
// TunSL_detection-main/scripts/build_vocabulary.py, so the frontend and the AI service share the same keys.
export const VOCABULARY: SignVocabulary[] = LST_VOCABULARY

const NURSES: [string, string, 'female' | 'male', keyof typeof CITIES, number, string[], string[], boolean, string[], 'verified' | 'pending'][] = [
  // name, email-slug, gender, city, years, specialties, a11y skills, sign language, languages, status
  ['Sami Trabelsi', 'sami', 'male', 'Tunis', 9, ['dressing', 'injection', 'postop', 'followup', 'blood_pressure'], ['deaf_hoh', 'sign_language', 'cognitive', 'visual'], true, ['ar', 'fr', 'lst'], 'verified'],
  ['Leila Ben Ammar', 'leila', 'female', 'Ariana', 12, ['elderly', 'followup', 'glucose', 'blood_pressure'], ['motor', 'cognitive', 'elderly'], false, ['ar', 'fr', 'en'], 'verified'],
  ['Mariem Jlassi', 'mariem', 'female', 'Ben Arous', 6, ['injection', 'glucose', 'dressing'], ['deaf_hoh', 'sign_language'], true, ['ar', 'fr', 'lst'], 'verified'],
  ['Hichem Gharbi', 'hichem', 'male', 'La Manouba', 15, ['postop', 'dressing', 'injection', 'other'], ['motor'], false, ['ar', 'fr'], 'verified'],
  ['Ines Bouazizi', 'ines', 'female', 'Tunis', 4, ['blood_pressure', 'glucose', 'injection'], ['visual', 'speech'], false, ['ar', 'fr', 'en'], 'verified'],
  ['Walid Mansouri', 'walid', 'male', 'Ariana', 8, ['dressing', 'postop', 'followup'], ['motor', 'sensory'], false, ['ar', 'fr'], 'verified'],
  ['Rania Chaabane', 'rania', 'female', 'Tunis', 11, ['elderly', 'followup', 'dressing', 'other'], ['cognitive', 'sensory', 'speech'], false, ['ar', 'fr', 'en'], 'verified'],
  ['Karim Ayari', 'karim', 'male', 'Ben Arous', 3, ['injection', 'blood_pressure'], [], false, ['ar', 'fr'], 'verified'],
  ['Salma Hammami', 'salma', 'female', 'La Manouba', 7, ['glucose', 'followup', 'elderly'], ['deaf_hoh', 'visual'], false, ['ar', 'fr'], 'verified'],
  ['Mehdi Ferchichi', 'mehdi', 'male', 'Tunis', 13, ['postop', 'injection', 'dressing', 'other'], ['motor', 'cognitive'], false, ['ar', 'fr', 'en'], 'verified'],
  ['Asma Khelifi', 'asma', 'female', 'Ariana', 5, ['dressing', 'injection', 'glucose'], ['deaf_hoh', 'sign_language', 'speech'], true, ['ar', 'fr', 'lst'], 'verified'],
  ['Nizar Dridi', 'nizar', 'male', 'Ben Arous', 10, ['elderly', 'postop', 'blood_pressure'], ['motor', 'elderly'], false, ['ar', 'fr'], 'verified'],
  ['Hela Baccouche', 'hela', 'female', 'Tunis', 16, ['followup', 'elderly', 'glucose', 'blood_pressure'], ['visual', 'cognitive', 'sensory'], false, ['ar', 'fr', 'en'], 'verified'],
  ['Yosra Mejri', 'yosra', 'female', 'La Manouba', 2, ['injection', 'dressing'], [], false, ['ar', 'fr'], 'verified'],
  ['Anis Zouari', 'anis', 'male', 'Ariana', 6, ['injection', 'postop', 'other'], ['sensory'], false, ['ar', 'fr', 'en'], 'verified'],
  ['Nour Saidi', 'nour', 'female', 'Tunis', 3, ['dressing', 'glucose'], ['deaf_hoh'], false, ['ar', 'fr'], 'pending'],
  ['Fares Ben Youssef', 'fares', 'male', 'Ben Arous', 5, ['injection', 'followup'], ['motor'], false, ['ar', 'fr'], 'pending'],
]

const PATIENTS: [string, string, 'female' | 'male', keyof typeof CITIES, string, string[]][] = [
  ['Amira Ben Salah', 'amira', 'female', 'Tunis', 'Rue de Marseille 14, Tunis', ['sign_language', 'transcription', 'visual_notifications', 'text_comm']],
  ['Youssef Hamdi', 'youssef', 'male', 'Ariana', 'Avenue Habib Bourguiba 22, Ariana', ['large_buttons', 'voice_commands', 'reduced_interaction']],
  ['Khadija Mzoughi', 'khadija', 'female', 'Ben Arous', 'Rue de la Liberté 5, Ben Arous', ['tts', 'high_contrast', 'font_large', 'screen_reader']],
  ['Ali Jebali', 'ali', 'male', 'La Manouba', 'Cité El Bassatine 8, La Manouba', ['simplified_ui', 'step_by_step', 'reminders']],
  ['Sonia Kefi', 'sonia', 'female', 'Tunis', 'Rue Ibn Khaldoun 31, Tunis', []],
  ['Omar Rekik', 'omar', 'male', 'Ariana', 'Cité Ennasr 2, Ariana', ['pictograms', 'tts', 'assisted_sentences']],
  ['Fatma Ouali', 'fatma', 'female', 'Ben Arous', 'Avenue de France 17, Mégrine', ['reduced_motion', 'sound_off', 'visual_preparation']],
  ['Bilel Nasri', 'bilel', 'male', 'Tunis', 'Rue de Rome 9, Tunis', []],
  ['Imen Toumi', 'imen', 'female', 'La Manouba', 'Rue Principale 3, Den Den', ['sign_language', 'text_comm']],
  ['Hedi Chebbi', 'hedi', 'male', 'Ariana', 'La Soukra 12, Ariana', ['large_buttons', 'reminders']],
]

export function buildSeed(): Record<TableName | 'auth_users', unknown[]> {
  seedState = 42
  idc = 0
  const db: Record<string, unknown[]> = {}
  for (const t of [
    'profiles', 'patients', 'nurses', 'nurse_documents', 'nurse_specialties', 'nurse_availability', 'services', 'accessibility_preferences',
    'bookings', 'booking_offers', 'booking_status_history', 'nurse_locations', 'conversations', 'messages', 'payments', 'reviews',
    'reports', 'notifications', 'sign_language_vocabulary', 'ai_interactions', 'audit_logs', 'app_settings', 'auth_users',
  ]) db[t] = []
  const T = <K extends TableName>(t: K) => db[t] as TableMap[K][]
  const PASSWORD = 'plain:Demo1234!'

  T('services').push(...SERVICES)
  T('sign_language_vocabulary').push(...VOCABULARY)
  T('app_settings').push({ ...DEFAULT_SETTINGS } as AppSettings)

  const mkProfile = (id: string, role: Profile['role'], name: string, slug: string, created: Date): Profile => {
    const email = `${slug}@demo.carelink.tn`
    db.auth_users.push({ id, email, password: PASSWORD })
    const p: Profile = { id, role, full_name: name, phone: `+216 ${20 + Math.floor(rnd() * 79)} ${100 + Math.floor(rnd() * 899)} ${100 + Math.floor(rnd() * 899)}`, email, avatar_url: null, language: 'fr', account_status: 'active', is_demo: true, created_at: iso(created) }
    T('profiles').push(p)
    return p
  }

  mkProfile('admin-0000-demo', 'admin', 'Admin CareLink', 'admin', daysAgo(200))

  const nurses: Nurse[] = []
  NURSES.forEach(([name, slug, gender, city, years, specs, skills, lst, langs, status], i) => {
    const id = `nurse-${slug}-demo`
    mkProfile(id, 'nurse', name, slug, daysAgo(180 - i * 8))
    const [clat, clng] = CITIES[city]
    const prices: Record<string, number> = {}
    specs.forEach((s) => {
      const svc = SERVICES.find((x) => x.id === s)!
      prices[s] = Math.round(svc.avg_price * (0.85 + rnd() * 0.35))
    })
    const n: Nurse = {
      id, bio: bio(name, years, city, lst), years_experience: years, gender, languages: langs,
      communication_methods: ['oral', 'text', ...(lst ? ['sign_language'] : []), ...(skills.includes('speech') ? ['pictograms'] : []), ...(skills.includes('visual') ? ['voice'] : [])],
      accessibility_skills: skills, sign_language: lst,
      qualifications: ["Diplôme d'État d'infirmier (ISSTM Tunis)", ...(years > 8 ? ['Certificat soins des plaies chroniques'] : []), ...(lst ? ['Initiation à la Langue des Signes Tunisienne (LST)'] : [])],
      verification_status: status, verification_note: null, is_online: status === 'verified' && (i % 3 !== 2 || slug === 'sami'),
      service_radius_km: 10 + Math.floor(rnd() * 15), base_lat: clat + (rnd() - 0.5) * 0.05, base_lng: clng + (rnd() - 0.5) * 0.05, city,
      rating_avg: 0, rating_count: 0, prices, created_at: iso(daysAgo(180 - i * 8)),
    }
    if (slug === 'sami') {
      n.base_lat = 36.8152
      n.base_lng = 10.1655
    }
    nurses.push(n)
    T('nurses').push(n)
    specs.forEach((s) => T('nurse_specialties').push({ id: sid('ns'), nurse_id: id, service_id: s }))
    const days = slug === 'sami' ? [0, 1, 2, 3, 4, 5, 6] : i % 2 === 0 ? [1, 2, 3, 4, 5] : [0, 1, 3, 5, 6]
    const shift = i % 3 === 0 ? ['07:00', '15:00'] : i % 3 === 1 ? ['08:00', '18:00'] : ['12:00', '22:00']
    days.forEach((d) => T('nurse_availability').push({ id: sid('na'), nurse_id: id, weekday: d, start_time: slug === 'sami' ? '00:00' : shift[0], end_time: slug === 'sami' ? '23:59' : shift[1] } as NurseAvailability))
    ;(['diploma', 'id_card', 'license'] as const).forEach((k) =>
      T('nurse_documents').push({ id: sid('nd'), nurse_id: id, kind: k, file_name: `${k}-${slug}.pdf`, file_path: `nurse-documents/${id}/${k}.pdf`, status: status === 'verified' ? 'approved' : 'pending', created_at: iso(daysAgo(170 - i * 8)) }),
    )
    T('accessibility_preferences').push({ user_id: id, modes: [], font_scale: 1, preferred_communication: 'oral', share_with_nurse: false, notes: '', updated_at: iso(daysAgo(100)) })
  })

  const patients: Patient[] = []
  PATIENTS.forEach(([name, slug, gender, city, address, modes], i) => {
    const id = `patient-${slug}-demo`
    mkProfile(id, 'patient', name, slug, daysAgo(160 - i * 12))
    const [clat, clng] = CITIES[city]
    const p: Patient = { id, address, city, lat: clat + (rnd() - 0.5) * 0.03, lng: clng + (rnd() - 0.5) * 0.03, gender, birth_year: 1940 + Math.floor(rnd() * 60), created_at: iso(daysAgo(160 - i * 12)) }
    if (slug === 'amira') {
      p.lat = 36.7992
      p.lng = 10.1785
      p.birth_year = 1991
    }
    patients.push(p)
    T('patients').push(p)
    T('accessibility_preferences').push({
      user_id: id, modes, font_scale: modes.includes('font_large') ? 1.2 : 1,
      preferred_communication: modes.includes('sign_language') ? 'sign_language' : modes.includes('pictograms') ? 'pictograms' : modes.includes('text_comm') ? 'text' : 'oral',
      share_with_nurse: true,
      notes: slug === 'amira' ? 'Je suis sourde. Merci de frapper fort ou de m’envoyer un message à l’arrivée. Je lis sur les lèvres si vous parlez lentement.' : '',
      updated_at: iso(daysAgo(30)),
    } as AccessibilityPreferences)
  })

  // ----- Historical bookings (for dashboards, ratings, earnings) -----
  const verified = nurses.filter((n) => n.verification_status === 'verified')
  const comments = ['Très professionnel et à l’écoute.', 'Ponctuel, doux et patient.', 'Excellente communication, merci !', 'Très bon soin, je recommande.', 'A pris le temps de tout expliquer par écrit.', 'Service rapide et efficace.', 'Infirmière très respectueuse.', '']
  let ref = 1000
  for (let i = 0; i < 90; i++) {
    const n = i < 6 ? verified[0] : pick(verified)
    const pat = i < 4 ? patients[0] : pick(patients)
    const specs = T('nurse_specialties').filter((s) => s.nurse_id === n.id).map((s) => s.service_id)
    const chosen = pick(specs)
    const svc = SERVICES.find((s) => s.id === chosen)!
    const d = daysAgo(3 + Math.floor(rnd() * 175), 8 + Math.floor(rnd() * 10))
    const status: BookingStatus = rnd() < 0.82 ? 'completed' : rnd() < 0.6 ? 'cancelled' : rnd() < 0.5 ? 'rejected' : 'expired'
    const est = n.prices[svc.id] ?? svc.avg_price
    const proposed = est
    const negotiated = rnd() < 0.4
    const agreed = status === 'completed' ? (negotiated ? est + 5 : est) : null
    const patientModes = T('accessibility_preferences').find((a) => a.user_id === pat.id)!.modes
    const b: Booking = {
      id: sid('bk'), reference: `CL-${d.getFullYear()}-${++ref}`, patient_id: pat.id, nurse_id: n.id, service_id: svc.id,
      description: 'Soin à domicile (données de démonstration).', address: PATIENTS.find((p) => `patient-${p[1]}-demo` === pat.id)![4], lat: pat.lat, lng: pat.lng,
      scheduled_at: iso(d), is_immediate: rnd() < 0.3, accessibility_requirements: patientModes,
      communication_method: patientModes.includes('sign_language') ? 'sign_language' : 'oral', instructions: '', attachments: [],
      estimated_price: est, current_price: agreed ?? proposed, agreed_price: agreed, status, location_consent: true, assisted: rnd() < 0.25,
      patient_confirmed_at: status === 'completed' ? iso(new Date(d.getTime() + 3600000)) : null, expires_at: iso(new Date(d.getTime() + 3600000)),
      created_at: iso(new Date(d.getTime() - 3600000 * (1 + rnd() * 20))), updated_at: iso(d),
    }
    T('bookings').push(b)
    T('booking_offers').push({ id: sid('of'), booking_id: b.id, author_id: pat.id, author_role: 'patient', amount: proposed, note: '', status: negotiated ? 'superseded' : status === 'completed' ? 'accepted' : 'rejected', created_at: b.created_at })
    if (negotiated) T('booking_offers').push({ id: sid('of'), booking_id: b.id, author_id: n.id, author_role: 'nurse', amount: est + 5, note: 'Déplacement long', status: status === 'completed' ? 'accepted' : 'rejected', created_at: b.created_at })
    T('booking_status_history').push({ id: sid('bh'), booking_id: b.id, status: 'pending', actor_id: pat.id, note: '', created_at: b.created_at })
    const flow: BookingStatus[] = status === 'completed' ? ['confirmed', 'on_the_way', 'arrived', 'in_progress', 'completed'] : [status]
    flow.forEach((s, k) => T('booking_status_history').push({ id: sid('bh'), booking_id: b.id, status: s, actor_id: n.id, note: '', created_at: iso(new Date(d.getTime() + k * 900000)) }))
    if (status === 'completed') {
      T('payments').push({ id: sid('pay'), booking_id: b.id, payer_id: pat.id, nurse_id: n.id, amount: agreed!, commission: Math.round(agreed! * 0.1 * 1000) / 1000, method: rnd() < 0.55 ? 'cash' : 'online', status: 'paid', receipt_no: `RC-DEMO${ref}`, simulated: true, created_at: iso(new Date(d.getTime() + 4000000)) })
      if (rnd() < 0.85) {
        const rating = rnd() < 0.7 ? 5 : rnd() < 0.7 ? 4 : 3
        T('reviews').push({ id: sid('rv'), booking_id: b.id, author_id: pat.id, target_id: n.id, direction: 'patient_to_nurse', rating, criteria: {}, comment: pick(comments), created_at: iso(new Date(d.getTime() + 5000000)) })
      }
      if (rnd() < 0.5)
        T('reviews').push({ id: sid('rv'), booking_id: b.id, author_id: n.id, target_id: pat.id, direction: 'nurse_to_patient', rating: rnd() < 0.8 ? 5 : 4, criteria: { communication: 5, coordination: 5, respect: 5 }, comment: '', created_at: iso(new Date(d.getTime() + 5000000)) })
    }
  }
  // Recompute ratings
  for (const n of nurses) {
    const rs = T('reviews').filter((r) => r.target_id === n.id && r.direction === 'patient_to_nurse')
    n.rating_count = rs.length
    n.rating_avg = rs.length ? Math.round((rs.reduce((s, r) => s + r.rating, 0) / rs.length) * 10) / 10 : 0
  }

  // Conversation between Amira and Sami (history)
  const conv = { id: 'conv-amira-sami-demo', booking_id: T('bookings').find((b) => b.patient_id === patients[0].id && b.nurse_id === verified[0].id)?.id ?? null, patient_id: patients[0].id, nurse_id: verified[0].id, last_message_at: iso(daysAgo(5, 15)), created_at: iso(daysAgo(20)) }
  T('conversations').push(conv)
  ;[
    [verified[0].id, 'Bonjour Amira, je serai là à 10h. Je vous enverrai un message en arrivant.'],
    [patients[0].id, 'Merci Sami 🙏 La porte est au 2e étage, à gauche.'],
    [verified[0].id, 'Parfait. À tout à l’heure !'],
  ].forEach(([s, body], k) => T('messages').push({ id: sid('msg'), conversation_id: conv.id, sender_id: s, kind: 'text', body, attachment: null, ai_assisted: false, read_at: iso(daysAgo(5, 15)), created_at: iso(new Date(daysAgo(5, 14).getTime() + k * 120000)) }))

  // Reports
  const reportSeeds: [number, string, string, Profile['role'], string][] = [
    [1, 'accessibility', 'L’entrée de l’immeuble n’était pas accessible et l’infirmier n’a pas été prévenu malgré mes préférences.', 'patient', 'under_review'],
    [3, 'pricing', 'Le prix affiché au départ ne correspondait pas au prix du profil.', 'patient', 'resolved'],
    [5, 'technical', 'La carte ne se chargeait pas pendant le trajet.', 'nurse', 'submitted'],
    [7, 'communication', 'Difficulté de communication, l’outil de pictogrammes a beaucoup aidé mais il manquait des mots.', 'patient', 'submitted'],
  ]
  reportSeeds.forEach(([pi, cat, desc, role, status], k) => {
    const reporter = role === 'patient' ? patients[pi].id : verified[pi].id
    T('reports').push({ id: sid('rp'), reporter_id: reporter, reporter_role: role, booking_id: null, conversation_id: null, target_user_id: null, category: cat, description: desc, attachments: [], status: status as 'submitted', priority: k === 0 ? 'high' : 'medium', responses: status === 'resolved' ? [{ author_id: 'admin-0000-demo', author_role: 'admin', body: 'Merci, la tarification a été corrigée.', created_at: iso(daysAgo(10)) }] : [], created_at: iso(daysAgo(12 - k * 2)), updated_at: iso(daysAgo(10 - k)) })
  })

  // AI interactions (anonymized usage)
  for (let i = 0; i < 140; i++) {
    const kind = pick(['sign_to_text', 'speech_to_sign', 'transcribe'] as const)
    T('ai_interactions').push({ id: sid('ai'), user_id: pick(patients).id, kind, demo_mode: true, confidence: kind === 'sign_to_text' ? Math.round((0.5 + rnd() * 0.5) * 100) / 100 : null, success: rnd() < 0.82, created_at: iso(daysAgo(Math.floor(rnd() * 120))) })
  }

  T('notifications').push({ id: sid('nt'), user_id: patients[0].id, kind: 'welcome', title: 'Bienvenue sur CareLink AI', body: 'Vos préférences d’accessibilité sont prêtes.', link: '/patient/accessibility', read: false, created_at: iso(daysAgo(1)) })
  return db as Record<TableName | 'auth_users', unknown[]>
}

function bio(name: string, years: number, city: string, lst: boolean) {
  const first = name.split(' ')[0]
  return `${first} est infirmier·ère diplômé·e d’État avec ${years} ans d’expérience en soins à domicile dans le Grand Tunis (${city}). Approche calme et respectueuse, attention particulière à la communication adaptée${lst ? ', bases en Langue des Signes Tunisienne' : ''}. Profil fictif de démonstration.`
}

export const DEMO_ACCOUNTS = [
  { role: 'patient', email: 'amira@demo.carelink.tn', name: 'Amira Ben Salah', note: 'Deaf patient · LST' },
  { role: 'nurse', email: 'sami@demo.carelink.tn', name: 'Sami Trabelsi', note: 'Verified nurse · LST' },
  { role: 'admin', email: 'admin@demo.carelink.tn', name: 'Admin CareLink', note: 'Administrator' },
  { role: 'patient', email: 'youssef@demo.carelink.tn', name: 'Youssef Hamdi', note: 'Motor accessibility' },
  { role: 'nurse', email: 'nour@demo.carelink.tn', name: 'Nour Saidi', note: 'Pending verification' },
] as const
export const DEMO_PASSWORD = 'Demo1234!'
