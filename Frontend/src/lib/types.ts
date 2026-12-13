export type Role = 'patient' | 'nurse' | 'admin'
export type Lang = 'fr' | 'en' | 'ar'

export type BookingStatus =
  | 'pending'
  | 'negotiating'
  | 'confirmed'
  | 'on_the_way'
  | 'arrived'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'rejected'
  | 'expired'

export const ACTIVE_STATUSES: BookingStatus[] = ['pending', 'negotiating', 'confirmed', 'on_the_way', 'arrived', 'in_progress']
export const NEGOTIATION_STATUSES: BookingStatus[] = ['pending', 'negotiating']
export const MISSION_STATUSES: BookingStatus[] = ['confirmed', 'on_the_way', 'arrived', 'in_progress']

export interface Profile {
  id: string
  role: Role
  full_name: string
  phone: string
  email: string
  avatar_url: string | null
  language: Lang
  account_status: 'active' | 'suspended'
  is_demo: boolean
  created_at: string
}

export interface Patient {
  id: string
  address: string
  city: string
  lat: number
  lng: number
  gender: 'female' | 'male' | 'unspecified'
  birth_year: number | null
  created_at: string
}

export interface Nurse {
  id: string
  bio: string
  years_experience: number
  gender: 'female' | 'male'
  languages: string[]
  communication_methods: string[]
  accessibility_skills: string[]
  sign_language: boolean
  qualifications: string[]
  verification_status: 'pending' | 'verified' | 'rejected'
  verification_note: string | null
  is_online: boolean
  service_radius_km: number
  base_lat: number
  base_lng: number
  city: string
  rating_avg: number
  rating_count: number
  prices: Record<string, number>
  created_at: string
}

export interface NurseSpecialty {
  id: string
  nurse_id: string
  service_id: string
}

export interface NurseDocument {
  id: string
  nurse_id: string
  kind: 'id_card' | 'diploma' | 'license' | 'other'
  file_name: string
  file_path: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
}

export interface NurseAvailability {
  id: string
  nurse_id: string
  weekday: number // 0 = Sunday
  start_time: string // "08:00"
  end_time: string // "17:00"
}

export interface Service {
  id: string
  slug: string
  name_fr: string
  name_en: string
  name_ar: string
  icon: string
  avg_price: number
  min_price: number
  max_price: number
  duration_min: number
  requires_prescription: boolean
  active: boolean
  sort_order: number
}

export interface AccessibilityPreferences {
  user_id: string
  modes: string[]
  font_scale: number
  preferred_communication: string
  share_with_nurse: boolean
  notes: string
  updated_at: string
}

export interface Booking {
  id: string
  reference: string
  patient_id: string
  nurse_id: string
  /** First (main) care, kept for compatibility. */
  service_id: string
  /** All cares requested in this visit (multi-select). Absent on older bookings: use service_id. */
  service_ids?: string[]
  description: string
  address: string
  lat: number
  lng: number
  scheduled_at: string
  is_immediate: boolean
  accessibility_requirements: string[]
  communication_method: string
  instructions: string
  attachments: Attachment[]
  estimated_price: number
  current_price: number
  agreed_price: number | null
  status: BookingStatus
  location_consent: boolean
  assisted: boolean
  patient_confirmed_at: string | null
  expires_at: string
  created_at: string
  updated_at: string
}

export interface Attachment {
  name: string
  url: string
  type: string
  size: number
}

export interface BookingOffer {
  id: string
  booking_id: string
  author_id: string
  author_role: 'patient' | 'nurse'
  amount: number
  note: string
  status: 'active' | 'superseded' | 'accepted' | 'rejected' | 'expired'
  created_at: string
}

export interface BookingStatusHistory {
  id: string
  booking_id: string
  status: BookingStatus
  actor_id: string | null
  note: string
  created_at: string
}

export interface NurseLocation {
  id: string
  nurse_id: string
  booking_id: string
  lat: number
  lng: number
  updated_at: string
}

export interface Conversation {
  id: string
  booking_id: string | null
  patient_id: string
  nurse_id: string
  last_message_at: string
  created_at: string
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  kind: 'text' | 'voice' | 'image' | 'document' | 'sign' | 'pictogram'
  body: string
  attachment: Attachment | null
  ai_assisted: boolean
  read_at: string | null
  created_at: string
}

export interface Payment {
  id: string
  booking_id: string
  payer_id: string
  nurse_id: string
  amount: number
  commission: number
  method: 'cash' | 'online'
  status: 'pending' | 'paid' | 'refunded'
  receipt_no: string
  simulated: boolean
  created_at: string
}

export interface Review {
  id: string
  booking_id: string
  author_id: string
  target_id: string
  direction: 'patient_to_nurse' | 'nurse_to_patient'
  rating: number
  criteria: Record<string, number>
  comment: string
  created_at: string
}

export interface ReportResponse {
  author_id: string
  author_role: Role
  body: string
  created_at: string
}

export interface Report {
  id: string
  reporter_id: string
  reporter_role: Role
  booking_id: string | null
  conversation_id: string | null
  target_user_id: string | null
  category: string
  description: string
  attachments: Attachment[]
  status: 'submitted' | 'under_review' | 'resolved' | 'closed'
  priority: 'low' | 'medium' | 'high' | 'urgent'
  responses: ReportResponse[]
  created_at: string
  updated_at: string
}

export interface AppNotification {
  id: string
  user_id: string
  title: string
  body: string
  link: string
  kind: string
  read: boolean
  created_at: string
}

export interface SignVocabulary {
  id: string
  key: string
  label_fr: string
  label_en: string
  label_ar: string
  description: string
  keywords: string[]
  language: 'LST'
  category: string
  pictogram: string
  video_url: string | null
  /** Reference photo of the hand pose (TunSL dataset, CC BY 4.0) when no validated video exists yet. */
  image_url?: string | null
  validation_status: 'validated' | 'pending_validation' | 'demo_placeholder'
  created_at: string
}

export interface AiInteraction {
  id: string
  user_id: string
  kind: 'sign_to_text' | 'speech_to_sign' | 'transcribe' | 'matching'
  demo_mode: boolean
  confidence: number | null
  success: boolean
  created_at: string
}

export interface AuditLog {
  id: string
  actor_id: string | null
  action: string
  entity: string
  entity_id: string | null
  details: Record<string, unknown>
  created_at: string
}

export interface AppSettings {
  id: string
  commission_rate: number
  travel_fee_per_km: number
  free_travel_km: number
  offer_expiry_minutes: number
  min_offer_ratio: number
  max_offer_ratio: number
  ai_confidence_threshold: number
  ai_model_version: string
  matching_weights: MatchingWeights
}

export interface MatchingWeights {
  distance: number
  rating: number
  price: number
  accessibility: number
  communication: number
  continuity: number
  experience: number
}

export interface TableMap {
  profiles: Profile
  patients: Patient
  nurses: Nurse
  nurse_documents: NurseDocument
  nurse_specialties: NurseSpecialty
  nurse_availability: NurseAvailability
  services: Service
  accessibility_preferences: AccessibilityPreferences
  bookings: Booking
  booking_offers: BookingOffer
  booking_status_history: BookingStatusHistory
  nurse_locations: NurseLocation
  conversations: Conversation
  messages: Message
  payments: Payment
  reviews: Review
  reports: Report
  notifications: AppNotification
  sign_language_vocabulary: SignVocabulary
  ai_interactions: AiInteraction
  audit_logs: AuditLog
  app_settings: AppSettings
}
export type TableName = keyof TableMap

/** Nurse joined with profile + specialties, computed fields filled client-side */
export interface NurseView {
  profile: Profile
  nurse: Nurse
  specialties: string[]
  availability: NurseAvailability[]
  distanceKm?: number
  etaMin?: number
  availableNow?: boolean
  match?: MatchResult
}

export interface MatchResult {
  eligible: boolean
  score: number
  reasons: string[]
  breakdown: Record<string, number>
}
