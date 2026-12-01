'use client'

import Link from 'next/link'
import { useState, useSyncExternalStore } from 'react'
import { Check } from 'lucide-react'
import { toast } from 'sonner'
import { colors } from '@/lib/design-system'
import { PREMIUM_FEATURES } from '@/lib/premium-narrative'
import SettingsSubpageHeader from '@/components/settings/SettingsSubpageHeader'
import { apiFetch } from '@/lib/api/client'
import { shouldShowExternalSubscriptionManagementClient } from '@/lib/ios-payment-gate'

const subscribeToPlatform = () => () => {}
const serverManagementSnapshot = () => false

export default function PremiumFreeScreen() {
  const [openingPortal, setOpeningPortal] = useState(false)
  const showWebManagement = useSyncExternalStore(
    subscribeToPlatform,
    shouldShowExternalSubscriptionManagementClient,
    serverManagementSnapshot
  )

  async function handleExistingWebSubscription() {
    setOpeningPortal(true)
    try {
      const response = await apiFetch('/api/billing-portal', { method: 'POST' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || '無法開啟既有訂閱管理')
      const portalUrl = new URL(data.url)
      if (portalUrl.protocol !== 'https:' || portalUrl.hostname !== 'billing.stripe.com') {
        throw new Error('訂閱管理網址無效，請聯絡支援')
      }
      window.location.assign(portalUrl.href)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '無法開啟既有訂閱管理')
    } finally {
      setOpeningPortal(false)
    }
  }

  return (
    <div className="min-h-screen pb-16" style={{ backgroundColor: colors.bg.canvas }}>
      <SettingsSubpageHeader title="Betterbit 免費使用" subtitle="所有功能免費開放" />
      <div className="px-5 space-y-6">
        <p className="text-[15px] leading-relaxed" style={{ color: colors.text.secondary }}>
          Betterbit 現在免費提供完整飲食紀錄、拍照辨識、下一餐推薦、每週分析與熱量銀行，不需要訂閱或付款。
        </p>
        <ul className="space-y-3">
          {PREMIUM_FEATURES.map(feature => (
            <li key={feature} className="flex items-start gap-2 text-[15px]" style={{ color: colors.text.secondary }}>
              <Check className="h-4 w-4 mt-0.5 shrink-0" style={{ color: colors.accent.action }} />
              {feature}
            </li>
          ))}
        </ul>
        <p className="text-[13px] leading-relaxed" style={{ color: colors.text.tertiary }}>
          如果你曾經訂閱，既有自動續訂仍需在 App Store 或原付款平台管理；免費開放不會自動取消既有訂閱。
        </p>
        <div className="space-y-3 text-[15px]">
          <a href="https://apps.apple.com/account/subscriptions" className="block font-medium" style={{ color: colors.accent.action }}>
            管理或取消既有 Apple 訂閱
          </a>
          {showWebManagement ? (
            <button type="button" disabled={openingPortal} onClick={handleExistingWebSubscription} className="block font-medium disabled:opacity-50" style={{ color: colors.accent.action }}>
              {openingPortal ? '開啟中…' : '取消既有網頁訂閱'}
            </button>
          ) : (
            <p className="text-[13px]" style={{ color: colors.text.tertiary }}>
              若先前透過網頁訂閱，請登入 Betterbit 官網，在「設定 → Betterbit 免費使用中」管理原有訂閱。
            </p>
          )}
          <p className="text-[13px]" style={{ color: colors.text.tertiary }}>
            開啟管理頁不會立即取消；請依付款平台畫面完成確認，並核對停止續費日期。
          </p>
        </div>
        <Link href="/dashboard" className="inline-block text-[15px] font-medium" style={{ color: colors.accent.action }}>
          回到 Today
        </Link>
      </div>
    </div>
  )
}
