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

test('named restaurants never inherit another kitchen, a generic ingredient, or an unreferenced restaurant listing', async () => {
  const { searchPublicFoods } = await import('../public-food-search')
  const { collectClientCandidates } = await import('./search-v2/matcher-core')
  const { POST } = await import('@/app/api/food-preview/route')
  const preview = async (query: string) => (await POST(new Request('https://example.invalid/api/food-preview',
    { method: 'POST', body: JSON.stringify({ query }) }))).json()
  for (const q of ['悟饕 黃金排骨飯包', '悟饕 黃金排骨 單點', '悟饕池上飯包 黃金豬排換配菜',
    '鼎泰豐 炒青菜（葉菜類）', '鼎泰豐青菜', '瓦城 月亮蝦餅', '三商巧福 清燉不辣牛肉麵']) {
    assert.deepEqual(searchPublicFoods(q), [], q)
    assert.deepEqual(searchFoodMenu(q), [], q)
    assert.equal(resolveMenuFromQuery(q), null, q)
    assert.deepEqual(collectClientCandidates(q), [], q)
    assert.match((await preview(q)).clarification, /品項|單點/, q)
  }

  const ambiguous = await preview('悟饕 黃金排骨飯包')
  for (const [name, kcal] of [['黃金豬排飯包', 749], ['悟饕經典排骨飯包', 720]] as const) {
    const choice = ambiguous.choices.find((item: { name: string }) => item.name === name)
    assert.ok(choice, name)
    const picked = (await preview(choice.query)).results[0]
    assert.equal(picked.portions[picked.initialIndex].calories, kcal)
  }
  assert.equal((await preview('悟饕黃金排骨單點')).choices, undefined)
  for (const [q, kcal] of [['摩斯燒肉珍珠堡', 474.4], ['麥當勞單點大麥克半份', 252], ['半碗白飯', 98]] as const) {
    const picked = searchPublicFoods(q)[0]!
    assert.equal(picked.portions[picked.initialIndex].calories, kcal, q)
  }
})

test('official SKU lookup uses restaurant spelling variants while retaining portion, customizations and explicit store hints', async () => {
  const { searchPublicFoods } = await import('../public-food-search')
  const { verifiedProductForQuery } = await import('./verified-product-lookup')
  for (const [query, canonical, calories] of [
    ['悟饕飯包 黃金豬排飯包', '黃金豬排飯包', 749],
    ['悟饕池上便當 黃金豬排飯包 半盒', '黃金豬排飯包', 375],
    ['MOS Burger 燒肉珍珠堡', '燒肉珍珠堡', 474.4],
    ['MOS Burger 超級大麥燒肉珍珠堡', '超級大麥燒肉珍珠堡', 436.3],
    ['McDonald’s 大麥克 單點 半份', '大麥克', 252],
  ] as const) {
    const product = verifiedProductForQuery(query)
    assert.equal(product?.name, canonical, query)
    assert.equal(product.calories, calories, query)
    const preview = searchPublicFoods(query)[0]!
    assert.equal(preview.portions[preview.initialIndex].calories, calories, query)
  }
  for (const query of ['悟饕飯包 黃金豬排飯包 單點', '悟饕池上便當 黃金排骨飯包', '悟饕飯包 黃金豬排飯包 換菜',
    'MOS Burger 燒肉珍珠堡套餐', 'McDonald’s 大麥克 去醬半份']) {
    assert.equal(verifiedProductForQuery(query), null, query)
  }
  assert.equal(verifiedProductForQuery('大麥克', 'MOS Burger'), null)
  assert.equal(verifiedProductForQuery('McDonald’s 大麥克', 'MOS Burger'), null)
  assert.equal(verifiedProductForQuery('黃金豬排飯包', '悟饕池上便當')?.calories, 749)
})
