'use client'

import { useState } from 'react'
import PhotoIngredientCorrection from './PhotoIngredientCorrection'
import { photoVegetables } from '@/lib/nutrition/photo-generic-dish'
import { cookingOils, initialVegetablePortion, vegetablePortionPreview, type PhotoVegetablePortion } from '@/lib/nutrition/photo-vegetable-portion'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

interface Props {
  label: string
  initial?: PhotoVegetablePortion
  saving?: boolean
  saveLabel?: string
  onChange?: (value: PhotoVegetablePortion) => void
  onChoose: (query: string, candidate: SearchV2Candidate) => void
}
export default function VegetablePhotoCorrection({ label, initial, saving, saveLabel = '用這份蔬菜記錄照片', onChange, onChoose }: Props) {
  const [value, setValue] = useState(() => initial ?? initialVegetablePortion(label))
  const [otherFood, setOtherFood] = useState(false)
  const result = vegetablePortionPreview(value)
  const update = (patch: Partial<PhotoVegetablePortion>) => {
    const next = { ...value, ...patch }
    setValue(next)
    onChange?.(next)
  }
  const field = 'block min-h-11 w-full rounded-lg border bg-white px-3'
  return <fieldset disabled={saving} className="space-y-3 rounded-2xl bg-white p-4 text-sm">
    <legend className="font-semibold">這份蔬菜怎麼做？</legend>
    <button className="min-h-11 rounded-xl border px-3" type="button" onClick={() => setOtherFood(!otherFood)}>{otherFood ? '回到蔬菜與用油' : '換成其他食物或食譜'}</button>
    {otherFood ? <PhotoIngredientCorrection detectedLabel="" needsIdentity initiallyExpanded saving={saving} saveLabel={saveLabel} onChoose={onChoose} /> : <>
    <label className="block">實際菜種<select className={field} value={value.vegetable} onChange={e => update({vegetable:e.target.value})}>
      <option value="">選擇菜種</option>{photoVegetables.map(name=><option key={name}>{name}</option>)}
    </select></label>
    <label className="block">秤重方式<select className={field} value={value.basis} onChange={e => update({basis:e.target.value as PhotoVegetablePortion['basis']})}>
      <option value="">選擇生重或熟重</option><option value="raw">生的蔬菜淨重</option><option value="cooked">熟的蔬菜淨重</option><option value="plate">只有整道菜的重量</option>
    </select></label>
    <label className="block">{value.basis === 'plate' ? '整道菜的重量' : '這份蔬菜的淨重'}（g）<input className={field} type="number" min="0" step="any"
      inputMode="decimal" value={value.grams} onChange={e => update({grams:e.target.value})} /></label>
    <label className="block">這份蔬菜的用油<select className={field} value={value.oil} onChange={e=>update({oil:e.target.value as PhotoVegetablePortion['oil']})}>
      <option value="">選擇用油情況</option><option value="none">確定沒有加油</option><option value="weighed">知道油品和吃下的油量</option><option value="unknown">用油不清楚，稍後補</option>
    </select></label>
    {value.oil === 'weighed' && <><label className="block">油品<select className={field} value={value.oilId} onChange={e=>update({oilId:e.target.value})}>
      <option value="">選擇油品</option>{cookingOils.map(o=><option key={o.id} value={o.id}>{o.name_zh}</option>)}</select></label>
      <label className="block">吃下的油量（g）<input className={field} type="number" inputMode="decimal" step="any" min="0"
        value={value.oilGrams} onChange={e=>update({oilGrams:e.target.value})} /></label></>}
    <div aria-live="polite">{'hint' in result ? result.hint : <>
      <p>{result.query} · {result.candidate.macros.calories} 大卡 · 蛋白質 {result.candidate.macros.protein} g</p>
      <button className="min-h-11 rounded-xl border px-4 font-semibold" type="button" onClick={()=>onChoose(result.query,result.candidate)}>{saveLabel}</button>
    </>}</div>
    </>}
  </fieldset>
}
