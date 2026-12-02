import { photoMealComponents, photoMealPartsFromLabel, type PhotoRecipeReview } from '../photo-meal-components'
import { photoIdentityNeedsReview } from '../photo-identity'
import { auditedKitchenPhotoOutcome } from './photo-kitchen-reference'
import { photoProduceReferences } from './photo-produce-reference'
/**
 * Photo Nutrition Pipeline — same rules as Nutrition Search V2.
 * AI photo label is candidate source only; never final nutrition.
 */
import type {
  ClarificationSession,
  NutritionConfidence,
  NutritionMacros,
  NutritionStatus,
  SearchV2Candidate,
  SearchV2Context,
  SearchV2Outcome,
} from '@/lib/nutrition/search-v2/types'
import { photoMenuOutcome } from './photo-menu-reference'
import { reweighWholeFood } from './whole-food-candidates'
import { normalizeFoodName } from '@/lib/food-kb/normalize'
import { scoreNameMatch } from '@/lib/food-menu-lookup'
import { readFoodQuantity } from '../food-quantity'
import { isCompositeMealLabel, splitMealLabel } from '../home-cooked/parse-meal-label'
export { applyReviewedPhotoProduct } from './photo-menu-reference'
import { NULL_MACROS } from '@/lib/nutrition/search-v2/types'
import { searchNutritionV2Client as searchNutritionV2, finalizeClarification } from '@/lib/nutrition/search-v2/search-client'
import {
  applyClarificationAnswer,
  clarificationComplete,
} from '@/lib/nutrition/search-v2/clarification'
import { enqueueUnknownPhoto } from '@/lib/nutrition/search-v2/unknown-photo-queue'
import { explainConfidence } from '@/lib/nutrition/search-v2/confidence'
import { buildPhotoVisualParse, type PhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import { collectClientCandidates } from '@/lib/nutrition/search-v2/matcher-core'
import { compoundMealCandidateFromLabel } from '@/lib/nutrition/search-v2/compound-meal-candidate'
import type { CategoryConfidence } from '@/lib/nutrition/food-category-guard'
import type { PhotoAiMeta } from '@/lib/banks/types'
import { PHOTO_UI_CANDIDATE_LIMIT } from '@/lib/nutrition/photo-display-limits'
import { checkMacroCalorieConsistency } from '@/lib/nutrition/search-v2/nutrition-sanity-check'

export interface PhotoV2State {
  detected_label: string
  store?: string
  photo_id?: string
  image_hash?: string
  visual_parse: PhotoVisualParse
  photo_ai_original_candidates: string[]
  outcome: SearchV2Outcome
  clarification: ClarificationSession | null
  answers: Record<string, string>
  user_confirmed: boolean
  selected_candidate_id?: string
}

export interface PhotoV2FoodLogPayload {
  id: string
  name: string
  display_label?: string
  user_input_label?: string
  matched_item_label?: string
  matched_restaurant?: string
  match_type?: string
  store?: string
  calories: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  fiber_g: number | null
  sugar_g: number | null
  sodium_mg: number | null
  nutrition_status: NutritionStatus
  nutrition_confidence: NutritionConfidence
  source: 'photo'
  user_declared: true
  logged_at: string
  capture_status: 'resolved' | 'photo_only'
  explanation: string
  ui_message?: string
  photo_data_url?: string
  /** Never ai_photo_only when writing nutrition — only verified sources */
  nutrition_source?: string
  nutrition_source_url?: string
  serving_size?: string
  reference_serving?: SearchV2Candidate['reference_serving']
  measured_portion?: { estimated_weight_g: number; consumed_weight_g: number }
  estimated_portion?: { reference_weight_g?: number; estimated_consumed_weight_g?: number; servings?: number }
  photo_ai_meta?: PhotoAiMeta
}

const UNRECOGNIZED_LABELS = /^(?:未知食物|無法辨識(?:食物)?|辨識不出|不清楚|非食物|不是食物|沒有食物|無食物|unknown|not food|no food)[。.!！]?$/i

export function isUnrecognizablePhotoLabel(label: string): boolean {
  const t = label.trim()
  return !t || UNRECOGNIZED_LABELS.test(t) || photoIdentityNeedsReview(t)
}

export function createPhotoV2State(
  detectedLabel: string,
  opts?: {
    store?: string
    photo_id?: string
    image_hash?: string
    ctx?: SearchV2Context
    visual_parse?: PhotoVisualParse
    recognition_confidence?: CategoryConfidence
  }
): PhotoV2State {
  const label = detectedLabel.trim() || '未知食物'
  const visual_parse = opts?.visual_parse ?? buildPhotoVisualParse(label, opts?.recognition_confidence)
  const searchCtx: SearchV2Context = {
    ...opts?.ctx,
    visual_category: visual_parse.visual_category,
    visual_category_confidence: visual_parse.category_confidence,
    photo_mode: true,
  }
  const unrecognized = isUnrecognizablePhotoLabel(label)
  const allCandidates = unrecognized ? [] : collectClientCandidates(label, searchCtx)
  const photo_ai_original_candidates = allCandidates.slice(0, 5).map(c =>
    c.store ? `${c.store} · ${c.name}` : c.name
  )

  let outcome = unrecognized
    ? buildPhotoUnknownOutcome(label, [])
    : resolveOutcomeWithCompoundGuard(label, searchCtx, allCandidates, opts?.store)

  if (!unrecognized) outcome = photoMenuOutcome(label, opts?.store, outcome)
  if (opts?.recognition_confidence === 'low' && outcome.level === 'A' && outcome.official_record) {
    // The catalogue can match a label exactly even when the photo model guessed the wrong label.
    outcome = {
      ...outcome,
      level: 'B',
      action: 'pick_candidate',
      explanation: `照片辨識信心較低，請確認是否為「${outcome.official_record.name}」。`,
    }
  }
  if (outcome.action === 'create_unknown') {
    enqueueUnknownPhoto({
      detected_label: label,
      restaurant: opts?.store ?? null,
      photo_id: opts?.photo_id ?? null,
      image_hash: opts?.image_hash ?? null,
      possible_matches: outcome.candidates.slice(0, 3).map(c => c.name),
    })
  }

  return {
    detected_label: label,
    store: opts?.store,
    photo_id: opts?.photo_id,
    image_hash: opts?.image_hash,
    visual_parse,
    photo_ai_original_candidates,
    outcome,
    clarification: outcome.clarification ?? null,
    answers: {},
    user_confirmed: false,
  }
}

/**
 * Build 38 BUG 3 FIX 1 — a "+"-joined compound/multi-ingredient label must
 * not be resolved as a search for ONE single branded/menu product. When the
 * normal single-product search (searchNutritionV2) didn't reach a fully
 * confident Level A match, prefer the compound aggregate (existing
 * whole-food ingredient data, summed across segments) over a misleading
 * single-ingredient "best guess" (e.g. "小黃瓜（生）" standing in for a
 * 4-ingredient meal) or a clarify dead-end built from weak/wrong
 * candidates. A genuinely confident Level A single-product match (e.g. an
 * alias resolves the whole compound string directly) still wins — this only
 * intervenes when the normal flow itself wasn't confident.
 */
function resolveOutcomeWithCompoundGuard(
  label: string, ctx: SearchV2Context, candidates: SearchV2Candidate[], store?: string
): SearchV2Outcome {
  const kitchen = !store && auditedKitchenPhotoOutcome(label)
  if (kitchen) return kitchen
  const { eligible, selected } = isCompositeMealLabel(label)
    ? { eligible: candidates, selected: undefined }
    : photoProduceReferences(label, candidates)
  // A merchant may sell a whole dish under an ingredient name (e.g. 高麗菜, 380 kcal).
  // Without a merchant identity, use the exact food and its preparation/weight.
  const normalOutcome = searchNutritionV2(label, ctx, selected && !store ? [selected] : eligible)
  const portionIsUnresolved = selected && selected.nutrition_confidence !== 'A' && normalOutcome.official_record?.id === selected.id
  if (normalOutcome.level === 'A' && !portionIsUnresolved) return normalOutcome
  // Food identity can be known even when the eaten quantity still needs review.
  if (selected) {
    return {
      level: 'B', action: 'pick_candidate', query: label, candidates: [selected], official_record: selected,
      explanation: selected.explanation + '另加的食用油與醬料可在手動修正補上。',
    }
  }

  const compoundCandidate = compoundMealCandidateFromLabel(label)
  if (!compoundCandidate) {
    // Explicitly joined dishes describe food eaten together. A single component
    // cannot answer what the whole plate contains. Let the server estimate it.
    if (isCompositeMealLabel(label) && normalOutcome.action !== 'create_unknown') {
      return buildPhotoUnknownOutcome(label, [])
    }
    return normalOutcome
  }

  return {
    level: 'C',
    action: 'create_official',
    query: label,
    explanation: compoundCandidate.explanation,
    candidates: [compoundCandidate, ...normalOutcome.candidates],
    official_record: compoundCandidate,
  }
}

function buildPhotoUnknownOutcome(query: string, candidates: SearchV2Candidate[]): SearchV2Outcome {
  return {
    level: 'C',
    action: 'create_unknown',
    query,
    explanation: '完全沒有可信營養資料，建立 Photo Only Record。',
    candidates,
    unknown_record: {
      food_name: query,
      restaurant: null,
      nutrition_status: 'unknown',
      nutrition_confidence: 'Unknown',
      macros: NULL_MACROS,
      ui_message: '目前沒有可信營養資料。可以先保存照片紀錄，之後找到資料再更新。',
    },
  }
}

export function updatePhotoV2State(
  state: PhotoV2State,
  patch: Partial<{
    answers: Record<string, string>
    user_confirmed: boolean
    selected_candidate_id: string
    clarification_answer: { questionId: string; optionId: string }
  }>
): PhotoV2State {
  let clarification = state.clarification
  if (patch.clarification_answer && clarification) {
    clarification = applyClarificationAnswer(
      clarification,
      patch.clarification_answer.questionId,
      patch.clarification_answer.optionId
    )
  }

  const answers = { ...state.answers }
  const newIdentity = patch.answers?.confirmed_recipe_id
  const discardPreviousPortion = Boolean(newIdentity && newIdentity !== answers.confirmed_recipe_id &&
    state.outcome.official_record?.estimate_provenance === 'ai_estimate' &&
    !isPhotoSoupRecipe(state.detected_label, state.outcome.official_record.name))
  if (discardPreviousPortion || (patch.selected_candidate_id && patch.selected_candidate_id !== state.selected_candidate_id)) {
    delete answers.confirmed_recipe_id
    delete answers.portion_size
    delete answers.consumed_weight_g
    delete answers.user_estimated_weight_g
  }
  Object.assign(answers, patch.answers)
  if (patch.clarification_answer) {
    answers[patch.clarification_answer.questionId] = patch.clarification_answer.optionId
  }

  return {
    ...state,
    clarification,
    answers,
    user_confirmed: discardPreviousPortion ? false : patch.user_confirmed ?? state.user_confirmed,
    selected_candidate_id: patch.selected_candidate_id ?? state.selected_candidate_id,
  }
}

export function resolvePhotoV2Outcome(state: PhotoV2State): SearchV2Outcome {
  const outcome = state.outcome
  const record = outcome.candidates.find(item => item.id === state.selected_candidate_id) ?? outcome.official_record
  const reviewedProduct = record && state.user_confirmed && record.id === state.selected_candidate_id &&
    (record.id === state.answers.reviewed_product_identity || (record.nutrition_status === 'official' &&
      record.reference_serving && record.nutrition_source_url && record.store && record.store === state.store))
  // Old snapshots could rank a price or pack weight as a store item solely through shared digits.
  if (!reviewedProduct && readFoodQuantity(state.detected_label) && outcome.candidates.some(candidate =>
    candidate.store && /\d/.test(candidate.name) &&
    scoreNameMatch(normalizeFoodName(state.detected_label), candidate.name, candidate.store) === 0
  )) {
    return createPhotoV2State(state.detected_label, {
      store: state.store, photo_id: state.photo_id, image_hash: state.image_hash, visual_parse: state.visual_parse,
      recognition_confidence: state.visual_parse.recognition_confidence,
    }).outcome
  }
  // Re-check legacy server snapshots and names returned by the nutrition fallback.
  // A gram entry can size a food; it cannot choose between two identities.
  if (outcome.action !== 'create_unknown' && !reviewedProduct &&
      (photoIdentityNeedsReview(state.detected_label) || (record && photoIdentityNeedsReview(record.name)))) {
    return buildPhotoUnknownOutcome(state.detected_label, [])
  }
  const selectedTemplate = state.user_confirmed && state.outcome.candidates.find(candidate =>
    candidate.id === state.selected_candidate_id && candidate.source_tier === 'food_dna')
  if (selectedTemplate) {
    return photoMenuOutcome(state.detected_label, state.store, { ...state.outcome, official_record: selectedTemplate })
  }
  if (state.outcome.action === 'clarify' && state.clarification) {
    const session: ClarificationSession = {
      ...state.clarification,
      answers: { ...state.clarification.answers, ...state.answers },
    }
    if (clarificationComplete(session)) {
      return photoMenuOutcome(state.detected_label, state.store, finalizeClarification(session))
    }
    return { ...state.outcome, clarification: session }
  }
  return photoMenuOutcome(state.detected_label, state.store, state.outcome)
}

export function photoReferenceWeight(candidate: SearchV2Candidate | undefined): number | undefined {
  const grams = candidate?.estimated_weight_g
  const provenance = candidate?.estimate_provenance
  if (typeof grams !== 'number' || !Number.isFinite(grams) || grams <= 0) return undefined
  return provenance === 'ai_estimate' || provenance === 'compound_db_estimate' || candidate?.id.startsWith('wholefood-')
    ? grams : undefined
}

/** A nutrient reference describes the food, not how much of it is on a plate. */
export function photoRequiresPortionChoice(label: string, candidate: SearchV2Candidate | undefined): boolean {
  if (!candidate || candidate.reference_serving) return false
  if (candidate.portion_basis) return candidate.portion_basis === 'reference'
  if (candidate.estimate_provenance === 'generic_menu_estimate') return true
  // Older snapshots did not carry portion_basis. Preserve declared quantities.
  if (candidate.id.startsWith('wholefood-')) return !readFoodQuantity(label)
  if (candidate.estimate_provenance === 'compound_db_estimate') return splitMealLabel(label).some(part => !readFoodQuantity(part))
  if (candidate.estimate_provenance !== 'ai_estimate') return false
  const stated = !isCompositeMealLabel(label) && readFoodQuantity(label)
  return !(stated && stated.unit === 'g' && stated.value === candidate.estimated_weight_g)
}

// A weight sizes the meal. An AI-only identity or recipe needs its own confirmation.
export function photoRecipeToReview(label: string, candidate: SearchV2Candidate | undefined): PhotoRecipeReview | undefined {
  if (!candidate || candidate.reference_serving || !candidate.estimate_provenance) return undefined
  if (candidate.estimate_provenance === 'compound_db_estimate' && candidate.portion_basis === 'declared') return undefined
  const components = photoMealComponents(label, candidate)
  if (components.length) {
    const scored = photoMealPartsFromLabel(candidate.name)
    const needsIngredientAmounts = components.some(part => !scored.includes(part))
    return { id: JSON.stringify([candidate.id, ...components]), name: candidate.name, components, needsIngredientAmounts }
  }
  if (candidate.id === 'wholefood-egg-scrambled-usda') return candidate
  if (candidate.estimate_provenance === 'ai_estimate') return candidate
  return isPhotoSoupRecipe(label, candidate.name) ? candidate : undefined
}

export function isPhotoSoupRecipe(label: string, candidateName: string): boolean {
  return /湯(?!匙)|羹|燴|火鍋|鍋物|鍋燒|豆漿麵/u.test(label + ' ' + candidateName)
}

export function photoPortionChosen(answers: Record<string, string>, candidate: SearchV2Candidate | undefined): boolean {
  if (answers.portion_size === 'estimated') {
    return photoReferenceWeight(candidate) != null && consumedPhotoGrams(answers.user_estimated_weight_g) != null
  }
  if (answers.portion_size === 'measured') {
    return photoReferenceWeight(candidate) != null && consumedPhotoGrams(answers.consumed_weight_g) != null
  }
  return ['half', 'one', 'two'].includes(answers.portion_size ?? '')
}

export function consumedPhotoGrams(input: string | undefined): number | undefined {
  const grams = Number(input)
  return Number.isSafeInteger(Math.ceil(grams)) && grams > 0 ? grams : undefined
}

/** User-selected or auto-resolved verified candidate. */
export function resolvePhotoOfficialRecord(state: PhotoV2State): SearchV2Candidate | undefined {
  const resolved = resolvePhotoV2Outcome(state)
  const selected = resolved.candidates.find(c => c.id === state.selected_candidate_id && c.source_tier !== 'unknown')
  const candidate = selected ?? resolved.official_record
  if (!candidate) return undefined
  const reference = candidate.reference_serving
  if (!reference && !candidate.estimate_provenance && !candidate.portion_basis && !photoReferenceWeight(candidate)) return candidate
  const portion = state.answers.portion_size
  const defaultCount = reference && state.answers.reviewed_product_portion
    ? readFoodQuantity(state.answers.reviewed_product_portion)?.value : undefined
  const estimatedGrams = photoReferenceWeight(candidate)
  const enteredGrams = portion === 'measured' ? consumedPhotoGrams(state.answers.consumed_weight_g)
    : portion === 'estimated' ? consumedPhotoGrams(state.answers.user_estimated_weight_g) : undefined
  const multiplier = estimatedGrams && enteredGrams ? enteredGrams / estimatedGrams : portion === 'half' ? 0.5 : portion === 'two' ? 2 : portion === 'one' ? 1 :
    defaultCount ?? reference?.servings ?? 1
  if (!reference && multiplier === 1) return candidate
  if (!reference && estimatedGrams) {
    const macros = reweighWholeFood(candidate, enteredGrams ?? estimatedGrams * multiplier)
    if (macros) return { ...candidate, macros }
  }
  const scale = (amount: number | null, precision = 10) => {
    if (amount == null) return null
    if (reference) return Number((amount * multiplier).toFixed(6))
    return Math.round(amount * multiplier * precision) / precision
  }
  const base = reference?.macros ?? candidate.macros
  return {
    ...candidate,
    reference_serving: reference ? { ...reference, servings: multiplier } : undefined,
    macros: {
      calories: scale(base.calories, 1),
      protein: scale(base.protein),
      carbs: scale(base.carbs),
      fat: scale(base.fat),
      fiber: scale(base.fiber),
      sugar: scale(base.sugar),
      sodium: scale(base.sodium, 1),
    },
  }
}

/** Photo cannot be looser than text search — Level A only without confirm */
export function photoV2ReadyForLog(state: PhotoV2State): boolean {
  const resolved = resolvePhotoV2Outcome(state)
  if (resolved.action === 'create_unknown') return true
  const picked = resolvePhotoOfficialRecord(state)

  const recipe = photoRecipeToReview(state.detected_label, picked)
  if (recipe && (recipe.needsIngredientAmounts || state.answers.confirmed_recipe_id !== recipe.id)) return false
  if (photoRequiresPortionChoice(state.detected_label, picked) && (!state.user_confirmed || !photoPortionChosen(state.answers, picked))) return false
  if (['measured', 'estimated'].includes(state.answers.portion_size ?? '') && !photoPortionChosen(state.answers, picked)) return false

  if (state.user_confirmed && picked && state.selected_candidate_id) {
    return true
  }

  if (resolved.action === 'create_official' && resolved.level === 'A') {
    return Boolean(resolved.official_record)
  }

  if (
    resolved.action === 'pick_candidate' ||
    (resolved.action === 'create_official' && (resolved.level === 'B' || resolved.level === 'C'))
  ) {
    // Level C = AI nutrition fallback (Build 37 LEVEL 2/3) — same "must
    // confirm" gate as Level B. Never auto-applies an AI estimate.
    return state.user_confirmed && Boolean(resolved.official_record)
  }

  if (resolved.action === 'clarify') {
    return false
  }

  return false
}

export function photoV2UiMessage(state: PhotoV2State): string {
  const resolved = resolvePhotoV2Outcome(state)
  if (resolved.action === 'create_unknown') {
    return resolved.unknown_record?.ui_message ?? '目前沒有可信營養資料。可以先保存照片紀錄，之後找到資料再更新。'
  }
  if (resolved.action === 'clarify') {
    return '我想先確認一下'
  }
  return resolved.explanation
}

export function photoV2DisplayCandidates(state: PhotoV2State): SearchV2Candidate[] {
  const resolved = resolvePhotoV2Outcome(state)
  return resolved.candidates.filter(c => c.source_tier !== 'unknown').slice(0, PHOTO_UI_CANDIDATE_LIMIT)
}

function candidateToMacros(c: SearchV2Candidate): NutritionMacros {
  return { ...c.macros }
}

export function finalizePhotoV2ToFoodLogPayload(
  state: PhotoV2State,
  opts: { id: string; logged_at?: string; photo_data_url?: string }
): PhotoV2FoodLogPayload | null {
  if (!photoV2ReadyForLog(state)) return null

  const resolved = resolvePhotoV2Outcome(state)
  const logged_at = opts.logged_at ?? new Date().toISOString()
  const photo_ai_meta: PhotoAiMeta = {
    photo_ai_original_candidates: state.photo_ai_original_candidates,
    photo_ai_detected_label: state.visual_parse.detected_label,
    photo_ai_visual_category: state.visual_parse.visual_category,
    photo_ai_category_confidence: state.visual_parse.category_confidence,
  }

  // Build 38 BUG 7 — `|| resolved.level === 'C'` used to also catch a
  // properly-confirmed AI/compound-DB estimate (action: 'create_official',
  // level: 'C' — the exact shape route.ts's AI fallback and the compound
  // guard both produce), discarding its real macros into this unknown
  // branch even though photoV2ReadyForLog (checked above) already required
  // user_confirmed + a real official_record before this function runs at
  // all. Only a genuine create_unknown outcome belongs here — a resolved
  // Level C estimate must fall through to the official/estimated branch
  // below, which already has the correct isAiEstimate handling.
  if (resolved.action === 'create_unknown') {
    const unknown = resolved.unknown_record
    enqueueUnknownPhoto({
      detected_label: state.detected_label,
      user_label: state.detected_label,
      restaurant: state.store ?? null,
      photo_id: state.photo_id ?? null,
      image_hash: state.image_hash ?? null,
      possible_matches: resolved.candidates.slice(0, 5).map(c => c.name),
    })
    return {
      id: opts.id,
      name: unknown?.food_name ?? state.detected_label,
      display_label: state.detected_label,
      user_input_label: state.detected_label,
      store: state.store,
      ...NULL_MACROS,
      protein_g: null,
      carbs_g: null,
      fat_g: null,
      fiber_g: null,
      sugar_g: null,
      sodium_mg: null,
      nutrition_status: 'unknown',
      nutrition_confidence: 'Unknown',
      source: 'photo',
      user_declared: true,
      logged_at,
      capture_status: 'photo_only',
      explanation: resolved.explanation,
      ui_message: unknown?.ui_message,
      photo_data_url: opts.photo_data_url,
      photo_ai_meta,
    }
  }

  const official = resolvePhotoOfficialRecord(state)
  if (!official) return null

  const macros = candidateToMacros(official)
  // A Level C (AI fallback) candidate already carries its own real status —
  // must never be coerced to 'official'/'A'/'B', which would make an AI
  // estimate indistinguishable from verified database nutrition.
  const isGenericMenuEstimate = official.estimate_provenance === 'generic_menu_estimate'
  const databaseEstimate = isGenericMenuEstimate || official.estimate_provenance === 'compound_db_estimate'
  const usingReference = state.answers.portion_size === 'estimated' || (photoRequiresPortionChoice(state.detected_label, official) && state.answers.portion_size !== 'measured')
  const isAiEstimate = official.nutrition_status === 'estimated'
  const isEstimated = isAiEstimate || usingReference
  const confidence: NutritionConfidence = isEstimated
    ? 'C'
    : resolved.level === 'A' && !state.user_confirmed
      ? 'A'
      : 'B'

  // P0 photo-portion fix — Step 5 sanity check. Observability only: never
  // blocks the save, never changes `macros`. See nutrition-sanity-check.ts.
  if (macros.calories != null && macros.protein != null && macros.fat != null && macros.carbs != null) {
    const sanityWarnings = checkMacroCalorieConsistency({
      calories: macros.calories,
      protein: macros.protein,
      fat: macros.fat,
      carbs: macros.carbs,
    })
    if (sanityWarnings.length > 0) {
      console.warn('[photo-pipeline] nutrition sanity check flagged this result', {
        photo_id: state.photo_id,
        detected_label: state.detected_label,
        matched_name: official.name,
        macros,
        warnings: sanityWarnings,
      })
      photo_ai_meta.photo_ai_sanity_warning = sanityWarnings.map(w => w.message).join('; ')
    }
  }

  const estimatedGrams = photoReferenceWeight(official)
  const serving = official.reference_serving || official.estimate_provenance || official.portion_basis || estimatedGrams ? state.answers.portion_size : undefined
  const consumedGrams = serving === 'measured' ? consumedPhotoGrams(state.answers.consumed_weight_g) : undefined
  const measuredPortion = estimatedGrams && consumedGrams ? { estimated_weight_g: estimatedGrams, consumed_weight_g: consumedGrams } : undefined
  const servings = serving === 'half' ? 0.5 : serving === 'two' ? 2 : serving === 'one' ? 1 : undefined
  const approximateGrams = serving === 'estimated' ? consumedPhotoGrams(state.answers.user_estimated_weight_g)
    : usingReference && estimatedGrams && servings ? Math.round(estimatedGrams * servings * 10) / 10 : undefined
  const referenceLabel = usingReference ? (approximateGrams ? `估約 ${approximateGrams} g` : `估計 ${servings} 份`) : undefined
  const servingLabel = referenceLabel ?? (measuredPortion ? `實秤 ${consumedGrams} g` : serving === 'half' ? '0.5 份' : serving === 'two' ? '2 份' : serving === 'one' ? undefined : state.answers.reviewed_product_portion)
  return {
    id: opts.id,
    name: official.name,
    display_label: servingLabel ? `${official.name}（${servingLabel}）` : official.name,
    user_input_label: state.detected_label,
    matched_item_label: official.name,
    matched_restaurant: official.store,
    match_type: databaseEstimate ? official.estimate_provenance : isAiEstimate
      ? 'ai_nutrition_estimate'
      : state.user_confirmed
        ? 'user_selected_verified_item'
        : 'photo_verified_match',
    store: isGenericMenuEstimate ? undefined : official.store ?? state.store,
    calories: macros.calories,
    protein_g: macros.protein,
    carbs_g: macros.carbs,
    fat_g: macros.fat,
    fiber_g: macros.fiber,
    sugar_g: macros.sugar,
    sodium_mg: macros.sodium,
    nutrition_status: isEstimated ? 'estimated' : 'official',
    nutrition_confidence: confidence,
    source: 'photo',
    user_declared: true,
    logged_at,
    capture_status: 'resolved',
    explanation: databaseEstimate ? official.explanation : explainConfidence(confidence, official.nutrition_source),
    nutrition_source: official.nutrition_source,
    nutrition_source_url: official.nutrition_source_url,
    serving_size: official.serving_size,
    reference_serving: official.reference_serving,
    measured_portion: measuredPortion,
    estimated_portion: usingReference ? { reference_weight_g: estimatedGrams, estimated_consumed_weight_g: approximateGrams, servings } : undefined,
    photo_data_url: opts.photo_data_url,
    photo_ai_meta,
  }
}

/** Bridge for accuracy-engine.runPhotoAccuracyPipeline */
export function runPhotoSearchV2Pipeline(
  label: string,
  opts?: {
    store?: string
    photo_id?: string
    image_hash?: string
    ctx?: SearchV2Context
    user_confirmed?: boolean
    clarification_answers?: Record<string, string>
  }
) {
  let state = createPhotoV2State(label, opts)
  if (opts?.clarification_answers) {
    for (const [questionId, optionId] of Object.entries(opts.clarification_answers)) {
      state = updatePhotoV2State(state, { clarification_answer: { questionId, optionId } })
    }
  }
  if (opts?.user_confirmed) {
    state = updatePhotoV2State(state, { user_confirmed: true })
  }
  const resolved = resolvePhotoV2Outcome(state)
  return { state, resolved, ready: photoV2ReadyForLog(state), payload: finalizePhotoV2ToFoodLogPayload(state, { id: 'preview' }) }
}
