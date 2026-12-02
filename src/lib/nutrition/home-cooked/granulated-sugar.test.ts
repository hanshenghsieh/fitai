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
