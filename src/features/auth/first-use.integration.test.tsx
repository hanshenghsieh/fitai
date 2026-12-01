import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { JSDOM, VirtualConsole } from 'jsdom'

const user = { id: 'fixture-user', app_metadata: { provider: 'email' } }
const session = { access_token: 'fixture-token', user }
const writes: Array<{ table: string; operation: string; value: Record<string, unknown> }> = []
const requests: string[] = []
let dom: JSDOM
let generateFails = true

function tableQuery(table: string) {
  let operation = 'select'
  const query = {
    eq: () => query,
    order: () => query,
    limit: () => query,
    select: () => query,
    upsert(value: Record<string, unknown>) {
      operation = 'upsert'
      writes.push({ table, operation, value })
      return query
    },
    update(value: Record<string, unknown>) {
      operation = 'update'
      writes.push({ table, operation, value })
      return query
    },
    insert(value: Record<string, unknown>) {
      writes.push({ table, operation: 'insert', value })
      return Promise.resolve({ error: null })
    },
    single: async () => ({ data: { id: user.id, onboarding_completed: operation === 'update' } }),
    maybeSingle: async () => ({
      data: table === 'weekly_plans'
        ? { generation_status: 'completed', plan_data: { days: [{}] } }
        : { id: 'fixture-goal' },
    }),
    then(resolve: (result: unknown) => void) {
      const previousGoal = writes.some(write => write.table === 'goals')
      return Promise.resolve({ data: previousGoal ? [{ id: 'fixture-goal' }] : [], error: null }).then(resolve)
    },
  }
  return query
}

before(() => {
  dom = new JSDOM('<main id="app"></main>', {
    url: 'https://fixture.invalid/onboarding?login=1',
    virtualConsole: new VirtualConsole(),
  })
  Object.assign(globalThis, {
    window: dom.window,
    self: dom.window,
    document: dom.window.document,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  mock.module('@/lib/supabase/client', { namedExports: {
    isCapacitorNative: () => false,
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session } }),
        getUser: async () => ({ data: { user } }),
        signInWithPassword: async () => ({ error: new Error('Temporary sign-in failure') }),
      },
      from: tableQuery,
    }),
  } })
  mock.module('@/lib/api/client', { namedExports: {
    apiUrl: (path: string) => path,
    apiFetch: async (path: string) => {
      requests.push(path)
      if (path === '/api/analytics/track') return Response.json({})
      if (path === '/api/auth/register') return Response.json({ userId: user.id })
      assert.equal(path, '/api/generate-plan')
      if (generateFails) {
        generateFails = false
        return Response.json({ error: '請再試一次' }, { status: 503 })
      }
      return Response.json({ week_start: '2026-11-30', data: { days: [{ date: '2026-11-30' }] } })
    },
  } })
})
after(() => dom.window.close())

test('first-run form validates in place and can finish after a temporary plan error without duplicating the goal', async () => {
  const { createElement, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: Onboarding } = await import('@/app/onboarding/page')
  const container = document.querySelector('#app')!
  const root = createRoot(container)
  const button = (label: string) => {
    const found = [...container.querySelectorAll('button')].find(el => el.textContent.trim() === label)
    assert.ok(found, 'Missing button: ' + label)
    return found
  }
  const setInput = async (id: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>('#' + id)!
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  try {
    await act(async () => root.render(createElement(Onboarding)))
    assert.equal(container.querySelector('h1')?.textContent, '設定我的計畫')
    await act(async () => button('男').click())
    await setInput('age', '0')
    await setInput('height', '172')
    await setInput('weight', '72.3')
    assert.equal(button('下一步').disabled, true)
    assert.match(container.querySelector('[role="alert"]')!.textContent, /年齡/)
    await setInput('age', '32')
    await act(async () => button('下一步').click())
    await act(async () => button('下一步').click())
    assert.equal(button('開始我的計畫').disabled, true)
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
    await act(async () => button('開始我的計畫').click())
    assert.equal(button('開始我的計畫').disabled, false)
    assert.ok(!writes.some(write => write.value.onboarding_completed === true))
    await act(async () => button('開始我的計畫').click())
    assert.equal(requests.filter(path => path === '/api/generate-plan').length, 2)
    assert.equal(writes.filter(write => write.table === 'goals' && write.operation === 'insert').length, 1)
    assert.equal(writes.filter(write => write.value.onboarding_completed === true).length, 1)
  } finally {
    await act(async () => root.unmount())
  }
})

test('an interrupted sign-in after successful signup offers login without creating the account again', async () => {
  const { createElement, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: Register } = await import('@/app/register/page')
  const container = document.querySelector('#app')!
  const root = createRoot(container)
  try {
    await act(async () => root.render(createElement(Register)))
    assert.equal(container.querySelector('h1')?.textContent, '建立免費帳號')
    assert.equal(container.querySelector<HTMLInputElement>('#name')!.required, false)
    for (const [id, value] of [['email', 'fixture@example.test'], ['password', 'fixture-password']]) {
      const input = container.querySelector<HTMLInputElement>('#' + id)!
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!
      await act(async () => {
        setter.call(input, value)
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      })
    }
    const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')!
    await act(async () => submit.click())
    assert.equal(submit.disabled, true)
    assert.match(container.querySelector('[role=status]')!.textContent, /帳號已建立/)
    assert.ok(container.querySelector('a[href="/login"]'))
    await act(async () => container.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })))
    assert.equal(requests.filter(path => path === '/api/auth/register').length, 1)
  } finally {
    await act(async () => root.unmount())
  }
})
