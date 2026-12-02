import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchFoodMenu } from '../../food-search'
import { searchPublicFoods } from '../../public-food-search'
import { previewPhotoIngredients } from '../photo-ingredient-correction'
import { getP0FoodByNormalizedLabel } from '../p0-common-foods/catalog'
import { kitchenPortionClarification } from '../p0-common-foods/portion-from-query'
import { createPhotoV2State } from '../search-v2/photo-pipeline'
import samples from './data/tfda-raw-produce.json'
import { tfdaRawProduce } from './tfda-raw-produce'
import { getWholeFoodById } from './whole-food-registry'

test('every registered TFDA sample retains all six original per-100 g markers at both food entry points', () => {
  assert.ok(tfdaRawProduce.length >= 200)
  assert.equal(new Set(tfdaRawProduce.map(food => food.id)).size, tfdaRawProduce.length)
  const originals = new Map(samples.rows.map(sample => [sample.id, sample]))
  for (const food of tfdaRawProduce) {
    const source = originals.get(food.food_id)!
    const { kcal, protein, carbs, fat, sodium, fiber } = source.per100g
    assert.deepEqual([food.calories_per_100, food.protein_g_per_100, food.carbs_g_per_100,
      food.fat_g_per_100, food.sodium_mg_per_100, food.fiber_g_per_100],
      [kcal, protein, carbs, fat, sodium, fiber], source.name)
    assert.equal(food.source_url, samples.source)
    assert.match(food.note!, new RegExp(source.id))
    const p0 = getP0FoodByNormalizedLabel('生' + source.name)!
    assert.deepEqual([p0.kcalBase, p0.proteinBase_g, p0.carbsBase_g, p0.fatBase_g, p0.sodiumBase_mg],
      [kcal, protein, carbs, fat, sodium], source.name)
    assert.equal(p0.referenceUrl, samples.source)
    const query = '生' + source.name + ' 137g'
    const expected = Math.round(kcal * 137 / 100)
    const typed = searchFoodMenu(query, 1)[0]
    assert.equal(typed?.calories, expected, query)
    const corrected = previewPhotoIngredients(query)
    assert.ok('candidate' in corrected, query)
    assert.equal(corrected.candidate.id, 'wholefood-' + food.id, query)
    assert.equal(corrected.candidate.macros.calories, expected, query)

    const ambiguous = createPhotoV2State(source.name + '100g').outcome
    assert.equal(ambiguous.action, 'pick_candidate', source.name)
    assert.equal(ambiguous.official_record, undefined, source.name)
    assert.equal(ambiguous.candidates[0]?.id, 'wholefood-' + food.id, source.name)
  }
})

test('weight, cooking state, fruit skin and other ingredients cannot be silently substituted', () => {
  for (const label of ['熟白蠔菇100g', '去皮白蠔菇100g', '糖漬青龍蘋果100g', '青龍蘋果（帶皮秤重）100g',
    '長茄子乾100g', '油炒長茄子100g', '生黃櫛瓜200ml', '生黃櫛瓜1顆', '生長茄子約98g',
    '炒長茄子100g＋油5g', '生白蠔菇100g＋未知配料15g']) {
    assert.ok('hint' in previewPhotoIngredients(label), label)
  }
  const raw = createPhotoV2State('生長茄子').outcome
  assert.equal(raw.action, 'pick_candidate')
  assert.equal(raw.candidates[0]?.portion_basis, 'reference')
  for (const [query, calories] of [['生長茄子100g', 25], ['生圓茄子100g', 21],
    ['熟茄子100g', 35], ['熟青江菜100g', 13], ['生青江菜100g', 13],
    ['生長茄子100g＋油3g', 52], ['熟茄子100g＋油3g', 62]] as const) {
    const found = previewPhotoIngredients(query)
    assert.ok('candidate' in found, query)
    assert.equal(found.candidate.macros.calories, calories, query)
  }
  for (const [query, id] of [['生菠菜', 'vg078'], ['生金針菇', 'vg092'], ['生青江菜', 'vg-bok-choy-raw']]) {
    const outcome = createPhotoV2State(query + '100g').outcome
    assert.equal(outcome.candidates[0]?.id, 'wholefood-' + id, query)
    assert.ok(getWholeFoodById(id))
  }
  for (const [name, id] of [['綠竹筍', 'bb_p0_0440'], ['芥藍菜', 'bb_p0_0404'], ['絲瓜', 'bb_p0_0416']]) {
    const item = getP0FoodByNormalizedLabel(name)
    assert.equal(item?.id, id)
    assert.equal(item?.referenceUrl, samples.source)
  }
})

test('specific existing sources remain available in text and photos, while superseded estimates retain their IDs', () => {
  for (const [query, sourceId, energy] of [
    ['生奇異果100g', 'fr004', 61], ['生草莓100g', 'fr011', 32],
    ['生柳橙100g', 'fr005', 47], ['生菠菜100g', 'vg078', 18],
    ['生青蒜100g', 'vg085', 33], ['生黃豆芽100g', 'so036', 47], ['生綠豆芽100g', 'so037', 24],
  ] as const) {
    assert.equal(searchFoodMenu(query, 1)[0]?.calories, energy, query)
    const corrected = previewPhotoIngredients(query)
    assert.ok('candidate' in corrected, query)
    assert.equal(corrected.candidate.id, 'wholefood-' + sourceId)
    assert.equal(corrected.candidate.macros.calories, energy)
  }
  assert.ok('hint' in previewPhotoIngredients('生豆芽100g'))
})

test('traceable edible parts cover either water bamboo spelling, lotus root and flesh-specific dragon fruit', () => {
  for (const [name, sample, calories] of [
    ['筊白筍', 'E1300101', 20], ['茭白筍', 'E1300101', 20], ['蓮藕', 'B0900101', 65],
    ['紅肉火龍果', 'D0700201', 50], ['紅肉紅龍果', 'D0700201', 50], ['白肉火龍果', 'D0700101', 51],
  ] as const) {
    const query = '生' + name + '100g'
    const result = searchFoodMenu(query, 1)[0]!
    assert.equal(result.calories, calories, query)
    assert.ok(result.sourceLabel?.includes(sample), query)
    const corrected = previewPhotoIngredients(query)
    assert.ok('candidate' in corrected)
    assert.equal(corrected.candidate.macros.calories, calories)
  }
  for (const q of ['龍鬚菜73g', '生龍鬚菜73g']) {
    assert.deepEqual(searchFoodMenu(q, 5), [])
    assert.match(kitchenPortionClarification(q) ?? '', /包裝.*隼人瓜苗或蘆筍/)
    assert.ok('hint' in previewPhotoIngredients(q))
  }
  for (const q of ['蓮藕粉100g', '帶殼筊白筍100g', '紅肉火龍果連皮100g']) {
    assert.ok('hint' in previewPhotoIngredients(q), q)
  }
})

test('water-soaked cooked lotus and packaged citric-acid slices require the correct preparation', () => {
  for (const query of ['熟蓮藕100g', '水煮蓮藕100g']) {
    const outcome = createPhotoV2State(query).outcome
    assert.equal(outcome.action, 'pick_candidate')
    assert.equal(outcome.official_record, undefined)
    assert.deepEqual(outcome.candidates.map(c => [c.id, c.macros.calories]), [
      ['wholefood-tfda-b0900201', 50], ['wholefood-tfda-b0900202', 73],
    ])
    assert.ok('hint' in previewPhotoIngredients(query))
    assert.match(kitchenPortionClarification(query) ?? '', /配料|包裝/)
  }
  for (const [food, id, kcal] of [
    ['去皮浸水熟蓮藕', 'B0900201', 50], ['水煮蓮藕切片（含檸檬酸）', 'B0900202', 73],
  ] as const) {
    const label = food + '100g'
    const result = searchFoodMenu(label, 1)[0]!
    const source = samples.cookedLotus.find(r => r.id === id)!
    assert.equal(result.calories, source.per100g.kcal)
    assert.equal(result.calories, kcal)
    assert.ok(result.sourceLabel?.includes(id))
    const photo = previewPhotoIngredients(label)
    assert.ok('candidate' in photo)
    assert.equal(photo.candidate.macros.calories, kcal)
  }
})


test('ambiguous market mushroom names offer the two documented raw samples, with a distinct selectable entry for each', () => {
  for (const label of ['生白精靈菇73g', '白玉菇73g', '美白菇73g']) {
    const publicChoices = searchPublicFoods(label)
    assert.deepEqual(publicChoices.map(item => item.portions[item.initialIndex]?.calories), [26, 23], label)
    for (const item of publicChoices) {
      const chosen = item.portions[item.initialIndex]!
      assert.equal(searchFoodMenu(chosen.query, 1)[0]?.id, item.id, chosen.query)
      assert.equal(searchPublicFoods(chosen.query).length, 1, chosen.query)
    }
    const photo = createPhotoV2State(label).outcome
    assert.equal(photo.official_record, undefined, label)
    assert.deepEqual(photo.candidates.map(item => [item.id, item.macros.calories]), [
      ['wholefood-tfda-raw-g0600101', 26], ['wholefood-vg094', 23],
    ])
    assert.ok('hint' in previewPhotoIngredients(label))
  }
  for (const label of ['生長型雪白菇100g', '生鴻喜菇白變種100g']) {
    const [item] = searchPublicFoods(label)
    const direct = previewPhotoIngredients(label)
    assert.ok(item && 'candidate' in direct)
    assert.equal(direct.candidate.macros.calories, item.portions[item.initialIndex]?.calories)
  }
  for (const label of ['白靈菇73g', '油炒白精靈菇73g', '熟白玉菇73g', '白精靈菇1袋']) {
    assert.deepEqual(searchPublicFoods(label), [], label)
    assert.ok('hint' in previewPhotoIngredients(label), label)
  }
  const cookedLotus = searchPublicFoods('熟蓮藕125g')
  assert.deepEqual(cookedLotus.map(item => item.portions[item.initialIndex]?.calories), [63, 91])
})

test('distinguishes USDA food samples and keeps unrelated products outside the olive and cheese choices', () => {
  for (const [name, grams, kcal, sodium, fdc] of [
    ['罐裝熟黑橄欖', 40, 46, 294, '169094'], ['原味全脂茅屋起司', 176, 172, 554, '172179'],
    ['2%低脂茅屋起司', 176, 143, 542, '172182'],
  ] as const) {
    const query = name + grams + 'g'
    const chosen = previewPhotoIngredients(query)
    assert.ok('candidate' in chosen, query)
    assert.deepEqual([chosen.candidate.macros.calories, chosen.candidate.macros.sodium], [kcal, sodium])
    assert.ok(chosen.candidate.nutrition_source_url?.includes(fdc))
    const pub = searchPublicFoods(query)[0]!
    assert.equal(pub.portions[pub.initialIndex].calories, kcal)
  }
  assert.deepEqual(searchPublicFoods('茅屋起司176g').map(r => r.portions[r.initialIndex].calories), [172, 143])
  assert.ok('hint' in previewPhotoIngredients('黑橄欖40g'))
  assert.ok('hint' in previewPhotoIngredients('茅屋起司176g'))
  for (const changed of ['黑橄欖披薩40g','黑橄欖油40g','茅屋起司蛋糕176g']) {
    assert.ok(searchPublicFoods(changed).every(row => !row.sourceUrl?.includes('fdc.nal.usda.gov')))
  }
})
