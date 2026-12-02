import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchPublicFoods } from '../public-food-search'
import { searchFoodMenu } from '../food-search'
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
      assert.equal(meal?.calories, calories)
      assert.equal(preview?.portions[preview.initialIndex].calories, calories)
      assert.equal(preview?.sourceUrl, 'https://wu-tau.tw/product.php')
    }
  }
  assert.equal(ids.size, 15)
  assert.equal(verifiedMenuChoices.filter(item => item.store === '悟饕池上飯包').length, 15)
})

test('whole box, half box, different pork cuts and changed side dishes stay distinct', () => {
  assert.equal(verifiedProductForQuery('悟饕 黃金豬排飯包')?.calories, 749)
  assert.equal(verifiedProductForQuery('悟饕 飄香排骨飯包半盒')?.calories, 360)
  assert.equal(verifiedProductForQuery('悟饕經典池上飯包')?.calories, 742)
  for (const query of ['悟饕黃金排骨飯包','悟饕黃金豬排單點','悟饕經典池上飯包飯半碗','悟饕經典池上飯包配菜換高麗菜','單點排骨','經典池上飯包']) {
    assert.equal(verifiedProductForQuery(query), null, query)
  }
})
