import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import type { FoodLogEntry } from '@/lib/banks/types'
import { getNutritionDayKey, getPreviousNutritionDayKey } from '@/lib/timezone'
import { readPendingFoodLogs } from '@/lib/offline-mutation-queue'
import { buildDeferredPhotoLog, isPendingPhoto } from '@/lib/nutrition/pending-photo-log'
import { createPhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'

test('wrong photo identities can be corrected with personal nutrition on deferred, vegetable and already-counted meals', async t => {
  const user = 'isolated-package-label'
  const date = getPreviousNutritionDayKey()
  const today = getNutritionDayKey()
  const captured = date + 'T04:00:00.000Z'
  const thumbnail = 'data:image/jpeg;base64,VEVTVA=='
  const dom = new JSDOM('<main></main>', { url: 'https://fixture.invalid/' })
  const restores: (() => void)[] = []
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    self: dom.window, HTMLElement: dom.window.HTMLElement, CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event, sessionStorage: dom.window.sessionStorage, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restores.push(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key) })
  }
  t.mock.module('next/navigation', { namedExports: { useRouter: () => ({}) } })
  t.mock.module('@/lib/analytics/track-client', { namedExports: { trackClient() {} } })
  let sessionUser = user
  t.mock.module('@/lib/supabase/client', { namedExports: { createClient: () => ({ auth: {
    getSession: async () => ({ data: { session: { user: { id: sessionUser } } } }),
  } }) } })
  const { createRoot } = await import('react-dom/client')
  const { default: Record } = await import('./RecordV2Screen')
  const foods = ['白飯', '炒青菜', '水煮蛋'].map((wrongName, i): FoodLogEntry => {
    const log = buildDeferredPhotoLog(wrongName, createPhotoV2State(wrongName), true,
      { id: 'photo-' + i, logged_at: captured, slot: 'meal2' }, thumbnail)
    return i < 2 ? log : { ...log, calories: 90, protein_g: 6, capture_status: 'resolved',
      match_type: 'user_selected_verified_item', nutrition_status: 'official', matched_item_label: wrongName }
  })
  const checkins = [{ checkin_date: date, notes: JSON.stringify({ user_memory: { food_logs_today: foods } }) }]
  const { document } = dom.window
  let root = createRoot(document.querySelector('main')!)
  const render = () => act(async () => root.render(<Record todayStr={today} userId={user} selectedDate={date}
    checkins={checkins} dayPlansByDate={{}} fallbackTargets={{ calories: 1900, protein_g: 80 }}
    calorieBankEnabled={false} weeklyPlanId={null} />))
  const reload = async () => {
    await act(async () => root.unmount())
    dom.window.sessionStorage.clear()
    root = createRoot(document.querySelector('main')!)
    await render()
  }
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restores.forEach(f => f()) })
  const button = (pattern: RegExp) => {
    const el = [...document.querySelectorAll('button')].find(b => pattern.test(b.textContent.trim()))
    assert.ok(el, String(pattern))
    return el
  }
  const click = (pattern: RegExp) => act(async () => button(pattern).click())
  const field = (label: string) => {
    const input = [...document.querySelectorAll('label')].find(l => l.textContent.trim().startsWith(label))?.querySelector('input')
    assert.ok(input, label)
    return input
  }
  const enter = (label: string, value: string) => act(async () => {
    const input = field(label)
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await render()
  // These are deliberately synthetic package-label values, not nutrient claims for these foods.
  const cases = [['高榮藍莓奶酪', 137], ['翡翠豆腐', 118], ['包裝全穀燕麥棒', 173]] as const
  for (const [i, [name, kcal]] of cases.entries()) {
    const log = foods[i]
    await click(new RegExp('^' + log.name))
    await click(isPendingPhoto(log) ? /^補登食材與份量$/ : /^編輯$/)
    await click(/^更正名稱與手填營養$/)
    assert.ok(button(/^更新這筆紀錄$/).disabled)
    await enter('餐點名稱', name)
    await enter('熱量', String(kcal))
    await enter('蛋白質', '4.5')
    await enter('糖', '0')
    await enter('鈉', '36')
    await enter('份量說明', '實際吃一份')
    if (i === 0) {
      await enter('熱量', '-1')
      assert.ok(button(/^更新這筆紀錄$/).disabled)
      await enter('熱量', String(kcal))
      sessionUser = 'another-fake-user'
      await click(/^更新這筆紀錄$/)
      assert.equal(field('餐點名稱').value, name)
      assert.equal(readPendingFoodLogs(sessionUser, date), null)
      sessionUser = user
    }
    const save = button(/^更新這筆紀錄$/)
    await act(async () => { save.click(); save.click() })
    const persisted = readPendingFoodLogs(user, date)!
    assert.equal(persisted.length, 3)
    const corrected = persisted.find(row => row.id === log.id)!
    assert.deepEqual([corrected.name, corrected.calories, corrected.protein_g, corrected.sugar_g, corrected.sodium_mg],
      [name, kcal, 4.5, 0, 36])
    assert.deepEqual([corrected.id, corrected.logged_at, corrected.slot, corrected.photo_thumbnail_data_url],
      [log.id, captured, 'meal2', thumbnail])
    assert.equal(corrected.nutrition_status, 'user_entered')
    assert.equal(corrected.matched_item_label, undefined)
    assert.deepEqual(corrected.photo_ai_meta, log.photo_ai_meta)
    assert.equal(corrected.user_nutrition_meta?.portion, '實際吃一份')
    assert.equal(isPendingPhoto(corrected), false)
    await reload()
    assert.ok(button(new RegExp('^' + name + '.*' + kcal + ' kcal')))
    await click(new RegExp('^' + name))
    await click(/^查看營養明細$/)
    const details = document.querySelector('[role="dialog"][aria-label="營養明細"]')
    assert.ok(details, 'nutrition details must stay open for reading')
    const values = Object.fromEntries([...details.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling?.textContent]))
    assert.deepEqual([values['熱量'], values['糖'], values['鈉'], values['膳食纖維']], [kcal + ' kcal', '0 g', '36 mg', '未填寫'])
    assert.match(details.textContent, /實際吃一份/)
    await click(/^完成$/)
  }
})
