'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import AppOverlay from '@/components/ui/AppOverlay'
import type { FoodLogEntry } from '@/lib/banks/types'
import { isUnrecognizablePhotoLabel } from '@/lib/nutrition/search-v2/photo-pipeline'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import { photoMealPartsFromLabel, restorePhotoComponentList } from '@/lib/nutrition/photo-meal-components'
import { photoVegetableContext } from '@/lib/nutrition/photo-generic-dish'
import VegetablePhotoCorrection from './VegetablePhotoCorrection'
import PhotoMealComponentsReview from './PhotoMealComponentsReview'
import PhotoIngredientCorrection from './PhotoIngredientCorrection'
import PhotoDiaryNutritionEditor, { type SavePhotoLabelNutrition } from './PhotoDiaryNutritionEditor'

interface Props {
  log: FoodLogEntry
  onClose: () => void
  onSave: (query: string, candidate: SearchV2Candidate) => void | Promise<void>
  onSavePhotoLabelNutrition?: SavePhotoLabelNutrition
}

export default function PendingPhotoEditor({ log, onClose, onSave, onSavePhotoLabelNutrition }: Props) {
  const [saving, setSaving] = useState(false)
  const [enterNutrition, setEnterNutrition] = useState(false)
  const locked = useRef(false)
  const label = log.display_label ?? log.name
  const image = log.photo_data_url ?? log.photo_thumbnail_data_url
  const needsIdentity = isUnrecognizablePhotoLabel(label)
  const selection = log.photo_component_selection
  const components = selection ? restorePhotoComponentList(selection) : needsIdentity ? [] : photoMealPartsFromLabel(label)
  async function save(query: string, candidate: SearchV2Candidate) {
    if (locked.current) return
    locked.current = true
    setSaving(true)
    try {
      await onSave(query, candidate)
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新失敗，請再試一次。')
    } finally {
      locked.current = false
      setSaving(false)
    }
  }

  if (enterNutrition && onSavePhotoLabelNutrition) {
    return <PhotoDiaryNutritionEditor log={log} onSave={onSavePhotoLabelNutrition}
      onCancel={() => setEnterNutrition(false)} onComplete={onClose} />
  }
  return (
    <AppOverlay open onClose={() => { if (!locked.current) onClose() }} variant="sheet" ariaLabel="補登照片的食材與份量">
      <section className="ios-bottom-sheet max-w-lg mx-auto w-full rounded-t-3xl bg-white">
        <header className="flex items-center justify-between px-5 pt-4">
          <h2 className="font-semibold">補登照片的食材與份量</h2>
          <button type="button" className="min-h-11 px-3" disabled={saving} onClick={onClose}>關閉</button>
        </header>
        <div className="ios-bottom-sheet__scroll px-5 pb-5">
          {image && <img src={image} alt={label} className="h-24 w-full rounded-xl object-contain" />}
          {onSavePhotoLabelNutrition && <button type="button" disabled={saving} onClick={() => setEnterNutrition(true)}
            className="my-2 min-h-11 rounded-lg border px-3 text-sm">更正名稱與手填營養</button>}
          {log.photo_vegetable_portion || photoVegetableContext(label) ?
            <VegetablePhotoCorrection label={label} initial={log.photo_vegetable_portion} saving={saving} saveLabel="更新這筆紀錄" onChoose={save} /> :
            components.length ? <PhotoMealComponentsReview components={components} initialKept={selection?.kept} saving={saving} saveLabel="更新這筆紀錄" onChoose={save} /> :
            <PhotoIngredientCorrection detectedLabel={label} needsIdentity={needsIdentity} initiallyExpanded initialInput={needsIdentity ? '' : label}
              saveLabel="更新這筆紀錄" saving={saving} onChoose={save} />}
        </div>
      </section>
    </AppOverlay>
  )
}
