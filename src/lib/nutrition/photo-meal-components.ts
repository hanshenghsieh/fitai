import { splitMealLabel } from './home-cooked/parse-meal-label'
import { isPlainProducePreparation } from './home-cooked/whole-food-registry'
import type { SearchV2Candidate } from './search-v2/types'

export interface PhotoComponentSelection {
  reviewId: string
  suggested: string[]
  kept: string[]
}

export interface PhotoRecipeReview {
  id: string
  name: string
  components?: string[]
  needsIngredientAmounts?: boolean
}

/** Retain the names offered by the camera. Do not invent ingredients from a known dish name. */
export function photoMealPartsFromLabel(label: string): string[] {
  const text = label.normalize('NFKC')
    .replace(/\(([^()]*)\)/gu, (_, note: string) => /^(?:含有?|另附|附有|佐以)/u.test(note)
      ? '＋' + note.replace(/^(?:含有?|另附|附有|佐以)/u, '') : '')
    .replace(/(?:搭配|佐以|佐上|配上|配有|附有|加上|以及|與|(?<!調)和(?!風|牛|菓|食|洋)|及|佐(?!賀|料)|配(?!方|料|色)|\s+(?:and|with)\s+)/giu, '＋')
  const pieces = [...new Set(splitMealLabel(text).map(part => part.trim()).filter(part => part && !isPlainProducePreparation(part)))]
  return pieces.length > 1 ? pieces : []
}

export function photoMealComponents(label: string, candidate?: SearchV2Candidate): string[] {
  if (!candidate || candidate.reference_serving || !candidate.estimate_provenance) return []
  if (candidate.estimate_provenance === 'compound_db_estimate' && candidate.portion_basis === 'declared') return []
  const detected = photoMealPartsFromLabel(label)
  const suggested = photoMealPartsFromLabel(candidate.name)
  return [...new Set([...detected, ...suggested])]
}
