import type { Metadata } from 'next'
import { createPageMetadata } from '@/lib/site-metadata'
import MarketingHome from '@/components/marketing/MarketingHome'
import RootRedirectClient from '@/features/auth/RootRedirectClient'

export const metadata: Metadata = createPageMetadata({
  title: '外食與自煮的熱量、營養記錄',
  description: '拍照記下外食，也能輸入自煮食材、用油和自己吃的份量，估算這一餐的熱量與營養。',
  path: '/',
})

// The iOS app bundles this exact route as its offline entry point (see
// capacitor.config.ts webDir: 'out', no server.url). It must keep showing the
// session-aware onboarding flow — only the web deployment gets the public
// marketing homepage.
const isIosLocalBuild = process.env.NEXT_PUBLIC_BUILD_TARGET === 'ios-local'

export default function HomePage() {
  if (isIosLocalBuild) {
    return <RootRedirectClient />
  }

  return <MarketingHome />
}
