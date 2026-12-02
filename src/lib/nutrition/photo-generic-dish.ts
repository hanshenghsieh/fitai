import { readFoodQuantity } from './food-quantity'
import type { SearchV2Outcome } from './search-v2/types'

export const photoVegetables = [
  '青江菜', '高麗菜', '菠菜', '空心菜', '地瓜葉', '小白菜', '油菜', '青花菜', '白花椰菜', '四季豆', '茄子',
] as const

const subject = /^(?:青菜|生菜|時蔬|綜合時蔬|時令蔬菜|混合蔬菜|綠色蔬菜|蔬菜|葉菜|綠葉菜|菜葉|綜合蔬菜|什錦蔬菜|季節蔬菜)(?:類|拼盤)?$/u
const category = /^(?:(?:家常|綜合|什錦|各式|清炒|香煎|炭烤|燒烤|油炸|清蒸|水煮|涼拌)\s*)?(?:主菜|副菜|配菜|小菜|肉類|海鮮|魚類|炸物|拼盤|沙拉|炒飯|炒麵|燴飯|便當|餐盒|肉片|肉塊|湯品|漬物|水果盤|水果拼盤)(?:類|拼盤)?$/u
const prepPrefix = /^(?:(?:蒜蓉|蒜香|蒜片|蒜味|蒜|鹽|家常|少油|大火|油|乾)?(?:清炒|快炒|拌炒|熱炒|炒|煎|烤|涼拌|清燙|汆燙|川燙|燙|蒸)|(?:清炒|炒)|生拌)/u
const aliased: Record<string, string> = { 花椰菜: '白花椰菜', 西蘭花: '青花菜', 包心菜: '高麗菜', 蕹菜: '空心菜', 敏豆: '四季豆' }

function labelName(label: string): string {
  const qualified = (readFoodQuantity(label)?.name ?? label).normalize('NFKC')
  return qualified.replace(/\((?:[^()]*(?:葉菜類|蔬菜類|青菜類|種類待確認)|[小中大]份)\)/gu, '').replace(/\s+/gu, '')
}

/** A plate of unspecified vegetables, or one named vegetable cooked with an unmeasured amount of oil. */
export function photoVegetableContext(label: string): { name?: string } | undefined {
  const name = labelName(label)
  const stripped = name.replace(prepPrefix, '')
  if (subject.test(stripped)) return {}
  if (!prepPrefix.test(name) || /^(?:清燙|汆燙|川燙|燙|蒸)/u.test(name)) return
  const normalized = aliased[stripped] ?? stripped
  if (photoVegetables.some(item => item === normalized)) return { name: normalized }
}

export function photoDishNeedsIngredients(label: string, outcome: SearchV2Outcome): 'vegetable' | 'menu_portion' | undefined {
  // A saved corn-on-the-cob review has its own edible-weight input and explanation.
  if (outcome.photo_review_reason === 'corn_cob') return
  if (outcome.photo_review_reason) return outcome.photo_review_reason
  if (photoVegetableContext(label)) return 'vegetable'
  if (outcome.action === 'clarify') return
  if (category.test(labelName(label))) return 'menu_portion'
  const selected = outcome.official_record
  if (!selected || selected.id.startsWith('wholefood-')) return
  // An unbranded restaurant row or food-DNA category offers no physical denominator for the photographed food.
  if (selected.estimate_provenance === 'generic_menu_estimate' || selected.source_tier === 'food_dna') return 'menu_portion'
}
