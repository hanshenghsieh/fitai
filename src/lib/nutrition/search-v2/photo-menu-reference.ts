import { isCornWithCob, isPlainCornWithCob } from '../home-cooked/kitchen-reference-map'
import { photoDishNeedsIngredients } from '../photo-generic-dish'
import { wholeFoodSearchCandidates } from './whole-food-candidates'
import { normalizeBrandName } from '@/lib/food-kb/normalize'
import { parseStorePrefix } from '@/lib/food-menu-lookup'
import { isCompositeMealLabel } from '@/lib/nutrition/home-cooked/parse-meal-label'
import { verifiedProductForQuery } from '@/lib/nutrition/verified-product-lookup'
import { compoundMealCandidateFromLabel } from './compound-meal-candidate'
import type { PhotoV2State } from './photo-pipeline'
import type { SearchV2Candidate, SearchV2Outcome } from './types'

type ReviewedProduct = NonNullable<ReturnType<typeof verifiedProductForQuery>>

function reviewedMenuRecord(product: ReviewedProduct): SearchV2Candidate {
  return {
    id: product.id,
    name: product.name,
    store: product.store,
    macros: {
      calories: product.calories, protein: product.protein_g, carbs: product.carbs_g, fat: product.fat_g,
      fiber: product.fiber_g, sugar: product.sugar_g, sodium: product.sodium_mg,
    },
    nutrition_status: 'official',
    nutrition_confidence: 'A',
    nutrition_source: product.store + ' 台灣單品營養標示',
    nutrition_source_url: product.source_url,
    serving_size: product.serving_size ?? undefined,
    reference_serving: product.reference_serving,
    source_tier: 'onr',
    match_score: 100,
    explanation: product.store + ' 單品營養標示。',
  }
}

/** Apply a single catalog product explicitly selected on the original photo. */
export function applyReviewedPhotoProduct(state: PhotoV2State, product: ReviewedProduct): PhotoV2State {
  const record = reviewedMenuRecord(product)
  const previousCount = state.outcome.official_record?.reference_serving?.servings
  const preset = state.answers.portion_size
  const previousChoice = (preset === 'half' || preset === 'one' || preset === 'two' ? preset : undefined) ??
    (previousCount === 0.5 ? 'half' : previousCount === 2 ? 'two' : undefined)
  return {
    ...state,
    store: product.store,
    outcome: {
      query: state.detected_label, level: 'A', action: 'create_official',
      explanation: record.explanation, candidates: [record], official_record: record,
    },
    answers: {
      reviewed_product_identity: record.id,
      ...(product.portionLabel ? { reviewed_product_portion: product.portionLabel } :
        previousChoice ? { portion_size: previousChoice } : {}),
    },
    clarification: null,
    selected_candidate_id: record.id,
    user_confirmed: true,
  }
}

function lookupPhotoMenuOutcome(label: string, store: string | undefined, outcome: SearchV2Outcome): SearchV2Outcome {
  // A cooked, weighed reference is available for plain scrambled egg even when the visual model guessed a recipe.
  if (!store && /^(?:(?:一般|美式|原味|嫩|家常|香嫩)\s*)?炒(?:雞)?蛋(?:[（(](?:熟|炒熟)[）)])?$/u.test(label.trim())) {
    const base = wholeFoodSearchCandidates('炒蛋成品參考 100g')[0]
    if (base) {
      const record: SearchV2Candidate = { ...base, name: '炒蛋成品參考', portion_basis: 'reference',
        nutrition_status: 'estimated', nutrition_confidence: 'C', estimate_provenance: 'generic_menu_estimate',
        explanation: '依 USDA 炒蛋成品每 100 克營養估算，實際用油、奶與加料會改變結果。' }
      return { query: label, action: 'create_official', level: 'C', candidates: [record], official_record: record,
        explanation: record.explanation }
    }
  }
  const match = outcome.official_record
  if (!match || (match.nutrition_status !== 'official' && match.estimate_provenance !== 'generic_menu_estimate')) return outcome
  // Whole-food records describe an ingredient. A restaurant recipe or package also needs a product identity.
  const compound = isCompositeMealLabel(label)
  const singleIngredient = match.id.startsWith('wholefood-')
  if (singleIngredient && !compound) return outcome

  // A user-selected label is independently traceable to a specific product.
  if (match.nutrition_source_url && store && normalizeBrandName(store) === normalizeBrandName(match.store)) {
    if (match.reference_serving) return outcome
    const single = verifiedProductForQuery(match.name, store)
    if (!single || single.source_url !== match.nutrition_source_url || single.id !== match.id) return outcome
    const record = { ...match, reference_serving: single.reference_serving }
    return { ...outcome, official_record: record, candidates: outcome.candidates.map(c => c.id === match.id ? record : c) }
  }
  const reviewed = verifiedProductForQuery(label, store)
  if (reviewed) {
    const record = reviewedMenuRecord(reviewed)
    return {
      ...outcome,
      explanation: record.explanation,
      candidates: outcome.candidates.map(candidate => candidate.id === match.id ? record : candidate),
      official_record: record,
    }
  }
  const { store: labelStore, foodName } = parseStorePrefix(label)
  const namedStore = store || labelStore
  if (namedStore && match.store && normalizeBrandName(namedStore) === normalizeBrandName(match.store) &&
    foodName === match.name) return outcome

  if (compound) {
    const ingredients = compoundMealCandidateFromLabel(label)
    if (ingredients) {
      return { query: label, level: 'C', action: 'create_official', explanation: ingredients.explanation,
        candidates: [ingredients], official_record: ingredients }
    }
    return { query: label, level: 'C', action: 'create_unknown', candidates: [],
      explanation: '部分食材缺少營養資料，請確認整餐內容與份量。' }
  }

  const estimate: SearchV2Candidate = {
    ...match,
    name: label,
    store: undefined,
    nutrition_status: 'estimated',
    nutrition_confidence: 'C',
    nutrition_source: '相似餐點資料庫估算',
    nutrition_source_url: undefined,
    serving_size: undefined,
    reference_serving: undefined,
    estimate_provenance: 'generic_menu_estimate',
    explanation: '同類餐點的資料庫參考值，實際食譜與份量可能不同。',
  }
  return {
    query: label, level: 'C', action: 'create_official',
    explanation: estimate.explanation, candidates: [estimate], official_record: estimate,
  }
}


export function photoMenuOutcome(label: string, store: string | undefined, outcome: SearchV2Outcome): SearchV2Outcome {
  const result = lookupPhotoMenuOutcome(label, store, outcome)
  const record = result.official_record
  const namedStore = store || parseStorePrefix(label).store
  if (record?.nutrition_status === 'official' && record.store &&
      ((record.reference_serving && record.nutrition_source_url) ||
        (namedStore && normalizeBrandName(record.store) === normalizeBrandName(namedStore)))) return result
  if (isCornWithCob(label)) {
    if (!isPlainCornWithCob(label)) return { query: label, level: 'C', action: 'create_unknown', candidates: [],
      photo_review_reason: 'menu_portion', explanation: '請分開填玉米粒的可食重量與其他配料或醬料。' }
    return { query: label, level: 'C', action: 'create_unknown', candidates: [], photo_review_reason: 'corn_cob',
      explanation: '整段玉米含芯。請填吃下的玉米粒淨重，或用吃前整段重量扣除剩下的芯和玉米粒。' }
  }
  // A store name does not establish the source or preparation of a retail product.
  if (namedStore && record && !record.store && (record.id === 'wholefood-st001' ||
      /\/food-details\/(?:169757|170567|170158|168277|168322)\//.test(record.nutrition_source_url ?? ''))) {
    return { query: label, level: 'C', action: 'create_unknown', candidates: [],
      explanation: '請確認品牌與商品，或依包裝營養標示及實際吃下的份量填寫。' }
  }
  const reason = photoDishNeedsIngredients(label, result)
  if (!reason) return result
  return { query: label, action: 'create_unknown', level: 'C', candidates: [], photo_review_reason: reason,
    explanation: reason === 'vegetable' ? '請確認菜種、重量是生重或熟重，以及你這份的用油量。'
      : '相似餐點的份量無法代表這一餐。請選實際的品牌與商品，或填吃下的食材和份量。' }
}
