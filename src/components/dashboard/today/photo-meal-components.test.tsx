import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { createPhotoV2State, applyReviewedPhotoProduct, type PhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import { type SearchV2Candidate, NULL_MACROS } from '@/lib/nutrition/search-v2/types'
import { buildPhotoMatchSnapshot } from '@/lib/nutrition/photo-match-snapshot'
import { buildPhotoLogCommitFromAccuracy, photoAccuracyStateFromV2, photoAccuracyDisplayMacros, updatePhotoAccuracyState } from '@/lib/nutrition/photo-log-accuracy'
import { userMemoryForPersist } from '@/lib/checkin-utils'
import { photoMealComponents, photoMealPartsFromLabel, restorePhotoComponentList, type PhotoComponentSelection } from '@/lib/nutrition/photo-meal-components'
import { verifiedProductForQuery } from '@/lib/nutrition/verified-product-lookup'
import { buildDeferredPhotoLog } from '@/lib/nutrition/pending-photo-log'

const label = '炒飯配炒青菜與豆腐（小份）'
const candidate: SearchV2Candidate = { id: 'fixture-meal', name: '炒飯配炒青菜與豆腐', source_tier: 'official',
  match_score: 62, estimated_weight_g: 220, nutrition_status: 'estimated', nutrition_confidence: 'C',
  estimate_provenance: 'ai_estimate', nutrition_source: 'AI 營養估算', explanation: '測試用照片推測',
  macros: { ...NULL_MACROS, calories: 310, protein: 12, carbs: 40, fat: 11 } }
const original: PhotoV2State = { ...createPhotoV2State(label), outcome: { level: 'C', query: label,
  action: 'create_official', candidates: [candidate], official_record: candidate, explanation: candidate.explanation } }

test('photo counts and plain nutrition labels describe the same checklist items', () => {
  const grapes = { ...candidate, name: '紅葡萄＋青葡萄' }
  assert.deepEqual(photoMealComponents('10顆紅葡萄＋1顆青葡萄', grapes), ['10顆紅葡萄', '1顆青葡萄'])
  assert.deepEqual(photoMealComponents('紅葡萄（10顆）＋青葡萄（1顆）', grapes), ['紅葡萄10顆', '青葡萄1顆'])
  const corrected = photoAccuracyStateFromV2({ ...createPhotoV2State('10顆紅葡萄＋1顆青葡萄'), outcome: {
    ...original.outcome, candidates: [grapes], official_record: grapes,
  } })
  assert.equal(corrected.recipe_review?.needsIngredientAmounts, true)
  assert.deepEqual(photoMealComponents('雞胸（生）＋白飯', { ...candidate, name:'雞胸（熟）＋白飯＋青花菜' }),
    ['雞胸(生)', '白飯', '雞胸(熟)', '青花菜'])
  const suggested = ['10顆紅葡萄', '1顆青葡萄', '紅葡萄', '青葡萄']
  for (const [kept, expected] of [
    [suggested, suggested.slice(0, 2)], [[], suggested.slice(0, 2)],
    [['紅葡萄'], ['1顆青葡萄', '紅葡萄']], [['10顆紅葡萄', '青葡萄'], ['10顆紅葡萄', '青葡萄']],
  ]) assert.deepEqual(restorePhotoComponentList({ reviewId:'old', suggested, kept:kept! }), expected)
})

test('an old AI meal with a confirmed 96g weight must verify the food list before choosing a portion again', () => {
  const stale = { ...original, answers: { portion_size: 'measured', consumed_weight_g: '96' }, user_confirmed: true }
  for (const snapshot of [stale, JSON.parse(JSON.stringify(buildPhotoMatchSnapshot(stale)))]) {
    let state = photoAccuracyStateFromV2(snapshot)
    assert.deepEqual(state.recipe_review?.components, ['炒飯','炒青菜','豆腐'])
    assert.equal(photoAccuracyDisplayMacros(state).calories, null)
    assert.equal(buildPhotoLogCommitFromAccuracy(state, { id: 'old' }).payload, null)
    state = updatePhotoAccuracyState(state, { confirmed_recipe_id: state.recipe_review!.id })
    assert.equal(state.answers.portion_size, undefined)
    assert.equal(photoAccuracyDisplayMacros(state).calories, null)
    state = updatePhotoAccuracyState(state, { portion_size: 'measured', consumed_weight_g: '96' })
    state = updatePhotoAccuracyState(state, { user_confirmed: true })
    assert.equal(buildPhotoLogCommitFromAccuracy(state, { id: 'confirmed' }).payload?.calories, 135)
  }
  const different = { ...candidate, name: '白飯配烤鮭魚' }
  let conflict = photoAccuracyStateFromV2({ ...original, outcome: {
    ...original.outcome, candidates: [different], official_record: different,
  } })
  assert.equal(conflict.recipe_review?.needsIngredientAmounts, true)
  conflict = updatePhotoAccuracyState(conflict, { confirmed_recipe_id: conflict.recipe_review!.id, portion_size: 'one', user_confirmed: true })
  assert.equal(buildPhotoLogCommitFromAccuracy(conflict, { id: 'conflict' }).payload, null)
  assert.equal(photoAccuracyDisplayMacros(conflict).calories, null)
  const selected = verifiedProductForQuery('麥香魚', '麥當勞')
  assert.ok(selected)
  const reviewed = photoAccuracyStateFromV2(applyReviewedPhotoProduct(original, selected))
  assert.equal(reviewed.recipe_review, undefined)
  assert.ok(buildPhotoLogCommitFromAccuracy(reviewed, { id: 'menu' }).payload)
  assert.deepEqual(photoMealComponents('熟糙米＋水煮雞胸', { ...candidate, name: '熟糙米＋水煮雞胸', estimate_provenance: 'compound_db_estimate' }), ['熟糙米','水煮雞胸'])
  assert.deepEqual(photoMealPartsFromLabel('美式和牛漢堡'), [])
  assert.deepEqual(photoMealPartsFromLabel('青花菜（熟、切段）'), [])
  assert.deepEqual(photoMealPartsFromLabel('水煮／蒸胡蘿蔔'), [])
  assert.deepEqual(photoMealPartsFromLabel('茄子、橄欖油及鹽'), ['茄子','橄欖油','鹽'])
})

test('remove the imagined rice and greens, select the tofu type and use only that food from current or deferred photo review', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' })
  const restore: Array<() => void> = []
  for (const [key,value] of Object.entries({window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true})) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    restore.push(() => { if (old) Object.defineProperty(globalThis,key,old); else Reflect.deleteProperty(globalThis,key) })
  }
  const { createRoot } = await import('react-dom/client')
  const { AccuracyConfirmSection } = await import('./PhotoLogSheet')
  const { default: PendingPhotoEditor } = await import('./PendingPhotoEditor')
  const root = createRoot(dom.window.document.getElementById('root')!)
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restore.forEach(fn=>fn()) })
  const saved: Array<{query:string, food:SearchV2Candidate}> = []
  const choose = (query:string, food:SearchV2Candidate) => { saved.push({query,food}) }
  const selections: PhotoComponentSelection[] = []
  const pending = buildDeferredPhotoLog(label, original, true, {id:'deferred-1'}, 'data:image/jpeg;base64,AA==')
  const accuracy = photoAccuracyStateFromV2(original)
  const button = (name:string) => {
    const element = [...dom.window.document.querySelectorAll('button')].find(el=>el.textContent?.trim()===name)
    assert.ok(element,name); return element
  }
  for (const [page, saveLabel] of [
    [<AccuracyConfirmSection accuracy={accuracy} onAccuracyChange={()=>{}} onFoodCorrection={choose} onComponentSelection={selection => selections.push(selection)} />, '用這份食材記錄照片'],
    [<PendingPhotoEditor log={pending} onClose={()=>{}} onSave={choose} />, '更新這筆紀錄'],
  ] as const) {
    await act(async()=>root.render(page))
    assert.match(dom.window.document.body.textContent!, /盤裡有這些食物嗎/)
    assert.doesNotMatch(dom.window.document.body.textContent!, /實際吃了多少|310 kcal|135 kcal/)
    for (const part of ['炒飯','炒青菜']) {
      const field = [...dom.window.document.querySelectorAll('label')].find(el=>el.textContent===part)?.querySelector('input')
      assert.ok(field); await act(async()=>field.click())
    }
    const input=dom.window.document.querySelector('input[placeholder^="例：板豆腐"]') as HTMLInputElement
    assert.equal(input.value,'豆腐')
    await act(async()=>button('嫩豆腐').click())
    assert.equal(input.value,'嫩豆腐')
    await act(async()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(input,'嫩豆腐 96g')
      input.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    })
    await act(async()=>button('依食材試算').click())
    assert.match(dom.window.document.body.textContent!,/51 大卡/)
    await act(async()=>button(saveLabel).click())
    assert.equal(saved.at(-1)?.food.macros.calories, 51)
    assert.equal(saved.at(-1)?.query, '嫩豆腐 96g')
  }
  assert.equal(saved.length,2)
  const selected = selections.at(-1)
  assert.deepEqual(selected?.kept, ['豆腐'])
  const deferred = buildDeferredPhotoLog(label, original, true, {id:'deferred-with-choices'}, 'data:image/jpeg;base64,AA==', selected)
  const reopened = JSON.parse(JSON.stringify(userMemoryForPersist({ food_logs_today: [deferred] }))).food_logs_today[0]
  await act(async()=>root.render(<PendingPhotoEditor key="cold-reopen" log={reopened} onClose={()=>{}} onSave={choose} />))
  const checked = [...dom.window.document.querySelectorAll('input[type=checkbox]:checked')].map(el => el.parentElement?.textContent)
  assert.deepEqual(checked, ['豆腐'])
  assert.equal((dom.window.document.querySelector('input[placeholder^="例：板豆腐"]') as HTMLInputElement).value, '豆腐')
  assert.equal(reopened.calories, null)
  assert.equal(reopened.protein_g, null)
})
