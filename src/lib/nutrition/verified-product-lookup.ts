import taiwanMcDonalds from '../../../data/food-kb/official-reference/mcdonald.json'
import taiwanKfc from '../../../data/food-kb/official-reference/kfc.json'
import taiwanMos from '../../../data/food-kb/official-reference/mos.json'
import taiwanWutau from '../../../data/food-kb/official-reference/wutau.json'
import { canonicalRestaurantName, restaurantQuery } from './restaurant-query'
import { readFoodQuantity } from './food-quantity'

// Keep meaningful modifiers such as 套餐, 雙層, and the number of nuggets.
function productKey(label: string) {
  return label.normalize('NFKC').toLowerCase().replace(/[\s®™()]/g, '').replace(/單點/g, '')
}

const brands = [
  { idPrefix: 'mcd-tw-', reference: taiwanMcDonalds, storeNames: ['麥當勞'], productUrl: 'https://www.mcdonalds.com/tw/zh-tw/product/' },
  { idPrefix: 'mos-tw-', reference: taiwanMos, storeNames: ['摩斯漢堡', '摩斯'], productUrl: 'https://www.mos.com.tw/menu/set_detail.aspx?id=' },
  { idPrefix: 'kfc-tw-', reference: taiwanKfc, sharedPage: true, storeNames: ['肯德基', 'kfc'], productUrl: 'https://blog.kfcclub.com.tw/25NnLInfor' },
  { idPrefix: 'wutau-tw-', reference: taiwanWutau, sharedPage: true, storeNames: ['悟饕池上飯包', '悟饕'], productUrl: 'https://wu-tau.tw/product.php' },
]
const products = brands.flatMap(({ idPrefix, reference, storeNames, productUrl, sharedPage }) =>
  reference.menu.filter(item => item.source_url.startsWith(productUrl)).map(item => {
    const names = [item.name, ...(item.aliases ?? [])].map(productKey)
    const brandNames = names.flatMap(name => storeNames.map(storeName => productKey(storeName) + name))
    // Multiple products can share a single nutrition sheet. Their names identify individual entries.
    const id = idPrefix + (sharedPage ? item.name : item.source_url.split(/[/=]/).pop()!.replace(/\.html$/, ''))
    return { id, item, store: reference.metadata.canonical_name, storeNames, names, brandNames }
  })
)

/** Each row is a reviewed, exact single-product label, grouped by its Taiwanese chain. */
export const verifiedMenuChoices = products.map(({ id, item, store }) => ({
  id, store, name: item.name, serving: item.serving_size,
}))
export type VerifiedMenuProduct = NonNullable<ReturnType<typeof verifiedProductForQuery>>

/** Prefer a Taiwan single-item nutrition panel only for the exact product and package. */
export function verifiedProductForQuery(query: string, storeHint?: string) {
  const order = restaurantQuery(query)
  const hint = canonicalRestaurantName(storeHint)
  if (hint && order && hint !== order.store) return null
  const requestedStore = hint || order?.store
  const text = productKey(order?.foodName ?? query) || productKey(query)
  for (const { id, item, store, storeNames, names, brandNames } of products) {
    if (requestedStore && requestedStore !== canonicalRestaurantName(store)) continue
    // The bento panel includes rice and sides; a side order can use the same menu name.
    if (item.serving_size?.includes('含飯與原配菜') && /單點/.test(query)) continue
    // Product names shared across chains need an explicit brand or the selected store.
    const identified = (store === '麥當勞' && /^(大麥克|麥香|麥克雞塊)/.test(item.name)) || !!requestedStore || storeNames.some(name => text.includes(name))
    if (!identified || (!storeHint && query.trim() === store)) continue
    for (const key of [...brandNames, ...names]) {
      const remainder = text.startsWith(key) ? text.slice(key.length)
        : text.endsWith(key) ? text.slice(0, -key.length) : null
      if (remainder === null) continue
      const portion = remainder ? readFoodQuantity(remainder) : null
      if (remainder) {
        if (!portion || portion.token !== remainder) continue
        const individual = portion.unit === '個' && /1\s*個/.test(item.serving_size ?? '')
        const box = portion.unit === '盒' && /1\s*盒/.test(item.serving_size ?? '')
        if (portion.unit !== '份' && !individual && !box) continue
      }
      const count = portion?.value ?? 1
      if (count <= 0) continue
      const scale = (grams: number) => Math.round(grams * count * 10) / 10
      return {
        id,
        name: item.name === store && query.includes('單點') ? item.name + '（單點）' : item.name,
        store,
        calories: count === 1 ? item.calories : Math.round(item.calories * count),
        protein_g: scale(item.protein),
        carbs_g: scale(item.carbs),
        fat_g: scale(item.fat),
        fiber_g: item.fiber == null ? null : scale(item.fiber),
        sugar_g: item.sugar == null ? null : scale(item.sugar),
        sodium_mg: item.sodium == null ? null : scale(item.sodium),
        reference_serving: {
          servings: count,
          macros: { calories: item.calories, protein: item.protein, fat: item.fat, carbs: item.carbs,
            fiber: item.fiber, sugar: item.sugar, sodium: item.sodium },
        },
        source_url: item.source_url,
        serving_size: item.serving_size,
        confidence: 1,
        source: 'food_kb' as const,
        nutritionSourceType: 'official' as const,
        portionLabel: portion?.token,
      }
    }
  }
  return null
}
