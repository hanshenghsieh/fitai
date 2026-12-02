import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { eatOutMenu } from '../convenience-store-menu'
import { searchFoodMenu } from '../food-search'
import { loadOfficialBrandReference } from './official-reference/loader'

describe('MOS Taiwan single-item nutrition labels', () => {
  const labels = [
    { name: '摩斯漢堡', query: '摩斯漢堡（單點）', sku: 'M000203', kcal: 433.9, p: 17.8, c: 38, f: 23.5, na: 834.1 },
    { name: '摩斯吉士漢堡', query: '摩斯漢堡 摩斯吉士漢堡', sku: 'M000202', kcal: 478.9, p: 18.7, c: 35.6, f: 29.3, na: 941 },
    { name: '熱狗堡', query: '摩斯漢堡 熱狗堡', sku: 'M000035', kcal: 278.4, p: 12.7, c: 31.1, f: 11.6, na: 712.6 },
    { name: '超級大麥燒肉珍珠堡', query: '摩斯 超級大麥燒肉珍珠堡', sku: 'M000851', kcal: 436.3, p: 13.5, c: 55.4, f: 17.9, na: 424 },
    { name: '燒肉珍珠堡', query: '摩斯漢堡 燒肉珍珠堡', sku: 'M000973', kcal: 474.4, p: 15, c: 63.6, f: 17.8, na: 428 },
  ]

  for (const label of labels) {
    it(label.name + ' agrees across the label, menu and first search result', () => {
      const source = loadOfficialBrandReference('mos')?.menu.find(item => item.name === label.name)
      assert.ok(source)
      assert.equal(source.source_url, 'https://www.mos.com.tw/menu/set_detail.aspx?id=' + label.sku)
      assert.equal(source.serving_size, '單點 1 個')
      assert.deepEqual([source.calories, source.protein, source.carbs, source.fat, source.sodium],
        [label.kcal, label.p, label.c, label.f, label.na])
      const copies = eatOutMenu.filter(item => item.store === '摩斯漢堡' && item.name === label.name)
      assert.ok(copies.length)
      const hit = searchFoodMenu(label.query)[0]
      assert.ok(hit)
      for (const item of [...copies, hit]) {
        assert.equal(item.store, '摩斯漢堡')
        assert.deepEqual([item.calories, item.protein_g, item.carbs_g, item.fat_g], [label.kcal, label.p, label.c, label.f])
      }
    })
  }

  it('uses the beef menu spelling and keeps the barley recipe and combos distinct', () => {
    assert.equal(searchFoodMenu('摩斯燒肉珍珠堡（牛）')[0]?.calories, 474.4)
    assert.equal(searchFoodMenu('摩斯大麥燒肉珍珠堡半個')[0]?.calories, 218)
    assert.notEqual(searchFoodMenu('摩斯超級大麥燒肉珍珠堡套餐')[0]?.calories, 436.3)
  })

  it('preserves full precision until the two servings are totalled', () => {
    const hit = searchFoodMenu('摩斯燒肉珍珠堡兩份')[0]
    assert.equal(hit?.name, '燒肉珍珠堡')
    assert.deepEqual([hit.calories, hit.protein_g, hit.carbs_g, hit.fat_g], [949, 30, 127.2, 35.6])
  })

  it('uses the same cheese burger label for its short menu name and keeps the combo separate', () => {
    assert.equal(searchFoodMenu('摩斯吉士')[0]?.calories, 478.9)
    const combo = searchFoodMenu('摩斯漢堡套餐')[0]
    assert.equal(combo?.name, '摩斯漢堡套餐')
    assert.notEqual(combo.calories, 433.9)
  })
})
