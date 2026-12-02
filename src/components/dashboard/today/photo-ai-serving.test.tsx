import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import PhotoLogSheet from './PhotoLogSheet'
import { createPhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import { buildPhotoMatchSnapshot } from '@/lib/nutrition/photo-match-snapshot'
import {
  buildPhotoLogCommitFromAccuracy, photoAccuracyStateFromV2, updatePhotoAccuracyState,
} from '@/lib/nutrition/photo-log-accuracy'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

function mountDocument(t: TestContext) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  return dom
}

test('photo review previews and saves the selected fraction of the original AI serving', async t => {
  const dom = mountDocument(t)
  const label = '烤鮭魚'
  const candidate: SearchV2Candidate = {
    id: 'fixture-salmon', name: label, match_score: 75, source_tier: 'official',
    estimated_weight_g: 300,
    nutrition_confidence: 'C', nutrition_status: 'estimated', nutrition_source: 'AI 營養估算',
    estimate_provenance: 'ai_estimate', explanation: '測試資料',
    macros: { calories: 480, protein: 32, carbs: 10, fat: 34, fiber: null, sugar: null, sodium: null },
  }
  const snapshot = buildPhotoMatchSnapshot({
    ...createPhotoV2State(label),
    outcome: {
      query: label, level: 'C', action: 'create_official', explanation: '測試資料',
      candidates: [candidate], official_record: candidate,
    },
  })
  let corrections = 0
  const saved: Array<ReturnType<typeof buildPhotoLogCommitFromAccuracy>['payload']> = []
  const file = new File([], 'fixture.jpg', { type: 'image/jpeg' })
  const noop = () => {}
  function Screen() {
    const [state, setState] = useState(() => photoAccuracyStateFromV2(snapshot))
    return <PhotoLogSheet open targetDate="2026-12-01" accuracyEnabled
      draft={{ file, source: 'library', previewUrl: '', name: label, calories: 480, protein_g: 32, loading: false, accuracy: state }}
      onClose={noop} onPickFile={noop} onDraftChange={noop} onOpenManualCorrection={() => { corrections++ }}
      onAccuracyChange={patch => setState(previous => updatePhotoAccuracyState(previous, patch))}
      onSave={() => saved.push(buildPhotoLogCommitFromAccuracy(state, { id: 'fixture-log' }).payload)} />
  }
  const root = createRoot(dom.window.document.getElementById('root')!)
  const body = dom.window.document.body
  const button = (text: string) => {
    const found = [...body.querySelectorAll('button')].find(el => el.textContent === text)
    assert.ok(found, text)
    return found
  }
  try {
    await act(async () => { root.render(<Screen />) })
    assert.equal(body.querySelector('input[type=radio]'), null)
    assert.ok(button('加入今日紀錄').disabled)
    await act(async () => button('換成我吃的食物').click())
    assert.equal(corrections, 1)
    assert.equal(saved.length, 0)
    await act(async () => button('是這個食物').click())
    assert.match(body.textContent ?? '', /這張照片無法確認重量/)
    assert.doesNotMatch(body.textContent ?? '', /480kcal/)
    assert.equal(body.querySelector('input:checked'), null)
    assert.ok(button('加入今日紀錄').disabled)
    for (const [serving, energy, protein, carbs, fat] of [
      ['估約 150 g', 240, 16, 5, 17], ['估約 600 g', 960, 64, 20, 68], ['估約 300 g', 480, 32, 10, 34],
    ] as const) {
      const radio = [...body.querySelectorAll('label')].find(el => el.textContent === serving)?.querySelector('input')
      assert.ok(radio, serving)
      await act(async () => { radio.click() })
      assert.ok(radio.checked)
      assert.match(body.textContent ?? '', new RegExp(energy + 'kcal'))
      await act(async () => { button('加入今日紀錄').click() })
      const entry = saved.at(-1)
      assert.ok(entry)
      assert.deepEqual([entry.calories, entry.protein_g, entry.carbs_g, entry.fat_g], [energy, protein, carbs, fat])
      assert.deepEqual([entry.fiber_g, entry.sugar_g, entry.sodium_mg], [null, null, null])
      assert.equal(entry.nutrition_status, 'estimated')
      assert.equal(entry.display_label, label + '（' + serving + '）')
      assert.equal(entry.measured_portion, undefined)
      assert.equal(entry.estimated_portion?.estimated_consumed_weight_g, Number(serving.split(' ')[1]))
    }
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})


test('an unidentified photo offers correction or a photo-only log with nutrition pending', async t => {
  const dom = mountDocument(t)
  const root = createRoot(dom.window.document.getElementById('root')!)
  const label = '根莖切塊（種類待確認）'
  const accuracy = photoAccuracyStateFromV2(createPhotoV2State(label, { recognition_confidence: 'low' }))
  const image = 'data:image/jpeg;base64,/9j/2Q=='
  const draft = { file: new File([], 'photo.jpg'), source: 'library' as const, name: label,
    dataUrl: image, previewUrl: '', calories: null, protein_g: null, loading: false, accuracy }
  const saves: Array<ReturnType<typeof buildPhotoLogCommitFromAccuracy>['payload']> = []
  let corrected = false
  const noop = () => {}
  try {
    await act(async () => root.render(<PhotoLogSheet open accuracyEnabled targetDate="2026-12-01" draft={draft}
      onClose={noop} onPickFile={noop} onDraftChange={noop} onAccuracyChange={noop}
      onOpenManualCorrection={() => { corrected = true }}
      onSave={() => saves.push(buildPhotoLogCommitFromAccuracy(accuracy, { id: 'pending', photo_data_url: image }).payload)} />))
    const body = dom.window.document.body
    assert.doesNotMatch(body.textContent ?? '', /加入今日紀錄|0 ?kcal/)
    const buttons = [...body.querySelectorAll('button')]
    const correct = buttons.find(b => b.textContent === '手動修正食物與份量')
    const save = buttons.find(b => b.textContent === '只存照片（營養待補）')
    assert.ok(correct && save && !save.disabled)
    await act(async () => correct.click())
    assert.ok(corrected)
    assert.equal(saves.length, 0)
    await act(async () => save.click())
    const entry = saves[0]
    assert.ok(entry)
    assert.equal(entry.photo_data_url, image)
    assert.equal(entry.capture_status, 'photo_only')
    assert.equal(entry.nutrition_status, 'unknown')
    assert.deepEqual([entry.calories, entry.protein_g, entry.carbs_g, entry.fat_g], [null, null, null, null])
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})

test('the steamed egg photo lets the person choose a recipe and then an actual portion', async t => {
  const dom = mountDocument(t)
  const snapshot = buildPhotoMatchSnapshot(createPhotoV2State('蒸蛋', { recognition_confidence: 'high' }))
  const saves: Array<ReturnType<typeof buildPhotoLogCommitFromAccuracy>['payload']> = []
  const root = createRoot(dom.window.document.getElementById('root')!)
  const body = dom.window.document.body
  const file = new File([], 'steamed-egg.jpg', { type: 'image/jpeg' })
  const noop = () => {}
  const find = (name: string) => [...body.querySelectorAll('button')].find(el => el.textContent === name)
  function Screen() {
    const [state, setState] = useState(() => photoAccuracyStateFromV2(snapshot))
    return <PhotoLogSheet open targetDate="2026-12-02" accuracyEnabled
      draft={{ file, source: 'library', previewUrl: '', name: '蒸蛋', calories: null, protein_g: null, loading: false, accuracy: state }}
      onClose={noop} onPickFile={noop} onDraftChange={noop}
      onAccuracyChange={patch => setState(previous => updatePhotoAccuracyState(previous, patch))}
      onSave={() => saves.push(buildPhotoLogCommitFromAccuracy(state, { id: 'steamed-egg' }).payload)} />
  }
  try {
    await act(async () => root.render(<Screen />))
    for (const name of ['電鍋蒸蛋（蛋水等重）','市售蒸蛋','蒸蛋（樣品平均）']) {
      assert.equal(find(name)?.getAttribute('aria-pressed'), 'false', name)
    }
    assert.ok(!find('這樣記錄可以'))
    assert.ok(find('加入今日紀錄')?.disabled)
    await act(async () => find('市售蒸蛋')!.click())
    assert.equal(find('市售蒸蛋')?.getAttribute('aria-pressed'), 'true')
    await act(async () => find('這樣記錄可以')!.click())
    assert.ok(find('加入今日紀錄')?.disabled)
    const portion = [...body.querySelectorAll('label')].find(el => el.textContent === '估約 50 g')?.querySelector('input')
    assert.ok(portion)
    await act(async () => portion.click())
    assert.match(body.textContent ?? '', /16kcal/)
    await act(async () => find('加入今日紀錄')!.click())
    assert.equal(saves[0]?.calories, 16)
    assert.equal(saves[0]?.nutrition_status, 'estimated')
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
