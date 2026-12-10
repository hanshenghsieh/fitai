import { getNativeAppInfo } from '@/lib/native-app-info'
import { apiFetch } from '@/lib/api/client'
import { isCapacitorNative } from '@/lib/capacitor-native'
import type { AnalyticsEventInput, Platform } from './events'

export function detectAnalyticsPlatform(): Platform {
  return isCapacitorNative() ? 'ios' : 'web'
}

/**
 * Client-side event emission — fire-and-forget POST to /api/analytics/track.
 * Analytics must never break or block the product experience: failures are
 * swallowed, never thrown or surfaced to the caller.
 */
let appInfoPromise: ReturnType<typeof getNativeAppInfo> | undefined

export function trackClient(event: AnalyticsEventInput): void {
  // One native lookup per app process. A slow plugin must not block event delivery.
  appInfoPromise ??= getNativeAppInfo()
  void Promise.race([appInfoPromise, new Promise<null>(resolve => setTimeout(() => resolve(null), 500))]).then(info => apiFetch('/api/analytics/track', {
    method: 'POST',
    body: JSON.stringify({
      name: event.name,
      properties: { ...event.properties, ...(info ? { app_version: info.version, app_build: info.build } : {}) },
      platform: detectAnalyticsPlatform(),
    }),
  })).catch(() => {
    // Swallow — analytics failures must not affect the user-facing flow.
  })
}
