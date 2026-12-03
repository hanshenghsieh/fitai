'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'

const FAQS = [
  { q: 'BetterBit 適合誰？', a: '常買便當、在家煮飯，或和家人分食，都可以記錄自己吃的份量。' },
  { q: 'AI 辨識準確嗎？', a: '照片看不出實際重量、用了多少油，有些食材的外觀也很像。先確認品名和做法，再補重量。自己煮可以直接輸入食材、用油和分食比例。' },
  { q: '可以手動調整食物份量嗎？', a: '可以，辨識結果會列出每一項食物，你可以自由調整份量或替換品項。' },
  { q: '需要每天記錄嗎？', a: '不需要，但每天記錄能讓 BetterBit 給你的建議更精準。' },
  { q: '使用 BetterBit 需要付費嗎？', a: '不需要。BetterBit 全部功能免費開放，不需訂閱，也沒有試用到期後轉付費的方案。' },
  { q: '以前已經訂閱，還需要處理嗎？', a: '需要確認原訂閱狀態。功能免費開放不代表先前訂閱已自動取消。Apple 訂閱請到 iPhone「設定 → Apple 帳號 → 訂閱項目」確認或取消；網站訂閱請登入後到「設定 → 會員」管理帳單。是否停止續費以原付款平台顯示為準，取消訂閱不影響免費功能。' },
] as const

export default function FAQSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0)

  return (
    <section id="faq" className="py-24 lg:py-36">
      <div className="mx-auto max-w-4xl px-6 lg:px-8">
        <h2 className="text-center text-3xl font-bold tracking-tight text-gray-950 sm:text-4xl lg:text-5xl">
          常見問題
        </h2>

        <div className="mt-14 flex flex-col gap-3 lg:mt-16">
          {FAQS.map((faq, index) => {
            const isOpen = openIndex === index
            return (
              <div
                key={faq.q}
                className="rounded-2xl border border-gray-100 bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-shadow duration-300 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  className="flex w-full items-center justify-between px-6 py-5 text-left"
                  aria-expanded={isOpen}
                  aria-controls={`faq-answer-${index}`}
                >
                  <span className="text-sm font-semibold text-gray-900">{faq.q}</span>
                  <ChevronDown
                    size={18}
                    className={`shrink-0 text-gray-400 transition-transform duration-300 ease-out ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <div
                  id={`faq-answer-${index}`}
                  aria-hidden={!isOpen}
                  className={`grid transition-all duration-300 ease-in-out ${
                    isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-6 pb-5 text-sm leading-relaxed text-gray-500">{faq.a}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
