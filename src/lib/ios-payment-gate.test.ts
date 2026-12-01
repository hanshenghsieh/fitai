import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { isAppleIapEnabled } from './apple-iap-config'
import {
  hasIosPlatformCookie,
  isCapacitorUserAgent,
  resolvePremiumPaymentSurface,
  shouldBlockExternalPaymentsOnServer,
  shouldBlockExternalSubscriptionManagementOnServer,
  shouldShowExternalSubscriptionManagementClient,
  shouldBypassSubscriptionPaywallClient,
  shouldGrantFullAccessPreIap,
  shouldShowAppleIapClient,
} from './ios-payment-gate'

describe('ios-payment-gate', () => {
  it('detects Capacitor user agent', () => {
    assert.equal(isCapacitorUserAgent('Mozilla/5.0 Capacitor iOS'), true)
    assert.equal(isCapacitorUserAgent('Mozilla/5.0 Safari'), false)
  })

  it('detects iOS platform cookie', () => {
    assert.equal(hasIosPlatformCookie('session=1; bb_native_ios=1'), true)
    assert.equal(hasIosPlatformCookie('session=1'), false)
  })

  it('blocks external payments for iOS cookie header', () => {
    const headers = new Headers({ cookie: 'bb_native_ios=1' })
    assert.equal(shouldBlockExternalPaymentsOnServer(headers), true)
  })

  it('blocks external payments for x-betterbit-platform ios', () => {
    const headers = new Headers({ 'x-betterbit-platform': 'ios' })
    assert.equal(shouldBlockExternalPaymentsOnServer(headers), true)
  })

  it('grants full access pre-IAP for iOS cookie header when IAP disabled', () => {
    const prev = process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
    process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = 'false'
    try {
      const headers = new Headers({ cookie: 'bb_native_ios=1' })
      assert.equal(shouldGrantFullAccessPreIap(headers), true)
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
      else process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = prev
    }
  })

  it('keeps free full access even when stale Apple IAP env is enabled', () => {
    const prev = process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
    process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = 'true'
    try {
      const headers = new Headers({ cookie: 'bb_native_ios=1' })
      assert.equal(shouldGrantFullAccessPreIap(headers), true)
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
      else process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = prev
    }
  })

  it('blocks new external payments on plain web while the product is free', () => {
    const prevSafe = process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE
    const prevIap = process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
    process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE = 'false'
    process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = 'false'
    try {
      const headers = new Headers({
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0',
      })
      assert.equal(shouldBlockExternalPaymentsOnServer(headers), true)
    } finally {
      if (prevSafe === undefined) delete process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE
      else process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE = prevSafe
      if (prevIap === undefined) delete process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
      else process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = prevIap
    }
  })

  it('reports Apple IAP enabled from env', () => {
    const prev = process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
    process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = 'true'
    try {
      assert.equal(isAppleIapEnabled(), true)
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
      else process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = prev
    }
  })

  it('preserves legacy web cancellation even with stale review flags, but blocks iOS Stripe', () => {
    const prev = process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE
    process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE = 'true'
    try {
      assert.equal(shouldBlockExternalPaymentsOnServer(new Headers()), true)
      assert.equal(shouldBlockExternalSubscriptionManagementOnServer(new Headers()), false)
      for (const headers of [
        new Headers({ 'x-betterbit-platform': 'ios' }),
        new Headers({ cookie: 'bb_native_ios=1' }),
        new Headers({ 'user-agent': 'betterbit-ios' }),
      ]) {
        assert.equal(shouldBlockExternalSubscriptionManagementOnServer(headers), true)
      }
      assert.equal(shouldShowExternalSubscriptionManagementClient(), false)
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE
      else process.env.NEXT_PUBLIC_APP_STORE_SAFE_MODE = prev
    }
  })

  it('retains management links and explains that free access is not cancellation', () => {
    const ui = readFileSync(new URL('../components/premium/PremiumFreeScreen.tsx', import.meta.url), 'utf8')
    assert.match(ui, /https:\/\/apps\.apple\.com\/account\/subscriptions/)
    assert.match(ui, /shouldShowExternalSubscriptionManagementClient/)
    assert.match(ui, /apiFetch\('\/api\/billing-portal', \{ method: 'POST' \}\)/)
    assert.match(ui, /免費開放不會自動取消既有訂閱/)
    assert.match(ui, /開啟管理頁不會立即取消/)
    assert.doesNotMatch(ui, /purchaseAppleIap|create-subscription/)
  })

  it('does not show Apple IAP UI on server', () => {
    assert.equal(shouldShowAppleIapClient(), false)
  })

  it('bypasses paywalls even when stale Apple IAP env is enabled', () => {
    const prev = process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
    process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = 'true'
    try {
      // server/no window → shouldShowAppleIapClient false, but bypass must not waive paywall solely due to IAP flag
      assert.equal(shouldBypassSubscriptionPaywallClient(), true)
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED
      else process.env.NEXT_PUBLIC_APPLE_IAP_ENABLED = prev
    }
  })

  it('routes IAP-enabled native users to Apple paywall before informational fallback', () => {
    assert.equal(
      resolvePremiumPaymentSurface({
        showAppleIap: true,
        hideExternalPayments: true,
      }),
      'apple_iap'
    )
    assert.equal(
      resolvePremiumPaymentSurface({
        showAppleIap: false,
        hideExternalPayments: true,
      }),
      'informational'
    )
    assert.equal(
      resolvePremiumPaymentSurface({
        showAppleIap: false,
        hideExternalPayments: false,
      }),
      'stripe'
    )
  })
})

// Exercise the real route handler with in-memory auth/query/Stripe doubles.
// This never contacts a payment provider or writes to a customer account.
async function billingRouteHarness(options: { authenticated?: boolean; subscription?: object | null; route?: 'checkout' } = {}) {
  const calls: Array<[string, ...unknown[]]> = []
  const query = {
    select(...args: unknown[]) { calls.push(['select', ...args]); return this },
    eq(...args: unknown[]) { calls.push(['eq', ...args]); return this },
    not(...args: unknown[]) { calls.push(['not', ...args]); return this },
    in(...args: unknown[]) { calls.push(['in', ...args]); return this },
    order(...args: unknown[]) { calls.push(['order', ...args]); return this },
    limit(...args: unknown[]) { calls.push(['limit', ...args]); return this },
    async maybeSingle() {
      return {
        data: options.subscription === undefined
          ? { stripe_customer_id: 'cus_test', stripe_subscription_id: 'sub_test' }
          : options.subscription,
        error: null,
      }
    },
  }
  const dependencies = {
    rejectStripeLoad: options.route === 'checkout',
    createCustomerIfNotExists: () => { throw new Error('Unexpected customer creation') },
    createCheckoutSession: () => { throw new Error('Unexpected checkout creation') },
    async requireApiUser() {
      calls.push(['auth'])
      return options.authenticated === false
        ? { ok: false, response: Response.json({ error: 'Unauthorized' }, { status: 401 }) }
        : { ok: true, user: { id: 'signed-in-user' }, supabase: { from(table: string) { calls.push(['from', table]); return query } } }
    },
    jsonWithCors: (data: unknown, _request: Request, init?: ResponseInit) => Response.json(data, init),
    handleCorsOptions: () => new Response(null, { status: 204 }),
    getAppUrl: () => 'https://www.betterbit.app',
    shouldBlockExternalSubscriptionManagementOnServer,
    shouldBlockExternalPaymentsOnServer,
    stripe: { billingPortal: { sessions: { async create(payload: unknown) {
      calls.push(['stripe', payload])
      return { url: 'https://billing.stripe.com/p/session/test' }
    } } } },
  }
  const stubs: Record<string, string> = {
    '@/lib/api/auth': 'requireApiUser',
    '@/lib/api/cors': 'jsonWithCors,handleCorsOptions',
    '@/lib/app-url': 'getAppUrl',
    '@/lib/ios-payment-gate': 'shouldBlockExternalSubscriptionManagementOnServer,shouldBlockExternalPaymentsOnServer',
    '@/lib/stripe': 'stripe,createCustomerIfNotExists,createCheckoutSession',
  }
  const result = await build({
    absWorkingDir: fileURLToPath(new URL('../../', import.meta.url)),
    entryPoints: [options.route === 'checkout' ? 'src/app/api/create-subscription/route.ts' : 'src/app/api/billing-portal/route.ts'],
    bundle: true, write: false, format: 'cjs', platform: 'node',
    plugins: [{ name: 'billing-test-dependencies', setup(builder) {
      builder.onResolve({ filter: /^@\/lib\// }, args => stubs[args.path] ? { path: args.path, namespace: 'test-double' } : undefined)
      builder.onLoad({ filter: /.*/, namespace: 'test-double' }, args => ({
        contents: (args.path === '@/lib/stripe' ? 'if (testDependencies.rejectStripeLoad) throw new Error("Stripe must not load for free checkout");\n' : '') + stubs[args.path].split(',').map(name => `export const ${name} = testDependencies.${name};`).join('\n'),
        loader: 'js',
      }))
    } }],
  })
  const compiled = { exports: {} as { POST(request: Request): Promise<Response> } }
  new Function('require', 'module', 'exports', 'testDependencies', result.outputFiles[0].text)(
    createRequire(import.meta.url), compiled, compiled.exports, dependencies
  )
  return { post: compiled.exports.POST, calls }
}

describe('free billing portal', () => {
  it('rejects checkout before importing Stripe or contacting auth, even with no Stripe key', async () => {
    const { post, calls } = await billingRouteHarness({ route: 'checkout' })
    const response = await post(new Request('https://www.betterbit.app/api/create-subscription', { method: 'POST' }))
    assert.equal(response.status, 410)
    assert.equal((await response.json()).code, 'PRODUCT_IS_FREE')
    assert.equal(calls.length, 0)
  })

  it('opens only a cancellation flow for the authenticated user, not the full paid portal', async () => {
    const { post, calls } = await billingRouteHarness()
    const response = await post(new Request('https://www.betterbit.app/api/billing-portal', { method: 'POST' }))
    assert.equal(response.status, 200)
    assert.deepEqual(calls.find(call => call[0] === 'eq'), ['eq', 'user_id', 'signed-in-user'])
    assert.ok(calls.some(call => call[0] === 'not' && call[1] === 'stripe_subscription_id'))
    assert.deepEqual(calls.find(call => call[0] === 'stripe')?.[1], {
      customer: 'cus_test',
      return_url: 'https://www.betterbit.app/settings/premium',
      flow_data: {
        type: 'subscription_cancel',
        subscription_cancel: { subscription: 'sub_test' },
        after_completion: { type: 'redirect', redirect: { return_url: 'https://www.betterbit.app/settings/premium' } },
      },
    })
  })

  it('does not create a portal session without authentication or a legacy subscription', async () => {
    for (const options of [{ authenticated: false }, { subscription: null }]) {
      const { post, calls } = await billingRouteHarness(options)
      const response = await post(new Request('https://www.betterbit.app/api/billing-portal', { method: 'POST' }))
      assert.equal(response.status, 'authenticated' in options ? 401 : 404)
      assert.equal(calls.some(call => call[0] === 'stripe'), false)
    }
  })

  it('keeps Stripe management outside the native iOS shell', async () => {
    const { post, calls } = await billingRouteHarness()
    const response = await post(new Request('https://www.betterbit.app/api/billing-portal', {
      method: 'POST', headers: { 'x-betterbit-platform': 'ios' },
    }))
    assert.equal(response.status, 403)
    assert.equal(calls.length, 0)
  })
})
