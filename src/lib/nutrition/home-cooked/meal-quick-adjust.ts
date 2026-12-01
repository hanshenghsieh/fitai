import {
  CATEGORY_PORTION_GRAMS,
  CURRY_RICE_NORMAL_GRAMS,
  DEFAULT_MEAL_QUICK_ADJUST,
  EATEN_LEVEL_MULTIPLIER,
  QUICK_LEVEL_MULTIPLIER,
  type EatenLevel,
  type MealPortionSize,
  type QuickAmountLevel,
  gramsForCategoryPortion,
} from '@/lib/nutrition/home-cooked/meal-portion-presets'
import { getWholeFoodById } from '@/lib/nutrition/home-cooked/whole-food-registry'
import { parseFoodQuantityGrams } from '@/lib/nutrition/search-v2/whole-food-candidates'
import { enrichMealDraftFromLabel } from '@/lib/nutrition/home-cooked/meal-template-enrichment'
import { parseMealLabelToDraft } from '@/lib/nutrition/home-cooked/parse-meal-label'
import type {
  DetectedIngredientLine,
  HomeCookedMealDraft,
  IngredientWeightMeta,
  MealQuickAdjust,
  WholeFoodCategory,
} from '@/lib/nutrition/home-cooked/types'

export type IngredientRole = 'rice' | 'meat' | 'sauce' | 'veg' | 'other'

export function inferIngredientRole(line: DetectedIngredientLine): IngredientRole {
  const label = line.raw_label
  if (line.category === 'carb' || /飯|麵|粥|粉|吐司/.test(label)) return 'rice'
  if (line.category === 'protein' || /雞|牛|豬|羊|魚|蝦|肉|蛋|排骨|小排|肋排|大骨/.test(label)) return 'meat'
  if (line.category === 'sauce' || /醬|咖哩|咖喱|汁|滷/.test(label)) return 'sauce'
  if (line.category === 'veg' || /菜|蘿蔔|洋蔥|菇|豆|瓜|椒/.test(label)) return 'veg'
  return 'other'
}

function categoryForRole(role: IngredientRole): WholeFoodCategory {
  if (role === 'rice') return 'carb'
  if (role === 'meat') return 'protein'
  if (role === 'sauce') return 'sauce'
  if (role === 'veg') return 'veg'
  return 'other'
}

function curryTemplateGrams(line: DetectedIngredientLine, mealPortion: MealPortionSize): number | null {
  for (const [key, normalG] of Object.entries(CURRY_RICE_NORMAL_GRAMS)) {
    if (!line.raw_label.includes(key) && !line.name_zh.includes(key)) continue
    const role = inferIngredientRole(line)
    const cat = categoryForRole(role)
    const normalPortionG = CATEGORY_PORTION_GRAMS[cat].normal
    const targetPortionG = CATEGORY_PORTION_GRAMS[cat][mealPortion]
    return Math.round(normalG * (targetPortionG / normalPortionG))
  }
  return null
}

function baseGramsForLine(
  line: DetectedIngredientLine,
  mealPortion: MealPortionSize,
  mealLabel: string
): number {
  if (/咖哩|咖喱/.test(mealLabel)) {
    const curryG = curryTemplateGrams(line, mealPortion)
    if (curryG != null) return curryG
  }

  const role = inferIngredientRole(line)
  const category = line.category === 'other' ? categoryForRole(role) : line.category
  const preset = gramsForCategoryPortion(category, mealPortion)
  const reference = line.food_id ? getWholeFoodById(line.food_id)?.reference_serving_g : undefined
  return reference ? reference * preset / gramsForCategoryPortion(category, 'normal') : preset
}

function roleQuickMultiplier(role: IngredientRole, adjust: MealQuickAdjust): number {
  if (role === 'rice') return QUICK_LEVEL_MULTIPLIER[adjust.riceLevel]
  if (role === 'meat') return QUICK_LEVEL_MULTIPLIER[adjust.meatLevel]
  if (role === 'sauce') return QUICK_LEVEL_MULTIPLIER[adjust.sauceAmount]
  return 1
}

function computeLineGrams(
  line: DetectedIngredientLine,
  adjust: MealQuickAdjust,
  mealLabel: string
): number {
  const role = inferIngredientRole(line)
  const food = line.food_id ? getWholeFoodById(line.food_id) : null
  const portion = food ? parseFoodQuantityGrams(line.raw_label, food) : null
  let grams = baseGramsForLine(line, adjust.mealPortion, mealLabel)
  if (portion && !portion.unresolved && !portion.clamped) {
    const normal = baseGramsForLine(line, 'normal', mealLabel)
    grams = portion.grams * (grams / normal)
  }
  grams *= roleQuickMultiplier(role, adjust)
  grams *= EATEN_LEVEL_MULTIPLIER[adjust.eatenLevel]
  return Math.max(1, Math.round(grams))
}

export function buildIngredientWeightMeta(
  line: DetectedIngredientLine,
  estimatedG: number,
  adjustedG: number,
  source: IngredientWeightMeta['source']
): IngredientWeightMeta {
  return {
    raw_label: line.raw_label,
    food_id: line.food_id,
    estimated_weight_g: estimatedG,
    adjusted_weight_g: adjustedG,
    confidence: line.confidence,
    source,
  }
}

export function applyMealQuickAdjust(
  draft: HomeCookedMealDraft,
  adjust: MealQuickAdjust = DEFAULT_MEAL_QUICK_ADJUST,
  options?: { source?: IngredientWeightMeta['source']; preserveEstimates?: IngredientWeightMeta[] }
): HomeCookedMealDraft {
  const source = options?.source ?? 'photo_estimate'
  const prevMeta = options?.preserveEstimates ?? draft.ingredient_weights ?? []
  const prevByLabel = new Map(prevMeta.map(m => [m.raw_label, m]))

  const ingredient_weights: IngredientWeightMeta[] = []
  const ingredients = draft.ingredients.map(line => {
    if (!line.food_id) return line

    const photoEstimateG = computeLineGrams(line, DEFAULT_MEAL_QUICK_ADJUST, draft.meal_label)
    const previous = prevByLabel.get(line.raw_label)
    const estimatedG = previous?.estimated_weight_g || photoEstimateG
    // A saved log may keep a canonical food name without its original portion wording.
    const estimateScale = estimatedG / photoEstimateG
    const previousPreset = computeLineGrams(line, draft.quick_adjust ?? DEFAULT_MEAL_QUICK_ADJUST, draft.meal_label) * estimateScale
    const measuredRatio = source === 'user_adjusted' && previous?.source === 'user_adjusted'
      ? previous.manual_portion_ratio ?? (line.amount != null && line.amount > 0 ? line.amount / previousPreset : 1)
      : 1
    const preset = computeLineGrams(line, adjust, draft.meal_label) * estimateScale
    const adjustedG = Math.max(0.1, Math.round(preset * measuredRatio * 10) / 10)

    const metaSource: IngredientWeightMeta['source'] =
      source === 'user_adjusted' ? 'user_adjusted' : 'photo_estimate'

    ingredient_weights.push(
      { ...buildIngredientWeightMeta(line, estimatedG, adjustedG, metaSource), manual_portion_ratio: measuredRatio === 1 ? undefined : measuredRatio }
    )

    const food = getWholeFoodById(line.food_id)
    const unit: DetectedIngredientLine['unit'] = /100\s*ml/i.test(food?.state ?? '') ? 'ml' : 'g'
    return { ...line, amount: adjustedG, unit }
  })

  const hasSauceIngredient = ingredients.some(line => line.category === 'sauce')
  const labelMentionsSauce = /醬|滷|咖哩|咖喱|勾芡|調味/.test(draft.meal_label)
  let sauce_level: HomeCookedMealDraft['sauce_level'] = 'none'
  if (!hasSauceIngredient && (labelMentionsSauce || adjust.sauceAmount === 'more')) {
    sauce_level = mapSauceAmountToLevel(adjust.sauceAmount)
  }

  return {
    ...draft,
    ingredients,
    quick_adjust: adjust,
    ingredient_weights,
    sauce_level,
  }
}

/** Photo pipeline entry — enrich template + apply normal quick defaults. */
export function buildPhotoEstimatedMealDraft(mealLabel: string, base?: HomeCookedMealDraft): HomeCookedMealDraft {
  const parsed = base?.ingredients?.length ? base : parseMealLabelToDraft(mealLabel)
  const enriched = enrichMealDraftFromLabel({ ...parsed, meal_label: mealLabel })
  return applyMealQuickAdjust(enriched, DEFAULT_MEAL_QUICK_ADJUST, { source: 'photo_estimate' })
}

export function applyUserQuickAdjust(
  draft: HomeCookedMealDraft,
  adjust: MealQuickAdjust
): HomeCookedMealDraft {
  const next = applyMealQuickAdjust(draft, adjust, {
    source: 'user_adjusted',
    preserveEstimates: draft.ingredient_weights,
  })
  if (adjust.sauceAmount === (draft.quick_adjust ?? DEFAULT_MEAL_QUICK_ADJUST).sauceAmount) next.sauce_level = draft.sauce_level
  return next
}

export function setIngredientAmount(draft: HomeCookedMealDraft, index: number, amount: number | null): HomeCookedMealDraft {
  const edited = draft.ingredients[index]
  const ingredients = draft.ingredients.map((line, i) => i === index ? { ...line, amount } : line)
  // Weight metadata contains only resolved ingredients, in display order.
  const weightIndex = draft.ingredients.slice(0, index).filter(line => line.food_id != null).length
  const normal = computeLineGrams(edited, DEFAULT_MEAL_QUICK_ADJUST, draft.meal_label)
  const estimate = draft.ingredient_weights?.[weightIndex]?.estimated_weight_g || normal
  const preset = computeLineGrams(edited, draft.quick_adjust ?? DEFAULT_MEAL_QUICK_ADJUST, draft.meal_label) * estimate / normal
  const ingredient_weights = draft.ingredient_weights?.map((weight, i) => i === weightIndex ? {
    ...weight,
    adjusted_weight_g: amount ?? 0,
    manual_portion_ratio: amount != null && amount > 0 ? amount / preset : undefined,
    source: 'user_adjusted' as const,
  } : weight)
  return { ...draft, ingredients, ingredient_weights }
}

export function hasQuickAdjustableMeal(draft: HomeCookedMealDraft): boolean {
  return draft.ingredients.filter(i => i.food_id != null).length > 0
}

export function mapSauceAmountToLevel(amount: QuickAmountLevel): HomeCookedMealDraft['sauce_level'] {
  if (amount === 'less') return 'light'
  if (amount === 'more') return 'heavy'
  return 'normal'
}

/** Apply photo-style default portions to a parsed meal draft (no circular import with parse-meal-label). */
export function withSuggestedDefaults(draft: HomeCookedMealDraft): HomeCookedMealDraft {
  return buildPhotoEstimatedMealDraft(draft.meal_label, draft)
}
