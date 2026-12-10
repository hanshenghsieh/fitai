import { kitchenAliases, kitchenFoods, liquidKitchenOil, LIQUID_OIL_GRAMS_PER_ML } from '../home-cooked/kitchen-reference-map'
import { retainedProduceForText } from '../home-cooked/tfda-raw-produce'
import { getWholeFoodById } from '../home-cooked/whole-food-registry'
import { buildServingOptions } from './normalize'
import type { CommonFoodItem, FoodType } from './types'

export function applyKitchenCatalog(byId: Map<string, CommonFoodItem>): void {
  const configured = new Set(kitchenFoods.map(food => food.ref))
  const gramSeeds = new Map([...byId.values()].filter(item => !item.brand && item.baseUnit === 'g' &&
    /^bb_p0_\d+$/u.test(item.id)).map(item => [item.name, Number(item.id.slice('bb_p0_'.length))]))
  const additional = retainedProduceForText.filter(food => !configured.has(food.ref)).map(food => ({
    ...food, p0: food.aliases.map(name => gramSeeds.get(name)).find(id => id !== undefined),
  }))
  const foods: typeof kitchenFoods = [...kitchenFoods, ...additional]
  for (const food of foods) {
    const ref = getWholeFoodById(food.ref)
    if (!ref) throw new Error(`Missing kitchen reference: ${food.ref}`)
    const id = food.p0 ? `bb_p0_${String(food.p0).padStart(4, '0')}` : `ingredient_${ref.id}`
    const existing = byId.get(id)
    const name = existing?.name ?? ref.name_zh
    const isOil = liquidKitchenOil(ref.id)
    const foodType: FoodType = ref.category === 'carb' ? 'staple' : isOil || ref.category === 'sauce' ? 'sauce' : 'ingredient'
    const normalGrams = isOil ? 10 : ref.reference_serving_g ?? 100
    const countBased = existing?.defaultUnit === '顆' && ref.grams_per_piece != null
    const serving = countBased
      ? { foodType, defaultUnit: '顆', smallAmount: existing.smallAmount, normalAmount: existing.normalAmount, largeAmount: existing.largeAmount }
      : { foodType, defaultUnit: 'g', smallAmount: normalGrams / 2, normalAmount: normalGrams, largeAmount: normalGrams * 1.5 }
    const defaultRatio = serving.normalAmount * (countBased ? ref.grams_per_piece! : 1) / 100
    const displayState = food.friedVegetable ? '熟菜可食重量，用油另計' : ref.name_zh
    byId.set(id, {
      ...serving, id, name, exactSearchOnly: food.exactSearchOnly, category: `食材 / ${displayState}`, aliases: kitchenAliases(food, name, ref), tags: [],
      referenceSample: ref.source_url ? ref.source?.match(/^(?:TFDA [A-Z]\d+(?:[、+][A-Z]\d+)*|USDA SR Legacy NDB \d+)/)?.[0].replace(' SR Legacy NDB', '') : undefined,
      hasSodiumReference: ref.sodium_mg_per_100 != null,
      referenceDescription: ref.source_url && ref.note ? ref.note : food.prepared ? `食藥署成品樣本 ${ref.food_id} · 每100克` : undefined,
      referenceUrl: ref.source_url ?? (food.prepared ? 'https://data.gov.tw/dataset/8543' : undefined),
      sourceType: 'database_estimate', defaultServing: { amount: serving.normalAmount, unit: serving.defaultUnit }, servingOptions: buildServingOptions(serving),
      baseAmount: 100, baseUnit: 'g', gramsPerPiece: ref.grams_per_piece, ...(isOil ? { densityGPerMl: LIQUID_OIL_GRAMS_PER_ML } : {}),
      kcalBase: ref.calories_per_100, kcalDefault: ref.calories_per_100 * defaultRatio,
      proteinBase_g: ref.protein_g_per_100, proteinDefault_g: ref.protein_g_per_100 * defaultRatio,
      carbsBase_g: ref.carbs_g_per_100, carbsDefault_g: ref.carbs_g_per_100 * defaultRatio,
      fatBase_g: ref.fat_g_per_100, fatDefault_g: ref.fat_g_per_100 * defaultRatio,
      sodiumBase_mg: ref.sodium_mg_per_100 ?? 0, sodiumDefault_mg: (ref.sodium_mg_per_100 ?? 0) * defaultRatio,
      supportsOilOptions: food.friedVegetable === true || (!isOil && existing?.supportsOilOptions === true), supportsCookingMethod: false, supportsSauce: false,
      supportsRiceAmount: false, supportsSugarLevel: false, supportsToppings: false,
      estimationAssumption: ref.source_url && ref.note ? ref.note : food.prepared ? `依食藥署「${ref.name_zh}」成品可食重量換算。醬料或額外添加物請依實際用量另外計入。` : isOil ? '液態油平量匙約 4.5 克／茶匙、13.5 克／大匙；實際秤重更準。'
        : `依${displayState}每 100 克可食部估算。請分開計入用油與調味料。`,
    })
  }
}
