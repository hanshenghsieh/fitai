import { tofuPortionChoices } from '../tofu-portion-choices'
import { readFoodQuantity } from '../food-quantity'
import { resolveWhiteRicePortion, WHITE_RICE_CANONICAL_ID, WHITE_RICE_PORTIONS } from '../rice-portion-profile'
import { defaultFoodRecordDraft, inferPresetFromAmount } from './calculate'
import { getP0FoodByNormalizedLabel } from './catalog'
import { normalizeP0Name } from './normalize'
import type { CommonFoodItem } from './types'

/** Only apply a quantity to the food it actually describes. */
export function portionFromQuery(item: CommonFoodItem, query: string) {
  const quantity = readFoodQuantity(query)
  const isRice = item.id === WHITE_RICE_CANONICAL_ID
  if (!quantity) {
    if (!isRice) return null
    const rice = resolveWhiteRicePortion(query)
    return { amount: rice.amount, unit: 'g', label: rice.label }
  }

  const name = normalizeP0Name(quantity.name)
  if (![item.name, ...item.aliases].some(alias => normalizeP0Name(alias) === name)) return null
  const { value, unit, token } = quantity
  if (item.gramsPerPiece && (unit === '顆' || unit === '個') && item.baseUnit === 'g') {
    return { amount: value * item.gramsPerPiece, unit: 'g', label: `${token}（約 ${value * item.gramsPerPiece}g 可食部）` }
  }
  if (isRice && unit === '碗') {
    return { amount: value * WHITE_RICE_PORTIONS.bowl.amount, unit: 'g', label: token }
  }
  if ((unit === '茶匙' || unit === '大匙') && item.densityGPerMl && item.baseUnit === 'g') {
    const milliliters = value * (unit === '茶匙' ? 5 : 15)
    return { amount: Number((milliliters * item.densityGPerMl).toFixed(3)), unit: 'g', label: token }
  }
  if (unit === 'g' || unit === 'ml') {
    const knownDensity = unit === 'ml' && item.baseUnit === 'g' && item.densityGPerMl != null
    if (!knownDensity && !item.baseUnit.toLowerCase().split('/').includes(unit)) return null
    return { amount: value, unit, label: `${value}${unit}` }
  }
  if (item.defaultUnit.split('/').includes(unit)) {
    return { amount: value, unit: item.defaultUnit, label: token }
  }
  if (unit === '份') {
    return { amount: value * item.normalAmount, unit: item.defaultUnit, label: token }
  }
  return null
}

export function foodRecordDraftForQuery(item: CommonFoodItem, query: string, portion = portionFromQuery(item, query)) {
  const draft = defaultFoodRecordDraft(item)
  if (!portion) return draft
  return {
    ...draft,
    amount: portion.amount,
    unit: portion.unit,
    portionPreset: portion.unit === item.defaultUnit ? inferPresetFromAmount(item, portion.amount) : 'custom' as const,
  }
}

/** Kitchen portions with no known edible weight cannot use a default packet, fillet or plate. */
export function kitchenPortionClarification(query: string): string | null {
  const quantity = readFoodQuantity(query)
  const label = (quantity?.name ?? query).normalize('NFKC').replace(/\s+/g, '')
  if (tofuPortionChoices(query).length) return '請選豆腐種類，例如板豆腐、嫩豆腐或油豆腐。'
  if (/炊飯$/.test(label) || /^(?:一鍋|整鍋)?[0-9一二兩三四五六七八九十]+人份.+/.test(label)) {
    return '請填整鍋的食材用量，並註明吃了幾份。例如「乾白米 300g＋熟雞胸肉 150g＋水 450ml，分 4 份」。有用雞油、雞汁或醬料也請列出。'
  }
  if (/^(?:(?:一|1)?[大小]?碗)?(?:蛤[蜊蠣]|文蛤)湯(?:(?:一|1)?[大小]?碗)?$/.test(label)) {
    return '請填實際吃到的去殼蛤蜊肉重量，湯底和用油另外列出。整碗湯的重量無法換算成蛤蜊肉。'
  }
  if (label === '雞汁' || label === '烤雞汁') {
    return '雞汁可能含雞油。請依包裝營養標示換算，或把分離出的油脂與湯汁分開記錄。'
  }
  if (/^(?:原味)?豆[漿奶]$/.test(label)) {
    return '請註明是無糖或含糖豆漿，例如「無糖豆漿 250ml」。若有品牌包裝，可依營養標示填寫。'
  }
  if (!quantity) return null
  if (quantity.unit === '匙') return '一匙的容量不一定相同。請註明茶匙、大匙或實秤克數。'
  if (/^(?:炒蛋|炒雞蛋)$/.test(quantity.name)) {
    return '炒蛋的熱量取決於用油。請填生雞蛋的顆數或重量與用油量，例如「生雞蛋 100g＋橄欖油 5g」。'
  }
  if (/^(?:烤雞肉|香烤雞肉)$/.test(quantity.name)) {
    return '請填實際吃下的雞肉部位與是否帶皮，例如「烤雞胸肉（熟）150g」。'
  }
  if (/(帶殼|含殼|連殼)/.test(quantity.name) && /蛤[蜊蠣蜆]|文蛤|蜆仔/.test(quantity.name)) {
    return '帶殼重量包含不能吃的外殼。請填去殼後的蛤蜊肉重量，並註明生重或熟重。'
  }
  if (/骰子牛/.test(quantity.name) && !/(肩|里肌|肋|腰脊|後腿)/.test(quantity.name)) {
    return '骰子牛指切法，各部位的油脂差異很大。請填包裝標示的牛肉部位、生重或熟重，或依包裝營養標示手動填寫。'
  }
  if (/牛小排/.test(quantity.name) && !/生|熟/.test(quantity.name)) {
    return '請註明牛小排的生重或熟重，以及是否含骨，例如「去骨牛小排（生）220g」。也可以依包裝營養標示填寫。'
  }
  if (!/^(盤|盒|片|塊|個|碗)$/.test(quantity.unit)) return null
  const item = getP0FoodByNormalizedLabel(quantity.name)
  if (!item || portionFromQuery(item, query)) return null
  if (item.foodType !== 'ingredient' && !item.category.startsWith('食材 /')) return null
  const oilHint = /炒|煎/.test(quantity.name) ? '，並列出用油克數或註明無油' : ''
  return `「${quantity.token}」的重量不固定。請輸入實際吃下的可食重量${oilHint}，例如「${quantity.name} 100g」。`
}
