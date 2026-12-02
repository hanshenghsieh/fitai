import { cookedEggWeightClarification, ingredientBeforeAddingOil, isMeasuredCookingOil, isZeroCookingOil, NO_ADDED_OIL } from './cooking-adjustments'
import { readFoodQuantity } from '@/lib/nutrition/food-quantity'
import { isPlainProducePreparation, listWholeFoods, packagedFoodForm, resolveWholeFoodLabel } from '@/lib/nutrition/home-cooked/whole-food-registry'
import type {
  DetectedIngredientLine,
  HomeCookedMealDraft,
  MealCookingMethod,
  MealOilLevel,
  SauceLevel,
  WholeFoodReference,
} from '@/lib/nutrition/home-cooked/types'

export function splitMealLabel(label: string): string[] {
  // A slash between digits is part of a fraction (1/2碗), elsewhere it separates ingredients.
  // “水煮／蒸” describes alternative plain preparations of the same ingredient.
  const text = label.replace(/[（(]([^()（）]*)[)）]/gu, (original, note: string) =>
    isPlainProducePreparation(note.normalize('NFKC').replace(/\s/g, '')) ? original.replace(/[、，,／/]/gu, '') : original)
  return text.replace(/([0-9０-９])\s*[/／]\s*(?=[0-9０-９])/g, '$1⁄')
    .split(/[+＋、,，/／|｜\n]+/)
    .map(part => part.trim())
    .filter(Boolean)
}

export function isCompositeMealLabel(mealLabel: string): boolean {
  return splitMealLabel(mealLabel).length > 1
}

function inferSauceLevel(mealLabel: string, ingredients: DetectedIngredientLine[]): SauceLevel {
  const text = `${mealLabel} ${ingredients.map(i => i.raw_label).join(' ')}`
  if (/醬|滷|咖哩|咖喱|勾芡|調味/.test(text)) return 'normal'
  return 'none'
}

/**
 * Build 38 BUG 2 — cooking method/oil level used to unconditionally default
 * to stir_fried/normal (+90 kcal of assumed cooking oil) for every photo
 * estimate, regardless of what the dish actually is. A clear-broth soup
 * like 竹筍排骨湯 has no realistic added cooking oil, but got the same
 * default as a stir-fry. Cooking oil must default to 0 unless the dish
 * label itself gives real evidence of frying — a keyword the label
 * actually contains, not a guess. No keyword match -> 'none' (0g), never a
 * silent 'normal' guess.
 */
const BOILED_KEYWORDS = /湯|燉|清燉|水煮|氽燙|汆燙|燙青|清蒸|蒸/
const STIR_FRIED_KEYWORDS = /炒|爆炒|快炒/
const DEEP_FRIED_KEYWORDS = /炸|酥炸|唐揚|天婦羅|鹹酥/
const GRILLED_KEYWORDS = /烤|燒烤|炙燒/

export function inferCookingDefaultsFromLabel(mealLabel: string): {
  method: MealCookingMethod
  oilLevel: MealOilLevel
} {
  if (DEEP_FRIED_KEYWORDS.test(mealLabel)) return { method: 'deep_fried', oilLevel: 'normal' }
  if (STIR_FRIED_KEYWORDS.test(mealLabel)) return { method: 'stir_fried', oilLevel: 'normal' }
  if (GRILLED_KEYWORDS.test(mealLabel)) return { method: 'grilled', oilLevel: 'light' }
  if (BOILED_KEYWORDS.test(mealLabel)) return { method: 'boiled', oilLevel: 'none' }
  // No cooking-method evidence in the label at all — do not guess a fried
  // default. Default to the same zero-oil assumption as a boiled dish;
  // the user can still explicitly pick a different method/oil level.
  return { method: 'boiled', oilLevel: 'none' }
}

function normForScan(label: string): string {
  return label
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

function toIngredientLine(raw_label: string, food: WholeFoodReference | null): DetectedIngredientLine {
  return {
    raw_label,
    food_id: food?.id ?? null,
    name_zh: food?.name_zh ?? raw_label,
    category: food?.category ?? 'other',
    confidence: food ? 'high' : 'unmatched',
    amount: null,
    unit: food?.default_unit ?? 'g',
  }
}

/**
 * Build 38 BUG 2 Task C — a compound dish name with no delimiter (竹筍排骨湯,
 * not "竹筍 + 排骨") used to resolve as a SINGLE ingredient (whichever known
 * food's alias happened to match longest/first), silently dropping every
 * other real ingredient the name actually names. Scans every known
 * ingredient-DB alias (>= 2 chars, same floor resolveWholeFoodLabel already
 * uses) for containment in the label and returns one line per distinct food
 * found, so "竹筍排骨湯" keeps both 竹筍 and 排骨 instead of losing 竹筍
 * entirely to whichever match happened to win the old single-best-match
 * scan.
 */
function detectDistinctIngredientsInLabel(mealLabel: string): DetectedIngredientLine[] {
  const norm = normForScan(mealLabel)
  if (!norm) return []

  const hits: Array<{ food: WholeFoodReference; alias: string; start: number; length: number }> = []
  for (const food of listWholeFoods()) {
    if (food.exact_name_only) continue
    for (const alias of [food.name_zh, ...food.aliases]) {
      const n = normForScan(alias)
      if (n.length < 2) continue
      const start = norm.indexOf(n)
      if (start >= 0) hits.push({ food, alias, start, length: n.length })
    }
  }
  // Aliases of several preparations often cover the same characters. Count a span once.
  const taken = new Set<number>()
  const selected = new Map<string, DetectedIngredientLine>()
  for (const hit of hits.sort((a, b) => b.length - a.length || a.start - b.start)) {
    if (selected.has(hit.food.id)) continue
    const span = Array.from({ length: hit.length }, (_, i) => i + hit.start)
    if (span.some(i => taken.has(i))) continue
    for (const i of span) taken.add(i)
    selected.set(hit.food.id, toIngredientLine(hit.alias, hit.food))
  }
  return [...selected.values()]

}

/** Parse composite meal label into ingredient lines with IngredientDB matches. */
export function parseMealLabelToDraft(mealLabel: string): HomeCookedMealDraft {
  const parts = splitMealLabel(mealLabel)

  const oilSpecified = parts.some(part => isMeasuredCookingOil(part) || NO_ADDED_OIL.test(part))
  const ingredients = parts.filter(part => !NO_ADDED_OIL.test(part) && !isZeroCookingOil(part)).flatMap(raw => {
    if (oilSpecified && cookedEggWeightClarification(raw)) return [toIngredientLine(raw, null)]
    const base = oilSpecified ? ingredientBeforeAddingOil(raw, true) ?? raw : raw
    const name = readFoodQuantity(base)?.name ?? base
    const { food, confidence } = resolveWholeFoodLabel(name)
    if (confidence !== 'high' && !packagedFoodForm(name)) {
      const distinct = detectDistinctIngredientsInLabel(name)
      if (distinct.length > 1) return distinct
    }
    return [{ ...toIngredientLine(raw, food), confidence }]
  })

  const { method, oilLevel } = inferCookingDefaultsFromLabel(mealLabel)

  return {
    meal_label: mealLabel,
    ingredients,
    meal_cooking_method: method,
    meal_oil_level: oilSpecified || /無油|不(?:加|放)油|沒(?:有)?加油/.test(mealLabel) ? 'none' : oilLevel,
    sauce_level: inferSauceLevel(mealLabel, ingredients),
  }
}
