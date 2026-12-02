import { buildHomeCookedMeta } from './home-cooked/apply-to-food-log'
import { DEFAULT_MEAL_QUICK_ADJUST } from './home-cooked/meal-portion-presets'
import type { HomeCookedMealDraft } from './home-cooked/types'
import { calculateHomeCookedMeal } from './home-cooked/portion-calculator'
import { getWholeFoodById, listWholeFoods } from './home-cooked/whole-food-registry'
import type { WholeFoodReference } from './home-cooked/types'
import { photoVegetableContext, photoVegetables } from './photo-generic-dish'
import type { SearchV2Candidate } from './search-v2/types'

export interface PhotoVegetablePortion {
  vegetable: string
  basis: '' | 'raw' | 'cooked' | 'plate'
  grams: string
  oil: '' | 'none' | 'weighed' | 'unknown'
  oilId: string
  oilGrams: string
}

export const cookingOils = ['oi001', 'oi002', 'oi003', 'oi004', 'oi005', 'oi006', 'oi007', 'oi008', 'oi009', 'oi010']
  .map(id => getWholeFoodById(id)).filter((food): food is WholeFoodReference => Boolean(food))

export function initialVegetablePortion(label: string): PhotoVegetablePortion {
  return { vegetable: photoVegetableContext(label)?.name ?? '', basis: '', grams: '', oil: '', oilId: '', oilGrams: '' }
}

export function vegetablePortionPreview(draft: PhotoVegetablePortion): { query: string; candidate: SearchV2Candidate } | { hint: string } {
  if (!photoVegetables.some(name => name === draft.vegetable)) return { hint: '請選這一餐實際吃的菜種。' }
  if (draft.basis === 'plate') return { hint: '成品含油和其他配料，單憑整盤重量無法知道蔬菜淨重。可以先存照片，稍後補。' }
  if (draft.basis !== 'raw' && draft.basis !== 'cooked') return { hint: '請選秤的是生重或熟重。' }
  const grams = Number(draft.grams)
  if (!Number.isFinite(grams) || grams <= 0) return { hint: '請填這一份蔬菜的可食淨重。' }
  const state = draft.basis === 'raw' ? '生' : '熟'
  const reference = listWholeFoods().find(food => food.name_zh === draft.vegetable + '（' + state + '）')
  if (!reference) return { hint: '目前沒有這個菜種和生熟狀態的參考資料，可以先存照片。' }
  if (draft.oil === 'unknown') return { hint: '用油量待補，暫不計入熱量。可以先存照片，之後回日記補登。' }
  if (draft.oil !== 'weighed' && draft.oil !== 'none') return { hint: '請確認這份蔬菜是否加油。' }
  const oil = draft.oil === 'weighed' ? cookingOils.find(item => item.id === draft.oilId) : undefined
  const oilGrams = Number(draft.oilGrams)
  if (draft.oil === 'weighed' && (!oil || !Number.isFinite(oilGrams) || oilGrams <= 0)) return { hint: '請選實際油品並填這份蔬菜吃下的油量。' }
  const items = [{ food: reference, grams }, ...(oil ? [{ food: oil, grams: oilGrams }] : [])]
  const query = state + draft.vegetable + ' ' + grams + 'g＋' + (oil ? oil.name_zh + ' ' + oilGrams + 'g' : '不加油')
  const meal: HomeCookedMealDraft = {
    quick_adjust: DEFAULT_MEAL_QUICK_ADJUST,
    ingredient_weights: items.map(({ food, grams }) => ({ raw_label: food.name_zh, food_id: food.id,
      estimated_weight_g: grams, adjusted_weight_g: grams, source: 'user_adjusted', confidence: 'high' })),
    meal_label: query, meal_cooking_method: 'boiled', meal_oil_level: 'none', sauce_level: 'none',
    ingredients: items.map(({food, grams: amount}) => ({ raw_label: food.name_zh, food_id: food.id, name_zh: food.name_zh,
      category: food.category, amount, unit: 'g', confidence: 'high' })),
  }
  const totals = calculateHomeCookedMeal(meal)
  if (!totals) return { hint: '目前無法依這組食材換算。' }
  return { query, candidate: {
    id: 'weighed-' + reference.id + (oil ? '-' + oil.id : ''), name: query, serving_size: '上述蔬菜與用油',
    macros: { calories: totals.calories, protein: totals.protein_g, carbs: totals.carbs_g, fat: totals.fat_g, sugar: null, fiber: null,
      sodium: items.every(({food}) => food.sodium_mg_per_100 != null) ? totals.sodium_mg ?? 0 : null },
    home_cooked_meta: buildHomeCookedMeta(meal, totals), portion_basis: 'declared',
    nutrition_status: 'estimated', nutrition_confidence: 'B', nutrition_source: '依所填蔬菜與用油換算',
    nutrition_source_url: reference.source_url, source_tier: 'official', match_score: 100, estimate_provenance: 'compound_db_estimate',
    explanation: items.map(({food, grams: weight}) => food.name_zh + ' ' + weight + 'g').join('、'),
  } }
}
