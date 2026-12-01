import assert from 'node:assert/strict'
import { test } from 'node:test'
import { POST } from '@/app/api/food-preview/route'
import { searchFoodMenu } from './food-search'
import { searchPublicFoods } from './public-food-search'

for (const [query, name, portion, calories] of [
  ['半碗白飯', '白飯', '75 g', 98], ['水煮蛋 2 顆', '水煮蛋', '2 顆', 155],
  ['牛肉麵', '牛肉麵', '1 份', 680], ['無糖綠茶', '無糖綠茶', '500 ml', 0],
  ['摩斯熱狗堡', '熱狗堡', '1 份', 278.4], ['麥當勞大麥克', '大麥克', '1 份', 503.17],
] as const) {
  test(`anonymous preview and logged-in reviewed portions agree for ${query}`, () => {
    const result = searchPublicFoods(query).find(row => row.name === name)!
    assert.ok(result, query)
    const starting = result.portions[result.initialIndex]
    assert.deepEqual([starting.label,starting.calories], [portion,calories])
    assert.ok(result.portions.length > 1)
    for (const option of result.portions) {
      const matching = searchFoodMenu(option.query, 6).find(hit => hit.id === result.id)
      assert.ok(matching, option.query)
      assert.deepEqual([option.calories, option.protein_g, option.carbs_g, option.fat_g],
        [matching.calories, matching.protein_g, matching.carbs_g, matching.fat_g], option.query)
    }
  })
}

test('a no-credentials request returns explicit empty results for an unknown food and validates requests', async () => {
  const ask = (body: string) => POST(new Request('https://example.invalid/api/food-preview', { method: 'POST', body }))
  const none = await ask(JSON.stringify({query:'不存在食物XYZ4297'}))
  assert.deepEqual(await none.json(), { results: [] })
  assert.equal(none.headers.get('cache-control'), 'no-store')
  for (const invalid of ['{', '{}', JSON.stringify({ query: ' ' }), JSON.stringify({query:'飯'.repeat(101)})]) {
    assert.equal((await ask(invalid)).status, 400)
  }
})
