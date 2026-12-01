import { applyHomeCookedTotalsToLog } from './apply-to-food-log'
import { homeCookedDraftFromLog } from './draft-from-log'
import type { FoodLogEntry } from '@/lib/banks/types'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildPhotoEstimatedMealDraft, applyUserQuickAdjust, setIngredientAmount } from './meal-quick-adjust.ts'
import { DEFAULT_MEAL_QUICK_ADJUST } from './meal-portion-presets.ts'
import { enrichMealDraftFromLabel } from './meal-template-enrichment.ts'
import { parseMealLabelToDraft } from './parse-meal-label.ts'
import { calculateHomeCookedMeal } from './portion-calculator.ts'

describe('meal quick adjust', () => {
  it('scales edited gram weights, oil and sauce with the eaten portion, including after reopening', () => {
    const initial = buildPhotoEstimatedMealDraft('白飯＋雞胸肉＋青花菜')
    const withRice = setIngredientAmount(initial, 0, 141)
    const whole = { ...withRice, meal_cooking_method: 'stir_fried' as const, meal_oil_level: 'normal' as const, sauce_level: 'normal' as const }
    const half = applyUserQuickAdjust(whole, { ...DEFAULT_MEAL_QUICK_ADJUST, eatenLevel: 'half' })
    assert.deepEqual(half.ingredients.map(i => i.amount), [70.5, 50, 40])
    const total = calculateHomeCookedMeal(whole)!
    const part = calculateHomeCookedMeal(half)!
    assert.equal(total.meal_oil_g, 10)
    assert.equal(part.meal_oil_g, 5)
    for (const key of ['calories', 'fat_g', 'carbs_g', 'protein_g', 'sodium_mg'] as const) {
      assert.ok(Math.abs(part[key]! - total[key]! / 2) <= 1, key)
    }
    const saved = applyHomeCookedTotalsToLog({ id: 'example', name: whole.meal_label } as FoodLogEntry, half, part)
    const restored = applyUserQuickAdjust(homeCookedDraftFromLog(saved), DEFAULT_MEAL_QUICK_ADJUST)
    assert.deepEqual(restored.ingredients.map(i => i.amount), [141, 100, 80])
    assert.deepEqual(half.ingredients.map(i => i.amount), applyUserQuickAdjust(half, half.quick_adjust!).ingredients.map(i => i.amount))
  })

  it('keeps a weight declared in the meal name when a saved ingredient only retains its canonical name', () => {
    const initial = buildPhotoEstimatedMealDraft('白飯100g＋雞胸肉＋青花菜')
    const adjusted = setIngredientAmount(initial, 0, 140)
    const half = applyUserQuickAdjust(adjusted, { ...DEFAULT_MEAL_QUICK_ADJUST, eatenLevel: 'half' })
    const log = applyHomeCookedTotalsToLog({ id: 'example', name: initial.meal_label } as FoodLogEntry, half, calculateHomeCookedMeal(half)!)
    assert.equal(half.ingredients[0].amount, 70)
    const reopened = homeCookedDraftFromLog(log)
    assert.equal(applyUserQuickAdjust(reopened, DEFAULT_MEAL_QUICK_ADJUST).ingredients[0].amount, 140)
    const corrected = setIngredientAmount(reopened, 0, 80)
    assert.equal(applyUserQuickAdjust(corrected, DEFAULT_MEAL_QUICK_ADJUST).ingredients[0].amount, 160)
  })

  it('enriches curry rice into rice, chicken, sauce, veg, onion', () => {
    const draft = enrichMealDraftFromLabel(
      parseMealLabelToDraft('白飯 + 日式咖哩雞肉 + 紅蘿蔔 + 馬鈴薯')
    )
    const labels = draft.ingredients.map(i => i.raw_label)
    assert.ok(labels.some(l => /飯/.test(l)))
    assert.ok(labels.some(l => /雞|肉/.test(l)))
    assert.ok(labels.some(l => /咖哩醬|咖喱醬/.test(l)))
    assert.ok(labels.some(l => /紅蘿蔔/.test(l)))
    assert.ok(labels.some(l => /馬鈴薯/.test(l)))
    assert.ok(labels.some(l => /洋蔥/.test(l)))
    assert.equal(draft.meal_cooking_method, 'boiled')
    assert.equal(draft.meal_oil_level, 'light')
  })

  it('applies different grams per ingredient type for normal portion', () => {
    const draft = buildPhotoEstimatedMealDraft('白飯 + 日式咖哩雞肉 + 紅蘿蔔 + 馬鈴薯')
    const rice = draft.ingredients.find(i => /飯/.test(i.raw_label))
    const carrot = draft.ingredients.find(i => /紅蘿蔔/.test(i.raw_label))
    const potato = draft.ingredients.find(i => /馬鈴薯/.test(i.raw_label))
    assert.ok(rice?.amount != null && carrot?.amount != null && potato?.amount != null)
    assert.notEqual(rice.amount, carrot.amount)
    assert.notEqual(carrot.amount, potato.amount)
  })

  it('large portion scales staple more than veg — not same grams for all', () => {
    const normal = buildPhotoEstimatedMealDraft('白飯 + 日式咖哩雞肉 + 紅蘿蔔 + 馬鈴薯')
    const large = applyUserQuickAdjust(normal, { ...DEFAULT_MEAL_QUICK_ADJUST, mealPortion: 'large' })
    const riceN = normal.ingredients.find(i => /飯/.test(i.raw_label))!.amount!
    const riceL = large.ingredients.find(i => /飯/.test(i.raw_label))!.amount!
    const carrotN = normal.ingredients.find(i => /紅蘿蔔/.test(i.raw_label))!.amount!
    const carrotL = large.ingredients.find(i => /紅蘿蔔/.test(i.raw_label))!.amount!
    assert.ok(riceL > riceN)
    assert.ok(carrotL > carrotN)
    assert.notEqual(riceL - riceN, carrotL - carrotN)
  })

  it('stores estimated and adjusted weight meta', () => {
    const draft = buildPhotoEstimatedMealDraft('白飯 + 日式咖哩雞肉 + 紅蘿蔔 + 馬鈴薯')
    assert.ok(draft.ingredient_weights && draft.ingredient_weights.length >= 3)
    const w = draft.ingredient_weights![0]!
    assert.equal(w.estimated_weight_g, w.adjusted_weight_g)
    assert.equal(w.source, 'photo_estimate')

    const adjusted = applyUserQuickAdjust(draft, { ...DEFAULT_MEAL_QUICK_ADJUST, riceLevel: 'more' })
    const riceMeta = adjusted.ingredient_weights?.find(m => /飯/.test(m.raw_label))
    assert.ok(riceMeta)
    assert.equal(riceMeta!.source, 'user_adjusted')
    assert.ok(riceMeta!.adjusted_weight_g >= riceMeta!.estimated_weight_g)
  })

  it('produces calculable meal totals', () => {
    const draft = buildPhotoEstimatedMealDraft('白飯 + 日式咖哩雞肉 + 紅蘿蔔 + 馬鈴薯')
    const totals = calculateHomeCookedMeal(draft)
    assert.ok(totals)
    assert.ok(totals!.calories > 0)
    assert.ok(totals!.protein_g > 0)
  })
})
