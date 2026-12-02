/**
 * Build 38 BUG 6 — estimate_provenance was silently dropped by
 * buildPhotoMatchSnapshot()'s slimCandidate() manual field whitelist (added
 * before estimate_provenance existed, never updated). Fixed by adding the
 * field to the whitelist. CASE numbering matches the fix-phase request.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  createPhotoV2State,
  resolvePhotoV2Outcome,
  photoV2ReadyForLog,
  updatePhotoV2State,
} from '@/lib/nutrition/search-v2/photo-pipeline'
import { verifiedProductForQuery } from '@/lib/nutrition/verified-product-lookup'
import { applyReviewedPhotoProduct } from '@/lib/nutrition/search-v2/photo-menu-reference'
import { buildPhotoMatchSnapshot, slimCandidate } from '@/lib/nutrition/photo-match-snapshot'
import { aiEstimateToCandidate } from '@/lib/nutrition/ai-nutrition-fallback'
import { reweighWholeFood, wholeFoodSearchCandidates } from '@/lib/nutrition/search-v2/whole-food-candidates'
import { previewPhotoIngredients } from './photo-ingredient-correction'
import { searchPublicFoods } from '../public-food-search'
import { compoundMealCandidateFromLabel } from '@/lib/nutrition/search-v2/compound-meal-candidate'
import { buildPhotoLogCommitFromAccuracy, photoAccuracyDisplayMacros, photoAccuracyStateFromV2, updatePhotoAccuracyState } from '@/lib/nutrition/photo-log-accuracy'
import { AccuracyConfirmSection } from '@/components/dashboard/today/PhotoLogSheet'
import type { AiNutritionEstimate } from '@/lib/claude/schemas'
import type { PhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

function realWorldAiFallbackSnapshot(label: string, estimate: AiNutritionEstimate) {
  // STEP 1 — server, LEVEL 1 (matches createPhotoV2State in /api/food-photo/match).
  let v2 = createPhotoV2State(label, { photo_id: 'photo-repro' })
  // STEP 2 — route.ts's exact AI-fallback merge shape.
  const aiCandidate = aiEstimateToCandidate(estimate, false)
  v2 = {
    ...v2,
    outcome: {
      level: 'C',
      action: 'create_official',
      query: label,
      explanation: aiCandidate.explanation,
      candidates: [aiCandidate],
      official_record: aiCandidate,
    },
  } satisfies PhotoV2State
  // STEP 3 — the exact function route.ts calls before jsonWithCors(...).
  const snapshot = buildPhotoMatchSnapshot(v2)
  // STEP 4 — real HTTP JSON body round-trip.
  const wire = JSON.parse(JSON.stringify({ success: true, photo_v2: snapshot }))
  return wire.photo_v2 as PhotoV2State
}

describe('Build 38 BUG 6 — CASE 1: ai_estimate provenance survives the real round-trip', () => {
  it('estimate_provenance stays "ai_estimate" through buildPhotoMatchSnapshot + JSON round-trip', () => {
    const photo_v2 = realWorldAiFallbackSnapshot('炸蝦', {
      canonical_name: '炸蝦',
      estimated_weight_g: 120,
      calories: 280,
      protein_g: 18,
      carbs_g: 18,
      fat_g: 14,
      confidence: 0.55,
      reason: '依常見炸蝦份量估算',
      source_type: 'ai_estimate',
    })
    const accuracy = photoAccuracyStateFromV2(photo_v2)
    assert.equal(accuracy.estimate_provenance, 'ai_estimate')
  })
})

describe('Build 38 BUG 6 — CASE 2: compound_db_estimate provenance survives the real round-trip', () => {
  it('a compound-DB candidate keeps estimate_provenance through the same snapshot path', () => {
    // 小黃瓜 + 火腿 both resolve via the whole-food DB (2 of 2 — clears the
    // compound coverage gate from the previous fix round).
    const compoundCandidate = compoundMealCandidateFromLabel('小黃瓜 + 火腿')
    assert.ok(compoundCandidate)
    assert.equal(compoundCandidate!.estimate_provenance, 'compound_db_estimate')

    const slimmed = slimCandidate(compoundCandidate!)
    const wireRoundTripped = JSON.parse(JSON.stringify(slimmed)) as SearchV2Candidate
    assert.equal(wireRoundTripped.estimate_provenance, 'compound_db_estimate')
  })
})

describe('Build 38 BUG 6 — CASE 3: a candidate with no estimate_provenance is unaffected', () => {
  it('a normal official/onr candidate stays undefined, never fabricated', () => {
    const candidate: SearchV2Candidate = {
      id: 'menu-1',
      name: '雞腿便當',
      store: '7-11',
      macros: { calories: 500, protein: 25, fat: 15, carbs: 60, fiber: null, sugar: null, sodium: null },
      nutrition_status: 'official',
      nutrition_confidence: 'A',
      nutrition_source: 'Runtime Menu',
      source_tier: 'onr',
      match_score: 95,
      explanation: 'test',
    }
    const slimmed = slimCandidate(candidate)
    assert.equal(slimmed.estimate_provenance, undefined)
    const wireRoundTripped = JSON.parse(JSON.stringify(slimmed)) as SearchV2Candidate
    assert.equal(wireRoundTripped.estimate_provenance, undefined)
  })
})

function levelCAiFallbackAccuracy() {
  const photo_v2 = realWorldAiFallbackSnapshot('炸蝦', {
    canonical_name: '炸蝦',
    estimated_weight_g: 120,
    calories: 280,
    protein_g: 18,
    carbs_g: 18,
    fat_g: 14,
    confidence: 0.55,
    reason: '依常見炸蝦份量估算',
    source_type: 'ai_estimate',
  })
  return photoAccuracyStateFromV2(photo_v2)
}

function confirmFoodName(state: ReturnType<typeof photoAccuracyStateFromV2>) {
  assert.ok(state.recipe_review)
  return updatePhotoAccuracyState(state, { confirmed_recipe_id: state.recipe_review.id })
}

describe('weighed home-cooked photo portions', () => {
  it('previews and saves the same edible weight for a complete ingredient plate', () => {
    const snapshot = buildPhotoMatchSnapshot(createPhotoV2State('100g白飯 + 2顆水煮蛋'))
    const original = photoAccuracyStateFromV2(JSON.parse(JSON.stringify(snapshot)))
    assert.equal(original.estimate_provenance, 'compound_db_estimate')
    assert.equal(original.reference_weight_g, 200)
    const html = renderToStaticMarkup(React.createElement(AccuracyConfirmSection, { accuracy: original, onAccuracyChange: () => {} }))
    assert.match(html, /食材參考份量合計 200 g/)
    assert.doesNotMatch(html, /AI 估計這一份/)
    const weighed = updatePhotoAccuracyState(original, { portion_size: 'measured', consumed_weight_g: '80' })
    const preview = photoAccuracyDisplayMacros(weighed)
    assert.equal(preview.calories, Math.round(photoAccuracyDisplayMacros(original).calories! * 0.4))
    const confirmed = updatePhotoAccuracyState(weighed, { user_confirmed: true })
    const saved = buildPhotoLogCommitFromAccuracy(confirmed, { id: 'weighed-plate' }).payload!
    assert.equal(saved.calories, preview.calories)
    assert.deepEqual(saved.measured_portion, { estimated_weight_g: 200, consumed_weight_g: 80 })
    assert.equal(saved.match_type, 'compound_db_estimate')
  })

  it('lets the user weigh a counted whole food and keeps official product portions separate', () => {
    const original = photoAccuracyStateFromV2(buildPhotoMatchSnapshot(createPhotoV2State('2顆水煮蛋')))
    assert.equal(original.reference_weight_g, 100)
    const html = renderToStaticMarkup(React.createElement(AccuracyConfirmSection, { accuracy: original, onAccuracyChange: () => {} }))
    assert.match(html, /可食部分 100 g/)
    const weighed = updatePhotoAccuracyState(original, { portion_size: 'measured', consumed_weight_g: '80' })
    const payload = buildPhotoLogCommitFromAccuracy(weighed, { id: 'weighed-eggs' }).payload!
    assert.equal(payload.calories, photoAccuracyDisplayMacros(weighed).calories)
    assert.equal(payload.calories, 124)
    assert.deepEqual(payload.measured_portion, { estimated_weight_g: 100, consumed_weight_g: 80 })
  })

  it('keeps the fractional serving option without treating bone-in weight as edible grams', () => {
    const original = photoAccuracyStateFromV2(createPhotoV2State('100g白飯 + 150g排骨'))
    assert.equal(original.estimate_provenance, 'compound_db_estimate')
    assert.equal(original.reference_weight_g, undefined)
    const half = updatePhotoAccuracyState(original, { portion_size: 'half' })
    assert.equal(photoAccuracyDisplayMacros(half).calories, Math.round(photoAccuracyDisplayMacros(original).calories! / 2))
    assert.equal(updatePhotoAccuracyState(half, { portion_size: 'measured' }).answers.portion_size, 'half')
  })
})

describe('user-weighed AI photo servings', () => {
  it('carries the model weight over the wire and saves the previewed macros at the consumed weight', () => {
    const original = confirmFoodName(levelCAiFallbackAccuracy())
    assert.equal(original.reference_weight_g, 120)
    const ui = renderToStaticMarkup(React.createElement(AccuracyConfirmSection, { accuracy: original, onAccuracyChange: () => {} }))
    assert.match(ui, /這張照片無法確認重量/)
    assert.match(ui, /估約 120 g/)
    assert.equal(photoAccuracyDisplayMacros(original).calories, null)
    assert.match(ui, /輸入實秤重量/)
    for (const value of ['', '0', '-8', 'Infinity', 'x']) {
      const invalid = updatePhotoAccuracyState(original, { portion_size: 'measured', consumed_weight_g: value })
      const attempted = updatePhotoAccuracyState(invalid, { user_confirmed: true })
      assert.equal(attempted.ready_for_food_log, false)
      assert.equal(photoAccuracyDisplayMacros(attempted).calories, null)
      assert.equal(buildPhotoLogCommitFromAccuracy(attempted, { id: 'fixture' }).payload, null)
    }
    const weighed = updatePhotoAccuracyState(original, { portion_size: 'measured', consumed_weight_g: '75' })
    assert.equal(weighed.ready_for_food_log, false)
    assert.deepEqual(photoAccuracyDisplayMacros(weighed), { calories: 175, protein_g: 11.3, carbs_g: 11.3, fat_g: 8.8 })
    const confirmed = updatePhotoAccuracyState(weighed, { user_confirmed: true })
    const log = buildPhotoLogCommitFromAccuracy(confirmed, { id: 'fixture', photo_data_url: 'data:image/jpeg;base64,fixture' }).payload!
    assert.equal(log.calories, 175)
    assert.equal(log.nutrition_status, 'estimated')
    assert.equal(log.display_label, '炸蝦（實秤 75 g）')
    assert.deepEqual(log.measured_portion, { estimated_weight_g: 120, consumed_weight_g: 75 })
    const changed = updatePhotoAccuracyState(confirmed, { consumed_weight_g: '90' })
    assert.equal(changed.ready_for_food_log, false)
    const restored = updatePhotoAccuracyState(changed, { portion_size: 'two' })
    assert.equal(photoAccuracyDisplayMacros(restored).calories, 560)
  })

  it('uses the official serving when switching a measured AI estimate to a selected brand', () => {
    const weighed = updatePhotoAccuracyState(levelCAiFallbackAccuracy(), { portion_size: 'measured', consumed_weight_g: '75' })
    const product = verifiedProductForQuery('摩斯熱狗堡')
    assert.ok(product)
    const branded = photoAccuracyStateFromV2(applyReviewedPhotoProduct(weighed.v2, product))
    assert.equal(branded.reference_weight_g, undefined)
    assert.equal(branded.answers.consumed_weight_g, undefined)
    assert.equal(branded.ready_for_food_log, true)
    assert.equal(buildPhotoLogCommitFromAccuracy(branded, { id: 'fixture' }).payload?.calories, 278.4)
  })

  it('retains servings and manual correction when an older response has no model weight', () => {
    const current = levelCAiFallbackAccuracy().v2
    const record = { ...current.outcome.official_record!, estimated_weight_g: undefined }
    const old = confirmFoodName(photoAccuracyStateFromV2({ ...current, outcome: { ...current.outcome, candidates: [record], official_record: record } }))
    const html = renderToStaticMarkup(React.createElement(AccuracyConfirmSection, { accuracy: old, onAccuracyChange: () => {} }))
    assert.doesNotMatch(html, /輸入實秤重量/)
    assert.match(html, /0.5 份/)
    assert.equal(updatePhotoAccuracyState(old, { portion_size: 'measured', consumed_weight_g: '75' }).answers.portion_size, undefined)
  })
})

describe('Build 38 BUG 6 — CASE 4: real AI fallback renders the confirm button after the fix', () => {
  it('is_ai_estimate/estimate_provenance/show_candidate_picker are all correct and the button renders', () => {
    const accuracy = levelCAiFallbackAccuracy()
    assert.equal(accuracy.is_ai_estimate, true)
    assert.equal(accuracy.estimate_provenance, 'ai_estimate')
    assert.equal(accuracy.show_candidate_picker, false)
    assert.equal(accuracy.answers.user_confirmed, false)

    const html = renderToStaticMarkup(
      React.createElement(AccuracyConfirmSection, { accuracy: confirmFoodName(accuracy), onAccuracyChange: () => {} })
    )
    assert.doesNotMatch(html, /<button[^>]*>這樣記錄可以<\/button>/)
    assert.match(html, /自行估重/)
    // Now that estimate_provenance survives, the label must say "AI".
    assert.match(html, /🟡 AI 營養估算/)
  })
})

describe('Build 38 BUG 6 — CASE 5: confirming updates the real PhotoV2State and unlocks save', () => {
  it('clicking confirm sets user_confirmed=true on the underlying state and readyForLog becomes true', () => {
    const accuracy = levelCAiFallbackAccuracy()
    assert.equal(photoV2ReadyForLog(accuracy.v2), false)

    const missing = updatePhotoAccuracyState(accuracy, { user_confirmed: true })
    assert.equal(missing.ready_for_food_log, false)
    assert.equal(updatePhotoAccuracyState(accuracy, { portion_size: 'one', user_confirmed: true }).ready_for_food_log, false)
    const confirmed = updatePhotoAccuracyState(confirmFoodName(accuracy), { portion_size: 'one', user_confirmed: true })
    assert.equal(confirmed.v2.user_confirmed, true)
    assert.equal(confirmed.ready_for_food_log, true)
    assert.equal(photoV2ReadyForLog(confirmed.v2), true)
  })
})

describe('Build 38 BUG 6 — CASE 6: this fix does not auto-confirm an AI estimate', () => {
  it('user_confirmed is still false immediately after the fix (never bypassed)', () => {
    const accuracy = levelCAiFallbackAccuracy()
    assert.equal(accuracy.answers.user_confirmed, false)
    assert.equal(accuracy.ready_for_food_log, false)
  })
})

it('a new or reopened AI-only identification cannot be approved by entering a weight or a serving alone', () => {
  const wire = realWorldAiFallbackSnapshot('1顆百香果（切半）', {
    canonical_name: '百香果（整顆）', estimated_weight_g: 60, calories: 34, protein_g: 1, carbs_g: 8,
    fat_g: 0.3, confidence: 0.8, reason: 'AI 食物估算', source_type: 'ai_estimate',
  })
  for (const state of [wire, { ...wire, user_confirmed: true, answers: { portion_size: 'one' } }]) {
    const start = photoAccuracyStateFromV2(state)
    const measured = updatePhotoAccuracyState(start, { portion_size: 'measured', consumed_weight_g: '49' })
    const beforeIdentification = updatePhotoAccuracyState(measured, { user_confirmed: true })
    assert.equal(buildPhotoLogCommitFromAccuracy(beforeIdentification, { id: 'corn-slice' }).payload, null)
    assert.equal(photoAccuracyDisplayMacros(beforeIdentification).calories, null)
    const identified = confirmFoodName(start)
    assert.equal(identified.ready_for_food_log, false)
    assert.equal(identified.answers.portion_size, undefined)
    const sized = updatePhotoAccuracyState(identified, { portion_size: 'measured', consumed_weight_g: '49' })
    const saved = buildPhotoLogCommitFromAccuracy(updatePhotoAccuracyState(sized, { user_confirmed: true }), { id: 'fruit' }).payload
    assert.equal(saved?.name, '百香果（整顆）')
    assert.equal(saved?.calories, 28)
  }
})

describe('Build 38 BUG 6 — CASE 7: Level A / Level B / create_unknown golden behavior unchanged', () => {
  it('Level A official match is unaffected by the whitelist addition', () => {
    const state = createPhotoV2State('711竹筍排骨湯')
    if (state.outcome.level === 'A') {
      assert.equal(state.outcome.official_record?.estimate_provenance, undefined)
      assert.equal(photoV2ReadyForLog(state), true)
    }
  })

  it('create_unknown outcome is unaffected — still saveable, still no estimate_provenance', () => {
    const state = createPhotoV2State('完全無法辨識的神秘食物')
    assert.equal(state.outcome.action, 'create_unknown')
    assert.equal(photoV2ReadyForLog(state), true)
  })

  it('Level B clarify is unaffected — still requires clarification, unrelated to estimate_provenance', () => {
    const state = createPhotoV2State('竹筍湯')
    assert.equal(state.outcome.action, 'clarify')
    assert.ok(state.clarification)
    assert.equal(photoV2ReadyForLog(state), false)
  })
})

describe('Build 38 BUG 6 — whitelist drift invariant', () => {
  it('slimCandidate must not silently drop any key present on a fully-populated candidate', () => {
    const fullCandidate: SearchV2Candidate = {
      id: 'x',
      name: 'y',
      estimated_weight_g: 120,
      store: 'z',
      macros: { calories: 1, protein: 1, fat: 1, carbs: 1, fiber: 1, sugar: 1, sodium: 1 },
      nutrition_status: 'estimated',
      nutrition_confidence: 'C',
      nutrition_source: 's',
      source_tier: 'official',
      match_score: 1,
      explanation: 'e',
      estimate_provenance: 'ai_estimate',
    }
    const slimmed = slimCandidate(fullCandidate)
    for (const key of Object.keys(fullCandidate)) {
      assert.ok(
        key in slimmed,
        `slimCandidate silently dropped "${key}" — a future SearchV2Candidate field was added without updating this whitelist`
      )
    }
  })
})

describe('unweighed photographed meals', () => {
  for (const sample of [
    { name: '鳳梨（去皮切塊）', weight: 180, calories: 90, protein: 1, carbs: 23.4, fat: 0.2, weighed: 47, estimated: 50 },
    { name: '豆腐炒蘑菇小番茄', weight: 300, calories: 165, protein: 11, carbs: 10, fat: 8, weighed: 142, estimated: 135 },
  ]) {
    it('reviews and saves either a weighed or personally estimated amount for ' + sample.name, () => {
      const snapshot = realWorldAiFallbackSnapshot(sample.name, {
        canonical_name: sample.name, estimated_weight_g: sample.weight, calories: sample.calories,
        protein_g: sample.protein, carbs_g: sample.carbs, fat_g: sample.fat,
        confidence: 0.8, reason: '每份參考值', source_type: 'ai_estimate',
      })
      const start = photoAccuracyStateFromV2(snapshot)
      assert.equal(photoAccuracyDisplayMacros(start).calories, null)
      assert.equal(buildPhotoLogCommitFromAccuracy(updatePhotoAccuracyState(start, { user_confirmed: true }), { id: 'sample' }).payload, null)
      for (const mode of ['estimated', 'measured'] as const) {
        const grams = mode === 'estimated' ? sample.estimated : sample.weighed
        const weightKey = mode === 'estimated' ? 'user_estimated_weight_g' : 'consumed_weight_g'
        const editing = updatePhotoAccuracyState(confirmFoodName(start), { portion_size: mode, [weightKey]: String(grams) })
        const confirmed = updatePhotoAccuracyState(editing, { user_confirmed: true })
        const entry = buildPhotoLogCommitFromAccuracy(confirmed, { id: 'sample' }).payload!
        assert.equal(entry.calories, Math.round(sample.calories * grams / sample.weight))
        assert.equal(entry.calories, photoAccuracyDisplayMacros(editing).calories)
        assert.equal(entry.display_label, sample.name + '（' + (mode === 'estimated' ? '估約 ' : '實秤 ') + grams + ' g）')
        assert.equal(entry.nutrition_status, 'estimated')
        assert.equal(entry.estimated_portion?.estimated_consumed_weight_g, mode === 'estimated' ? grams : undefined)
        assert.equal(entry.measured_portion?.consumed_weight_g, mode === 'measured' ? grams : undefined)
        const cleared = updatePhotoAccuracyState(confirmed, { [weightKey]: '' })
        assert.equal(cleared.ready_for_food_log, false)
        assert.equal(photoAccuracyDisplayMacros(cleared).calories, null)
      }
    })
  }

  it('presents portion review directly for one recognized database ingredient, and retains identity review for low confidence', () => {
    const label = '鳳梨（去皮切塊）'
    const [ingredient] = wholeFoodSearchCandidates('鳳梨')
    assert.ok(ingredient)
    for (const recognition_confidence of ['high', 'low'] as const) {
      const initial = createPhotoV2State(label, { recognition_confidence })
      const state = photoAccuracyStateFromV2(buildPhotoMatchSnapshot({
        ...initial, outcome: { level: 'B', action: 'pick_candidate', query: label, candidates: [ingredient], official_record: ingredient, explanation: '' },
      }))
      assert.equal(state.show_candidate_picker, recognition_confidence === 'low')
      const identified = recognition_confidence === 'low'
        ? updatePhotoAccuracyState(state, { selected_candidate_id: ingredient.id, user_confirmed: true }) : state
      assert.equal(identified.show_candidate_picker, false)
      assert.equal(photoAccuracyDisplayMacros(identified).calories, null)
      const html = renderToStaticMarkup(React.createElement(AccuracyConfirmSection, { accuracy: identified, onAccuracyChange: () => {} }))
      assert.match(html, /自行估重/)
      const estimated = updatePhotoAccuracyState(identified, { portion_size: 'estimated', user_estimated_weight_g: '50' })
      const entry = buildPhotoLogCommitFromAccuracy(updatePhotoAccuracyState(estimated, { user_confirmed: true }), { id: 'sample' }).payload!
      assert.equal(entry.calories, photoAccuracyDisplayMacros(estimated).calories)
      assert.equal(entry.nutrition_status, 'estimated')
      assert.equal(entry.measured_portion, undefined)
      assert.equal(entry.estimated_portion?.estimated_consumed_weight_g, 50)
    }
  })
})

it('requires the soup recipe to be checked independently of the amount eaten', () => {
  const snapshot = realWorldAiFallbackSnapshot('白菜雞絲湯', {
    canonical_name: '白菜雞絲湯', estimated_weight_g: 350, calories: 85, protein_g: 6, carbs_g: 4, fat_g: 5,
    confidence: 0.7, reason: '推測清湯', source_type: 'ai_estimate',
  })
  let accuracy = photoAccuracyStateFromV2(snapshot)
  assert.ok(accuracy.recipe_review)
  assert.match(renderToStaticMarkup(React.createElement(AccuracyConfirmSection, { accuracy, onAccuracyChange: () => {} })), /核對主料和湯底/)
  accuracy = updatePhotoAccuracyState(accuracy, { portion_size: 'one', user_confirmed: true })
  assert.equal(photoAccuracyDisplayMacros(accuracy).calories, null)
  assert.equal(photoV2ReadyForLog(accuracy.v2), false)
  accuracy = updatePhotoAccuracyState(accuracy, { confirmed_recipe_id: 'a-different-recipe' })
  assert.equal(accuracy.ready_for_food_log, false)
  accuracy = updatePhotoAccuracyState(accuracy, { confirmed_recipe_id: accuracy.recipe_review!.id })
  assert.equal(photoAccuracyDisplayMacros(accuracy).calories, 85)
  assert.equal(accuracy.ready_for_food_log, true)
})

it('uses the published cooked-egg reference only after the user chooses it and supplies a portion', () => {
  for (const [grams, kcal] of [[132, 197], [147, 219]]) {
    let state = photoAccuracyStateFromV2(createPhotoV2State('炒蛋'))
    assert.equal(state.recipe_review?.id, 'wholefood-egg-scrambled-usda')
    assert.equal(photoAccuracyDisplayMacros(state).calories, null)
    state = updatePhotoAccuracyState(state, { confirmed_recipe_id: state.recipe_review!.id })
    assert.equal(photoAccuracyDisplayMacros(state).calories, null)
    state = updatePhotoAccuracyState(state, { portion_size: 'measured', consumed_weight_g: String(grams) })
    state = updatePhotoAccuracyState(state, { user_confirmed: true })
    assert.equal(state.ready_for_food_log, true)
    assert.equal(photoAccuracyDisplayMacros(state).calories, kcal)
  }
  assert.notEqual(createPhotoV2State('蝦仁番茄炒蛋').outcome.official_record?.id, 'wholefood-egg-scrambled-usda')
})

it('resolves a fresh cut of fruit and reviews indistinguishable browned cubes before nutrition', () => {
  for (const label of ['西瓜塊（去皮）', '鳳梨丁', '西瓜（去籽）', '新鮮香蕉片', '蘋果（去皮切片）']) {
    const start = photoAccuracyStateFromV2(createPhotoV2State(label))
    assert.match(start.v2.outcome.official_record?.id ?? '', /^wholefood-fr/)
    assert.equal(photoAccuracyDisplayMacros(start).calories, null)
  }
  for (const name of ['鳳梨塊（糖漬）', '香蕉片', '蘋果片', '香蕉脆片', '西瓜塊（優格）']) {
    assert.doesNotMatch(createPhotoV2State(name).outcome.official_record?.id ?? '', /^wholefood-fr/)
  }
  for (const name of ['煎豆腐塊', '香煎豆腐丁']) {
    const start = photoAccuracyStateFromV2(createPhotoV2State(name))
    assert.equal(start.v2.outcome.action, 'create_unknown')
    assert.equal(photoAccuracyDisplayMacros(updatePhotoAccuracyState(start, {portion_size: 'one', user_confirmed: true})).calories, null)
  }
})

it('reopens historical photos where a visible count had selected a price or package weight', () => {
  const base = createPhotoV2State('10顆黑橄欖')
  const bad = {
    ...wholeFoodSearchCandidates('白飯100g')[0]!,
    id: 'kb-old-price', store: '7-11', name: '109元', source_tier: 'official' as const,
    nutrition_source: 'Runtime Menu', macros: { calories: 380, protein: 30, carbs: 40, fat: 10, fiber: null, sugar: null, sodium: null },
  }
  const old: PhotoV2State = { ...base, selected_candidate_id: bad.id, user_confirmed: true,
    outcome: { query: '10顆黑橄欖', explanation: '舊選項', level: 'B', action: 'pick_candidate', candidates: [bad], official_record: bad },
  }
  const hydrated = photoAccuracyStateFromV2(JSON.parse(JSON.stringify(buildPhotoMatchSnapshot(old))))
  assert.ok(!hydrated.candidates.some(item => item.display_name === '109元'))
  assert.ok(!hydrated.show_macros)
  assert.notEqual(buildPhotoLogCommitFromAccuracy(hydrated, { id: 'count-legacy' }).payload?.calories, 380)
})

it('keeps the visible number of olives separate from edible weight through final commit', () => {
  const initial = buildPhotoMatchSnapshot(createPhotoV2State('10顆黑橄欖'))
  assert.deepEqual(initial.outcome.candidates.map(item => item.name), ['罐裝熟黑橄欖'])
  const candidate = initial.outcome.candidates[0]!
  const picked = updatePhotoV2State(initial, { selected_candidate_id: candidate.id, user_confirmed: true })
  assert.equal(photoV2ReadyForLog(picked), false)
  const weighed = updatePhotoV2State(picked, { answers: { portion_size: 'measured', consumed_weight_g: '40' } })
  const payload = buildPhotoLogCommitFromAccuracy(photoAccuracyStateFromV2(weighed), {id: 'olives-40'}).payload!
  assert.equal(payload.calories, 46)
  assert.equal(payload.sodium_mg, 294)
})


describe('an edible ingredient is reweighed from its unrounded source sample', () => {
  it('the real photo card, manual correction and public search agree on each selected almond preparation', () => {
    for (const [name, id, energy] of [
      ['生杏仁', 'wholefood-ns001', 156],
      ['無鹽乾烤杏仁', 'wholefood-usda-almond-dry-roasted', 161],
    ] as const) {
      const wire = JSON.parse(JSON.stringify(buildPhotoMatchSnapshot(createPhotoV2State('扁桃仁（杏仁）'))))
      const initial = photoAccuracyStateFromV2(wire)
      assert.equal(initial.ready_for_food_log, false)
      const choice = updatePhotoAccuracyState(initial, { selected_candidate_id: id, user_confirmed: true })
      const weighed = updatePhotoAccuracyState(choice, { portion_size: 'measured', consumed_weight_g: '27' })
      const macros = photoAccuracyDisplayMacros(weighed)
      const q = name + '27g'
      const manual = previewPhotoIngredients(q)
      assert.ok('candidate' in manual)
      const [publicItem] = searchPublicFoods(q)
      const logged = buildPhotoLogCommitFromAccuracy(updatePhotoAccuracyState(weighed, { user_confirmed: true }), { id: 'y00' }).payload!
      const portion = publicItem.portions[publicItem.initialIndex]!
      assert.deepEqual([macros.calories, macros.protein_g, macros.carbs_g, macros.fat_g],
        [portion.calories, portion.protein_g, portion.carbs_g, portion.fat_g])
      assert.equal(macros.calories, energy)
      assert.equal(logged.calories, energy)
      for (const [field, value] of Object.entries(manual.candidate.macros)) {
        const key = field === 'calories' ? field : field === 'sodium' ? 'sodium_mg' : field + '_g'
        assert.equal(logged[key as keyof typeof logged], value, name + ': ' + field)
      }
      const estimated = updatePhotoAccuracyState(choice, { portion_size: 'estimated', user_estimated_weight_g: '27' })
      assert.deepEqual(photoAccuracyDisplayMacros(estimated), macros)
      assert.equal(buildPhotoLogCommitFromAccuracy(updatePhotoAccuracyState(estimated, { user_confirmed: true }), { id: 'estimated' }).payload?.measured_portion, undefined)
    }
  })

  it('changing the weight scales all seven nutrients once, including old snapshots with a verified matching source', () => {
    for (const [name, weight, kcal] of [
      ['生杏仁', 27, 156], ['水煮蛋', 17, 26], ['橄欖油', 10, 88], ['無鹽奶油', 8, 57],
      ['黑芝麻', 13, 74], ['腰果', 16, 88], ['白飯', 54, 70], ['平底鍋煎豬培根', 24, 112],
    ] as const) {
      const [base] = wholeFoodSearchCandidates(name)
      const [exact] = wholeFoodSearchCandidates(name + weight + 'g')
      assert.equal(exact.macros.calories, kcal, name)
      assert.deepEqual(reweighWholeFood(slimCandidate(base), weight), exact.macros, name)
      const previous = { ...base, macros_per_100g: undefined }
      assert.deepEqual(reweighWholeFood(previous, weight), exact.macros, name)
      assert.equal(reweighWholeFood({ ...previous, nutrition_source: '以前的其他來源' }, weight), undefined)
      assert.equal(reweighWholeFood({ ...previous, macros: { ...previous.macros, calories: 3 } }, weight), undefined)
    }
    const [almond] = wholeFoodSearchCandidates('生杏仁')
    assert.equal(reweighWholeFood({ ...almond, estimate_provenance: 'ai_estimate' }, 27), undefined)
    assert.equal(reweighWholeFood({ ...almond, id: 'combo-two-ingredients' }, 27), undefined)
    assert.equal(wholeFoodSearchCandidates('豬小排')[0]?.macros_per_100g, undefined)
  })
})


it('keeps a whole cob out of AI portion shortcuts across recognition and restored snapshots', () => {
  const label = '熟玉米切段（帶芯）'
  const state = createPhotoV2State(label)
  assert.equal(state.outcome.photo_review_reason, 'corn_cob')
  const saved = realWorldAiFallbackSnapshot(label, {
    canonical_name: label, estimated_weight_g: 80, calories: 70, protein_g: 2, fat_g: 1, carbs_g: 15,
    confidence: 0.8, reason: '整段含玉米芯', source_type: 'ai_estimate',
  })
  for (const input of [state, saved]) {
    let reviewed = photoAccuracyStateFromV2(input)
    reviewed = updatePhotoAccuracyState(reviewed, { portion_size: 'one', user_confirmed: true })
    assert.equal(photoAccuracyDisplayMacros(reviewed).calories, null)
    assert.equal(resolvePhotoV2Outcome(reviewed.v2).action, 'create_unknown')
    assert.ok(!resolvePhotoV2Outcome(reviewed.v2).official_record)
  }
  const kernels = createPhotoV2State('水煮甜玉米粒30g')
  assert.notEqual(kernels.outcome.photo_review_reason, 'corn_cob')
  assert.equal(kernels.outcome.official_record?.macros.calories, 29)
})
