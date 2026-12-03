import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { searchFoodMenu } from '../../food-search'
import { resolveMenuFromQuery } from '../../food-menu-lookup'
import { verifiedProductForQuery } from '../verified-product-lookup'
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
    ['乾燕麥片30g', '燕麥片（乾）', 30, 'g', 114],
    ['清水煮燕麥粥30g', '清水煮燕麥粥', 30, 'g', 21],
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

  it('carries each weighed oat preparation from public search into the same food log', async () => {
    const { searchPublicFoods } = await import('../../public-food-search')
    const options = searchPublicFoods('燕麥片30g')
    assert.deepEqual(options.map(option => [option.name, option.portions[option.initialIndex].calories]), [
      ['燕麥片（乾）', 114], ['清水煮燕麥粥', 21],
    ])
    for (const option of options) {
      const portion = option.portions[option.initialIndex]
      assert.equal(portion.label, '30 g')
      const context = resolvePortionContextFromLabel(portion.query)
      assert.equal(context.kind, 'p0')
      assert.equal(context.item.name, option.name)
      const log = applyFoodRecordToLog(context.item, context.draft)
      assert.equal(log.food_record_meta?.amount, 30)
      assert.equal(log.calories, portion.calories)
    }
  })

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
    assert.equal(one.calories, 503.17)
    assert.equal(two.calories, Math.round(one.calories * 2))
    assert.equal(two.protein_g, one.protein_g * 2)
  })

  it('resolves Taiwan single products using the label spelling and the labeled package', () => {
    for (const [query, name, kcal] of [
      ['大麥克®', '大麥克', 503.17],
      ['雙層牛肉吉事堡', '雙層牛肉吉士堡', 440.99],
      ['麥香鷄®', '麥香雞', 393.02],
      ['麥香魚', '麥香魚', 342.56],
      ['勁辣鷄腿堡', '勁辣雞腿堡', 536.52],
      ['麥克鷄塊®(6塊)', '麥克雞塊（6塊）', 261.43],
      ['麥克雞塊（6塊）兩份', '麥克雞塊（6塊）', 523],
    ] as const) {
      const [hit] = searchFoodMenu('麥當勞' + query)
      assert.equal(hit?.name, name, query)
      assert.equal(hit.calories, kcal, query)
      assert.equal(hit.sourceType, 'official', query)
      assert.equal(resolveMenuFromQuery(query, '麥當勞')?.calories, kcal, query)
    }
    for (const query of ['麥香魚套餐', '雙層麥香魚', '麥克雞塊（4塊）', '麥當勞麥香雞 100克']) {
      assert.equal(verifiedProductForQuery(query), null, query)
    }
    assert.equal(verifiedProductForQuery('大麥克', '拉亞漢堡'), null)
  })

  it('keeps apple pie distinct from raw fruit and scales the selected Taiwanese product', async () => {
    const { searchPublicFoods } = await import('../../public-food-search')
    const { kitchenPortionClarification } = await import('./portion-from-query')
    for (const query of ['蘋果派', '自製蘋果派', '炸蘋果派（手持式）', '蘋果派80g']) {
      assert.equal(verifiedProductForQuery(query), null)
      assert.deepEqual(searchFoodMenu(query), [])
      assert.deepEqual(searchPublicFoods(query), [])
      assert.match(kitchenPortionClarification(query)!, /品牌.*自製/)
    }
    const official = verifiedProductForQuery('蘋果派', '麥當勞')!
    assert.deepEqual([official.calories, official.protein_g, official.carbs_g, official.fat_g, official.sugar_g, official.sodium_mg],
      [216.84, 2, 32, 9.2, 9.4, 123.2])
    assert.match(official.source_url, /product\/apple-pie\.html$/)
    const [half] = searchPublicFoods('麥當勞蘋果派半份')
    assert.equal(half.portions[half.initialIndex].calories, 108)
    assert.equal(half.portions[half.initialIndex].sodium_mg, 61.6)
    assert.equal(searchFoodMenu('蘋果100g')[0]?.name, '蘋果')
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

  it('records countable branded items only when the product label specifies one whole item', () => {
    for (const [query, kcal, protein] of [
      ['兩個麥當勞大麥克', 1006, 52],
      ['麥當勞大麥克 1個', 503.17, 26],
      ['半個麥香魚', 171, 7.5],
      ['摩斯燒肉珍珠堡兩個', 949, 30],
      ['摩斯漢堡 熱狗堡半個', 139, 6.4],
    ] as const) {
      const [hit] = searchFoodMenu(query)
      assert.deepEqual([hit?.calories, hit?.protein_g], [kcal, protein], query)
    }
    assert.equal(verifiedProductForQuery('麥克雞塊（6塊）兩個'), null)
    assert.equal(verifiedProductForQuery('兩個熱狗堡'), null)
    assert.equal(verifiedProductForQuery('摩斯漢堡'), null)
  })
})

it('keeps cooked oat weight and milk or sugar preparation through public lookup', async () => {
  const { POST } = await import('../../../app/api/food-preview/route')
  const preview = async (query: string) =>
    (await POST(new Request('http://localhost/api/food-preview', { method: 'POST', body: JSON.stringify({ query }) }))).json()
  for (const query of ['煮熟燕麥粥100g', '熟燕麥粥100g', '煮好的燕麥粥100g', '燕麥粥100g']) {
    const review = await preview(query)
    assert.deepEqual(review.results, [], query)
    assert.deepEqual(review.choices.map((item: { name: string }) => item.name), ['清水煮燕麥粥 100g', '填我的燕麥粥配方'], query)
    assert.equal(resolvePortionContextFromLabel(query).kind, 'unresolved', query)
  }
  for (const query of ['牛奶燕麥粥100g', '燕麥粥100g加糖', '燕麥粥100g加奶、加糖']) {
    const review = await preview(query)
    assert.deepEqual(review.results, [], query)
    assert.equal(review.choices.length, 1, query)
    assert.match(review.choices[0].query, /，吃100g$/u, query)
  }
  const milk = await preview('燕麥粥加牛奶100g')
  assert.match(milk.choices[0].query, /，吃＿g$/u)
  const completed = await preview('燕麥粥配方：乾燕麥片40g＋全脂鮮奶100g＋白砂糖5g，成品總重250g，吃100g')
  assert.equal(completed.results[0].portions[0].calories, 94)
  const plain = await preview('清水煮燕麥粥100g')
  const result = plain.results[0]
  const portion = result.portions[result.initialIndex]
  assert.equal(portion.calories, 71)
  assert.equal(resolvePortionContextFromLabel(portion.query).kind, 'p0')
})
