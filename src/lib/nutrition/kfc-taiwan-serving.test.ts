import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveMenuFromQuery } from '../food-menu-lookup'
import { searchFoodMenu } from '../food-search'
import { loadOfficialBrandReference } from './official-reference/loader'
import { verifiedProductForQuery } from './verified-product-lookup'

const singles = [
  { name: '咔啦雞腿堡', serving: 186, kcal: 445, protein: 25.8, fat: 15.2, carbs: 50.7, sugar: 5.1, sodium: 1070 },
  { name: '雙層咔啦雞腿堡', serving: 288, kcal: 649.7, protein: 42.5, fat: 23.9, carbs: 64.4, sugar: 6, sodium: 1811 },
]

for (const product of singles) {
  test('KFC Taiwan data and search match the nutrition panel for ' + product.name, () => {
    const row = loadOfficialBrandReference('kfc')?.menu.find(item => item.name === product.name)
    assert.ok(row)
    assert.equal(row.serving_size, '單點 1 個（' + product.serving + ' g）')
    assert.equal(row.source_url, 'https://blog.kfcclub.com.tw/25NnLInfor')
    assert.deepEqual([row.calories, row.protein, row.fat, row.carbs, row.sugar, row.sodium],
      [product.kcal, product.protein, product.fat, product.carbs, product.sugar, product.sodium])
    const hits = [
      searchFoodMenu('肯德基' + product.name)[0],
      searchFoodMenu('KFC ' + product.name)[0],
      resolveMenuFromQuery(product.name, 'KFC'),
    ]
    for (const hit of hits) {
      assert.ok(hit)
      assert.equal(hit.name, product.name)
      assert.equal(hit.store, '肯德基')
      assert.deepEqual([hit.calories, hit.protein_g, hit.fat_g, hit.carbs_g],
        [product.kcal, product.protein, product.fat, product.carbs])
    }
  })
}

test('KFC shared nutrition sheet has distinct SKU IDs, and counts reference the exact single item', () => {
  const two = searchFoodMenu('兩個肯德基咔啦雞腿堡')[0]
  const half = searchFoodMenu('KFC 雙層咔啦雞腿堡 半個')[0]
  assert.notEqual(two.id, half.id)
  assert.deepEqual([two.name, two.calories, two.protein_g], ['咔啦雞腿堡', 890, 51.6])
  assert.deepEqual([half.name, half.calories, half.protein_g], ['雙層咔啦雞腿堡', 325, 21.3])
  for (const query of ['咔啦雞腿堡', '肯德基雞腿堡', '肯德基雙層咔啦雞腿堡套餐', '肯德基青花椒香麻咔啦雞腿堡', 'KFC 咔啦雞腿堡 150克']) {
    assert.equal(verifiedProductForQuery(query), null, query)
  }
})
