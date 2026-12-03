'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { X, Scale, ChevronDown, ChevronUp } from 'lucide-react'
import { BB_V2 } from '@/lib/betterbit-v2'
import AppOverlay from '@/components/ui/AppOverlay'
import MealQuickAdjustPanel from '@/components/dashboard/today/MealQuickAdjustPanel'
import type { ManualNutritionInput } from '@/lib/nutrition/unknown-food-flow'
import { getHomeCookedFieldVisibility } from '@/lib/nutrition/food-type-ui'
import {
  DEFAULT_MEAL_QUICK_ADJUST,
} from '@/lib/nutrition/home-cooked/meal-portion-presets'
import {
  applyUserQuickAdjust,
  setIngredientAmount,
  buildPhotoEstimatedMealDraft,
  hasQuickAdjustableMeal,
  inferIngredientRole,
} from '@/lib/nutrition/home-cooked/meal-quick-adjust'
import {
  calculateHomeCookedMeal,
  isHomeCookedDraftComplete,
  parseMealLabelToDraft,
  withSuggestedDefaults,
  type DetectedIngredientLine,
  type HomeCookedMealDraft,
  type MealCookingMethod,
  type MealOilLevel,
  type MealQuickAdjust,
  type SauceLevel,
} from '@/lib/nutrition/home-cooked'
import { OIL_LEVEL_OPTIONS } from '@/lib/nutrition/portion-presets'

const font = 'var(--font-noto-tc), system-ui, sans-serif'
const ICON_STROKE = 1.8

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

export interface IngredientPortionSheetProps {
  open: boolean
  mealLabel: string
  onClose: () => void
  onSave: (draft: HomeCookedMealDraft) => void
  onManualSave?: (input: ManualNutritionInput) => void
  title?: string
  subtitle?: React.ReactNode
  saveLabel?: string
  cancelLabel?: string
  initialDraft?: HomeCookedMealDraft
  initialManual?: {
    calories?: number | null
    protein_g?: number | null
    fat_g?: number | null
    carbs_g?: number | null
  }
}

function parseNum(raw: string): number | null {
  const t = raw.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function unitLabel(unit: DetectedIngredientLine['unit']): string {
  if (unit === 'ml') return 'ml'
  if (unit === 'piece') return '份'
  return 'g'
}

function ChipRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <section className="space-y-2">
      <p className="text-[13px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>
        {label}
      </p>
      <div className="flex flex-wrap gap-2">
        {options.map(opt => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={active}
              className="px-3.5 h-10 rounded-full text-[14px]"
              style={{
                backgroundColor: active ? BB_V2.accent.orange : BB_V2.bg.canvas,
                color: active ? '#FFF' : BB_V2.text.secondary,
                fontWeight: active ? 600 : 400,
              }}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </section>
  )
}

export default function IngredientPortionSheet({
  open,
  mealLabel,
  onClose,
  onSave,
  onManualSave,
  title = '修正餐點',
  subtitle,
  saveLabel = '儲存並計入今日',
  cancelLabel = '取消，保持待確認',
  initialDraft,
  initialManual,
}: IngredientPortionSheetProps) {
  const [draft, setDraft] = useState<HomeCookedMealDraft>(() =>
    initialDraft ?? buildPhotoEstimatedMealDraft(mealLabel)
  )
  const [quickAdjust, setQuickAdjust] = useState<MealQuickAdjust>(DEFAULT_MEAL_QUICK_ADJUST)
  const [gramsOpen, setGramsOpen] = useState(false)
  const [macrosOpen, setMacrosOpen] = useState(false)
  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [fat, setFat] = useState('')
  const [carbs, setCarbs] = useState('')
  const initializedForOpenRef = useRef(false)
  const [nutritionSource, setNutritionSource] = useState<'saved' | 'ingredients' | 'manual'>(initialManual ? 'saved' : 'ingredients')

  useEffect(() => {
    if (!open) {
      initializedForOpenRef.current = false
      return
    }
    if (initializedForOpenRef.current) return
    initializedForOpenRef.current = true

    const nextDraft = initialDraft && (initialDraft.quick_adjust || initialDraft.ingredient_weights?.length)
      ? initialDraft
      : withSuggestedDefaults(initialDraft ?? parseMealLabelToDraft(mealLabel))

    setDraft(nextDraft)
    setQuickAdjust(nextDraft.quick_adjust ?? DEFAULT_MEAL_QUICK_ADJUST)
    setGramsOpen(false)
    setNutritionSource(initialManual ? 'saved' : 'ingredients')
    setMacrosOpen(false)
    setCalories(initialManual?.calories != null ? String(initialManual.calories) : '')
    setProtein(initialManual?.protein_g != null ? String(initialManual.protein_g) : '')
    setFat(initialManual?.fat_g != null ? String(initialManual.fat_g) : '')
    setCarbs(initialManual?.carbs_g != null ? String(initialManual.carbs_g) : '')
    if (
      initialManual?.calories != null ||
      initialManual?.protein_g != null ||
      initialManual?.fat_g != null ||
      initialManual?.carbs_g != null
    ) {
      setMacrosOpen(!nextDraft.ingredients.some(line => line.food_id != null))
    }
  }, [open, mealLabel, initialDraft, initialManual])

  const weightLines = useMemo(
    () => draft.ingredients.filter(i => i.food_id != null),
    [draft.ingredients]
  )
  const missingIngredients = draft.ingredients.filter(line => !line.food_id).map(line => line.raw_label)
  const noDbMatch = weightLines.length === 0
  const fields = useMemo(() => getHomeCookedFieldVisibility(draft), [draft])
  const roles = useMemo(() => new Set(weightLines.map(inferIngredientRole)), [weightLines])

  const preview = useMemo(() => calculateHomeCookedMeal(draft), [draft])
  const canSaveWeight = isHomeCookedDraftComplete(draft)

  const manualNumbers = [calories, protein, fat, carbs]
  const invalidManual = nutritionSource === 'manual' && manualNumbers.some(value => value.trim() !== '' && parseNum(value) == null)
  const emptyManual = nutritionSource === 'manual' && manualNumbers.every(value => value.trim() === '')
  const canSave = nutritionSource === 'saved' || (nutritionSource === 'manual'
    ? !!onManualSave && !emptyManual && !invalidManual
    : canSaveWeight)

  useEffect(() => {
    if (nutritionSource !== 'ingredients') return
    const total = canSaveWeight ? preview : null
    setCalories(total ? String(total.calories) : '')
    setProtein(total ? String(total.protein_g) : '')
    setFat(total ? String(total.fat_g) : '')
    setCarbs(total ? String(total.carbs_g) : '')
  }, [nutritionSource, preview, canSaveWeight])

  function updatePortion(update: (current: HomeCookedMealDraft) => HomeCookedMealDraft) {
    setNutritionSource('ingredients')
    setDraft(update)
  }

  function handleQuickAdjustChange(next: MealQuickAdjust) {
    if (Object.entries(next).every(([key, value]) => quickAdjust[key as keyof MealQuickAdjust] === value)) return
    setQuickAdjust(next)
    updatePortion(prev => applyUserQuickAdjust(prev, next))
  }

  function handleSave() {
    if (!canSave) return
    if (nutritionSource === 'saved') {
      onClose()
      return
    }
    if (nutritionSource === 'manual' && onManualSave) {
      onManualSave({
        calories: parseNum(calories),
        protein_g: parseNum(protein),
        fat_g: parseNum(fat),
        carbs_g: parseNum(carbs),
        portion: weightLines
          .filter(l => l.amount)
          .map(l => `${l.name_zh} ${l.amount}${unitLabel(l.unit)}`)
          .join('、') || mealLabel,
        source_note: 'manual_override',
      })
      return
    }
    if (canSaveWeight) onSave(draft)
  }

  const macroField = (label: string, value: string, onChange: (v: string) => void, unit: string) => (
    <label className="block">
      <span className="text-[13px] mb-1.5 block" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>
        {label}
      </span>
      <div className="flex items-center gap-2 px-4 py-3 rounded-2xl" style={{ backgroundColor: BB_V2.bg.canvas }}>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          aria-invalid={value !== '' && parseNum(value) == null}
          value={value}
          onChange={e => {
            setNutritionSource('manual')
            onChange(e.target.value)
          }}
          className="flex-1 bg-transparent text-base outline-none min-w-0 tabular-nums"
          style={{ color: BB_V2.text.primary }}
          placeholder="—"
        />
        <span className="text-[13px] shrink-0" style={{ color: BB_V2.text.secondary }}>
          {unit}
        </span>
      </div>
    </label>
  )

  return (
    <AppOverlay open={open} onClose={onClose} variant="sheet">
      <div
        className="ios-bottom-sheet max-w-lg mx-auto w-full"
        style={{
          fontFamily: font,
          backgroundColor: BB_V2.bg.card,
          borderRadius: '28px 28px 0 0',
          boxShadow: '0 -8px 40px rgba(0, 0, 0, 0.08)',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div className="shrink-0 px-5 pt-5 pb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[20px]" style={{ color: BB_V2.text.primary, fontWeight: 700 }}>
              {title}
            </h2>
            {subtitle ? (
              <p className="text-[13px] mt-2 leading-relaxed" style={{ color: BB_V2.text.secondary }}>
                {subtitle}
              </p>
            ) : null}
            <p className="text-[15px] mt-2" style={{ color: BB_V2.text.primary, fontWeight: 600 }}>
              {mealLabel}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 -mr-1 shrink-0" aria-label="關閉">
            <X className="h-5 w-5" strokeWidth={ICON_STROKE} style={{ color: BB_V2.text.secondary }} />
          </button>
        </div>

        <div className="ios-bottom-sheet__scroll px-5 pb-2 space-y-5">
          {noDbMatch ? (
            <section
              className="rounded-2xl px-4 py-4 space-y-3"
              style={{ backgroundColor: BB_V2.bg.canvas, border: `1px solid ${BB_V2.divider}` }}
            >
              <p className="text-[14px] leading-relaxed" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                資料庫尚無「{mealLabel}」的對應食材。
              </p>
              <p className="text-[13px] leading-relaxed" style={{ color: BB_V2.text.secondary }}>
                請展開下方進階欄位，手動填寫營養素。
              </p>
            </section>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-[14px] leading-relaxed" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                  {missingIngredients.length
                      ? `尚未計入${missingIngredients.join('、')}。請在下方手動填寫整餐營養。`
                      : '已依食材與份量估算，可調整後儲存。'}
                </p>
                <p className="text-[13px] leading-relaxed" style={{ color: BB_V2.text.secondary }}>
                  覺得飯比較多？只要按飯多一點。不用知道幾克，系統會自動換算。
                </p>
              </div>

              {hasQuickAdjustableMeal(draft) ? (
                <MealQuickAdjustPanel
                  value={quickAdjust}
                  onChange={handleQuickAdjustChange}
                  showRice={roles.has('rice')}
                  showMeat={roles.has('meat')}
                  showSauce={roles.has('sauce')}
                />
              ) : null}

              {nutritionSource === 'saved' && initialManual?.calories != null && (
                <p className="text-[14px]" style={{ color: BB_V2.text.primary }}>目前紀錄 {initialManual.calories} kcal</p>
              )}
              {preview && nutritionSource === 'ingredients' ? (
                <section
                  className="rounded-2xl px-4 py-3"
                  style={{ backgroundColor: BB_V2.bg.canvas, border: `1px solid ${BB_V2.divider}` }}
                >
                  <p className="text-[14px]" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                    {missingIngredients.length ? '已辨識食材小計' : '估算約'} {preview.calories} kcal
                  </p>
                  <p className="text-[12px] mt-1" style={{ color: BB_V2.text.secondary }}>
                    蛋白質 {preview.protein_g}g · 碳水 {preview.carbs_g}g · 脂肪 {preview.fat_g}g
                  </p>
                </section>
              ) : null}
            </>
          )}

          {!noDbMatch ? (
            <section>
              <button
                type="button"
                aria-expanded={gramsOpen}
                onClick={() => setGramsOpen(v => !v)}
                className="flex items-center gap-1.5 text-[13px] w-full"
                style={{ color: BB_V2.text.secondary, fontWeight: 500 }}
              >
                {gramsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                進階：食材克數
              </button>
              {gramsOpen ? (
                <div className="space-y-4 mt-3">
                  {weightLines.map((line, weightIndex) => {
                    const index = draft.ingredients.indexOf(line)
                    const weightMeta = draft.ingredient_weights?.[weightIndex]
                    return (
                      <div key={`${line.raw_label}-${index}`} className="space-y-1">
                        <div className="flex items-center gap-3">
                          <span className="flex-1 text-[15px] truncate" style={{ color: BB_V2.text.primary, fontWeight: 500 }}>
                            {line.raw_label}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            aria-label={`${line.raw_label}份量（${unitLabel(line.unit)}）`}
                            value={line.amount ?? ''}
                            onChange={e => {
                              const v = e.target.value
                              updatePortion(prev => setIngredientAmount(prev, index, v === '' ? null : Number(v)))
                            }}
                            className="w-24 h-12 px-3 rounded-xl text-[16px] tabular-nums text-right outline-none"
                            style={{
                              backgroundColor: BB_V2.bg.canvas,
                              color: BB_V2.text.primary,
                              border: `1px solid ${BB_V2.divider}`,
                            }}
                          />
                          <span className="text-[14px] w-6 shrink-0" style={{ color: BB_V2.text.secondary }}>
                            {unitLabel(line.unit)}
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

                  {fields.oil ? (
                    <ChipRow
                      label="用油量"
                      options={OIL_LEVEL_OPTIONS.map(o => ({ id: o.id, label: o.label }))}
                      value={draft.meal_oil_level}
                      onChange={meal_oil_level =>
                        updatePortion(prev => ({ ...prev, meal_oil_level: meal_oil_level as MealOilLevel }))
                      }
                    />
                  ) : null}

                  {fields.cooking ? (
                    <ChipRow
                      label="烹調方式"
                      options={COOKING_OPTIONS}
                      value={draft.meal_cooking_method}
                      onChange={meal_cooking_method =>
                        updatePortion(prev => ({ ...prev, meal_cooking_method }))
                      }
                    />
                  ) : null}

                  {fields.sauce ? (
                    <ChipRow
                      label="醬汁"
                      options={SAUCE_OPTIONS}
                      value={draft.sauce_level}
                      onChange={sauce_level => updatePortion(prev => ({ ...prev, sauce_level }))}
                    />
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          <section>
            <button
              type="button"
              aria-expanded={macrosOpen}
              onClick={() => setMacrosOpen(v => !v)}
              className="flex items-center gap-1.5 text-[13px] w-full"
              style={{ color: BB_V2.text.secondary, fontWeight: 500 }}
            >
              {macrosOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              進階：手動修正營養素
            </button>
            {macrosOpen ? (
              <div className="space-y-3 mt-3">
                <div className="grid grid-cols-2 gap-3">
                  {macroField('熱量', calories, setCalories, 'kcal')}
                  {macroField('蛋白質', protein, setProtein, 'g')}
                  {macroField('碳水', carbs, setCarbs, 'g')}
                  {macroField('脂肪', fat, setFat, 'g')}
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: BB_V2.text.secondary }}>
                  只有在你主動填寫時，才會覆蓋上方的份量估算。
                </p>
              </div>
            ) : null}
          </section>
        </div>

        <div className="px-5 pt-3 pb-8 space-y-2">
          {invalidManual || emptyManual ? (
            <p role="status" className="text-sm" style={{ color: BB_V2.text.secondary }}>
              {invalidManual ? '營養數值應為 0 或正數。' : '請至少填寫一項營養數值。'}
            </p>
          ) : null}
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="w-full h-12 rounded-[20px] text-[15px] flex items-center justify-center gap-2 disabled:opacity-40"
            style={{ backgroundColor: BB_V2.accent.orange, color: '#FFFFFF', fontWeight: 600 }}
          >
            <Scale className="h-4 w-4" strokeWidth={ICON_STROKE} />
            {saveLabel}
          </button>
          <button type="button" onClick={onClose} className="w-full h-10 text-[13px]" style={{ color: BB_V2.text.secondary }}>
            {cancelLabel}
          </button>
        </div>
      </div>
    </AppOverlay>
  )
}
