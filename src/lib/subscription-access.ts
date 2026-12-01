import { differenceInDays } from 'date-fns'
import {
  APPLE_REVIEW_DEMO_EMAIL,
  type SubscriptionRecord,
  type SubscriptionSource,
} from '@/lib/subscription-types'
import { isAppleIapSubscriptionId } from '@/lib/apple-iap-store'
import { BETTERBIT_FREE_ACCESS } from '@/lib/free-access'

export const TRIAL_DAYS = 14

export interface AccessStatus {
  hasFullAccess: boolean
  isTrial: boolean
  isSubscribed: boolean
  trialDaysLeft: number
  trialExpired: boolean
  subscriptionSource?: SubscriptionSource | string | null
  plan?: string | null
  isPremium?: boolean
}

const ACTIVE_STATUSES = new Set(['active', 'trialing'])
const GRANTED_SOURCES = new Set<SubscriptionSource | string>([
  'stripe',
  'apple_iap',
  'apple_review_demo',
  'manual_grant',
])

export function isGrantedPremiumSource(source?: string | null): boolean {
  if (!source) return true
  return GRANTED_SOURCES.has(source)
}

function inferSubscriptionSource(subscription: SubscriptionRecord): SubscriptionSource | string {
  if (subscription.subscription_source) return subscription.subscription_source
  const id = subscription.stripe_subscription_id
  if (isAppleIapSubscriptionId(id)) return 'apple_iap'
  if (id?.startsWith('manual_grant_')) return 'manual_grant'
  if (id?.startsWith('apple_review_demo_')) return 'apple_review_demo'
  return 'stripe'
}

export function isAppleReviewDemoEmail(email?: string | null): boolean {
  return email?.toLowerCase() === APPLE_REVIEW_DEMO_EMAIL
}

/**
 * Stripe sets current_period_end to the trial end while status is
 * 'trialing', so this single check also correctly expires a stale trial
 * record — no separate trial-end field exists in this schema. A record with
 * no current_period_end (e.g. a manual grant never given one) is treated as
 * non-expiring, since there's nothing to compare against. An unparseable
 * value fails open (not expired) rather than silently locking out a
 * genuinely valid subscriber over a data glitch.
 */
function isSubscriptionPeriodExpired(subscription: SubscriptionRecord): boolean {
  if (!subscription.current_period_end) return false
  const periodEndMs = new Date(subscription.current_period_end).getTime()
  if (Number.isNaN(periodEndMs)) return false
  return periodEndMs < Date.now()
}

export function isPremiumSubscription(subscription: SubscriptionRecord | null | undefined): boolean {
  if (!subscription) return false

  const status = subscription.subscription_status ?? subscription.status
  const source = inferSubscriptionSource(subscription)

  // Manual/lifetime grant — no recurring period to expire against.
  if (subscription.is_premium === true) return true
  if (!isGrantedPremiumSource(source)) return false
  if (!ACTIVE_STATUSES.has(status)) return false
  if (isSubscriptionPeriodExpired(subscription)) return false

  return true
}

export function getAccessStatus(
  profileCreatedAt: string,
  subscription: SubscriptionRecord | null,
  options?: { userEmail?: string | null }
): AccessStatus {
  const access = getSubscriptionAccessStatus(profileCreatedAt, subscription, options)
  if (!BETTERBIT_FREE_ACCESS) return access

  // Free product access is independent of payment-provider truth. In particular,
  // do not tell a still-subscribed customer their subscription was cancelled.
  return {
    ...access,
    hasFullAccess: true,
    isTrial: false,
    trialDaysLeft: 0,
    trialExpired: false,
    plan: access.plan ?? 'free',
  }
}

/** Historical paid/trial policy, retained independently for billing and regression tests. */
export function getSubscriptionAccessStatus(
  profileCreatedAt: string,
  subscription: SubscriptionRecord | null,
  options?: { userEmail?: string | null }
): AccessStatus {
  if (isAppleReviewDemoEmail(options?.userEmail)) {
    return {
      hasFullAccess: true,
      isTrial: false,
      isSubscribed: true,
      trialDaysLeft: 0,
      trialExpired: false,
      subscriptionSource: 'apple_review_demo',
      plan: 'review_demo',
      isPremium: true,
    }
  }

  const daysSince = differenceInDays(new Date(), new Date(profileCreatedAt))
  const isSubscribed = isPremiumSubscription(subscription)
  const trialDaysLeft = Math.max(0, TRIAL_DAYS - daysSince)
  const isTrial = !isSubscribed && daysSince < TRIAL_DAYS
  const trialExpired = !isSubscribed && daysSince >= TRIAL_DAYS
  const hasFullAccess = isSubscribed || isTrial

  return {
    hasFullAccess,
    isTrial,
    isSubscribed,
    trialDaysLeft,
    trialExpired,
    subscriptionSource: subscription?.subscription_source ?? null,
    plan: subscription?.plan ?? null,
    isPremium: isSubscribed,
  }
}
