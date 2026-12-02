import type { PhotoRecipeReview } from './photo-meal-components'
import type { ClarificationSession, EstimateProvenance, SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import type { ConfirmationQuestion, UserConfirmationAnswers } from '@/lib/nutrition/types'
import type { PhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import { buildPhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import {
  photoReferenceWeight,
  photoRequiresPortionChoice,
  photoPortionChosen,
  photoRecipeToReview,
  consumedPhotoGrams,
  createPhotoV2State,
  finalizePhotoV2ToFoodLogPayload,
  photoV2DisplayCandidates,
  photoV2ReadyForLog,
  photoV2UiMessage,
  resolvePhotoOfficialRecord,
  resolvePhotoV2Outcome,
  updatePhotoV2State,
  type PhotoV2State,
} from '@/lib/nutrition/search-v2/photo-pipeline'
import { PHOTO_UI_CANDIDATE_LIMIT } from '@/lib/nutrition/photo-display-limits'

export type { PhotoV2State }

export interface PhotoAccuracyState {
  label: string
  store?: string
  photo_id?: string
  image_hash?: string
  visual_parse: PhotoVisualParse
  photo_ai_original_candidates: string[]
  v2: PhotoV2State
  /** Mapped for PhotoLogSheet — Search V2 candidates */
  candidates: Array<{ id: string; display_name: string; confidence: number }>
  /** Mapped clarification questions from Search V2 */
  confirmation_questions: ConfirmationQuestion[]
  answers: UserConfirmationAnswers
  ready_for_food_log: boolean
  ui_message: string
  show_macros: boolean
  /**
   * Build 38 Task C — the three CASEs (trusted match / candidate picker /
   * AI estimate) are mutually exclusive: only one of show_candidate_picker
   * or show_macros may render a confirmation UI at a time. Before this flag
   * existed, `PhotoLogSheet` showed the picker whenever `candidates.length >
   * 0` with no regard for level, so a trusted Level A match (e.g. 溏心蛋 →
   * 水煮蛋) still listed the losing candidates (7-11 sandwiches etc.)
   * alongside the already-resolved nutrition card.
   */
  show_candidate_picker: boolean
  is_ai_estimate: boolean
  /** Build 38 BUG 4 — only set when is_ai_estimate is true; see EstimateProvenance. */
  estimate_provenance?: EstimateProvenance
  reference_weight_g?: number
  recipe_review?: PhotoRecipeReview
  requires_portion_choice?: boolean
  reviewed_serving?: { macros: SearchV2Candidate['macros']; servings: number; size?: string }
  nutrition_status: 'official' | 'estimated' | 'unknown'
}

export interface NutritionAccuracyLogMeta {
  accuracy_level: 'A' | 'B' | 'C' | 'Unknown'
  source_type: string
  user_confirmed: boolean
  candidate_label: string
  nutrition_status: 'official' | 'estimated' | 'unknown'
  explanation: string
}

function mapClarificationQuestions(session: ClarificationSession | null): ConfirmationQuestion[] {
  if (!session) return []
  return session.questions.slice(0, 3).map(q => ({
    id: q.id as ConfirmationQuestion['id'],
    prompt: q.prompt,
    options: q.options.map(o => ({ id: o.id, label: o.label })),
  }))
}

function mapCandidates(candidates: SearchV2Candidate[]) {
  return candidates.slice(0, PHOTO_UI_CANDIDATE_LIMIT).map(c => ({
    id: c.id,
    display_name: c.store ? `${c.store} · ${c.name}` : c.name,
    confidence: c.match_score / 100,
  }))
}

function buildPhotoAccuracyStateFromV2(v2: PhotoV2State): PhotoAccuracyState {
  const resolved = resolvePhotoV2Outcome(v2)
  const unknown = resolved.action === 'create_unknown'
  const levelA = resolved.level === 'A' && resolved.action === 'create_official'
  const levelC = resolved.level === 'C' && resolved.action === 'create_official'
  const confirmed = v2.user_confirmed
  const picked = resolvePhotoOfficialRecord(v2)
  const requiresPortion = photoRequiresPortionChoice(v2.detected_label, picked)
  const portionChosen = photoPortionChosen(v2.answers, picked)
  const recipe = photoRecipeToReview(v2.detected_label, picked)
  const recipeConfirmed = !recipe || (!recipe.needsIngredientAmounts && v2.answers.confirmed_recipe_id === recipe.id)
  const finalized = (confirmed || Boolean(v2.selected_candidate_id && v2.answers.portion_size)) && Boolean(picked)

  // Build 38 Task C — CASE 1/2/3 are mutually exclusive:
  // CASE 1 (trusted Level A): show_macros only, never the picker.
  // CASE 2 (ambiguous Level B / clarify, not yet picked): picker only.
  // CASE 3 (AI fallback, Level C): show_macros (marked as AI estimate) only,
  //   never a multi-item picker — the AI already committed to one estimate.
  // Once the user has picked+confirmed out of CASE 2, treat it the same as
  // CASE 1 for rendering purposes (macro card only, picker hides).
  const oneReferenceFood = requiresPortion && !!picked && resolved.action === 'pick_candidate' &&
    resolved.candidates.length === 1 && resolved.candidates[0]?.id === picked.id &&
    (v2.visual_parse.recognition_confidence ?? v2.visual_parse.category_confidence) !== 'low'
  const showCandidatePicker = !unknown && !levelA && !levelC && !finalized && !oneReferenceFood

  return {
    label: v2.detected_label,
    store: v2.store,
    photo_id: v2.photo_id,
    image_hash: v2.image_hash,
    visual_parse: v2.visual_parse,
    photo_ai_original_candidates: v2.photo_ai_original_candidates,
    v2,
    candidates: mapCandidates(photoV2DisplayCandidates(v2)),
    confirmation_questions: mapClarificationQuestions(v2.clarification),
    answers: {
      user_confirmed: v2.user_confirmed,
      selected_candidate_id: v2.selected_candidate_id,
      ...v2.answers,
    },
    ready_for_food_log: photoV2ReadyForLog(v2),
    ui_message: photoV2UiMessage(v2),
    show_macros: recipeConfirmed && !unknown && (!requiresPortion || portionChosen) && (levelA || levelC || finalized || oneReferenceFood),
    show_candidate_picker: showCandidatePicker,
    is_ai_estimate: levelC,
    estimate_provenance: levelC ? picked?.estimate_provenance : undefined,
    recipe_review: recipe ? { id: recipe.id, name: recipe.name, components: recipe.components, needsIngredientAmounts: recipe.needsIngredientAmounts } : undefined,
    reference_weight_g: photoReferenceWeight(picked),
    requires_portion_choice: requiresPortion,
    reviewed_serving: picked?.reference_serving ? { ...picked.reference_serving, size: picked.serving_size } : undefined,
    nutrition_status: unknown ? 'unknown' : levelC || (requiresPortion && v2.answers.portion_size !== 'measured') ? 'estimated' : 'official',
  }
}

export function buildPhotoAccuracyInput(label: string, opts?: { store?: string }) {
  return { label: label.trim() || '未知食物', store: opts?.store, photo_parse: true as const }
}

export function createPhotoAccuracyState(
  label: string,
  opts?: { store?: string; photo_id?: string; image_hash?: string; visual_parse?: PhotoVisualParse; recognition_confidence?: PhotoVisualParse['category_confidence'] }
): PhotoAccuracyState {
  const visual_parse = opts?.visual_parse ?? buildPhotoVisualParse(label, opts?.recognition_confidence)
  const v2 = createPhotoV2State(label, { ...opts, visual_parse })
  return buildPhotoAccuracyStateFromV2(v2)
}

/** Hydrate UI state from server-built PhotoV2State (avoids heavy client-side search on iOS). */
export function photoAccuracyStateFromV2(v2: PhotoV2State): PhotoAccuracyState {
  const outcome = resolvePhotoV2Outcome(v2)
  if (outcome.action === 'create_unknown' && v2.outcome.action !== 'create_unknown') {
    return buildPhotoAccuracyStateFromV2({ ...v2, outcome, answers: {}, user_confirmed: false, selected_candidate_id: undefined, clarification: null })
  }
  return buildPhotoAccuracyStateFromV2(outcome === v2.outcome ? v2 : { ...v2, outcome })
}

export function updatePhotoAccuracyState(
  state: PhotoAccuracyState,
  patch: Partial<UserConfirmationAnswers>
): PhotoAccuracyState {
  const clarificationKeys = state.v2.clarification?.questions.map(q => q.id) ?? []
  let v2 = state.v2

  for (const qid of clarificationKeys) {
    const val = (patch as Record<string, unknown>)[qid]
    if (typeof val === 'string') {
      v2 = updatePhotoV2State(v2, { clarification_answer: { questionId: qid, optionId: val } })
    }
  }

  const supportsServing = state.reviewed_serving || state.estimate_provenance || state.reference_weight_g || state.requires_portion_choice
  const answers: Record<string, string> = {}
  if (state.recipe_review && !state.recipe_review.needsIngredientAmounts && patch.confirmed_recipe_id === state.recipe_review.id) {
    if (state.recipe_review.components && state.answers.confirmed_recipe_id !== state.recipe_review.id) {
      const previous = { ...v2.answers }
      delete previous.portion_size
      delete previous.consumed_weight_g
      delete previous.user_estimated_weight_g
      v2 = { ...v2, answers: previous, user_confirmed: false }
    }
    answers.confirmed_recipe_id = state.recipe_review.id
  }
  if (supportsServing && patch.portion_size && (!['measured', 'estimated'].includes(patch.portion_size) || state.reference_weight_g)) {
    answers.portion_size = patch.portion_size
  }
  if (state.reference_weight_g && patch.consumed_weight_g !== undefined) {
    answers.consumed_weight_g = patch.consumed_weight_g
  }
  if (state.reference_weight_g && patch.user_estimated_weight_g !== undefined) {
    answers.user_estimated_weight_g = patch.user_estimated_weight_g
  }
  const editedWeight = ['measured', 'estimated'].includes(answers.portion_size ?? '') ||
    answers.consumed_weight_g !== undefined || answers.user_estimated_weight_g !== undefined
  v2 = updatePhotoV2State(v2, {
    answers,
    user_confirmed: editedWeight ? false : patch.user_confirmed,
    selected_candidate_id: patch.selected_candidate_id,
  })

  return buildPhotoAccuracyStateFromV2(v2)
}

export function photoAccuracyReadyForLog(state: PhotoAccuracyState): boolean {
  return state.ready_for_food_log
}

export function photoAccuracyDisplayMacros(state: PhotoAccuracyState): {
  calories: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
} {
  const empty = { calories: null, protein_g: null, carbs_g: null, fat_g: null }

  if (state.recipe_review && (state.recipe_review.needsIngredientAmounts || state.answers.confirmed_recipe_id !== state.recipe_review.id)) return empty
  if (state.requires_portion_choice && !state.show_macros) return empty
  if (state.answers.portion_size === 'measured' && !consumedPhotoGrams(state.answers.consumed_weight_g)) return empty
  if (state.answers.portion_size === 'estimated' && !consumedPhotoGrams(state.answers.user_estimated_weight_g)) return empty
  if (state.show_macros) {
    const official = resolvePhotoOfficialRecord(state.v2)
    if (!official) return empty
    return {
      calories: official.macros.calories,
      protein_g: official.macros.protein,
      carbs_g: official.macros.carbs,
      fat_g: official.macros.fat,
    }
  }

  const preview = photoAccuracyPreviewMacros(state)
  if (preview.calories != null) return preview
  return empty
}

/** Best-effort macros for UI preview before user confirms a candidate. */
export function photoAccuracyPreviewMacros(state: PhotoAccuracyState): {
  calories: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
} {
  const empty = { calories: null, protein_g: null, carbs_g: null, fat_g: null }
  const official = resolvePhotoOfficialRecord(state.v2)
  if (state.recipe_review && (state.recipe_review.needsIngredientAmounts || state.answers.confirmed_recipe_id !== state.recipe_review.id)) return empty
  const candidate = official ?? photoV2DisplayCandidates(state.v2)[0]
  if (!candidate?.macros || (photoRequiresPortionChoice(state.label, candidate) && !photoPortionChosen(state.v2.answers, candidate))) return empty
  return {
    calories: candidate.macros.calories,
    protein_g: candidate.macros.protein,
    carbs_g: candidate.macros.carbs,
    fat_g: candidate.macros.fat,
  }
}

export function buildNutritionAccuracyLogMeta(state: PhotoAccuracyState): NutritionAccuracyLogMeta {
  const resolved = resolvePhotoV2Outcome(state.v2)
  const official = resolvePhotoOfficialRecord(state.v2)
  return {
    accuracy_level:
      state.nutrition_status === 'estimated' ? 'C' : resolved.level === 'A' ? 'A' : resolved.level === 'B' ? 'B' : 'Unknown',
    source_type: official?.nutrition_source ?? 'ai_photo_label_only',
    user_confirmed: state.v2.user_confirmed,
    candidate_label: official?.name ?? state.label,
    nutrition_status: state.nutrition_status,
    explanation: resolved.explanation,
  }
}

export function buildPhotoLogCommitFromAccuracy(
  state: PhotoAccuracyState,
  opts: { id: string; photo_data_url?: string }
) {
  const payload = finalizePhotoV2ToFoodLogPayload(state.v2, {
    id: opts.id,
    photo_data_url: opts.photo_data_url,
  })
  return {
    payload,
    meta: payload ? buildNutritionAccuracyLogMeta(state) : null,
  }
}

export function refreshPhotoAccuracyFinal(state: PhotoAccuracyState): PhotoAccuracyState {
  return buildPhotoAccuracyStateFromV2(state.v2)
}
