import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildPhotoMatchSnapshot } from '../photo-match-snapshot'
import {
  buildPhotoLogCommitFromAccuracy, photoAccuracyStateFromV2, updatePhotoAccuracyState,
} from '../photo-log-accuracy'
import { verifiedProductForQuery } from '../verified-product-lookup'
import { applyReviewedPhotoProduct, createPhotoV2State, type PhotoV2State } from './photo-pipeline'
import { wholeFoodSearchCandidates } from './whole-food-candidates'
import { NULL_MACROS, type SearchV2Candidate } from './types'

/** An already-installed web API may return the original confident match to an updated app. */
function previousSnapshot(label: string, calories: number, protein: number | null): PhotoV2State {
  const original = createPhotoV2State(label, { photo_id: 'meal-photo', image_hash: 'fixture-hash' })
  const match: SearchV2Candidate = {
    id: 'legacy-menu-row', name: label, store: '摩斯漢堡',
    source_tier: 'official', nutrition_status: 'official', nutrition_confidence: 'A',
    nutrition_source: 'Runtime Menu', match_score: 100, explanation: '相符的菜單品名',
    macros: { ...NULL_MACROS, calories, protein },
  }
  return {
    ...original,
    photo_ai_original_candidates: [label],
    outcome: { query: label, level: 'A', action: 'create_official', candidates: [match], official_record: match, explanation: match.explanation },
  }
}

test('an unbranded hot dog from the legacy server requires explicit confirmation and keeps the database estimate', () => {
  const raw = previousSnapshot('熱狗堡', 320, null)
  for (const snapshot of [raw, JSON.parse(JSON.stringify(buildPhotoMatchSnapshot(raw))) as PhotoV2State]) {
    const accuracy = photoAccuracyStateFromV2(snapshot)
    assert.equal(accuracy.estimate_provenance, 'generic_menu_estimate')
    assert.equal(accuracy.nutrition_status, 'estimated')
    assert.equal(accuracy.ready_for_food_log, false)
    assert.equal(buildPhotoLogCommitFromAccuracy(accuracy, { id: 'test' }).payload, null)
    assert.equal(updatePhotoAccuracyState(accuracy, { user_confirmed: true }).ready_for_food_log, false)
    const confirmed = updatePhotoAccuracyState(accuracy, { user_confirmed: true, portion_size: 'one' })
    const { payload, meta } = buildPhotoLogCommitFromAccuracy(confirmed, { id: 'test' })
    assert.ok(payload)
    assert.equal(payload.calories, 320)
    assert.equal(payload.matched_restaurant, undefined)
    assert.equal(payload.nutrition_source_url, undefined)
    assert.equal(payload.nutrition_source, '相似餐點資料庫估算')
    assert.equal(payload.match_type, 'generic_menu_estimate')
    assert.equal(payload.nutrition_status, 'estimated')
    assert.equal(payload.nutrition_confidence, 'C')
    assert.doesNotMatch(payload.explanation, /官方|AI 營養估算/)
    assert.equal(meta?.accuracy_level, 'C')
  }
})

for (const [originalLabel, previousKcal, previousProtein, correctedQuery, kcal, protein, carbs, fat, sodium] of [
  ['熱狗堡', 320, null, '摩斯熱狗堡', 278.4, 12.7, 31.1, 11.6, 712.6],
  ['照燒牛肉漢堡', 520, 26, '摩斯燒肉珍珠堡', 474.4, 15, 63.6, 17.8, 428],
] as const) {
  test(originalLabel + ' can use an exact MOS product with the original photo and recognition', () => {
    const raw = previousSnapshot(originalLabel, previousKcal, previousProtein)
    const product = verifiedProductForQuery(correctedQuery)
    assert.ok(product)
    const oldSelection = updatePhotoAccuracyState(photoAccuracyStateFromV2(raw), { user_confirmed: true, portion_size: 'half' })
    const state = applyReviewedPhotoProduct(oldSelection.v2, product)
    assert.equal(state.photo_id, raw.photo_id)
    assert.equal(state.image_hash, raw.image_hash)
    assert.equal(state.visual_parse, raw.visual_parse)
    const chosenCount = oldSelection.answers.portion_size === 'half' ? 0.5 : 1
    assert.equal(state.answers.portion_size, oldSelection.answers.portion_size)
    const accuracy = photoAccuracyStateFromV2(state)
    assert.equal(accuracy.ready_for_food_log, true)
    const { payload } = buildPhotoLogCommitFromAccuracy(accuracy, { id: 'test', photo_data_url: 'data:image/jpeg;base64,fixture' })
    assert.ok(payload)
    assert.equal(payload.name, product.name)
    assert.equal(payload.user_input_label, originalLabel)
    assert.equal(payload.photo_ai_meta?.photo_ai_detected_label, originalLabel)
    assert.deepEqual(payload.photo_ai_meta?.photo_ai_original_candidates, [originalLabel])
    assert.equal(payload.photo_data_url, 'data:image/jpeg;base64,fixture')
    assert.equal(payload.source, 'photo')
    assert.equal(payload.matched_restaurant, product.store)
    assert.equal(payload.nutrition_status, 'official')
    assert.equal(payload.nutrition_source_url, product.source_url)
    assert.equal(payload.serving_size, product.serving_size)
    assert.equal(payload.match_type, 'user_selected_verified_item')
    assert.deepEqual([payload.calories, payload.protein_g, payload.carbs_g, payload.fat_g, payload.sodium_mg], [kcal, protein, carbs, fat, sodium].map(value => value * chosenCount))
    assert.equal(payload.sugar_g, null)
  })
}

test('recognition alone can still use a known brand and normal ingredient references', () => {
  for (const label of ['摩斯熱狗堡', '大麥克', '水煮蛋']) {
    const state = createPhotoV2State(label)
    assert.equal(state.outcome.level, 'A')
    assert.equal(state.outcome.official_record?.nutrition_status, 'official')
  }
  assert.equal(createPhotoV2State('熱狗堡').outcome.official_record?.estimate_provenance, 'generic_menu_estimate')
})

test('a previous server match with an explicit MOS label uses the current label data', () => {
  const raw = previousSnapshot('摩斯熱狗堡', 320, null)
  const state = photoAccuracyStateFromV2(raw)
  const { payload } = buildPhotoLogCommitFromAccuracy(state, { id: 'test' })
  assert.equal(payload?.calories, 278.4)
  assert.equal(payload?.sodium_mg, 712.6)
  assert.equal(payload?.matched_restaurant, '摩斯漢堡')
  assert.equal(payload?.nutrition_status, 'official')
})

test('a counted official item can be switched between double and half against one label', () => {
  const raw = previousSnapshot('熱狗堡', 320, 12)
  const product = verifiedProductForQuery('摩斯熱狗堡兩個')
  assert.ok(product)
  const state = photoAccuracyStateFromV2(applyReviewedPhotoProduct(raw, product))
  const saved = (accuracy: typeof state) => buildPhotoLogCommitFromAccuracy(accuracy, { id: 'test' }).payload!
  const current = saved(state)
  assert.deepEqual([current.calories, current.protein_g, current.reference_serving?.servings], [556.8, 25.4, 2])
  const half = updatePhotoAccuracyState(state, { portion_size: 'half' })
  assert.deepEqual([saved(half).calories, saved(half).protein_g, saved(half).reference_serving?.servings], [139.2, 6.35, 0.5])
  const one = saved(updatePhotoAccuracyState(half, { portion_size: 'one' }))
  assert.equal(one.calories, 278.4)
  assert.equal(one.display_label, '熱狗堡')
  assert.equal(one.nutrition_source_url, current.nutrition_source_url)
  assert.deepEqual(one.reference_serving?.macros, current.reference_serving?.macros)
})


test('a photographed dish with an exact retailer recipe name still needs product identification', () => {
  const label = '義式蕃茄肉醬義大利麵'
  const oldMenu = previousSnapshot(label, 609, 49)
  const previousRecord = { ...oldMenu.outcome.official_record!, store: '7-11' }
  oldMenu.outcome = { ...oldMenu.outcome, candidates: [previousRecord], official_record: previousRecord }
  for (const state of [createPhotoV2State(label), oldMenu, buildPhotoMatchSnapshot(oldMenu)]) {
    const accuracy = photoAccuracyStateFromV2(state)
    assert.equal(accuracy.ready_for_food_log, false)
    assert.equal(buildPhotoLogCommitFromAccuracy(accuracy, { id: 'test' }).payload, null)
    assert.equal(updatePhotoAccuracyState(accuracy, { user_confirmed: true }).ready_for_food_log, false)
    const confirmed = updatePhotoAccuracyState(accuracy, { user_confirmed: true, portion_size: 'one' })
    const { payload } = buildPhotoLogCommitFromAccuracy(confirmed, { id: 'test' })
    assert.deepEqual([payload?.calories, payload?.protein_g, payload?.nutrition_status, payload?.match_type],
      [609, 49, 'estimated', 'generic_menu_estimate'])
    assert.equal(payload?.matched_restaurant, undefined)
    assert.equal(payload?.nutrition_source_url, undefined)
    assert.equal(payload?.reference_serving, undefined)
  }
  for (const state of [createPhotoV2State('7-11 ' + label), createPhotoV2State(label, { store: '7-11' })]) {
    const payload = buildPhotoLogCommitFromAccuracy(photoAccuracyStateFromV2(state), { id: 'test' }).payload
    assert.deepEqual([payload?.nutrition_status, payload?.matched_restaurant, payload?.calories], ['official', '7-11', 609])
  }
})

test('photo catalog recipes require identification across stores and food types; ingredient sums use each item once', () => {
  for (const label of ['晶英韓式炸豬排起司雙拼飯', '嫩雞蔬食卷', '糖心蛋雞胸餐']) {
    const accuracy = photoAccuracyStateFromV2(createPhotoV2State(label))
    assert.equal(accuracy.estimate_provenance, 'generic_menu_estimate', label)
    assert.equal(accuracy.ready_for_food_log, false, label)
  }
  const label = '小黃瓜 + 火腿'
  const state = photoAccuracyStateFromV2(createPhotoV2State(label))
  assert.equal(state.estimate_provenance, 'compound_db_estimate')
  assert.equal(state.ready_for_food_log, false)
  assert.deepEqual(state.recipe_review?.components, ['小黃瓜', '火腿'])
  const portionOnly = updatePhotoAccuracyState(state, { user_confirmed: true, portion_size: 'one' })
  assert.equal(buildPhotoLogCommitFromAccuracy(portionOnly, { id: 'test' }).payload, null)
  const identified = updatePhotoAccuracyState(state, { confirmed_recipe_id: state.recipe_review!.id })
  const confirmed = updatePhotoAccuracyState(identified, { user_confirmed: true, portion_size: 'one' })
  const payload = buildPhotoLogCommitFromAccuracy(confirmed, { id: 'test' }).payload
  for (const key of ['calories', 'protein', 'carbs', 'fat'] as const) {
    const expected = ['小黃瓜', '火腿'].reduce((sum, item) => sum + (wholeFoodSearchCandidates(item)[0]!.macros[key] ?? 0), 0)
    const field = key === 'calories' ? key : `${key}_g` as const
    assert.equal(payload?.[field], Math.round(expected * 10) / 10)
  }
  assert.equal(payload?.nutrition_status, 'estimated')
  assert.equal(payload?.match_type, 'compound_db_estimate')
  assert.doesNotMatch(payload!.explanation, /AI|官方/)
})


test('choosing a meal template confirms a recipe estimate without promoting it to an official product', () => {
  const label = '雞腿餐盤'
  const raw = previousSnapshot(label, 450, 27)
  const candidate = { ...raw.outcome.official_record!, store: undefined, source_tier: 'food_dna' as const }
  const selected = photoAccuracyStateFromV2({ ...raw, selected_candidate_id: candidate.id, user_confirmed: true,
    outcome: { query: label, action: 'pick_candidate', level: 'B', candidates: [candidate], explanation: '' } })
  assert.equal(selected.ready_for_food_log, false)
  const serving = updatePhotoAccuracyState(selected, { user_confirmed: true, portion_size: 'one' })
  const payload = buildPhotoLogCommitFromAccuracy(serving, { id: 'fixture' }).payload
  assert.equal(selected.estimate_provenance, 'generic_menu_estimate')
  assert.deepEqual([payload?.calories, payload?.nutrition_status, payload?.match_type], [450, 'estimated', 'generic_menu_estimate'])
})
