import type { CommonFoodItem, FoodRecordDraft, FoodRecordNutrition, PortionPresetId } from './types'

const OIL_KCAL: Record<NonNullable<FoodRecordDraft['oilLevel']>, number> = {
  none: 0,
  light: 45,
  normal: 90,
  heavy: 150,
}

const SAUCE_KCAL: Record<NonNullable<FoodRecordDraft['sauceLevel']>, number> = {
  none: 0,
  light: 25,
  normal: 55,
  heavy: 95,
}

const RICE_KCAL: Record<NonNullable<FoodRecordDraft['riceAmount']>, number> = {
  less: -60,
  normal: 0,
  extra: 90,
}

const SUGAR_KCAL: Record<NonNullable<FoodRecordDraft['sugarLevel']>, number> = {
  none: 0,
  light: 25,
  half: 55,
  full: 90,
}

export function amountForPreset(item: CommonFoodItem, preset: PortionPresetId, customAmount?: number): number {
  if (preset === 'small') return item.smallAmount
  if (preset === 'large') return item.largeAmount
  if (preset === 'custom') return customAmount ?? item.normalAmount
  return item.normalAmount
}

export function inferPresetFromAmount(item: CommonFoodItem, amount: number): PortionPresetId {
  if (amount === item.normalAmount) return 'normal'
  if (amount === item.smallAmount) return 'small'
  if (amount === item.largeAmount) return 'large'
  return 'custom'
}

export function defaultFoodRecordDraft(item: CommonFoodItem): FoodRecordDraft {
  return {
    p0_food_id: item.id,
    foodType: item.foodType,
    sourceType: item.sourceType,
    portionPreset: 'normal',
    amount: item.normalAmount,
    unit: item.defaultUnit,
    oilLevel: item.supportsOilOptions ? 'none' : undefined,
    cookingMethod: item.supportsCookingMethod ? 'grilled' : undefined,
    sauceLevel: item.supportsSauce ? 'none' : undefined,
    riceAmount: item.supportsRiceAmount ? 'normal' : undefined,
    sugarLevel: item.supportsSugarLevel ? 'none' : undefined,
    toppings: [],
    barcodeMetadata: item.barcodeMetadata,
  }
}

function usesWeightBasedNutrition(item: CommonFoodItem, draft: FoodRecordDraft): boolean {
  const unit = (draft.unit || item.defaultUnit || 'g').toLowerCase()
  return unit === 'g' || unit === 'ml'
}

export function calculateUnroundedFoodRecordNutrition(item: CommonFoodItem, draft: FoodRecordDraft): FoodRecordNutrition {
  const manual = draft.manualOverride
  const weightBased = usesWeightBasedNutrition(item, draft)
  const divisor = weightBased
    ? item.baseAmount > 0
      ? item.baseAmount
      : 100
    : item.normalAmount > 0
      ? item.normalAmount
      : 1
  const gramsPerUnit = draft.unit === 'ml' && item.baseUnit === 'g' ? item.densityGPerMl ?? 1 : 1
  const ratio = draft.amount * gramsPerUnit / divisor

  let calories = (weightBased ? item.kcalBase : item.kcalDefault) * ratio
  const protein = (weightBased ? item.proteinBase_g : item.proteinDefault_g) * ratio
  let carbs = (weightBased ? item.carbsBase_g : item.carbsDefault_g) * ratio
  let fat = (weightBased ? item.fatBase_g : item.fatDefault_g) * ratio
  const sodium = (weightBased ? item.sodiumBase_mg : item.sodiumDefault_mg) * ratio

  if (draft.oilLevel && item.supportsOilOptions) {
    const oilCalories = OIL_KCAL[draft.oilLevel]
    calories += oilCalories
    fat += oilCalories / 9
  }
  if (draft.sauceLevel && item.supportsSauce) calories += SAUCE_KCAL[draft.sauceLevel]
  if (draft.riceAmount && item.supportsRiceAmount) calories += RICE_KCAL[draft.riceAmount]
  if (draft.sugarLevel && item.supportsSugarLevel) {
    const sugarCalories = SUGAR_KCAL[draft.sugarLevel]
    calories += sugarCalories
    carbs += sugarCalories / 4
  }
  if (draft.toppings?.length) calories += draft.toppings.length * 45

  return {
    calories: manual?.calories ?? calories, protein_g: manual?.protein_g ?? protein,
    carbs_g: manual?.carbs_g ?? carbs, fat_g: manual?.fat_g ?? fat, sodium_mg: manual?.sodium_mg ?? sodium,
  }
}

export function calculateFoodRecordNutrition(item: CommonFoodItem, draft: FoodRecordDraft): FoodRecordNutrition {
  const raw = calculateUnroundedFoodRecordNutrition(item, draft)
  return {
    calories: Math.round(raw.calories), protein_g: Math.round(raw.protein_g * 10) / 10,
    carbs_g: Math.round(raw.carbs_g * 10) / 10, fat_g: Math.round(raw.fat_g * 10) / 10,
    sodium_mg: Math.round(raw.sodium_mg),
  }
}

export function foodTypeSubtitle(item: CommonFoodItem, nutrition: FoodRecordNutrition): string {
  if (item.foodType === 'sauce') {
    return `調味料 · 約 ${nutrition.calories} kcal`
  }
  if (item.foodType === 'drink' && nutrition.calories <= 5) {
    return `${nutrition.calories} kcal · 飲品`
  }
  if (item.foodType === 'meal') {
    return '組合餐 · 熱量會依份量、飯量與醬汁估算'
  }
  if (item.foodType === 'staple') {
    return '主食 · 資料庫估算'
  }
  return `${item.category} · 約 ${nutrition.calories} kcal`
}
