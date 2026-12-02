import { readFoodQuantity } from '../food-quantity'
import { listWholeFoods } from '../home-cooked/whole-food-registry'
import type { WholeFoodReference } from '../home-cooked/types'
import type { SearchV2Candidate } from './types'
import { wholeFoodSearchCandidates } from './whole-food-candidates'

const plainPreparation = /^(?:(?:新鮮|去皮|帶皮|去籽|去芯|去核|生|熟|水煮|汆燙|川燙|燙熟|煮熟|蒸熟|清蒸|燙|蒸|切(?:成)?(?:小朵|小塊|大塊|細絲|薄片|塊|段|片|丁|條|絲)|小朵|分朵|[、，,／/]))*$/u
const cooked = /熟|煮|蒸|燙/u

function compact(label: string): string {
  return label.normalize('NFKC').replace(/[()\s]/g, '')
}

function isProduce(food: WholeFoodReference): boolean {
  return !food.edible_fraction && (food.category === 'veg' || /^(?:四季豆|豌豆莢|毛豆仁)[（(]/u.test(food.name_zh))
}

const produce = listWholeFoods().filter(isProduce).map(food => ({
  food,
  labels: [...new Set([food.name_zh, ...food.aliases].map(compact))],
}))
const produceIds = new Set(produce.map(({ food }) => 'wholefood-' + food.id))

/** Each character must belong to a reference name or a preparation that does not add ingredients. */
function matchScore(name: string, { food, labels }: typeof produce[number]): number {
  if (food.state?.startsWith('熟') && !cooked.test(name)) return 0
  if (food.state?.startsWith('生') && cooked.test(name)) return 0
  if (food.name_zh.includes('去皮') && !name.includes('去皮')) return 0
  if (food.name_zh.includes('帶皮') && !name.includes('帶皮')) return 0
  if (name.includes('帶皮') && !food.name_zh.includes('帶皮')) return 0
  let best = 0
  for (const label of labels) {
    const at = name.indexOf(label)
    if (label.length < 2 || at < 0) continue
    if (!plainPreparation.test(name.slice(0, at)) || !plainPreparation.test(name.slice(at + label.length))) continue
    // Prefer a specific edible-preparation record, e.g. peeled apple.
    const specificity = food.name_zh.includes('去皮') && name.includes('去皮') ? 10 : 0
    best = Math.max(best, label.length + specificity)
  }
  return best
}

export function photoProduceReferences(label: string, candidates: SearchV2Candidate[]) {
  const quantity = readFoodQuantity(label)
  const name = compact(quantity?.name ?? label)
  let best: WholeFoodReference | undefined
  let score = 0
  for (const entry of produce) {
    const next = matchScore(name, entry)
    if (next > score) {
      best = entry.food
      score = next
    }
  }
  const id = best && 'wholefood-' + best.id
  const match = id && candidates.find(candidate => candidate.id === id)
  const selected = match || (best && wholeFoodSearchCandidates(best.name_zh + (quantity?.token ?? '')).find(item => item.id === id))
  // Other sources can still return an exact prepared dish. A fuzzy whole produce
  // record must not supply the whole dish when its dressing or method was unmatched.
  const eligible = candidates.filter(item => !produceIds.has(item.id) || item.id === selected?.id)
  if (selected && !eligible.includes(selected)) eligible.push(selected)
  return { eligible, selected }
}
