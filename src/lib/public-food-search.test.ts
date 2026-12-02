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
  for (const invalid of ['{', '{}', JSON.stringify({ query: ' ' }), JSON.stringify({query:'飯'.repeat(361)})]) {
    assert.equal((await ask(invalid)).status, 400)
  }
})

test('the public trial carries a complete long family recipe and its share into the signed-in meal', async () => {
  const whole = '家庭晚餐分裝：熟白飯 450 克＋水煮蛋 3 顆＋板豆腐 200 克＋熟雞胸肉 180 克＋花椰菜 100 克＋高麗菜 120 克＋番茄 160 克＋紅蘿蔔 100 克＋橄欖油 10 克＋無糖豆漿 200 毫升'
  const query = whole + '，整鍋分成四份，我吃一份'
  assert.ok(query.length > 100 && query.length < 360)
  const response = await POST(new Request('https://example.invalid/api/food-preview', {
    method: 'POST', body: JSON.stringify({ query }),
  }))
  assert.equal(response.status, 200)
  const { results } = await response.json()
  const preview = results[0]?.portions[0]
  assert.ok(preview)
  assert.equal(preview.query, query)
  assert.match(preview.label, /取 1／4 份/)
  assert.equal(preview.calories, searchFoodMenu(query, 1)[0]!.calories)
  assert.ok(Math.abs(preview.calories * 4 - searchFoodMenu(whole, 1)[0]!.calories) <= 2)
})

test('a panel or a powder weight needs a real product before showing a food result', async () => {
  for (const query of ['蛋白質28克', '一份蛋白質28克', '脂肪15克', 'protein 28 g', '每份蛋白質28克、碳水4克、脂肪3克', '乳清蛋白粉28克', '一匙乳清']) {
    const response = await POST(new Request('https://example.invalid/api/food-preview', {
      method: 'POST', body: JSON.stringify({ query }),
    }))
    const result = await response.json()
    assert.deepEqual(result.results, [], query)
    assert.match(result.clarification, /營養標示|蛋白粉/, query)
    assert.deepEqual(searchFoodMenu(query), [], query)
  }
  for (const query of ['蛋白 28g', '雞蛋清28克']) {
    const result = searchPublicFoods(query)
    assert.deepEqual(result.map(item => item.portions[item.initialIndex]?.calories), [14, 17])
    assert.match(result[0].name, /生雞蛋白/)
    assert.match(result[1].name, /水煮雞蛋白/)
    for (const item of result) {
      const portion = item.portions[item.initialIndex]
      assert.equal(searchFoodMenu(portion.query, 1)[0]?.id, item.id)
    }
  }
  assert.equal(searchPublicFoods('無糖豆漿300ml')[0]?.name, '無糖豆漿')
})
