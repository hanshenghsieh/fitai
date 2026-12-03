import type { PhotoVegetablePortion } from './photo-vegetable-portion'
import type { PhotoComponentSelection } from './photo-meal-components'
import type { FoodLogEntry } from '@/lib/banks/types'
import { buildPhotoAiMeta, buildFoodLogFromManualPhotoCorrection, type ManualPhotoCorrectionResult } from './photo-manual-correction'
import { buildPhotoVisualParse } from './photo-visual-parse'
import { isNutritionPendingConfirmation } from './nutrition-pending-status'
import type { PhotoV2State } from './search-v2/photo-pipeline'
import type { SearchV2Candidate } from './search-v2/types'

export function buildDeferredPhotoLog(
  label: string, original: PhotoV2State | undefined, pendingPortion: boolean,
  options: Parameters<typeof buildFoodLogFromManualPhotoCorrection>[1], thumbnail: string, selection?: PhotoComponentSelection, vegetable?: PhotoVegetablePortion
): FoodLogEntry {
  const visual = original?.visual_parse ?? buildPhotoVisualParse(label)
  const log = buildFoodLogFromManualPhotoCorrection({
    mode: 'unknown_photo', pendingPortion, label, category: visual.visual_category,
    photoAi: buildPhotoAiMeta(visual, original?.photo_ai_original_candidates ?? []),
  }, options)
  return { ...log, ...((original?.outcome.photo_review_reason || vegetable) && { match_type: 'pending_photo_ingredients' }), photo_thumbnail_data_url: thumbnail, ...(selection && { photo_component_selection: selection }),
    ...(vegetable && { photo_vegetable_portion: vegetable }) }
}

export function isPendingPhoto(log: FoodLogEntry): boolean {
  return log.source === 'photo' && log.capture_status === 'photo_only' && isNutritionPendingConfirmation(log)
}

export type PhotoLabelNutrition = Extract<ManualPhotoCorrectionResult, { mode: 'user_entered' }>

/** Replace the mistaken identity and its nutrition, retaining the original diary entry and photo. */
export function applyPhotoLabelNutrition(log: FoodLogEntry, correction: PhotoLabelNutrition): FoodLogEntry {
  if (log.source !== 'photo') throw new Error('找不到這筆照片紀錄。')
  const updated = buildFoodLogFromManualPhotoCorrection(correction, {
    id: log.id, logged_at: log.logged_at, slot: log.slot, photo_data_url: log.photo_data_url,
  })
  return {
    ...updated,
    photo_thumbnail_data_url: log.photo_thumbnail_data_url,
    photo_ai_meta: log.photo_ai_meta ?? updated.photo_ai_meta,
  }
}

/** Keep the original capture, date and identity while replacing its pending nutrition. */
export function completePendingPhoto(log: FoodLogEntry, query: string, candidate: SearchV2Candidate): FoodLogEntry {
  if (!isPendingPhoto(log)) throw new Error('這張照片已經補登，請重新開啟紀錄。')
  const visual = buildPhotoVisualParse(log.photo_ai_meta?.photo_ai_detected_label ?? log.name)
  const updated = buildFoodLogFromManualPhotoCorrection({
    mode: 'verified', label: query, category: visual.visual_category, candidate,
    photoAi: buildPhotoAiMeta(visual, log.photo_ai_meta?.photo_ai_original_candidates ?? []),
  }, { id: log.id, logged_at: log.logged_at, slot: log.slot, photo_data_url: log.photo_data_url })
  return {
    ...log, ...updated, photo_vegetable_portion: undefined, photo_ai_meta: log.photo_ai_meta ?? updated.photo_ai_meta,
    fiber_g: candidate.macros.fiber ?? undefined, sugar_g: candidate.macros.sugar ?? undefined,
    sodium_mg: candidate.macros.sodium ?? undefined,
    nutrition_accuracy_meta: {
      accuracy_level: candidate.nutrition_confidence === 'A' ? 'A' : 'B',
      source_type: candidate.nutrition_source, user_confirmed: true,
      portion_adjustments: { portion: query }, candidate_label: candidate.name,
      source_url: candidate.nutrition_source_url, serving_size: candidate.serving_size,
    },
  }
}
