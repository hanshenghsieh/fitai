/**
 * Build 38 BUG 3 — a "+"-joined photo/AI label ("螺旋麵沙拉 + 小黃瓜 + 火腿 +
 * 美乃滋醬") must not be resolved as if it were a search query for ONE
 * single branded/menu product (see createPhotoV2State in photo-pipeline.ts,
 * which used to hand the whole compound string to collectClientCandidates
 * unmodified). This file does not add a second nutrition engine — it reuses
 * the existing per-ingredient whole-food search (whole-food-candidates.ts,
 * already part of search-v2's own candidate collection) and the existing
 * compound-label split rule (home-cooked/parse-meal-label.ts,
 * splitMealLabel), summing per-segment matches into a single
 * "estimated" (Level C) candidate with the same confirm-before-save
 * semantics as the AI nutrition fallback (ai-nutrition-fallback.ts).
 */
import {
  isCompositeMealLabel,
  splitMealLabel,
} from '@/lib/nutrition/home-cooked/parse-meal-label'
import { ingredientBeforeAddingOil, isMeasuredCookingOil, isZeroCookingOil, NO_ADDED_OIL } from '../home-cooked/cooking-adjustments'
import { wholeFoodSearchCandidates } from '@/lib/nutrition/search-v2/whole-food-candidates'
import type { NutritionMacros, SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

function sumMacros(list: NutritionMacros[]): NutritionMacros {
  const sum = (first: number | null, next: number | null) => Number(((first ?? 0) + (next ?? 0)).toFixed(6))
  return list.reduce<NutritionMacros>(
    (acc, m) => ({
      calories: sum(acc.calories, m.calories),
      protein: sum(acc.protein, m.protein),
      fat: sum(acc.fat, m.fat),
      carbs: sum(acc.carbs, m.carbs),
      fiber: m.fiber != null ? sum(acc.fiber, m.fiber) : acc.fiber,
      sugar: null,
      sodium: m.sodium != null ? sum(acc.sodium, m.sodium) : acc.sodium,
    }),
    { calories: 0, protein: 0, fat: 0, carbs: 0, fiber: null, sugar: null, sodium: null }
  )
}

/** A whole-plate total needs a nutrient reference for each visible component. */
export function compoundMealCandidateFromLabel(label: string): SearchV2Candidate | null {
  if (!isCompositeMealLabel(label)) return null
  const segments = splitMealLabel(label)
  if (segments.length < 2) return null
  const oilSpecified = segments.some(part => isMeasuredCookingOil(part) || NO_ADDED_OIL.test(part))

  const matched: SearchV2Candidate[] = []
  for (const segment of segments) {
    if (NO_ADDED_OIL.test(segment) || isZeroCookingOil(segment)) continue
    const ingredient = oilSpecified ? ingredientBeforeAddingOil(segment, true) : segment
    if (!ingredient) return null
    const candidate = wholeFoodSearchCandidates(ingredient)[0]
    if (!candidate) return null
    matched.push(candidate)
  }
  if (!matched.length) return null
  const macros = sumMacros(matched.map(candidate => candidate.macros))
  const matchedNames = matched.map(candidate => candidate.name).join('、')
  // A mixed plate can be scaled by *edible* grams only when all component
  // references are in that same unit. Bone-in gross weights and mL are excluded.
  const edibleWeights = matched.map(candidate => candidate.estimated_weight_g)
  const referenceWeight = edibleWeights.every((g): g is number => g != null && g > 0)
    ? edibleWeights.reduce((sum, g) => sum + g, 0)
    : undefined

  return {
    id: `compound-${matched.map(candidate => candidate.id).join('-')}`,
    name: label,
    estimated_weight_g: referenceWeight,
    portion_basis: matched.every(c => c.portion_basis === 'declared') ? 'declared' : 'reference',
    macros,
    // Same LEVEL 3 semantics as an AI nutrition estimate — a sum built from
    // per-ingredient reference portions is never treated as exact/official,
    // always requires user confirmation before it can be logged.
    nutrition_status: 'estimated',
    nutrition_confidence: 'C',
    nutrition_source: '複合餐點：依食材資料庫估算',
    source_tier: 'official',
    match_score: 60,
    explanation: `依食材資料庫的參考份量加總：${matchedNames}。請核對實際食用份量。`,
    // Build 38 BUG 4 — this is a DB-derived ingredient sum, not a real AI call.
    // See EstimateProvenance in search-v2/types.ts: only aiEstimateToCandidate
    // (ai-nutrition-fallback.ts) may claim 'ai_estimate'.
    estimate_provenance: 'compound_db_estimate',
  }
}
