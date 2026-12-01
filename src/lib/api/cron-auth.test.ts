import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { getCronAuthorizationHeader, isAuthorizedCronRequest } from './cron-auth'

const TEST_SECRET = 'test-only-cron-secret-not-a-live-credential'
const TEST_AUTHORIZATION = `Bearer ${TEST_SECRET}`
let originalSecret: string | undefined

beforeEach(() => { originalSecret = process.env.CRON_SECRET })
afterEach(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET
  else process.env.CRON_SECRET = originalSecret
})

const deniedCases = [
  { name: 'missing configuration and header', secret: undefined, authorization: undefined },
  { name: 'missing configuration and Bearer undefined', secret: undefined, authorization: 'Bearer undefined' },
  { name: 'empty configuration', secret: '', authorization: 'Bearer ' },
  { name: 'whitespace configuration', secret: '  ', authorization: 'Bearer   ' },
  { name: 'literal undefined configuration', secret: 'undefined', authorization: 'Bearer undefined' },
  { name: 'literal null configuration', secret: 'null', authorization: 'Bearer null' },
  { name: 'redacted configuration', secret: '[SENSITIVE]', authorization: 'Bearer [SENSITIVE]' },
  { name: 'configured secret but missing header', secret: TEST_SECRET, authorization: undefined },
  { name: 'wrong credential', secret: TEST_SECRET, authorization: 'Bearer wrong' },
  { name: 'bare credential without Bearer', secret: TEST_SECRET, authorization: TEST_SECRET },
  { name: 'wrong authorization scheme', secret: TEST_SECRET, authorization: `Basic ${TEST_SECRET}` },
] as const

function setSecret(secret: string | undefined) {
  if (secret === undefined) delete process.env.CRON_SECRET
  else process.env.CRON_SECRET = secret
}

describe('cron authorization fails closed', () => {
  for (const example of deniedCases) {
    it(`rejects ${example.name}`, () => {
      setSecret(example.secret)
      const headers = new Headers(example.authorization === undefined ? {} : { authorization: example.authorization })
      assert.equal(isAuthorizedCronRequest({ headers }), false)
    })
  }

  it('requires the exact configured nonempty Bearer credential', () => {
    process.env.CRON_SECRET = TEST_SECRET
    assert.equal(getCronAuthorizationHeader(), TEST_AUTHORIZATION)
    assert.equal(isAuthorizedCronRequest({ headers: new Headers({ authorization: TEST_AUTHORIZATION }) }), true)
  })
})

type RouteName = 'weekly-regen' | 'scheduled' | 'send' | 'confirm-email'
type Handler = (request: Request) => Promise<Response>
type Call = [string, ...unknown[]]
const routes: Record<RouteName, string> = {
  'weekly-regen': 'src/app/api/cron/weekly-regen/route.ts',
  scheduled: 'src/app/api/cron/send-scheduled-notifications/route.ts',
  send: 'src/app/api/send-notifications/route.ts',
  'confirm-email': 'src/app/api/auth/confirm-email/route.ts',
}
const compiledRoutes = new Map<RouteName, string>()

// Compile the actual handlers, replacing only external side-effect dependencies.
// No Supabase, Firebase, HTTP server, live notification or cron job is invoked.
async function routeHarness(route: RouteName, options: {
  withData?: boolean
  hour?: number
  minute?: number
  appUrl?: string
  fetchResponse?: (url: string, init: RequestInit) => Response | Promise<Response>
} = {}) {
  const calls: Call[] = []
  const supabase = {
    from(table: string) {
      calls.push(['from', table])
      const result = { data: !options.withData ? [] : (
        table === 'push_tokens' ? [{ user_id: 'test-user', token: 'test-push-token' }]
          : table === 'user_profiles' ? [{ id: 'test-user' }]
            : table === 'weekly_plans' ? { plan_data: { days: Array.from({ length: 7 }, () => ({})) } }
              : null
      ), error: null }
      return {
        select(...args: unknown[]) { calls.push(['select', ...args]); return this },
        eq(...args: unknown[]) { calls.push(['eq', ...args]); return this },
        gt(...args: unknown[]) { calls.push(['gt', ...args]); return this },
        async single() { return result },
        then(resolve: (value: typeof result) => unknown) { return Promise.resolve(result).then(resolve) },
      }
    },
  }
  const dependencies = {
    async createClient() { calls.push(['cookieClient']); return supabase },
    async createServiceClient() { calls.push(['serviceClient']); return supabase },
    async triggerPlanRegeneration(...args: unknown[]) { calls.push(['regenerate', ...args]); return { ok: true } },
    getFirebaseMessaging() {
      calls.push(['firebase'])
      return { async sendEachForMulticast(payload: unknown) { calls.push(['send', payload]); return {} } }
    },
    absoluteUrl: (path: string) => `https://example.test${path}`,
    getAppUrl: () => options.appUrl ?? 'https://example.test',
    pickZaiJianLine: () => ({ text: 'Test notification', subtext: 'Test only' }),
    jsonWithCors: (data: unknown, _req: Request, init?: ResponseInit) => Response.json(data, init),
    handleCorsOptions: () => new Response(null, { status: 204 }),
  }
  if (!compiledRoutes.has(route)) {
    const stubs: Record<string, string> = {
      '@/lib/supabase/server': 'createClient,createServiceClient',
      '@/lib/plan-regen': 'triggerPlanRegeneration',
      '@/lib/firebase-admin': 'getFirebaseMessaging',
      '@/lib/app-url': 'absoluteUrl,getAppUrl',
      '@/lib/copy/zaijian': 'pickZaiJianLine',
      '@/lib/api/cors': 'jsonWithCors,handleCorsOptions',
    }
    const result = await build({
      absWorkingDir: fileURLToPath(new URL('../../../', import.meta.url)),
      entryPoints: [routes[route]], bundle: true, write: false,
      format: 'cjs', platform: 'node', packages: 'external',
      plugins: [{ name: 'cron-side-effect-doubles', setup(builder) {
        builder.onResolve({ filter: /^@\/lib\// }, args => stubs[args.path] ? { path: args.path, namespace: 'test-double' } : undefined)
        builder.onLoad({ filter: /.*/, namespace: 'test-double' }, args => ({
          contents: stubs[args.path].split(',').map(name => `export const ${name} = testDependencies.${name};`).join('\n'),
          loader: 'js',
        }))
      } }],
    })
    compiledRoutes.set(route, result.outputFiles[0].text)
  }
  const fixedTime = new Date(2026, 10, 9, options.hour ?? 3, options.minute ?? 0).getTime()
  class FixedDate extends Date {
    constructor(value?: string | number) { super(value ?? fixedTime) }
    static now() { return fixedTime }
  }
  const compiled = { exports: {} as Record<string, Handler> }
  new Function('require', 'module', 'exports', 'testDependencies', 'fetch', 'Date', compiledRoutes.get(route)!)(
    createRequire(import.meta.url), compiled, compiled.exports, dependencies,
    async (url: string, init: RequestInit) => {
      calls.push(['fetch', url, init])
      return options.fetchResponse?.(url, init) ?? Response.json({ success: true })
    }, FixedDate,
  )
  const request = (method: string, authorization?: string, body: object = {}) => {
    const req = new Request('https://example.test/test', {
      method, headers: authorization === undefined ? {} : { authorization },
    })
    req.json = async () => { calls.push(['parseBody']); return body }
    return req
  }
  return { handlers: compiled.exports, calls, request }
}

describe('scheduled routes reject before any work', () => {
  for (const [route, method] of [
    ['weekly-regen', 'GET'], ['scheduled', 'GET'], ['scheduled', 'POST'], ['send', 'POST'],
  ] as const) {
    for (const example of deniedCases) {
      it(`${route} ${method}: ${example.name} never reads data, parses a body or sends`, async () => {
        setSecret(example.secret)
        const { handlers, calls, request } = await routeHarness(route, { withData: true, hour: 7 })
        const response = await handlers[method](request(method, example.authorization, { type: 'breakfast', userId: 'test-user' }))
        assert.equal(response.status, 401)
        assert.deepEqual(calls, [])
      })
    }
  }

  it('allows authorized weekly regeneration using the existing service client', async () => {
    process.env.CRON_SECRET = TEST_SECRET
    const { handlers, calls, request } = await routeHarness('weekly-regen', { withData: true })
    const response = await handlers.GET(request('GET', TEST_AUTHORIZATION))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { processed: 1, succeeded: 1, week_start: '2026-11-09' })
    assert.equal(calls.filter(([kind]) => kind === 'serviceClient').length, 1)
    assert.equal(calls.filter(([kind]) => kind === 'regenerate').length, 1)
  })

  it('authorized notifications retain the cookie client and target user filter', async () => {
    process.env.CRON_SECRET = TEST_SECRET
    const { handlers, calls, request } = await routeHarness('send', { withData: true })
    const response = await handlers.POST(request('POST', TEST_AUTHORIZATION, { type: 'breakfast', userId: 'test-user' }))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { success: true, sent: 1 })
    assert.equal(calls.filter(([kind]) => kind === 'cookieClient').length, 1)
    assert.equal(calls.filter(([kind]) => kind === 'serviceClient').length, 0)
    assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'user_id' && call[2] === 'test-user'))
    assert.equal(calls.filter(([kind]) => kind === 'send').length, 1)
  })

  for (const [hour, minute, type] of [
    [7, 0, 'breakfast'], [12, 0, 'lunch'], [18, 30, 'dinner'], [19, 0, 'workout'], [21, 0, 'reminder'],
  ] as const) {
    it(`the ${type} internal caller forwards authorization without changing its recipient`, async () => {
      process.env.CRON_SECRET = TEST_SECRET
      const { handlers, calls, request } = await routeHarness('scheduled', { withData: true, hour, minute })
      const response = await handlers.GET(request('GET', TEST_AUTHORIZATION))
      assert.equal(response.status, 200)
      assert.equal(calls.filter(([kind]) => kind === 'cookieClient').length, 1)
      assert.equal(calls.filter(([kind]) => kind === 'serviceClient').length, 0)
      const outgoing = calls.filter(([kind]) => kind === 'fetch')
      assert.equal(outgoing.length, 1)
      assert.equal(outgoing[0][1], 'https://example.test/api/send-notifications')
      const init = outgoing[0][2] as RequestInit
      assert.equal(init.method, 'POST')
      assert.equal(init.redirect, 'error')
      assert.equal(new Headers(init.headers).get('authorization'), TEST_AUTHORIZATION)
      const body = JSON.parse(init.body as string)
      assert.equal(body.type, type)
      assert.equal(body.userId, 'test-user')
      assert.equal('authorization' in body, false)
    })
  }

  it('authorized manual scheduling uses the same worker', async () => {
    process.env.CRON_SECRET = TEST_SECRET
    const { handlers, calls, request } = await routeHarness('scheduled', { withData: true, hour: 7 })
    assert.equal((await handlers.POST(request('POST', TEST_AUTHORIZATION))).status, 200)
    assert.equal(calls.filter(([kind]) => kind === 'fetch').length, 1)
  })

  for (const appUrl of ['https://betterbit.app', 'https://betterbit.app/', 'https://www.betterbit.app']) {
    it(`calls www directly from ${appUrl}, preserving Bearer without a redirect`, async () => {
      process.env.CRON_SECRET = TEST_SECRET
      const { handlers, calls, request } = await routeHarness('scheduled', {
        withData: true, hour: 7, appUrl,
        fetchResponse: (url, init) => {
          // The real apex returns a redirect; the request must never reach it.
          if (new URL(url).hostname === 'betterbit.app') {
            return Response.redirect('https://www.betterbit.app/api/send-notifications', 308)
          }
          assert.equal(url, 'https://www.betterbit.app/api/send-notifications')
          assert.equal(new Headers(init.headers).get('authorization'), TEST_AUTHORIZATION)
          assert.equal(init.redirect, 'error')
          return Response.json({ success: true, sent: 1 })
        },
      })
      const response = await handlers.GET(request('GET', TEST_AUTHORIZATION))
      assert.equal(response.status, 200)
      assert.equal(calls.filter(([kind]) => kind === 'fetch').length, 1)
    })
  }

  for (const status of [401, 404, 500]) {
    it(`surfaces notification HTTP ${status} instead of reporting success`, async () => {
      process.env.CRON_SECRET = TEST_SECRET
      const { handlers, request } = await routeHarness('scheduled', {
        withData: true, hour: 7,
        fetchResponse: () => Response.json({ error: 'mock downstream failure' }, { status }),
      })
      const response = await handlers.GET(request('GET', TEST_AUTHORIZATION))
      assert.equal(response.status, 500)
      assert.deepEqual(await response.json(), { error: `Notification delivery failed (HTTP ${status})` })
    })
  }

  it('fails on an unexpected redirect without retrying or forwarding the credential', async () => {
    process.env.CRON_SECRET = TEST_SECRET
    const { handlers, calls, request } = await routeHarness('scheduled', {
      withData: true, hour: 7, appUrl: 'https://www.betterbit.app',
      fetchResponse: (_url, init) => {
        assert.equal(init.redirect, 'error')
        // Model fetch redirect:error: reject before any request to the new origin.
        throw new TypeError('unexpected redirect')
      },
    })
    const response = await handlers.POST(request('POST', TEST_AUTHORIZATION))
    assert.equal(response.status, 500)
    assert.deepEqual(await response.json(), { error: 'unexpected redirect' })
    const outgoing = calls.filter(([kind]) => kind === 'fetch')
    assert.equal(outgoing.length, 1)
    assert.equal(outgoing[0][1], 'https://www.betterbit.app/api/send-notifications')
  })
})

describe('retired email-confirmation shortcut', () => {
  it('returns 410 without reading userId, using service credentials or touching Auth', async () => {
    const { handlers, calls, request } = await routeHarness('confirm-email')
    const response = await handlers.POST(request('POST', TEST_AUTHORIZATION, { userId: 'another-user' }))
    assert.equal(response.status, 410)
    const body = await response.json()
    assert.equal(body.code, 'EMAIL_CONFIRM_ENDPOINT_RETIRED')
    assert.match(body.error, /Supabase Auth email verification/)
    assert.deepEqual(calls, [])
  })

  it('retains CORS preflight without any Auth mutation', async () => {
    const { handlers, calls, request } = await routeHarness('confirm-email')
    assert.equal((await handlers.OPTIONS(request('OPTIONS'))).status, 204)
    assert.deepEqual(calls, [])
  })
})
