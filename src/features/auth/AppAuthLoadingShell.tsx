'use client'

import { BB_V2 } from '@/lib/betterbit-v2'
import BetterBitSplashScreen from '@/features/auth/BetterBitSplashScreen'

export function AppAuthRetry() {
  return (
    <main className="min-h-[100dvh] flex flex-col items-center justify-center p-6 text-center gap-4">
      <h1 className="text-xl font-semibold" style={{ color: BB_V2.text.primary }}>暫時無法載入帳號</h1>
      <p style={{ color: BB_V2.text.secondary }}>請確認網路連線後再試一次。</p>
      <button type="button" className="v2-btn-primary px-6" onClick={() => window.location.reload()}>
        重新載入
      </button>
    </main>
  )
}

/**
 * Auth loading shell — now the BetterBit splash (design image 2).
 * Kept as a named module so existing imports (RootRedirectClient, AppAuthGuard)
 * all resolve to the same splash screen.
 */
export default function AppAuthLoadingShell() {
  return <BetterBitSplashScreen />
}
