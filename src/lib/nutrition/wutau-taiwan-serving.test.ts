import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchPublicFoods } from '../public-food-search'
import { searchFoodMenu } from '../food-search'
import { hitToFoodLogPatch } from './unknown-food-flow'
import { resolveMenuFromQuery } from '../food-menu-lookup'
import source from '../../../data/food-kb/official-reference/wutau.json'
import { verifiedMenuChoices, verifiedProductForQuery } from './verified-product-lookup'

test('every published Wutau bento uses the same official serving on the website and in the diary', () => {
  const ids = new Set<string>()
  for (const item of source.menu) {
    for (const fraction of [0.5, 1, 2]) {
      const query = '悟饕 ' + item.name + ' ' + fraction + '盒'
      const label = verifiedProductForQuery(query)
      assert.ok(label, query)
      ids.add(label.id)
      const calories = Math.round(item.calories * fraction)
      const meal = searchFoodMenu(query)[0]
      const preview = searchPublicFoods(query)[0]
      assert.equal(label.calories, calories)
      assert.equal(label.sodium_mg, Math.round(item.sodium * fraction * 10) / 10)
      const expected = [calories, item.protein, item.carbs, item.fat, item.sodium].map((value, index) =>
        index === 0 ? value : Math.round(value * fraction * 10) / 10)
      for (const actual of [meal, preview?.portions[preview.initialIndex]]) {
        assert.ok(actual, query)
        assert.deepEqual([actual.calories, actual.protein_g, actual.carbs_g, actual.fat_g, actual.sodium_mg], expected, query)
      }
      assert.equal(preview?.sourceUrl, 'https://wu-tau.tw/product.php')
    }
  }
  assert.equal(ids.size, 17)
  assert.equal(verifiedMenuChoices.filter(item => item.store === '悟饕池上飯包').length, 17)
})

test('whole box, half box, different pork cuts and changed side dishes stay distinct', () => {
  assert.equal(verifiedProductForQuery('悟饕 黃金豬排飯包')?.calories, 749)
  assert.equal(verifiedProductForQuery('悟饕 飄香排骨飯包半盒')?.calories, 360)
  assert.equal(verifiedProductForQuery('悟饕經典池上飯包')?.calories, 742)
  for (const query of ['悟饕黃金排骨飯包','悟饕黃金豬排單點','悟饕經典池上飯包飯半碗','悟饕經典池上飯包配菜換高麗菜','悟饕 黃金豬排飯包 單點','悟饕 單點黃金豬排飯包','單點排骨','經典池上飯包']) {
    assert.equal(verifiedProductForQuery(query), null, query)
  }
})

test('MOS nutrition retains the published decimal serving and sodium only when supplied', () => {
  for (const [servings, calories, sodium] of [[0.5, 237, 214], [1, 474.4, 428], [2, 949, 856]]) {
    const query = `摩斯燒肉珍珠堡${servings}份`
    const meal = searchFoodMenu(query)[0]
    const preview = searchPublicFoods(query)[0]
    const menu = resolveMenuFromQuery(query)
    assert.ok(menu)
    const corrected = hitToFoodLogPatch(menu)
    for (const hit of [meal, preview.portions[preview.initialIndex], corrected]) {
      assert.equal(hit.calories, calories, query)
      assert.equal(hit.sodium_mg, sodium, query)
    }
  }
  const missing = resolveMenuFromQuery('肯德基燻雞蛋餅')
  assert.ok(missing)
  assert.equal(searchFoodMenu('肯德基燻雞蛋餅')[0].sodium_mg, undefined)
  assert.equal(hitToFoodLogPatch(missing).sodium_mg, undefined)
  assert.equal(hitToFoodLogPatch({ ...missing, sodium_mg: 0 }).sodium_mg, 0)
})
