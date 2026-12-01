import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'
import { NextRequest } from 'next/server'
import { handleCorsOptions } from './cors'

const previewHost = 'betterbit-generated-project.vercel.app'
const branchHost = 'betterbit-git-qa-project.vercel.app'
const canonical = 'https://www.betterbit.app'

before(() => {
  mock.module('@/lib/supabase/client', {
    namedExports: { createClient: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) },
  })
})

test('a browser submits the same photo to the API belonging to its current preview', async t => {
  const { uploadFoodPhotoFile } = await import('../food-capture')
  const { resolveApiBaseUrl } = await import('./client')
  const previous = {
    NEXT_PUBLIC_VERCEL_URL: process.env.NEXT_PUBLIC_VERCEL_URL,
    NEXT_PUBLIC_VERCEL_BRANCH_URL: process.env.NEXT_PUBLIC_VERCEL_BRANCH_URL,
    NEXT_PUBLIC_VERCEL_ENV: process.env.NEXT_PUBLIC_VERCEL_ENV,
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
  }
  t.after(() => {
    for (const [k, value] of Object.entries(previous)) {
      if (value == null) delete process.env[k]
      else process.env[k] = value
    }
  })
  Object.assign(process.env, {
    NEXT_PUBLIC_VERCEL_URL: previewHost, NEXT_PUBLIC_VERCEL_BRANCH_URL: branchHost,
    NEXT_PUBLIC_VERCEL_ENV: 'preview', NEXT_PUBLIC_API_BASE_URL: canonical,
  })
  let origin = 'https://' + previewHost
  let online = true
  const priorWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const priorNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: { get location() { return new URL(origin) }, setTimeout, clearTimeout },
  })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { get onLine() { return online } } })
  t.after(() => {
    if (priorWindow) Object.defineProperty(globalThis, 'window', priorWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    if (priorNavigator) Object.defineProperty(globalThis, 'navigator', priorNavigator)
    else Reflect.deleteProperty(globalThis, 'navigator')
  })
  const observed: string[] = []
  let failTransport = false
  let responseStatus = 200
  t.mock.method(globalThis, 'fetch', async (address: string, init: RequestInit) => {
    observed.push(address)
    const url = new URL(address)
    if (failTransport || url.origin !== origin) throw new TypeError('Failed to fetch')
    assert.equal(init.method, 'POST')
    assert.ok(init.body instanceof FormData)
    assert.equal((init.body.get('image') as File).name, 'fixture.jpg')
    return Response.json({ data: { items: [{ name: '熱狗堡', confidence: 'high' }] } }, { status: responseStatus })
  })
  const file = new File(['fixture'], 'fixture.jpg', { type: 'image/jpeg' })

  // The canonical server deliberately does not grant unrelated preview origins CORS access.
  const preflight = handleCorsOptions(new NextRequest(canonical + '/api/food-photo', {
    method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Headers': 'x-client-request-id' },
  }))
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), null)
  for (const host of [previewHost, branchHost]) {
    origin = 'https://' + host
    const result = await uploadFoodPhotoFile(file)
    assert.equal(result.name, '熱狗堡')
    assert.equal(observed.at(-1), origin + '/api/food-photo')
  }
  for (const other of ['https://unrelated-project.vercel.app', 'https://' + previewHost + '.example.com', 'https://' + previewHost + ':8443']) {
    assert.equal(resolveApiBaseUrl({ browserOrigin: other, native: false }), canonical)
  }
  assert.equal(resolveApiBaseUrl({ browserOrigin: 'https://' + previewHost, native: true }), canonical)
  process.env.NEXT_PUBLIC_VERCEL_ENV = 'production'
  assert.equal(resolveApiBaseUrl({ browserOrigin: 'https://' + previewHost, native: false }), canonical)
  process.env.NEXT_PUBLIC_VERCEL_ENV = 'preview'

  failTransport = true
  await assert.rejects(uploadFoodPhotoFile(file), { code: 'PHOTO_CONNECTION_ERROR', message: /照片辨識服務/ })
  online = false
  await assert.rejects(uploadFoodPhotoFile(file), { code: 'PHOTO_OFFLINE', message: /目前沒有網路/ })
  online = true
  failTransport = false
  responseStatus = 401
  await assert.rejects(uploadFoodPhotoFile(file), { code: 'PHOTO_AUTH_REQUIRED' })
  responseStatus = 503
  await assert.rejects(uploadFoodPhotoFile(file), { code: 'PHOTO_SERVER_ERROR' })
  assert.equal(observed.length, 6)
})
