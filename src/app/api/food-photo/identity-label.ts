import type { FoodPhotoParseSchema } from '@/lib/claude/schemas'
import { PHOTO_IDENTITY_REVIEW, photoIdentityNeedsReview } from '@/lib/nutrition/photo-identity'

type ParsedPhoto = ReturnType<typeof FoodPhotoParseSchema.parse>

const subject = '(?:主體(?:身[分份])?|(?:主要?|核心)?(?:食材|原料|材料|成分|配料|主料|食物|飲品)(?:的?(?:種類|類型|身[分份]|基底))?|種類|身[分份]|品項|基底)'
const uncertainty = '(?:(?:尚|仍)?(?:未(?:能)?|待|需(?:要)?|有待|無法)(?:確認|確定|辨認|辨識|辨別)|(?:尚|仍)?(?:不明(?:確)?|未知|不確定))'
const identityNote = new RegExp(`^(?:${subject}(?:為)?${uncertainty}|${uncertainty}${subject})$`, 'u')
const englishNote = /^(?:(?:main\s+)?(?:ingredients?|food\s+type|identity|drink\s+base)\s+(?:unconfirmed|unknown|uncertain|not\s+confirmed)|(?:unconfirmed|unknown|uncertain)\s+(?:main\s+)?(?:ingredients?|food\s+type|identity|drink\s+base))$/i

function isIdentityNote(text: string) {
  const note = text.trim()
  return identityNote.test(note.replace(/[\s:：]/g, '')) || englishNote.test(note)
}

// Normalize only an explicit qualifier in a food name. A comment about an
// unmeasured sauce or a nearby prop is a separate visual observation.
export function normalizePhotoIdentityLabel(label: string): string {
  const withMarkers = label.replace(/[^\S\n]*[（(【\[]([^()（）【】\[\]]{1,80})[）)】\]]/g, (original, note: string) =>
    isIdentityNote(note) ? PHOTO_IDENTITY_REVIEW : original)
  if (isIdentityNote(withMarkers)) return '食物' + PHOTO_IDENTITY_REVIEW
  return withMarkers.replace(/(?:[,，、;；:：—]\s*|\s+)([^,，、;；:：—()（）]+)$/u, (original, note: string) =>
    isIdentityNote(note) ? PHOTO_IDENTITY_REVIEW : original)
}

export function normalizeFoodPhotoResponse(data: ParsedPhoto): ParsedPhoto {
  const dishName = data.dish_name && normalizePhotoIdentityLabel(data.dish_name)
  const uncertainSingleDish = data.is_composite_dish && data.items.length === 1 && dishName && photoIdentityNeedsReview(dishName)
  const items = data.items.map(item => {
    const name = normalizePhotoIdentityLabel(item.name)
    return photoIdentityNeedsReview(name) || uncertainSingleDish
      ? { ...item, name, confidence: 'low' as const }
      : item
  })
  return { ...data, dish_name: dishName, items }
}
