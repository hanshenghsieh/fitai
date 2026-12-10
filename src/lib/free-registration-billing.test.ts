import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { build } from 'esbuild'

type Call = [string, ...unknown[]]
type Handler = (request: Request) => Promise<Response>

// All credentials, users and network responses below are in-memory test doubles.
// The real CORS helpers and free-access flag are used; no live Auth/Stripe calls.
async function compileWithDoubles<T>(
  entry: string,
  stubs: Record<string, string>,
  dependencies: object,
  env: Record<string, string> = {},
  fetchDouble: (url: string, init: RequestInit) => Promise<Response> = async () => {
    throw new Error('Unexpected network access')
  },
): Promise<T> {
  const result = await build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
    entryPoints: [entry], bundle: true, write: false,
    format: 'cjs', platform: 'node', packages: 'external',
    plugins: [{ name: 'free-registration-side-effect-doubles', setup(builder) {
      builder.onResolve({ filter: /^(@\/lib\/|@capacitor\/)/ }, args => stubs[args.path] ? { path: args.path, namespace: 'test-double' } : undefined)
      builder.onLoad({ filter: /.*/, namespace: 'test-double' }, args => ({
        contents: args.path === '@/lib/stripe'
          ? 'throw new Error("Stripe must not load in the free reward flow"); export const stripe = {};'
          : stubs[args.path].split(',').map(name => `export const ${name} = testDependencies.${name};`).join('\n'),
        loader: 'js',
      }))
    } }],
  })
  const compiled = { exports: {} as T }
  new Function('require', 'module', 'exports', 'testDependencies', 'process', 'fetch', 'console', result.outputFiles[0].text)(
    createRequire(import.meta.url), compiled, compiled.exports, dependencies,
    { env }, fetchDouble, { log() {}, info() {}, warn() {}, error() {} },
  )
  return compiled.exports
}

describe('free product retires the old paid-plan reward', () => {
  it('answers before loading Stripe, authenticating or reading/writing data, even without keys', async () => {
    const calls: Call[] = []
    const handlers = await compileWithDoubles<{ GET: Handler; OPTIONS: Handler }>(
      'src/app/api/check-free-upgrade/route.ts',
      { '@/lib/api/auth': 'requireApiUser', '@/lib/stripe': 'stripe', '@/lib/checkin-utils': 'countQualifiedDaysInMonth' },
      {
        requireApiUser() { calls.push(['auth']); throw new Error('Unexpected auth/data access') },
        countQualifiedDaysInMonth() { calls.push(['rewardCalculation']); throw new Error('Unexpected reward calculation') },
      },
    )
    const response = await handlers.GET(new Request('https://example.test/api/check-free-upgrade', {
      headers: { origin: 'capacitor://localhost' },
    }))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), 'capacitor://localhost')
    const body = await response.json()
    assert.equal(body.code, 'PRODUCT_IS_FREE')
    assert.equal(body.freeAccess, true)
    assert.equal(body.qualifies, false)
    assert.equal(body.rewardProgramActive, false)
    assert.match(body.message, /全部功能已免費開放/)
    assert.doesNotMatch(body.message, /下月免費升級|還差.*天|請訂閱/)
    assert.equal('remainingDays' in body, false)
    assert.deepEqual(calls, [])
    const preflight = await handlers.OPTIONS(new Request('https://example.test/api/check-free-upgrade', {
      method: 'OPTIONS', headers: { origin: 'https://www.betterbit.app' },
    }))
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://www.betterbit.app')
    assert.deepEqual(calls, [])
  })
})

async function registrationHarness(options: { profileFailure?: boolean; missingConfig?: boolean } = {}) {
  const calls: Call[] = []
  const handlers = await compileWithDoubles<{ POST: Handler }>(
    'src/app/api/auth/register/route.ts',
    {
      '@/lib/supabase/server': 'createAdminClient',
      '@/lib/analytics/track-server': 'trackServer',
      '@/lib/observability/capture-error': 'captureError',
    },
    {
      createAdminClient() { calls.push(['analyticsClient']); return {} },
      async trackServer(event: unknown) { calls.push(['analytics', event]) },
      captureError() { calls.push(['captureError']) },
    },
    options.missingConfig ? {} : {
      NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'not-a-real-test-key',
    },
    async (url, init) => {
      const path = new URL(url).pathname
      calls.push(['fetch', path, init.method, init.body ? JSON.parse(init.body as string) : null])
      if (path === '/auth/v1/admin/users' && init.method === 'POST') {
        return Response.json({ id: 'test-user', email: 'test@example.test' })
      }
      if (path === '/rest/v1/user_profiles') {
        return options.profileFailure ? new Response('Profile unavailable', { status: 500 }) : new Response(null, { status: 204 })
      }
      if (path === '/auth/v1/admin/users/test-user' && init.method === 'DELETE') {
        return new Response(null, { status: 204 })
      }
      throw new Error('Unexpected registration request')
    },
  )
  const request = (body: object) => new Request('https://example.test/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json', origin: 'capacitor://localhost' }, body: JSON.stringify(body),
  })
  return { handlers, calls, request }
}

describe('email registration no longer creates trial analytics', () => {
  it('preserves account/profile creation and account_created, without trial_started', async () => {
    const { handlers, calls, request } = await registrationHarness()
    const response = await handlers.POST(request({ email: 'test@example.test', password: 'test-password', displayName: 'Test User' }))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), 'capacitor://localhost')
    assert.deepEqual(await response.json(), { userId: 'test-user', email: 'test@example.test' })
    assert.deepEqual(calls.filter(([kind]) => kind === 'fetch'), [
      ['fetch', '/auth/v1/admin/users', 'POST', { email: 'test@example.test', password: 'test-password', email_confirm: true, user_metadata: { display_name: 'Test User' } }],
      ['fetch', '/rest/v1/user_profiles', 'POST', { id: 'test-user', display_name: 'Test User' }],
    ])
    assert.deepEqual(calls.filter(([kind]) => kind === 'analytics'), [
      ['analytics', { name: 'account_created', properties: { auth_method: 'email', platform: 'unknown' } }],
    ])
  })

  it('lets a new user register without a nickname', async () => {
    const { handlers, calls, request } = await registrationHarness()
    const response = await handlers.POST(request({ email: ' test@example.test ', password: 'test-password' }))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).email, 'test@example.test')
    assert.equal(calls.filter(([kind]) => kind === 'analytics').length, 1)
  })

  it('still rejects incomplete fields before any network or analytics', async () => {
    const { handlers, calls, request } = await registrationHarness()
    assert.equal((await handlers.POST(request({ email: 'test@example.test' }))).status, 400)
    assert.deepEqual(calls, [])
  })

  it('still fails closed without the server configuration', async () => {
    const { handlers, calls, request } = await registrationHarness({ missingConfig: true })
    assert.equal((await handlers.POST(request({ email: 'test@example.test', password: 'test-password', displayName: 'Test User' }))).status, 500)
    assert.deepEqual(calls, [])
  })

  it('still rolls back a failed profile bootstrap and reports no creation/trial event', async () => {
    const { handlers, calls, request } = await registrationHarness({ profileFailure: true })
    const response = await handlers.POST(request({ email: 'test@example.test', password: 'test-password', displayName: 'Test User' }))
    assert.equal(response.status, 400)
    assert.ok(calls.some(call => call[1] === '/auth/v1/admin/users/test-user' && call[2] === 'DELETE'))
    assert.equal(calls.filter(([kind]) => kind === 'analytics').length, 0)
  })
})

async function authServiceHarness(options: { provider: 'google' | 'apple' | 'email'; existing?: boolean; invalidUser?: boolean }) {
  const calls: Call[] = []
  const user = { id: 'test-user', app_metadata: { provider: options.provider }, user_metadata: { name: 'Test User' } }
  const session = { user }
  const query = {
    select() { return this },
    eq() { return this },
    async maybeSingle() { return { data: options.existing ? { display_name: 'Existing name', onboarding_completed: true } : null, error: null } },
    insert(data: unknown) { calls.push(['insertProfile', data]); return this },
    async single() { return { data: { onboarding_completed: false }, error: null } },
    update() { throw new Error('Existing nonblank profile must not be overwritten') },
  }
  const client = {
    auth: {
      async exchangeCodeForSession() { calls.push(['exchange']); return { data: { session }, error: null } },
      async signInWithPassword() { calls.push(['passwordSignIn']); return { data: { session }, error: null } },
      async getSession() { calls.push(['verifySession']); return { data: { session }, error: null } },
      async getUser() { calls.push(['verifyUser']); return { data: { user: options.invalidUser ? null : user }, error: null } },
    },
    from(table: string) { assert.equal(table, 'user_profiles'); calls.push(['profile']); return query },
  }
  const service = await compileWithDoubles<{
    completeOAuthCallback(url: string): Promise<{ nextPath: string; user: typeof user }>
    signInWithEmail(email: string, password: string): Promise<{ nextPath: string }>
  }>('src/lib/auth/auth-service.ts', {
    '@capacitor/app': 'App', '@capacitor/core': 'Capacitor,registerPlugin',
    '@/lib/apple-iap-client': 'configureAppleIap',
    '@/lib/clear-user-local-state': 'clearUserLocalState',
    '@/lib/supabase/client': 'createClient,isCapacitorNative',
    '@/lib/analytics/track-client': 'trackClient,detectAnalyticsPlatform',
  }, {
    App: {}, Capacitor: {}, registerPlugin: () => ({}),
    createClient: () => client, isCapacitorNative: () => false,
    clearUserLocalState() { calls.push(['clearLocalState']) },
    async configureAppleIap() { calls.push(['configureOptionalIap']) },
    trackClient(event: unknown) { calls.push(['analytics', event]) },
    detectAnalyticsPlatform: () => 'web',
  })
  return { service, calls }
}

describe('OAuth onboarding and existing login remain unchanged without new trials', () => {
  for (const provider of ['google', 'apple'] as const) {
    it(`${provider} verifies identity and creates an onboarding profile with only account_created`, async () => {
      const { service, calls } = await authServiceHarness({ provider })
      const result = await service.completeOAuthCallback('https://example.test/auth/callback?code=test-only-code')
      assert.equal(result.nextPath, '/onboarding')
      assert.equal(result.user.id, 'test-user')
      assert.deepEqual(calls.slice(0, 3).map(([kind]) => kind), ['exchange', 'verifySession', 'verifyUser'])
      assert.deepEqual(calls.filter(([kind]) => kind === 'insertProfile'), [
        ['insertProfile', { id: 'test-user', display_name: 'Test User', onboarding_completed: false }],
      ])
      assert.deepEqual(calls.filter(([kind]) => kind === 'analytics'), [
        ['analytics', { name: 'account_created', properties: { auth_method: provider, platform: 'web' } }],
      ])
    })
  }

  it('existing email users still reach the dashboard without profile overwrite or signup analytics', async () => {
    const { service, calls } = await authServiceHarness({ provider: 'email', existing: true })
    assert.equal((await service.signInWithEmail('test@example.test', 'test-password')).nextPath, '/dashboard')
    assert.deepEqual(calls.slice(0, 3).map(([kind]) => kind), ['passwordSignIn', 'verifySession', 'verifyUser'])
    assert.equal(calls.filter(([kind]) => kind === 'insertProfile' || kind === 'analytics').length, 0)
  })

  it('a failed identity verification still blocks profile creation and analytics', async () => {
    const { service, calls } = await authServiceHarness({ provider: 'google', invalidUser: true })
    await assert.rejects(service.completeOAuthCallback('https://example.test/auth/callback?code=test-only-code'), /無法驗證登入身分/)
    assert.equal(calls.filter(([kind]) => kind === 'profile' || kind === 'insertProfile' || kind === 'analytics').length, 0)
  })
})

async function analyticsHarness(authenticated = true) {
  const calls: Call[] = []
  const handlers = await compileWithDoubles<{ POST: Handler; OPTIONS: Handler }>(
    'src/app/api/analytics/track/route.ts',
    {
      '@/lib/api/auth': 'requireApiUser',
      '@/lib/supabase/server': 'createAdminClient',
      '@/lib/analytics/track-server': 'trackServer,recordFirstMealLoggedOnce',
      '@/lib/observability/capture-error': 'captureError',
    },
    {
      async requireApiUser() {
        calls.push(['auth'])
        return authenticated ? { ok: true, user: { id: 'test-user' } }
          : { ok: false, response: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
      },
      createAdminClient() { calls.push(['adminClient']); return {} },
      async trackServer(event: unknown) { calls.push(['analytics', event]) },
      async recordFirstMealLoggedOnce() { calls.push(['firstMeal']) },
      captureError() { calls.push(['captureError']) },
    },
  )
  const request = (name: string) => new Request('https://example.test/api/analytics/track', {
    method: 'POST', headers: { 'Content-Type': 'application/json', origin: 'capacitor://localhost' },
    body: JSON.stringify({ name, properties: {}, platform: 'ios' }),
  })
  return { handlers, calls, request }
}

describe('legacy trial analytics are safely acknowledged, not stored', () => {
  it('keeps authentication and CORS but does not create an admin client or event', async () => {
    const { handlers, calls, request } = await analyticsHarness()
    const response = await handlers.POST(request('trial_started'))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('access-control-allow-origin'), 'capacitor://localhost')
    assert.deepEqual(await response.json(), { received: true, ignored: true, code: 'PRODUCT_IS_FREE' })
    assert.deepEqual(calls, [['auth']])
  })

  it('does not use the ignored event to bypass authentication', async () => {
    const { handlers, calls, request } = await analyticsHarness(false)
    assert.equal((await handlers.POST(request('trial_started'))).status, 401)
    assert.deepEqual(calls, [['auth']])
  })

  it('still rejects invalid event names without an admin client', async () => {
    const { handlers, calls, request } = await analyticsHarness()
    assert.equal((await handlers.POST(request('unknown_test_event'))).status, 400)
    assert.deepEqual(calls, [['auth']])
  })

  it('preserves ordinary account-created analytics', async () => {
    const { handlers, calls, request } = await analyticsHarness()
    assert.equal((await handlers.POST(request('account_created'))).status, 200)
    assert.deepEqual(calls, [
      ['auth'], ['adminClient'], ['analytics', { name: 'account_created', properties: {} }],
    ])
  })

  it('requires a persisted checkin instead of trusting a client first-meal signal', async () => {
    const { handlers, calls, request } = await analyticsHarness()
    const response = await handlers.POST(request('first_meal_logged'))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).code, 'REQUIRES_PERSISTED_CHECKIN')
    assert.deepEqual(calls, [['auth']])
  })
})

describe('subscription reads preserve real billing without retired rewards', () => {
  async function subscriptionHarness(subscription: object | null, authenticated = true) {
    const calls: Call[] = []
    const query = {
      select() { return this },
      eq(...args: unknown[]) { calls.push(['eq', ...args]); return this },
      order() { return this }, limit() { return this },
      async single() { return { data: subscription, error: null } },
    }
    const handlers = await compileWithDoubles<{ GET: Handler }>(
      'src/app/api/get-subscription/route.ts',
      { '@/lib/api/auth': 'requireApiUser', '@/lib/checkin-utils': 'countQualifiedDaysInMonth' },
      {
        async requireApiUser() {
          calls.push(['auth'])
          return authenticated ? { ok: true, user: { id: 'test-user' }, supabase: {
            from(table: string) {
              calls.push(['from', table])
              assert.equal(table, 'subscriptions', 'free access must not read checkins for retired rewards')
              return query
            },
          } } : { ok: false, response: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
        },
        countQualifiedDaysInMonth() { calls.push(['rewardCalculation']); throw new Error('Retired reward must not be calculated') },
      },
    )
    return { handlers, calls }
  }

  for (const status of ['active', 'trialing', 'past_due', 'canceled']) {
    it(`preserves ${status} billing truth, rather than fabricating cancellation or changing trials`, async () => {
      const subscription = { status, stripe_subscription_id: 'sub_test_only', cancel_at_period_end: false }
      const { handlers, calls } = await subscriptionHarness(subscription)
      const response = await handlers.GET(new Request('https://example.test/api/get-subscription', {
        headers: { origin: 'https://www.betterbit.app' },
      }))
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('access-control-allow-origin'), 'https://www.betterbit.app')
      const body = await response.json()
      assert.deepEqual(body.subscription, subscription)
      assert.equal(body.freeAccess, true)
      assert.equal(body.rewardProgramActive, false)
      assert.deepEqual(body.freeUpgrade, { completedDays: 0, qualifies: false })
      assert.deepEqual(calls, [['auth'], ['from', 'subscriptions'], ['eq', 'user_id', 'test-user']])
    })
  }

  it('keeps null billing for a free user with no historical subscription', async () => {
    const { handlers } = await subscriptionHarness(null)
    const body = await (await handlers.GET(new Request('https://example.test/api/get-subscription'))).json()
    assert.equal(body.subscription, null)
    assert.deepEqual(body.freeUpgrade, { completedDays: 0, qualifies: false })
  })

  it('never reads subscriptions for an unauthenticated request', async () => {
    const { handlers, calls } = await subscriptionHarness(null, false)
    assert.equal((await handlers.GET(new Request('https://example.test/api/get-subscription'))).status, 401)
    assert.deepEqual(calls, [['auth']])
  })
})
