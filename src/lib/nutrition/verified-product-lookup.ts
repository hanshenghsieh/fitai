import taiwanMcDonalds from '../../../data/food-kb/official-reference/mcdonald.json'
import { readFoodQuantity } from './food-quantity'

// Keep meaningful modifiers such as 套餐, 雙層, and the number of nuggets.
function productKey(label: string) {
  return label.normalize('NFKC').toLowerCase().replace(/[\s®™()]/g, '').replace(/單點/g, '')
}

const store = taiwanMcDonalds.metadata.canonical_name
const products = taiwanMcDonalds.menu.flatMap(item => {
  if (!item.source_url.startsWith('https://www.mcdonalds.com/tw/zh-tw/product/')) return []
  const names = [item.name, ...(item.aliases ?? [])].flatMap(name => [name, store + name])
  return [{ item, keys: names.map(productKey) }]
})

/** Prefer a Taiwan single-item nutrition panel only for the exact product and package. */
export function verifiedProductForQuery(query: string, storeHint?: string) {
  if (storeHint && productKey(storeHint) !== productKey(store)) return null
  const text = productKey(query)
  for (const { item, keys } of products) {
    for (const key of keys) {
      const remainder = text.startsWith(key) ? text.slice(key.length)
        : text.endsWith(key) ? text.slice(0, -key.length) : null
      if (remainder === null) continue
      const portion = remainder ? readFoodQuantity(remainder) : null
      if (remainder && (!portion || portion.unit !== '份' || portion.token !== remainder)) continue
      const count = portion?.value ?? 1
      if (count <= 0) continue
      const scale = (grams: number) => Math.round(grams * count * 10) / 10
      return {
        id: 'mcd-tw-' + item.source_url.split('/').pop()!.replace(/\.html$/, ''),
        name: item.name,
        store,
        calories: portion ? Math.round(item.calories * count) : item.calories,
        protein_g: scale(item.protein),
        carbs_g: scale(item.carbs),
        fat_g: scale(item.fat),
        confidence: 1,
        source: 'food_kb' as const,
        portionLabel: portion?.token,
      }
    }
  }
  return null
}
