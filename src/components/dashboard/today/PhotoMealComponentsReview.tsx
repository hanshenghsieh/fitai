'use client'

import { useState } from 'react'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import PhotoIngredientCorrection from './PhotoIngredientCorrection'

interface Props {
  components: string[]
  initialKept?: string[]
  onKeptChange?: (kept: string[]) => void
  onConfirmAll?: () => void
  onChoose?: (query: string, candidate: SearchV2Candidate) => void
  saveLabel?: string
  saving?: boolean
}

export default function PhotoMealComponentsReview({ components, initialKept, onKeptChange, onConfirmAll, onChoose, saveLabel, saving }: Props) {
  const [kept, setKept] = useState(() => initialKept ? components.filter(part => initialKept.includes(part)) : components)
  const [editing, setEditing] = useState(false)
  const corrected = kept.join('＋')
  const allPresent = kept.length === components.length
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4">
      <h3 className="font-semibold">盤裡有這些食物嗎？</h3>
      <p className="text-sm">勾選實際吃到的食物。取消多猜的食材，就能重算這一餐。</p>
      <div className="flex flex-wrap gap-2">
        {components.map(part => <label key={part} className="flex min-h-11 items-center gap-2 rounded-xl border px-3">
          <input type="checkbox" disabled={saving} checked={kept.includes(part)} onChange={event => {
            const checked = event.target.checked
            const next = components.filter(item => item === part ? checked : kept.includes(item))
            setKept(next)
            onKeptChange?.(next)
          }} />{part}
        </label>)}
      </div>
      {allPresent && !editing && <button type="button" className="min-h-11 rounded-xl border px-4 font-semibold"
        disabled={saving} onClick={() => onConfirmAll ? onConfirmAll() : setEditing(true)}>這些都有，繼續確認份量</button>}
      {onChoose && (editing || !allPresent) && <PhotoIngredientCorrection key={corrected}
        detectedLabel={corrected} initiallyExpanded initialInput={corrected} needsIdentity={false}
        saving={saving} saveLabel={saveLabel} onChoose={onChoose} />}
    </section>
  )
}
