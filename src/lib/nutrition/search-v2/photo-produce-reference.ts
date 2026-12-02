import { isEstimatedFoodQuantity, readFoodQuantity } from '../food-quantity'
import { isPlainProducePreparation, listWholeFoods } from '../home-cooked/whole-food-registry'
import type { WholeFoodReference } from '../home-cooked/types'
import type { SearchV2Candidate } from './types'
import { wholeFoodSearchCandidates } from './whole-food-candidates'

const moistPreparation = /熟|煮|蒸|燙|泡發/u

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
  // These samples have explicit parts and preparation. Exact matches already
  // go through auditedKitchenPhotoOutcome, which also asks about raw weight.
  if (food.exact_name_only) return 0
  const hydratedOrCooked = moistPreparation.test(name)
  if (food.state?.startsWith('熟') && !hydratedOrCooked) return 0
  if (food.state?.startsWith('生') && hydratedOrCooked) return 0
  if (food.state?.startsWith('乾') && (hydratedOrCooked || !/乾|干/.test(name))) return 0
  if (Boolean(food.state?.startsWith('冷凍')) !== name.includes('冷凍')) return 0
  const edibleParts = ['去皮', '去籽'].filter(part => food.name_zh.includes(part))
  if (edibleParts.some(part => !name.includes(part))) return 0
  if (food.name_zh.includes('帶皮') && !name.includes('帶皮')) return 0
  if (name.includes('帶皮') && !food.name_zh.includes('帶皮')) return 0
  let best = 0
  for (const label of labels) {
    const at = name.indexOf(label)
    if (label.length < 2 || at < 0) continue
    // A noun suffix may describe a fresh cut (西瓜塊, 鳳梨丁). A bare “片” can also mean a dried snack.
    let suffix = name.slice(at + label.length)
    suffix = suffix.replace(/^(?:小塊|塊|丁)/u, '')
    if (food.id.startsWith('fr') && /去皮|去籽|新鮮/u.test(name)) suffix = suffix.replace(/^片/u, '')
    if (!isPlainProducePreparation(name.slice(0, at)) || !isPlainProducePreparation(suffix)) continue
    // Prefer a specific edible-preparation record, e.g. peeled apple.
    const specificity = edibleParts.length * 10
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
  const approximate = isEstimatedFoodQuantity(label)
  const match = !approximate && id && candidates.find(candidate => candidate.id === id)
  const selected = match || (best && wholeFoodSearchCandidates(best.name_zh + (approximate ? '' : quantity?.token ?? '')).find(item => item.id === id))
  // Other sources can still return an exact prepared dish. A fuzzy whole produce
  // record must not supply the whole dish when its dressing or method was unmatched.
  const eligible = candidates.filter(item => !produceIds.has(item.id) || item === selected)
  if (selected && !eligible.includes(selected)) eligible.push(selected)
  return { eligible, selected }
}
