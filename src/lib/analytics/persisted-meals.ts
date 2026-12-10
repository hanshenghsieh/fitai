import { createHash } from 'node:crypto'
import type { FoodLogEntry } from '@/lib/banks/types'
import type { TrackServerOptions } from './track-server'
import { recordFirstMealLoggedOnce } from './track-server'
import { getTaipeiDateKey } from '@/lib/timezone'

export function newlySavedMeals(before: FoodLogEntry[], after: FoodLogEntry[]): FoodLogEntry[] {
  const known = new Set((Array.isArray(before) ? before : []).map(log => log?.id))
  if (!Array.isArray(after)) return []
  return after.filter(log => {
    if (typeof log?.id !== 'string' || !log.id || known.has(log.id) || typeof log.name !== 'string' || !log.name.trim() || log.user_declared !== true) return false
    known.add(log.id)
    return true
  })
}

/** Called only with rows returned by a successful checkin write; no health values enter analytics. */
export async function recordPersistedMeals(logs: FoodLogEntry[], options: TrackServerOptions): Promise<void> {
  if (!logs.length) return
  const at = options.occurredAt ?? new Date()
  const rows = logs.map(log => {
    const hex = createHash('sha256').update(JSON.stringify(['persisted-meal-v1', options.userId, log.id])).digest('hex')
    const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
    return {
      id, user_id: options.userId, event_name: 'meal_log_succeeded',
      platform: options.platform ?? 'unknown', occurred_at: at.toISOString(), taipei_date: getTaipeiDateKey(at),
      properties: {
        source: log.source === 'photo' ? 'photo' : ['search', 'free_text'].includes(log.source) ? 'manual' : 'other',
        meal_type: log.slot ?? 'other', nutrition_status: log.nutrition_status ?? 'unknown',
        match_type: log.match_type ?? 'unknown',
        confidence_bucket: log.nutrition_confidence === 'A' ? 'high' : log.nutrition_confidence === 'B' ? 'medium' : log.nutrition_confidence === 'C' ? 'low' : 'unknown',
        persisted: true, food_log_id: log.id,
      },
    }
  })
  const { error } = await options.supabase.from('analytics_events').upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw new Error(`Persisted meal analytics: ${error.message}`)
  await recordFirstMealLoggedOnce(options)
}
