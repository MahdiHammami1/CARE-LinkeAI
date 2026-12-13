export interface A11yGroup {
  key: string
  icon: string
  modes: string[]
}

/** Users choose MODES (what helps them), never a diagnosis. */
export const A11Y_GROUPS: A11yGroup[] = [
  { key: 'visual', icon: 'Eye', modes: ['screen_reader', 'voice_navigation', 'tts', 'high_contrast', 'font_large'] },
  { key: 'hearing', icon: 'Ear', modes: ['sign_language', 'transcription', 'visual_notifications', 'text_comm'] },
  { key: 'motor', icon: 'Hand', modes: ['large_buttons', 'voice_commands', 'reduced_interaction', 'assistive_nav'] },
  { key: 'speech', icon: 'MessageSquare', modes: ['pictograms', 'tts_speak', 'assisted_sentences'] },
  { key: 'cognitive', icon: 'Brain', modes: ['simplified_ui', 'step_by_step', 'clear_instructions', 'reminders'] },
  { key: 'sensory', icon: 'Waves', modes: ['reduced_motion', 'no_animations', 'sound_off', 'visual_preparation'] },
]

export const ALL_MODES = A11Y_GROUPS.flatMap((g) => g.modes)

export const NURSE_SKILLS = ['deaf_hoh', 'sign_language', 'visual', 'motor', 'speech', 'cognitive', 'sensory', 'elderly']

export const COMM_METHODS = ['oral', 'text', 'sign_language', 'pictograms', 'voice']

export const LANGUAGES = ['ar', 'fr', 'en', 'lst']

export const REPORT_CATEGORIES = ['behavior', 'accessibility', 'communication', 'pricing', 'cancellation', 'quality', 'safety', 'technical', 'other']
