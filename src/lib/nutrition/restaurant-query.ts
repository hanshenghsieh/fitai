import stores from '../../../data/food-kb/top300-allowlist.json'
import { normalizeBrandName } from '../food-kb/normalize'

const restaurantTypes = new Set(['chain_restaurant', 'local_restaurant', 'cafe', 'drink_shop', 'street_food', 'delivery_only'])
const storeKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, '')
const names = new Map<string, string>()
for (const entry of stores.entries) {
  if (!restaurantTypes.has(entry.source_type)) continue
  const canonical = normalizeBrandName(entry.canonical_name)
  for (const name of [entry.canonical_name, entry.input_name, ...entry.search_aliases]) {
    // Discovery aliases may be food categories (e.g. 咖哩). Only a brand spelling may claim a query.
    const key = storeKey(name)
    const overlapsBrand = [entry.canonical_name, entry.input_name].some(brand =>
      storeKey(brand).includes(key) || key.includes(storeKey(brand)) || storeKey(brand).startsWith(key.slice(0, 2)))
    if (key.length >= 2 && (overlapsBrand || /[a-z]/i.test(name))) names.set(key, canonical)
  }
}
for (const short of ['摩斯', '肯德基', 'KFC', '星巴克', 'Starbucks']) names.set(storeKey(short), normalizeBrandName(short))
names.set('麥當勞', '麥當勞')
names.set('漢堡王', '漢堡王')
// Supermarket food courts also need a brand boundary; never borrow another kitchen.
for (const name of ['Costco', '好市多', '好市多熟食']) names.set(storeKey(name), '好市多熟食')

function prefixPattern(key: string) {
  return Array.from(key, char => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join("[\\s’']*") + (/[a-z]$/i.test(key) ? '(?![a-z])' : '')
}
const chainPrefix = new RegExp('^(' + [...names.keys()].sort((a, b) => b.length - a.length).map(prefixPattern).join('|') + ')', 'iu')

export function canonicalRestaurantName(name?: string) {
  return name && (names.get(storeKey(name)) ?? normalizeBrandName(name))
}

export function restaurantQuery(query: string, storeHint?: string) {
  const trimmed = query.normalize('NFKC').trim()
  const match = trimmed.match(chainPrefix)
  if (!match) {
    const hint = storeHint && names.get(storeKey(storeHint))
    return hint && trimmed ? { store: hint, foodName: trimmed } : null
  }
  const remainder = trimmed.slice(match[0].length).replace(/^[\s·:：-]+/u, '')
  if (!remainder) return null
  const store = names.get(storeKey(match[1]!))!
  return { store, foodName: /^(套餐|單點)$/.test(remainder) ? trimmed : remainder }
}

/** Compare what the customer ordered, retaining ingredients, package, sides and customizations. */
function servingKey(name: string) {
  const food = (restaurantQuery(name)?.foodName ?? name).normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  const size = food.match(/^(特大|超大|大|中|小)杯(.+)$/u)
  return size ? size[2] + '(' + size[1] + ')' : food
}

export function sameRestaurantServing(request: string, candidate: string) {
  return servingKey(request) === servingKey(candidate)
}
