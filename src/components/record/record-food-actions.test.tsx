import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import type { FoodLogEntry } from '@/lib/banks/types'
import { getNutritionDayKey, getPreviousNutritionDayKey } from '@/lib/timezone'
import { readPendingFoodLogs } from '@/lib/offline-mutation-queue'
import { writeCache } from '@/lib/local-cache'

// The actual calendar, editor, local persistence queue and saved meal rows are used. Only login and navigation are fixtures.
test('edit the selected diary row, copy a complete meal once, and delete only its chosen nutrition day', async t => {
  const today = getNutritionDayKey()
  const yesterday = getPreviousNutritionDayKey()
  const user = 'isolated-record-actions'
  const dom = new JSDOM('<main></main>', { url: 'https://fixture.invalid/' })
  const restores: Array<() => void> = []
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    self: dom.window, HTMLElement: dom.window.HTMLElement, CustomEvent: dom.window.CustomEvent,
    Event: dom.window.Event, sessionStorage: dom.window.sessionStorage, localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restores.push(() => { if (old) Object.defineProperty(globalThis, key, old); else Reflect.deleteProperty(globalThis, key) })
  }
  const routes: string[] = []
  let signedIn = true
  let activeUser = user
  let sessionWait: Promise<void> | undefined
  const route = (href: string) => routes.push(href)
  const router = { push: route, replace: route }
  t.mock.module('next/navigation', { namedExports: { useRouter: () => router } })
  t.mock.module('@/lib/analytics/track-client', { namedExports: { trackClient() {} } })
  t.mock.module('@/lib/supabase/client', { namedExports: { createClient: () => ({ auth: {
    getSession: async () => {
      await sessionWait
      return { data: { session: signedIn ? { user: { id: activeUser } } : null } }
    }
  } }) } })
  const { createRoot } = await import('react-dom/client')
  const { default: Record } = await import('./RecordV2Screen')
  const { document } = dom.window
  const meal = (id: string, name: string, date: string, calories: number): FoodLogEntry => ({
    id, name, calories, protein_g: 4, slot: 'meal2', source: 'search', user_declared: true, logged_at: `${date}T04:00:00Z`,
  })
  const sourceRows = [
    { checkin_date: yesterday, foods: [meal('older-rice', '白飯', yesterday, 90), meal('older-egg', '水煮蛋', yesterday, 80)] },
    { checkin_date: today, foods: [meal('today-rice', '白飯', today, 95)] },
  ].map(({ checkin_date, foods }) => ({ checkin_date, notes: JSON.stringify({ user_memory: { food_logs_today: foods } }) }))
  let root = createRoot(document.querySelector('main')!)
  const render = (date: string, owner: string | null = user) => act(async () => root.render(<Record userId={owner} todayStr={today} selectedDate={date} checkins={sourceRows}
    dayPlansByDate={{}} fallbackTargets={{ calories: 1900, protein_g: 80 }} calorieBankEnabled={false} weeklyPlanId={null} />))
  const reload = async (date: string) => {
    await act(async () => root.unmount())
    dom.window.sessionStorage.clear()
    root = createRoot(document.querySelector('main')!)
    await render(date)
  }
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); restores.forEach(fn => fn()) })
  const button = (pattern: RegExp) => {
    const found = [...document.querySelectorAll('button')].find(b => pattern.test(b.textContent.trim()))
    assert.ok(found && !found.disabled, `missing ${pattern}`)
    return found
  }
  const click = (b: HTMLButtonElement) => act(async () => b.click())
  const clickName = (name: RegExp) => click(button(name))
  const menu = () => document.querySelector<HTMLButtonElement>('[aria-label="午餐選單"]')!
  await render(today)
  await clickName(/^白飯.*95 kcal/)
  await clickName(/^編輯$/)
  assert.deepEqual(routes, [], 'must open the tapped row, without navigating away')
  assert.ok(button(/^儲存修正$/))
  await act(async () => dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  assert.equal(readPendingFoodLogs(user, today), null)
  await render(yesterday)
  await clickName(/^白飯.*90 kcal/)
  await clickName(/^編輯$/)
  await clickName(/^自訂$/)
  const input = document.querySelector<HTMLInputElement>('input[type=number]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, '54')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  signedIn = false
  await clickName(/^儲存修正$/)
  assert.equal(input.value, '54')
  assert.equal(readPendingFoodLogs(user, yesterday), null)
  signedIn = true
  activeUser = 'different-fixture-account'
  await clickName(/^儲存修正$/)
  assert.equal(readPendingFoodLogs(activeUser, yesterday), null, 'a different session must not receive the open editor meal')
  activeUser = user
  await clickName(/^儲存修正$/)
  assert.deepEqual(readPendingFoodLogs(user, yesterday)?.map(x => [x.id, x.calories]), [['older-rice',70],['older-egg',80]])
  assert.equal(readPendingFoodLogs(user, today), null)
  await reload(yesterday)
  assert.ok(button(/^白飯.*70 kcal/))
  await click(menu())
  await clickName(/^編輯 白飯$/)
  assert.ok(button(/^儲存修正$/))
  await act(async () => dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  await click(menu())
  const copy = button(/^複製到今天$/)
  await act(async () => { copy.click(); copy.click() })
  const copied = readPendingFoodLogs(user, today)!
  assert.equal(copied[0].id, 'today-rice')
  assert.deepEqual(copied.map(x => x.calories).sort(), [70, 80, 95])
  assert.equal(new Set(copied.map(x => x.id)).size, 3)
  await clickName(/^白飯.*70 kcal/)
  await clickName(/^刪除$/)
  assert.ok(document.querySelector('[role="dialog"][aria-label="刪除「白飯」？"]'))
  await clickName(/^取消$/)
  assert.equal(readPendingFoodLogs(user, yesterday)?.length, 2)
  await click(menu())
  await clickName(/^刪除$/)
  assert.ok(document.querySelector('[role="dialog"][aria-label="刪除午餐的 2 筆紀錄？"]'))
  const confirm = button(/^刪除$/)
  await act(async () => { confirm.click(); confirm.click() })
  assert.deepEqual(readPendingFoodLogs(user, yesterday), [])
  await reload(yesterday)
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 0)
  assert.ok(!menu() || menu().disabled)
  await render(today, null)
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 1)
  await render(today, 'different-fixture-account')
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 1)
  await render(today)
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 3)

  const bundle = { todayStr: today, checkins: sourceRows, dayPlansByDate: {}, fallbackTargets: { calories: 1900, protein_g: 80 },
    calorieBankEnabled: false, weeklyPlanId: null }
  writeCache('record', user, [today], { userId: user, data: bundle })
  t.mock.module('@/features/record/record-data-loader', { namedExports: { loadRecordPageData: async () => bundle } })
  const { default: RecordPage } = await import('@/features/record/RecordPageClient')
  let finishSession!: () => void
  sessionWait = new Promise<void>(resolve => { finishSession = resolve })
  await act(async () => root.render(<RecordPage />))
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 0, 'wait for the actual session even with a cached account')
  await act(async () => finishSession())
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 3, 'authenticated owner can resume their pending meals')
  signedIn = false
  await act(async () => root.render(<RecordPage key="signed-out" />))
  assert.equal(document.querySelectorAll('.v2-record-food-row').length, 0)
  assert.equal(routes.at(-1), '/login')
})
