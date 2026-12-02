import { isEstimatedFoodQuantity, readFoodQuantity } from '../food-quantity'
import { kitchenFoods } from '../home-cooked/kitchen-reference-map'
import { getWholeFoodById } from '../home-cooked/whole-food-registry'
import { normalizeP0Name } from '../p0-common-foods/normalize'
import { wholeFoodSearchCandidates } from './whole-food-candidates'
import type { SearchV2Outcome } from './types'

const photoReferences = kitchenFoods.flatMap(item => {
  const food = item.photoPreparation && getWholeFoodById(item.ref)
  if (!food || !item.photoPreparation) return []
  const aliases = [food.name_zh, ...food.aliases, ...(item.aliases ?? [])]
  return [{ food, raw: item.photoPreparation === 'raw', labels: new Set(aliases.map(normalizeP0Name)) }]
})
const steamedEggId = 'me-tfda-steamed'
const steamedEggChoices = ['me-tfda-steamed-rice-cooker', 'me-tfda-steamed-retail', steamedEggId]

/** An exact, state-qualified sample can establish the food without inventing a portion. */
export function auditedKitchenPhotoOutcome(label: string): SearchV2Outcome | undefined {
  const quantity = readFoodQuantity(label)
  const name = normalizeP0Name(quantity?.name ?? label)
  const reference = photoReferences.find(item => item.labels.has(name))
  if (!reference) return
  const { food } = reference
  const genericSteamedEgg = food.id === steamedEggId && name !== normalizeP0Name(food.name_zh)
  const portionToken = isEstimatedFoodQuantity(label) ? '' : quantity?.token ?? ''
  const ids = genericSteamedEgg ? steamedEggChoices : [food.id]
  const candidates = ids.flatMap(id => {
    const record = getWholeFoodById(id)
    if (!record) return []
    return wholeFoodSearchCandidates(record.name_zh + portionToken).filter(item => item.id === 'wholefood-' + id)
  })
  if (!candidates.length) return

  const missingRawState = reference.raw && !name.includes('生')
  if (genericSteamedEgg || missingRawState) {
    return { query: label, level: 'B', action: 'pick_candidate', candidates,
      explanation: genericSteamedEgg ? '請選「電鍋蒸蛋（蛋水等重）」、「市售蒸蛋」或「蒸蛋（樣品平均）」，再確認吃下的重量。'
        : '請確認是否為下列生重可食部。可在名稱前加「生」，若已煮熟請補上料理方式與食用重量。' }
  }

  const selected = candidates[0]!
  const declared = selected.portion_basis === 'declared' && selected.nutrition_confidence === 'A'
  return { query: label, level: declared ? 'A' : 'B', action: declared ? 'create_official' : 'pick_candidate',
    official_record: selected, candidates, explanation: selected.explanation }
}
