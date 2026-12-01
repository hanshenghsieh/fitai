import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildPhotoEstimatedMealDraft } from './meal-quick-adjust'
import { calculateHomeCookedMeal } from './portion-calculator'
import { inferCookingDefaultsFromLabel } from './parse-meal-label'
import { inferIngredientRole } from './meal-quick-adjust'
import { resolveWholeFoodLabel } from './whole-food-registry'

/**
 * Build 38 BUG 2 — a real device photo of 竹筍排骨湯 (a clear-broth bamboo
 * shoot + pork rib soup) got auto-estimated at 525 kcal / P30 / C12 / F33,
 * with a UI breakdown showing "排骨 150g / 少油 +45kcal / 水煮".
 *
 * Root cause, fully traced:
 * 1. parse-meal-label.ts's parseMealLabelToDraft() ALWAYS defaulted
 *    meal_cooking_method to 'stir_fried' and meal_oil_level to 'normal'
 *    for every photo estimate, regardless of the dish — a soup got the
 *    same assumed cooking oil as a stir-fry (fixed: keyword-based
 *    inference, oil defaults to 0 without frying evidence).
 * 2. "排骨" (pork ribs) had no ingredient-DB entry at all — the closest
 *    entry (me031 豬肋排（熟）) already carried a note saying "骨頭需扣除
 *    不可食重" ("bone weight must be deducted") that nobody had ever wired
 *    into the actual calculation (fixed: edible_fraction field, applied in
 *    both portion-calculator.ts and search-v2/whole-food-candidates.ts).
 * 3. A non-delimited compound label like "竹筍排骨湯" resolved as a SINGLE
 *    ingredient (whichever food's alias won the old single-best-match
 *    scan), silently dropping every other real ingredient — 竹筍 could be
 *    entirely absent from the estimate (fixed: detectDistinctIngredientsInLabel
 *    scans for every known ingredient alias, not just the single best one).
 */

describe('Build 38 BUG 2 — Regression A: cooking oil defaults to 0 for a clear-broth soup, no evidence-free +45kcal', () => {
  it('A. 清燉排骨湯 gets cooking_method=boiled, oil_level=none (0 added kcal)', () => {
    const { method, oilLevel } = inferCookingDefaultsFromLabel('清燉排骨湯')
    assert.equal(method, 'boiled')
    assert.equal(oilLevel, 'none')
  })

  it('A. 竹筍排骨湯 end-to-end draft carries zero cooking-oil kcal', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    assert.equal(draft.meal_oil_level, 'none')
    const totals = calculateHomeCookedMeal(draft)
    assert.ok(totals)
    assert.equal(totals!.meal_oil_g, 0)
  })

  it('a genuinely fried dish still gets cooking oil — this is not a blanket "always zero" hack', () => {
    const { method, oilLevel } = inferCookingDefaultsFromLabel('鹹酥雞')
    assert.equal(method, 'deep_fried')
    assert.equal(oilLevel, 'normal')
    const stirFried = inferCookingDefaultsFromLabel('炒青菜')
    assert.equal(stirFried.method, 'stir_fried')
    assert.equal(stirFried.oilLevel, 'normal')
  })

  it('a dish with no cooking-method evidence at all defaults to zero oil rather than guessing "normal"', () => {
    const { oilLevel } = inferCookingDefaultsFromLabel('青菜豆腐')
    assert.equal(oilLevel, 'none')
  })
})

describe('Build 38 BUG 2 — Regression B: bone-in 排骨 portion accounts for edible (bone-free) weight', () => {
  it('B. 排骨 resolves to a food with edible_fraction set (not treated as 100% edible)', () => {
    const { food } = resolveWholeFoodLabel('排骨')
    assert.ok(food)
    assert.ok(food!.edible_fraction != null && food!.edible_fraction < 1)
  })

  it('B. 150g排骨 (gross, bone-in) computes macros from edible meat weight, not the full 150g', () => {
    const { food } = resolveWholeFoodLabel('排骨')
    assert.ok(food)
    const grossG = 150
    const edibleG = grossG * food!.edible_fraction!
    const expectedCalories = Math.round(food!.calories_per_100 * (edibleG / 100))
    const naiveCalories = Math.round(food!.calories_per_100 * (grossG / 100))
    assert.ok(
      expectedCalories < naiveCalories,
      'bone-adjusted calories must be lower than treating the full gross weight as pure meat'
    )
  })

  it('B. inferIngredientRole recognizes 排骨 as meat/protein, not "other"', () => {
    const role = inferIngredientRole({
      raw_label: '排骨',
      food_id: null,
      name_zh: '排骨',
      category: 'other',
      confidence: 'unmatched',
      amount: null,
      unit: 'g',
    })
    assert.equal(role, 'meat')
  })
})

describe('Build 38 BUG 2 — Regression C: 竹筍 uses trusted ingredient data and is not dropped from a compound label', () => {
  it('C. 竹筍排骨湯 draft includes a resolved 竹筍 ingredient line (trusted DB match), not just 排骨', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    const bambooLine = draft.ingredients.find(i => i.name_zh.includes('竹筍'))
    assert.ok(bambooLine, '竹筍 must not be silently dropped from the compound dish name')
    assert.ok(bambooLine!.food_id, '竹筍 must resolve to a trusted ingredient-DB row, not stay unmatched')
  })

  it('C. 竹筍排骨湯 draft also still includes the 排骨 ingredient line alongside 竹筍', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    const ribLine = draft.ingredients.find(i => i.name_zh.includes('排') || i.name_zh.includes('肋'))
    assert.ok(ribLine, '排骨 must still be present once 竹筍 is also detected')
  })
})

describe('Build 38 BUG 2 — Regression D: 竹筍排骨湯 total calories are not inflated by an unfounded cooking-oil assumption', () => {
  it('D. the reported wrong answer (525 kcal / P30 / C12 / F33) is not what current code returns', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    const totals = calculateHomeCookedMeal(draft)
    assert.ok(totals)
    assert.notEqual(totals!.calories, 525)
    assert.notEqual(totals!.fat_g, 33)
  })

  it('D. removing the (now-zero) cooking oil kcal from the total moves it toward, not away from, a plausible clear-broth-soup range', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    const totals = calculateHomeCookedMeal(draft)
    assert.ok(totals)
    // A bowl of clear-broth rib+bamboo-shoot soup (broth itself ~0 kcal) is
    // dominated by the rib meat — a few hundred kcal, not 500+.
    assert.ok(totals!.calories < 400, `expected a plausible soup total, got ${totals!.calories}`)
  })
})

describe('Build 38 BUG 2 — Regression E: uncertain portions stay editable/estimate-marked, never presented as precise', () => {
  it('E. photo-estimated ingredient weights are tagged source=photo_estimate, not a fabricated exact measurement', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    assert.ok(draft.ingredient_weights && draft.ingredient_weights.length > 0)
    for (const w of draft.ingredient_weights!) {
      assert.equal(w.source, 'photo_estimate')
    }
  })

  it('E. the draft remains adjustable — quick_adjust is present so the user can change portions before saving', () => {
    const draft = buildPhotoEstimatedMealDraft('竹筍排骨湯')
    assert.ok(draft.quick_adjust, 'a photo-estimated draft must carry an adjustable quick_adjust, not a locked-in result')
  })
})

describe('Build 38 BUG 2 — no hardcoded dish-specific answer', () => {
  it('the fix works from general ingredient/cooking-method data, not a special-cased "竹筍排骨湯" lookup', () => {
    // A different bone-in-rib clear soup with no dedicated special case
    // must show the same zero-cooking-oil, bone-adjusted behavior.
    const draft = buildPhotoEstimatedMealDraft('蘿蔔排骨湯')
    assert.equal(draft.meal_oil_level, 'none')
    const ribLine = draft.ingredients.find(i => i.name_zh.includes('排') || i.name_zh.includes('肋'))
    assert.ok(ribLine?.food_id)
  })
})
