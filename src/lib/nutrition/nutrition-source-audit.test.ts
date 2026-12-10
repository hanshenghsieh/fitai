import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchFoodMenu } from '../food-search'
import { getP0FoodById } from './p0-common-foods/catalog'
import { foodSampleChoices } from './food-sample-choice'
import { normalizeP0Name } from './p0-common-foods/normalize'
import { resolveWholeFoodLabel } from './home-cooked/whole-food-registry'
import { collectClientCandidates } from './search-v2/matcher-core'
import { verifiedProductForQuery } from './verified-product-lookup'
import data from './home-cooked/data/tfda-audit-references.json'
import { kitchenPortionClarification } from './p0-common-foods/portion-from-query'
import { resolveP0FoodByLabel } from './p0-common-foods/resolve-p0-food'
import { searchNutritionV2Client } from './search-v2/search-client'
import { searchNutritionV2 } from './search-v2/search-nutrition-v2-core'
import { resolveOrEstimateFreeTextMeal } from '../food-estimate'
import { resolveFreeTextMealClient } from './search-v2/client-resolve'
import { eatOutMenu } from '../convenience-store-menu'
import { passesMenuAccessGate } from './menu-confidence-runtime'
import { menuNutritionUsable } from './menu-nutrition-integrity'

test('audit references are available at stated weights with all four source nutrients', () => {
  for (const row of data.rows) {
    const p = row.sample.per100g
    for (const amount of [100, 200]) {
      const hit = searchFoodMenu(`${row.name} ${amount}g`)[0]
      assert.ok(hit, row.name)
      for (const k of ['calories', 'protein_g', 'carbs_g', 'fat_g'] as const) {
        assert.ok(Math.abs(hit[k]! - p[k] * amount / 100) <= (k === 'calories' ? .51 : .051), `${row.name} ${amount} ${k}: ${hit[k]} vs ${p[k]}`)
      }
      assert.match(hit.sourceLabel!, new RegExp(row.sample_id))
    }
  }
})

test('meatball and unspecified raw/cooked references require a stated sample, never generic meat values', () => {
  for (const name of ['肉圓', '鴨胗', '冬粉', '麵線', '芋圓']) {
    assert.deepEqual(searchFoodMenu(name + ' 100g'), [], name)
    assert.ok(foodSampleChoices(name + ' 100g'), name)
    assert.equal(resolveWholeFoodLabel(name).food, null, name)
  }
  const meatball = searchFoodMenu('清蒸蝦仁肉圓 100g')[0]!
  assert.equal(meatball.carbs_g, 16.7)
  assert.equal(meatball.protein_g, 4.6)
  // Historical identifiers remain readable, not destructively removed.
  assert.ok(getP0FoodById('bb_p0_0074'))
})

test('oil-free egg qualifiers survive normalization and lookup', () => {
  assert.notEqual(normalizeP0Name('煎蛋(不加油)'), normalizeP0Name('煎蛋'))
  for (const q of ['煎蛋(不加油) 100g', '不加油煎蛋 100g', '無油煎蛋 100g']) {
    const hit = searchFoodMenu(q)[0]!
    assert.equal(hit?.calories, 161, q)
    assert.equal(hit.fat_g, 11.3, q)
  }
  assert.equal(searchFoodMenu('荷包蛋(不加油) 100g')[0]?.calories, 162)
})

test('sauce references differ by recipe and lotus prioritizes the cited sample', () => {
  assert.equal(searchFoodMenu('沙茶醬 100g')[0]?.calories, 729)
  assert.equal(searchFoodMenu('蘑菇醬 100g')[0]?.calories, 58)
  assert.equal(searchFoodMenu('沙茶醬 10g')[0]?.calories, 73)
  const lotus = searchFoodMenu('蓮藕 100g')[0]!
  assert.equal(lotus?.calories, 65)
  assert.match(lotus.sourceLabel!, /B0900101/)
})

test('missing nutrients are not converted to zero and unsupported volume is not treated as grams', () => {
  for (const query of ['醬油 5g', '醬油膏 10g', '米醋 5g', '白醋 5g', 'vinegar 5g']) {
    assert.deepEqual(searchFoodMenu(query), [], query)
    assert.match(kitchenPortionClarification(query)!, /缺少.*不能把缺值當成零/, query)
    assert.equal(resolveP0FoodByLabel(query), null, query)
  }
  assert.deepEqual(searchFoodMenu('沙茶醬 10ml'), [])
})

test('menu similarity is not official nutrition provenance, including photo candidates', () => {
  const hits = searchFoodMenu('廣味香 雞排便當')
  assert.ok(hits.length)
  assert.ok(hits.every(hit => hit.sourceType !== 'official'))
  assert.ok(collectClientCandidates('廣味香 雞排便當').filter(c => c.id.startsWith('kb-')).every(c => c.nutrition_status === 'estimated'))
  for (const resolve of [searchNutritionV2Client, searchNutritionV2]) {
    const result = resolve('711竹筍排骨湯')
    assert.equal(result.official_record?.nutrition_status, 'estimated')
    assert.equal(result.official_record?.nutrition_confidence, 'B')
    assert.equal(result.official_record?.source_tier, 'database_estimate')
    assert.doesNotMatch(result.explanation, /🟢|官方匹配|Official Nutrition Reference/)
  }
  const textQuery = '膳馨綠竹筍排骨湯'
  assert.equal(resolveOrEstimateFreeTextMeal(textQuery).nutrition_status, 'estimated')
  const textResult = resolveFreeTextMealClient(textQuery)
  assert.ok(textResult.can_commit)
  assert.equal(textResult.payload.nutrition_status, 'estimated')
  const official = searchFoodMenu('麥當勞 大麥克')[0]!
  assert.equal(official.sourceType, 'official')
  assert.equal(official.calories, 503.17)
})

test('untraceable calorie/macro conflicts are excluded from search, recommendation and dice', () => {
  for (const id of ['茶湯會-無糖茶', '拿坡里-卡拉雞腿堡', '亞尼克-蛋糕']) {
    const row = eatOutMenu.find(row => row.id === id)!
    assert.ok(row)
    for (const mode of ['search', 'recommend', 'dice'] as const) assert.equal(passesMenuAccessGate(row, mode), false, id)
  }
  const conflict = { calories: 255, protein_g: 3, carbs_g: 31, fat_g: 6 }
  assert.equal(menuNutritionUsable(conflict), false)
  assert.equal(menuNutritionUsable({ ...conflict, fat_g: undefined }), false)
  assert.equal(menuNutritionUsable({ ...conflict, calories: 190, protein_g: undefined }), false)
  assert.equal(menuNutritionUsable({ ...conflict, nutrition_trace: { source_type: 'official', source_url: 'https://example.com/label' } }), true)
  assert.equal(menuNutritionUsable({ ...conflict, nutrition_trace: { source_type: 'official', source_url: 'https://example.com/label', nutrition_conflict_status: 'unresolved' } }), false)
})

test('Costco food court queries cannot borrow another brand or generic dish', () => {
  for (const q of ['Costco 雞翅', '好市多 雞肉捲', '好市多熟食 烤雞']) {
    assert.ok(searchFoodMenu(q).every(hit => hit.store === '好市多熟食'), q)
    assert.ok(collectClientCandidates(q).every(hit => hit.store === '好市多熟食'), q)
  }
})

test('new official Wutau meals retain full-box serving and scale only that serving', () => {
  for (const [name, kcal] of [['玫瑰油雞翅飯包', 983], ['蒲燒魚腹飯包', 855]] as const) {
    assert.equal(searchFoodMenu('悟饕 ' + name)[0]?.calories, kcal)
    assert.equal(searchFoodMenu('悟饕 ' + name + ' 2份')[0]?.calories, kcal * 2)
    assert.equal(verifiedProductForQuery('悟饕 ' + name + ' 單點'), null)
  }
})
