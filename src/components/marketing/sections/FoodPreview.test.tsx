import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { POST } from '@/app/api/food-preview/route'
import { takePublicFoodReview } from '@/lib/public-food-preview'

test('a visitor compares actual portions, opens sign-in explicitly, and sees distinct no-match and outage states', async t => {
  const dom = new JSDOM('<main></main>', { url: 'https://example.invalid/' })
  const calls: string[] = []
  let simulateFailure = false
  const request = async (url: string, options: RequestInit) => {
    assert.equal(url, '/api/food-preview')
    assert.equal(options.credentials, 'omit')
    calls.push(JSON.parse(options.body as string).query)
    if (simulateFailure) throw new Error('offline')
    return POST(new Request('https://example.invalid' + url, options))
  }
  for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
    sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, fetch: request, IS_REACT_ACT_ENVIRONMENT: true })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else Reflect.deleteProperty(globalThis, key) })
  }
  const { createRoot } = await import('react-dom/client')
  const { default: FoodPreview } = await import('./FoodPreview')
  const root = createRoot(dom.window.document.querySelector('main')!)
  const body = dom.window.document.body
  const click = async (label: string) => {
    const btn = [...body.querySelectorAll('button')].find(b => b.textContent.trim() === label)!
    await act(async () => btn.click())
  }
  try {
    await act(async () => root.render(<FoodPreview />))
    assert.deepEqual(calls, [])
    await click('半碗白飯'); await click('白飯')
    assert.match(body.textContent, /98 kcal/)
    const full = [...body.querySelectorAll('label')].find(l => l.textContent.trim() === '150 g')!.querySelector('input')!
    await act(async () => full.click())
    assert.match(body.textContent, /195 kcal/)
    assert.equal(dom.window.sessionStorage.length, 0)
    const login = body.querySelector('a[href="/login"]')!
    login.addEventListener('click', e => e.preventDefault())
    await act(async () => (login as HTMLAnchorElement).click())
    assert.deepEqual(takePublicFoodReview(), { query: '白飯 150g', id: 'p0-bb_p0_0281' })
    assert.equal(takePublicFoodReview(), null)
    const input = body.querySelector('input[type=search]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, '不存在食物XYZ4297')
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    await click('查詢')
    assert.match(body.textContent, /沒有找到可比對份量/)
    assert.doesNotMatch(body.textContent, /kcal/)
    simulateFailure = true
    await click('查詢')
    assert.match(body.textContent, /暫時無法查詢/)
    assert.doesNotMatch(body.textContent, /沒有找到/)
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
