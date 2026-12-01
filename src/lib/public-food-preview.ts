export type PublicFoodPortion = {
  label: string
  query: string
  calories: number
  protein_g: number
  carbs_g?: number
  fat_g?: number
}

export type PublicFoodResult = {
  id: string
  name: string
  detail: string
  sourceUrl?: string
  portions: PublicFoodPortion[]
  initialIndex: number
}

// Written only after an explicit sign-in action. Keep the query out of URLs and analytics.
const draftKey = 'betterbit:public-food-review'
export function rememberPublicFood(query: string, id: string) {
  try { sessionStorage.setItem(draftKey, JSON.stringify({ query, id, at: Date.now() })) } catch { /* storage unavailable */ }
}

export function takePublicFoodReview(): { query: string; id: string } | null {
  try {
    const raw = sessionStorage.getItem(draftKey)
    if (!raw) return null
    sessionStorage.removeItem(draftKey)
    const draft = JSON.parse(raw)
    if (typeof draft.id === 'string' && draft.id.length <= 200 && typeof draft.query === 'string' && draft.query.trim() && draft.query.length <= 100 &&
        Number.isFinite(draft.at) && Date.now() - draft.at >= 0 && Date.now() - draft.at <= 24 * 60 * 60 * 1000) return { query: draft.query, id: draft.id }
  } catch { /* expired or unavailable session */ }
  return null
}
