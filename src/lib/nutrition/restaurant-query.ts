import { normalizeBrandName } from '../food-kb/normalize'

const chainPrefix = /^(麥當勞|mcdonald['’]?s|摩斯漢堡|摩斯|肯德基|kfc|漢堡王|burger\s*king|星巴克|starbucks)\s*/i
const brands: Record<string, string> = { mcdonalds: '麥當勞', burgerking: '漢堡王' }

export function restaurantQuery(query: string, storeHint?: string) {
  const trimmed = query.trim()
  const match = trimmed.match(chainPrefix)
  if (!match) {
    const hint = storeHint?.trim().match(chainPrefix)
    if (!hint || hint[0] !== storeHint?.trim() || !trimmed) return null
    const token = hint[1]!.toLowerCase().replace(/[\s’']/g, '')
    return { store: brands[token] ?? normalizeBrandName(token), foodName: trimmed }
  }
  const remainder = trimmed.slice(match[0].length).trim()
  if (!remainder) return null
  const token = match[1]!.toLowerCase().replace(/[\s’']/g, '')
  return {
    store: brands[token] ?? normalizeBrandName(token),
    // In 摩斯漢堡套餐, 漢堡 names both the chain and the food.
    foodName: /^(套餐|單點)$/.test(remainder) ? trimmed : remainder,
  }
}

function declaredSize(label: string): string | undefined {
  return label.match(/(特大|超大|大|中|小)(?:杯|份|薯)|[（(](特大|超大|大|中|小)[）)]/)?.slice(1).find(Boolean)
}

/** These words change the serving. Category similarity cannot establish an equivalent value. */
export function sameRestaurantServing(request: string, candidate: string) {
  const key = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
  const requestedName = key(request)
  const candidateName = key(restaurantQuery(candidate)?.foodName ?? candidate)
  // A shared trailing category (雞腿堡) cannot identify a recipe (咔啦脆雞腿堡), in either direction.
  if (candidateName !== requestedName && (candidateName.endsWith(requestedName) || requestedName.endsWith(candidateName))) {
    return false
  }
  const requestedSize = declaredSize(request)
  if (requestedSize && requestedSize !== declaredSize(candidate)) return false
  const combo = /套餐|組合餐|(?:[+＋]|搭配)\s*(?:[大中小]?薯|飲料|飲品|可樂|沙拉)/
  if (combo.test(request) !== combo.test(candidate)) return false
  return ['雙層', '三層', '藜麥', '無糖', '燕麥奶'].every(label =>
    !request.includes(label) || candidate.includes(label)
  )
}
