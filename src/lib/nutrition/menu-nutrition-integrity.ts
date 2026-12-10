type MenuNutrition = {
  calories: number
  protein_g?: number | null
  carbs_g?: number | null
  fat_g?: number | null
  nutrition_trace?: { source_type?: string; source_url?: string; nutrition_conflict_status?: string }
}

/** Quarantine untraceable, materially inconsistent rows; never rewrite calories from 4/4/9. */
export function menuNutritionUsable(row: MenuNutrition): boolean {
  const values = [row.calories, row.protein_g, row.carbs_g, row.fat_g]
  if (values.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) return false
  const trace = row.nutrition_trace
  if (trace?.nutrition_conflict_status === 'unresolved') return false
  // Labels may include fibre, polyols or other energy factors; a cited source needs individual review.
  if (trace?.source_url && trace.source_type === 'official') return true
  const implied = row.protein_g! * 4 + row.carbs_g! * 4 + row.fat_g! * 9
  return Math.abs(row.calories - implied) <= Math.max(50, row.calories * 0.2)
}
