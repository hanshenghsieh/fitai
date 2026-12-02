import assert from 'node:assert/strict'
import { test } from 'node:test'
import { searchPublicFoods } from '../../public-food-search'
import { searchFoodMenu } from '../../food-search'
import { ingredientPreparationChoices } from '../ingredient-preparation-choices'
import { previewPhotoIngredients } from '../photo-ingredient-correction'
import { createPhotoV2State } from '../search-v2/photo-pipeline'
import { auditedKitchenPhotoOutcome } from '../search-v2/photo-kitchen-reference'
import { measuredRecipeForQuery } from './measured-recipe'
import { getWholeFoodById } from './whole-food-registry'

const samples = [
  { name: '生扁桃仁', id: 'ns001', fdc: 170567, markers: [579, 21.2, 21.6, 49.9, 12.5, 1] },
  { name: '無鹽乾烤杏仁', id: 'usda-almond-dry-roasted', fdc: 170158, markers: [598, 21, 21, 52.5, 10.9, 3] },
  { name: '煎培根', id: 'usda-bacon-pan-fried', fdc: 168322, markers: [468, 33.9, 1.7, 35.1, 0, 1680] },
  { name: '生培根', id: 'usda-bacon-uncooked', fdc: 168277, markers: [393, 13.7, 0, 37.1, 0, 751] },
]

test('USDA preparation-specific samples scale typed, recognized and corrected portions from the same record', () => {
  for (const { name, id, fdc, markers } of samples) {
    const row = getWholeFoodById(id)!
    assert.deepEqual([row.calories_per_100, row.protein_g_per_100, row.carbs_g_per_100, row.fat_g_per_100,
      row.fiber_g_per_100, row.sodium_mg_per_100], markers)
    for (const grams of [24, 27, 53]) {
      const label = name + ' ' + grams + 'g'
      const kcal = Math.round(markers[0]! * grams / 100)
      const typed = searchFoodMenu(label, 1)[0]
      assert.equal(typed?.calories, kcal, label)
      const selected = createPhotoV2State(label).outcome.official_record
      const corrected = previewPhotoIngredients(name, grams)
      assert.ok('candidate' in corrected, label)
      for (const candidate of [selected, corrected.candidate]) {
        assert.equal(candidate?.id, 'wholefood-' + id, label)
        assert.equal(candidate.nutrition_source_url, 'https://fdc.nal.usda.gov/food-details/' + fdc + '/nutrients')
        assert.equal(candidate.macros.calories, kcal, label)
        assert.equal(candidate.macros.sodium, Math.round(markers[5]! * grams / 100), label)
      }
    }
  }
})

test('ambiguous names preserve entered grams and offer distinct USDA preparations', () => {
  for (const [label, kcal] of [['扁桃仁（杏仁）27g', [156, 161]], ['豬培根片 24g', [94, 112]]] as const) {
    const outcome = createPhotoV2State(label).outcome
    assert.equal(outcome.official_record, undefined, label)
    assert.deepEqual(outcome.candidates.map(hit => hit.macros.calories), kcal, label)
    const website = searchPublicFoods(label)
    assert.deepEqual(website.map(hit => hit.portions[hit.initialIndex].calories), kcal)
    assert.ok(website.every(hit => hit.sourceUrl?.startsWith('https://fdc.nal.usda.gov/food-details/')))
    const buttons = ingredientPreparationChoices(label)
    assert.equal(buttons.length, 2)
    assert.ok('hint' in previewPhotoIngredients(label))
    assert.deepEqual(buttons.map(choice => {
      const corrected = previewPhotoIngredients(choice)
      assert.ok('candidate' in corrected, choice)
      return corrected.candidate.macros.calories
    }), kcal)
  }
})

test('brands, other methods, seasoned items, mixed nuts and composed dishes cannot receive the plain sample', () => {
  for (const name of ['生杏仁', '無鹽乾烤杏仁', '煎培根', '生培根', '白飯']) {
    assert.equal(createPhotoV2State(name + ' 24g', { store: '全家' }).outcome.official_record, undefined, name)
  }
  for (const name of ['鹽焗杏仁', '蜂蜜杏仁', '藍鑽生杏仁', '好市多煎培根', '南杏', '北杏',
    '綜合堅果（杏仁）', '杏仁奶', '杏仁粉', '低鈉煎培根', '火雞煎培根', '烤培根', '煎培根炒飯', '培根包蘆筍']) {
    const query = name + ' 46g'
    assert.deepEqual(ingredientPreparationChoices(query), [], name)
    assert.equal(auditedKitchenPhotoOutcome(query), undefined, name)
    const photo = createPhotoV2State(query).outcome.official_record
    const corrected = previewPhotoIngredients(query)
    const targets = [photo, 'candidate' in corrected ? corrected.candidate : undefined]
    assert.ok(targets.every(hit => !samples.some(sample => hit?.nutrition_source_url?.includes('/' + sample.fdc + '/'))), name)
  }
})


test('weighed cooked bacon can be added to a shared recipe without counting discarded fat', () => {
  for (const [label, calories] of [
    ['煎培根 24g＋生杏仁 27g，我吃一半', 134],
    ['煎培根 24g＋熟白飯 187g＋橄欖油 4g，分 2 份', 195],
    ['煎培根 24g＋熟白飯 187g＋無油，分 2 份', 178],
  ] as const) {
    const recipe = measuredRecipeForQuery(label)?.recipe
    assert.ok(recipe, label)
    assert.equal(recipe.macros.calories, calories, label)
    assert.match(recipe.detail, /煎出後瀝棄的油不計/u)
    assert.match(recipe.detail, /USDA 10862/)
    const publicResult = searchPublicFoods(label)[0]
    assert.equal(publicResult?.portions[publicResult.initialIndex].calories, calories)
    const corrected = previewPhotoIngredients(label)
    assert.ok('candidate' in corrected, label)
    assert.equal(corrected.candidate.macros.calories, calories)
  }
  for (const label of ['蜜汁煎培根 24g＋白飯 187g', '煎培根炒飯 24g＋熟白飯 187g', '煎培根 2片＋白飯 187g']) {
    assert.equal(measuredRecipeForQuery(label)?.recipe, undefined, label)
  }
})
