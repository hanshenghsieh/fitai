'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { AccessStatus } from '@/lib/subscription-access'
import SettingsSection from '@/components/settings/SettingsSection'
import SettingsRow from '@/components/settings/SettingsRow'
import {
  shouldBypassSubscriptionPaywallClient,
  shouldShowAppleIapClient,
} from '@/lib/ios-payment-gate'
import { SUBSCRIPTION_PRICE_MONTHLY } from '@/lib/subscription-pricing'
import { apiFetch } from '@/lib/api/client'
import { BETTERBIT_FREE_ACCESS } from '@/lib/free-access'

interface Props {
  access: AccessStatus
}
const subscribeToPlatform = () => () => {}

export default function SettingsPremiumTeaser({ access }: Props) {
  const router = useRouter()
  const [isSubscribed, setIsSubscribed] = useState(access.isSubscribed)
  const bypassPaywall = useSyncExternalStore(subscribeToPlatform, shouldBypassSubscriptionPaywallClient, shouldBypassSubscriptionPaywallClient)
  const appleIap = useSyncExternalStore(subscribeToPlatform, shouldShowAppleIapClient, () => false)

  useEffect(() => {
    if (BETTERBIT_FREE_ACCESS || bypassPaywall || access.isSubscribed) return
    void apiFetch('/api/get-subscription')
      .then(r => (r.ok ? r.json() : null))
      .then(data => setIsSubscribed(data?.subscription?.status === 'active'))
      .catch(() => {})
  }, [bypassPaywall, access.isSubscribed])

  const description = BETTERBIT_FREE_ACCESS
    ? '所有功能免費開放。'
    : bypassPaywall
    ? '封測期間開放完整功能。'
    : isSubscribed
      ? 'Betterbit Pro 使用中'
      : appleIap
        ? '透過 App Store 訂閱解鎖完整工具'
        : '解鎖完整外食減脂工具'

  const detail = BETTERBIT_FREE_ACCESS
    ? '免費使用'
    : bypassPaywall
    ? '封測期間開放完整功能'
    : isSubscribed
      ? '你已解鎖完整減脂工具'
      : SUBSCRIPTION_PRICE_MONTHLY

  return (
    <SettingsSection title="會員" description={description}>
      <SettingsRow
        label={
          BETTERBIT_FREE_ACCESS
            ? 'Betterbit 免費版'
            : bypassPaywall
            ? 'Betterbit Pro'
            : isSubscribed
              ? 'Betterbit Pro 使用中'
              : 'Betterbit Pro'
        }
        detail={detail}
        onClick={() => router.push('/settings/premium')}
        last
      />
    </SettingsSection>
  )
}
