'use client'

import { useState } from 'react'
import { isEstimatedFoodQuantity, readFoodQuantity } from '@/lib/nutrition/food-quantity'
import { isPlainCornWithCob } from '@/lib/nutrition/home-cooked/kitchen-reference-map'
import { previewPhotoIngredients } from '@/lib/nutrition/photo-ingredient-correction'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

type Props = {
  saving?: boolean
  initialWholeGrams?: number
  saveLabel: string
  onChoose: (query: string, candidate: SearchV2Candidate) => void
  onOther: () => void
}

export default function CornPhotoPortion({ saving, saveLabel, onChoose, onOther, initialWholeGrams }: Props) {
  const [basis, setBasis] = useState(initialWholeGrams ? 'subtract' : 'kernels')
  const [food, setFood] = useState('')
  const [kernels, setKernels] = useState('')
  const [whole, setWhole] = useState(initialWholeGrams ? String(initialWholeGrams) : '')
  const [left, setLeft] = useState('')
  const subtract = basis === 'subtract'
  const invalidRemainder = subtract && whole !== '' && left !== '' && (Number(left) <= 0 || Number(left) >= Number(whole))
  const weight = subtract ? (Number(whole) > 0 && Number(left) > 0 ? Number(whole) - Number(left) : 0) : Number(kernels)
  const grams = Math.round(weight * 100) / 100
  const query = food + ' ' + grams + 'g'
  const result = food && grams > 0 && Number.isFinite(grams) && !invalidRemainder ? previewPhotoIngredients(query) : null
  const field = 'block min-h-11 w-full rounded-lg border bg-white px-3'
  return <fieldset disabled={saving} className="space-y-3 rounded-2xl bg-white p-4 text-sm">
    <legend className="font-semibold">這段玉米吃了幾克玉米粒？</legend>
    <p>整段重量含玉米芯。可以直接秤吃下的玉米粒，或以吃前整段減去吃完剩下的芯和沒吃的玉米粒。</p>
    <label className="block">玉米種類與做法<select className={field} value={food} onChange={e => setFood(e.target.value)}>
      <option value="">選擇做法</option><option>水煮甜玉米粒</option><option>生甜玉米粒</option>
    </select></label>
    <label className="block">秤重方式<select className={field} value={basis} onChange={e => setBasis(e.target.value)}>
      <option value="kernels">直接輸入玉米粒淨重</option><option value="subtract">用整段重量扣除剩芯和未吃的玉米粒</option>
    </select></label>
    {subtract ? <>
      <label className="block">吃前整段重量（g）<input className={field} type="number" inputMode="decimal" min="0" step="any" value={whole} onChange={e => setWhole(e.target.value)} /></label>
      <label className="block">吃完剩下的芯和玉米粒（g）<input className={field} type="number" inputMode="decimal" min="0" step="any" value={left} onChange={e => setLeft(e.target.value)} /></label>
      {invalidRemainder && <p role="status">剩下的重量必須大於零，且小於吃前整段的重量。</p>}
    </> : <label className="block">吃下的玉米粒淨重（g）<input className={field} type="number" inputMode="decimal" min="0" step="any" value={kernels} onChange={e => setKernels(e.target.value)} /></label>}
    {result && ('candidate' in result ? <div aria-live="polite" className="space-y-2">
      <p>{result.candidate.name} · {result.candidate.macros.calories} 大卡</p>
      {result.candidate.nutrition_source_url && <a className="underline" href={result.candidate.nutrition_source_url} target="_blank" rel="noreferrer">查看來源</a>}
      <button type="button" className="block min-h-11 rounded-lg border px-4" onClick={() => onChoose(query, result.candidate)}>{saveLabel}</button>
    </div> : <p role="status">{result.hint}</p>)}
    <button type="button" className="min-h-11 underline" onClick={onOther}>換成其他食物或填寫實際調味</button>
  </fieldset>
}


export function CorrectedCornPortion({ query, ...props }: Omit<Props, 'onOther' | 'initialWholeGrams'> & {query: string}) {
  const [editing, setEditing] = useState(false)
  if (!isPlainCornWithCob(query)) return null
  if (!editing) return <button type="button" className="min-h-11 rounded-lg border px-3" onClick={() => setEditing(true)}>
    填玉米粒淨重或扣除剩芯
  </button>
  const amount = readFoodQuantity(query)
  const gross = !isEstimatedFoodQuantity(query) && amount?.unit === 'g' && amount.value > 0 ? amount.value : undefined
  return <CornPhotoPortion {...props} initialWholeGrams={gross} onOther={() => setEditing(false)} />
}
