export type NutritionValues = { calories: number; protein_g: number; carbs_g: number; fat_g: number; sodium_mg: number }

/** A review warning, not a claim that rounded label values must match exactly. */
export function hasLargeEnergyMismatch(values: Pick<NutritionValues, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>): boolean {
  const energy = values.protein_g * 4 + values.carbs_g * 4 + values.fat_g * 9
  return Math.abs(values.calories - energy) > Math.max(50, values.calories * 0.2)
}
