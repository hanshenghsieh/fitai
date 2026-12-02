import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

test('native guests reach the public HTTPS catalog without a Supabase session or bearer token', async () => {
  const observed: Array<{ url: string; method: string; headers: Record<string, string>; data: unknown }> = []
  mock.module('@/lib/capacitor-native', { namedExports: { isCapacitorNative: () => true } })
  mock.module('@/lib/supabase/client', { namedExports: { createClient: () => { throw Error('unexpected auth access') } } })
  mock.module('@capacitor/core', { namedExports: { CapacitorHttp: { request: async (options: typeof observed[number]) => {
    observed.push(options)
    return { status: 200, headers: {}, url: options.url, data: '{"results":[]}' }
  } } } })
  const { fetchPublicFoodPreview } = await import('./client')
  const result = await fetchPublicFoodPreview('水煮蛋', new AbortController().signal)
  assert.equal(observed.length, 1)
  assert.equal(new URL(observed[0].url).protocol, 'https:')
  assert.equal(new URL(observed[0].url).pathname, '/api/food-preview')
  assert.equal(observed[0].method, 'POST')
  assert.equal(new Headers(observed[0].headers).has('authorization'), false)
  assert.deepEqual(observed[0].data, { query: '水煮蛋' })
  assert.deepEqual(await result.json(), { results: [] })
})
