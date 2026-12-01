import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { test, mock } from 'node:test'
import { JSDOM } from 'jsdom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import {
  claimOfflineMutation,
  enqueueCheckinMutation,
  getOfflineMutationStatusForUser,
  readOfflineMutationsForUser,
  requestOfflineMutationReplay,
} from '@/lib/offline-mutation-queue'

test('mounted web sync retries the latest meal edit after reconnecting, without another tap or navigation', async t => {
  const userId = 'fixture-user'
  const date = '2026-12-01'
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  let online = true
  Object.defineProperty(dom.window.navigator, 'onLine', { get: () => online })
  const globals = {
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    CustomEvent: dom.window.CustomEvent, Event: dom.window.Event, IS_REACT_ACT_ENVIRONMENT: true,
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  const session = { user: { id: userId }, access_token: 'fixture-token' }
  const auth = {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  }
  const authMock = mock.module('@/lib/supabase/client', { namedExports: { createClient: () => ({ auth }) } })
  t.after(() => authMock.restore())
  const { default: OfflineMutationSync } = await import('./OfflineMutationSync')
  const revisions: number[] = []
  let serverCalories: number | null = null
  let finishFirst!: () => void
  const responseGate = new Promise<void>(resolve => { finishFirst = resolve })
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit) => {
    assert.equal(new URL(String(input)).pathname, '/api/checkin')
    assert.equal(options.method, 'PATCH')
    const payload = JSON.parse(String(options.body))
    revisions.push(payload.entry_revision)
    if (revisions.length === 1) await responseGate
    serverCalories = payload.notes_patch.user_memory.food_logs_today[0].calories
    return Response.json({
      checkin: { checkin_date: payload.nutrition_date },
      confirmation: {
        status: 'confirmed', nutrition_date: payload.nutrition_date,
        idempotency_key: payload.idempotency_key, entry_revision: payload.entry_revision,
      },
    })
  })
  let root = createRoot(dom.window.document.getElementById('root')!)
  try {
    await act(async () => { root.render(createElement(OfflineMutationSync)) })
    const queueFood = (calories: number) => {
      enqueueCheckinMutation({
        userId,
        nutritionDate: date,
        payload: {
          notes_patch: {
            user_memory: {
              food_logs_today: [{
                id: 'fixture-meal', name: '酪梨蛋吐司', calories, protein_g: null,
                logged_at: date + 'T08:00:00Z', source: 'photo', user_declared: true,
              }],
            },
          },
        },
      })
      requestOfflineMutationReplay(userId)
    }
    online = false
    queueFood(420)
    assert.deepEqual(revisions, [])
    assert.equal(getOfflineMutationStatusForUser(userId).status, 'pending')
    online = true
    dom.window.dispatchEvent(new dom.window.Event('online'))
    await wait(10)
    assert.deepEqual(revisions, [1])
    queueFood(400)
    await wait(10)
    assert.deepEqual(revisions, [1], 'a newer write must not overtake the delayed first one')
    finishFirst()
    for (let i = 0; i < 30 && readOfflineMutationsForUser(userId).length; i++) await wait(10)
    assert.deepEqual(revisions, [1, 2])
    assert.equal(serverCalories, 400)
    assert.equal(getOfflineMutationStatusForUser(userId).status, null)

    // Recreate a page whose previous sender disappeared while awaiting a PATCH.
    await act(async () => root.unmount())
    queueFood(380)
    const saved = readOfflineMutationsForUser(userId)[0]!
    claimOfflineMutation(saved.id, userId, new Date(Date.now() - 59_850))
    root = createRoot(dom.window.document.getElementById('root')!)
    await act(async () => { root.render(createElement(OfflineMutationSync)) })
    for (let i = 0; i < 75 && readOfflineMutationsForUser(userId).length; i++) await wait(10)
    assert.equal(serverCalories, 380)
    assert.equal(getOfflineMutationStatusForUser(userId).status, null)
  } finally {
    finishFirst()
    await act(async () => root.unmount())
    dom.window.close()
  }
})
