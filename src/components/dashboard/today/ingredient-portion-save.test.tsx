import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import type { HomeCookedMealDraft } from '@/lib/nutrition/home-cooked'
import type { ManualNutritionInput } from '@/lib/nutrition/unknown-food-flow'

test('meal editor preserves untouched nutrition, recalculates portion edits and respects explicit manual nutrition', async t => {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' })
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key))
  }
  const { createRoot } = await import('react-dom/client')
  const { default: Sheet } = await import('./IngredientPortionSheet')
  const { calculateHomeCookedMeal } = await import('@/lib/nutrition/home-cooked')
  const root = createRoot(dom.window.document.querySelector('main')!)
  const body = dom.window.document.body
  let closed = 0
  const food: HomeCookedMealDraft[] = []
  const manual: ManualNutritionInput[] = []
  const initial = { calories: 250, protein_g: 15.5, carbs_g: 28, fat_g: 8.5 }
  const label = '白飯＋雞胸肉＋青花菜'
  const render = async (key: string) => act(async () => root.render(<Sheet key={key} open mealLabel={label}
    onClose={() => { closed++ }} onSave={d => food.push(d)} onManualSave={m => manual.push(m)} initialManual={initial} />))
  const click = async (label: string) => {
    const button = [...body.querySelectorAll('button')].find(b => b.textContent.trim() === label)
    assert.ok(button && !button.disabled, label)
    await act(async () => button.click())
  }
  const edit = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  try {
    await render('untouched')
    await click('儲存並計入今日')
    assert.equal(closed, 1)
    assert.deepEqual([food.length, manual.length], [0, 0])
    await render('weight')
    await click('進階：食材克數')
    await edit(body.querySelector('input[type=number]')!, '140')
    await click('吃一半')
    await click('儲存並計入今日')
    assert.deepEqual(food[0].ingredients.map(i => i.amount), [70, 50, 40])
    const total = calculateHomeCookedMeal(food[0])!
    assert.notEqual(total.calories, initial.calories)
    assert.equal(manual.length, 0)
    await click('進階：手動修正營養素')
    const calories = [...body.querySelectorAll('label')].find(l => l.textContent.includes('熱量'))!.querySelector('input')!
    assert.equal(calories.value, String(total.calories))
    await edit(calories, '333')
    await click('儲存並計入今日')
    assert.equal(manual[0].calories, 333)
    assert.equal(manual[0].protein_g, total.protein_g)
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
