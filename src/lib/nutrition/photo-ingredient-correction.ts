import { photoLabelExpressesUncertainty } from './photo-identity'
import { isEstimatedFoodQuantity, readFoodQuantity } from './food-quantity'
import { measuredRecipeForQuery } from './home-cooked/measured-recipe'
import { getP0FoodById } from './p0-common-foods/catalog'
import { kitchenPortionClarification } from './p0-common-foods/portion-from-query'
import { isUnspecifiedFishPhoto } from './photo-identity'
import { auditedKitchenPhotoOutcome } from './search-v2/photo-kitchen-reference'
import { photoProduceReferences } from './search-v2/photo-produce-reference'
import { isCompositeMealLabel } from './home-cooked/parse-meal-label'
import { searchFoodMenu } from '../food-search'
import { NULL_MACROS, type SearchV2Candidate } from './search-v2/types'

type CorrectionPreview = { query: string; candidate: SearchV2Candidate } | { hint: string }

/** Recalculate from the user's description of what they ate, independently of the camera's guess. */
export function previewPhotoIngredients(input: string, measuredGrams?: number): CorrectionPreview {
  let query = input.trim()
  if (!query) return { hint: '請填食材名稱和吃下的份量。' }
  if (photoLabelExpressesUncertainty(query)) return { hint: '請填你實際吃到的食材。若吃了兩種，可用「＋」分開填寫各自的份量。' }
  if (isUnspecifiedFishPhoto(query)) return { hint: '請補上魚種、生熟或烹調方式，例如「生虱目魚 100g」。' }
  if (isEstimatedFoodQuantity(query)) {
    return { hint: '這是預估份量。要依實秤重量換算，請填實際吃下的重量。' }
  }

  if (!readFoodQuantity(query) && measuredGrams && Number.isFinite(measuredGrams) && measuredGrams > 0 &&
      !/[+＋、，,；;\n和配加]/u.test(query)) {
    query += ' ' + measuredGrams + 'g'
  }
  const recipe = measuredRecipeForQuery(query)
  const hint = recipe ? recipe.clarification : kitchenPortionClarification(query)
  if (hint) return { hint }

  const quantity = readFoodQuantity(query)
  if (!quantity) return { hint: '請在食材後面加上吃下的份量，例如「水煮蛋 2 顆」或「半碗白飯」。' }
  if (!(quantity.value > 0) || /[-−]\s*\d/u.test(query)) return { hint: '請填大於零的食用份量。' }
  if (!recipe && quantity.unit === 'g' && !isCompositeMealLabel(query)) {
    const kitchen = auditedKitchenPhotoOutcome(query, 'user_correction')
    if (kitchen && !kitchen.official_record) return { hint: kitchen.explanation }
    const food = kitchen?.official_record ?? photoProduceReferences(query, []).selected
    if (food) {
      if (food.nutrition_confidence !== 'A' || food.estimated_weight_g !== quantity.value) {
        return { hint: '請確認實際吃下的可食重量。' }
      }
      const serving = quantity.value + ' g'
      return { query, candidate: {
        ...food, name: food.name + '（' + serving + '）', serving_size: serving,
        nutrition_status: 'estimated', nutrition_confidence: 'B',
      } }
    }
  }
  const hit = searchFoodMenu(query, 8).find(result => result.searchSource === 'recipe' ||
    (!result.categoryServingEstimate && result.p0FoodId && (result.p0MatchScore ?? 0) >= 95 && result.initialPortionAmount != null))
  if (!hit) return { hint: '找不到能按這個份量換算的食材。可補上生熟、烹調方式或更明確的名稱。' }

  const reference = hit.p0FoodId ? getP0FoodById(hit.p0FoodId) : null
  const name = hit.portionLabel ? hit.name + '（' + hit.portionLabel + '）' : hit.name
  return { query, candidate: {
    id: hit.id, name, serving_size: hit.portionLabel,
    macros: { ...NULL_MACROS, calories: hit.calories, protein: hit.protein_g, carbs: hit.carbs_g ?? null, fat: hit.fat_g ?? null, sodium: hit.sodium_mg ?? null },
    nutrition_status: 'estimated', nutrition_confidence: 'B', nutrition_source: reference?.referenceDescription ?? '依所填食材換算',
    nutrition_source_url: reference?.referenceUrl,
    source_tier: 'official', match_score: 95, explanation: hit.sourceLabel ?? '依食材與份量換算',
    ...(hit.searchSource === 'recipe' ? { estimate_provenance: 'compound_db_estimate' as const } : {}),
  } }
}
