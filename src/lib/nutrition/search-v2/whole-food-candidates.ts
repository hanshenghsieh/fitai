/**
 * Whole-food / generic-ingredient candidates for the search-v2 matcher.
 *
 * Root cause of the "egg accuracy" bug: collectClientCandidates only ever
 * searched restaurant/convenience-store menu items (food-menu-lookup.ts) and
 * Food DNA templates — never the per-100g ingredient database that already
 * exists for the home-cooked meal builder (whole-food-registry.ts /
 * ingredient-db.json). A basic query like "蛋" or "雞蛋" has no clean entry in
 * either of those two sources, so it fell through to weak fuzzy-substring
 * matches against unrelated composite dishes (e.g. "雞蛋起司潛艇堡"). This
 * file reuses the same accurate, sourced ingredient data for free-text /
 * photo queries, with basic quantity parsing ("1顆", "100g") so a count-based
 * query is converted to grams before scaling from the per-100g reference —
 * never treating "1 顆" as if it were "100g".
 */
import { LIQUID_OIL_GRAMS_PER_ML, liquidKitchenOil } from '../home-cooked/kitchen-reference-map'
import { meatWeightClarification } from '../home-cooked/meat-weight'
import { readFoodQuantity } from '@/lib/nutrition/food-quantity'
import { CATEGORY_PORTION_GRAMS } from '@/lib/nutrition/home-cooked/meal-portion-presets'
import { WHITE_RICE_PORTIONS } from '@/lib/nutrition/rice-portion-profile'
import { isCompositeMealLabel } from '@/lib/nutrition/home-cooked/parse-meal-label'
import { getWholeFoodById, resolveWholeFoodLabel } from '@/lib/nutrition/home-cooked/whole-food-registry'
import type { WholeFoodReference } from '@/lib/nutrition/home-cooked/types'
import type { NutritionMacros, SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

/** Defensive ceiling — an ad-hoc single-food query should never resolve to a multi-kilogram portion. */
const MAX_PLAUSIBLE_GRAMS = 1000
const MAX_PLAUSIBLE_PIECES = 20
/** Reference scale shown when no quantity is known and the food has no vetted piece weight. */
const REFERENCE_GRAMS = 100
const TFDA_DATASET_URL = 'https://data.gov.tw/dataset/8543'

export interface ParsedFoodQuantity {
  grams: number
  /** False when the query text had no explicit amount. */
  explicit: boolean
  /** Set when a parsed amount looked implausible and was clamped back to a safe default. */
  clamped: boolean
  /**
   * True when we could not resolve a real portion (no explicit amount, and
   * this food has no vetted grams_per_piece) — `grams` is just the per-100g
   * reference scale, not an actual estimated serving. Callers must not
   * present this as a confident answer.
   */
  unresolved: boolean
}

/**
 * Reads an explicit gram or count quantity out of free text (e.g. "2顆蛋",
 * "100g雞蛋"). A bare count ("1顆") only resolves to a real gram amount when
 * the matched food has a vetted `grams_per_piece` — foods without one (most
 * of the 500+ row ingredient DB, since only eggs have been vetted so far)
 * fall back to `unresolved: true` instead of guessing a generic 50g, which
 * previously produced silently-wrong small portions for things like rice,
 * apples, or soy milk (a 50g "banana" is less than half a real one).
 */
export function parseFoodQuantityGrams(
  query: string,
  food: Partial<Pick<WholeFoodReference, 'grams_per_piece' | 'id' | 'reference_serving_g' | 'category' | 'state' | 'density_g_per_ml'>>
): ParsedFoodQuantity {
  const portion = readFoodQuantity(query)
  if (portion) {
    const pieceUnit = /^(?:顆|個|粒|塊|支|片)$/.test(portion.unit)
    let grams: number | undefined
    const perMl = /100\s*ml/i.test(food.state ?? '')
    if (portion.unit === (perMl ? 'ml' : 'g')) grams = portion.value
    else if (portion.unit === 'ml' && food.density_g_per_ml) grams = portion.value * food.density_g_per_ml
    else if (liquidKitchenOil(food.id) && (portion.unit === 'ml' || portion.unit === '茶匙' || portion.unit === '大匙')) {
      const milliliters = portion.value * (portion.unit === '茶匙' ? 5 : portion.unit === '大匙' ? 15 : 1)
      grams = milliliters * LIQUID_OIL_GRAMS_PER_ML
    }
    else if (pieceUnit && food.grams_per_piece != null) grams = portion.value * food.grams_per_piece
    else if (portion.unit === '碗' && food.id === 'st001') {
      grams = portion.value * WHITE_RICE_PORTIONS.bowl.amount
    }
    if (grams !== undefined) {
      const plausible = grams > 0 && grams <= MAX_PLAUSIBLE_GRAMS
        && (!pieceUnit || portion.value <= MAX_PLAUSIBLE_PIECES)
      if (plausible) return { grams, explicit: true, clamped: false, unresolved: false }
      return { grams: food.grams_per_piece ?? REFERENCE_GRAMS, explicit: true, clamped: true, unresolved: true }
    }
    return { grams: REFERENCE_GRAMS, explicit: true, clamped: false, unresolved: true }
  }
  if (food.grams_per_piece != null) {
    return { grams: food.grams_per_piece, explicit: false, clamped: false, unresolved: false }
  }
  const reference = food.reference_serving_g ?? (food.category === 'fat' ? CATEGORY_PORTION_GRAMS.fat.normal : REFERENCE_GRAMS)
  return { grams: reference, explicit: false, clamped: false, unresolved: true }
}

function sourceUrl(food: WholeFoodReference): string | undefined {
  return food.source_url ?? (food.source?.endsWith(TFDA_DATASET_URL) ? TFDA_DATASET_URL : undefined)
}

function nutrientReference(food: WholeFoodReference): NutritionMacros {
  return {
    calories: food.calories_per_100, protein: food.protein_g_per_100, fat: food.fat_g_per_100,
    carbs: food.carbs_g_per_100, fiber: food.fiber_g_per_100 ?? null,
    sugar: food.sugar_g_per_100 ?? null, sodium: food.sodium_mg_per_100 ?? null,
  }
}

function macrosAtGrams(reference: NutritionMacros, grams: number): NutritionMacros {
  const factor = grams / 100
  const scaled = (value: number | null, precision = 10) =>
    value === null ? null : Math.round(value * factor * precision) / precision
  return {
    calories: scaled(reference.calories, 1), protein: scaled(reference.protein),
    fat: scaled(reference.fat), carbs: scaled(reference.carbs), fiber: scaled(reference.fiber),
    sugar: scaled(reference.sugar), sodium: scaled(reference.sodium, 1),
  }
}

/** Reweigh the original ingredient once, without multiplying the rounded display portion. */
export function reweighWholeFood(candidate: SearchV2Candidate, grams: number): NutritionMacros | undefined {
  if (!candidate.id.startsWith('wholefood-') || candidate.estimate_provenance || !candidate.estimated_weight_g) return
  if (candidate.macros_per_100g) return macrosAtGrams(candidate.macros_per_100g, grams)

  // Older snapshots saved only the first portion. Reuse the local sample only
  // when its source and all previously displayed nutrients still match.
  const food = getWholeFoodById(candidate.id.slice('wholefood-'.length))
  if (!food || food.edible_fraction || /100\s*ml/i.test(food.state ?? '') ||
      candidate.nutrition_source !== (food.source ?? '食材資料庫') ||
      (candidate.nutrition_source_url && candidate.nutrition_source_url !== sourceUrl(food))) return
  const base = nutrientReference(food)
  const original = macrosAtGrams(base, candidate.estimated_weight_g)
  if ((Object.keys(original) as (keyof NutritionMacros)[]).some(key => original[key] !== candidate.macros[key])) return
  return macrosAtGrams(base, grams)
}

export function wholeFoodSearchCandidates(query: string): SearchV2Candidate[] {
  const trimmed = query.trim()
  if (!trimmed || isCompositeMealLabel(trimmed)) return []

  const portion = readFoodQuantity(trimmed)
  if (portion?.unit === 'g' && meatWeightClarification(portion.name)) return []
  const nameOnly = portion?.name ?? trimmed
  if (!nameOnly) return []
  const { food, confidence } = resolveWholeFoodLabel(nameOnly)
  // 'low' confidence here is loose prefix/suffix overlap (e.g. "茶葉蛋" would
  // otherwise fuzzy-match "茶葉（乾）") — too noisy to surface as an automated
  // search candidate, unlike the home-cooked picker where a human reviews it.
  if (!food || confidence === 'unmatched' || confidence === 'low') return []

  const quantity = parseFoodQuantityGrams(trimmed, food)
  const nutrientBase = nutrientReference(food)
  // Bone-in quantities describe the whole item; only its edible part contributes nutrients.
  const macros = macrosAtGrams(nutrientBase, quantity.grams * (food.edible_fraction ?? 1))

  // Task 2D severe-error guard: a clamped/implausible parse, or a portion we
  // could not actually resolve, must never be presented as a confident
  // (Level A) result — better to under-claim than assert a specific wrong
  // number.
  const needsConfirmation = quantity.clamped || quantity.unresolved
  const baseScore = confidence === 'high' ? 96 : confidence === 'medium' ? 70 : 48
  const matchScore = needsConfirmation ? Math.min(baseScore, 60) : baseScore
  const nutritionConfidence = needsConfirmation ? 'B' : confidence === 'high' ? 'A' : 'B'

  const unit = /100\s*ml/i.test(food.state ?? '') ? 'ml' : 'g'
  const editableGrams = unit === 'g' && !food.edible_fraction && !quantity.clamped ? quantity.grams : undefined
  const portionNote = quantity.clamped
    ? `輸入份量超出支援範圍，暫列 ${quantity.grams}${unit} 參考值，請確認份量`
    : quantity.unresolved
    ? `每 ${quantity.grams}${unit} 參考值，實際份量請確認`
    : quantity.explicit
      ? `${Math.round(quantity.grams)}${unit}`
      : `約 ${Math.round(quantity.grams)}g（未指定份量，以一般一顆估算）`

  return [
    {
      id: `wholefood-${food.id}`,
      portion_basis: quantity.explicit && !needsConfirmation ? 'declared' : 'reference',
      estimated_weight_g: editableGrams,
      macros_per_100g: editableGrams !== undefined ? nutrientBase : undefined,
      name: food.name_zh,
      macros,
      nutrition_status: 'official',
      nutrition_confidence: nutritionConfidence,
      nutrition_source: food.source ?? '食材資料庫',
      nutrition_source_url: sourceUrl(food),
      source_tier: 'official',
      match_score: matchScore,
      explanation: `一般食材資料庫比對：${food.name_zh}，${portionNote}${food.note ? `（${food.note}）` : ''}`,
    },
  ]
}
