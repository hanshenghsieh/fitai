import { Check } from 'lucide-react'

const APP_STORE_URL = 'https://apps.apple.com/us/app/betterbit-ai-%E5%A4%96%E9%A3%9F%E6%B8%9B%E8%84%82%E5%8A%A9%E6%89%8B/id6783346916'

const FEATURES = [
  '完整功能使用',
  '拍照、文字與條碼記錄',
  '營養分析與建議',
  '進度追蹤與目標調整',
  '不需付費訂閱',
] as const

const PLANS = [
  { name: 'BetterBit 免費版', price: 'NT$ 0', unit: '不需訂閱', highlight: true, badge: '全部功能開放' },
] as const

export default function PricingSection() {
  return (
    <section id="pricing" className="bg-[#faf9f6] py-24 lg:py-36">
      <div className="mx-auto max-w-4xl px-6 lg:px-8">
        <div className="text-center">
          <h2 className="text-3xl font-bold tracking-tight text-gray-950 sm:text-4xl lg:text-5xl">
            所有功能，免費使用
          </h2>
          <p className="mt-4 text-base text-gray-500">專心記錄每一餐，不必選擇月繳或年繳方案。</p>
        </div>

        <div className="mx-auto mt-16 grid max-w-lg gap-8 lg:mt-20">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={`relative rounded-3xl bg-white p-9 transition-all duration-300 ${
                plan.highlight
                  ? 'border-2 border-[#76b69a] shadow-[0_24px_48px_-12px_rgba(118,182,154,0.3)] lg:scale-[1.06] lg:p-10'
                  : 'border border-gray-100 shadow-[0_2px_16px_rgba(0,0,0,0.03)] hover:-translate-y-1 hover:shadow-[0_16px_32px_rgba(0,0,0,0.07)]'
              }`}
            >
              {plan.badge && (
                <span className="absolute -top-3.5 right-8 rounded-full bg-[#76b69a] px-3.5 py-1.5 text-xs font-bold tracking-wide text-white shadow-[0_6px_16px_rgba(118,182,154,0.45)]">
                  {plan.badge}
                </span>
              )}

              <h3 className="text-base font-semibold text-gray-900">{plan.name}</h3>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-bold tracking-tight text-gray-950">{plan.price}</span>
                <span className="text-sm text-gray-400">{plan.unit}</span>
              </div>
              <p className="mt-1.5 text-xs text-gray-400">沒有試用期限，也不會因試用結束轉為付費。</p>

              <ul className="mt-7 flex flex-col gap-3.5">
                {FEATURES.map((feature) => (
                  <li key={feature} className="flex items-center gap-2.5 text-sm text-gray-700">
                    <Check size={16} className="shrink-0 text-[#76b69a]" />
                    {feature}
                  </li>
                ))}
              </ul>

              <a
                href={APP_STORE_URL}
                className={`mt-8 block rounded-full px-6 py-3.5 text-center text-sm font-semibold transition-all duration-300 hover:-translate-y-0.5 ${
                  plan.highlight
                    ? 'bg-[#76b69a] text-white shadow-[0_16px_32px_-8px_rgba(118,182,154,0.55)] hover:shadow-[0_20px_40px_-8px_rgba(118,182,154,0.6)]'
                    : 'bg-gray-900 text-white shadow-[0_8px_20px_rgba(0,0,0,0.15)] hover:shadow-[0_12px_28px_rgba(0,0,0,0.2)]'
                }`}
              >
                App Store 下載
              </a>
              {process.env.NEXT_PUBLIC_BUILD_TARGET !== 'ios-local' && (
                <p className="mt-3 text-center text-sm leading-relaxed text-gray-500">
                  iOS 免費版 1.0.4 已發布，App Store 頁面更新可能稍有延遲，請更新至最新版本。
                </p>
              )}
            </div>
          ))}
        </div>
        <div className="mx-auto mt-14 max-w-2xl rounded-2xl border border-gray-200 bg-white p-6 text-sm leading-relaxed text-gray-600">
          <h3 className="font-semibold text-gray-900">給原有訂閱用戶</h3>
          <p className="mt-3">功能免費開放，不代表先前的訂閱已自動取消。請到原付款平台確認續費狀態。</p>
          <ul className="mt-3 space-y-2">
            <li><strong>Apple 訂閱：</strong>iPhone「設定 → Apple 帳號 → 訂閱項目」。</li>
            <li><strong>網站訂閱：</strong>登入 BetterBit 後，到「設定 → 會員」管理帳單。</li>
          </ul>
          <p className="mt-3">是否停止續費以原付款平台顯示為準。取消訂閱不影響免費功能。</p>
          <a href="/support" className="mt-3 inline-block font-semibold text-[#426e59] underline underline-offset-4">查看訂閱管理說明</a>
        </div>
      </div>
    </section>
  )
}
