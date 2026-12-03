import { incompleteOatRecipe } from './oat-porridge'
import { normalizeMarketWeights, readFoodQuantity } from '../food-quantity'
import { calculateUnroundedFoodRecordNutrition } from '../p0-common-foods/calculate'
import { foodRecordDraftForQuery, kitchenPortionClarification, portionFromQuery } from '../p0-common-foods/portion-from-query'
import { getP0FoodByNormalizedLabel } from '../p0-common-foods/catalog'
import { parseFoodQuantityGrams } from '../search-v2/whole-food-candidates'
import { cookedEggWeightClarification, ingredientBeforeAddingOil, isMeasuredCookingOil, isZeroCookingOil, NO_ADDED_OIL } from './cooking-adjustments'
import { ingredientNutrients } from './portion-calculator'
import { resolveWholeFoodLabel } from './whole-food-registry'

type Macros = { calories: number; protein_g: number; carbs_g: number; fat_g: number; sodium_mg?: number }
export type MeasuredRecipe = { name: string; portionLabel: string; macros: Macros; detail: string }
type RecipeResult = { recipe: MeasuredRecipe; clarification?: undefined } | { clarification: string; recipe?: undefined }

const countPattern = '[0-9零〇一二兩三四五六七八九十百]+(?:[.]\\d+)?|半'
const servingsPattern = new RegExp('(?:整鍋|整盤|全鍋|全盤|總共|一共)?\\s*(?:平均分成|平均分|分成|分為|分作|分|共)\\s*(' + countPattern + ')\\s*(?:人份|份|等份)(?:[，,、\\s]*(?:我)?(?:只)?(?:吃了|吃|食用)\\s*(' + countPattern + ')\\s*份)?$', 'u')
const massToken = '(?:\\d+(?:\\.\\d+)?|半)\\s*(?:公斤|公克|克|kg|g)'
const cookedSharePattern = new RegExp('(?:整鍋(?:煮好後)?(?:淨重|總重|重)|成品(?:淨重|總重|重)|總重)\\s*(' + massToken + ')[,、\\s]*(?:我)?(?:只)?(?:吃了?|食用|取)\\s*(' + massToken + ')$', 'iu')
const consumedPattern = new RegExp('(?:我)?(?:只)?(?:吃了?|食用)\\s*(?:其中(?:的)?)?(一半|半份|全部|\\d+\\s*[/⁄]\\s*\\d+|(?:' + countPattern + ')分之(?:' + countPattern + ')|\\d+(?:[.]\\d+)?\\s*%)$', 'u')

function consumedFraction(raw: string) {
  if (raw === '全部') return 1
  if (raw === '一半' || raw === '半份') return 0.5
  if (raw.endsWith('%')) return Number.parseFloat(raw) / 100
  if (raw.includes('分之')) {
    const [denominator, numerator] = raw.split('分之')
    return (readFoodQuantity(numerator + '份')?.value ?? 0) / (readFoodQuantity(denominator + '份')?.value ?? 0)
  }
  return readFoodQuantity(raw + '份')?.value ?? 0
}

function readShare(text: string) {
  const weights = text.match(cookedSharePattern)
  if (weights) {
    const total = readFoodQuantity(weights[1]!)?.value ?? 0
    const eaten = readFoodQuantity(weights[2]!)?.value ?? 0
    return { body: text.slice(0, weights.index), fraction: eaten / total, label: `食用 ${eaten}／成品 ${total} 克`,
      valid: total > 0 && eaten > 0 && eaten <= total }
  }
  const servings = text.match(servingsPattern)
  if (servings) {
    const whole = readFoodQuantity(servings[1] + '份')?.value ?? 0
    const eaten = readFoodQuantity((servings[2] ?? '1') + '份')?.value ?? 0
    return { body: text.slice(0, servings.index), fraction: eaten / whole, label: `取 ${eaten}／${whole} 份`,
      valid: Number.isInteger(whole) && whole > 0 && eaten > 0 && eaten <= whole }
  }
  const consumed = text.match(consumedPattern)
  if (consumed) {
    const raw = consumed[1]!
    const fraction = consumedFraction(raw)
    return { body: text.slice(0, consumed.index), fraction, label: `食用${raw}`, valid: fraction > 0 && fraction <= 1 }
  }
  return { body: text, fraction: 1, label: '全部所列食材', valid: true }
}

// The energy in plain water is independent of the capacity of the named household measure.
// Keep that measure visible without inventing a milliliter conversion or mineral content.
function householdWater(text: string): { label: string; reference: string; macros: Macros } | null {
  const quantity = readFoodQuantity(text)
  if (!quantity || !(quantity.value > 0) || !['杯', '米杯', '碗', '瓶', '大匙', '茶匙', '匙'].includes(quantity.unit)) return null
  const item = getP0FoodByNormalizedLabel(quantity.name)
  if (item?.id !== 'bb_p0_0560') return null
  return { label: quantity.token, reference: item.name + ' ' + quantity.token, macros: { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 } }
}

function ingredientNutrition(text: string): { macros: Macros; reference: string } | null {
  const quantity = readFoodQuantity(text)
  if (!quantity || !(quantity.value > 0) || !quantity.name || /[-−]\s*\d/u.test(text)) return null
  const item = getP0FoodByNormalizedLabel(quantity.name)
  if (item?.categoryServingEstimate) return null
  if (item) {
    const portion = portionFromQuery(item, text)
    if (portion) {
      const reference = item.category.startsWith('食材 / ') ? item.category.slice('食材 / '.length) : item.name
      const macros = calculateUnroundedFoodRecordNutrition(item, foodRecordDraftForQuery(item, text, portion))
      return { macros: { ...macros, sodium_mg: item.hasSodiumReference ? macros.sodium_mg : undefined },
        reference: `${reference} ${quantity.token}${item.referenceSample ? ' (' + item.referenceSample + ')' : ''}` }
    }
  }
  const { food, confidence } = resolveWholeFoodLabel(quantity.name)
  if (!food || confidence !== 'high') return null
  const mass = parseFoodQuantityGrams(text, food)
  if (mass.explicit && !mass.unresolved && !mass.clamped) {
    return { macros: ingredientNutrients({ food, amount: mass.grams, unit: /100\s*ml/i.test(food.state ?? '') ? 'ml' : 'g' }),
      reference: `${food.name_zh} ${quantity.token}` }
  }
  return null
}

const missingOil = '請補上烹調用油的種類和用量，例如「＋橄欖油 5g」。無油料理可填「＋無油」。'

function reviewIngredient(label: string, oilSpecified: boolean) {
  const water = householdWater(label)
  if (water) return { item: water }
  // Weighed cooked bacon can be assembled into a dish without cooking it again.
  const portion = readFoodQuantity(label)
  if (portion?.unit === 'g' && getP0FoodByNormalizedLabel(portion.name)?.id === 'ingredient_usda-bacon-pan-fried') {
    const item = ingredientNutrition(label)
    if (item) return { item: { ...item, reference: item.reference + '（另列用油僅計實際加入並吃下的量。煎出後瀝棄的油不計）' } }
  }
  const cookedEggWeight = cookedEggWeightClarification(label)
  if (cookedEggWeight) return { clarification: cookedEggWeight }
  if (/(?:炒|煎|荷包蛋)/u.test(label) && !oilSpecified) return { clarification: missingOil }
  const input = ingredientBeforeAddingOil(label, oilSpecified)
  if (!input) return { clarification: `請把「${label}」改填為未加油的食材名稱和用量，並另列用油。` }
  const clarification = kitchenPortionClarification(input)
  if (clarification) return { clarification }
  const item = ingredientNutrition(input)
  if (item) return { item }

  const quantity = readFoodQuantity(input)
  if (!quantity) return { clarification: `請補上「${label}」的用量，例如可食重量或包裝標示的份量。` }
  if (quantity.value <= 0 || /[-−]\s*\d/u.test(input)) return { clarification: `請確認「${label}」的用量，必須大於零。` }
  if (quantity.unit === 'g' || quantity.unit === 'ml') {
    return { clarification: `已收到「${label}」的用量，目前找不到能按這個重量或容量換算的食材資料。請填包裝上的品名，或補上食材的種類和生熟狀態。` }
  }
  return { clarification: `目前無法把「${label}」換算成可食份量。請填可食部分的克數或包裝標示的重量。` }
}

// Sum only an explicitly measured ingredient list. Unknown lines cannot become zero-calorie ingredients.
export function measuredRecipeForQuery(query: string): RecipeResult | null {
  const draftHint = incompleteOatRecipe(query)
  if (draftHint) return { clarification: draftHint }
  // These phrases describe who cooked, not which weight was measured.
  const text = normalizeMarketWeights(query).trim()
    .replace(/^(?:(?:我(?:自己)?|自己|自家)(?:煮|做)的|自煮(?:的)?)\s*:?\s*/u, '')
  const water = householdWater(text)
  if (water) return { recipe: { name: text, portionLabel: water.label, macros: water.macros,
    detail: '依所列食材換算 · ' + water.reference + '（無添加飲用水）' } }
  if (!/[+、，,；;\n和加配分共吃\s]/u.test(text)) return null
  const share = readShare(text)
  const body = share.body.replace(/^[\s,、+;]+|[\s,、+;]+$/gu, '')
  const title = body.match(/^([^:+,、;\n]{1,32}):\s*(.+)$/su)
  const ingredients = title && !readFoodQuantity(title[1]!) ? title[2]! : body
  const list = ingredients
    .replace(/(克|毫升|顆|片|碗|匙|[0-9]\s*(?:g|ml|cc))\s*(?:搭配|配上|加上|加|和|配)\s*/giu, '$1+')
    .split(/[+,、;\n]/u).flatMap(part => {
      const chunks = part.trim().replace(/(g|ml|克|毫升|顆|匙|片)\s+(?=[\u4e00-\u9fff])/giu, '$1+').split('+')
      return chunks.length > 1 && chunks.every(chunk => readFoodQuantity(chunk)?.name)
        ? chunks : [part]
    })
  const lines = list.map(part => part.trim()).filter(Boolean)
  const hasSharing = share.body !== text
  if ((!hasSharing && lines.length < 2) || !lines.some(part => readFoodQuantity(part))) return null
  if (!share.valid) return { clarification: '請確認整鍋份量與實際吃下的份量，食用量須大於零且不超過整鍋。' }
  const oilSpecified = lines.some(line => NO_ADDED_OIL.test(line) || isMeasuredCookingOil(line))
  const issues = new Set<string>()
  if (title && /炒|煎|炸/.test(title[1]!) && !oilSpecified) issues.add(missingOil)
  const ingredientLabels = lines.filter(line => !NO_ADDED_OIL.test(line))
  const totals: Macros = { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, sodium_mg: 0 }
  const references: string[] = []
  for (const label of ingredientLabels) {
    if (isZeroCookingOil(label)) continue
    const review = reviewIngredient(label, oilSpecified)
    if (!review.item) {
      issues.add(review.clarification)
      continue
    }
    const item = review.item
    references.push(item.reference)
    totals.calories += item.macros.calories
    totals.protein_g += item.macros.protein_g
    totals.carbs_g += item.macros.carbs_g
    totals.fat_g += item.macros.fat_g
    totals.sodium_mg = totals.sodium_mg != null && item.macros.sodium_mg != null
      ? totals.sodium_mg + item.macros.sodium_mg : undefined
  }
  if (issues.size) return { clarification: [...issues].join('\n') }
  const macro = (total: number) => Math.round(total * share.fraction * 10) / 10
  return { recipe: {
    name: body, portionLabel: share.label, detail: `依所列食材換算 · ${references.join('、')}${totals.sodium_mg == null ? ' · 部分食材缺鈉資料，未估總鈉' : ''}`,
    macros: { calories: Math.round(totals.calories * share.fraction), protein_g: macro(totals.protein_g),
      carbs_g: macro(totals.carbs_g), fat_g: macro(totals.fat_g),
      sodium_mg: totals.sodium_mg == null ? undefined : Math.round(totals.sodium_mg * share.fraction) },
  } }
}
