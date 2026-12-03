import { splitMealLabel } from './home-cooked/parse-meal-label'
import { isPlainProducePreparation } from './home-cooked/whole-food-registry'
import { readFoodQuantity } from './food-quantity'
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
    .replace(/\(([^()]*)\)/gu, (original, note: string) => {
      if (/^(?:含有?|另附|附有|佐以)/u.test(note)) return '＋' + note.replace(/^(?:含有?|另附|附有|佐以)/u, '')
      if (readFoodQuantity(note)?.name === '') return note.trim()
      return /^(?:生|熟|乾|泡發|帶皮|去皮)$/u.test(note.trim()) ? original : ''
    })
    .replace(/(?:搭配|佐以|佐上|配上|配有|附有|加上|以及|與|(?<!調)和(?!風|牛|菓|食|洋)|及|佐(?!賀|料)|配(?!方|料|色)|\s+(?:and|with)\s+)/giu, '＋')
  const pieces = [...new Set(splitMealLabel(text).map(part => part.trim()).filter(part => part && !isPlainProducePreparation(part)))]
  return pieces.length > 1 ? pieces : []
}

function ingredientName(label: string): string {
  return (readFoodQuantity(label)?.name ?? label.normalize('NFKC')).replace(/\s+/gu, '')
}

/** Old saved reviews can contain both a counted ingredient and its unquantified alias. */
export function restorePhotoComponentList(selection: PhotoComponentSelection): string[] {
  const measured = selection.suggested.filter(part => readFoodQuantity(part))
  const measuredNames = new Set(measured.map(ingredientName))
  const keptMeasured = new Set(measured.filter(part => selection.kept.includes(part)).map(ingredientName))
  // If the user kept only the unquantified form, respect their decision to discard the quantity.
  const keptBare = new Set(selection.kept.filter(part => !readFoodQuantity(part)).map(ingredientName))
  return selection.suggested.filter(part => {
    const name = ingredientName(part)
    if (!measuredNames.has(name)) return true
    const useBare = keptBare.has(name) && !keptMeasured.has(name)
    return useBare ? !readFoodQuantity(part) : Boolean(readFoodQuantity(part))
  })
}

export function photoMealComponents(label: string, candidate?: SearchV2Candidate): string[] {
  if (!candidate || candidate.reference_serving || !candidate.estimate_provenance) return []
  if (candidate.estimate_provenance === 'compound_db_estimate' && candidate.portion_basis === 'declared') return []
  const detected = photoMealPartsFromLabel(label)
  const suggested = photoMealPartsFromLabel(candidate.name)
  const detectedNames = new Set(detected.map(ingredientName))
  return [...detected, ...suggested.filter(part => !detectedNames.has(ingredientName(part)))]
}
