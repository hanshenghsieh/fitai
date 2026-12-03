import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { buildPhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import { buildFoodLogFromManualPhotoCorrection, manualPhotoCorrectionReady, type ManualPhotoCorrectionResult } from '@/lib/nutrition/photo-manual-correction'

test('correct a photo using assumed test-label values, preserving unknown nutrients and the original photo', async t => {
  const dom = new JSDOM('<main></main>', { url: 'https://fixture.invalid' })
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key))
  }
  const { createRoot } = await import('react-dom/client')
  const { default: Sheet } = await import('./ManualPhotoCorrectionSheet')
  const { document } = dom.window
  const root = createRoot(document.querySelector('main')!)
  let closed = 0
  const commits: ManualPhotoCorrectionResult[] = []
  const render = (name: string, manualOnly = false, saving = false) => act(async () => root.render(
    <Sheet key={name} open initialLabel={name} visualParse={buildPhotoVisualParse('白飯')} originalCandidates={['白飯']}
      manualOnly={manualOnly} saveLabel={manualOnly ? '更新這筆紀錄' : undefined} saving={saving}
      onCommit={r => commits.push(r)} onClose={() => { closed++ }} />
  ))
  const button = (name: string) => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === name)
  const click = (name: string) => act(async () => { const el = button(name); assert.ok(el, name); el.click() })
  const field = (name: string) => [...document.querySelectorAll('label')].find(e => e.querySelector('span')?.textContent === name)?.querySelector('input')
  const change = (name: string, value: string) => act(async () => {
    const el = field(name)
    assert.ok(el, name)
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  try {
    await render('白飯')
    await change('餐點名稱', '藍莓奶酪')
    await click('手動輸入營養')
    assert.ok(field('熱量'), 'show label fields on first click')
    assert.equal(button('加入今日紀錄')?.disabled, true)
    // Synthetic values serve as a package label, not as a nutritional reference for this dish.
    for (const [label, value] of [['熱量','142.5'],['蛋白質','4'],['脂肪','2.5'],['碳水','13'],['糖','0'],['纖維','0.5'],['鈉','73'],['份量說明','測試包裝一杯']]) await change(label, value)
    await change('鈉','-4')
    assert.equal(button('加入今日紀錄')?.disabled, true, 'one invalid amount must block the otherwise-filled form')
    assert.equal(field('鈉')?.getAttribute('aria-invalid'), 'true')
    await change('鈉','73')
    await change('餐點名稱',' ')
    assert.equal(button('加入今日紀錄')?.disabled, true)
    await change('餐點名稱','藍莓奶酪')
    await click('加入今日紀錄')
    assert.equal(commits.length, 1)
    const log = buildFoodLogFromManualPhotoCorrection(commits[0], { id: 'fixture-blueberry', logged_at: '2026-12-01T03:00:00Z', photo_data_url: 'fixture-photo', slot: 'meal2' })
    assert.deepEqual([log.name,log.calories,log.protein_g,log.fat_g,log.carbs_g,log.fiber_g,log.sugar_g,log.sodium_mg], ['藍莓奶酪',142.5,4,2.5,13,0.5,0,73])
    assert.equal(log.user_nutrition_meta?.portion,'測試包裝一杯')
    assert.equal(log.user_nutrition_meta?.sugar_g,0)
    assert.equal(log.photo_ai_meta?.photo_ai_detected_label, '白飯')
    assert.equal(log.photo_correction_meta?.user_corrected_category, 'dessert')
    await render('高榮藍莓奶酪', true)
    const category = document.querySelector('select')!
    assert.equal(category.value, 'dessert', 'retain the original photo separately from a previously corrected name')
    await act(async () => { category.value = 'convenience_item'; category.dispatchEvent(new dom.window.Event('change',{bubbles:true})) })
    await change('餐點名稱','高榮藍莓奶酪一杯')
    assert.equal(category.value, 'convenience_item', 'keep the category the person explicitly selected')
    assert.equal(log.photo_data_url, 'fixture-photo')

    await render('翡翠豆腐', true)
    assert.ok(!button('搜尋可信資料') && !button('先保存照片'))
    assert.equal(button('更新這筆紀錄')?.disabled,true)
    await change('餐點名稱', '白飯加水煮蛋')
    assert.equal(button('更新這筆紀錄')?.disabled,true,'never fill manual-only values from a recipe')
    await change('餐點名稱', '包裝翡翠豆腐')
    await change('鈉','0')
    await render('翡翠豆腐', true, true)
    assert.equal(button('儲存中…')?.disabled,true)
    await click('稍後再說')
    await act(async () => dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})))
    assert.equal(closed,0)
    await click('儲存中…')
    assert.equal(commits.length,1)
    await render('翡翠豆腐', true)
    await click('更新這筆紀錄')
    const partial = buildFoodLogFromManualPhotoCorrection(commits[1],{id:'fixture-packaged-tofu'})
    assert.deepEqual([partial.name,partial.calories,partial.sodium_mg,partial.sugar_g,partial.user_nutrition_meta?.partial],
      ['包裝翡翠豆腐',null,0,undefined,true])
    const result = commits[1]
    assert.ok(result.mode === 'user_entered')
    for (const bad of [-1, NaN, Infinity]) {
      const invalid: ManualPhotoCorrectionResult = {...result, nutrition:{...result.nutrition, sugar_g:bad}}
      assert.equal(manualPhotoCorrectionReady(invalid),false)
      assert.throws(() => buildFoodLogFromManualPhotoCorrection(invalid,{id:'invalid'}))
    }
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
