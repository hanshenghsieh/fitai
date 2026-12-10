export const dynamic = 'force-dynamic'

import { NextRequest } from 'next/server'
import { requireApiUser } from '@/lib/api/auth'
import { handleCorsOptions, jsonWithCors } from '@/lib/api/cors'
import { createAdminClient } from '@/lib/supabase/server'
import { isAnalyticsEventName, type AnalyticsEventInput } from '@/lib/analytics/events'
import { trackServer } from '@/lib/analytics/track-server'
import { captureError } from '@/lib/observability/capture-error'
import { BETTERBIT_FREE_ACCESS } from '@/lib/free-access'

export async function OPTIONS(request: NextRequest) {
  return handleCorsOptions(request)
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser(request)
  if (!auth.ok) return auth.response

  const body = (await request.json().catch(() => null)) as
    | { name?: unknown; properties?: unknown; platform?: unknown }
    | null

  if (!isAnalyticsEventName(body?.name)) {
    return jsonWithCors({ error: 'Unknown event name' }, request, { status: 400 })
  }

  // Older installed apps can still emit this event. Acknowledge it without
  // creating a new trial record; historical event names/data remain readable.
  if (BETTERBIT_FREE_ACCESS && body.name === 'trial_started') {
    return jsonWithCors({ received: true, ignored: true, code: 'PRODUCT_IS_FREE' }, request)
  }

  // Legacy clients report success before storage; only the checkin API can confirm it.
  if (body.name === 'meal_log_succeeded' || body.name === 'first_meal_logged') {
    return jsonWithCors({ received: true, ignored: true, code: 'REQUIRES_PERSISTED_CHECKIN' }, request)
  }

  const platform = typeof body?.platform === 'string' ? body.platform : undefined
  const admin = createAdminClient()

  try {
    const event = {
      name: body.name,
      properties: (body.properties as Record<string, unknown>) ?? {},
    } as AnalyticsEventInput
    await trackServer(event, { supabase: admin, userId: auth.user.id, platform })
    return jsonWithCors({ received: true }, request)
  } catch (err) {
    captureError(err, {
      feature: 'analytics',
      operation: 'track',
      userId: auth.user.id,
      extra: { event_name: body.name },
    })
    // Analytics failures must never surface as a hard error to the client.
    return jsonWithCors({ received: false }, request)
  }
}
