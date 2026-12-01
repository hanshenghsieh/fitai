import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchFoodMenu } from '../food-search'
import { resolveMenuFromQuery } from '../food-menu-lookup'
import { sameRestaurantServing } from './restaurant-query'

test('a named retailer cannot use a generic dish, another store, or an unavailable serving', () => {
  for (const [query, store, label] of [
    ['肯德基咔啦雞腿堡', '肯德基', /雞.*堡/],
    ['漢堡王雙層華堡', '漢堡王', /雙層.*華堡/],
    ['星巴克大杯拿鐵', '星巴克', /大杯|[（(]大[）)]/],
    ['麥當勞大麥克套餐', '麥當勞', /套餐|組合餐/],
    ['摩斯炸蝦堡', '摩斯漢堡', /蝦.*堡/],
    ['摩斯藜麥燒肉珍珠堡', '摩斯漢堡', /藜麥/],
  ] as const) {
    assert.ok(searchFoodMenu(query).every(hit => hit.store === store && label.test(hit.name)), query)
  }
  assert.equal(resolveMenuFromQuery('大杯拿鐵', '星巴克'), null)
  assert.equal(resolveMenuFromQuery('大麥克套餐', '麥當勞'), null)
  assert.equal(sameRestaurantServing('麥克雞塊', '六塊麥克雞塊+中薯'), false)
})

test('an exact menu or combo remains searchable in the requested store', () => {
  for (const [query, store, name] of [
    ['KFC 咔啦脆雞腿堡', '肯德基', '咔啦脆雞腿堡'],
    ['肯德基咔啦脆雞腿堡套餐', '肯德基', '咔啦脆雞腿堡套餐'],
    ['星巴克中杯拿鐵', '星巴克', '拿鐵（中）'],
    ['麥當勞麥香魚套餐', '麥當勞', '麥香魚套餐'],
    ['麥當勞雙層麥香魚', '麥當勞', '雙層麥香魚'],
    ['摩斯漢堡套餐', '摩斯漢堡', '摩斯漢堡套餐'],
  ]) {
    const [top] = searchFoodMenu(query)
    assert.equal(top?.store, store, query)
    assert.equal(top.name, name, query)
  }
})
