'use client'

import { useMemo, useState } from 'react'
import type { FoodLogEntry } from '@/lib/banks/types'
import UnifiedPortionSheet from '@/components/dashboard/today/UnifiedPortionSheet'
import type { HomeCookedMealDraft } from '@/lib/nutrition/home-cooked'
import type { ManualNutritionInput } from '@/lib/nutrition/unknown-food-flow'
import type { CommonFoodItem, FoodRecordDraft } from '@/lib/nutrition/p0-common-foods/types'
import PhotoDiaryNutritionEditor, { type SavePhotoLabelNutrition } from './PhotoDiaryNutritionEditor'

interface Props {
  open: boolean
  log: FoodLogEntry | null
  onClose: () => void
  onHomeCookedSave: (logId: string, draft: HomeCookedMealDraft) => void
  onManualSave: (logId: string, input: ManualNutritionInput) => void
  onFoodRecordSave: (logId: string, item: CommonFoodItem, draft: FoodRecordDraft) => void
  onSavePhotoLabelNutrition?: SavePhotoLabelNutrition
}

export default function MealEditSheet({
  open,
  log,
  onClose,
  onHomeCookedSave,
  onManualSave,
  onFoodRecordSave,
  onSavePhotoLabelNutrition,
}: Props) {
  const [correctPhotoId, setCorrectPhotoId] = useState<string | null>(null)
  const initialManual = useMemo(
    () =>
      log
        ? {
            calories: log.calories,
            protein_g: log.protein_g,
            fat_g: log.fat_g,
            carbs_g: log.carbs_g,
          }
        : undefined,
    [log?.id, log?.calories, log?.protein_g, log?.fat_g, log?.carbs_g]
  )

  if (!log) return null
  if (open && correctPhotoId === log.id && onSavePhotoLabelNutrition) {
    return <PhotoDiaryNutritionEditor log={log} onSave={onSavePhotoLabelNutrition}
      onCancel={() => setCorrectPhotoId(null)} onComplete={() => { setCorrectPhotoId(null); onClose() }} />
  }

  const mealLabel = log.display_label ?? log.name

  return (
    <UnifiedPortionSheet
      key={log.id}
      open={open}
      mealLabel={mealLabel}
      log={log}
      title="修正餐點"
      subtitle={<>調整吃下的份量，或依包裝標示修改營養數字。
        {log.source === 'photo' && onSavePhotoLabelNutrition && <button type="button" onClick={() => setCorrectPhotoId(log.id)}
          className="block min-h-11 text-sm font-medium underline">更正名稱與手填營養</button>}</>}
      cancelLabel="取消修改"
      saveLabel="儲存修正"
      initialManual={initialManual}
      onClose={onClose}
      onFoodRecordSave={(item, draft) => {
        onFoodRecordSave(log.id, item, draft)
        onClose()
      }}
      onHomeCookedSave={draft => {
        onHomeCookedSave(log.id, draft)
        onClose()
      }}
      onManualSave={input => {
        onManualSave(log.id, input)
        onClose()
      }}
    />
  )
}
