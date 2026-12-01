import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

// Exercise the installed Supabase browser client and BetterBit callback together.
// Only outbound HTTP is replaced; the verifier cookie, SDK initialization,
// exchange and subsequent account verification all run through the real code.
test('a returning web user completes a PKCE callback exactly once', async context => {
  const dom = new JSDOM('', { url: 'https://betterbit.test/login' })
  const serviceUrl = 'https://oauth-fixture.supabase.co'
  const anonKey = 'fixture-publishable-key'
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: {} }
  const exp = Math.floor(Date.now() / 1000) + 3600
  const token = [
    Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: user.id, aud: user.aud, exp })).toString('base64url'),
    Buffer.from('fixture-signature').toString('base64url'),
  ].join('.')
  const session = { access_token: token, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, user }
  process.env.NEXT_PUBLIC_SUPABASE_URL = serviceUrl
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = anonKey
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, location: dom.window.location,
    localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
    BroadcastChannel: undefined,
  })
  let exchanges = 0
  let verified = false
  context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    assert.equal(url.origin, serviceUrl)
    if (url.pathname === '/auth/v1/token') {
      exchanges++
      assert.equal(url.searchParams.get('grant_type'), 'pkce')
      const body = JSON.parse(String(init?.body))
      assert.equal(body.auth_code, 'fixture-code')
      assert.ok(body.code_verifier)
      return Response.json(session)
    }
    if (url.pathname === '/auth/v1/user') {
      verified = true
      return Response.json(user)
    }
    assert.equal(url.pathname, '/rest/v1/user_profiles')
    return Response.json({ display_name: 'Fixture', onboarding_completed: true })
  })
  const { createBrowserClient } = await import('@supabase/ssr')
  const initiator = createBrowserClient(serviceUrl, anonKey, { isSingleton: false })
  const { error, data } = await initiator.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: 'https://betterbit.test/auth/callback', skipBrowserRedirect: true },
  })
  assert.ifError(error)
  assert.equal(new URL(data.url!).searchParams.get('redirect_to'), 'https://betterbit.test/auth/callback')
  assert.ok(dom.window.document.cookie.includes('code-verifier'))
  const callback = 'https://betterbit.test/auth/callback?code=fixture-code'
  dom.reconfigure({ url: callback })
  try {
    const { completeOAuthCallback } = await import('./auth-service')
    const [first, second] = await Promise.all([completeOAuthCallback(callback), completeOAuthCallback(callback)])
    assert.equal(first.user.id, user.id)
    assert.equal(first.nextPath, '/dashboard')
    assert.equal(second.user.id, first.user.id)
    assert.equal(exchanges, 1)
    assert.equal(verified, true)
    assert.ok(!dom.window.document.cookie.includes('code-verifier'))
  } finally {
    await initiator.auth.stopAutoRefresh()
    const { createClient } = await import('../supabase/client')
    await createClient().auth.stopAutoRefresh()
    dom.window.close()
  }
})
