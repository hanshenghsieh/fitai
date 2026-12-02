import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import type { ManualPhotoCorrectionResult } from '@/lib/nutrition/photo-manual-correction'

test('a corrected food, weight or brand cannot save an earlier search selection', async t => {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' })
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key))
  }
  const { createRoot } = await import('react-dom/client')
  const { default: Sheet } = await import('./ManualPhotoCorrectionSheet')
  const { buildPhotoVisualParse } = await import('@/lib/nutrition/photo-visual-parse')
  const root = createRoot(dom.window.document.querySelector('main')!)
  const body = dom.window.document.body
  const commits: ManualPhotoCorrectionResult[] = []
  const button = (text: string) => {
    const b = [...body.querySelectorAll('button')].find(el => el.textContent.includes(text))
    assert.ok(b, text)
    return b
  }
  const change = async (label: string, value: string) => {
    const input = [...body.querySelectorAll('label')].find(el => el.textContent.includes(label))?.querySelector('input')
    assert.ok(input, label)
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  try {
    await act(async () => root.render(<Sheet open initialLabel="米飯糰" visualParse={buildPhotoVisualParse('米飯糰')}
      originalCandidates={['飯糰']} onClose={() => {}} onCommit={result => commits.push(result)} />))
    await change('餐點名稱', '地瓜110克')
    assert.match(button('99 kcal').textContent, /地瓜（蒸）/)
    assert.doesNotMatch(body.textContent ?? '', /地瓜葉|冰心地瓜|380 kcal/)
    await change('餐點名稱', '豆腐122克')
    assert.match(body.textContent ?? '', /請選豆腐種類/)
    assert.doesNotMatch(body.textContent ?? '', /117 kcal|65 kcal/)
    await act(async () => button('板豆腐').click())
    assert.match(button('117 kcal').textContent, /板豆腐/)
    await change('餐點名稱', '豆腐122克')
    await act(async () => button('嫩豆腐').click())
    assert.match(button('65 kcal').textContent, /嫩豆腐/)
    assert.doesNotMatch(body.textContent ?? '', /拌麵|493 kcal/)
    await change('餐點名稱', '地瓜')
    assert.ok(button('冰心地瓜'), 'without measured weight the wider search is available')
    await change('餐點名稱', '糙米飯 112g')
    await act(async () => button('138 kcal').click())
    assert.equal(button('加入今日紀錄').disabled, false)
    await change('餐點名稱', '白飯 200g')
    assert.equal(button('加入今日紀錄').disabled, true, 'old 112 g selection must not be saveable')
    await act(async () => button('260 kcal').click())
    await act(async () => button('加入今日紀錄').click())
    assert.equal(commits.length, 1)
    assert.equal(commits[0].mode, 'verified')
    if (commits[0].mode === 'verified') {
      assert.equal(commits[0].candidate.macros.calories, 260)
      assert.equal(commits[0].label, '白飯 200g')
      assert.deepEqual(commits[0].photoAi.photo_ai_original_candidates, ['飯糰'])
    }
    await change('餐點名稱', '白飯150g＋水煮蛋2顆＋橄欖油5g，分成2份')
    await act(async () => button('197 kcal').click())
    await act(async () => button('加入今日紀錄').click())
    const { buildFoodLogFromManualPhotoCorrection } = await import('@/lib/nutrition/photo-manual-correction')
    const entry = buildFoodLogFromManualPhotoCorrection(commits[1]!, { id: 'recipe-draft' })
    assert.equal(entry.calories, 197)
    assert.equal(entry.match_type, 'measured_ingredient_recipe')
    assert.equal(entry.nutrition_status, 'estimated')
    assert.deepEqual(entry.photo_ai_meta?.photo_ai_original_candidates, ['飯糰'])
    await change('餐點名稱', '白飯150g＋神秘密醬10g')
    assert.equal(button('加入今日紀錄').disabled, true)
    assert.match(body.textContent ?? '', /已收到「神秘密醬10g」的用量/)
    await change('餐點名稱', '熱狗堡')
    await change('餐廳 / 品牌', '摩斯漢堡')
    const mos = button('摩斯')
    assert.match(mos.textContent, /熱狗堡/)
    await act(async () => mos.click())
    assert.equal(button('加入今日紀錄').disabled, false)
    await change('餐廳 / 品牌', '其他餐廳')
    assert.equal(button('加入今日紀錄').disabled, true)

    await change('餐廳 / 品牌', '')
    await change('餐點名稱', '熟玉米切段（帶芯）49g')
    await act(async () => button('填玉米粒淨重或扣除剩芯').click())
    const corn = body.querySelector('fieldset')!
    const select = [...corn.querySelectorAll('select')].find(el => [...el.options].some(o => o.value === '水煮甜玉米粒'))!
    await act(async () => { select.value = '水煮甜玉米粒'; select.dispatchEvent(new dom.window.Event('change', {bubbles:true})) })
    assert.equal((corn.querySelector('input') as HTMLInputElement).value, '49')
    assert.doesNotMatch(corn.textContent ?? '', /大卡/)
    await change('吃完剩下的芯和玉米粒', '19')
    assert.match(corn.textContent ?? '', /30g.*29 大卡/)
    await act(async () => button('用玉米粒淨重確認這餐').click())
    const corrected = commits.at(-1)!
    assert.equal(corrected.mode, 'verified')
    assert.equal(corrected.label, '水煮甜玉米粒 30g')
    assert.equal(corrected.candidate.macros.calories, 29)
    assert.match(corrected.candidate.nutrition_source_url ?? '', /169999/)
    assert.deepEqual(corrected.photoAi.photo_ai_original_candidates, ['飯糰'])

  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
