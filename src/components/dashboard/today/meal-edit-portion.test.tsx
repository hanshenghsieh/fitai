import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { applyManualNutritionToLog, type ManualNutritionInput } from '@/lib/nutrition/unknown-food-flow'
import type { FoodLogEntry } from '@/lib/banks/types'
import type { FoodRecordDraft } from '@/lib/nutrition/p0-common-foods/types'

const weighedRice: FoodLogEntry = {
  id: 'isolated-photo-54g', name: '白飯', source: 'photo', logged_at: '2026-12-02T04:00:00Z',
  user_declared: true, calories: 70, protein_g: 1.4, carbs_g: 15.2, fat_g: 0.2,
}

test('editing a logged individual food keeps the original nutrition and accepts only valid portion changes', async t => {
  const dom = new JSDOM('<main></main>', { url: 'https://fixture.invalid/' })
  const restore: (() => void)[] = []
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restore.push(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key))
  }
  const { createRoot } = await import('react-dom/client')
  const { default: MealEditSheet } = await import('./MealEditSheet')
  const { vegetablePortionPreview } = await import('@/lib/nutrition/photo-vegetable-portion')
  const { calculateFoodRecordNutrition } = await import('@/lib/nutrition/p0-common-foods/calculate')
  const root = createRoot(dom.window.document.querySelector('main')!)
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restore.forEach(fn => fn()) })
  const body = dom.window.document.body
  const saved: { draft: FoodRecordDraft; kcal: number }[] = []
  const manual: ManualNutritionInput[] = []
  let closed = 0
  const render = (key: string, entry = weighedRice) => act(async () => root.render(<MealEditSheet key={key} open log={entry}
    onClose={() => { closed++ }} onHomeCookedSave={() => assert.fail('unexpected recipe')}
    onManualSave={(_id, input) => manual.push(input)}
    onFoodRecordSave={(_id, item, draft) => saved.push({ draft, kcal: calculateFoodRecordNutrition(item, draft).calories })} />))
  const button = (name: string) => {
    const found = [...body.querySelectorAll('button')].find(b => b.textContent.trim() === name)
    assert.ok(found, `missing ${name}`)
    return found
  }
  const click = (name: string) => act(async () => button(name).click())
  const edit = async (input: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await render('original')
  await click('儲存修正')
  assert.equal(saved.length, 0, `untouched rice was overwritten: ${JSON.stringify(saved)}`)
  assert.equal(closed, 1)
  assert.match(body.textContent!, /目前紀錄 70 kcal/)
  await render('explicit-portion')
  await click('自訂')
  const amount = body.querySelector<HTMLInputElement>('input[type=number]')!
  assert.ok(amount)
  for (const value of ['', '0', '-5']) {
    await edit(amount, value)
    assert.equal(button('儲存修正').disabled, true, `invalid amount '${value}' must block save`)
    assert.doesNotMatch(body.textContent!, /估算約 \d+ kcal/)
  }
  await edit(amount, '75')
  assert.equal(button('儲存修正').disabled, false)
  assert.match(body.textContent!, /估算約 98 kcal/)
  await edit(amount, '')
  assert.equal(button('儲存修正').disabled, true)
  await edit(amount, '54')
  await click('儲存修正')
  assert.equal(saved.length, 1)
  assert.equal(saved[0].draft.amount, 54)
  assert.equal(saved[0].kcal, 70)

  await render('saved-portion-with-custom-name', {
    ...weighedRice, display_label: '午餐剩下的半小碟', food_record_meta: saved[0].draft,
  })
  assert.equal(body.querySelector<HTMLInputElement>('input[type=number]')?.value, '54')
  assert.match(body.textContent!, /目前紀錄 70 kcal/)

  const photoWithSavedWeight: FoodLogEntry = { ...weighedRice, nutrition_accuracy_meta: {
    accuracy_level: 'B', source_type: 'photo', user_confirmed: true, candidate_label: '白飯',
    portion_adjustments: { portion_size: 'measured', estimated_weight_g: 150, consumed_weight_g: 54 },
  } }
  await render('photo-with-saved-weight', photoWithSavedWeight)
  const measured = body.querySelector<HTMLInputElement>('input[type=number]')!
  assert.equal(measured.value, '54')
  await edit(measured, '55.5')
  await click('儲存修正')
  assert.equal(saved.at(-1)?.draft.amount, 55.5)
  assert.equal(saved.at(-1)?.kcal, 72)

  await render('just-one-nutrient')
  await click('進階：手動修正營養素')
  const calories = [...body.querySelectorAll('label')].find(l => l.textContent.includes('熱量'))!.querySelector('input')!
  assert.equal(calories.value, '70')
  await edit(calories, '-5')
  assert.equal(button('儲存修正').disabled, true)
  await edit(calories, '73')
  await click('儲存修正')
  assert.equal(manual.length, 1)
  const adjusted = applyManualNutritionToLog(weighedRice, manual[0])
  assert.equal(adjusted.calories, 73)
  assert.equal(adjusted.protein_g, 1.4)
  assert.equal(adjusted.carbs_g, 15.2)
  assert.equal(adjusted.fat_g, 0.2)
  assert.equal(adjusted.food_record_meta, undefined, 'editing a single nutrient must not invent a portion')
  const relabeled = applyManualNutritionToLog(photoWithSavedWeight, manual[0])
  await render('photo-after-one-nutrient-was-corrected', relabeled)
  assert.equal(body.querySelector<HTMLInputElement>('input[type=number]')?.value, '54', 'correcting calories must keep the measured weight')
  const withSodium = { ...weighedRice, sodium_mg: 182, fiber_g: 3, sugar_g: 2 }
  const vegetable = vegetablePortionPreview({ vegetable: '青江菜', basis: 'raw', grams: '179.51', oil: 'weighed', oilId: 'oi001', oilGrams: '4.49' })
  assert.ok('candidate' in vegetable)
  await render('recipe-with-a-simplified-name', { ...weighedRice, name: '青江菜', calories: 63, home_cooked_meta: vegetable.candidate.home_cooked_meta })
  await click('進階：食材克數')
  const weights = [...body.querySelectorAll<HTMLInputElement>('input[type=number]')].map(input => input.value)
  assert.deepEqual(weights, ['179.51', '4.49'])
  await click('進階：手動修正營養素')
  const recipeMacros = [...body.querySelectorAll('label input')]
  await edit(recipeMacros[0] as HTMLInputElement, '-1')
  assert.equal(button('儲存修正').disabled, true, 'one invalid nutrient must not clear it while saving the other values')
  await edit(recipeMacros[0] as HTMLInputElement, '0')
  assert.equal(button('儲存修正').disabled, false)
  for (const input of recipeMacros) await edit(input as HTMLInputElement, '')
  assert.equal(button('儲存修正').disabled, true, 'empty manual input must not silently fall back to recalculated ingredients')
  const micronutrients = applyManualNutritionToLog(withSodium, { ...manual[0], sodium_mg: 0, fiber_g: 4, sugar_g: null })
  assert.deepEqual([micronutrients.sodium_mg, micronutrients.fiber_g, micronutrients.sugar_g], [0, 4, undefined])
  await render('large-calorie-only-correction', {
    ...weighedRice, name: '麵包', source: 'search', calories: 554, protein_g: 20, carbs_g: 78, fat_g: 18,
  })
  await click('進階：手動修正營養素')
  const inputFor = (label: string) => [...body.querySelectorAll('label')].find(l => l.textContent.includes(label))!.querySelector('input')!
  await edit(inputFor('熱量'), '100')
  assert.equal(button('儲存修正').disabled, true)
  assert.equal(inputFor('蛋白質').value, '20', 'never invent replacement macros')
  assert.match(body.textContent!, /一併核對/)
  await edit(inputFor('蛋白質'), '5')
  await edit(inputFor('碳水'), '11')
  await edit(inputFor('脂肪'), '4')
  assert.equal(button('儲存修正').disabled, false)
  await click('儲存修正')
  assert.equal(manual.at(-1)?.calories, 100)
  assert.equal(manual.at(-1)?.protein_g, 5)

})
