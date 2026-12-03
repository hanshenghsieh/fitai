import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import PhotoLogSheet, { applyReviewedProductToDraft, type PhotoLogDraft } from './PhotoLogSheet'
import { createPhotoV2State, type PhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import {
  buildPhotoLogCommitFromAccuracy, photoAccuracyStateFromV2, updatePhotoAccuracyState,
} from '@/lib/nutrition/photo-log-accuracy'

for (const [label, identified, estimated, labeled, protein, sodium] of [
  ['熱狗堡', '熱狗堡', 320, 278.4, 12.7, 712.6],
  ['牛肉漢堡', '大麥克', 480, 503.17, 26, 1092.5],
  ['熱狗堡', null, 320, 160, 6, null],
  ['義式蕃茄肉醬義大利麵', null, 609, 305, 24.5, null],
  ['照燒牛肉漢堡', '燒肉珍珠堡', 520, 474.4, 15, 428],
] as const) {
  test(identified ? 'correcting ' + label + ' records its chosen Taiwanese product with the original image' : 'deferring the ' + label + ' photo preserves its image without restaurant-serving nutrients', async t => {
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
    // These fixtures replay the displayed name, nutrition and confirmation behavior of the packaged UI.
    const ai = identified === '燒肉珍珠堡'
    const candidate: SearchV2Candidate = {
      id: 'fixture-estimate',
      name: label,
      store: label.includes('義大利麵') ? '7-11' : undefined,
      source_tier: 'official',
      nutrition_confidence: ai ? 'C' : 'A',
      nutrition_status: ai ? 'estimated' : 'official',
      nutrition_source: ai ? 'AI 營養估算' : '營養資料庫',
      estimate_provenance: ai ? 'ai_estimate' : undefined,
      match_score: ai ? 72 : 100, explanation: '測試份量',
      macros: { calories: estimated, protein: ai ? 26 : label.includes('義大利麵') ? 49 : 12, carbs: ai ? 48 : 32, fat: ai ? 24 : 16, sugar: null, fiber: null, sodium: null },
    }
    const original: PhotoV2State = {
      ...createPhotoV2State(label, { photo_id: 'test-photo', image_hash: 'test-photo-hash' }),
      store: undefined, user_confirmed: false, selected_candidate_id: undefined, clarification: null,
      outcome: {
        query: label, level: ai ? 'C' : 'A', action: 'create_official', explanation: '',
        official_record: candidate, candidates: [candidate],
      },
    }
    const image = 'data:image/jpeg;base64,/9j/2Q=='
    const file = new File([Uint8Array.from([255, 216, 255, 217])], 'fixture.jpg', { type: 'image/jpeg' })
    const saved: Array<ReturnType<typeof buildPhotoLogCommitFromAccuracy>['payload']> = []
    const noop = () => {}

    function Screen() {
      const [draft, setDraft] = useState<PhotoLogDraft>(() => ({
        file, source: 'library', previewUrl: image, dataUrl: image, name: label,
        calories: estimated, protein_g: null, loading: false, accuracy: photoAccuracyStateFromV2(original),
      }))
      return <PhotoLogSheet open targetDate="2026-12-01" accuracyEnabled draft={draft}
        onClose={noop} onPickFile={noop} onDraftChange={noop}
        onAccuracyChange={patch => setDraft(prev => ({ ...prev, accuracy: updatePhotoAccuracyState(prev.accuracy!, patch) }))}
        onReviewedProduct={product => setDraft(prev => applyReviewedProductToDraft(prev, product))}
        onSave={() => {
          assert.equal(draft.file, file)
          assert.equal(draft.previewUrl, image)
          saved.push(buildPhotoLogCommitFromAccuracy(draft.accuracy!, { id: 'test-log', photo_data_url: draft.dataUrl }).payload)
        }} />
    }
    const body = dom.window.document.body
    const button = (label: string) => {
      const found = [...body.querySelectorAll('button')].find(b => b.textContent?.startsWith(label))
      assert.ok(found, label)
      return found
    }
    const root = createRoot(dom.window.document.getElementById('root')!)
    try {
      await act(async () => root.render(<Screen />))
      assert.doesNotMatch(body.textContent ?? '', /營養資料來自官方資料庫/)
      assert.ok(button('選擇品牌與商品'))
      assert.ok(!body.textContent?.includes(estimated + 'kcal'))
      if (!identified) {
        assert.equal([...body.querySelectorAll('label')].some(el => el.textContent === '0.5 份'), false)
        await act(async () => button('只存照片（營養待補）').click())
        const entry = saved[0]
        assert.ok(entry)
        assert.equal(entry.photo_data_url, image)
        assert.equal(entry.nutrition_status, 'unknown')
        assert.equal(entry.calories, null)
        assert.equal(entry.protein_g, null)
        return
      }
      const selectServing = async (quantity: number) => {
        const radio = [...body.querySelectorAll('label')].find(el => el.textContent === quantity + ' 份')?.querySelector('input')
        assert.ok(radio)
        await act(async () => radio.click())
        assert.ok(radio.checked)
      }
      const brand = identified === '大麥克' ? '麥當勞' : '摩斯漢堡'
      const pickItem = async () => {
        await act(async () => button('選擇品牌與商品').click())
        const store = body.querySelector('select')!
        await act(async () => {
          store.value = brand
          store.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
        })
        await act(async () => button(identified + ' · ').click())
      }
      const halfHotdog = identified === '熱狗堡'
      const halfProduct = halfHotdog || identified === '大麥克'
      await pickItem()
      assert.match(body.textContent ?? '', new RegExp(brand + ' · ' + identified))
      if (halfProduct) {
        await selectServing(0.5)
        assert.ok(body.textContent?.includes(halfHotdog ? '139kcal' : '252kcal'))
        assert.ok(body.textContent?.includes(halfHotdog ? '6.4g' : '13.0g'))
        for (const count of [2, 1, 0.5]) {
          await selectServing(count)
          const shownCalories = count === 1 ? labeled : Math.round(labeled * count)
          assert.ok(body.textContent?.includes(shownCalories + 'kcal'))
          assert.ok(body.textContent?.includes(labeled + ' kcal · 蛋白質 ' + protein + 'g'))
        }
        await pickItem()
        assert.ok(body.textContent?.includes(Math.round(labeled * 0.5) + 'kcal'))
      } else {
        assert.ok(body.textContent?.includes(labeled + 'kcal'))
      }
      assert.equal(saved.length, 0)
      await act(async () => button('加入今日紀錄').click())
      const entry = saved[0]
      assert.ok(entry)
      assert.equal(entry.photo_data_url, image)
      assert.equal(entry.user_input_label, label)
      assert.equal(entry.photo_ai_meta?.photo_ai_detected_label, label)
      const count = halfProduct ? 0.5 : 1
      assert.deepEqual([entry.name, entry.store, entry.calories, entry.protein_g, entry.sodium_mg],
        [identified, brand, labeled * count, protein * count, sodium * count])
      assert.equal(entry.reference_serving?.servings, count)
      assert.equal(entry.reference_serving?.macros.protein, protein)
      if (halfHotdog) {
        assert.deepEqual([entry.calories, entry.protein_g, entry.carbs_g, entry.fat_g, entry.sodium_mg],
          [139.2, 6.35, 15.55, 5.8, 356.3])
        assert.equal(entry.display_label, '熱狗堡（0.5 份）')
        assert.equal(entry.serving_size, '單點 1 個')
      }
      assert.equal(entry.nutrition_status, 'official')
      assert.equal(entry.match_type, 'user_selected_verified_item')
    } finally {
      await act(async () => root.unmount())
      dom.window.close()
    }
  })
}
