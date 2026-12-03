'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import type { FoodLogEntry } from '@/lib/banks/types'
import type { PhotoLabelNutrition } from '@/lib/nutrition/pending-photo-log'
import { buildPhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import ManualPhotoCorrectionSheet from './ManualPhotoCorrectionSheet'

export type SavePhotoLabelNutrition = (log: FoodLogEntry, correction: PhotoLabelNutrition) => Promise<void>

export default function PhotoDiaryNutritionEditor({ log, onSave, onCancel, onComplete }: {
  log: FoodLogEntry
  onSave: SavePhotoLabelNutrition
  onCancel: () => void
  onComplete: () => void
}) {
  const [saving, setSaving] = useState(false)
  const locked = useRef(false)
  const initialLabel = log.display_label ?? log.name
  return <ManualPhotoCorrectionSheet open manualOnly saving={saving} saveLabel="更新這筆紀錄"
    initialLabel={initialLabel} initialRestaurant={log.store}
    visualParse={buildPhotoVisualParse(log.photo_ai_meta?.photo_ai_detected_label ?? initialLabel)}
    originalCandidates={log.photo_ai_meta?.photo_ai_original_candidates ?? []}
    onClose={() => { if (!locked.current) onCancel() }}
    onCommit={async correction => {
      if (locked.current || correction.mode !== 'user_entered') return
      locked.current = true
      setSaving(true)
      try {
        await onSave(log, correction)
        onComplete()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '更新失敗，請再試一次。')
      } finally {
        locked.current = false
        setSaving(false)
      }
    }} />
}
