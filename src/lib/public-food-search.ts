import { foodSampleChoices } from './nutrition/food-sample-choice'
import { isEstimatedFoodQuantity, readFoodQuantity } from './nutrition/food-quantity'
import { searchFoodMenu, type FoodSearchHit } from './food-search'
import { getP0FoodById, getP0FoodByNormalizedLabel } from './nutrition/p0-common-foods/catalog'
import { foodRecordDraftForQuery } from './nutrition/p0-common-foods/portion-from-query'
import { calculateFoodRecordNutrition } from './nutrition/p0-common-foods/calculate'
import { verifiedProductForQuery } from './nutrition/verified-product-lookup'
import { restaurantQuery } from './nutrition/restaurant-query'
import type { PublicFoodPortion, PublicFoodResult } from './public-food-preview'

function resultFor(hit: FoodSearchHit, query: string): PublicFoodResult | null {
  if (hit.searchSource === 'recipe') {
    const { calories, protein_g, carbs_g, fat_g, sodium_mg } = hit
    return { id: hit.id, name: hit.name, detail: hit.sourceLabel ?? '依食材資料換算', initialIndex: 0,
      portions: [{ query, label: hit.portionLabel!, calories, protein_g, carbs_g, fat_g, sodium_mg }] }
  }
  if (hit.p0FoodId) {
    const item = getP0FoodById(hit.p0FoodId)
    if (!item) return null
    // Some legacy catalogue names label a family of products. Preserve the
    // selected source sample when the visitor opens this entry in their log.
    const displayName = foodSampleChoices(item.name)?.choices.find(name =>
      getP0FoodByNormalizedLabel(name)?.id === item.id) ?? item.name
    const base = foodRecordDraftForQuery(item, query)
    const unit = base.unit.split('/')[0]
    const portions = [0.5, 1, 2].flatMap(multiplier => {
      const amount = Math.round(base.amount * multiplier * 100) / 100
      const label = `${amount} ${unit}`
      const reviewQuery = `${displayName} ${amount}${unit}`
      const draft = foodRecordDraftForQuery(item, reviewQuery)
      // Offer only portions that the signed-in food entry understands identically.
      if (draft.amount !== amount || draft.unit !== base.unit) return []
      const { calories, protein_g, carbs_g, fat_g, sodium_mg } = calculateFoodRecordNutrition(item, draft)
      return [{ label, query: reviewQuery, calories, protein_g, carbs_g, fat_g, sodium_mg: item.hasSodiumReference ? sodium_mg : undefined }]
    })
    if (!portions.length) return null
    return { id: hit.id, name: displayName, detail: `${item.category} · ${hit.sourceLabel ?? '資料庫估算'}`, sourceUrl: item.referenceUrl, portions,
      initialIndex: Math.max(0, portions.findIndex(p => p.label === `${base.amount} ${unit}`)) }
  }

  const exact = verifiedProductForQuery(query)
  const product = exact ?? verifiedProductForQuery(hit.name, hit.store)
  if (!product || product.id !== hit.id) return null
  const portions: PublicFoodPortion[] = []
  const current = product.reference_serving.servings
  const counts = [...new Set([0.5, 1, 2, current])].sort((a, b) => a - b)
  for (const count of counts) {
    const reviewQuery = `${product.store} ${product.name} ${count}份`
    const choice = verifiedProductForQuery(reviewQuery)
    if (choice?.id !== product.id) continue
    const { calories, protein_g, carbs_g, fat_g, sodium_mg } = choice
    portions.push({ label: `${count} 份`, query: reviewQuery, calories, protein_g, carbs_g, fat_g, sodium_mg: sodium_mg ?? undefined })
  }
  if (!portions.length) return null
  return { id: hit.id, name: product.name, detail: `${product.store} · ${product.serving_size || '每份'} · 官方標示`,
    exactBrandedPortion: Boolean(exact?.portionLabel && restaurantQuery(query)),
    sourceUrl: product.source_url, portions, initialIndex: Math.max(0, portions.findIndex(p => p.label === `${current} 份`)) }
}

export function searchPublicFoods(query: string): PublicFoodResult[] {
  const samples = foodSampleChoices(query)
  if (samples) {
    const quantity = readFoodQuantity(query)
    if (isEstimatedFoodQuantity(query) || (quantity && quantity.unit !== 'g')) return []
    return samples.choices.flatMap(name => {
      const option = name + (quantity ? ' ' + quantity.token : '')
      const hit = searchFoodMenu(option, 1)[0]
      const result = hit && resultFor(hit, option)
      return result ? [result] : []
    })
  }
  const hits = searchFoodMenu(query, 12)
  // A generic dish template has no independently identified serving here. Visitors must select a named record.
  return hits.flatMap(hit => {
    const result = resultFor(hit, query)
    return result ? [result] : []
  }).slice(0, 5)
}
