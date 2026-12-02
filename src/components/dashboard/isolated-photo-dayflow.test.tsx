import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { getNutritionDayKey, getPreviousNutritionDayKey } from '@/lib/timezone'
import { userMemoryForPersist, type UserMemoryMeta } from '@/lib/checkin-utils'
import type { FoodLogEntry } from '@/lib/banks/types'
import type { ComponentProps } from 'react'

test('a reviewed vegetable photo writes only on the save action, to the chosen day, and reopens intact', async (t) => {
  const dom = new JSDOM('<main></main>', { url: 'https://synthetic.invalid/dashboard' })
  const globals = Object.entries({
    window: dom.window,
    self: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    CustomEvent: dom.window.CustomEvent,
    localStorage: dom.window.localStorage,
    sessionStorage: dom.window.sessionStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const restore: (() => unknown)[] = []
  for (const [key, value] of globals) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    restore.push(() =>
      previous
        ? Object.defineProperty(globalThis, key, previous)
        : Reflect.deleteProperty(globalThis, key)
    )
  }
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } })
  )
  const capture = await import('@/lib/food-capture')
  const { createPhotoV2State } = await import('@/lib/nutrition/search-v2/photo-pipeline')
  const label = '炒青菜（葉菜類）'
  const picture = 'data:image/jpeg;base64,/9j/2Q=='
  t.mock.module('@/lib/food-capture', {
    namedExports: {
      ...capture,
      prepareFoodPhotoFile: async (file: File) => ({ file, previewUrl: picture }),
      uploadFoodPhotoFile: async () => ({ name: label, confidence: 0.8 }),
      fileToDataUrl: async () => picture,
      fetchPhotoMatch: async () => createPhotoV2State(label),
    },
  })
  t.mock.module('next/navigation', {
    namedExports: {
      usePathname: () => '/dashboard',
      useRouter: () => ({ push() {}, replace() {} }),
      useSearchParams: () => new URLSearchParams(),
    },
  })
  const { default: TodayOS } = await import('./TodayOS')
  const { createRoot } = await import('react-dom/client')
  const { writeFoodLogsSessionCache, readFoodLogsSessionCache } = await import(
    '@/lib/food-log-session-cache'
  )
  const { resolvePortionContextFromLog } = await import(
    '@/lib/nutrition/p0-common-foods/portion-context'
  )
  const { calculateHomeCookedMeal } = await import('@/lib/nutrition/home-cooked')
  const pickedDay = getPreviousNutritionDayKey(),
    returnDay = getNutritionDayKey()
  const writes: { date: string; count: number }[] = []
  const rows: { checkin_date: string; notes: string }[] = []
  const duplicates: FoodLogEntry[] = []
  const props: ComponentProps<typeof TodayOS> = {
    todayPlan: {
      date: returnDay,
      day: 1,
      daily_targets: { calories: 1900, protein_g: 100, carbs_g: 230, fat_g: 65, water_ml: 2000 },
      meals: [],
      workout: {
        type: 'rest',
        type_zh: '休息',
        warmup: [],
        main: [],
        cooldown: [],
        estimated_duration_mins: 0,
        calories_burned_est: 0,
      },
    },
    userMemory: { food_logs_today: [] },
    foodDna: { frequent: [] },
    dayOfWeek: 3,
    recentMissedDays: 0,
    dailyRolls: { daily_rolls_used: 0, seen_suggestion_ids: [] },
    mealSuggest: {},
    customEatOut: {},
    workoutDone: 0,
    workoutTotal: 0,
    onDiceApply() {},
    onOpenNutritionConfirmation: (entry: FoodLogEntry) => duplicates.push(entry),
    onLogFood: (logs: FoodLogEntry[], memory: UserMemoryMeta, context: { targetDate: string }) => {
      rows.push({
        checkin_date: context.targetDate,
        notes: JSON.stringify({ user_memory: userMemoryForPersist(memory) }),
      })
      writes.push({ date: context.targetDate, count: logs.length })
      writeFoodLogsSessionCache(logs, context.targetDate)
    },
  }
  const root = createRoot(dom.window.document.querySelector('main')!)
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    restore.forEach((fn) => fn())
  })
  await act(async () => root.render(createElement(TodayOS, props)))
  await act(async () => {
    dom.window.dispatchEvent(
      new dom.window.CustomEvent('betterbit:open-photo', {
        detail: { targetDate: pickedDay, source: 'record', targetMealSlot: 'meal2' },
      })
    )
  })
  const input = dom.window.document.querySelector('input[type=file]')!
  assert.ok(input, 'photo picker opened')
  Object.defineProperty(input, 'files', {
    value: [new dom.window.File(['synthetic photo'], 'meal.jpg', { type: 'image/jpeg' })],
  })
  await act(async () => input.dispatchEvent(new dom.window.Event('change', { bubbles: true })))
  const choose = async (label: string, value: string) => {
    const el = [...dom.window.document.querySelectorAll('label')]
      .find((l) => l.firstChild?.textContent?.startsWith(label))
      ?.querySelector('input,select')
    assert.ok(el, label)
    const isSelect = el.tagName === 'SELECT'
    const prototype = isSelect
      ? dom.window.HTMLSelectElement.prototype
      : dom.window.HTMLInputElement.prototype
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(el, value)
      el.dispatchEvent(new dom.window.Event(isSelect ? 'change' : 'input', { bubbles: true }))
    })
  }
  const click = async (label: string) => {
    const el = [...dom.window.document.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label
    )
    assert.ok(el && !el.disabled, label)
    await act(async () => el.click())
  }
  await choose('實際菜種', '青江菜')
  await choose('秤重方式', 'raw')
  await choose('這份蔬菜的淨重', '179.51')
  await choose('這份蔬菜的用油', 'weighed')
  await choose('油品', 'oi001')
  await choose('吃下的油量', '4.49')
  await click('用這份蔬菜記錄照片')
  assert.match(dom.window.document.body.textContent!, /確認食材與份量.*63 kcal/)
  assert.deepEqual(writes, [])
  await click('加入今日紀錄')
  assert.deepEqual(writes, [{ date: pickedDay, count: 1 }])
  assert.deepEqual(duplicates, [])
  assert.equal(readFoodLogsSessionCache(returnDay)?.length ?? 0, 0)
  const previous = readFoodLogsSessionCache(pickedDay)!
  assert.equal(previous.length, 1)
  assert.equal(previous[0].calories, 63)
  const reopened = resolvePortionContextFromLog(previous[0])
  assert.ok(reopened.kind === 'home_cooked')
  assert.deepEqual(
    reopened.draft.ingredients.map((x) => x.amount),
    [179.51, 4.49]
  )
  assert.equal(calculateHomeCookedMeal(reopened.draft)?.calories, 63)

  // Simulate a new session reopening the persisted check-in through the actual calendar and day view.
  dom.window.sessionStorage.clear()
  dom.window.localStorage.clear()
  const { default: RecordV2Screen } = await import('../record/RecordV2Screen')
  await act(async () =>
    root.render(
      <RecordV2Screen
        todayStr={returnDay}
        checkins={JSON.parse(JSON.stringify(rows))}
        dayPlansByDate={{}}
        fallbackTargets={{ calories: 1900, protein_g: 100 }}
        calorieBankEnabled={false}
        weeklyPlanId={null}
      />
    )
  )
  const recordedMeal = () =>
    [...dom.window.document.querySelectorAll('button')].filter((b) =>
      b.textContent.includes('生青江菜 179.51g')
    )
  const arrow = async (label: string) => {
    const b = dom.window.document.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')
    assert.ok(b && !b.disabled, label)
    await act(async () => b.click())
  }
  assert.equal(recordedMeal().length, 0)
  await arrow('前一天')
  assert.equal(recordedMeal().length, 1)
  assert.match(recordedMeal()[0].textContent, /63 kcal/)
  await arrow('後一天')
  assert.equal(recordedMeal().length, 0)
  await arrow('前一天')
  assert.equal(recordedMeal().length, 1)
  assert.match(recordedMeal()[0].textContent, /63 kcal/)
})
