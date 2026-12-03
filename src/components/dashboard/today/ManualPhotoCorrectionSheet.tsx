'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { X, ChevronDown, ChevronUp } from 'lucide-react'
import { BB_V2 } from '@/lib/betterbit-v2'
import { CorrectedCornPortion } from './CornPhotoPortion'
import { isCornWithCob } from '@/lib/nutrition/home-cooked/kitchen-reference-map'
import { kitchenPortionClarification } from '@/lib/nutrition/p0-common-foods/portion-from-query'
import { ingredientPreparationChoices } from '@/lib/nutrition/ingredient-preparation-choices'
import { readFoodQuantity } from '@/lib/nutrition/food-quantity'
import { wholeFoodSearchCandidates } from '@/lib/nutrition/search-v2/whole-food-candidates'
import { measuredRecipeForQuery } from '@/lib/nutrition/home-cooked/measured-recipe'
import { NULL_MACROS, type SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import { searchNutritionV2Client } from '@/lib/nutrition/search-v2/search-client'
import { PHOTO_MANUAL_SEARCH_LIMIT } from '@/lib/nutrition/photo-display-limits'
import {
  FOOD_CATEGORIES,
  inferCategoryFromText,
  type FoodCategory,
} from '@/lib/nutrition/food-category-guard'
import type { PhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import type { ManualNutritionInput } from '@/lib/nutrition/unknown-food-flow'
import type { ManualPhotoCorrectionResult } from '@/lib/nutrition/photo-manual-correction'
import { buildPhotoAiMeta } from '@/lib/nutrition/photo-manual-correction'
import {
  calculateHomeCookedMeal,
  isCompositeMealLabel,
  isHomeCookedDraftComplete,
  parseMealLabelToDraft,
  withSuggestedDefaults,
  type HomeCookedMealDraft,
  type MealCookingMethod,
  type MealOilLevel,
  type MealQuickAdjust,
  type SauceLevel,
} from '@/lib/nutrition/home-cooked'
import { OIL_LEVEL_OPTIONS } from '@/lib/nutrition/portion-presets'
import { getHomeCookedFieldVisibility } from '@/lib/nutrition/food-type-ui'
import MealQuickAdjustPanel from '@/components/dashboard/today/MealQuickAdjustPanel'
import {
  applyUserQuickAdjust,
  setIngredientAmount,
  hasQuickAdjustableMeal,
  inferIngredientRole,
} from '@/lib/nutrition/home-cooked/meal-quick-adjust'
import { DEFAULT_MEAL_QUICK_ADJUST } from '@/lib/nutrition/home-cooked/meal-portion-presets'
import AppOverlay from '@/components/ui/AppOverlay'

const font = 'var(--font-noto-tc), system-ui, sans-serif'
const ICON_STROKE = 1.8

type Mode = 'search' | 'manual' | 'unknown'

interface Props {
  open: boolean
  manualOnly?: boolean
  saveLabel?: string
  saving?: boolean
  initialLabel: string
  initialRestaurant?: string
  visualParse: PhotoVisualParse
  originalCandidates: string[]
  onClose: () => void
  onCommit: (result: ManualPhotoCorrectionResult) => void
}

function parseNum(raw: string): number | null {
  const t = raw.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : null
}

const CATEGORY_LABELS: Record<FoodCategory, string> = {
  burger: '漢堡',
  sandwich: '三明治',
  sushi: '壽司',
  rice_bowl: '飯類 / 丼',
  bento: '便當',
  noodle: '麵食',
  soup: '湯品',
  dumpling: '餃類',
  fried_food: '炸物',
  drink: '飲品',
  dessert: '甜點',
  salad: '沙拉',
  hotpot: '火鍋',
  bbq: '燒烤',
  convenience_item: '便利商店',
  unknown: '不確定',
}

const COOKING_OPTIONS: { id: MealCookingMethod; label: string }[] = [
  { id: 'boiled', label: '水煮' },
  { id: 'steamed', label: '蒸' },
  { id: 'grilled', label: '烤' },
  { id: 'stir_fried', label: '炒' },
  { id: 'deep_fried', label: '炸' },
]

const SAUCE_OPTIONS: { id: SauceLevel; label: string }[] = [
  { id: 'none', label: '無' },
  { id: 'light', label: '少' },
  { id: 'normal', label: '正常' },
  { id: 'heavy', label: '多' },
]

export default function ManualPhotoCorrectionSheet({
  open,
  manualOnly = false,
  saveLabel = '加入今日紀錄',
  saving = false,
  initialLabel,
  initialRestaurant,
  visualParse,
  originalCandidates,
  onClose,
  onCommit,
}: Props) {
  const [selectedMode, setMode] = useState<Mode>('search')
  const mode = manualOnly ? 'manual' : selectedMode
  const [label, setLabel] = useState(initialLabel)
  const [labelEdited, setLabelEdited] = useState(false)
  const [restaurant, setRestaurant] = useState(initialRestaurant ?? '')
  const initialCategory = initialLabel.trim() !== visualParse.detected_label.trim()
    ? inferCategoryFromText(initialLabel) : visualParse.visual_category
  const [category, setCategory] = useState<FoodCategory>(initialCategory)
  const categoryChosen = useRef(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [fat, setFat] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fiber, setFiber] = useState('')
  const [sugar, setSugar] = useState('')
  const [sodium, setSodium] = useState('')
  const [portion, setPortion] = useState('')
  const [notes, setNotes] = useState('')
  const [homeDraft, setHomeDraft] = useState<HomeCookedMealDraft | null>(null)
  const [quickAdjust, setQuickAdjust] = useState<MealQuickAdjust>(DEFAULT_MEAL_QUICK_ADJUST)
  const [gramsOpen, setGramsOpen] = useState(false)
  const initializedForOpenRef = useRef(false)
  const userEditedMacrosRef = useRef(false)

  useEffect(() => {
    if (!open) {
      initializedForOpenRef.current = false
      userEditedMacrosRef.current = false
      return
    }
    if (initializedForOpenRef.current) return
    initializedForOpenRef.current = true

    setMode('search')
    setLabel(initialLabel)
    setLabelEdited(false)
    setRestaurant(initialRestaurant ?? '')
    setCategory(initialCategory)
    categoryChosen.current = false
    setSelectedId(null)
    setCalories('')
    setProtein('')
    setFat('')
    setCarbs('')
    setFiber('')
    setSugar('')
    setSodium('')
    setPortion('')
    setNotes('')
    setHomeDraft(null)
    setQuickAdjust(DEFAULT_MEAL_QUICK_ADJUST)
    setGramsOpen(false)
  }, [open, initialLabel, initialRestaurant, initialCategory])

  // Only a person entering ingredient quantities can declare them as measured.
  const measured = useMemo(() => labelEdited && !restaurant.trim() ? measuredRecipeForQuery(label) : null, [labelEdited, restaurant, label])

  const portionHint = (labelEdited || isCornWithCob(label)) && !restaurant.trim() && !measured?.recipe
    ? measured?.clarification ?? kitchenPortionClarification(label) : null

  useEffect(() => {
    if (manualOnly || measured || !isCompositeMealLabel(label.trim())) {
      setHomeDraft(null)
      return
    }
    const next = withSuggestedDefaults(parseMealLabelToDraft(label.trim()))
    setHomeDraft(next)
    setQuickAdjust(next.quick_adjust ?? DEFAULT_MEAL_QUICK_ADJUST)
  }, [label, measured, manualOnly])

  const homeFields = useMemo(() => (homeDraft ? getHomeCookedFieldVisibility(homeDraft) : null), [homeDraft])
  const homeWeightLines = useMemo(
    () => homeDraft?.ingredients.filter(i => i.food_id != null) ?? [],
    [homeDraft]
  )
  const missingIngredients = homeDraft?.ingredients.filter(line => !line.food_id).map(line => line.raw_label) ?? []
  const homePreview = useMemo(() => (homeDraft ? calculateHomeCookedMeal(homeDraft) : null), [homeDraft])
  const homeRoles = useMemo(
    () => new Set(homeWeightLines.map(inferIngredientRole)),
    [homeWeightLines]
  )

  function handleQuickAdjustChange(next: MealQuickAdjust) {
    setQuickAdjust(next)
    setHomeDraft(prev => (prev ? applyUserQuickAdjust(prev, next) : prev))
  }

  function updateHomeLine(index: number, amount: number | null) {
    setHomeDraft(prev => prev ? setIngredientAmount(prev, index, amount) : prev)
  }

  const searchCandidates = useMemo<SearchV2Candidate[]>(() => {
    const name = label.trim()
    if (mode !== 'search' || !name || portionHint) return []
    if (measured) {
      if (!measured.recipe) return []
      const { name: recipeName, portionLabel, macros, detail } = measured.recipe
      return [{ id: `recipe-${name}`, name: `${recipeName}（${portionLabel}）`,
        macros: { ...NULL_MACROS, calories: macros.calories, protein: macros.protein_g, carbs: macros.carbs_g, fat: macros.fat_g, sodium: macros.sodium_mg ?? null },
        nutrition_status: 'estimated', nutrition_confidence: 'B', nutrition_source: '依所列食材換算',
        source_tier: 'official', match_score: 95, explanation: detail, estimate_provenance: 'compound_db_estimate' }]
    }
    const brand = restaurant.trim()
    if (!brand && ingredientPreparationChoices(name).length) return []
    const amount = labelEdited && !brand ? readFoodQuantity(name) : null
    if (amount?.unit === 'g' || amount?.unit === 'ml') {
      const weighedFoods = wholeFoodSearchCandidates(name).filter(candidate => candidate.nutrition_confidence === 'A')
      if (weighedFoods.length) return weighedFoods
    }
    const query = brand && !name.includes(brand) ? `${brand} ${name}` : name
    const outcome = searchNutritionV2Client(query, {
      visual_category: category,
      photo_mode: true,
    })
    return outcome.candidates.filter(c => c.source_tier !== 'unknown').slice(0, PHOTO_MANUAL_SEARCH_LIMIT)
  }, [mode, label, labelEdited, restaurant, category, measured, portionHint])

  const selectedCandidate = searchCandidates.find(candidate => candidate.id === selectedId)
  const hasTemplate = searchCandidates.some(candidate => candidate.source_tier === 'food_dna')

  const photoAi = buildPhotoAiMeta(visualParse, originalCandidates)

  const enteredFields = [calories, protein, fat, carbs, fiber, sugar, sodium].filter(value => value.trim() !== '')
  const invalidNutrition = enteredFields.some(value => parseNum(value) == null)
  const hasManualMacros = enteredFields.length > 0
  const usePortionEstimate = !manualOnly && !userEditedMacrosRef.current && homeDraft != null &&
    homePreview != null && isHomeCookedDraftComplete(homeDraft)
  const canCommit = !saving && label.trim().length > 0 && (
    mode === 'search' ? Boolean(selectedCandidate) :
    mode === 'unknown' || (!invalidNutrition && (hasManualMacros || usePortionEstimate))
  )

  const handleCommit = () => {
    if (!canCommit) return
    const trimmedLabel = label.trim()
    const rest = restaurant.trim() || undefined
    const cat = category || inferCategoryFromText(trimmedLabel)

    if (mode === 'search' && selectedCandidate) {
      onCommit({
        mode: 'verified',
        label: trimmedLabel,
        restaurant: rest,
        category: cat,
        candidate: selectedCandidate,
        photoAi,
      })
      return
    }

    if (mode === 'manual') {
      const nutrition: ManualNutritionInput = usePortionEstimate
        ? {
            calories: homePreview.calories,
            protein_g: homePreview.protein_g,
            fat_g: homePreview.fat_g,
            carbs_g: homePreview.carbs_g,
            portion: homeWeightLines
              .filter(l => l.amount)
              .map(l => `${l.name_zh} ${l.amount}${l.unit === 'ml' ? 'ml' : l.unit === 'piece' ? '份' : 'g'}`)
              .join('、'),
            notes: notes.trim() || undefined,
          }
        : {
            calories: parseNum(calories),
            protein_g: parseNum(protein),
            fat_g: parseNum(fat),
            carbs_g: parseNum(carbs),
            fiber_g: parseNum(fiber),
            sugar_g: parseNum(sugar),
            sodium_mg: parseNum(sodium),
            portion: portion.trim() || undefined,
            notes: notes.trim() || undefined,
          }
      onCommit({
        mode: 'user_entered',
        label: trimmedLabel,
        restaurant: rest,
        category: cat,
        nutrition,
        photoAi,
      })
      return
    }

    if (mode === 'unknown') {
      onCommit({
        mode: 'unknown_photo',
        label: trimmedLabel,
        restaurant: rest,
        category: cat,
        photoAi,
      })
    }
  }

  const field = (title: string, value: string, onChange: (v: string) => void, unit: string) => (
    <label className="block">
      <span className="text-[13px] mb-1.5 block" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>
        {title}
      </span>
      <div className="flex items-center gap-2 px-4 py-3 rounded-2xl" style={{ backgroundColor: BB_V2.bg.canvas }}>
        <input
          type="text"
          inputMode="decimal"
          aria-invalid={value.trim() !== '' && parseNum(value) == null}
          value={value}
          onChange={e => {
            userEditedMacrosRef.current = true
            onChange(e.target.value)
          }}
          className="flex-1 bg-transparent text-base outline-none min-w-0 tabular-nums"
          style={{ color: BB_V2.text.primary }}
          placeholder="—"
        />
        <span className="text-[13px] shrink-0" style={{ color: BB_V2.text.secondary }}>{unit}</span>
      </div>
    </label>
  )

  return (
    <AppOverlay open={open} onClose={() => { if (!saving) onClose() }} variant="sheet" ariaLabel={manualOnly ? '手動輸入營養' : '微調這餐'}>
      <div
        className="ios-bottom-sheet max-w-lg mx-auto w-full"
        style={{
          fontFamily: font,
          backgroundColor: BB_V2.bg.card,
          borderRadius: '28px 28px 0 0',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px]" style={{ color: BB_V2.text.primary, fontWeight: 700 }}>
              {manualOnly ? '手動輸入營養' : '微調這餐'}
            </h2>
            <p className="text-[13px] mt-1 leading-relaxed" style={{ color: BB_V2.text.secondary }}>
              {manualOnly ? '填寫實際吃下份量的營養數值，沒有標示的項目可留白。' :
                '輸入正確的食物和份量，例如「糙米飯 112 克」，再選擇相符品項。'}
            </p>
          </div>
          <button type="button" disabled={saving} onClick={onClose} className="p-1.5" aria-label="關閉">
            <X className="h-5 w-5" strokeWidth={ICON_STROKE} style={{ color: BB_V2.text.secondary }} />
          </button>
        </div>

        <div inert={saving} className="ios-bottom-sheet__scroll px-5 pb-4 space-y-4 max-h-[60vh] overflow-y-auto">
          <label className="block space-y-1">
            <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>餐點名稱</span>
            <input
              type="text"
              value={label}
              onChange={e => {
                setLabel(e.target.value)
                setLabelEdited(true)
                setSelectedId(null)
                if (!categoryChosen.current) setCategory(inferCategoryFromText(e.target.value))
              }}
              className="w-full px-4 py-3 text-base outline-none rounded-2xl"
              style={{ backgroundColor: BB_V2.bg.canvas, color: BB_V2.text.primary }}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>餐廳 / 品牌</span>
            <input
              type="text"
              value={restaurant}
              onChange={e => {
                setRestaurant(e.target.value)
                setSelectedId(null)
              }}
              className="w-full px-4 py-3 text-base outline-none rounded-2xl"
              style={{ backgroundColor: BB_V2.bg.canvas, color: BB_V2.text.primary }}
              placeholder="選填"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>食物類型</span>
            <select
              value={category}
              onChange={e => {
                categoryChosen.current = true
                setCategory(e.target.value as FoodCategory)
                setSelectedId(null)
              }}
              className="w-full px-4 py-3 text-base outline-none rounded-2xl"
              style={{ backgroundColor: BB_V2.bg.canvas, color: BB_V2.text.primary }}
            >
              {FOOD_CATEGORIES.map(c => (
                <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
              ))}
            </select>
          </label>

          {!manualOnly && <div className="flex gap-2">
            {(['search', 'manual', 'unknown'] as Mode[]).map(m => {
              const active = mode === m
              const text =
                m === 'search' ? '搜尋可信資料' : m === 'manual' ? '手動輸入營養' : '先保存照片'
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className="flex-1 py-2.5 text-[12px] rounded-xl"
                  style={{
                    backgroundColor: active ? BB_V2.accent.orange : BB_V2.bg.canvas,
                    color: active ? '#fff' : BB_V2.text.primary,
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  {text}
                </button>
              )
            })}
          </div>}

          {mode === 'search' && (
            <div className="space-y-3">
              {labelEdited && !restaurant.trim() && <CorrectedCornPortion key={label} query={label} saveLabel="用玉米粒淨重確認這餐"
                onChoose={(query, candidate) => onCommit({ mode: 'verified', label: query, category: category || inferCategoryFromText(query),
                  candidate, photoAi })} />}
              {!restaurant.trim() && ingredientPreparationChoices(label).map(choice => <button key={choice} type="button"
                className="mr-2 min-h-11 rounded-lg border px-3" onClick={() => {
                  setLabelEdited(true); setLabel(choice); setSelectedId(null)
                }}>{choice}</button>)}
              {searchCandidates.length === 0 && label.trim() && (
                <p className="text-[13px]" style={{ color: BB_V2.text.secondary }}>
                  {!restaurant.trim() && ingredientPreparationChoices(label).length ? portionHint ?? '請選實際食用的種類。' : portionHint ?? '找不到相符的品項。可以換個食物名稱、手動輸入營養或先保存照片。'}
                </p>
              )}
              {hasTemplate && (
                <p className="text-[13px]" style={{ color: BB_V2.accent.orange, fontWeight: 500 }}>
                  找到相近的餐型參考，選一個後可加入今日紀錄
                </p>
              )}
              {searchCandidates.map(c => {
                const active = selectedCandidate?.id === c.id
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className="w-full text-left px-4 py-3 rounded-2xl active:opacity-90"
                    style={{
                      backgroundColor: active ? 'rgba(232, 120, 60, 0.12)' : BB_V2.bg.canvas,
                      border: active ? `1.5px solid ${BB_V2.accent.orange}` : '1.5px solid transparent',
                    }}
                  >
                    <p className="text-[15px]" style={{ color: BB_V2.text.primary, fontWeight: 600 }}>
                      {c.store ? `${c.store} · ${c.name}` : c.name}
                    </p>
                    <p className="text-[13px] mt-0.5" style={{ color: BB_V2.text.secondary }}>
                      {c.source_tier === 'food_dna' ? '餐型參考 · ' : ''}
                      {c.macros.calories ?? '—'} kcal · 蛋白質 {c.macros.protein ?? '—'}g
                    </p>
                    {c.estimate_provenance === 'compound_db_estimate' && (
                      <p className="text-[12px] mt-1" style={{ color: BB_V2.text.secondary }}>{c.explanation}</p>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {mode === 'manual' && (
            <div className="space-y-3">
              {!manualOnly && <p className="text-[13px]" style={{ color: BB_V2.text.secondary }}>
                填寫實際吃下份量的營養數值，沒有標示的項目可留白。
              </p>}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  {field('熱量', calories, setCalories, 'kcal')}
                  {field('蛋白質', protein, setProtein, 'g')}
                  {field('脂肪', fat, setFat, 'g')}
                  {field('碳水', carbs, setCarbs, 'g')}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {field('纖維', fiber, setFiber, 'g')}
                  {field('糖', sugar, setSugar, 'g')}
                  {field('鈉', sodium, setSodium, 'mg')}
                </div>
                <label className="block space-y-1">
                  <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>份量說明</span>
                  <input
                    type="text"
                    value={portion}
                    onChange={e => setPortion(e.target.value)}
                    className="w-full px-4 py-3 text-base outline-none rounded-2xl"
                    style={{ backgroundColor: BB_V2.bg.canvas, color: BB_V2.text.primary }}
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>備註</span>
                  <input
                    type="text"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="w-full px-4 py-3 text-base outline-none rounded-2xl"
                    style={{ backgroundColor: BB_V2.bg.canvas, color: BB_V2.text.primary }}
                  />
                </label>
              </div>
              {invalidNutrition && <p role="alert" className="text-sm">營養數值請填 0 或正數。</p>}
              {homeDraft && homeWeightLines.length > 0 ? (
                <>
                  <p className="text-[14px] leading-relaxed" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                    {missingIngredients.length
                      ? `尚未計入${missingIngredients.join('、')}。請填寫整餐營養。`
                      : '已依食材與份量估算，可調整後儲存。'}
                  </p>
                  <p className="text-[13px] leading-relaxed" style={{ color: BB_V2.text.secondary }}>
                    覺得飯比較多？只要按飯多一點。不用知道幾克，系統會自動換算。
                  </p>

                  {hasQuickAdjustableMeal(homeDraft) ? (
                    <MealQuickAdjustPanel
                      value={quickAdjust}
                      onChange={handleQuickAdjustChange}
                      showRice={homeRoles.has('rice')}
                      showMeat={homeRoles.has('meat')}
                      showSauce={homeRoles.has('sauce')}
                    />
                  ) : null}

                  {homePreview && !hasManualMacros ? (
                    <div className="rounded-2xl px-4 py-3" style={{ backgroundColor: BB_V2.bg.canvas }}>
                      <p className="text-[14px]" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                        {missingIngredients.length ? '已辨識食材小計' : '估算約'} {homePreview.calories} kcal
                      </p>
                      <p className="text-[12px] mt-1" style={{ color: BB_V2.text.secondary }}>
                        蛋白質 {homePreview.protein_g}g · 碳水 {homePreview.carbs_g}g · 脂肪 {homePreview.fat_g}g
                      </p>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setGramsOpen(v => !v)}
                    className="flex items-center gap-1 text-[13px]"
                    style={{ color: BB_V2.text.secondary, fontWeight: 500 }}
                  >
                    進階：食材克數
                    {gramsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {gramsOpen ? (
                    <div className="space-y-3">
                      {homeWeightLines.map(line => {
                        const index = homeDraft.ingredients.indexOf(line)
                        const weightMeta = homeDraft.ingredient_weights?.find(w => w.raw_label === line.raw_label)
                        return (
                          <div key={line.raw_label} className="space-y-1">
                            <div className="flex items-center gap-3">
                              <span className="flex-1 text-[14px] truncate" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                                {line.raw_label}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                value={line.amount ?? ''}
                                onChange={e => {
                                  const v = e.target.value
                                  updateHomeLine(index, v === '' ? null : Number(v))
                                }}
                                className="w-24 h-11 px-3 rounded-xl text-[16px] tabular-nums text-right outline-none"
                                style={{ backgroundColor: BB_V2.bg.canvas, color: BB_V2.text.primary }}
                              />
                              <span className="text-[13px] w-6" style={{ color: BB_V2.text.secondary }}>
                                {line.unit === 'ml' ? 'ml' : line.unit === 'piece' ? '份' : 'g'}
                              </span>
                            </div>
                            {weightMeta ? (
                              <p className="text-[11px] pl-1" style={{ color: BB_V2.text.secondary }}>
                                系統估 {weightMeta.estimated_weight_g}g
                                {weightMeta.source === 'user_adjusted' ? ` · 你調成 ${weightMeta.adjusted_weight_g}g` : ''}
                              </p>
                            ) : null}
                          </div>
                        )
                      })}

                      {homeFields?.oil ? (
                        <label className="block space-y-1">
                          <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>用油量</span>
                          <div className="flex flex-wrap gap-2">
                            {OIL_LEVEL_OPTIONS.map(o => (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() => setHomeDraft(prev => (prev ? { ...prev, meal_oil_level: o.id as MealOilLevel } : prev))}
                                className="px-3.5 h-10 rounded-full text-[14px]"
                                style={{
                                  backgroundColor: homeDraft.meal_oil_level === o.id ? BB_V2.accent.orange : BB_V2.bg.canvas,
                                  color: homeDraft.meal_oil_level === o.id ? '#fff' : BB_V2.text.secondary,
                                }}
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>
                        </label>
                      ) : null}

                      {homeFields?.cooking ? (
                        <label className="block space-y-1">
                          <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>烹調方式</span>
                          <div className="flex flex-wrap gap-2">
                            {COOKING_OPTIONS.map(o => (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() => setHomeDraft(prev => (prev ? { ...prev, meal_cooking_method: o.id } : prev))}
                                className="px-3.5 h-10 rounded-full text-[14px]"
                                style={{
                                  backgroundColor: homeDraft.meal_cooking_method === o.id ? BB_V2.accent.orange : BB_V2.bg.canvas,
                                  color: homeDraft.meal_cooking_method === o.id ? '#fff' : BB_V2.text.secondary,
                                }}
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>
                        </label>
                      ) : null}

                      {homeFields?.sauce ? (
                        <label className="block space-y-1">
                          <span className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>醬汁</span>
                          <div className="flex flex-wrap gap-2">
                            {SAUCE_OPTIONS.map(o => (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() => setHomeDraft(prev => (prev ? { ...prev, sauce_level: o.id } : prev))}
                                className="px-3.5 h-10 rounded-full text-[14px]"
                                style={{
                                  backgroundColor: homeDraft.sauce_level === o.id ? BB_V2.accent.orange : BB_V2.bg.canvas,
                                  color: homeDraft.sauce_level === o.id ? '#fff' : BB_V2.text.secondary,
                                }}
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>
                        </label>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
          )}

          {mode === 'unknown' && (
            <p className="text-[13px] leading-relaxed" style={{ color: BB_V2.text.secondary }}>
              先保存照片與名稱，標成待確認，不計入今日統計。之後找到資料可以再更新。
            </p>
          )}
        </div>

        <div className="ios-bottom-sheet__footer px-5 pt-2 pb-4 space-y-2">
          <button
            type="button"
            disabled={!canCommit}
            onClick={handleCommit}
            className="w-full h-14 rounded-[22px] text-[15px] disabled:opacity-40 active:opacity-90"
            style={{ backgroundColor: BB_V2.accent.orange, color: '#fff', fontWeight: 600 }}
          >
            {saving ? '儲存中…' : saveLabel}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="w-full h-11 text-[14px] active:opacity-80"
            style={{ color: BB_V2.text.secondary, fontWeight: 500 }}
          >
            稍後再說
          </button>
        </div>
      </div>
    </AppOverlay>
  )
}
