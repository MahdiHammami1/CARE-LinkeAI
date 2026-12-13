export interface Picto {
  key: string
  emoji: string
  fr: string
  en: string
  ar: string
}

/** Pictogram communication board (phrases are simple, first-person, unambiguous). */
export const PICTOS: Picto[] = [
  { key: 'pain', emoji: '🤕', fr: "J'ai mal", en: 'I am in pain', ar: 'عندي وجع' },
  { key: 'fever', emoji: '🤒', fr: "J'ai de la fièvre", en: 'I have a fever', ar: 'عندي سخانة' },
  { key: 'medication', emoji: '💊', fr: 'Médicament', en: 'Medication', ar: 'دواء' },
  { key: 'water', emoji: '💧', fr: "J'ai soif", en: 'I am thirsty', ar: 'عطشان' },
  { key: 'toilet', emoji: '🚻', fr: 'Toilettes', en: 'Toilet', ar: 'حمام' },
  { key: 'cold', emoji: '🥶', fr: "J'ai froid", en: 'I am cold', ar: 'بردان' },
  { key: 'tired', emoji: '😴', fr: 'Je suis fatigué·e', en: 'I am tired', ar: 'تعبان' },
  { key: 'yes', emoji: '✅', fr: 'Oui', en: 'Yes', ar: 'نعم' },
  { key: 'no', emoji: '❌', fr: 'Non', en: 'No', ar: 'لا' },
  { key: 'wait', emoji: '⏳', fr: 'Attendez, s’il vous plaît', en: 'Please wait', ar: 'استنى من فضلك' },
  { key: 'stop', emoji: '✋', fr: 'Stop', en: 'Stop', ar: 'توقف' },
  { key: 'help', emoji: '🆘', fr: "J'ai besoin d'aide", en: 'I need help', ar: 'نحتاج مساعدة' },
  { key: 'door', emoji: '🚪', fr: 'La porte est ouverte', en: 'The door is open', ar: 'الباب محلول' },
  { key: 'knock', emoji: '📳', fr: 'Envoyez un message en arrivant, je n’entends pas la sonnette', en: 'Message me when you arrive, I cannot hear the bell', ar: 'ابعثلي ميساج كي توصل، ما نسمعش الجرس' },
  { key: 'slow', emoji: '🐢', fr: 'Parlez lentement, s’il vous plaît', en: 'Please speak slowly', ar: 'احكي بشوية من فضلك' },
  { key: 'write', emoji: '✍️', fr: 'Pouvez-vous l’écrire ?', en: 'Can you write it down?', ar: 'تنجم تكتبها؟' },
  { key: 'when', emoji: '🕒', fr: 'À quelle heure arrivez-vous ?', en: 'What time will you arrive?', ar: 'وقتاش توصل؟' },
  { key: 'thanks', emoji: '🙏', fr: 'Merci', en: 'Thank you', ar: 'يعيشك' },
]

export const pictoText = (p: Picto, lang: string) => (lang === 'ar' ? p.ar : lang === 'en' ? p.en : p.fr)

/** Assisted sentence generation from pictogram sequence (deterministic, reviewed by the sender before sending). */
export function assistedSentence(keys: string[], lang: string) {
  const parts = keys.map((k) => PICTOS.find((p) => p.key === k)).filter(Boolean).map((p) => pictoText(p!, lang))
  if (!parts.length) return ''
  const sep = lang === 'ar' ? '، ' : '. '
  return parts.join(sep) + (lang === 'ar' ? '.' : '.')
}

/** Simplified text mode: shorter sentences, no jargon (rule-based). */
export function simplify(text: string) {
  return text
    .replace(/\s*\([^)]*\)/g, '')
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
}
