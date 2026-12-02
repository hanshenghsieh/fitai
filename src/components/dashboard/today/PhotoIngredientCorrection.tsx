'use client'

import { useRef, useState } from 'react'
import { sesameOilReview } from '@/lib/nutrition/home-cooked/sesame-oil'
import { photoMealPartsFromLabel } from '@/lib/nutrition/photo-meal-components'
import { isEstimatedFoodQuantity, readFoodQuantity } from '@/lib/nutrition/food-quantity'
import { COOKED_SCRAMBLED_EGG, foodSampleChoices } from '@/lib/nutrition/food-sample-choice'
import { tofuPortionChoices } from '@/lib/nutrition/tofu-portion-choices'
import CornPhotoPortion, { CorrectedCornPortion } from './CornPhotoPortion'
import { isCornWithCob, isPlainCornWithCob } from '@/lib/nutrition/home-cooked/kitchen-reference-map'
import { previewPhotoIngredients } from '@/lib/nutrition/photo-ingredient-correction'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'

interface Props {
  detectedLabel: string
  needsIdentity: boolean
  measuredGrams?: number
  initiallyExpanded?: boolean
  initialInput?: string
  saveLabel?: string
  saving?: boolean
  onChoose: (query: string, candidate: SearchV2Candidate) => void
}

function ingredientChoices(label: string): string[] {
  // Prompts for a single ambiguous food. None is selected until the person chooses.
  if (/[+＋、]/.test(label)) return []
  if (/(?:煎|烤|炸).{0,2}豆腐[塊丁]|(?:金黃|褐色|切塊)食材/u.test(label)) return ['板豆腐', '地瓜（蒸）', '烤馬鈴薯']
  if (/根莖|塊莖|薯塊/.test(label)) return ['水煮馬鈴薯', '烤馬鈴薯', '地瓜（蒸）']
  if (/米飯|穀物|炒飯/.test(label) && !/飲|粥|漿/.test(label)) return ['熟白飯', '熟糙米飯']
  if (/豆腐|豆製品/.test(label)) return ['板豆腐', '嫩豆腐', '豆干']
  return []
}

export default function PhotoIngredientCorrection({ detectedLabel, needsIdentity, measuredGrams, initiallyExpanded = needsIdentity, initialInput = '', saveLabel = '用這份食材記錄照片', saving, onChoose }: Props) {
  const [expanded, setExpanded] = useState(initiallyExpanded)
  const [input, setInput] = useState(initialInput)
  const [enteredCobWeight, setEnteredCobWeight] = useState(false)
  const correctingMixedDish = /炒飯|炊飯|燉飯|拌飯|蓋飯|燴飯|炒麵|燴麵|便當|鍋物|火鍋|什錦/u.test(detectedLabel) ||
    photoMealPartsFromLabel(detectedLabel).length > 1
  const reuseWeight = !correctingMixedDish && !enteredCobWeight && !isCornWithCob(detectedLabel) && !isCornWithCob(initialInput)
  const field = useRef<HTMLInputElement>(null)
  const choiceQuery = input || (correctingMixedDish ? '' : detectedLabel)
  const tofuChoices = tofuPortionChoices(choiceQuery)
  const sampleChoices = foodSampleChoices(choiceQuery)
  const sesame = sesameOilReview(input || (readFoodQuantity(choiceQuery)?.name ?? choiceQuery))
  const inputGrams = isEstimatedFoodQuantity(choiceQuery) ? null : readFoodQuantity(choiceQuery)
  const choices = sesame?.choices.map(choice => choice.query) ?? sampleChoices?.choices ?? (tofuChoices.length ? tofuChoices : needsIdentity && !correctingMixedDish ? ingredientChoices(detectedLabel) : [])
  const [result, setResult] = useState<ReturnType<typeof previewPhotoIngredients> | null>(null)
  const [otherThanCorn, setOtherThanCorn] = useState(false)
  if (!otherThanCorn && isPlainCornWithCob(detectedLabel) && !correctingMixedDish) {
    return <CornPhotoPortion saving={saving} saveLabel={saveLabel} onChoose={onChoose}
      onOther={() => { setOtherThanCorn(true); setExpanded(true); setInput('') }} />
  }

  return (
    <section className="rounded-2xl bg-white p-4 text-sm">
      <button type="button" className="min-h-11 w-full text-left font-semibold" aria-expanded={expanded}
        onClick={() => setExpanded(previous => !previous)}>
        {needsIdentity ? '這餐實際吃了什麼？' : '補上實際食材、用油或份量'}
      </button>
      {expanded && (
        <form className="space-y-3" onSubmit={event => {
          event.preventDefault()
          if (!saving) {
            if (isCornWithCob(input)) setEnteredCobWeight(true)
            setResult(previewPhotoIngredients(input, reuseWeight ? measuredGrams : undefined))
          }
        }}>
          {correctingMixedDish && <p>混合餐請分別填寫主食、配菜和用油，以及自己吃的比例。單一食材請填它自己的重量。</p>}
          {sesame && <p>{sesame.message}</p>}
          {sampleChoices?.choices.includes(COOKED_SCRAMBLED_EGG) && <p>{sampleChoices.hint}</p>}
          {choices.length > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="選擇實際吃的食物">
            {choices.map(name => <button key={name} type="button" className="min-h-11 rounded-lg border px-3"
              onClick={() => {
                const grams = sampleChoices && inputGrams?.unit === 'g' ? ' ' + inputGrams.token : ''
                const query = name + grams
                setInput(query)
                setResult(name === COOKED_SCRAMBLED_EGG && (grams || (reuseWeight && measuredGrams))
                  ? previewPhotoIngredients(query, reuseWeight ? measuredGrams : undefined) : null)
                field.current?.focus()
              }}>{name}</button>)}
          </div>}
          <label className="block">
            <span className="block pb-1">吃下的食材與份量</span>
            <input ref={field} value={input} maxLength={360} placeholder="例：板豆腐 120g＋橄欖油 3g"
              className="min-h-11 w-full rounded-lg border bg-white px-3 text-base"
              onChange={event => {
                const value = event.target.value
                setInput(value)
                if (isCornWithCob(value)) setEnteredCobWeight(true)
                setResult(null)
              }} />
          </label>
          <CorrectedCornPortion key={input} query={input} saving={saving} saveLabel={saveLabel} onChoose={onChoose} />
          {reuseWeight && measuredGrams != null && <p>單一食材可沿用剛填的實秤重量 {measuredGrams} g。</p>}
          <button type="submit" disabled={saving || !input.trim()} className="min-h-11 rounded-lg border px-4 disabled:opacity-50">
            依食材試算
          </button>
          {result && <div aria-live="polite" className="space-y-2">
            {'hint' in result ? <p className="whitespace-pre-line">{result.hint}</p> : <>
              <p>{result.candidate.name}</p>
              <p className="font-semibold">{result.candidate.macros.calories} 大卡 · 蛋白質 {result.candidate.macros.protein} g{result.candidate.macros.sodium != null && ` · 鈉 ${result.candidate.macros.sodium} mg`}</p>
              {result.candidate.estimate_provenance === 'compound_db_estimate' && <p className="text-xs">{result.candidate.explanation}</p>}
              {result.candidate.nutrition_source_url && <p className="text-xs">
                {result.candidate.explanation} <a className="underline" href={result.candidate.nutrition_source_url} target="_blank" rel="noreferrer">查看資料來源</a>
              </p>}
              <button type="button" disabled={saving} className="min-h-11 rounded-lg bg-stone-800 px-4 text-white disabled:opacity-50"
                onClick={() => onChoose(result.query, result.candidate)}>
                {saving ? '記錄中…' : saveLabel}
              </button>
            </>}
          </div>}
        </form>
      )}
    </section>
  )
}
