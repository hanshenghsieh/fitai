import { NextRequest } from 'next/server'
import { requireApiUser } from '@/lib/api/auth'
import { handleCorsOptions, jsonWithCors } from '@/lib/api/cors'
import { getAppUrl } from '@/lib/app-url'
import { shouldBlockExternalSubscriptionManagementOnServer } from '@/lib/ios-payment-gate'
import { BETTERBIT_FREE_ACCESS } from '@/lib/free-access'

export async function OPTIONS(request: NextRequest) {
  return handleCorsOptions(request)
}

export async function POST(req: NextRequest) {
  if (shouldBlockExternalSubscriptionManagementOnServer(req.headers)) {
    return jsonWithCors(
      { error: 'iOS App 請在 App Store 管理訂閱', code: 'USE_APPLE_IAP' },
      req,
      { status: 403 }
    )
  }

  try {
    const auth = await requireApiUser(req)
    if (!auth.ok) return auth.response
    const { user, supabase } = auth

    let query = supabase
      .from('subscriptions')
      .select('stripe_customer_id, stripe_subscription_id')
      .eq('user_id', user.id)
      .not('stripe_customer_id', 'is', null)

    if (BETTERBIT_FREE_ACCESS) {
      query = query
        .not('stripe_subscription_id', 'is', null)
        .in('status', ['active', 'trialing', 'past_due', 'unpaid', 'paused'])
    }

    const { data: sub, error } = await query
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) throw error

    if (!sub?.stripe_customer_id) {
      return jsonWithCors({ error: '找不到可管理的網頁訂閱；若透過 Apple 訂閱，請到 App Store 管理。' }, req, { status: 404 })
    }

    const appUrl = getAppUrl()
    const returnUrl = `${appUrl}/settings/premium`
    const { stripe } = await import('@/lib/stripe')
    const session = await stripe.billingPortal.sessions.create({
      customer: sub.stripe_customer_id,
      return_url: returnUrl,
      // A cancellation flow hides the rest of the portal, so the free release
      // cannot accidentally offer paid plan changes through legacy management.
      ...(BETTERBIT_FREE_ACCESS ? {
        flow_data: {
          type: 'subscription_cancel' as const,
          subscription_cancel: { subscription: sub.stripe_subscription_id! },
          after_completion: {
            type: 'redirect' as const,
            redirect: { return_url: returnUrl },
          },
        },
      } : {}),
    })

    return jsonWithCors({ url: session.url }, req)
  } catch (err) {
    console.error('Billing portal error:', err)
    return jsonWithCors(
      { error: err instanceof Error ? err.message : 'Failed to open portal' },
      req,
      { status: 500 }
    )
  }
}
