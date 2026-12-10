import { kitchenFoods } from '../home-cooked/kitchen-reference-map'
import seedRows from '../../../../data/nutrition/p0-common-foods-seed.json'
import { P0_ITEM_OVERRIDES, applyStapleCategoryHeuristic } from './p0-alias-overrides'
import { buildServingOptions, dedupeKey, normalizeP0Name, seedRowToCommonFood } from './normalize'
import type { CommonFoodItem, P0SeedRow } from './types'
import { WHITE_RICE_CANONICAL_ID, WHITE_RICE_DEPRECATED_VARIANT_IDS } from '@/lib/nutrition/rice-portion-profile'
import { applyKitchenCatalog } from './kitchen-catalog'
import { getWholeFoodById } from '../home-cooked/whole-food-registry'
import { auditedIncompleteSeedIds } from '../home-cooked/tfda-audit-references'

function applyItemOverrides(item: CommonFoodItem): CommonFoodItem {
  const ov = P0_ITEM_OVERRIDES[item.id]
  if (!ov) return item

  const aliases = [...new Set([...item.aliases, ...(ov.aliases ?? [])])]
    .filter(alias => item.id !== WHITE_RICE_CANONICAL_ID || alias !== '白米')
  const next: CommonFoodItem = {
    ...item,
    ...ov,
    categoryServingEstimate: ov.kcalBase != null ? false : item.categoryServingEstimate,
    aliases,
  }

  if (ov.kcalBase != null && ov.kcalDefault == null) {
    const ratio =
      next.normalAmount * (next.defaultUnit === 'ml' && next.baseUnit === 'g' ? next.densityGPerMl ?? 1 : 1)
      / next.baseAmount
    next.kcalDefault = Math.round(ov.kcalBase * ratio)
    next.proteinDefault_g = Math.round((ov.proteinBase_g ?? item.proteinBase_g) * ratio * 10) / 10
    next.fatDefault_g = Math.round((ov.fatBase_g ?? item.fatBase_g) * ratio * 10) / 10
    next.carbsDefault_g = Math.round((ov.carbsBase_g ?? item.carbsBase_g) * ratio * 10) / 10
    next.sodiumDefault_mg = Math.round((ov.sodiumBase_mg ?? item.sodiumBase_mg) * ratio)
  }

  if (ov.defaultServing) next.defaultServing = ov.defaultServing
  if (ov.servingOptions) next.servingOptions = ov.servingOptions

  return applyStapleCategoryHeuristic(next)
}

function buildCatalog(): {
  byId: Map<string, CommonFoodItem>
  byNormalizedLabel: Map<string, CommonFoodItem>
  items: CommonFoodItem[]
} {
  const byId = new Map<string, CommonFoodItem>()
  const seen = new Set<string>()

  for (const row of seedRows as P0SeedRow[]) {
    if (WHITE_RICE_DEPRECATED_VARIANT_IDS.has(row.food_id)) continue
    let item = applyItemOverrides(seedRowToCommonFood(row))
    if (!P0_ITEM_OVERRIDES[row.food_id]) {
      item = applyStapleCategoryHeuristic(item)
    }
    const key = dedupeKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    byId.set(item.id, item)
  }

  // Use the same dry-weight references as photo and recipe logging.
  const dryStaples = [
    { id: 'st010', aliases: ['生米', '生白米', '白米生重', '乾白米', '白米乾重', '未煮白米', '未煮白飯', '乾米'] },
    { id: 'st011', aliases: ['生糙米', '糙米生重'] },
    { id: 'st003', aliases: ['乾燕麥片', '燕麥片乾重'] },
  ]
  for (const { id, aliases } of dryStaples) {
    const ref = getWholeFoodById(id)
    if (!ref) continue
    const portions = { foodType: 'staple' as const, defaultUnit: 'g', smallAmount: 50, normalAmount: 100, largeAmount: 150 }
    const item: CommonFoodItem = {
      ...portions, id: `ingredient_${id}`, name: ref.name_zh, category: '主食 / 乾重',
      aliases: [...ref.aliases, ...aliases], tags: [], sourceType: 'database_estimate',
      defaultServing: { amount: 100, unit: 'g' }, servingOptions: buildServingOptions(portions),
      baseAmount: 100, baseUnit: 'g', kcalBase: ref.calories_per_100, kcalDefault: ref.calories_per_100,
      proteinBase_g: ref.protein_g_per_100, proteinDefault_g: ref.protein_g_per_100,
      carbsBase_g: ref.carbs_g_per_100, carbsDefault_g: ref.carbs_g_per_100,
      fatBase_g: ref.fat_g_per_100, fatDefault_g: ref.fat_g_per_100,
      hasSodiumReference: ref.sodium_mg_per_100 != null,
      sodiumBase_mg: ref.sodium_mg_per_100 ?? 0, sodiumDefault_mg: ref.sodium_mg_per_100 ?? 0,
      supportsOilOptions: false, supportsCookingMethod: false, supportsSauce: false,
      supportsRiceAmount: false, supportsSugarLevel: false, supportsToppings: false,
      estimationAssumption: '請輸入烹煮或泡水前的乾重。',
    }
    byId.set(item.id, item)
  }

  applyKitchenCatalog(byId)

  const historicalIds = new Set(kitchenFoods.filter(food => food.replacesSearchId != null)
    .map(food => `bb_p0_${String(food.replacesSearchId).padStart(4, '0')}`))
  const items = [...byId.values()].filter(item => !historicalIds.has(item.id) && !auditedIncompleteSeedIds.includes(item.id))
  const byNormalizedLabel = new Map<string, CommonFoodItem>()
  for (const item of items) {
    for (const label of item.aliases) {
      if (label === item.name) continue
      const norm = normalizeP0Name(label)
      if (!norm || byNormalizedLabel.has(norm)) continue
      byNormalizedLabel.set(norm, item)
    }
  }
  for (const item of items) {
    const nameNorm = normalizeP0Name(item.name)
    if (nameNorm) byNormalizedLabel.set(nameNorm, item)
  }

  return { byId, byNormalizedLabel, items }
}

const catalog = buildCatalog()

export function getP0Catalog(): CommonFoodItem[] {
  return catalog.items
}

export function getP0FoodById(id: string): CommonFoodItem | null {
  return catalog.byId.get(id) ?? null
}

export function getP0FoodByNormalizedLabel(label: string): CommonFoodItem | null {
  const norm = normalizeP0Name(label)
  if (!norm) return null
  return catalog.byNormalizedLabel.get(norm) ?? null
}

export function getP0FoodBySearchId(searchId: string): CommonFoodItem | null {
  if (searchId.startsWith('p0-')) {
    return getP0FoodById(searchId.slice(3))
  }
  return getP0FoodById(searchId)
}
