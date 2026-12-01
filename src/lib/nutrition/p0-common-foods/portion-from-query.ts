import { readFoodQuantity } from '../food-quantity'
import { resolveWhiteRicePortion, WHITE_RICE_CANONICAL_ID, WHITE_RICE_PORTIONS } from '../rice-portion-profile'
import { defaultFoodRecordDraft, inferPresetFromAmount } from './calculate'
import { normalizeP0Name } from './normalize'
import type { CommonFoodItem } from './types'

/** Only apply a quantity to the food it actually describes. */
export function portionFromQuery(item: CommonFoodItem, query: string) {
  const quantity = readFoodQuantity(query)
  const isRice = item.id === WHITE_RICE_CANONICAL_ID
  if (!quantity) {
    if (!isRice) return null
    const rice = resolveWhiteRicePortion(query)
    return { amount: rice.amount, unit: 'g', label: rice.label }
  }

  const name = normalizeP0Name(quantity.name)
  if (![item.name, ...item.aliases].some(alias => normalizeP0Name(alias) === name)) return null
  const { value, unit, token } = quantity
  if (isRice && unit === '碗') {
    return { amount: value * WHITE_RICE_PORTIONS.bowl.amount, unit: 'g', label: token }
  }
  if (unit === 'g' || unit === 'ml') {
    const knownDensity = unit === 'ml' && item.baseUnit === 'g' && item.densityGPerMl != null
    if (!knownDensity && !item.baseUnit.toLowerCase().split('/').includes(unit)) return null
    return { amount: value, unit, label: `${value}${unit}` }
  }
  if (item.defaultUnit.split('/').includes(unit)) {
    return { amount: value, unit: item.defaultUnit, label: token }
  }
  if (unit === '份') {
    return { amount: value * item.normalAmount, unit: item.defaultUnit, label: token }
  }
  return null
}

export function foodRecordDraftForQuery(item: CommonFoodItem, query: string, portion = portionFromQuery(item, query)) {
  const draft = defaultFoodRecordDraft(item)
  if (!portion) return draft
  return {
    ...draft,
    amount: portion.amount,
    unit: portion.unit,
    portionPreset: portion.unit === item.defaultUnit ? inferPresetFromAmount(item, portion.amount) : 'custom' as const,
  }
}
