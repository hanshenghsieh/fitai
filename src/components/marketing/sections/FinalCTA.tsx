import Link from 'next/link'
import { APP_STORE_URL } from '@/lib/app-url'

export default function FinalCTA() {
  return (
    <section className="bg-[#2D4A3E] px-6 py-20 text-center lg:py-24">
      <h2 className="text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
        記錄你的第一餐
      </h2>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
        <a
          href={APP_STORE_URL}
          className="rounded-full bg-white px-8 py-4 font-semibold text-[#2D4A3E] hover:bg-gray-100"
        >
          App Store 下載
        </a>
        <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-white underline underline-offset-4">
          使用網頁版
        </Link>
      </div>
    </section>
  )
}
