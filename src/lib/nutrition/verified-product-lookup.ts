import taiwanMcDonalds from '../../../data/food-kb/official-reference/mcdonald.json'
import taiwanMos from '../../../data/food-kb/official-reference/mos.json'
import { readFoodQuantity } from './food-quantity'

// Keep meaningful modifiers such as 套餐, 雙層, and the number of nuggets.
function productKey(label: string) {
  return label.normalize('NFKC').toLowerCase().replace(/[\s®™()]/g, '').replace(/單點/g, '')
}

const brands = [
  { reference: taiwanMcDonalds, storeNames: ['麥當勞'], productUrl: 'https://www.mcdonalds.com/tw/zh-tw/product/' },
  { reference: taiwanMos, storeNames: ['摩斯漢堡', '摩斯'], productUrl: 'https://www.mos.com.tw/menu/set_detail.aspx?id=' },
]
const products = brands.flatMap(({ reference, storeNames, productUrl }) =>
  reference.menu.filter(item => item.source_url.startsWith(productUrl)).map(item => {
    const names = [item.name, ...(item.aliases ?? [])].map(productKey)
    const brandNames = names.flatMap(name => storeNames.map(storeName => productKey(storeName) + name))
    return { item, store: reference.metadata.canonical_name, storeNames, names, brandNames }
  })
)

/** Prefer a Taiwan single-item nutrition panel only for the exact product and package. */
export function verifiedProductForQuery(query: string, storeHint?: string) {
  const text = productKey(query)
  for (const { item, store, storeNames, names, brandNames } of products) {
    if (storeHint && !storeNames.includes(productKey(storeHint))) continue
    // A generic hot dog or rice burger only identifies MOS with explicit brand context.
    const identified = store === '麥當勞' || !!storeHint || text.includes('摩斯')
    if (!identified || (!storeHint && query.trim() === store)) continue
    for (const key of [...brandNames, ...names]) {
      const remainder = text.startsWith(key) ? text.slice(key.length)
        : text.endsWith(key) ? text.slice(0, -key.length) : null
      if (remainder === null) continue
      const portion = remainder ? readFoodQuantity(remainder) : null
      if (remainder) {
        if (!portion || portion.token !== remainder) continue
        const individual = portion.unit === '個' && /1\s*個/.test(item.serving_size ?? '')
        if (portion.unit !== '份' && !individual) continue
      }
      const count = portion?.value ?? 1
      if (count <= 0) continue
      const scale = (grams: number) => Math.round(grams * count * 10) / 10
      return {
        id: (store === '麥當勞' ? 'mcd-tw-' : 'mos-tw-') + item.source_url.split(/[/=]/).pop()!.replace(/\.html$/, ''),
        name: item.name === store && query.includes('單點') ? item.name + '（單點）' : item.name,
        store,
        calories: count === 1 ? item.calories : Math.round(item.calories * count),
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
