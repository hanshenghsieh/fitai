/** Nutrition Search V2 — shared types (Accuracy First) */

export type NutritionStatus =
  | 'official'
  | 'verified'
  | 'user_entered'
  | 'auto_resolved'
  | 'pending_review'
  | 'pending_confirmation'
  | 'estimated_pending_confirmation'
  | 'estimated'
  | 'unknown'

/** A = official exact, B = official + clarification, C = trusted estimate (future), Unknown = text only */
export type NutritionConfidence = 'A' | 'B' | 'C' | 'Unknown'

export type SearchMatchLevel = 'A' | 'B' | 'C'

export type SearchSourceTier =
  | 'official'
  | 'onr'
  | 'database_estimate'
  | 'food_dna'
  | 'recent'
  | 'favorite'
  | 'unknown'

export interface NutritionMacros {
  calories: number | null
  protein: number | null
  fat: number | null
  carbs: number | null
  fiber: number | null
  sugar: number | null
  sodium: number | null
}

export const NULL_MACROS: NutritionMacros = {
  calories: null,
  protein: null,
  fat: null,
  carbs: null,
  fiber: null,
  sugar: null,
  sodium: null,
}

/**
 * Build 38 BUG 4 — for a `nutrition_status: 'estimated'` candidate, which
 * concrete mechanism produced it. `nutrition_source` is a free-text display
 * string and isn't safe for the UI to branch on; this is the machine-checked
 * discriminator so "🟡 AI 營養估算" is only ever shown for a real network
 * call to the AI (aiEstimateToCandidate in ai-nutrition-fallback.ts), never
 * for the compound ingredient-DB sum (compoundMealCandidateFromLabel in
 * compound-meal-candidate.ts) — the two have very different reliability and
 * must not share a label implying the same thing. Omitted for every
 * non-estimated (official/onr/food_dna/...) candidate.
 */
export type EstimateProvenance = 'ai_estimate' | 'compound_db_estimate' | 'generic_menu_estimate'

export interface SearchV2Candidate {
  id: string
  name: string
  store?: string
  macros: NutritionMacros
  nutrition_status: NutritionStatus
  nutrition_confidence: NutritionConfidence
  nutrition_source: string
  nutrition_source_url?: string
  serving_size?: string
  /** Weight of the entire serving whose nutrition the AI returned. */
  estimated_weight_g?: number
  /** Unrounded nutrition for 100 g of this exact edible ingredient and preparation. */
  macros_per_100g?: NutritionMacros
  /** Whether ingredient quantities were supplied or taken from default reference portions. */
  home_cooked_meta?: import('../home-cooked/types').HomeCookedMeta
  portion_basis?: 'declared' | 'reference'
  reference_serving?: { macros: NutritionMacros; servings: number }
  source_tier: SearchSourceTier
  match_score: number
  explanation: string
  estimate_provenance?: EstimateProvenance
}

export interface ClarificationOption {
  id: string
  label: string
}

export interface ClarificationQuestion {
  id: string
  prompt: string
  options: ClarificationOption[]
  required: boolean
}

export interface ClarificationSession {
  sessionId: string
  originalQuery: string
  questions: ClarificationQuestion[]
  answers: Record<string, string>
  step: number
  maxSteps: number
}

export type UnknownQueueStatus = 'waiting' | 'matched' | 'dismissed' | 'updated' | 'pending_review'

export interface UnknownQueueEntry {
  id: string
  food_name: string
  restaurant: string | null
  image_hash?: string | null
  created_at: string
  times_used: number
  times_requested: number
  last_used: string
  last_requested: string
  waiting_days: number
  possible_matches: string[]
  user_entered_nutrition?: {
    calories: number | null
    protein_g: number | null
    fat_g: number | null
    carbs_g: number | null
    partial?: boolean
  } | null
  priority_score: number
  status: UnknownQueueStatus
}

export interface SearchV2Outcome {
  photo_review_reason?: 'vegetable' | 'menu_portion' | 'corn_cob'
  level: SearchMatchLevel
  action: 'create_official' | 'clarify' | 'create_unknown' | 'pick_candidate'
  query: string
  explanation: string
  candidates: SearchV2Candidate[]
  clarification?: ClarificationSession
  unknown_record?: {
    food_name: string
    restaurant: string | null
    nutrition_status: 'unknown'
    nutrition_confidence: 'Unknown'
    macros: NutritionMacros
    ui_message: string
  }
  official_record?: SearchV2Candidate
}

export interface RematchProposal {
  queue_entry_id: string
  food_name: string
  candidate: SearchV2Candidate
  match_score: number
  message: string
  actions: ('update_record' | 'keep_text' | 'view_diff')[]
}

export interface UnknownAnalytics {
  unknown_foods: number
  top_unknown: Array<{ food_name: string; times_used: number; priority_score?: number }>
  restaurant_unknown: Array<{ restaurant: string; count: number }>
  most_requested: Array<{ food_name: string; times_used: number; priority_score?: number }>
  longest_waiting: Array<{ food_name: string; waiting_days: number; priority_score?: number }>
  priority_queue: Array<{ food_name: string; priority_score: number; times_requested: number }>
  waiting_days_avg: number
  pending_review: number
}

export interface SearchV2Context {
  recentFoods?: Array<{ id: string; name: string; store?: string }>
  favorites?: Array<{ id: string; name: string; store?: string }>
  /** Photo pipeline — guard candidates by visual category */
  visual_category?: import('@/lib/nutrition/food-category-guard').FoodCategory
  /** How confident the visual_category guess itself is — low/medium confidence softens the category guard (see applyVisualCategoryGuard). */
  visual_category_confidence?: import('@/lib/nutrition/food-category-guard').CategoryConfidence
  photo_mode?: boolean
}
