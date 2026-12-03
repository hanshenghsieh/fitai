export type FoodQuantityUnit =
  | 'g' | 'ml' | '碗' | '顆' | '個' | '粒' | '塊' | '支' | '片' | '份' | '杯' | '米杯' | '瓶' | '包' | '盤' | '盒' | '茶匙' | '大匙' | '匙'

export interface FoodQuantity {
  value: number
  unit: FoodQuantityUnit
  token: string
  name: string
}

const NUMERAL = /\d+\s*[/⁄]\s*\d+|\d*\.\d+|\d+|半|[零〇一二兩三四五六七八九十百千]+/
const UNIT = /電鍋量米杯|電鍋米杯|量米杯|米杯|量杯|茶匙|小匙|大匙|湯匙|匙|公斤|千克|公克|毫升|公升|升|毫克|kg\b|ml(?![a-z])|cc(?![a-z])|l(?![a-z])|g(?![a-z])|克|碗|顆|個|粒|塊|支|片|份|杯|瓶|包|盤|盒/
const TOKEN = new RegExp(`(${NUMERAL.source})\\s*(${UNIT.source})(半(?!熟|糖|脂))?`, 'gi')
const METRIC_UNIT = /^(?:公克|克|公斤|千克|g|kg|ml|cc|毫升|公升|升|l)$/i
const DIGITS = '零一二三四五六七八九'

function numberValue(raw: string): number {
  if (raw === '半') return 0.5
  if (/^[.\d]/.test(raw)) {
    const [top, bottom] = raw.split(/[/⁄]/).map(Number)
    return bottom === undefined ? top! : top! / bottom
  }

  let total = 0
  let current = 0
  for (const ch of raw.replace(/兩/g, '二').replace(/〇/g, '零')) {
    const digit = DIGITS.indexOf(ch)
    if (digit >= 0) current = current * 10 + digit
    else {
      const scale = ch === '千' ? 1000 : ch === '百' ? 100 : 10
      total += (current || 1) * scale
      current = 0
    }
  }
  return total + current
}

// BSMI mass conversion table: 1 Taiwanese catty = 16 taels = 600 g; 1 市斤 = 500 g.
// Accept a named market system. A bare 斤 may refer to either system.
const MARKET_WEIGHT = new RegExp(
  '(' + NUMERAL.source + ')\\s*(?:([台臺]斤)(?:\\s*(' + NUMERAL.source + ')\\s*(?:[台臺]?兩)(?![顆個粒片塊碗份]))?|([台臺]兩|市斤))(半(?!熟|糖|脂))?',
  'gu'
)
const UNSPECIFIED_MARKET_WEIGHT = new RegExp('(?:' + NUMERAL.source + ')\\s*(?:斤|兩(?![零〇一二兩三四五六七八九十百千顆個粒片塊碗份克匙杯]))', 'u')

export function normalizeMarketWeights(raw: string): string {
  return raw.normalize('NFKC').replace(MARKET_WEIGHT, (token: string, amount: string, jin: string | undefined, extraLiang: string | undefined, other: string | undefined, half: string | undefined) => {
    const units = numberValue(amount)
    const gramsPerUnit = jin ? 600 : other === '市斤' ? 500 : 37.5
    const grams = extraLiang
      ? units * gramsPerUnit + (numberValue(extraLiang) + (half ? 0.5 : 0)) * 37.5
      : (units + (half ? 0.5 : 0)) * gramsPerUnit
    return Number.isFinite(grams) ? grams + 'g' : token
  })
}

export function hasUnspecifiedMarketWeight(raw: string): boolean {
  if (!/[斤兩]/u.test(raw)) return false
  const remaining = normalizeMarketWeights(raw)
  return /[台臺市港司]斤|[台臺港]兩/u.test(remaining) || UNSPECIFIED_MARKET_WEIGHT.test(remaining)
}

/** Reads a serving declared for one food. A mass/volume takes precedence over a piece count. */
export function readFoodQuantity(raw: string): FoodQuantity | null {
  const text = normalizeMarketWeights(raw).trim()
  const matches = Array.from(text.matchAll(TOKEN)).filter(m => {
    const before = text.slice(0, m.index).trimEnd()
    const after = text.slice(m.index! + m[0].length).trimStart()
    // A nutrition panel, a range or a nutrient amount does not specify the amount eaten.
    if (m[0] === '三杯' && /^(?:雞|中卷|小卷|透抽|花枝|魷魚|蛤[蜊蠣]|杏鮑菇|豆腐|茄子|炒飯)/.test(after)) return false
    if (m[0] === '九份' && /^(?:芋圓|老街)/.test(text.slice(m.index! + m[0].length))) return false
    // A nutrient amount such as 總糖15g does not describe food eaten. A named food ending
    // in 糖 (including an unknown sweetener) can still have a real, user-entered weight.
    if (before.endsWith('糖') && (isNutritionLabelOnly(before) || /(?:營養標示|每一?份|添加糖$|總糖$)/u.test(before))) return false
    return !/(?:每|每份|每一份|蛋白質|蛋白質含量|碳水|脂肪|鈉|[-–—~～至]\s*)$/.test(before)
      && !/^(?:蛋白質|脂肪|碳水|鈉|熱量)/.test(after)
      && !/^\s*[-–—~～至]\s*[\d半零一二兩三四五六七八九十]/.test(after)
      && m[2] !== '毫克'
  })
  const match = matches.find(m => METRIC_UNIT.test(m[2]!)) ?? matches[0]
  if (!match) return null

  const unitText = match[2]!.toLowerCase()
  let value = numberValue(match[1]!) + (match[3] ? 0.5 : 0)
  if (!Number.isFinite(value)) return null
  if (/^(?:公斤|千克|kg|公升|升|l)$/.test(unitText)) value *= 1000
  const unit = /^(?:公克|克|公斤|千克|kg|g)$/.test(unitText)
    ? 'g'
    : /^(?:毫升|公升|升|l|ml|cc)$/.test(unitText) ? 'ml' : unitText.includes('米杯') ? '米杯' : unitText === '量杯' ? '杯' : unitText === '小匙' ? '茶匙' : unitText === '湯匙' ? '大匙' : unitText as FoodQuantityUnit

  // Remove the full portion annotation, including count and weight when both are present.
  let name = text
  for (const m of [...matches].reverse()) {
    name = name.slice(0, m.index) + name.slice(m.index! + m[0].length)
  }
  name = name.replace(/\(\s*[,、;]+\s*/g, '(').replace(/\s*[,、;]+\s*\)/g, ')')
    .replace(/([,、;])\s*[,、;]+/g, '$1')
    .replace(/(?:大約|大概|約)?\s*\(\s*(?:大約|約)?\s*\)/g, '')
    .replace(/^(?:大約|約)\s*|\s*(?:大約|約)$/g, '').trim()
  return { value, unit, token: match[0], name }
}

// The item may be unknown or the number may describe a label. A supplied number is not a missing amount.
export function hasWrittenFoodMeasurement(raw: string): boolean {
  return Array.from(normalizeMarketWeights(raw).matchAll(TOKEN)).some(match =>
    METRIC_UNIT.test(match[2]!))
}

/** Explicit estimates must not be promoted to user-weighed grams. */
export function isEstimatedFoodQuantity(label: string): boolean {
  return /目測|大約|大概|約莫|估重|估計|估算|粗估|左右|約\s*(?=[\d半一二三四五六七八九十])/u.test(label)
}

/** A nutrition panel describes the food's contents. It does not identify a dish or a serving eaten. */
export function isNutritionLabelOnly(raw: string): boolean {
  const text = raw.normalize('NFKC').toLowerCase()
  const nutrient = /蛋白質|碳水化合物|碳水|飽和脂肪|反式脂肪|脂肪|膳食纖維|添加糖|總糖|糖|鈉|熱量|卡路里|protein|carbohydrates?|carbs?|fats?|sodium|calories?|fiber/gu
  if (!nutrient.test(text)) return false
  const remainder = text.replace(nutrient, '')
    .replace(/營養(?:標示|標籤)|每一?份|一份|含量|含有|公克|毫克|大卡|千卡|kcal|mg|grams?|g|克|份|含/gu, '')
    .replace(/[\s\p{P}\d+%=]+/gu, '')
  return remainder.length === 0
}
