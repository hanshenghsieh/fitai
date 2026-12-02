import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PhotoIngredientCorrection from './PhotoIngredientCorrection'
import { searchPublicFoods } from '@/lib/public-food-search'
import { ingredientPreparationChoices } from '@/lib/nutrition/ingredient-preparation-choices'
import { photoAccuracyDisplayMacros } from '@/lib/nutrition/photo-log-accuracy'
import { previewPhotoIngredients } from '@/lib/nutrition/photo-ingredient-correction'
import { buildFoodLogFromManualPhotoCorrection, buildPhotoAiMeta } from '@/lib/nutrition/photo-manual-correction'
import { buildPhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import type { PhotoLogDraft } from './PhotoLogSheet'
import { createPhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import { photoAccuracyStateFromV2 } from '@/lib/nutrition/photo-log-accuracy'

test('a photo correction can use the person’s own weight only for one unquantified food', () => {
  for (const [input, grams, kcal] of [
    ['鳳梨', 47, 24], ['鳳梨 100g', 47, 50], ['水煮蛋 2 顆', undefined, 155],
    ['半碗白飯', undefined, 98], ['四季豆140克＋油3克', 300, 76], ['板豆腐120g＋油3g', undefined, 142],
  ] as const) {
    const result = previewPhotoIngredients(input, grams)
    assert.ok('candidate' in result, input)
    assert.equal(result.candidate.macros.calories, kcal, input)
  }
  for (const [input, grams] of [
    ['豆腐＋青菜', 200], ['蘋果50g＋豆漿240ml', undefined], ['水果沙拉含不明醬30g', undefined],
    ['蘋果（糖漬）100g', undefined], ['鳳梨', undefined], ['水煮蛋-2顆', undefined],
  ] as const) assert.ok('hint' in previewPhotoIngredients(input, grams), input)
})

test('a weighed single produce correction keeps its raw or cooked reference and actual grams', () => {
  for (const [label, measuredGrams, id, kcal] of [
    ['四季豆 34g', undefined, 'vg073', 11], ['生四季豆 34g', undefined, 'vg073', 11],
    ['熟四季豆 34g', undefined, 'so034', 12], ['敏豆（燙熟切段）34g', undefined, 'so034', 12],
    ['鳳梨（去皮切塊）47g', undefined, 'fr007', 24], ['哈密瓜', 52, 'fr041', 18],
  ] as const) {
    const result = previewPhotoIngredients(label, measuredGrams)
    assert.ok('candidate' in result, label)
    assert.equal(result.candidate.id, 'wholefood-' + id, label)
    assert.equal(result.candidate.macros.calories, kcal, label)
    assert.equal(result.candidate.nutrition_status, 'estimated')
  }
  for (const label of ['四季豆約34g', '四季豆34g（目測）', '鳳梨（蜂蜜）47g', '哈密瓜（優格）52g',
    '四季豆＋不明醬料', '四季豆1501g', '四季豆34g＋未知醬8g', '香蕉（帶皮秤重）150g']) {
    assert.ok('hint' in previewPhotoIngredients(label, 34), label)
  }
})

test('recalculate an unresolved photo and explicitly save the selected food with its original photo and AI history', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  const restore: Array<() => void> = []
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restore.push(() => { if (previous) Object.defineProperty(globalThis, key, previous); else Reflect.deleteProperty(globalThis, key) })
  }
  const uncertain = '淺色食材（種類待確認）'
  const image = 'data:image/jpeg;base64,cGhvdG8='
  const draft: PhotoLogDraft = { file: new File([], 'meal.jpg'), source: 'library', previewUrl: image, name: uncertain,
    calories: null, protein_g: null, loading: false, accuracy: photoAccuracyStateFromV2(createPhotoV2State(uncertain)) }
  const logs: ReturnType<typeof buildFoodLogFromManualPhotoCorrection>[] = []
  const { createRoot } = await import('react-dom/client')
  const { default: PhotoLogSheet } = await import('./PhotoLogSheet')
  const root = createRoot(dom.window.document.querySelector('#root')!)
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restore.forEach(fn => fn()) })
  await act(async () => root.render(<PhotoLogSheet open targetDate="2026-12-02" draft={draft} accuracyEnabled
    onClose={() => {}} onDraftChange={() => {}} onPickFile={() => {}} onSave={() => {}} onAccuracyChange={() => {}}
    onFoodCorrection={(query, candidate) => logs.push(buildFoodLogFromManualPhotoCorrection({
      mode: 'verified', label: query, candidate, category: 'unknown', photoAi: buildPhotoAiMeta(buildPhotoVisualParse(uncertain), []),
    }, {id:'photo-qa', slot:'meal2', photo_data_url:image}))} />))
  const button = (label: string) => {
    const target = [...dom.window.document.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
    assert.ok(target, label); return target
  }
  const input = dom.window.document.querySelector('input[placeholder^="例：板豆腐"]') as HTMLInputElement
  assert.ok(input)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, '鳳梨 47g')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await act(async () => button('依食材試算').click())
  assert.match(dom.window.document.body.textContent!, /24 大卡/)
  assert.equal(logs.length, 0)
  await act(async () => button('用這份食材記錄照片').click())
  assert.equal(logs.length, 1)
  assert.equal(logs[0]?.calories, 24)
  assert.equal(logs[0]?.photo_data_url, image)
  assert.equal(logs[0]?.nutrition_status, 'estimated')
  assert.equal(logs[0]?.photo_ai_meta?.photo_ai_detected_label, uncertain)
})

test('photo correction shows the reference before accepting a pizza and requires a fresh edible corn weight', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  const restore: Array<() => void> = []
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restore.push(() => { if (before) Object.defineProperty(globalThis, key, before); else Reflect.deleteProperty(globalThis, key) })
  }
  const { createRoot } = await import('react-dom/client')
  const { default: Correction } = await import('./PhotoIngredientCorrection')
  const document = dom.window.document
  const root = createRoot(document.querySelector('#root')!)
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restore.forEach(fn => fn()) })
  await act(async () => root.render(<Correction detectedLabel="玉米" needsIdentity measuredGrams={49} onChoose={() => {}} />))
  const calculate = async (value: string) => {
    const input = document.querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    await act(async () => document.querySelector<HTMLButtonElement>('button[type=submit]')!.click())
    return document.querySelector('[aria-live=polite]')?.textContent ?? ''
  }
  assert.match(await calculate('帶心玉米 49g'), /玉米粒重量/)
  const manualCorn = [...document.querySelectorAll('button')].find(button => button.textContent === '填玉米粒淨重或扣除剩芯')!
  assert.ok(manualCorn)
  await act(async () => manualCorn.click())
  const gross = document.querySelector('input[type=number]') as HTMLInputElement
  assert.equal(gross.value, '49')
  assert.doesNotMatch(document.querySelector('fieldset')!.textContent ?? '', /大卡/)
  const other = [...document.querySelectorAll('button')].find(button => button.textContent === '換成其他食物或填寫實際調味')!
  await act(async () => other.click())

  assert.match(await calculate('水煮玉米粒'), /加上吃下的份量/)
  assert.match(await calculate('水煮玉米粒 30g'), /29 大卡/)
  const pizza = await calculate('起司披薩 35g')
  assert.match(pizza, /一般餅皮參考.*93 大卡.*USDA.*品牌.*實際食譜/)
  assert.match(document.querySelector('a')?.href ?? '', /173292/)

  await act(async () => root.render(<Correction key="egg" detectedLabel="炒蛋（種類待確認）" needsIdentity onChoose={() => {}} />))
  assert.doesNotMatch(document.body.textContent ?? '', /188 大卡|149 大卡/)
  assert.ok([...document.querySelectorAll('button')].some(button => button.textContent === '炒蛋成品參考'))
  assert.match(await calculate('一般炒蛋 126g'), /成品重量/)
  const choose = [...document.querySelectorAll('button')].find(button => button.textContent === '炒蛋成品參考')!
  await act(async () => choose.click())
  assert.equal(document.querySelector('input')!.value, '炒蛋成品參考 126g')
  assert.match(document.querySelector('[aria-live=polite]')!.textContent ?? '', /188 大卡.*實際做法、用油、奶與配料/)
  assert.match(document.querySelector('a')?.href ?? '', /172187/)

  let correctedWeight = ''
  await act(async () => root.render(<Correction key="corn-with-cob" detectedLabel="熟玉米切段（帶芯）" needsIdentity measuredGrams={80}
    onChoose={query => { correctedWeight = query }} />))
  const selects = document.querySelectorAll('select')
  assert.doesNotMatch(document.body.textContent ?? '', /70 大卡|估約 80|沿用剛填/)
  await act(async () => {
    selects[0]!.value = '水煮甜玉米粒'
    selects[0]!.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    selects[1]!.value = 'subtract'
    selects[1]!.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  })
  const weigh = async (index: number, value: string) => {
    const el = document.querySelectorAll('input')[index]!
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(el, value)
      el.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  await weigh(0, '49')
  assert.doesNotMatch(document.body.textContent ?? '', /大卡/)
  await weigh(1, '59')
  assert.match(document.body.textContent ?? '', /剩下的重量必須/)
  await weigh(1, '19')
  assert.match(document.body.textContent ?? '', /30g.*29 大卡/)
  const saveCorn = [...document.querySelectorAll('button')].find(b => b.textContent === '用這份食材記錄照片')!
  await act(async () => saveCorn.click())
  assert.equal(correctedWeight, '水煮甜玉米粒 30g')


})

test('correcting a possible mixed meal never offers plain rice as the whole dish or reuses its total weight', () => {
  for (const label of ['番茄雞肉炒飯（種類待確認）', '雞腿蔬菜炊飯', '糙米飯配青菜與豆腐', '海鮮炒麵']) {
    const ui = renderToStaticMarkup(<PhotoIngredientCorrection detectedLabel={label} needsIdentity measuredGrams={240} onChoose={() => {}} />)
    assert.match(ui, /混合餐請分別填寫主食、配菜和用油/)
    assert.doesNotMatch(ui, /選擇實際吃的食物|沿用剛填的實秤重量/)
  }
  const plain = renderToStaticMarkup(<PhotoIngredientCorrection detectedLabel="穀物米飯（種類待確認）" needsIdentity measuredGrams={88} onChoose={() => {}} />)
  assert.match(plain, /熟糙米飯/)
  assert.match(plain, /沿用剛填的實秤重量/)
})

test('plain scrambled eggs offer an explicit cooked-weight reference across text, public lookup and photos', () => {
  for (const name of ['炒蛋', '一般炒蛋', '炒蛋（種類待確認）']) {
    assert.equal(photoAccuracyDisplayMacros(photoAccuracyStateFromV2(createPhotoV2State(name))).calories, null, name)
  }
  for (const name of ['炒蛋', '一般炒蛋', '炒雞蛋']) {
    const label = name + ' 126g'
    assert.deepEqual(ingredientPreparationChoices(label), ['炒蛋成品參考 126g'])
    const hit = searchPublicFoods(label)[0]!
    assert.equal(hit.portions[hit.initialIndex].calories, 188, name)
    assert.equal(hit.sourceUrl, 'https://fdc.nal.usda.gov/food-details/172187/nutrients')
  }
  const accepted = previewPhotoIngredients('成品炒蛋 126g')
  assert.ok('candidate' in accepted)
  assert.equal(accepted.candidate.macros.calories, 188)
  for (const label of ['炒蛋白 126g', '蛋白炒蛋 126g', '牛奶炒蛋 126g', '番茄肉末炒蛋 126g', '炒蛋（無油）126g', '炒蛋 2顆']) {
    assert.deepEqual(ingredientPreparationChoices(label), [], label)
    assert.ok(searchPublicFoods(label).every(item => !item.sourceUrl?.includes('172187')), label)
  }
})

test('the sesame bottle choice retains a personal quantity and never upgrades an estimate from the camera', () => {
  const render = (input = '') => renderToStaticMarkup(<PhotoIngredientCorrection detectedLabel="香油8g"
    needsIdentity initialInput={input} onChoose={() => {}} />)
  assert.match(render(), />純芝麻油</)
  assert.doesNotMatch(render(), /純芝麻油 8g/)
  assert.match(render('香油1茶匙'), />純芝麻油 1茶匙</)
  assert.match(render('香油約8g'), />純芝麻油 約8g</)
  const uncertain = previewPhotoIngredients(ingredientPreparationChoices('香油約8g')[0]!)
  assert.ok('hint' in uncertain && /預估份量/.test(uncertain.hint))
})
