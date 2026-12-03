import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { JSDOM } from 'jsdom'

let dom: JSDOM
let login: () => Promise<never>
let register: () => Promise<Response>
before(() => {
  dom = new JSDOM('<main id="test"></main>', { url: 'https://betterbit.test/login' })
  Object.assign(globalThis, { window: dom.window, self: dom.window, document: dom.window.document,
    HTMLInputElement: dom.window.HTMLInputElement, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  mock.module('@/lib/auth/auth-service', { namedExports: {
    AuthCancelledError: class extends Error {},
    signInWithEmail: () => login(), signInWithApple: () => login(), signInWithGoogle: () => login(),
    NATIVE_AUTH_CALLBACK_URL: 'betterbit://auth/callback',
  } })
  mock.module('@/lib/api/client', { namedExports: { apiFetch: () => register() } })
  mock.module('@/lib/supabase/client', { namedExports: {
    isCapacitorNative: () => false, createClient: () => ({ auth: {} }),
  } })
})
after(() => dom.window.close())

test('email forms keep a readable button while waiting and an inline error after a failed request', async () => {
  const { createElement, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: Login } = await import('@/app/login/page')
  const { default: Register } = await import('@/app/register/page')
  for (const [Page, waiting] of [[Login, '登入中'], [Register, '建立帳號中']] as const) {
    const root = createRoot(document.querySelector('main')!)
    const deferred = Promise.withResolvers<never>()
    login = () => deferred.promise
    register = () => deferred.promise
    try {
      await act(async () => root.render(createElement(Page)))
      for (const [id, value] of [['email', 'fixture@example.test'], ['password', 'fixture-password']]) {
        const input = document.getElementById(id) as HTMLInputElement
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!
        await act(async () => { setter.call(input, value); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
      }
      const button = document.querySelector<HTMLButtonElement>('button[type="submit"]')!
      await act(async () => button.click())
      assert.equal(button.disabled, true)
      assert.ok(button.textContent.includes(waiting))
      assert.equal(button.getAttribute('aria-busy'), 'true')
      await act(async () => deferred.reject(new Error('invalid login credentials')))
      assert.ok(document.querySelector('[role="alert"]')?.textContent)
      assert.equal(button.disabled, false)
      if (Page === Login) assert.equal(document.querySelector('a[href="/forgot-password"]')?.textContent, '忘記密碼？')
    } finally { await act(async () => root.unmount()) }
  }
})

test('reset form accepts an email, offers another attempt, and rejects a bare reset page', async () => {
  let requests = 0
  mock.module('@/lib/auth/password-recovery', { namedExports: {
    EXPIRED_RECOVERY: '重設連結已過期', hasPasswordRecovery: async () => false,
    requestPasswordRecovery: async (email: string, redirect: string) => {
      assert.equal(email, 'fixture@example.test')
      assert.equal(redirect, 'https://betterbit.test/auth/callback')
      requests++
    },
    updateRecoveredPassword: () => { throw new Error('unexpected password change') },
  } })
  const { createElement, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: Forgot } = await import('@/app/forgot-password/page')
  dom.reconfigure({ url: 'https://betterbit.test/forgot-password?step=reset' })
  const root = createRoot(document.querySelector('main')!)
  try {
    await act(async () => root.render(createElement(Forgot)))
    assert.match(document.querySelector('[role="alert"]')!.textContent, /過期/)
    assert.equal(document.querySelector('input[type="password"]'), null)
    assert.ok(document.querySelector('a[href="/support"]'))
    const email = document.querySelector<HTMLInputElement>('input[type="email"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(email, 'fixture@example.test')
      email.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
    assert.equal(requests, 1)
    assert.match(document.querySelector('[role="status"]')!.textContent, /查看收件匣與垃圾郵件/)
    assert.doesNotMatch(document.querySelector('[role="status"]')!.textContent, /已寄|已發送|會收到/)
    assert.ok(document.querySelector('a[href="/support"]'))
    await act(async () => document.querySelector<HTMLButtonElement>('button[type="button"]')!.click())
    assert.equal(document.querySelector<HTMLInputElement>('input[type="email"]')!.value, 'fixture@example.test')
  } finally { await act(async () => root.unmount()) }
})
