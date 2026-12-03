import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildQuantifiedLabel, parsePhotoApiResponse } from '@/lib/food-capture'
import { readFoodQuantity } from '@/lib/nutrition/food-quantity'
import { applyUserQuickAdjust, buildPhotoEstimatedMealDraft } from '@/lib/nutrition/home-cooked/meal-quick-adjust'
import { DEFAULT_MEAL_QUICK_ADJUST } from '@/lib/nutrition/home-cooked/meal-portion-presets'
import { calculateHomeCookedMeal, isHomeCookedDraftComplete } from '@/lib/nutrition/home-cooked/portion-calculator'
import { compoundMealCandidateFromLabel } from '@/lib/nutrition/search-v2/compound-meal-candidate'
import { createPhotoV2State, isUnrecognizablePhotoLabel, photoV2ReadyForLog, updatePhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import { buildPhotoMatchSnapshot } from '@/lib/nutrition/photo-match-snapshot'
import { wholeFoodSearchCandidates } from '@/lib/nutrition/search-v2/whole-food-candidates'

describe('Declared portions from Taiwanese food descriptions', () => {
  for (const [input, name, amount, unit] of [
    ['白飯（約 75 公克）', '白飯', 75, 'g'],
    ['０．２２公斤鮭魚', '鮭魚', 220, 'g'],
    ['生白米半台斤', '生白米', 300, 'g'],
    ['１／２臺斤生白米', '生白米', 300, 'g'],
    ['生白米.5台斤', '生白米', 300, 'g'],
    ['生白米一台斤半', '生白米', 900, 'g'],
    ['雞胸肉2台兩', '雞胸肉', 75, 'g'],
    ['生白米一臺斤四兩', '生白米', 750, 'g'],
    ['生白米1市斤', '生白米', 500, 'g'],
    ['兩百二十克鮭魚', '鮭魚', 220, 'g'],
    ['蛋白粉28克', '蛋白粉', 28, 'g'],
    ['豆漿 400 cc', '豆漿', 400, 'ml'],
    ['白飯1/2碗', '白飯', 0.5, '碗'],
    ['一碗半白飯', '白飯', 1.5, '碗'],
    ['一顆半熟蛋', '半熟蛋', 1, '顆'],
    ['三杯雞一份', '三杯雞', 1, '份'],
    ['約 2 顆（100g）', '', 100, 'g'],
  ] as const) {
    it(input, () => {
      const portion = readFoodQuantity(input)
      assert.deepEqual([portion?.name, portion?.value, portion?.unit], [name, amount, unit])
    })
  }

  for (const input of ['每100g', '蛋白質 28g', '含28g蛋白質', '約1–2顆', '未知份量', '三杯雞']) {
    it(`does not treat ${input} as an amount eaten`, () => assert.equal(readFoodQuantity(input), null))
  }

  for (const [input, kcal] of [
    ['兩顆水煮蛋', 155], ['半個水煮蛋', 39], ['白飯150g', 195],
    ['1/2碗白飯', 98], ['白飯（約 150g）', 195], ['白飯1碗半', 293],
  ] as const) {
    it(`resolves ${input} at the same portion in lookup and confirmation`, () => {
      assert.equal(wholeFoodSearchCandidates(input)[0]?.macros.calories, kcal)
      assert.equal(calculateHomeCookedMeal(buildPhotoEstimatedMealDraft(input))?.calories, kcal)
    })
  }

  it('applies half-eaten once to explicit weights across repeated edits', () => {
    const draft = buildPhotoEstimatedMealDraft('220g鮭魚 + 75g白飯')
    assert.deepEqual(draft.ingredients.map(i => i.amount), [220, 75])
    assert.equal(calculateHomeCookedMeal(draft)?.calories, 551)
    const half = { ...DEFAULT_MEAL_QUICK_ADJUST, eatenLevel: 'half' as const }
    const adjusted = applyUserQuickAdjust(draft, half)
    assert.deepEqual(adjusted.ingredients.map(i => i.amount), [110, 38])
    assert.deepEqual(applyUserQuickAdjust(adjusted, half).ingredients, adjusted.ingredients)
    assert.deepEqual(applyUserQuickAdjust(adjusted, DEFAULT_MEAL_QUICK_ADJUST).ingredients, draft.ingredients)
  })

  it('uses the declared gram amount when count and weight both appear on a photo', () => {
    const photo = parsePhotoApiResponse({ data: { items: [
      { name: '水煮蛋', portion: '兩顆（實秤 95g）', confidence: 'high' },
      { name: '白飯', portion: '半碗', confidence: 'medium' },
    ] } })
    assert.equal(photo.name, '95g水煮蛋 + 0.5碗白飯')
    assert.equal(compoundMealCandidateFromLabel(photo.name)?.macros.calories, 245)
    assert.equal(buildQuantifiedLabel('', '2顆'), '')
  })

  it('honors explicitly cooked or raw weight and uses the catalogue volume basis for soy milk', () => {
    const [raw] = wholeFoodSearchCandidates('雞胸肉（生去皮）200g')
    const [cooked] = wholeFoodSearchCandidates('雞胸肉（熟去皮）200g')
    assert.equal(raw?.macros.calories, 238) // TFDA I04024, 119 kcal per 100 g
    assert.equal(cooked?.macros.calories, 330)
    for (const [query, kcal] of [['無糖豆漿400ml', 151], ['無糖豆漿200克', 70], ['有糖豆漿200ml', 126]] as const) {
      const soy = buildPhotoEstimatedMealDraft(query)
      assert.equal(calculateHomeCookedMeal(soy)?.calories, kcal, query)
      assert.equal(wholeFoodSearchCandidates(query)[0]?.macros.calories, kcal, query)
    }
    const existing = buildPhotoEstimatedMealDraft('無糖豆漿400ml')
    existing.ingredients[0] = { ...existing.ingredients[0]!, amount: 400, unit: 'ml' }
    assert.equal(calculateHomeCookedMeal(existing)?.calories, 151)
  })

  for (const name of ['乳清蛋白', '蛋白粉 28g', '高麗菜水餃', '蘋果汁', '雞蛋布丁']) {
    it(`does not log ${name} as a single ingredient in that product`, () => {
      assert.equal(wholeFoodSearchCandidates(name).length, 0)
      assert.equal(calculateHomeCookedMeal(buildPhotoEstimatedMealDraft(name)), null)
    })
  }

  it('does not treat a mixed meal missing a food as complete', () => {
    const portion = buildPhotoEstimatedMealDraft('雞胸肉100g + 蛋白粉28g')
    assert.equal(calculateHomeCookedMeal(portion)?.calories, 165)
    assert.equal(isHomeCookedDraftComplete(portion), false)
    const candidate = compoundMealCandidateFromLabel('100g雞胸肉 + 白飯 + 蛋白粉28g')
    assert.equal(candidate, null)
  })

  it('retains the portion of an identified whole dish without assigning component weight to the plate', () => {
    const photo = (dish: string, item: string, portion: string) => parsePhotoApiResponse({ data: {
      is_composite_dish: true, dish_name: dish, items: [{ name: item, portion, confidence: 'high' }],
    } })
    assert.equal(photo('水煮蛋', '水煮蛋', '兩顆').name, '2顆水煮蛋')
    assert.equal(photo('雞腿便當', '雞腿', '120g').name, '雞腿便當')
  })

  it('requires review for a reference serving of mayonnaise, and respects a measured amount', () => {
    const [estimate] = wholeFoodSearchCandidates('美乃滋')
    assert.equal(estimate?.macros.calories, 88)
    assert.notEqual(estimate?.nutrition_confidence, 'A')
    assert.equal(wholeFoodSearchCandidates('美乃滋5g')[0]?.macros.calories, 34)
    assert.equal(calculateHomeCookedMeal(buildPhotoEstimatedMealDraft('美乃滋'))?.calories, 88)
  })

  it('does not add sauce to a plain meal or count an explicit sauce twice', () => {
    const draft = buildPhotoEstimatedMealDraft('水煮蛋 + 美乃滋5g')
    assert.equal(draft.sauce_level, 'none')
    assert.equal(calculateHomeCookedMeal(draft)?.calories, 112)
    assert.equal(calculateHomeCookedMeal(buildPhotoEstimatedMealDraft('橄欖油5g'))?.calories, 44)
  })

  it('preserves low visual confidence across the matching API snapshot and requires food confirmation', () => {
    const photo = parsePhotoApiResponse({ data: { items: [{ name: '水煮蛋', confidence: 'low' }] } })
    const snap = buildPhotoMatchSnapshot(createPhotoV2State(photo.name, { recognition_confidence: photo.confidence }))
    assert.equal(snap.outcome.action, 'pick_candidate')
    assert.equal(photoV2ReadyForLog(snap), false)
    const identity = updatePhotoV2State(snap, { selected_candidate_id: snap.outcome.official_record?.id, user_confirmed: true })
    assert.equal(photoV2ReadyForLog(identity), false)
    assert.equal(photoV2ReadyForLog(updatePhotoV2State(identity, { answers: { portion_size: 'one' } })), true)
    assert.equal(parsePhotoApiResponse({ data: { items: [] } }).confidence, 'low')
  })
})

it('keeps an uncertain food in review until the photographed ingredient is identified', () => {
  const photo = parsePhotoApiResponse({ data: { is_composite_dish: true, dish_name: '水果飲品', items: [
    { name: '白色飲品（種類待確認）', confidence: 'low' },
  ] } })
  assert.equal(photo.name, '水果飲品（種類待確認）')
  for (const label of [photo.name, '黃肉根莖塊(種類待確認)', '蘋果 + 白色飲品（種類待確認）']) {
    assert.equal(isUnrecognizablePhotoLabel(label), true)
    const state = createPhotoV2State(label)
    assert.equal(state.outcome.action, 'create_unknown')
    assert.equal(state.outcome.candidates.length, 0)
  }
  assert.equal(isUnrecognizablePhotoLabel('無糖豆漿400ml'), false)
})
