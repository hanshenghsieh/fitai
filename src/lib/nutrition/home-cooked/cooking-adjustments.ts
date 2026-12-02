import { pureSesameOilNames, sesameOilReview } from './sesame-oil'
import { readFoodQuantity } from '../food-quantity'
import oilRulesJson from '@/lib/nutrition/home-cooked/data/oil-rules.json'
import sauceRulesJson from '@/lib/nutrition/home-cooked/data/sauce-rules.json'
import type {
  MealCookingMethod,
  MealOilLevel,
  OilRule,
  SauceLevel,
  SauceRule,
  WholeFoodCategory,
} from '@/lib/nutrition/home-cooked/types'

const cookingOil = /^(?:(?:食用|植物|橄欖|芥花|沙拉|大豆|花生|葵花(?:籽)?|酪梨|椰子|芝麻|苦茶|葡萄籽)?油|麻油|豬油|奶油)$/u

export const NO_ADDED_OIL = /^(?:無油|不加油|沒(?:有)?加油|零油|不放油|不另外加油)$/u

const panCookedEgg = /煎(?:雞)?蛋|炒(?:雞)?蛋|荷包蛋/u

export function cookedEggWeightClarification(label: string): string | null {
  const quantity = readFoodQuantity(label)
  if (quantity?.unit !== 'g') return null
  if (/(?:炒|煎)(?:雞)?蛋(?:白|清)/u.test(quantity.name)) {
    return '煎炒蛋白的成品克數包含烹調影響。請另填下鍋前的生蛋白克數及實際用油，例如「生蛋白 100g＋油 3g」。'
  }
  if (!panCookedEgg.test(quantity.name)) return null
  return '煎蛋或炒蛋的成品重量無法換算成生蛋重量。請填下鍋前的雞蛋顆數或蛋液克數，並另列油、奶或其他配料，例如「生雞蛋 2 顆＋油 3g」。'
}

/** A recipe listing the oil separately needs the plain edible food as its base. */
export function ingredientBeforeAddingOil(label: string, rawEggIngredients = false): string | null {
  const quantity = readFoodQuantity(label)
  if (rawEggIngredients && quantity && /^(?:蛋|雞蛋|全蛋)$/.test(quantity.name.trim())) {
    return `生雞蛋 ${quantity.token}`
  }
  if (!/(?:炒|煎|荷包蛋)/u.test(label)) return label
  if (panCookedEgg.test(label)) {
    const wholeEggCount = quantity && /^(?:顆|個|粒)$/u.test(quantity.unit) && /^(?:煎(?:雞)?蛋|炒(?:雞)?蛋|荷包蛋)$/u.test(quantity.name)
    return wholeEggCount ? '生雞蛋 ' + quantity.token : null
  }
  const vegetable = label.match(/(?:清炒|炒)(高麗菜|青江菜|菠菜|綠花椰菜|花椰菜)/u)
  return vegetable ? label.replace(vegetable[0], vegetable[1] + '（熟）') : null
}

export function isMeasuredCookingOil(text: string) {
  const amount = readFoodQuantity(text)
  return !!amount && (cookingOil.test(amount.name.trim()) || pureSesameOilNames.includes(amount.name.trim()) || !!sesameOilReview(text))
}

export function isZeroCookingOil(text: string): boolean {
  const amount = readFoodQuantity(text)
  return amount?.value === 0 && isMeasuredCookingOil(text) && !/[-−]/u.test(text)
}

export interface MacroSnapshot {
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  sodium_mg?: number
}

const OIL_RULES = oilRulesJson as OilRule[]
const SAUCE_RULES = sauceRulesJson as SauceRule[]

const COOKING_ZH: Record<MealCookingMethod, string> = {
  boiled: '水煮',
  steamed: '蒸',
  grilled: '烤',
  stir_fried: '炒',
  deep_fried: '炸',
}

const OIL_ZH: Record<MealOilLevel, string> = {
  none: '無油',
  light: '少油',
  normal: '一般',
  heavy: '多油',
}

const SAUCE_ZH: Record<SauceLevel, string> = {
  none: '無',
  light: '少',
  normal: '正常',
  heavy: '多',
}

const oilLookup = new Map(OIL_RULES.map(r => [r.lookup_key, r.oil_g_per_meal]))
const sauceLookup = new Map(
  SAUCE_RULES.map(r => [r.sauce_level, r])
)

export function lookupMealOilGrams(
  cooking: MealCookingMethod,
  oilLevel: MealOilLevel
): number {
  const key = `${COOKING_ZH[cooking]}|${OIL_ZH[oilLevel]}`
  return oilLookup.get(key) ?? 0
}

export function applyMealOilGrams(totals: MacroSnapshot, oilG: number): MacroSnapshot {
  if (oilG <= 0) return totals
  return {
    ...totals,
    calories: totals.calories + Math.round(oilG * 9),
    fat_g: Math.round((totals.fat_g + oilG) * 10) / 10,
  }
}

export function applySauceLevel(totals: MacroSnapshot, level: SauceLevel, consumed = 1): MacroSnapshot {
  if (level === 'none') return totals
  const rule = sauceLookup.get(SAUCE_ZH[level])
  if (!rule) return totals
  return {
    calories: totals.calories + Math.round(rule.kcal * consumed),
    protein_g: Math.round((totals.protein_g + rule.protein_g * consumed) * 10) / 10,
    carbs_g: Math.round((totals.carbs_g + rule.carb_g * consumed) * 10) / 10,
    fat_g: Math.round((totals.fat_g + rule.fat_g * consumed) * 10) / 10,
    sodium_mg: (totals.sodium_mg ?? 0) + Math.round(rule.sodium_mg * consumed),
  }
}

export function defaultAmountForCategory(category: WholeFoodCategory): number {
  switch (category) {
    case 'protein':
      return 100
    case 'carb':
      return 150
    case 'veg':
      return 100
    case 'fat':
      return 10
    default:
      return 100
  }
}

export { COOKING_ZH, OIL_ZH, SAUCE_ZH }
