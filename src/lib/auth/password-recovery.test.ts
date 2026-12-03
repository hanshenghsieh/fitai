import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

// Run the actual Supabase SDK. Substitute HTTP only: no message is sent.
for (const native of [false, true]) test(`${native ? 'native' : 'web'} recovery verifies PKCE, binds the update and consumes the local ticket`, async t => {
  const dom = new JSDOM('', { url: 'https://betterbit.test/forgot-password' })
  if (native) Object.defineProperty(dom.window, 'Capacitor', { value: { isNativePlatform: () => true } })
  const callback = native ? 'betterbit://auth/callback' : 'https://betterbit.test/auth/callback'
  const url = 'https://recovery-fixture.supabase.co'
  process.env.NEXT_PUBLIC_SUPABASE_URL = url
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'fixture-publishable-key'
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, location: dom.window.location,
    localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, BroadcastChannel: undefined })
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {} }
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: user.id, exp, aud: user.aud })).toString('base64url'),
    Buffer.from('fixture-signature').toString('base64url'),
  ].join('.')
  const session = { access_token: token, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, user }
  let exchanges = 0
  let updates = 0
  let mailStatus = 200
  let challenge = ''
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : String(input))
    assert.equal(path.origin, url)
    if (path.pathname === '/auth/v1/recover') {
      assert.equal(path.searchParams.get('redirect_to'), callback)
      const body = JSON.parse(String(init?.body))
      assert.equal(body.code_challenge_method, 's256')
      challenge = body.code_challenge
      return Response.json(mailStatus === 200 ? {} : { code: 'user_not_found', msg: 'missing' }, { status: mailStatus })
    }
    if (path.pathname === '/auth/v1/token') {
      exchanges++
      assert.equal(path.searchParams.get('grant_type'), 'pkce')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.auth_code, 'single-use-test-code')
      const { createHash } = await import('node:crypto')
      assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), challenge)
      return Response.json(session)
    }
    assert.equal(path.pathname, '/auth/v1/user')
    if (init?.method === 'PUT') {
      updates++
      assert.equal(JSON.parse(String(init.body)).password, 'new-fixture-password')
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token)
    }
    return Response.json(user)
  })
  const { requestPasswordRecovery, updateRecoveredPassword, hasPasswordRecovery } = await import('./password-recovery')
  const { completeOAuthCallback, callbackDestination } = await import('./auth-service')
  const { createClient } = await import('../supabase/client')
  try {
    await assert.rejects(updateRecoveredPassword('ordinary-session'), /過期/)
    mailStatus = 400
    await requestPasswordRecovery('unknown@example.test', callback)
    mailStatus = 200
    await requestPasswordRecovery('fixture@example.test', callback)
    assert.equal(await hasPasswordRecovery(), false)
    const callbackUrl = callback + '?code=single-use-test-code'
    if (!native) dom.reconfigure({ url: callbackUrl })
    dom.window.sessionStorage.setItem('bb_food_logs_previous', 'old account fixture')
    const [first, second] = await Promise.all([completeOAuthCallback(callbackUrl), completeOAuthCallback(callbackUrl)])
    assert.equal(callbackDestination(first), '/forgot-password?step=reset')
    assert.equal(callbackDestination(second), callbackDestination(first))
    assert.equal(exchanges, 1)
    assert.equal(dom.window.sessionStorage.getItem('bb_food_logs_previous'), null)
    assert.equal(await hasPasswordRecovery(), true)
    const current = Date.now()
    const clock = t.mock.method(Date, 'now', () => current + 16 * 60 * 1000)
    await assert.rejects(updateRecoveredPassword('expired-password'), /過期/)
    clock.mock.restore()
    const getSession = t.mock.method(createClient().auth, 'getSession', async () => ({ data: { session: { ...session, access_token: 'different-session' } }, error: null }))
    await assert.rejects(updateRecoveredPassword('wrong-session-password'), /過期/)
    getSession.mock.restore()
    await assert.rejects(completeOAuthCallback(callbackUrl))
    await updateRecoveredPassword('new-fixture-password')
    assert.equal(await hasPasswordRecovery(), false)
    await assert.rejects(updateRecoveredPassword('replayed-password'), /過期/)
    assert.equal(updates, 1)
  } finally {
    await createClient().auth.stopAutoRefresh()
    dom.window.close()
  }
})
