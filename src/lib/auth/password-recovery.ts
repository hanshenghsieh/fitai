import { createClient as createSupabaseClient, type Session } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { normalizeSupabaseProjectUrl } from '@/lib/supabase/url'

const TICKET_KEY = 'betterbit.password-recovery'
const WINDOW_MS = 15 * 60 * 1000
export const EXPIRED_RECOVERY = '重設連結已過期或帳號已變更。請重新取得重設密碼信。'

async function fingerprint(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Only a successful, recovery-purpose PKCE exchange calls this function. */
export async function rememberPasswordRecovery(session: Session): Promise<void> {
  const tokenHash = await fingerprint(session.access_token)
  sessionStorage.setItem(TICKET_KEY, JSON.stringify({ tokenHash, expiresAt: Date.now() + WINDOW_MS }))
}

async function recoverySession(): Promise<Session | null> {
  try {
    const raw = sessionStorage.getItem(TICKET_KEY)
    if (!raw) return null
    const ticket = JSON.parse(raw)
    if (typeof ticket.expiresAt !== 'number' || ticket.expiresAt <= Date.now()) return null
    const { data: { session } } = await createClient().auth.getSession()
    return session && ticket.tokenHash === await fingerprint(session.access_token) ? session : null
  } catch {
    return null
  }
}

export async function hasPasswordRecovery(): Promise<boolean> {
  return Boolean(await recoverySession())
}

export async function requestPasswordRecovery(email: string, redirectTo: string): Promise<void> {
  const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), { redirectTo })
  // Unknown addresses, provider-only accounts and throttled requests receive the same UI.
  if (error && (!error.status || error.status >= 500)) throw new Error('目前無法寄出重設信，請稍後再試。')
}

export async function updateRecoveredPassword(password: string): Promise<void> {
  const session = await recoverySession()
  if (!session) throw new Error(EXPIRED_RECOVERY)
  // Keep this update bound to the verified recovery session even if another tab signs in.
  const scoped = createSupabaseClient(normalizeSupabaseProjectUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { storageKey: `betterbit-reset-${crypto.randomUUID()}`, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  const { error: sessionError } = await scoped.auth.setSession({
    access_token: session.access_token, refresh_token: session.refresh_token,
  })
  if (sessionError) throw new Error(EXPIRED_RECOVERY)
  const { error } = await scoped.auth.updateUser({ password })
  if (error) {
    if (error.code === 'same_password') throw new Error('新密碼要和舊密碼不同。')
    if (error.code === 'weak_password') throw new Error('這個密碼強度不足，請使用更長、更難猜的密碼。')
    if (error.status === 401 || error.status === 403) throw new Error(EXPIRED_RECOVERY)
    throw new Error('密碼更新失敗，請確認連線後再試。')
  }
  sessionStorage.removeItem(TICKET_KEY)
}
