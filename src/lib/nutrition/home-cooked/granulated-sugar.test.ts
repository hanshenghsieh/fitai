import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchFoodMenu } from '../../food-search'
import { searchPublicFoods } from '../../public-food-search'
import { previewPhotoIngredients } from '../photo-ingredient-correction'
import { getWholeFoodById } from './whole-food-registry'
import { measuredRecipeForQuery } from './measured-recipe'

test('weighed white granulated sugar is distinguished from a nutrient label and other sweeteners', () => {
  const source = getWholeFoodById('usda-white-granulated-sugar')!
  assert.equal(source.source_url, 'https://fdc.nal.usda.gov/food-details/169655/nutrients')
  assert.deepEqual([source.calories_per_100, source.carbs_g_per_100, source.sugar_g_per_100, source.sodium_mg_per_100],
    [387, 99.98, 99.8, 1])
  for (const query of ['白砂糖15g', '砂糖 15 公克', '15g白砂糖', '細砂糖15克']) {
    const result = searchPublicFoods(query)[0]!
    assert.equal(result.sourceUrl, source.source_url, query)
    assert.equal(result.portions[result.initialIndex].calories, 58, query)
    assert.equal(searchFoodMenu(query)[0]?.calories, 58, query)
    const photo = previewPhotoIngredients(query)
    assert.ok('candidate' in photo)
    assert.equal(photo.candidate.macros.calories, 58, query)
    assert.equal(photo.candidate.nutrition_source_url, source.source_url, query)
  }
  const half = '清水350ml＋白砂糖15g，全鍋分成兩份，我吃一份'
  assert.equal(searchPublicFoods(half)[0]?.portions[0].calories, 29)
  assert.equal(measuredRecipeForQuery(half)?.recipe?.macros.carbs_g, 7.5)
  assert.equal(measuredRecipeForQuery('清水350ml＋蜂蜜15g')?.recipe?.macros.calories, 46)
  for (const query of ['糖15g','每份糖15g','營養標示每份糖15g','無糖15g','糖粉15g','代糖15g','糖水15g',
    '濃度不詳的糖水15g','黑糖15g','每份白砂糖15g','白砂糖1匙']) {
    assert.deepEqual(searchPublicFoods(query), [], query)
    const correction = previewPhotoIngredients(query)
    assert.ok(!('candidate' in correction) || correction.candidate.id !== 'wholefood-' + source.id, query)
  }
})

test('a named tea base has its own sweetness before any separately weighed sugar is added', () => {
  for (const tea of ['紅茶', '綠茶', '烏龍茶', '麥茶']) {
    const standalone = tea + '300ml'
    const recipe = standalone + '＋白砂糖15g'
    for (const input of [standalone, recipe]) {
      assert.deepEqual(searchPublicFoods(input), [], input)
      assert.deepEqual(searchFoodMenu(input), [], input)
      const photo = previewPhotoIngredients(input)
      assert.ok('hint' in photo && /茶底是否已含糖/.test(photo.hint), input)
    }
    assert.match(measuredRecipeForQuery(recipe)?.clarification ?? '', /無糖.*300ml/)
    for (const label of ['無糖' + tea, '自泡未加糖' + tea, '自泡' + tea + '（未加糖）']) {
      const input = label + '300ml＋白砂糖15g'
      assert.equal(searchPublicFoods(input)[0]?.portions[0].calories, 58, input)
      assert.equal(searchFoodMenu(input)[0]?.calories, 58, input)
      const photo = previewPhotoIngredients(input)
      assert.ok('candidate' in photo && photo.candidate.macros.calories === 58, input)
    }
  }
  for (const q of ['紅茶微糖300ml', '含糖綠茶300ml', '半糖烏龍茶300ml', '紅茶全糖300ml']) {
    const result = previewPhotoIngredients(q)
    assert.ok('hint' in result && /實際品牌.*加糖克數/.test(result.hint), q)
  }
  for (const label of ['義美無糖紅茶', '可不可 熟成紅茶', '阿薩姆紅茶', '紅茶拿鐵300ml']) {
    assert.ok(!searchPublicFoods(label).some(x => /^(?:無糖)?(?:紅茶|綠茶)$/.test(x.name)), label)
  }
  const black = searchPublicFoods('無糖紅茶300ml')[0]!
  assert.equal(black.sourceUrl, 'https://data.gov.tw/dataset/8543')
  assert.match(black.detail, /O0700501/)
  assert.equal(black.portions[black.initialIndex].protein_g, 0.3)
  assert.equal(searchPublicFoods('摩斯燒肉珍珠堡')[0]?.portions[1]?.calories, 474.4)
})

test('only consumed tea leaves and matcha powder are counted as dry food', () => {
  const unclear = '茶葉5g、清水300ml、白砂糖15g'
  assert.deepEqual(searchPublicFoods(unclear), [])
  assert.match(measuredRecipeForQuery(unclear)?.clarification ?? '', /茶葉是否吃下.*無糖紅茶.*實際吃下的乾茶葉/)
  const discarded = previewPhotoIngredients('茶葉5g（泡後濾掉）、清水300ml、白砂糖15g')
  assert.ok('hint' in discarded && /茶葉已濾掉.*喝下的茶湯/.test(discarded.hint))
  for (const [input, calories] of [
    ['無糖紅茶300ml＋白砂糖15g', 58],
    ['實際吃下的乾茶葉5g＋清水300ml＋白砂糖15g', 73],
    ['抹茶粉5g＋清水300ml＋白砂糖15g', 76],
    ['實際吃下的乾茶葉5g', 15],
    ['抹茶粉5g', 18],
    ['茶葉蛋1顆', 75],
  ] as const) {
    const result = searchPublicFoods(input)[0]!
    assert.equal(result.portions[result.initialIndex].calories, calories, input)
    assert.equal(searchFoodMenu(input)[0]?.calories, calories, input)
    const photo = previewPhotoIngredients(input)
    assert.ok('candidate' in photo && photo.candidate.macros.calories === calories, input)
  }
  const matcha = getWholeFoodById('tfda-matcha-powder-o0901601')!
  assert.deepEqual([matcha.calories_per_100, matcha.protein_g_per_100, matcha.carbs_g_per_100, matcha.fat_g_per_100], [361,23.4,63,6.4])
  for (const q of ['含糖抹茶粉5g', '抹茶奶茶粉5g', '綠茶茶包1包', '抹茶拿鐵300ml']) {
    assert.ok(!searchPublicFoods(q).some(item => item.name === '抹茶粉'), q)
  }
})

test('the hospital melon soup keeps weighed rock sugar, melon and dried goji independent', () => {
  const source = '白木耳30g、水300ml、冰糖15g、哈蜜瓜113g、枸杞少許'
  const original = measuredRecipeForQuery(source)
  assert.match(original?.clarification ?? '', /枸杞少許.*實際克數/)
  assert.doesNotMatch(original?.clarification ?? '', /冰糖|哈蜜瓜/)
  assert.deepEqual(searchPublicFoods(source), [])
  const fixed = source.replace('枸杞少許', '乾枸杞2g')
  const recipe = measuredRecipeForQuery(fixed)?.recipe
  assert.equal(recipe?.macros.calories, 112)
  assert.match(recipe?.detail ?? '', /白木耳（熟） 30g.*N0100201.*哈密瓜 113g.*E7210101/)
  const examples: [string, number][] = [[fixed,112], ['冰糖15g',58], ['15公克結晶冰糖',58],
    ['哈蜜瓜113g',38], ['哈密瓜113g',38], ['乾枸杞2g',7], ['枸杞子（乾）2g',7]]
  for (const [input, calories] of examples) {
    const result = searchPublicFoods(input)[0]!
    assert.equal(result.portions[result.initialIndex].calories, calories, input)
    assert.equal(searchFoodMenu(input)[0]?.calories, calories, input)
    const photo = previewPhotoIngredients(input)
    assert.ok('candidate' in photo && photo.candidate.macros.calories === calories, input)
  }
  assert.match(searchPublicFoods('哈蜜瓜113g')[0]!.detail, /品種未指定/)
  for (const q of ['新疆哈蜜瓜113g','紅肉哈密瓜113g','哈蜜瓜汁113g','冰糖糖漿15g',
    '某品牌冰糖15g','枸杞茶2g','泡發枸杞2g','鮮枸杞2g','枸杞少許','枸杞2g']) {
    assert.deepEqual(searchPublicFoods(q), [], q)
    assert.ok('hint' in previewPhotoIngredients(q), q)
  }
  for (const q of ['罕見食用菇42公克', '不明晶糖15g', '不明品名鈉15g']) {
    const missing = measuredRecipeForQuery('清水300ml＋' + q)?.clarification
    assert.match(missing ?? '', /已收到.*用量|已看到重量或容量/, q)
    assert.doesNotMatch(missing ?? '', /請補上.*用量/, q)
  }
  const panel = previewPhotoIngredients('每份糖15g')
  assert.ok('hint' in panel && /營養標示/.test(panel.hint))
})

test('sesame oil uses the original spoon when the bottle confirms a single oil and requests the panel for a blend', async () => {
  const { POST } = await import('../../../app/api/food-preview/route')
  const { ingredientPreparationChoices } = await import('../ingredient-preparation-choices')
  const publicQuery = async (query: string) => (await POST(new Request('https://example.test/api/food-preview',
    { method: 'POST', body: JSON.stringify({ query }) }))).json()
  for (const input of ['香油1茶匙', '芝麻香油1茶匙']) {
    const review = await publicQuery(input)
    assert.deepEqual(review.results, [])
    assert.match(review.clarification, /瓶身成分.*只.*芝麻油.*調和油/)
    assert.deepEqual(review.choices, [{ name: '純芝麻油 1茶匙', query: '純芝麻油 1茶匙' }])
    assert.deepEqual(ingredientPreparationChoices(input), ['純芝麻油 1茶匙'])
    const selected = (await publicQuery(review.choices[0].query)).results[0]
    assert.equal(selected.portions[selected.initialIndex].calories, 40)
    const photo = previewPhotoIngredients(input)
    assert.ok('hint' in photo && /1茶匙/.test(photo.hint))
  }
  for (const [q,kcal] of [['芝麻油5g',44],['純芝麻香油5g',44],['100%芝麻油1茶匙',40],
    ['炒菠菜100g＋純芝麻油1茶匙',63]] as const) {
    const hit = searchFoodMenu(q)[0]!
    assert.equal(hit.calories, kcal, q)
    const photo = previewPhotoIngredients(q)
    assert.ok('candidate' in photo && photo.candidate.macros.calories === kcal, q)
  }
  const blended = await publicQuery('調和芝麻香油5g')
  assert.deepEqual(blended.results, [])
  assert.equal(blended.choices, undefined)
  assert.match(blended.clarification, /調和油.*5g/)
  for (const input of ['麻辣油5g', '大丰芝麻香油1茶匙', '葵花油5g', '橄欖油1茶匙']) {
    assert.ok(!searchFoodMenu(input).some(hit => hit.p0FoodId === 'bb_p0_0620'), input)
  }
})
