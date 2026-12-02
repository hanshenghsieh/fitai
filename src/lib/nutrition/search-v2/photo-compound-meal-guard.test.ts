/**
 * Build 38 BUG 3 — regression tests for the "螺旋麵沙拉 + 小黃瓜 + 火腿 +
 * 美乃滋醬" compound-meal mismatch: a compound photo label got resolved as
 * a search for ONE single branded product, an unrelated Starbucks
 * ham-cheese-croissant surfaced as a trusted candidate purely from a
 * generic-ingredient substring overlap, and the correctly-categorized salad
 * candidate was hard-deleted by a low-confidence visual-category guess —
 * leaving the user with only wrong candidates and a disabled save button.
 *
 * CASE numbering matches the fix-phase request exactly.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { scoreNameMatch, searchFoodMenuExtended } from '@/lib/food-menu-lookup'
import { normalizeFoodName } from '@/lib/food-kb/normalize'
import { buildPhotoLogCommitFromAccuracy, photoAccuracyStateFromV2, updatePhotoAccuracyState } from '../photo-log-accuracy'
import { previewPhotoIngredients } from '../photo-ingredient-correction'
import { buildPhotoMatchSnapshot } from '../photo-match-snapshot'
import { resolveWholeFoodLabel } from '@/lib/nutrition/home-cooked/whole-food-registry'
import { wholeFoodSearchCandidates } from '@/lib/nutrition/search-v2/whole-food-candidates'
import { applyVisualCategoryGuard } from '@/lib/nutrition/food-category-guard'
import {
  compoundMealCandidateFromLabel,
} from '@/lib/nutrition/search-v2/compound-meal-candidate'
import {
  createPhotoV2State,
  photoV2ReadyForLog,
} from '@/lib/nutrition/search-v2/photo-pipeline'
import { searchNutritionV2Client } from '@/lib/nutrition/search-v2/search-client'
import { aiEstimateToCandidate } from '@/lib/nutrition/ai-nutrition-fallback'
import type { AiNutritionEstimate } from '@/lib/claude/schemas'

const PASTA_SALAD_LABEL = '螺旋麵沙拉 + 小黃瓜 + 火腿 + 美乃滋醬'

describe('Build 38 BUG 3 — compound meal / generic-ingredient guard', () => {
  it('CASE 1: compound pasta-salad label does not resolve to the wrong branded candidate and has a save path', () => {
    const state = createPhotoV2State(PASTA_SALAD_LABEL)

    // No unrelated branded composite product (the Starbucks item, or any
    // other croissant-type product) should appear anywhere in the outcome —
    // FIX 2 must have excluded it at the matcher level entirely.
    assert.equal(
      state.outcome.candidates.some(c => c.name.includes('可頌')),
      false,
      'branded croissant product must not appear as a candidate at all'
    )

    // The pasta was not matched. A cucumber, ham and mayonnaise subtotal
    // cannot represent this whole dish; keep the whole-dish fallback available.
    assert.equal(state.outcome.action, 'create_unknown')
    assert.equal(state.outcome.official_record, undefined)
    assert.equal(photoV2ReadyForLog(state), true)

  })

  it('CASE 2: bare "火腿" query does not trust branded composite items as ingredient matches', () => {
    const qNorm = normalizeFoodName('火腿')
    const brandedNames = ['火腿起司可頌', '火腿蛋吐司', '火腿潛艇堡', '火腿三明治', '火腿蛋餅', '火腿起司蛋凱薩堡']
    for (const name of brandedNames) {
      const score = scoreNameMatch(qNorm, name)
      assert.ok(
        score < 45,
        `"火腿" vs "${name}" scored ${score}, expected < 45 (below runtime-menu admission threshold)`
      )
    }
    // Real production menu data — must no longer surface as admitted candidates.
    const hits = searchFoodMenuExtended('火腿')
    assert.equal(hits.length, 0, `expected zero admitted candidates for bare "火腿", got: ${hits.map(h => h.name).join(', ')}`)
  })

  it('CASE 3: full product name "星巴克火腿起司可頌" still matches the real product (FIX 2 must not break legitimate full-name search)', () => {
    const qNorm = normalizeFoodName('星巴克火腿起司可頌')
    const score = scoreNameMatch(qNorm, '火腿起司可頌')
    assert.ok(score >= 45, `full product-name query scored ${score}, expected >= 45`)
  })

  it('CASE 4: bare "小黃瓜" still matches 小黃瓜（生） via the whole-food ingredient DB', () => {
    const hits = wholeFoodSearchCandidates('小黃瓜')
    assert.ok(hits.length > 0, 'expected at least one whole-food match for 小黃瓜')
    assert.ok(hits[0]!.name.includes('黃瓜'))
  })

  it('CASE 6: a high-lexical-confidence salad candidate is not hard-deleted by a low-confidence noodle guess, and can still outrank an unknown-category candidate', () => {
    const candidates = [
      { id: 'salad', name: '沙拉加醬', match_score: 82 },
      { id: 'unknown-item', name: '某某未分類商品', match_score: 20 },
    ]
    const guarded = applyVisualCategoryGuard(candidates, 'noodle', 'medium')
    // Soft downgrade, not hard delete — both candidates must survive.
    assert.equal(guarded.length, 2)
    const salad = guarded.find(c => c.id === 'salad')!
    const unknownItem = guarded.find(c => c.id === 'unknown-item')!
    assert.ok(
      salad.match_score > unknownItem.match_score,
      `expected known-but-conflicting salad (${salad.match_score}) to outrank unknown-category item (${unknownItem.match_score})`
    )
  })

  it('CASE 6b: a high-confidence hard-incompatible guess (burger vs sushi) still excludes — existing P0 guarantee unaffected', () => {
    const candidates = [{ id: 'sushi', name: '極上綜合壽司', store: '爭鮮PLUS', match_score: 90 }]
    const guarded = applyVisualCategoryGuard(candidates, 'burger', 'high')
    assert.equal(guarded.length, 0)
  })

  it('CASE 7: fully-unknown home-cooked compound label does not dead-end and is loggable as a photo-only record', () => {
    const state = createPhotoV2State('神秘食材甲 + 神秘食材乙')
    assert.equal(compoundMealCandidateFromLabel('神秘食材甲 + 神秘食材乙'), null)
    assert.equal(
      state.outcome.candidates.some(c => c.nutrition_status === 'official' && c.match_score > 60),
      false,
      'must not fabricate a confident match against an unrelated branded product'
    )
    // create_unknown (photo-only record) is always saveable — no disabled dead end.
    assert.equal(photoV2ReadyForLog(state), true)
  })

  it('CASE 8a: existing golden single-item cases are unaffected by the compound-query guard (qTokens.length === 1 path untouched)', () => {
    for (const q of ['蛋', '水煮蛋', '茶葉蛋', '溏心蛋', '飯糰', '御飯糰', '地瓜']) {
      // Sanity: single, undelimited dish names never hit the qTokens.length > 1
      // branch added in FIX 2 — regex extracts one contiguous CJK run.
      const tokens = normalizeFoodName(q).match(/[一-鿿]{2,}|[a-z0-9]{2,}/gi) ?? []
      assert.ok(tokens.length <= 1, `expected "${q}" to tokenize to <= 1 token, got ${JSON.stringify(tokens)}`)
    }
  })
})

/**
 * Build 38 BUG 4 — a real-device photo of a potato/cucumber salad was
 * vision-misidentified as 3 unrelated segments; only ONE of those segments
 * happened to fuzzy-match the whole-food ingredient DB. The old "at least 1
 * segment matched" rule let that single, coincidental match hijack the
 * outcome into a confident-looking partial "estimated" total AND pre-empt
 * the real create_unknown -> runAiNutritionFallback() path. CASE numbering
 * here matches this round's fix-phase request (distinct from BUG 3's CASE
 * 6/6b above, which is about the visual-category guard, not coverage).
 */
describe('Build 38 BUG 4 — compound coverage gate', () => {
  it('CASE 5: 2-segment label with only 1 of 2 matched must NOT produce a partial aggregate', () => {
    // "小黃瓜" resolves via the whole-food DB; the other segment is nonsense.
    const result = compoundMealCandidateFromLabel('小黃瓜 + 未知神秘配料XYZ')
    assert.equal(result, null)
  })

  it('CASE 5b: 4-segment label with only 1 of 4 matched (the real incident shape) must NOT produce a partial aggregate', () => {
    // Reproduces the reported incident's segment shape (3 vision-misread
    // items + 1 coincidental ingredient-DB hit) without hardcoding it in
    // production code — this is a regression fixture, not a prompt rule.
    const result = compoundMealCandidateFromLabel('未知食物甲 + 未知食物乙／未知食物丙 + 小黃瓜')
    assert.equal(result, null)
  })

  it('CASE 6: sufficient coverage (2 of 2) still produces an aggregate with correct macro conservation', () => {
    const result = compoundMealCandidateFromLabel('小黃瓜 + 火腿')
    assert.ok(result, 'expected an aggregate candidate when both segments resolve')
    const cucumber = wholeFoodSearchCandidates('小黃瓜')[0]!
    const ham = wholeFoodSearchCandidates('火腿')[0]!
    assert.equal(result!.macros.calories, (cucumber.macros.calories ?? 0) + (ham.macros.calories ?? 0))
    assert.equal(
      Math.round((result!.macros.protein ?? 0) * 10) / 10,
      Math.round(((cucumber.macros.protein ?? 0) + (ham.macros.protein ?? 0)) * 10) / 10
    )
  })

  it('keeps a missing main ingredient or sauce out of whole-meal totals', () => {
    for (const label of [PASTA_SALAD_LABEL, '白飯 + 水煮蛋 + 自製金沙醬', '菠菜、雞蛋、自製肉醬']) {
      assert.equal(compoundMealCandidateFromLabel(label), null)
      assert.equal(createPhotoV2State(label).outcome.action, 'create_unknown')
    }
  })

  it('CASE 7: insufficient coverage restores create_unknown so the real AI fallback condition is reachable', () => {
    // Regression fixture reproducing the reported incident's exact segment
    // shape (3 vision-misread items, only 1 of which coincidentally hits the
    // whole-food ingredient DB) — a fixture reproducing a real bug report is
    // not the same as hardcoding a rule into production code.
    const label = '未知視覺誤判食材甲 + 未知視覺誤判食材乙／未知視覺誤判食材丙'
    assert.equal(compoundMealCandidateFromLabel(label), null)

    // The full photo pipeline must fall through to whatever the normal
    // (non-compound-guarded) search produces for this label.
    const normalOutcome = searchNutritionV2Client(label)
    const state = createPhotoV2State(label)
    assert.equal(state.outcome.action, normalOutcome.action)
    assert.equal(
      state.outcome.action,
      'create_unknown',
      'expected the API-layer AI-fallback trigger condition (action === "create_unknown") to be reachable'
    )
  })

  it('CASE 8: nutrition provenance distinguishes a real AI estimate from a compound-DB estimate', () => {
    const compoundCandidate = compoundMealCandidateFromLabel('小黃瓜 + 火腿')
    assert.equal(compoundCandidate?.estimate_provenance, 'compound_db_estimate')

    const estimate: AiNutritionEstimate = {
      canonical_name: '任意食物',
      estimated_weight_g: 100,
      calories: 100,
      protein_g: 5,
      carbs_g: 10,
      fat_g: 2,
      confidence: 0.5,
      reason: '測試',
      source_type: 'ai_estimate',
    }
    const aiCandidate = aiEstimateToCandidate(estimate, false)
    assert.equal(aiCandidate.estimate_provenance, 'ai_estimate')
    assert.notEqual(compoundCandidate?.estimate_provenance, aiCandidate.estimate_provenance)
  })

  it('CASE 9: a fully unrecognized single (non-compound) food still reaches create_unknown', () => {
    const state = createPhotoV2State('完全無法辨識的神秘食物')
    assert.equal(state.outcome.action, 'create_unknown')
    assert.equal(photoV2ReadyForLog(state), true)
  })
})

describe('CASE E — P0 photo-portion fix: mixed meal (rice + vegetables + bone-in chicken) totals exactly sum its items', () => {
  const MIXED_MEAL_LABEL = '白飯 + 青江菜 + 櫛瓜 + 帶骨雞腿'

  it('all 4 segments of the reported bug-report meal resolve (previously the chicken segment failed to match at all)', () => {
    const result = compoundMealCandidateFromLabel(MIXED_MEAL_LABEL)
    assert.ok(result, 'expected an aggregate candidate for the full 4-segment meal')
    assert.equal(result!.explanation.includes('未辨識'), false, 'expected all 4 segments to match, not a partial sum')
  })

  it('the compound total is exactly the sum of each segment resolved independently (macro conservation)', () => {
    const result = compoundMealCandidateFromLabel(MIXED_MEAL_LABEL)!
    const rice = wholeFoodSearchCandidates('白飯')[0]!
    const veg1 = wholeFoodSearchCandidates('青江菜')[0]!
    const veg2 = wholeFoodSearchCandidates('櫛瓜')[0]!
    const chicken = wholeFoodSearchCandidates('帶骨雞腿')[0]!
    const expectedCalories =
      (rice.macros.calories ?? 0) + (veg1.macros.calories ?? 0) + (veg2.macros.calories ?? 0) + (chicken.macros.calories ?? 0)
    assert.equal(result.macros.calories, expectedCalories)
  })

  it('with an explicit "4塊" count on the chicken segment, the total reflects 4 pieces, not 1 (the actual bug-report scenario)', () => {
    const withCount = compoundMealCandidateFromLabel('白飯 + 青江菜 + 櫛瓜 + 4塊帶骨雞腿')!
    const withoutCount = compoundMealCandidateFromLabel(MIXED_MEAL_LABEL)!
    assert.ok(withCount.macros.calories! > withoutCount.macros.calories!)
  })

  it('the P0 bug-report meal (rice + greens + zucchini + 4 pieces of bone-in chicken thigh) now lands close to the reported plausible manual-estimate range, well above the previously-reported 352 kcal', () => {
    const result = compoundMealCandidateFromLabel('白飯 + 青江菜 + 櫛瓜 + 4塊帶骨雞腿')!
    // Rice/veg here fall back to the 100g reference (no explicit weight in
    // the label) — a real photo where the AI also reports rice/veg portion
    // text would land higher still via buildQuantifiedLabel. This asserts
    // the fix's direction and magnitude, not a single "true" number: must be
    // meaningfully above the reported 352 kcal bug, not just marginally.
    assert.ok(
      result.macros.calories! >= 450,
      `expected total calories meaningfully above the reported 352 kcal bug, got ${result.macros.calories}`
    )
    assert.notEqual(result.macros.calories, 352)
  })
})

it('requests a whole-meal estimate when a mixed plate would only offer individual side dishes', () => {
  const label = '1塊裹粉雞胸肉（或魚排） + 烤蘆筍 + 生菜沙拉（萵苣類）'
  const state = createPhotoV2State(label)
  assert.equal(state.outcome.action, 'create_unknown')
  assert.equal(state.outcome.unknown_record?.food_name, label)
  assert.equal(state.outcome.official_record, undefined)
  assert.equal(state.outcome.candidates.length, 0)
})


describe('single produce photo references', () => {
  it('keeps the edible preparation and asks for a portion when weight is unknown', () => {
    for (const [label, id, kcal] of [
      ['蘋果（去皮切片）', 'wholefood-fr018', 48],
      ['高麗菜（切絲）', 'wholefood-vg004', 23],
      ['熟白花椰菜（水煮／蒸）', 'wholefood-vg002', 23],
      ['紅蘿蔔（切丁）', 'wholefood-vg065', 39],
      ['熟紅蘿蔔（切段）', 'wholefood-vg013', 35],
      ['水煮菠菜', 'wholefood-vg003', 23],
      ['清燙菠菜（無油）', 'wholefood-vg003', 23],
    ] as const) {
      const state = createPhotoV2State(label)
      assert.equal(state.outcome.action, 'pick_candidate', label)
      assert.equal(state.outcome.official_record?.id, id, label)
      assert.equal(state.outcome.official_record?.macros.calories, kcal, label)
      assert.equal(photoV2ReadyForLog(state), false, label)
    }
  })

  it('uses a rehydrated reference for soaked seaweed and never uses dry mushroom calories for a cooked weight', () => {
    assert.equal(resolveWholeFoodLabel('泡發海帶芽').food?.id, 'vg102')
    assert.equal(resolveWholeFoodLabel('冷凍草莓').food?.id, 'fr071')
    const kelp = createPhotoV2State('泡發海帶芽100g')
    assert.equal(kelp.outcome.official_record?.id, 'wholefood-vg102')
    assert.equal(resolveWholeFoodLabel('乾香菇（燙熟）').food, null)
    const mushroom = createPhotoV2State('乾香菇（燙熟）150g')
    assert.notEqual(mushroom.outcome.official_record?.id, 'wholefood-vg090')
    assert.ok(!mushroom.outcome.candidates.some(item => item.id === 'wholefood-vg090'))
  })

  it('scales the pineapple reference to the declared edible weight', () => {
    const state = createPhotoV2State('鳳梨（去皮切塊）47g')
    assert.equal(state.outcome.action, 'create_official')
    assert.equal(state.outcome.official_record?.id, 'wholefood-fr007')
    assert.equal(state.outcome.official_record?.macros.calories, 24)
  })

  it('does not resolve a seasoned ingredient, a gross weight, or an unknown mixed dish to plain produce', () => {
    for (const label of ['蘋果（糖漬）', '鳳梨（含糖）', '蘋果（蜂蜜）', '鳳梨（優格）', '青花菜（起司）', '香蕉（帶皮秤重）', '四季豆（淋橄欖油）']) {
      assert.equal(resolveWholeFoodLabel(label).food, null, label)
      assert.deepEqual(wholeFoodSearchCandidates(label + '100g'), [], label)
    }
    for (const label of ['蘋果（糖漬）100g', '四季豆（淋橄欖油）', '香蕉（帶皮秤重）', '帶殼蛤蜊300g',
      '切絲蛋白質食材（種類待確認）', '蘋果＋雞肉＋未知沙拉醬']) {
      assert.equal(createPhotoV2State(label).outcome.official_record, undefined, label)
    }
  })
})


describe('audited kitchen photo states and preparation choices', () => {
  it('asks which steamed egg preparation the person ate even after the weight is known', () => {
    for (const label of ['蒸蛋', '蒸蛋100g']) {
      const initial = photoAccuracyStateFromV2(buildPhotoMatchSnapshot(createPhotoV2State(label)))
      assert.equal(initial.show_candidate_picker, true, label)
      assert.equal(initial.ready_for_food_log, false, label)
      assert.equal(initial.show_macros, false, label)
      assert.equal(initial.v2!.outcome.official_record, undefined)
      assert.deepEqual(initial.v2!.outcome.candidates.map(c => [c.name, c.macros.calories]), [
        ['電鍋蒸蛋（蛋水等重）', 80], ['市售蒸蛋', 32], ['蒸蛋（樣品平均）', 64],
      ])
    }
    const label = '蒸蛋'
    const initial = photoAccuracyStateFromV2(createPhotoV2State(label))
    const picked = updatePhotoAccuracyState(initial, { selected_candidate_id: 'wholefood-me-tfda-steamed-retail', user_confirmed: true })
    assert.equal(picked.ready_for_food_log, false)
    const weighed = updatePhotoAccuracyState(picked, { portion_size: 'measured', consumed_weight_g: '125', user_confirmed: true })
    assert.equal(weighed.ready_for_food_log, false)
    const confirmed = updatePhotoAccuracyState(weighed, { user_confirmed: true })
    assert.equal(confirmed.ready_for_food_log, true)
    assert.equal(buildPhotoLogCommitFromAccuracy(confirmed, { id: 'weighed-steamed-egg' }).payload?.calories, 40)
    const declared = createPhotoV2State('電鍋蒸蛋（蛋水等重）125g').outcome
    assert.equal(declared.official_record?.macros.calories, 100)
    assert.equal(declared.official_record?.nutrition_source_url, 'https://data.gov.tw/dataset/8543')
    assert.ok('hint' in previewPhotoIngredients('蒸蛋125g'))
    assert.ok('candidate' in previewPhotoIngredients('蒸蛋（樣品平均）125g'))
  })

  it('requires the species and raw state before treating a fish photo as a raw sample', () => {
    for (const label of ['魚片100g','熟魚肉','綜合生魚片']) {
      const state = createPhotoV2State(label)
      assert.equal(state.outcome.action, 'create_unknown', label)
      assert.equal(state.outcome.candidates.length, 0, label)
      assert.ok('hint' in previewPhotoIngredients(label), label)
    }
    const ambiguous = photoAccuracyStateFromV2(createPhotoV2State('鱸魚100g'))
    assert.equal(ambiguous.show_candidate_picker, true)
    assert.equal(ambiguous.ready_for_food_log, false)
    assert.equal(ambiguous.v2!.outcome.official_record, undefined)
    assert.match(ambiguous.candidates[0]!.display_name, /生去皮/)
    assert.equal(createPhotoV2State('生鱸魚125g').outcome.official_record?.macros.calories, 123)
    assert.notEqual(createPhotoV2State('蒜香煎鱸魚125g').outcome.official_record?.id, 'wholefood-sf-tfda-seabass')
  })

  it('recognizes real melon chunks and keeps estimates, juices, and mixed plates distinct', () => {
    for (const label of ['西瓜塊（去皮）','西瓜塊']) {
      const outcome = createPhotoV2State(label).outcome
      assert.equal(outcome.action, 'pick_candidate', label)
      assert.equal(outcome.official_record?.portion_basis, 'reference', label)
      assert.equal(outcome.official_record?.macros.calories, 30, label)
    }
    assert.equal(createPhotoV2State('西瓜塊（去皮）77g').outcome.official_record?.macros.calories, 23)
    for (const label of ['市售蒸蛋約100g','西瓜塊約77g']) {
      const outcome = createPhotoV2State(label).outcome
      assert.equal(outcome.official_record?.portion_basis, 'reference', label)
    }
    for (const label of ['西瓜汁','西瓜冰沙','西瓜塊＋不明酸甜醬']) {
      assert.ok(!createPhotoV2State(label).outcome.official_record?.id.startsWith('wholefood-fr'), label)
    }
  })
})
