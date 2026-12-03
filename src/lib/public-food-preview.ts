export const PUBLIC_FOOD_QUERY_MAX_LENGTH = 360

export type PublicFoodPortion = {
  label: string
  query: string
  calories: number
  protein_g: number
  carbs_g?: number
  fat_g?: number
  sodium_mg?: number
}

export type PublicFoodResult = {
  id: string
  name: string
  detail: string
  sourceUrl?: string
  exactBrandedPortion?: boolean
  portions: PublicFoodPortion[]
  initialIndex: number
}

// Written only after an explicit sign-in action. Keep the query out of URLs and analytics.
const draftKey = 'betterbit:public-food-review'
export function rememberPublicFood(query: string, id: string, ownerId?: string) {
  try { sessionStorage.setItem(draftKey, JSON.stringify({ query, id, at: Date.now(), ownerId })) } catch { /* storage unavailable */ }
}

export type PublicFoodReview = { query: string; id: string; at: number; ownerId: string }

function readDraft(): (Omit<PublicFoodReview, 'ownerId'> & { ownerId?: string }) | null {
  const raw = sessionStorage.getItem(draftKey)
  if (!raw) return null
  try {
    const draft = JSON.parse(raw)
    const age = Date.now() - draft.at
    if (typeof draft.id === 'string' && draft.id.trim() && draft.id.length <= (draft.id.startsWith('recipe-') ? PUBLIC_FOOD_QUERY_MAX_LENGTH + 'recipe-'.length : 200) &&
        typeof draft.query === 'string' && draft.query.trim() && draft.query.length <= PUBLIC_FOOD_QUERY_MAX_LENGTH &&
        Number.isFinite(draft.at) && age >= 0 && age <= 24 * 60 * 60 * 1000 &&
        (draft.ownerId === undefined || typeof draft.ownerId === 'string')) return draft
  } catch { /* discard malformed storage */ }
  sessionStorage.removeItem(draftKey)
  return null
}

// Bind the same-tab selection to the authenticated account before displaying it.
// A cached dashboard or a settings refresh can remount the review several times.
export function claimPublicFoodReview(ownerId: string): PublicFoodReview | null {
  if (!ownerId) return null
  try {
    const draft = readDraft()
    if (!draft) return null
    if (draft.ownerId !== undefined && draft.ownerId !== ownerId) {
      sessionStorage.removeItem(draftKey)
      return null
    }
    const review = { ...draft, ownerId }
    if (draft.ownerId === undefined) sessionStorage.setItem(draftKey, JSON.stringify(review))
    return review
  } catch { return null }
}

export function clearPublicFoodReview(review?: PublicFoodReview) {
  try {
    if (review) {
      const stored = readDraft()
      if (!stored || stored.ownerId !== review.ownerId || stored.at !== review.at ||
          stored.query !== review.query || stored.id !== review.id) return
    }
    sessionStorage.removeItem(draftKey)
  } catch { /* storage unavailable */ }
}
