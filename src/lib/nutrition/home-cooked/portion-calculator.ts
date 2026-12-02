import { EATEN_LEVEL_MULTIPLIER } from './meal-portion-presets'
import { getWholeFoodById } from '@/lib/nutrition/home-cooked/whole-food-registry'
import {
  applyMealOilGrams,
  applySauceLevel,
  lookupMealOilGrams,
} from '@/lib/nutrition/home-cooked/cooking-adjustments'
import type {
  HomeCookedMealDraft,
  HomeCookedMealTotals,
  IngredientPortionResult,
  PortionUnit,
  WholeFoodReference,
} from '@/lib/nutrition/home-cooked/types'

function amountToGrams(amount: number, unit: PortionUnit, food: WholeFoodReference): number {
  if (unit === 'ml') return amount * (food.density_g_per_ml ?? 1)
  if (unit === 'g') return amount
  if (unit === 'piece') {
    const g = food.grams_per_piece ?? 50
    return amount * g
  }
  return amount
}

export function ingredientNutrients(input: {
  food: WholeFoodReference
  amount: number
  unit: PortionUnit
}): IngredientPortionResult {
  const { food, amount, unit } = input
  const grossGrams = amountToGrams(amount, unit, food)
  // Build 38 BUG 2 — a reported amount for a bone-in food (排骨 etc.) is the
  // as-served/gross weight, not pure edible meat. calories_per_100 etc. are
  // per 100g of edible meat (this DB's normal convention) — scale the gram
  // amount down by edible_fraction before applying them, so "150g排骨"
  // isn't priced as if it were 150g of boneless meat.
  const grams = food.edible_fraction != null ? grossGrams * food.edible_fraction : grossGrams
  const factor = grams / 100

  return {
    food_id: food.id,
    name_zh: food.name_zh,
    amount,
    unit,
    calories: food.calories_per_100 * factor,
    protein_g: food.protein_g_per_100 * factor,
    carbs_g: food.carbs_g_per_100 * factor,
    fat_g: food.fat_g_per_100 * factor,
    sodium_mg: food.sodium_mg_per_100 != null ? food.sodium_mg_per_100 * factor : undefined,
  }
}

function roundIngredient(item: IngredientPortionResult): IngredientPortionResult {
  return {
    ...item, calories: Math.round(item.calories), protein_g: Math.round(item.protein_g * 10) / 10,
    fat_g: Math.round(item.fat_g * 10) / 10, carbs_g: Math.round(item.carbs_g * 10) / 10,
    sodium_mg: item.sodium_mg != null ? Math.round(item.sodium_mg) : undefined,
  }
}

export function calculateIngredientPortion(input: {
  food: WholeFoodReference
  amount: number
  unit: PortionUnit
}): IngredientPortionResult {
  return roundIngredient(ingredientNutrients(input))
}

export function calculateHomeCookedMeal(draft: HomeCookedMealDraft): HomeCookedMealTotals | null {
  const ingredients: IngredientPortionResult[] = []

  for (const line of draft.ingredients) {
    if (line.amount == null || line.amount <= 0) continue
    const food = line.food_id ? getWholeFoodById(line.food_id) : null
    if (!food) continue
    ingredients.push(
      ingredientNutrients({
        food,
        amount: line.amount,
        unit: line.unit,
      })
    )
  }

  if (ingredients.length === 0) return null
  const items = ingredients.map(roundIngredient)

  const subtotal = ingredients.reduce(
    (acc, item) => ({
      calories: acc.calories + item.calories,
      protein_g: acc.protein_g + item.protein_g,
      carbs_g: acc.carbs_g + item.carbs_g,
      fat_g: acc.fat_g + item.fat_g,
      sodium_mg: (acc.sodium_mg ?? 0) + (item.sodium_mg ?? 0),
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sodium_mg: 0 }
  )

  const rounded: HomeCookedMealTotals = {
    calories: Math.round(subtotal.calories),
    protein_g: Math.round(subtotal.protein_g * 10) / 10,
    carbs_g: Math.round(subtotal.carbs_g * 10) / 10,
    fat_g: Math.round(subtotal.fat_g * 10) / 10,
    sodium_mg: subtotal.sodium_mg > 0 ? Math.round(subtotal.sodium_mg) : undefined,
    meal_oil_g: 0,
    items,
  }

  const consumed = EATEN_LEVEL_MULTIPLIER[draft.quick_adjust?.eatenLevel ?? 'all']
  const oilG = lookupMealOilGrams(draft.meal_cooking_method, draft.meal_oil_level) * consumed
  const withOil = applyMealOilGrams(rounded, oilG)
  const withSauce = applySauceLevel(withOil, draft.sauce_level, consumed)

  return {
    ...withSauce,
    meal_oil_g: oilG,
    items,
  }
}

export function isHomeCookedDraftComplete(draft: HomeCookedMealDraft): boolean {
  return draft.ingredients.length > 0 && draft.ingredients.every(
    line => line.food_id != null && line.amount != null && Number.isFinite(line.amount) && line.amount > 0
  )
}
