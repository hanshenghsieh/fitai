import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'
import { NextRequest } from 'next/server'
let failed = false
let previous: unknown[] = []
const recorded: unknown[][] = []
const log = { id: 'photo-route', name: '測試餐', source: 'photo', user_declared: true, logged_at: '2026-12-10T04:00:00Z' }
const supabase = { from(table: string) { return {
  select() { return this }, eq() { return this },
  maybeSingle: async () => ({ data: table === 'daily_checkins' ? { notes: JSON.stringify({ user_memory: { food_logs_today: previous } }) } : null, error: null }),
  upsert() { return this },
  single: async () => failed ? { data: null, error: { message: 'write failed' } } : { data: { checkin_date: '2026-12-10', notes: JSON.stringify({ user_memory: { food_logs_today: [log] } }) }, error: null },
} } }
before(() => {
  mock.module('@/lib/api/auth', { namedExports: { requireApiUser: async () => ({ ok: true, user: { id: 'isolated-user' }, supabase }) } })
  mock.module('@/lib/supabase/server', { namedExports: { createAdminClient: () => ({}) } })
  mock.module('@/lib/observability/capture-error', { namedExports: { captureError: () => {} } })
})
test('write failures and legacy client reports cannot count as persisted meals', async () => {
  const real = await import('./persisted-meals')
  mock.module('@/lib/analytics/persisted-meals', { namedExports: { newlySavedMeals: real.newlySavedMeals, recordPersistedMeals: async (logs: unknown[]) => { recorded.push(logs) } } })
  const { PATCH } = await import('@/app/api/checkin/route')
  const request = () => new NextRequest('https://fixture.invalid/api/checkin', { method: 'PATCH', body: JSON.stringify({ notes: JSON.stringify({ user_memory: { food_logs_today: [log] } }) }) })
  failed = true
  assert.equal((await PATCH(request())).status, 500)
  assert.equal(recorded.length, 0)
  failed = false
  assert.equal((await PATCH(request())).status, 200)
  assert.deepEqual(recorded, [[log]])
  previous = [log]
  assert.equal((await PATCH(request())).status, 200)
  assert.equal(recorded.length, 1)
  const { POST } = await import('@/app/api/analytics/track/route')
  for (const name of ['meal_log_succeeded', 'first_meal_logged']) {
    const response = await POST(new NextRequest('https://fixture.invalid/api/analytics/track', { method: 'POST', body: JSON.stringify({ name, properties: { source: 'photo' } }) }))
    assert.equal((await response.json()).code, 'REQUIRES_PERSISTED_CHECKIN')
  }
})
