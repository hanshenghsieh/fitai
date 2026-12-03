'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  AuthCancelledError,
  signInWithApple,
  signInWithEmail,
  signInWithGoogle,
  type AuthCompletion,
} from '@/lib/auth/auth-service'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Loader2 } from 'lucide-react'
import { BB_V2 } from '@/lib/betterbit-v2'
import { pickZaiJianLine } from '@/lib/copy/zaijian'
import V2PageBackground from '@/components/betterbit-v2/V2PageBackground'
import V2Card from '@/components/betterbit-v2/V2Card'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorText, setErrorText] = useState('')
  const [loadingProvider, setLoadingProvider] = useState<'email' | 'google' | 'apple' | null>(null)

  function finishLogin(completion: AuthCompletion | null) {
    // Web OAuth navigates away from this page itself.
    if (!completion) return
    window.location.assign(`${completion.nextPath}?login=1`)
  }

  function showAuthError(err: unknown) {
    if (err instanceof AuthCancelledError) return
    const msg = err instanceof Error ? err.message : ''

    // Diagnostic-only, never shown to the user: which Supabase project this
    // build talks to and the raw Supabase error shape, so a "wrong
    // project"/network/config failure isn't indistinguishable from a real
    // wrong-password attempt. Never logs the password, tokens, or anon key.
    const isDiagnosticBuild =
      process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_BUILD_TARGET === 'ios-local'
    if (isDiagnosticBuild) {
      const authErr = err as { name?: string; status?: number; code?: string }
      console.log('[login] diagnostic', {
        name: authErr?.name,
        status: authErr?.status,
        code: authErr?.code,
        message: msg,
        supabaseHost: process.env.NEXT_PUBLIC_SUPABASE_URL,
      })
    }

    let friendly: string
    if (/invalid login credentials/i.test(msg)) {
      friendly = '帳號或密碼不對。再試一次。'
    } else if (/email not confirmed/i.test(msg)) {
      friendly = '這個 email 還沒完成驗證。'
    } else if (/failed to fetch|network|timeout|fetch/i.test(msg)) {
      friendly = '網路連線有問題，請確認網路後再試。'
    } else {
      friendly = msg || pickZaiJianLine('error').text
    }
    console.log('[login] failed:', msg || '(unknown)')
    setErrorText(friendly)
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    if (loadingProvider !== null) return
    console.log('[LOGIN] submit start', { provider: 'email' })
    setErrorText('')
    setLoadingProvider('email')
    try {
      finishLogin(await signInWithEmail(email.trim(), password))
    } catch (err) {
      showAuthError(err)
    } finally {
      setLoadingProvider(null)
    }
  }

  async function handleProvider(provider: 'google' | 'apple') {
    if (loadingProvider !== null) return
    console.log('[LOGIN] submit start', { provider })
    setErrorText('')
    setLoadingProvider(provider)
    try {
      const completion =
        provider === 'google' ? await signInWithGoogle() : await signInWithApple()
      finishLogin(completion)
    } catch (err) {
      showAuthError(err)
    } finally {
      setLoadingProvider(null)
    }
  }

  return (
    <V2PageBackground className="min-h-[100dvh] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-[24px]" style={{ color: BB_V2.text.deepGreen, fontWeight: 700 }}>
            今天吃什麼？
          </h1>
          <p className="text-[14px]" style={{ color: BB_V2.text.secondary }}>
            登入 Betterbit，繼續你的減脂節奏。
          </p>
        </div>
        <V2Card padding="24px">
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-[13px]">
                電子郵件
              </Label>
              <Input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="text-[13px]">
                密碼
              </Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
            </div>
            <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm underline underline-offset-2">忘記密碼？</Link>
            {errorText && <p role="alert" className="text-sm">{errorText}</p>}
            <button type="submit" aria-busy={loadingProvider === 'email'} disabled={loadingProvider !== null} className="v2-btn-primary w-full disabled:opacity-40">
              {loadingProvider === 'email' ? <span className="inline-flex items-center gap-2"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />登入中…</span> : '登入'}
            </button>
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1" style={{ backgroundColor: BB_V2.border }} />
              <span className="text-[12px]" style={{ color: BB_V2.text.muted }}>或</span>
              <span className="h-px flex-1" style={{ backgroundColor: BB_V2.border }} />
            </div>
            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={() => void handleProvider('google')}
              className="w-full min-h-[44px] rounded-xl border flex items-center justify-center gap-2 text-[14px] font-semibold disabled:opacity-40"
              style={{ borderColor: BB_V2.border, color: BB_V2.text.primary, backgroundColor: BB_V2.bg.card }}
            >
              {loadingProvider === 'google' ? <Loader2 className="h-4 w-4 animate-spin" /> : <span aria-hidden="true">G</span>}
              使用 Google 登入
            </button>
            <button
              type="button"
              disabled={loadingProvider !== null}
              onClick={() => void handleProvider('apple')}
              className="w-full min-h-[44px] rounded-md flex items-center justify-center gap-2 text-[14px] font-semibold disabled:opacity-40"
              style={{ color: '#fff', backgroundColor: '#000' }}
            >
              {loadingProvider === 'apple' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span aria-hidden="true" className="text-[20px] leading-none" style={{ fontFamily: '-apple-system, BlinkMacSystemFont' }}>
                  
                </span>
              )}
              使用 Apple 登入
            </button>
            <p className="text-[13px] text-center" style={{ color: BB_V2.text.muted }}>
              還沒有帳號？{' '}
              <Link href="/register" style={{ color: BB_V2.accent.green, fontWeight: 600 }}>
                註冊
              </Link>
            </p>
          </form>
        </V2Card>
        <Link href="/" className="block text-center text-[13px]" style={{ color: BB_V2.text.muted }}>
          ← 首頁
        </Link>
      </div>
    </V2PageBackground>
  )
}
