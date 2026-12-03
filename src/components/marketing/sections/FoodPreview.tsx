'use client'

import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { PUBLIC_FOOD_QUERY_MAX_LENGTH, rememberPublicFood, type PublicFoodResult } from '@/lib/public-food-preview'

const examples = [
  { label: '半碗白飯' },
  { label: '水煮蛋 2 顆' },
  { label: '摩斯熱狗堡' },
  { label: '自煮番茄炒蛋', ingredients: '番茄150g＋生雞蛋2顆＋橄欖油5g' },
]
const actionClass = 'min-h-11 rounded-full border border-[#bdd3c7] px-4 py-2 text-sm font-semibold text-[#315843] hover:bg-[#e8f2ec]'

export default function FoodPreview() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PublicFoodResult[] | null>(null)
  const [selected, setSelected] = useState<PublicFoodResult | null>(null)
  const [portionIndex, setPortionIndex] = useState(0)
  const [choices, setChoices] = useState<{ name: string; query: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ displaySingleResult: boolean } | null>(null)
  const [clarification, setClarification] = useState<string | undefined>()
  const activeRequest = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const portion = selected?.portions[portionIndex]
  const queryLength = query.trim().length
  const tooLong = queryLength > PUBLIC_FOOD_QUERY_MAX_LENGTH
  useEffect(() => {
    if (inputRef.current) setQuery(inputRef.current.value)
    return () => activeRequest.current?.abort()
  }, [])

  async function continueToLogin(event: MouseEvent<HTMLAnchorElement>) {
    if (!selected || !portion || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    let ownerId: string | undefined
    try {
      const { createClient } = await import('@/lib/supabase/client')
      const { data } = await createClient().auth.getSession()
      ownerId = data.session?.user.id
    } catch { /* The login page handles an unavailable session. */ }
    rememberPublicFood(portion.query, selected.id, ownerId)
    window.location.assign('/login')
  }

  function edit(value: string) {
    activeRequest.current?.abort()
    setQuery(value)
    setBusy(false)
    setFailed(null)
    setClarification(undefined)
    setChoices([])
    setResults(null)
    setSelected(null)
  }

  async function search(value: string, displaySingleResult = false) {
    if (inputRef.current) inputRef.current.value = value
    edit(value)
    const trimmed = value.trim()
    if (!trimmed || trimmed.length > PUBLIC_FOOD_QUERY_MAX_LENGTH) return
    const controller = new AbortController()
    activeRequest.current = controller
    setBusy(true)
    try {
      const response = await fetch('/api/food-preview', { method: 'POST', credentials: 'omit', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: trimmed }) })
      if (!response.ok) throw new Error('Food search unavailable')
      const data = await response.json() as { results: PublicFoodResult[]; clarification?: string; choices?: { name: string; query: string }[] }
      if (!controller.signal.aborted) {
        const onlyResult = data.results.length === 1 ? data.results[0] : undefined
        if (onlyResult && (displaySingleResult || onlyResult.id.startsWith('recipe-') || onlyResult.exactBrandedPortion)) {
          setSelected(onlyResult)
          setPortionIndex(onlyResult.initialIndex)
        } else {
          setResults(data.results)
        }
        setClarification(data.clarification)
        setChoices(data.choices ?? [])
      }
    } catch {
      if (!controller.signal.aborted) setFailed({ displaySingleResult })
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null
        setBusy(false)
      }
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (activeRequest.current && !activeRequest.current.signal.aborted) return
    const value = inputRef.current?.value ?? ''
    void search(value, value === query && failed?.displaySingleResult)
  }

  return (
    <section id="food-preview" aria-labelledby="food-preview-heading" className="scroll-mt-20 bg-[#f2f7f3] px-5 py-14 sm:py-20">
      <div className="mx-auto max-w-2xl">
        <h2 id="food-preview-heading" className="text-3xl font-bold tracking-tight text-gray-950">查一餐的熱量與份量</h2>
        <p className="mt-2 text-gray-600">免登入。外食可查品名或品牌，自煮可輸入食材和用量。分食時可加上「我吃一半」。</p>
        <form className="mt-6 flex gap-2" onSubmit={submit}>
          <label htmlFor="public-food-query" className="sr-only">食物、品牌或份量</label>
          <input ref={inputRef} id="public-food-query" type="search" required pattern={'.*\\S.*'}
            onChange={event => edit(event.target.value)} onInvalid={event => edit(event.currentTarget.value)}
            aria-invalid={tooLong || undefined} aria-describedby={tooLong ? 'public-food-status' : undefined}
            placeholder="例如：白飯 100g" className="min-w-0 flex-1 rounded-xl border border-[#a5bdaf] bg-white px-4 py-3 text-base text-gray-900" />
          <button type="submit" disabled={busy} className="min-h-11 shrink-0 rounded-xl bg-[#345e49] px-5 font-semibold text-white disabled:opacity-50">{failed ? '重新查詢' : '查詢'}</button>
        </form>
        <div className="mt-3 flex flex-wrap gap-2" aria-label="常見查詢">
          {examples.map(({ label, ingredients }) => (
            <button type="button" key={label} className={actionClass}
              onClick={() => void search(ingredients ?? label, true)}>
              {label}
            </button>
          ))}
        </div>
        <div id="public-food-status" role="status" className="mt-4 whitespace-pre-line text-sm text-gray-700">
          {tooLong && `已輸入 ${queryLength} 字，請縮短到 ${PUBLIC_FOOD_QUERY_MAX_LENGTH} 字內再查詢。請保留食材、用量及分食比例。`}
          {busy && '正在查詢…'}
          {failed && '暫時無法查詢，請再試一次。'}
          {results?.length === 0 && (clarification ?? '沒有找到可比對份量的品項。可換個名稱，或加上品牌再查。')}
          {!selected && !!results?.length && `找到 ${results.length} 個品項，請選你吃的那一種。`}
          {selected && portion && <span className="sr-only">{selected.name}，{portion.label}，{portion.calories} 大卡。</span>}
        </div>
        {!!choices.length && <div className="mt-2 flex flex-wrap gap-2">
          {choices.map(choice => <button type="button" key={choice.query} className={actionClass}
            onClick={() => {
              void search(choice.query, true)
              if (choice.query.includes('＿')) inputRef.current?.focus()
            }}>{choice.name}</button>)}
        </div>}
        {!!results?.length && <div className="mt-2 flex flex-wrap gap-2">
          {results.map(item => <button type="button" key={item.id} aria-pressed={selected?.id === item.id}
            className={actionClass + ' aria-pressed:bg-[#345e49] aria-pressed:text-white'}
            onClick={() => { setSelected(item); setPortionIndex(item.initialIndex) }}>{item.name}</button>)}
        </div>}
        {selected && portion && (
          <div className="mt-5 rounded-2xl border border-[#d3e3d9] bg-white p-5 sm:p-7">
            <h3 className="text-xl font-bold text-gray-950">{selected.name}</h3>
            <p className="mt-1 text-sm text-gray-600">{selected.detail}{selected.sourceUrl && <> · <a href={selected.sourceUrl} target="_blank" rel="noreferrer" className="underline">查看來源</a></>}</p>
            <fieldset className="mt-5"><legend className="text-sm font-semibold text-gray-800">食用份量</legend>
              <div className="mt-2 flex flex-wrap gap-2">{selected.portions.map((option, i) => <label key={option.query} className={actionClass + ' inline-flex cursor-pointer items-center gap-2'}>
                <input type="radio" name="public-food-portion" checked={portionIndex === i} onChange={() => setPortionIndex(i)} />{option.label}
              </label>)}</div>
            </fieldset>
            <div className="mt-5 border-t border-gray-100 pt-4">
              <p className="text-3xl font-bold tabular-nums text-[#315843]">{portion.calories} <span className="text-base">kcal</span></p>
              <p className="mt-2 text-sm leading-6 text-gray-700">蛋白質 {portion.protein_g} g{portion.carbs_g != null && ` · 碳水 ${portion.carbs_g} g`}{portion.fat_g != null && ` · 脂肪 ${portion.fat_g} g`}{portion.sodium_mg != null && ` · 鈉 ${portion.sodium_mg} mg`}</p>
            </div>
            <a href="/login" onClick={continueToLogin} className="mt-4 inline-flex min-h-11 items-center font-semibold text-[#315843] underline underline-offset-4">登入後確認這一餐</a>
          </div>
        )}
      </div>
    </section>
  )
}
