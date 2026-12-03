import { getWholeFoodById } from '../home-cooked/whole-food-registry'
import type { CommonFoodItem } from './types'
import {
  calculateWhiteRiceNutrition,
  WHITE_RICE_ALIASES,
  WHITE_RICE_BASE,
  WHITE_RICE_PORTIONS,
  WHITE_RICE_SERVING_OPTIONS,
} from '@/lib/nutrition/rice-portion-profile'

export type P0ItemOverride = Partial<
  Pick<
    CommonFoodItem,
    | 'exactSearchOnly'
    | 'name'
    | 'category'
    | 'foodType'
    | 'aliases'
    | 'defaultServing'
    | 'servingOptions'
    | 'baseAmount'
    | 'baseUnit'
    | 'densityGPerMl'
    | 'estimationAssumption'
    | 'referenceUrl'
    | 'referenceSample'
    | 'hasSodiumReference'
    | 'referenceDescription'
    | 'kcalBase'
    | 'proteinBase_g'
    | 'fatBase_g'
    | 'carbsBase_g'
    | 'sodiumBase_mg'
    | 'smallAmount'
    | 'normalAmount'
    | 'largeAmount'
    | 'defaultUnit'
    | 'kcalDefault'
    | 'proteinDefault_g'
    | 'fatDefault_g'
    | 'carbsDefault_g'
    | 'sodiumDefault_mg'
    | 'supportsOilOptions'
    | 'supportsCookingMethod'
    | 'supportsSauce'
    | 'supportsRiceAmount'
    | 'supportsSugarLevel'
    | 'supportsToppings'
  >
>

// TFDA R5000101 and H1150201, per 100 g: https://data.gov.tw/dataset/8543
// FAO/INFOODS Density Database v2, beverages: soy drink 1.08 g/ml, soya + sugar 1.05 g/ml.
function soyDrinkProfile(sweetened: boolean): P0ItemOverride {
  const sample = getWholeFoodById(sweetened ? 'so040' : 'so006')!
  return {
    foodType: 'drink',
    category: '飲料 / 豆漿',
    defaultServing: { amount: 250, unit: 'ml' },
    defaultUnit: 'ml',
    baseAmount: 100,
    baseUnit: 'g',
    densityGPerMl: sample.density_g_per_ml,
    smallAmount: 200,
    normalAmount: 250,
    largeAmount: 400,
    servingOptions: [
      { label: '小杯', amount: 200, unit: 'ml' },
      { label: '中杯', amount: 250, unit: 'ml' },
      { label: '大杯', amount: 400, unit: 'ml' },
      { label: '自訂', amount: null, unit: 'ml' },
    ],
    kcalBase: sample.calories_per_100,
    proteinBase_g: sample.protein_g_per_100,
    fatBase_g: sample.fat_g_per_100,
    carbsBase_g: sample.carbs_g_per_100,
    sodiumBase_mg: sample.sodium_mg_per_100,
    estimationAssumption: sweetened
      ? '依食藥署含糖豆漿樣品估算，每 100 毫升約 105 公克。'
      : '依食藥署無糖豆漿樣品估算，每 100 毫升約 108 公克。',
  }
}

// TFDA samples are per 100 g. FAO/INFOODS Density Database v2 gives 1.03 g/ml for fluid milk.
function milkProfile(id: 'da001' | 'da002'): P0ItemOverride {
  const sample = getWholeFoodById(id)!
  return {
    aliases: sample.aliases.filter(name => /(?:全脂|低脂)/u.test(name)), exactSearchOnly: true, baseUnit: 'g', densityGPerMl: sample.density_g_per_ml,
    kcalBase: sample.calories_per_100, proteinBase_g: sample.protein_g_per_100,
    carbsBase_g: sample.carbs_g_per_100, fatBase_g: sample.fat_g_per_100, sodiumBase_mg: sample.sodium_mg_per_100,
    referenceSample: 'TFDA ' + sample.food_id, referenceUrl: sample.source_url,
    hasSodiumReference: true, referenceDescription: sample.source + '。' + sample.note,
    estimationAssumption: sample.note,
  }
}

// TFDA measures the filtered brewed liquid. The calorie and protein references are for tea without additions.
function unsweetenedTea(sample: string, proteinBase_g: number): P0ItemOverride {
  return {
    exactSearchOnly: true,
    referenceUrl: 'https://data.gov.tw/dataset/8543',
    referenceDescription: '無糖茶湯 · 熱量參照食藥署 ' + sample + ' 的沖泡茶湯，每100克0大卡，茶湯毫升以約等重換算。',
    kcalBase: 0,
    proteinBase_g,
  }
}

/** Canonical fixes on top of P0 seed rows (do not edit the 1MB seed JSON). */
const whiteRice = getWholeFoodById('st001')!
const bowlOfWhiteRice = calculateWhiteRiceNutrition(WHITE_RICE_PORTIONS.bowl.amount)

export const P0_ITEM_OVERRIDES: Record<string, P0ItemOverride> = {
  bb_p0_0470: milkProfile('da002'),
  bb_p0_0471: milkProfile('da001'),
  bb_p0_0454: { aliases: ['哈蜜瓜'], exactSearchOnly: true, referenceDescription: '一般哈密瓜可食果肉估算，品種未指定。' },
  bb_p0_0621: { exactSearchOnly: true },
  bb_p0_0560: {
    aliases: ['清水', '純水', '溫開水', '冷開水', '熱開水', '煮沸飲用水'],
    referenceUrl: 'https://www.cdc.gov/healthy-weight-growth/water-healthy-drinks/',
    referenceDescription: '無添加飲用水，能量為零',
  },
  bb_p0_0563: unsweetenedTea('O0701301', 0.1),
  bb_p0_0564: unsweetenedTea('O0700501', 0.1),
  bb_p0_0565: unsweetenedTea('O0700801', 0),
  bb_p0_0566: { exactSearchOnly: true },
  bb_p0_0567: { exactSearchOnly: true },
  bb_p0_0568: { exactSearchOnly: true },
  bb_p0_0576: {
    aliases: ['無糖可樂', '無糖可口可樂', '可口可樂Zero', 'Coke Zero', 'Coca-Cola Zero Sugar', '零度可樂'],
  },
  bb_p0_0278: soyDrinkProfile(true),
  bb_p0_0279: soyDrinkProfile(false),
  bb_p0_0280: soyDrinkProfile(true),
  bb_p0_0001: {
    aliases: ['beef short rib', 'beef short ribs', 'short ribs'],
  },
  bb_p0_0011: {
    aliases: ['板腱牛排', '板腱', 'blade steak', 'flat iron steak'],
  },
  bb_p0_0012: {
    aliases: ['沙朗牛', '沙朗', 'sirloin', 'sirloin steak'],
  },
  bb_p0_0013: {
    aliases: [
      '菲力牛',
      '菲力',
      '牛菲力',
      '牛里肌',
      '牛柳',
      '菲力排',
      '菲力牛肉',
      'tenderloin',
      'beef tenderloin',
      'filet mignon',
      'fillet steak',
      'tenderloin steak',
    ],
    kcalBase: 205,
    proteinBase_g: 27,
    fatBase_g: 10,
    carbsBase_g: 0,
    sodiumBase_mg: 55,
    kcalDefault: 308,
    proteinDefault_g: 40.5,
    fatDefault_g: 15,
    carbsDefault_g: 0,
    sodiumDefault_mg: 83,
  },
  bb_p0_0014: {
    aliases: ['肋眼', 'ribeye', 'rib eye', 'ribeye steak'],
  },
  bb_p0_0015: {
    aliases: ['紐約客', 'new york strip', 'strip steak', 'ny strip'],
  },
  bb_p0_0281: {
    foodType: 'staple',
    category: '主食 / 飯類',
    aliases: WHITE_RICE_ALIASES,
    referenceUrl: whiteRice.source_url,
    referenceSample: 'USDA FDC 169757',
    hasSodiumReference: whiteRice.sodium_mg_per_100 != null,
    referenceDescription: whiteRice.source,
    estimationAssumption: '以 USDA 無鹽長粒熟白飯為每 100 克 130 大卡的參考。加水量會改變熟飯的熱量密度。若用白米加 1.1 倍水以電鍋煮，可改選「白米加水1.1倍煮的白飯」（食藥署樣品每 100 克 183 大卡）。',
    defaultServing: { amount: WHITE_RICE_PORTIONS.bowl.amount, unit: 'g' },
    servingOptions: WHITE_RICE_SERVING_OPTIONS,
    baseAmount: WHITE_RICE_BASE.amount,
    baseUnit: WHITE_RICE_BASE.unit,
    kcalBase: WHITE_RICE_BASE.calories,
    proteinBase_g: WHITE_RICE_BASE.protein_g,
    carbsBase_g: WHITE_RICE_BASE.carbs_g,
    fatBase_g: WHITE_RICE_BASE.fat_g,
    sodiumBase_mg: WHITE_RICE_BASE.sodium_mg,
    smallAmount: WHITE_RICE_PORTIONS.half_bowl.amount,
    normalAmount: WHITE_RICE_PORTIONS.bowl.amount,
    largeAmount: WHITE_RICE_PORTIONS.large_bowl.amount,
    defaultUnit: 'g',
    kcalDefault: bowlOfWhiteRice.calories,
    proteinDefault_g: bowlOfWhiteRice.protein_g,
    carbsDefault_g: bowlOfWhiteRice.carbs_g,
    fatDefault_g: bowlOfWhiteRice.fat_g,
    sodiumDefault_mg: bowlOfWhiteRice.sodium_mg,
    supportsSauce: false,
    supportsRiceAmount: false,
    supportsOilOptions: false,
    supportsCookingMethod: false,
  },
  bb_p0_0301: {
    foodType: 'staple',
    supportsSauce: false,
    supportsRiceAmount: false,
    supportsOilOptions: false,
    supportsCookingMethod: false,
  },
  bb_p0_0349: {
    supportsSauce: false,
    supportsOilOptions: false,
    supportsCookingMethod: false,
  },
  bb_p0_0422: {
    foodType: 'staple',
    category: '主食',
    supportsOilOptions: false,
    supportsCookingMethod: false,
    supportsSauce: false,
  },
  bb_p0_0531: {
    foodType: 'staple',
    category: '主食 / 麵食',
    aliases: [
      '白饅頭',
      '蒸饅頭',
      'mantou',
      'steamed bun',
      'Chinese steamed bun',
    ],
    defaultServing: { amount: 100, unit: 'g' },
    servingOptions: [
      { label: '小顆', amount: 70, unit: 'g' },
      { label: '一般', amount: 100, unit: 'g' },
      { label: '大顆', amount: 130, unit: 'g' },
      { label: '自訂', amount: null, unit: 'g' },
    ],
    smallAmount: 70,
    normalAmount: 100,
    largeAmount: 130,
    defaultUnit: 'g',
    baseAmount: 100,
    baseUnit: 'g',
    kcalBase: 220,
    proteinBase_g: 6.5,
    fatBase_g: 1.0,
    carbsBase_g: 47,
    sodiumBase_mg: 150,
    kcalDefault: 220,
    proteinDefault_g: 6.5,
    fatDefault_g: 1.0,
    carbsDefault_g: 47,
    sodiumDefault_mg: 150,
    supportsOilOptions: false,
    supportsCookingMethod: false,
    supportsSauce: false,
    supportsRiceAmount: false,
  },
  /** 菜包 — 單顆點心，非組合餐（seed 誤設 600 kcal + 醬汁） */
  bb_p0_0530: {
    foodType: 'snack',
    category: '台式小吃 / 包子',
    aliases: ['高麗菜包', '素菜包'],
    defaultServing: { amount: 1, unit: '顆' },
    servingOptions: [
      { label: '小顆', amount: 1, unit: '顆' },
      { label: '一般', amount: 1, unit: '顆' },
      { label: '大顆', amount: 1, unit: '顆' },
      { label: '自訂', amount: null, unit: '顆' },
    ],
    smallAmount: 0.85,
    normalAmount: 1,
    largeAmount: 1.2,
    defaultUnit: '顆',
    baseAmount: 1,
    baseUnit: 'serving',
    kcalBase: 200,
    proteinBase_g: 7,
    fatBase_g: 5,
    carbsBase_g: 32,
    sodiumBase_mg: 420,
    kcalDefault: 200,
    proteinDefault_g: 7,
    fatDefault_g: 5,
    carbsDefault_g: 32,
    sodiumDefault_mg: 420,
    supportsOilOptions: false,
    supportsCookingMethod: false,
    supportsSauce: false,
    supportsRiceAmount: false,
  },
  /** 肉包 — 單顆點心 */
  bb_p0_0529: {
    foodType: 'snack',
    category: '台式小吃 / 包子',
    aliases: ['豬肉包'],
    defaultServing: { amount: 1, unit: '顆' },
    servingOptions: [
      { label: '小顆', amount: 1, unit: '顆' },
      { label: '一般', amount: 1, unit: '顆' },
      { label: '大顆', amount: 1, unit: '顆' },
      { label: '自訂', amount: null, unit: '顆' },
    ],
    smallAmount: 0.85,
    normalAmount: 1,
    largeAmount: 1.2,
    defaultUnit: '顆',
    baseAmount: 1,
    baseUnit: 'serving',
    kcalBase: 280,
    proteinBase_g: 12,
    fatBase_g: 10,
    carbsBase_g: 30,
    sodiumBase_mg: 520,
    kcalDefault: 280,
    proteinDefault_g: 12,
    fatDefault_g: 10,
    carbsDefault_g: 30,
    sodiumDefault_mg: 520,
    supportsOilOptions: false,
    supportsCookingMethod: false,
    supportsSauce: false,
    supportsRiceAmount: false,
  },
  /** 包子 — 單顆點心（通用） */
  bb_p0_0528: {
    foodType: 'snack',
    category: '台式小吃 / 包子',
    defaultServing: { amount: 1, unit: '顆' },
    servingOptions: [
      { label: '小顆', amount: 1, unit: '顆' },
      { label: '一般', amount: 1, unit: '顆' },
      { label: '大顆', amount: 1, unit: '顆' },
      { label: '自訂', amount: null, unit: '顆' },
    ],
    smallAmount: 0.85,
    normalAmount: 1,
    largeAmount: 1.2,
    defaultUnit: '顆',
    baseAmount: 1,
    baseUnit: 'serving',
    kcalBase: 240,
    proteinBase_g: 9,
    fatBase_g: 8,
    carbsBase_g: 32,
    sodiumBase_mg: 480,
    kcalDefault: 240,
    proteinDefault_g: 9,
    fatDefault_g: 8,
    carbsDefault_g: 32,
    sodiumDefault_mg: 480,
    supportsOilOptions: false,
    supportsCookingMethod: false,
    supportsSauce: false,
    supportsRiceAmount: false,
  },
}

/** Seed rows in 主食 categories wrongly marked meal — reclassify unless overridden. */
const STAPLE_CATEGORY_RE = /主食|飯類|麵食|麵包/

export function applyStapleCategoryHeuristic(item: CommonFoodItem): CommonFoodItem {
  if (item.foodType !== 'meal') return item
  if (!STAPLE_CATEGORY_RE.test(item.category) && !STAPLE_CATEGORY_RE.test(item.name)) return item
  const plainStapleNames = /^(白飯|糙米飯|麵|吐司|饅頭|飯糰|地瓜|馬鈴薯|玉米)$/
  if (!plainStapleNames.test(item.name)) return item
  return {
    ...item,
    foodType: 'staple',
    supportsSauce: false,
    supportsRiceAmount: false,
    supportsOilOptions: item.supportsOilOptions && /炒|炸|煎/.test(item.name) ? true : false,
    supportsCookingMethod: false,
  }
}
