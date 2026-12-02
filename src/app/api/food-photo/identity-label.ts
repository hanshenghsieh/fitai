import type { FoodPhotoParseSchema } from '@/lib/claude/schemas'
import { normalizePhotoIdentityLabel, photoIdentityNeedsReview } from '@/lib/nutrition/photo-identity'

export { normalizePhotoIdentityLabel } from '@/lib/nutrition/photo-identity'

type ParsedPhoto = ReturnType<typeof FoodPhotoParseSchema.parse>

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
