'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NATIVE_AUTH_CALLBACK_URL } from '@/lib/auth/auth-service'
import { EXPIRED_RECOVERY, hasPasswordRecovery, requestPasswordRecovery, updateRecoveredPassword } from '@/lib/auth/password-recovery'
import { isCapacitorNative } from '@/lib/supabase/client'
import V2Card from '@/components/betterbit-v2/V2Card'
import V2PageBackground from '@/components/betterbit-v2/V2PageBackground'

type Step = 'loading' | 'request' | 'sent' | 'reset' | 'done'

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>('loading')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)

  useEffect(() => {
    let active = true
    if (new URLSearchParams(window.location.search).get('step') === 'reset') {
      void hasPasswordRecovery().catch(() => false).then(valid => {
        if (!active) return
        setStep(valid ? 'reset' : 'request')
        if (!valid) setError(EXPIRED_RECOVERY)
      })
    } else setStep('request')
    return () => { active = false }
  }, [])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      if (step === 'reset') {
        await updateRecoveredPassword(password)
        setPassword('')
        setStep('done')
      } else {
        const redirect = isCapacitorNative() ? NATIVE_AUTH_CALLBACK_URL : `${window.location.origin}/auth/callback`
        await requestPasswordRecovery(email, redirect)
        setStep('sent')
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '目前無法完成，請再試一次。'
      setError(message)
      if (message === EXPIRED_RECOVERY) { setPassword(''); setStep('request') }
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  return (
    <V2PageBackground className="min-h-[100dvh] flex items-center justify-center p-4">
      <V2Card padding="24px" className="w-full max-w-md space-y-4">
        <h1 className="text-2xl font-semibold">重設密碼</h1>
        {step === 'loading' && <p role="status">正在確認連結…</p>}
        {error && <p role="alert" className="text-sm">{error}</p>}
        {(step === 'request' || step === 'reset') && (
          <form onSubmit={submit} className="space-y-4">
            {step === 'request' ? (
              <div className="space-y-2">
                <Label htmlFor="recovery-email">帳號的電子郵件</Label>
                <Input id="recovery-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
                  required value={email} onChange={event => setEmail(event.target.value)} />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="recovery-password">新密碼（至少 8 個字元）</Label>
                <Input id="recovery-password" name="password" type="password" autoComplete="new-password" minLength={8}
                  required value={password} onChange={event => setPassword(event.target.value)} />
              </div>
            )}
            <button type="submit" disabled={busy} aria-busy={busy} className="v2-btn-primary w-full disabled:opacity-40">
              {step === 'request' ? (busy ? '寄送中…' : '寄送重設密碼信') : (busy ? '更新中…' : '儲存新密碼')}
            </button>
          </form>
        )}
        {step === 'sent' && <>
          <p role="status">請查看收件匣與垃圾郵件。收到 BetterBit 重設密碼信後，請在剛才申請的裝置和瀏覽器開啟最新的連結。</p>
          <button type="button" onClick={() => setStep('request')} className="min-h-11 underline underline-offset-2">重新輸入電子郵件</button>
        </>}
        {(step === 'sent' || (step === 'request' && error)) && <div className="space-y-1 text-sm">
          <p>使用 Google 或 Apple 建立的帳號，可返回登入頁選擇原來的登入方式。</p>
          <Link href="/support" className="inline-flex min-h-11 items-center underline underline-offset-2">收不到重設信？聯絡 BetterBit 客服</Link>
        </div>}
        {step === 'done' && <p role="status">密碼已更新。下次登入時，請使用新密碼。</p>}
        <Link href={step === 'done' ? '/' : '/login'} className="inline-flex min-h-11 items-center underline underline-offset-2">
          {step === 'done' ? '前往 BetterBit' : '返回登入'}
        </Link>
      </V2Card>
    </V2PageBackground>
  )
}
