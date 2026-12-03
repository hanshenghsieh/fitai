import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { POST } from '@/app/api/food-preview/route'
import { claimPublicFoodReview, clearPublicFoodReview, rememberPublicFood } from '@/lib/public-food-preview'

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
    await click('自煮番茄炒蛋')
    const ingredients = '番茄150g＋生雞蛋2顆＋橄欖油5g'
    assert.equal(calls.at(-1), ingredients)
    const searchInput = body.querySelector<HTMLInputElement>('input[type=search]')!
    assert.equal(searchInput.value, ingredients)
    assert.match(body.textContent, /全部所列食材/)
    assert.match(body.textContent, /216 kcal/)
    assert.match(body.textContent, /蛋白質 13.8 g/)
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(searchInput, ingredients + '，我吃一半')
      searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    await click('查詢')
    assert.match(body.textContent, /食用一半/)
    assert.match(body.textContent, /108 kcal/)
    await click('半碗白飯')
    assert.match(body.textContent, /98 kcal/)
    assert.match(body.querySelector('[role=status]')!.textContent, /白飯，75 g，98 大卡/)
    const full = [...body.querySelectorAll('label')].find(l => l.textContent.trim() === '150 g')!.querySelector('input')!
    await act(async () => full.click())
    assert.match(body.textContent, /195 kcal/)
    assert.equal(dom.window.sessionStorage.length, 0)
    const login = body.querySelector('a[href="/login"]')!
    login.addEventListener('click', e => e.preventDefault())
    await act(async () => (login as HTMLAnchorElement).click())
    for (let attempt = 0; !dom.window.sessionStorage.length && attempt < 100; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    const selected = claimPublicFoodReview('signed-in-user')
    assert.equal(selected?.query, '白飯 150g')
    assert.equal(selected?.id, 'p0-bb_p0_0281')
    assert.deepEqual(claimPublicFoodReview('signed-in-user'), selected)
    clearPublicFoodReview(selected!)
    assert.equal(claimPublicFoodReview('signed-in-user'), null)
    const typeQuery = (value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(searchInput, value)
      searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    const submit = () => act(async () => {
      searchInput.form!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))
    })
    const longQuery = '熟白飯100g、'.repeat(45) + '橄欖油5g，我吃一半'
    await typeQuery(longQuery)
    assert.equal(searchInput.maxLength, -1)
    assert.equal(searchInput.value, longQuery)
    assert.equal(searchInput.getAttribute('aria-invalid'), 'true')
    assert.match(body.querySelector('[role=status]')!.textContent, /縮短到 360 字內/)
    const callsBefore = calls.length
    await submit()
    assert.equal(calls.length, callsBefore)
    assert.doesNotMatch(body.textContent, /kcal|暫時無法/)
    await typeQuery('白飯 100g')
    await submit()
    assert.match(body.textContent, /找到 1 個品項/)
    await click('白飯')
    assert.match(body.textContent, /130 kcal/)
    await typeQuery('不存在食物XYZ4297')
    await click('查詢')
    assert.match(body.textContent, /沒有找到可比對份量/)
    assert.doesNotMatch(body.textContent, /kcal/)
    simulateFailure = true
    await click('查詢')
    assert.match(body.textContent, /暫時無法查詢/)
    assert.doesNotMatch(body.textContent, /沒有找到/)
    simulateFailure = false
    await click('重新查詢')
    assert.match(body.textContent, /沒有找到可比對份量/)
    simulateFailure = true
    await click('半碗白飯')
    assert.match(body.textContent, /暫時無法查詢/)
    simulateFailure = false
    await click('重新查詢')
    assert.match(body.textContent, /98 kcal/)
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})

test('handoff survives a cached dashboard remount, isolates accounts and ignores stale cleanup', t => {
  const dom = new JSDOM('', { url: 'https://example.invalid/' })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: dom.window.sessionStorage })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
    dom.window.close()
  })
  const sharedRecipe = '番茄100g＋'.repeat(29) + '生雞蛋2顆，我吃一半'
  const sharedId = 'recipe-' + sharedRecipe
  assert.ok(sharedId.length > 200)
  rememberPublicFood(sharedRecipe, sharedId)
  const shared = claimPublicFoodReview('home-cook')
  assert.equal(shared?.query, sharedRecipe)
  assert.equal(shared?.id, sharedId)
  clearPublicFoodReview(shared!)
  rememberPublicFood('摩斯漢堡 熱狗堡 0.5份', 'mos-tw-M000035')
  assert.equal(claimPublicFoodReview(''), null)
  const initial = claimPublicFoodReview('account-A')!
  assert.equal(initial.query, '摩斯漢堡 熱狗堡 0.5份')
  assert.deepEqual(claimPublicFoodReview('account-A'), initial)
  assert.equal(claimPublicFoodReview('account-B'), null)
  assert.equal(claimPublicFoodReview('account-A'), null)
  rememberPublicFood('白飯 150g', 'rice')
  const replacement = claimPublicFoodReview('account-B')!
  clearPublicFoodReview(initial)
  assert.deepEqual(claimPublicFoodReview('account-B'), replacement)
  clearPublicFoodReview(replacement)
  assert.equal(claimPublicFoodReview('account-B'), null)
  rememberPublicFood('白飯 150g', 'rice', 'already-signed-in-A')
  assert.equal(claimPublicFoodReview('account-B'), null)
  rememberPublicFood('白飯 150g', 'rice')
  clearPublicFoodReview()
  assert.equal(claimPublicFoodReview('account-C'), null)
})
