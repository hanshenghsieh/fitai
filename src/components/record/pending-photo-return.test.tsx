import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import type { FoodLogEntry } from '@/lib/banks/types'
import { userMemoryForPersist } from '@/lib/checkin-utils'
import { writeFoodLogsSessionCache } from '@/lib/food-log-session-cache'
import { sumCountedCalories } from '@/lib/food-log-totals'
import { readPendingFoodLogs } from '@/lib/offline-mutation-queue'
import { buildDeferredPhotoLog, completePendingPhoto, isPendingPhoto } from '@/lib/nutrition/pending-photo-log'
import { evaluateAutoApply } from '@/lib/nutrition/unknown-food-resolution/auto-apply'
import { photoAccuracyStateFromV2 } from '@/lib/nutrition/photo-log-accuracy'
import { createPhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import { previewPhotoIngredients } from '@/lib/nutrition/photo-ingredient-correction'

test('defer a photo, reopen its historical meal, correct the original and count its portion exactly once', async t => {
  const date = '2026-12-02'
  const userId = 'synthetic-photo-return'
  const label = '鳳梨（去皮切塊）'
  const image = 'data:image/jpeg;base64,Y2FwdHVyZQ=='
  const thumbnail = 'data:image/jpeg;base64,ZGlhcnktcHJldmlldw=='
  const snapshot = createPhotoV2State(label)
  const accuracy = photoAccuracyStateFromV2(snapshot)
  const loggedAt = date + 'T04:00:00.000Z'
  const sibling: FoodLogEntry = { id: 'breakfast', name: '早餐', calories: 100, protein_g: 8,
    user_declared: true, logged_at: date + 'T01:00:00.000Z', source: 'free_text', slot: 'meal1' }
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  const globals = { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
    CustomEvent: dom.window.CustomEvent, Event: dom.window.Event, self: dom.window, IS_REACT_ACT_ENVIRONMENT: true }
  const restores: Array<() => void> = []
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restores.push(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key) })
  }
  t.mock.module('next/navigation', { namedExports: { useRouter: () => ({}) } })
  t.mock.module('@/lib/analytics/track-client', { namedExports: { trackClient() {} } })
  t.mock.module('@/lib/supabase/client', { namedExports: {
    createClient: () => ({ auth: { getSession: async () => ({ data: { session: { user: { id: userId } } } }) } }),
  } })
  const { createRoot } = await import('react-dom/client')
  const { default: PhotoLogSheet } = await import('../dashboard/today/PhotoLogSheet')
  const { default: RecordV2Screen } = await import('./RecordV2Screen')
  let root = createRoot(dom.window.document.getElementById('root')!)
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restores.forEach(restore => restore()) })
  const remount = async () => {
    await act(async () => root.unmount())
    dom.window.sessionStorage.clear()
    root = createRoot(dom.window.document.getElementById('root')!)
  }
  const button = (pattern: RegExp) => {
    const el = [...dom.window.document.querySelectorAll('button')].find(b => pattern.test(b.textContent?.trim() ?? ''))
    assert.ok(el, String(pattern))
    return el
  }
  const logs = [sibling]
  const noop = () => {}
  await act(async () => root.render(<PhotoLogSheet open accuracyEnabled targetDate={date}
    draft={{ file: new File([], 'pineapple.jpg'), source: 'library', previewUrl: image, name: label, calories: null,
      protein_g: null, loading: false, accuracy }}
    onClose={noop} onPickFile={noop} onDraftChange={noop} onSave={noop} onAccuracyChange={noop}
    onSavePhotoOnly={() => {
      logs.push(buildDeferredPhotoLog(label, snapshot, Boolean(accuracy.requires_portion_choice),
        { id: 'test-photo', logged_at: loggedAt, slot: 'meal2', photo_data_url: image }, thumbnail))
      writeFoodLogsSessionCache(logs, date)
    }} />))
  assert.ok(button(/^加入今日紀錄$/).disabled)
  await act(async () => button(/^先存照片，稍後補份量$/).click())
  const pending = logs[1]
  assert.ok(isPendingPhoto(pending))
  assert.equal(pending.calories, null)
  assert.equal(pending.protein_g, null)
  assert.equal(evaluateAutoApply(pending).eligible, false)
  assert.equal(sumCountedCalories(logs), 100)

  const record = (serverLogs: FoodLogEntry[]) => <RecordV2Screen todayStr="2026-12-03" selectedDate={date}
    checkins={[{ checkin_date: date, notes: JSON.stringify({ user_memory: userMemoryForPersist({ food_logs_today: serverLogs }) }) }]}
    dayPlansByDate={{}} fallbackTargets={{ calories: 2000, protein_g: 80 }} calorieBankEnabled={false} weeklyPlanId={null} />
  await remount()
  await act(async () => root.render(record([])))
  assert.ok(button(/鳳梨.*待補份量/))
  // Also simulate returning on another device once the original photo has synced.
  await remount()
  dom.window.localStorage.clear()
  await act(async () => root.render(record(logs)))
  await act(async () => button(/鳳梨.*待補份量/).click())
  await act(async () => button(/^補登食材與份量$/).click())
  const field = dom.window.document.querySelector('input[placeholder^="例：板豆腐"]') as HTMLInputElement
  assert.ok(field)
  assert.equal(field.value, label)
  assert.equal(dom.window.document.querySelector('[aria-label="補登照片的食材與份量"] img')?.getAttribute('src'), thumbnail)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(field, '鳳梨 47g')
    field.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await act(async () => button(/^依食材試算$/).click())
  assert.match(dom.window.document.body.textContent ?? '', /24 大卡/)
  const update = button(/^更新這筆紀錄$/)
  await act(async () => { update.click(); update.click() })
  const queued = readPendingFoodLogs(userId, date)
  assert.ok(queued)
  assert.deepEqual(queued.map(log => log.id), [sibling.id, pending.id])
  const completed = queued[1]
  assert.equal(completed.calories, 24)
  assert.equal(isPendingPhoto(completed), false)
  assert.equal(completed.photo_data_url, undefined)
  assert.equal(completed.photo_thumbnail_data_url, thumbnail)
  assert.deepEqual(completed.photo_ai_meta, pending.photo_ai_meta)
  assert.equal(completed.slot, pending.slot)
  assert.equal(completed.logged_at, loggedAt)
  assert.equal(sumCountedCalories(queued), 124)
  assert.equal(completed.nutrition_accuracy_meta?.portion_adjustments?.portion, '鳳梨 47g')
  const candidate = previewPhotoIngredients('鳳梨 47g')
  assert.ok('candidate' in candidate)
  assert.throws(() => completePendingPhoto(completed, candidate.query, candidate.candidate))
  await remount()
  await act(async () => root.render(record(logs)))
  assert.equal(dom.window.document.querySelectorAll('.v2-record-food-row').length, 2)
  assert.ok(button(/鳳梨.*24 kcal/))
  assert.doesNotMatch(dom.window.document.body.textContent ?? '', /待補份量/)
})
