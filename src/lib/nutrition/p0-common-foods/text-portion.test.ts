import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { searchFoodMenu } from '../../food-search'
import { applyFoodRecordToLog } from './apply-to-log'
import { calculateFoodRecordNutrition } from './calculate'
import { resolvePortionContextFromLabel } from './portion-context'
import { resolveP0FoodByLabel } from './resolve-p0-food'

describe('typed food quantity through search, portion confirmation, and logging', () => {
  for (const [query, name, amount, unit, kcal] of [
    ['白飯 75g', '白飯', 75, 'g', 98],
    ['白飯 150 克', '白飯', 150, 'g', 195],
    ['熟白飯100克', '白飯', 100, 'g', 130],
    ['白米（熟）100克', '白飯', 100, 'g', 130],
    ['白米100克', '白米（生）', 100, 'g', 365],
    ['燕麥片30g', '燕麥片（乾）', 30, 'g', 117],
    ['1/2碗白飯', '白飯', 75, 'g', 98],
    ['兩顆水煮蛋', '水煮蛋', 2, '顆', 155],
    ['水煮蛋（50g）', '水煮蛋', 50, 'g', 78],
    ['雞胸肉115g', '雞胸肉', 115, 'g', 190],
    ['2片吐司', '吐司', 2, '片/個', 318],
    ['無糖豆漿200克', '無糖豆漿', 200, 'g', 70],
    ['無糖豆漿200ml', '無糖豆漿', 200, 'ml', 76],
    ['有糖豆漿200g', '有糖豆漿', 200, 'g', 120],
    ['無糖可樂330ml', '零卡可樂', 330, 'ml', 0],
  ] as const) {
    it(query, () => {
      const [hit] = searchFoodMenu(query, 6)
      assert.equal(hit?.name, name)
      assert.equal(hit.initialPortionAmount, amount)
      assert.equal(hit.initialPortionUnit, unit)
      assert.equal(hit.calories, kcal)
      const context = resolvePortionContextFromLabel(query)
      assert.equal(context.kind, 'p0')
      assert.equal(context.draft.amount, amount)
      assert.equal(context.draft.unit, unit)
      const log = applyFoodRecordToLog(context.item, context.draft)
      assert.equal(log.calories, hit.calories)
      assert.equal(log.protein_g, hit.protein_g)
      assert.equal(log.carbs_g, hit.carbs_g)
      assert.equal(log.fat_g, hit.fat_g)
    })
  }

  it('does not mistake protein powder for egg whites or accept an unknown mass per piece', () => {
    for (const query of ['蛋白粉 28g', '雞胸肉兩塊', '水煮蛋 200ml']) {
      assert.equal(resolveP0FoodByLabel(query), null, query)
      assert.ok(!searchFoodMenu(query).some(hit => hit.p0FoodId), query)
    }
  })

  it('does not show unrelated packaged foods because only their gram count matches', () => {
    for (const query of ['帶殼蛤蜊100克', '生米100克', '燕麥片100克', '無資料的食物100g']) {
      const hits = searchFoodMenu(query, 8)
      assert.ok(!hits.some(hit => /豬肝|熱量100g/.test(hit.name)), query)
    }
  })

  it('scales a named store product by the number of portions eaten', () => {
    const [one] = searchFoodMenu('麥當勞大麥克')
    const [two] = searchFoodMenu('麥當勞大麥克兩份')
    assert.ok(one && two)
    assert.equal(two.name, one.name)
    assert.equal(two.store, '麥當勞')
    assert.equal(two.portionLabel, '兩份')
    assert.equal(two.calories, one.calories * 2)
    assert.equal(two.protein_g, one.protein_g * 2)
  })

  it('preserves the selected portion while entering one measured nutrient or extra oil', () => {
    const ctx = resolvePortionContextFromLabel('雞胸肉115g')
    assert.equal(ctx.kind, 'p0')
    const base = calculateFoodRecordNutrition(ctx.item, ctx.draft)
    const adjusted = calculateFoodRecordNutrition(ctx.item, { ...ctx.draft, manualOverride: { sodium_mg: 12 } })
    assert.deepEqual(adjusted, { ...base, sodium_mg: 12 })
    assert.deepEqual(calculateFoodRecordNutrition(ctx.item, { ...ctx.draft, manualOverride: { protein_g: 30 } }), { ...base, protein_g: 30 })
    const withOil = calculateFoodRecordNutrition(ctx.item, { ...ctx.draft, oilLevel: 'light' })
    assert.equal(withOil.calories, base.calories + 45)
    assert.equal(withOil.fat_g, base.fat_g + 5)
  })
})
