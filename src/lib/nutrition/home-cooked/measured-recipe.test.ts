import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchFoodMenu } from '@/lib/food-search'
import { POST } from '@/app/api/food-preview/route'
import { deriveNutritionProvenanceFromHit } from '../ai-fallback-search-hit'
import { createPhotoV2State } from '../search-v2/photo-pipeline'
import { calculateHomeCookedMeal, isHomeCookedDraftComplete } from './portion-calculator'
import { buildPhotoEstimatedMealDraft } from './meal-quick-adjust'
import { measuredRecipeForQuery } from './measured-recipe'

for (const [query, calories] of [
  ['白飯150g＋水煮蛋2顆＋橄欖油5g', 394],
  ['白飯150g＋水煮蛋2顆＋橄欖油5g，分成2份', 197],
  ['白飯150g＋水煮蛋2顆＋橄欖油5g，整鍋分3份，我吃2份', 263],
  ['白飯150g＋水煮蛋2顆＋橄欖油5g，我只吃一半', 197],
  ['白飯200g，分成兩份', 130],
  ['白飯200g分成兩份', 130],
  ['白飯400g＋橄欖油10g，整鍋重500g，我吃125g', 152],
  ['白飯400g＋橄欖油10g，成品淨重0.5公斤，我吃125公克', 152],
  ['生白米半台斤＋熟雞胸肉2台兩，分成2份', 609],
  ['白飯半台斤加橄欖油5g，我吃一半', 217],
  ['白飯400g＋橄欖油10g，成品淨重1台斤，我吃4台兩', 152],
  ['白飯400g＋橄欖油10g，我吃了其中的四分之一', 152],
  ['白飯400g＋橄欖油10g，吃25%', 152],
  ['番茄炒蛋：番茄150g、雞蛋2顆、橄欖油5g', 216],
  ['雞蛋2顆加橄欖油5g', 187],
  ['煎蛋2顆＋橄欖油5g', 187],
  ['炒雞蛋2顆＋油3g', 170],
  ['荷包蛋2個＋無油', 143],
  ['生雞蛋100g＋油3g', 170],
  ['雞蛋2顆＋牛奶20ml＋油3g', 182],
  ['炒高麗菜150g＋橄欖油5g', 79],
  ['生雞蛋2顆＋番茄150g＋橄欖油5g', 216],
  ['全蛋液100g＋番茄150g＋橄欖油5g', 216],
  ['水煮蛋2顆＋番茄150g＋橄欖油5g', 228],
  ['炒高麗菜150g＋無油', 35],
  ['炒高麗菜150g＋油0g', 35],
  ['白飯100g、熟雞胸肉100g、橄欖油1茶匙', 335],
  ['白飯100g、熟雞胸肉100g、橄欖油1大匙', 414],
  ['生雞胸肉200g＋生番茄150g＋橄欖油5g，整鍋分成兩份', 155],
  ['雞蛋2顆＋辣椒醬5g', 159],
  ['熟白飯150g 雞蛋2顆', 350],
] as const) {
  test(`recipe public selection resolves to the same signed serving: ${query}`, async () => {
    const data = await (await POST(new Request('https://www.betterbit.app/api/food-preview', {
      method: 'POST', body: JSON.stringify({ query }),
    }))).json()
    assert.equal(data.results.length, 1)
    const preview = data.results[0]
    const portion = preview.portions[preview.initialIndex]
    const signed = searchFoodMenu(portion.query, 6)
    assert.equal(signed.length, 1)
    assert.equal(signed[0]!.id, preview.id)
    assert.equal(portion.calories, calories)
    assert.equal(signed[0]!.calories, calories)
    for (const macro of ['protein_g','carbs_g','fat_g'] as const) assert.equal(portion[macro], signed[0]![macro])
    assert.deepEqual(deriveNutritionProvenanceFromHit(signed[0]!), { nutrition_status: 'estimated', nutrition_confidence: 'B' })
  })
}

for (const query of ['白飯150g＋雞胸肉', '白飯150g＋神秘密醬10g', '炒高麗菜150g＋白飯150g',
  '白飯150g+雞蛋2顆，共0份', '白飯150g+雞蛋2顆，分2份我吃3份', '白飯150g＋橄欖油-5g',
  '炒蛋147g＋無油', '炒蛋147g＋油3g', '煎雞蛋147g＋油3g', '荷包蛋147g＋油3g',
  '番茄炒蛋147g＋牛奶20ml＋油3g', '炒蛋2份＋油3g', '炒高麗菜一盤', '板豆腐半盒', '煎鮭魚一片', '番茄炒蛋：番茄150g、雞蛋2顆', '帶殼蛤蜊300g＋白飯150g', '蘋果50公克＋豆漿240毫升']) {
  test(`missing quantities or unknown ingredients request clarification: ${query}`, async () => {
    assert.deepEqual(searchFoodMenu(query), [])
    const data = await (await POST(new Request('https://www.betterbit.app/api/food-preview', {
      method: 'POST', body: JSON.stringify({ query }),
    }))).json()
    assert.deepEqual(data.results, [])
    assert.match(data.clarification, /請|克/)
  })
}

test('household prefaces preserve stated raw weights and show the default state when omitted', () => {
  for (const prefix of ['自己煮的','自己做的','我煮的','我自己煮的','自煮：']) {
    const cooked = searchFoodMenu(`${prefix}雞胸肉150克和青花菜100克`)[0]!
    assert.equal(cooked.calories, 282)
    assert.match(cooked.sourceLabel!, /雞胸肉（熟去皮） 150克/)
    assert.match(cooked.sourceLabel!, /青花菜（生） 100克/)
    const raw = searchFoodMenu(`${prefix}生雞胸肉150克和青花菜100克`)[0]!
    assert.equal(raw.calories, 213)
    assert.match(raw.sourceLabel!, /雞胸肉（生去皮） 150克/)
  }
})

test('an ordinary single food with spaces keeps its existing portion picker', () => {
  for (const query of ['150g 白飯','熟白飯 150 克','雞胸肉 100g 熟重','摩斯熱狗堡 0.5份']) assert.equal(measuredRecipeForQuery(query), null)
})

test('an ingredient shown in the photo correction draft can supply oil without adding a stir-fry allowance', () => {
  const draft = buildPhotoEstimatedMealDraft('炒高麗菜150g＋橄欖油5g')
  const totals = calculateHomeCookedMeal(draft)!
  assert.equal(draft.meal_oil_level, 'none')
  assert.equal(totals.meal_oil_g, 0)
  assert.equal(totals.calories, 79)
  assert.equal(totals.calories, totals.items.reduce((sum, item) => sum + item.calories, 0))
  assert.ok(totals.items.some(item => item.name_zh === '橄欖油' && item.amount === 5))
})

test('distinguishes a family pot from one bowl and accounts for juices and whole eggs', () => {
  for (const query of ['好市多烤雞炊飯', '好市多烤雞炊飯1碗', '一鍋四人份炒飯', '蛤蜊湯一大碗', '一碗蛤蠣湯']) {
    assert.deepEqual(searchFoodMenu(query), [], query)
  }
  const chickenRice = '烤雞炊飯：乾白米300g＋熟雞胸肉150g＋'
  assert.match(measuredRecipeForQuery(chickenRice + '雞汁50g，分4份')?.clarification ?? '', /雞油/)
  assert.equal(searchFoodMenu(chickenRice + '水450ml，分4份')[0]?.calories, 336)
  assert.equal(searchFoodMenu('雞蛋炒飯：白飯200g＋生蛋2顆＋油5g，分2份')[0]?.calories, 224)
  assert.equal(searchFoodMenu('白米飯 1.1 倍水 100g')[0]?.calories, 183)
})

test('rejects impossible cooked serving ratios', () => {
  for (const ending of ['整鍋重0g，我吃125g', '成品重0.4kg，我吃500g', '我吃了120%', '我吃零分之一']) {
    const query = '白飯400g＋橄欖油10g，' + ending
    assert.ok(measuredRecipeForQuery(query)?.clarification, query)
    assert.deepEqual(searchFoodMenu(query), [], query)
  }
})

test('photo meal components never infer raw egg weight from a cooked dish and use the declared count when known', () => {
  for (const label of ['炒蛋147g＋油3g', '荷包蛋147g＋油3g']) {
    assert.equal(createPhotoV2State(label).outcome.official_record, undefined)
    const draft = buildPhotoEstimatedMealDraft(label)
    assert.equal(isHomeCookedDraftComplete(draft), false)
    assert.ok(draft.ingredients.some(item => item.food_id == null))
  }
  for (const [label, kcal] of [
    ['荷包蛋2顆＋油3g', 170], ['炒雞蛋2顆＋油3g', 170], ['生雞蛋100g＋油3g', 170],
    ['炒蛋2顆＋油0g', 143], ['炒蛋2顆＋無油', 143],
  ] as const) {
    assert.equal(createPhotoV2State(label).outcome.official_record?.macros.calories, kcal, label)
    assert.equal(measuredRecipeForQuery(label)?.recipe?.macros.calories, kcal, label)
    assert.equal(calculateHomeCookedMeal(buildPhotoEstimatedMealDraft(label))?.calories, kcal, label)
  }
})

test('a partially weighed recipe surfaces all outstanding questions in one pass', () => {
  const query = '白飯100g＋神秘密醬10g＋神秘粉5g＋雞蛋'
  const result = measuredRecipeForQuery(query)
  assert.equal(result?.recipe, undefined)
  const hint = result?.clarification ?? ''
  assert.match(hint, /已收到「神秘密醬10g」的用量/)
  assert.match(hint, /已收到「神秘粉5g」的用量/)
  assert.match(hint, /請補上「雞蛋」的用量/)
  assert.doesNotMatch(hint, /白飯100g/)
  assert.equal(hint.split('\n').length, 3)
})

test('a missing oil quantity is asked once even if more than one ingredient is fried', () => {
  const result = measuredRecipeForQuery('炒青菜：煎蛋1顆＋炒高麗菜100g＋未知粉料3g')
  assert.equal(result?.recipe, undefined)
  assert.equal(result?.clarification?.split('請補上烹調用油').length, 2)
  assert.match(result?.clarification ?? '', /未知粉料3g/)
})

test('water aliases and household measures keep the rice recipe and its eaten fraction across all entries', async () => {
  const { searchPublicFoods } = await import('@/lib/public-food-search')
  const { previewPhotoIngredients } = await import('../photo-ingredient-correction')
  const base = '生白米300g、去皮烤雞胸肉200g'
  for (const water of ['清水350ml','白開水350毫升','飲用水350cc','水0.35公升','溫開水0.35L','純水350mL',
    '清水半米杯','1杯白開水','飲用水一碗','清水2大匙','冷開水半瓶']) {
    const query = '好市多烤雞炊飯：' + base + '、' + water + '，全鍋分4份，我吃1份'
    const result = measuredRecipeForQuery(query)?.recipe
    assert.ok(result, water)
    assert.equal(result.macros.calories, 356)
    assert.deepEqual([result.macros.protein_g, result.macros.carbs_g, result.macros.fat_g], [20.8,60,2.3])
    const preview = searchPublicFoods(query)[0]
    assert.equal(preview?.portions[preview.initialIndex].calories, 356)
    assert.equal(searchFoodMenu(query)[0]?.calories, 356)
    const photo = previewPhotoIngredients(query)
    assert.ok('candidate' in photo)
    assert.equal(photo.candidate.macros.calories, 356)
    const plain = searchPublicFoods(water)[0]
    assert.equal(plain?.portions[plain.initialIndex].calories, 0, water)
  }
  const full = await POST(new Request('https://example.invalid/api/food-preview', {method:'POST',
    body:JSON.stringify({query:'好市多烤雞炊飯：' + base + '、清水350ml，全鍋分4份，我吃1份'})}))
  const envelope = await full.json()
  assert.equal(envelope.results[0].portions[0].calories,356)
  assert.equal(envelope.results[0].portions[0].label,'取 1／4 份')
  assert.equal(measuredRecipeForQuery(base + '、清水350ml')?.recipe?.macros.calories, 1425)
  for (const liquid of ['糖水350ml','含糖飲用水1杯','雞汁350ml','高湯0.35L','鹽水350ml','椰子水1碗','清水350ml加糖','清水-350ml']) {
    const query = base + '、' + liquid + '，全鍋分4份，我吃1份'
    assert.equal(measuredRecipeForQuery(query)?.recipe, undefined, liquid)
    assert.deepEqual(searchPublicFoods(query), [], liquid)
  }
})

test('a weighed rice recipe keeps its official sodium source alongside the other ingredients', async () => {
  for (const [size, kcal, sodium] of [[2, 195, 203], [4, 98, 101]]) {
    const query = '煎培根24g＋熟白飯187g＋橄欖油4g，分' + size + '份'
    const result = measuredRecipeForQuery(query)?.recipe
    assert.equal(result?.macros.calories, kcal)
    assert.equal(result.macros.sodium_mg, sodium)
    assert.match(result.detail, /白飯 187g \(USDA FDC 169757\)/)
    const response = await POST(new Request('http://localhost/api/food-preview', {
      method: 'POST', body: JSON.stringify({ query }),
    }))
    const { results } = await response.json()
    assert.equal(results[0].portions[results[0].initialIndex].sodium_mg, sodium)
  }
  const unsourced = measuredRecipeForQuery('熟白飯187g＋水300ml，分2份')?.recipe
  assert.equal(unsourced?.macros.sodium_mg, undefined)
  assert.match(unsourced?.detail ?? '', /部分食材缺鈉資料/)
})

test('a yogurt bowl retains each weight and asks about each ambiguous ingredient', async () => {
  const missing = '草莓30g＋無糖優格120g＋燕麥20g＋堅果碎3g'
  const prompt = measuredRecipeForQuery(missing)?.clarification ?? ''
  for (const term of ['低脂', '乾燕麥片', '堅果的種類']) assert.ok(prompt.includes(term))
  const { previewPhotoIngredients } = await import('../photo-ingredient-correction')
  const { searchPublicFoods } = await import('../../public-food-search')
  for (const [query, expected] of [
    ['無糖優格120g', [73, 76]], ['燕麥20g', [76, 14]],
  ] as const) {
    assert.deepEqual(searchPublicFoods(query).map(hit => hit.portions[hit.initialIndex].calories), expected)
    assert.ok('hint' in previewPhotoIngredients(query))
  }
  for (const [recipe, calories] of [
    ['草莓30g＋全脂原味無糖優格120g＋乾燕麥片20g＋生杏仁3g', 176],
    ['草莓30g＋低脂無糖優格120g＋清水煮燕麥粥20g＋生杏仁3g', 117],
  ] as const) {
    assert.equal(measuredRecipeForQuery(recipe)?.recipe?.macros.calories, calories)
    const photo = previewPhotoIngredients(recipe)
    assert.ok('candidate' in photo)
    assert.equal(photo.candidate.macros.calories, calories)
    assert.equal(searchPublicFoods(recipe)[0]?.portions[0]?.calories, calories)
  }
})

test('single market weights survive public preview and signed-in handoff', async () => {
  for (const [query, grams, kcal] of [
    ['生白米半台斤', 300, 1095], ['熟雞胸肉2台兩', 75, 124], ['熟白飯半市斤', 250, 325],
  ] as const) {
    const data = await (await POST(new Request('https://www.betterbit.app/api/food-preview', {
      method: 'POST', body: JSON.stringify({ query }),
    }))).json()
    const result = data.results[0]
    const portion = result.portions[result.initialIndex]
    assert.equal(portion.label, grams + ' g')
    assert.equal(portion.calories, kcal)
    assert.equal(searchFoodMenu(portion.query)[0]?.calories, kcal)
  }
})

test('ask when the market system, exact quantity, or edible weight is missing', async () => {
  for (const query of ['生白米半斤', '生白米2兩', '白飯1港斤', '白飯1/0台斤', '白米2至3台斤',
    '帶殼蛤蜊半台斤', '生白米半斤＋橄欖油5g']) {
    const data = await (await POST(new Request('https://www.betterbit.app/api/food-preview', {
      method: 'POST', body: JSON.stringify({ query }),
    }))).json()
    assert.equal(data.results.length, 0, query)
    assert.match(data.clarification, /請|克/, query)
  }
})

test('single-food photo corrections and recipes respect milk volume and a homemade hash brown’s actual ingredients', async () => {
  const { previewPhotoIngredients } = await import('../photo-ingredient-correction')
  const { searchPublicFoods } = await import('../../public-food-search')
  for (const [input, kcal] of [
    ['全脂鮮奶 240ml', 156], ['低脂鮮乳 240cc', 106], ['全脂牛奶 100g', 63],
    ['低脂牛乳 100g', 43], ['全脂鮮奶240ml＋砂糖25g', 252],
    ['生馬鈴薯100g＋橄欖油5g', 114], ['生馬鈴薯100g＋橄欖油5g，分2份', 57],
  ] as const) {
    const result = searchPublicFoods(input)[0]!
    assert.equal(result.portions[result.initialIndex].calories, kcal, input)
    assert.equal(searchFoodMenu(input)[0]?.calories, kcal, input)
    const photo = previewPhotoIngredients(input)
    assert.ok('candidate' in photo && photo.candidate.macros.calories === kcal, input)
  }
  for (const input of ['薯餅 50g', '刨絲薯餅50克＋雞蛋1顆']) {
    const photo = previewPhotoIngredients(input)
    assert.ok('hint' in photo && /50[g克].*品牌與商品.*去皮馬鈴薯.*用油/.test(photo.hint), input)
    assert.deepEqual(searchPublicFoods(input), [], input)
  }
  const brand = previewPhotoIngredients('全脂鮮奶茶240ml')
  assert.ok('hint' in brand)
  const recipe = measuredRecipeForQuery('吉利丁片5g＋全脂鮮奶240ml＋砂糖25g＋鮮奶油15g＋藍莓果醬10g')
  assert.match(recipe?.clarification ?? '', /吉利丁片5g/)
  assert.doesNotMatch(recipe?.clarification ?? '', /全脂鮮奶|砂糖/)
})

test('uses grams of liquid dairy cream and dry gelatin sheets without assigning a reference to whipped cream, jam, or soaked sheets', async () => {
  const { previewPhotoIngredients } = await import('../photo-ingredient-correction')
  const { searchPublicFoods } = await import('../../public-food-search')
  for (const [query, calories, sodium] of [
    ['動物性液態鮮奶油15g', 51, 4], ['未打發動物性鮮奶油100g', 340, 24],
    ['乾吉利丁片5g', 18, 24], ['吉利丁片（乾重）100g', 357, 480],
    ['有福乾吉利丁片5g', 17, 25],
    ['佑威藍莓果醬10g', 13, 0],
    ['乾吉利丁片5g＋全脂鮮奶240ml＋砂糖25g＋動物性液態鮮奶油15g', 321, 119],
    ['有福乾吉利丁片5g＋全脂鮮奶240ml＋砂糖25g＋動物性液態鮮奶油15g＋布蕾絲藍莓果醬10g', 334, 120],
  ] as const) {
    const pub = searchPublicFoods(query)[0]!
    const measured = pub.portions[pub.initialIndex]!
    assert.equal(measured.calories, calories, query)
    assert.equal(measured.sodium_mg, sodium, query)
    assert.equal(searchFoodMenu(measured.query)[0]?.calories, calories, query)
    const photo = previewPhotoIngredients(query)
    assert.ok('candidate' in photo && photo.candidate.macros.calories === calories && photo.candidate.macros.sodium === sodium, query)
  }
  for (const [query, expected] of [
    ['鮮奶油15g', /種類.*動物性液態鮮奶油/], ['打發鮮奶油15g', /包裝.*自己打發/],
    ['植物性鮮奶油15g', /包裝/], ['動物性液態鮮奶油15ml', /實際加入的克數/],
    ['吉利丁片5g', /泡水前/], ['泡軟吉利丁片10g', /泡水前/], ['乾吉利丁片2片', /每片重量/],
    ['低糖藍莓果醬10g', /品牌與營養標示/],
    ['其他品牌藍莓果醬10g', /品牌與營養標示/],
  ] as const) {
    assert.deepEqual(searchPublicFoods(query), [], query)
    const photo = previewPhotoIngredients(query)
    assert.ok('hint' in photo && expected.test(photo.hint), query)
  }
  const recipe = measuredRecipeForQuery('乾吉利丁片5g＋全脂鮮奶240ml＋砂糖25g＋動物性液態鮮奶油15g＋藍莓果醬10g')
  assert.match(recipe?.clarification ?? '', /藍莓果醬10g.*品牌與營養標示/)
  assert.doesNotMatch(recipe?.clarification ?? '', /吉利丁|鮮奶油|鮮奶240|砂糖/)
})
