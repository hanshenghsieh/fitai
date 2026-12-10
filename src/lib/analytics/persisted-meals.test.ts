import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newlySavedMeals, recordPersistedMeals } from './persisted-meals'
import type { FoodLogEntry } from '@/lib/banks/types'
const photo = { id: 'photo-1', name: '測試餐點', source: 'photo', user_declared: true, nutrition_status: 'estimated', nutrition_confidence: 'C' } as FoodLogEntry

test('only newly persisted IDs count; edits, deletion, duplicate payload rows do not', () => {
  assert.deepEqual(newlySavedMeals([], [photo, photo]), [photo])
  assert.deepEqual(newlySavedMeals([photo], [{ ...photo, calories: 100 }]), [])
  assert.deepEqual(newlySavedMeals([photo], []), [])
  assert.deepEqual(newlySavedMeals([], [{ ...photo, user_declared: false } as unknown as FoodLogEntry]), [])
})
test('concurrent retries produce stable per-user IDs and contain no raw food/health/photo data', async () => {
  const saved = new Map<string, Record<string, unknown>>()
  const supabase = { from: () => ({
    upsert: async (rows: { id: string }[], opts: unknown) => {
      assert.deepEqual(opts, { onConflict: 'id', ignoreDuplicates: true })
      for (const row of rows) if (!saved.has(row.id)) saved.set(row.id, row)
      return { error: null }
    },
    select() { return this }, eq() { return this }, maybeSingle: async () => ({ data: { id: 'first' } }),
  }) } as never
  const options = { supabase, userId: 'user-a', occurredAt: new Date('2026-12-10T04:00:00Z') }
  await Promise.all([recordPersistedMeals([photo], options), recordPersistedMeals([photo], options)])
  assert.equal(saved.size, 1)
  const row = [...saved.values()][0]
  assert.equal(row.event_name, 'meal_log_succeeded')
  assert.deepEqual(row.properties, { source: 'photo', meal_type: 'other', nutrition_status: 'estimated', match_type: 'unknown', confidence_bucket: 'low', persisted: true, food_log_id: 'photo-1' })
  await recordPersistedMeals([photo], { ...options, userId: 'user-b' })
  assert.equal(saved.size, 2)
})
test('storage/analytics error is not silently reported as successful', async () => {
  const supabase = { from: () => ({ upsert: async () => ({ error: { message: 'unavailable' } }) }) } as never
  await assert.rejects(recordPersistedMeals([photo], { supabase, userId: 'user-a' }), /unavailable/)
})
