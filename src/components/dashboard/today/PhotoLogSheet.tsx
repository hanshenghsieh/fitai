'use client'

import type { PhotoComponentSelection } from '@/lib/nutrition/photo-meal-components'
import VegetablePhotoCorrection from './VegetablePhotoCorrection'
import type { PhotoVegetablePortion } from '@/lib/nutrition/photo-vegetable-portion'
import PhotoMealComponentsReview from './PhotoMealComponentsReview'
import PhotoIngredientCorrection from './PhotoIngredientCorrection'
import type { SearchV2Candidate } from '@/lib/nutrition/search-v2/types'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Camera, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { TODAY } from '@/lib/today-design'
import { BB_V2 } from '@/lib/betterbit-v2'
import BBCard from '@/components/ui/BBCard'
import AppOverlay from '@/components/ui/AppOverlay'
import {
  captureFoodPhotoFromCamera,
  isCapacitorCameraUsable,
  pickFoodPhotoFromGallery,
} from '@/lib/native-camera'
import { isPhotoSoupRecipe, consumedPhotoGrams, resolvePhotoV2Outcome } from '@/lib/nutrition/search-v2/photo-pipeline'
import type { PhotoAccuracyState } from '@/lib/nutrition/photo-log-accuracy'
import { createPhotoAccuracyState, photoAccuracyStateFromV2, photoAccuracyDisplayMacros } from '@/lib/nutrition/photo-log-accuracy'
import type { PhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import { applyReviewedPhotoProduct } from '@/lib/nutrition/search-v2/photo-pipeline'
import type { ConfirmationQuestion, UserConfirmationAnswers } from '@/lib/nutrition/types'
import { isNativeIOS } from '@/lib/capacitor-native'
import type { FoodPhotoSource } from '@/lib/food-capture'
import { verifiedMenuChoices, verifiedProductForQuery, type VerifiedMenuProduct } from '@/lib/nutrition/verified-product-lookup'
import { isPhotoConfirmDisabled } from '@/lib/nutrition/photo-confirm-readiness'

const ICON_STROKE = TODAY.iconStroke
const IOS_LITE_CANDIDATE_LIMIT = 3
const portionGramsFormat = new Intl.NumberFormat('zh-TW', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  useGrouping: false,
})

export interface PhotoLogDraft {
  file: File
  source: FoodPhotoSource
  previewUrl: string
  dataUrl?: string
  componentSelection?: PhotoComponentSelection
  reviewedIngredients?: { query: string; candidate: SearchV2Candidate }
  vegetablePortion?: PhotoVegetablePortion
  name: string
  calories: number | null
  protein_g: number | null
  carbs_g?: number | null
  fat_g?: number | null
  loading: boolean
  /** Soft inline hint when AI estimate needs manual follow-up (not a hard failure). */
  recognitionHint?: string
  /** iOS: text-only nutrition match in flight after AI label returns. */
  matchingNutrition?: boolean
  accuracy?: PhotoAccuracyState
  /** iOS: keep slim server snapshot; hydrate accuracy only on save. */
  photo_v2?: PhotoV2State
}

export function applyReviewedProductToDraft(draft: PhotoLogDraft, product: VerifiedMenuProduct): PhotoLogDraft {
  if (draft.loading || draft.matchingNutrition) return draft
  const original = draft.accuracy?.v2 ?? draft.photo_v2 ?? createPhotoAccuracyState(draft.name).v2
  const accuracy = photoAccuracyStateFromV2(applyReviewedPhotoProduct(original, product))
  return {
    ...draft,
    ...photoAccuracyDisplayMacros(accuracy),
    name: product.name,
    accuracy,
    photo_v2: undefined,
    recognitionHint: undefined,
  }
}

interface Props {
  open: boolean
  targetDate: string
  draft: PhotoLogDraft | null
  processing?: boolean
  accuracyEnabled?: boolean
  onClose: () => void
  onPickFile: (file: File, source: FoodPhotoSource) => void
  onDraftChange: (patch: Partial<Pick<PhotoLogDraft, 'name' | 'calories' | 'protein_g' | 'componentSelection' | 'vegetablePortion' | 'reviewedIngredients'>>) => void
  onAccuracyChange?: (patch: Partial<UserConfirmationAnswers>) => void
  onSave: () => void
  saving?: boolean
  onBackToCapture?: () => void
  onFoodCorrection?: (query: string, candidate: SearchV2Candidate) => void
  onOpenManualCorrection?: () => void
  onPhotoV2Select?: (candidateId: string) => void
  onSavePhotoOnly?: () => void
  onRetryUpload?: () => void
  onReviewedProduct?: (product: VerifiedMenuProduct) => void
}

function CaptureStep({
  onPickFile,
  onClose,
}: {
  onPickFile: (file: File, source: FoodPhotoSource) => void
  onClose: () => void
}) {
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [picking, setPicking] = useState(false)
  const nativeCamera = isCapacitorCameraUsable()

  useEffect(() => {
    const clearPicking = () => setPicking(false)
    window.addEventListener('focus', clearPicking)
    return () => window.removeEventListener('focus', clearPicking)
  }, [])

  const handleFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    source: FoodPhotoSource
  ) => {
    setPicking(false)
    const f = e.target.files?.[0]
    if (f) onPickFile(f, source)
    e.target.value = ''
  }

  async function handleNativePick(mode: 'camera' | 'gallery') {
    setPicking(true)
    const result =
      mode === 'camera' ? await captureFoodPhotoFromCamera() : await pickFoodPhotoFromGallery()
    setPicking(false)
    if (result.ok) {
      onPickFile(result.file, result.source)
      return
    }
    if (result.reason === 'denied') {
      toast.error(
        mode === 'camera'
          ? '需要相機權限，請到 iPhone 設定中開啟。'
          : '需要相簿權限，請到 iPhone 設定中開啟。'
      )
      return
    }
    if (result.reason === 'unavailable') {
      toast.error('無法開啟相機，請稍後再試')
    }
  }

  function openCamera() {
    if (nativeCamera) {
      void handleNativePick('camera')
      return
    }
    setPicking(true)
    cameraRef.current?.click()
  }

  function openGallery() {
    if (nativeCamera) {
      void handleNativePick('gallery')
      return
    }
    setPicking(true)
    galleryRef.current?.click()
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={onClose}
          className="flex items-center gap-1.5 text-[13px]"
          style={{ color: TODAY.textSecondary, fontWeight: 500 }}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={ICON_STROKE} />
          返回
        </button>
        <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="關閉">
          <X className="h-5 w-5" strokeWidth={ICON_STROKE} style={{ color: TODAY.textSecondary }} />
        </button>
      </div>
      <div className="flex-1 px-5 flex flex-col items-center justify-center gap-6 min-h-[240px] pb-4">
        {!nativeCamera && (
          <>
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={event => handleFile(event, 'camera')}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={event => handleFile(event, 'library')}
            />
          </>
        )}

        <button
          type="button"
          disabled={picking}
          onClick={openCamera}
          className="w-full max-w-xs flex flex-col items-center gap-3 py-6 rounded-[28px] active:opacity-85 touch-manipulation"
          style={{ backgroundColor: TODAY.surface }}
        >
          <span
            className="flex items-center justify-center rounded-full"
            style={{ width: 72, height: 72, backgroundColor: TODAY.mocha, boxShadow: TODAY.thumbShadow }}
          >
            <Camera className="h-8 w-8 text-white" strokeWidth={ICON_STROKE} />
          </span>
          <span className="text-center">
            <span className="block text-[16px]" style={{ color: TODAY.text, fontWeight: 600 }}>
              拍今天吃的
            </span>
            <span className="block text-[13px] mt-1" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
              {picking ? '開啟中…' : '開啟相機拍照'}
            </span>
          </span>
        </button>

        <button
          type="button"
          disabled={picking}
          onClick={openGallery}
          className="w-full max-w-xs h-14 rounded-[22px] text-[15px] active:opacity-90 touch-manipulation"
          style={{
            backgroundColor: TODAY.card,
            color: TODAY.mocha,
            fontWeight: 500,
            border: `1.5px solid ${TODAY.mocha}`,
          }}
        >
          從相簿選擇
        </button>
        <p className="text-[11px] text-center px-2 leading-relaxed max-w-xs" style={{ color: TODAY.textSecondary }}>
          AI 估算僅供參考，不能代替專業營養或醫療建議。
        </p>
      </div>
    </div>
  )
}

function guessFoodTags(name: string): string[] {
  const parts = name.split(/[+＋、,，]/).map(s => s.trim()).filter(Boolean)
  if (parts.length > 1) return parts.slice(0, 4)
  if (name) return [name]
  return []
}

function FoodTag({ label, style }: { label: string; style?: React.CSSProperties }) {
  return (
    <span
      className="px-3 py-1.5 text-[12px] backdrop-blur-md"
      style={{
        borderRadius: BB_V2.radius.pill,
        backgroundColor: 'rgba(255,255,255,0.88)',
        color: BB_V2.text.primary,
        fontWeight: 600,
        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
        ...style,
      }}
    >
      {label}
    </span>
  )
}

function PhotoFlowStepHint({ current, photoOnly }: { current: 1 | 2 | 3; photoOnly: boolean }) {
  const label =
    current === 1
      ? '步驟 1/3 · AI 幫你估算'
      : current === 2
        ? '步驟 2/3 · 你確認或修正'
        : photoOnly ? '步驟 3/3 · 儲存照片，營養待補' : '步驟 3/3 · 加入今日紀錄'
  return (
    <p className="text-[12px] text-center" style={{ color: TODAY.textSecondary, fontWeight: 500 }}>
      {label}
    </p>
  )
}

function PhotoReviewFooter({
  draft,
  saving,
  readyForLog,
  iosLiteMode,
  onSave,
  onSavePhotoOnly,
  onOpenManualCorrection,
  onClose,
}: {
  draft: PhotoLogDraft
  saving?: boolean
  readyForLog: boolean
  iosLiteMode: boolean
  onSave: () => void
  onSavePhotoOnly?: () => void
  onOpenManualCorrection?: () => void
  onClose: () => void
}) {
  const awaitingNutrition = draft.loading || draft.matchingNutrition
  const step = awaitingNutrition ? 1 : readyForLog || iosLiteMode ? 3 : 2
  const primaryDisabled = isPhotoConfirmDisabled({
    loading: draft.loading,
    matchingNutrition: draft.matchingNutrition,
    saving,
    nameTrim: draft.name.trim(),
    iosLiteMode,
    hasSavePhotoOnly: !!onSavePhotoOnly,
    readyForLog,
  })
  const photoOnly = iosLiteMode || (draft.accuracy
    ? draft.accuracy.nutrition_status === 'unknown'
    : !!draft.photo_v2 && resolvePhotoV2Outcome(draft.photo_v2).action === 'create_unknown')
  const deferPortion = !photoOnly && !awaitingNutrition && !readyForLog && draft.accuracy?.requires_portion_choice && onSavePhotoOnly
  const handlePrimary = photoOnly && onSavePhotoOnly ? onSavePhotoOnly : onSave

  return (
    <div className="ios-bottom-sheet__footer shrink-0 px-5 pt-2 pb-3 space-y-2">
      <PhotoFlowStepHint current={step} photoOnly={photoOnly} />
      <p className="text-[11px] text-center leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400, opacity: 0.85 }}>
        {awaitingNutrition ? '完成後即可確認食物和份量。' : photoOnly
          ? '補上食物與份量後，熱量和營養才會計入每日總量。'
          : readyForLog
            ? '確認沒問題就加入今日紀錄。'
            : '選好最接近的品項，或用手動修正微調。'}
      </p>
      <button
        type="button"
        disabled={primaryDisabled}
        onClick={handlePrimary}
        className="w-full text-[17px] disabled:opacity-40 active:scale-[0.99] transition-transform"
        style={{
          height: 56,
          borderRadius: BB_V2.radius.button,
          backgroundColor: BB_V2.accent.orange,
          color: '#FFFFFF',
          fontWeight: 600,
        }}
      >
        {photoOnly ? (saving ? '儲存照片中…' : '只存照片（營養待補）') : (saving ? '加入中…' : '加入今日紀錄')}
      </button>
      {onOpenManualCorrection ? (
        <button
          type="button"
          disabled={awaitingNutrition || saving}
          onClick={onOpenManualCorrection}
          className="w-full h-12 text-[15px] disabled:opacity-40 active:opacity-90"
          style={{
            borderRadius: BB_V2.radius.button,
            backgroundColor: TODAY.pillBg,
            color: TODAY.mocha,
            fontWeight: 600,
          }}
        >
          {photoOnly ? '手動修正食物與份量' : '手動修正'}
        </button>
      ) : null}
      <button
        type="button"
        onClick={deferPortion || onClose}
        disabled={saving}
        className="w-full h-11 text-[14px] active:opacity-80"
        style={{ color: TODAY.textSecondary, fontWeight: 500 }}
      >
        {deferPortion ? (draft.accuracy?.recipe_review?.components ? '先存照片，稍後補食材與份量' : '先存照片，稍後補份量') : '稍後再說'}
      </button>
    </div>
  )
}

function IosLiteConfirmSection({
  photoV2,
  selectedId,
  onPhotoV2Select,
}: {
  photoV2: PhotoV2State
  selectedId?: string
  onPhotoV2Select?: (candidateId: string) => void
}) {
  const unknown = photoV2.outcome.action === 'create_unknown'
  const candidates = photoV2.outcome.candidates.slice(0, IOS_LITE_CANDIDATE_LIMIT)

  if (unknown) {
    return (
      <div className="space-y-3 p-4" style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}>
        <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
          請確認照片裡的食物
        </p>
        <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
          點「手動修正」選食物，或輸入實際用的食材和份量。
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3 p-4" style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}>
      <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
        這餐看起來像這樣
      </p>
      <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
        選最接近的一項；不確定可以點下方「手動修正」。
      </p>
      {candidates.length > 0 && (
        <div className="flex flex-col gap-2">
          {candidates.map(c => {
            const active = c.id === selectedId
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onPhotoV2Select?.(c.id)}
                className="w-full px-4 py-3 text-[14px] text-left active:opacity-85"
                style={{
                  borderRadius: 20,
                  backgroundColor: active ? TODAY.pillActiveBg : TODAY.card,
                  color: active ? TODAY.pillActiveText : TODAY.text,
                  fontWeight: active ? 600 : 500,
                  border: active ? 'none' : `1.5px solid ${TODAY.pillBg}`,
                }}
              >
                {c.store ? `${c.store} · ${c.name}` : c.name}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function AccuracyConfirmSection({
  accuracy,
  onAccuracyChange,
  onCorrectIdentity,
  onFoodCorrection,
  saving,
  componentSelection,
  onComponentSelection,
}: {
  accuracy: PhotoAccuracyState
  onCorrectIdentity?: () => void
  onAccuracyChange: NonNullable<Props['onAccuracyChange']>
  onFoodCorrection?: Props['onFoodCorrection']
  componentSelection?: PhotoComponentSelection
  onComponentSelection?: (selection: PhotoComponentSelection) => void
  saving?: boolean
}) {
  const mustChoose = accuracy.v2.outcome.action === 'pick_candidate' && !accuracy.v2.outcome.official_record
  const selectedId = accuracy.answers.selected_candidate_id ?? (mustChoose ? undefined : accuracy.candidates[0]?.id)
  const questions = accuracy.confirmation_questions.slice(0, 3)
  const confirmed = accuracy.answers.user_confirmed === true
  const ready = accuracy.ready_for_food_log
  const unknown = accuracy.nutrition_status === 'unknown'

  const answerFor = (qid: ConfirmationQuestion['id']) => accuracy.answers[qid]

  const recipe = accuracy.recipe_review
  if (recipe?.components && (recipe.needsIngredientAmounts || accuracy.answers.confirmed_recipe_id !== recipe.id)) {
    return <PhotoMealComponentsReview key={recipe.id} components={recipe.components} saving={saving}
      initialKept={componentSelection?.reviewId === recipe.id ? componentSelection.kept : undefined}
      onKeptChange={kept => onComponentSelection?.({ reviewId: recipe.id, suggested: recipe.components!, kept })}
      onConfirmAll={recipe.needsIngredientAmounts ? undefined : () => onAccuracyChange({ confirmed_recipe_id: recipe.id })} onChoose={onFoodCorrection} />
  }
  if (recipe && accuracy.answers.confirmed_recipe_id !== recipe.id) {
    const eggs = recipe.id === 'wholefood-egg-scrambled-usda'
    if (!eggs && !isPhotoSoupRecipe(accuracy.label, recipe.name)) {
      return (
        <section className="space-y-2 rounded-2xl p-4" style={{ backgroundColor: TODAY.surface }}>
          <h3 className="font-semibold">照片裡是「{recipe.name}」嗎？</h3>
          <p className="text-sm">這個品項是 AI 看圖推測的。認對了，再填你吃的份量。</p>
          <button type="button" className="min-h-11 rounded-xl border px-4 text-sm font-semibold"
            onClick={() => onAccuracyChange({ confirmed_recipe_id: recipe.id })}>是這個食物</button>
          {onCorrectIdentity && <button type="button" className="min-h-11 rounded-xl border px-4 text-sm font-semibold"
            onClick={onCorrectIdentity}>換成我吃的食物</button>}
        </section>
      )
    }
    return (
      <section className="space-y-2 rounded-2xl p-4" style={{ backgroundColor: TODAY.surface }}>
        <h3 className="font-semibold">{eggs ? '要用炒蛋成品的參考值嗎？' : '這一碗是「' + recipe.name + '」嗎？'}</h3>
        <p className="text-sm">{eggs ? '若知道用量，可在上方填雞蛋、油和奶。不清楚食譜時，可用 USDA 的一般炒蛋資料，依成品重量估算。' : '請核對主料和湯底。豆腐、勾芡、奶或用油都會影響熱量。配方不同時，可在上方填實際食材。'}</p>
        <button type="button" className="min-h-11 rounded-xl border px-4 text-sm font-semibold"
          onClick={() => onAccuracyChange({ confirmed_recipe_id: recipe.id })}>{eggs ? '用一般炒蛋參考值' : '這道菜相符，依此估算'}</button>
      </section>
    )
  }

  if (unknown) {
    return (
      <div className="space-y-3 p-4" style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}>
        <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
          請確認照片裡的食物
        </p>
        <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
          點「手動修正」選食物，或輸入實際用的食材和份量。
        </p>
      </div>
    )
  }

  // CASE 1 (trusted Level A) / CASE 3 (AI or compound-DB estimate): a
  // confirmed answer already exists — never show the "pick one of these"
  // picker alongside it. Only CASE 2 (ambiguous Level B, not yet picked)
  // renders a picker.
  if (!accuracy.show_candidate_picker) {
    // Build 38 BUG 4 — is_ai_estimate (Level C) previously rendered ONLY
    // this informational text, with no control anywhere that could set
    // user_confirmed=true. photoV2ReadyForLog requires user_confirmed for
    // Level C, so the estimate could be *shown* but never *saved* — a
    // dead-end (the only way forward was the unrelated "手動修正" flow).
    // Reuses the exact same confirm button/action as the picker branch
    // below, just gated on is_ai_estimate instead of a selected candidate.
    const reviewPortion = accuracy.requires_portion_choice === true
    const isAiEstimate = accuracy.estimate_provenance === 'ai_estimate'
    const isGenericMenu = accuracy.estimate_provenance === 'generic_menu_estimate'
    const isIngredientSum = accuracy.estimate_provenance === 'compound_db_estimate'
    const estimatedGrams = accuracy.reference_weight_g
    const isWeighableIngredient = Boolean(estimatedGrams && !accuracy.estimate_provenance && !accuracy.reviewed_serving)
    const measuring = accuracy.answers.portion_size === 'measured'
    const estimating = accuracy.answers.portion_size === 'estimated'
    const editingWeight = measuring || estimating
    const inputWeight = measuring ? accuracy.answers.consumed_weight_g : accuracy.answers.user_estimated_weight_g
    const validWeight = consumedPhotoGrams(inputWeight) != null
    const reference = accuracy.reviewed_serving
    const servings = reference?.servings ?? (accuracy.answers.portion_size === 'half' ? 0.5 : accuracy.answers.portion_size === 'two' ? 2 : 1)
    return (
      <div className="space-y-3 p-4" style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}>
        <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
          {accuracy.is_ai_estimate ? (isAiEstimate ? '🟡 AI 營養估算' : '🟡 營養估算') : '這餐看起來像這樣'}
        </p>
        <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
          {accuracy.is_ai_estimate
            ? isAiEstimate
              ? '資料庫查無資料，以下為 AI 估算僅供參考，請確認或手動修正。'
              : isGenericMenu ? '這是同類餐點的估算，實際食譜與份量可能不同。' : accuracy.ui_message || '請依實際食用份量確認食材估算。'
            : isWeighableIngredient ? '依所選食材的營養資料計算，可調整實際食用份量。'
            : '營養資料來自官方資料庫，確認後點下方「加入今日紀錄」。'}
        </p>
        {reviewPortion && !accuracy.show_macros && <p className="text-[15px] font-semibold">{accuracy.recipe_review?.name ?? accuracy.label}</p>}
        {(reference || accuracy.estimate_provenance || isWeighableIngredient || reviewPortion) && (
          <fieldset className="space-y-1">
            <legend className="text-[13px] font-semibold">實際吃了多少？</legend>
            <p className="text-[12px]" style={{ color: TODAY.textSecondary }}>
              {reference
                ? `每份官方標示（${reference.size}）· ${reference.macros.calories} kcal · 蛋白質 ${reference.macros.protein}g · 碳水 ${reference.macros.carbs}g · 脂肪 ${reference.macros.fat}g`
                : reviewPortion ? (estimatedGrams
                  ? '這張照片無法確認重量。可選參考值、自行估重或輸入實秤克數。'
                  : '這張照片無法確認份量。請選吃下的參考份量，或手動修正食材。')
                : isWeighableIngredient ? `目前以可食部分 ${estimatedGrams} g 計算。輸入去殼、去骨後的重量可重新換算。`
                : isIngredientSum && estimatedGrams ? `食材參考份量合計 ${estimatedGrams} g。輸入食用重量會依原食材比例換算。`
                : isIngredientSum ? '1 份為畫面所列食材合計的參考份量。'
                : estimatedGrams ? `AI 估計這一份約 ${estimatedGrams} g。輸入實際吃下的重量，可按比例重算營養。`
                : isAiEstimate ? '1 份是 AI 依餐點名稱估算的份量。' : '1 份是同類餐點資料庫的參考份量。'}
            </p>
            <div className="flex flex-wrap gap-3">
              {([['half', 0.5], ['one', 1], ['two', 2]] as const).map(([value, count]) => (
                <label key={value} className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 text-[14px]">
                  <input
                    type="radio"
                    name="photo-estimate-serving"
                    checked={!editingWeight && (!reviewPortion || !!accuracy.answers.portion_size) && servings === count}
                    onChange={() => onAccuracyChange(reviewPortion ? { portion_size: value, user_confirmed: true } : { portion_size: value })}
                  />
                  {reviewPortion && estimatedGrams ? `估約 ${Math.round(estimatedGrams * count * 10) / 10} g` : `${count} 份`}
                </label>
              ))}
              {reviewPortion && estimatedGrams && (
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 text-[14px]">
                  <input type="radio" name="photo-estimate-serving" checked={estimating}
                    onChange={() => onAccuracyChange({ portion_size: 'estimated' })} />
                  自行估重
                </label>
              )}
              {estimatedGrams && (
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 text-[14px]">
                  <input type="radio" name="photo-estimate-serving" checked={measuring}
                    onChange={() => onAccuracyChange({ portion_size: 'measured' })} />
                  輸入實秤重量
                </label>
              )}
            </div>
            {estimatedGrams && editingWeight && (
              <label className="block text-[13px]">
                {measuring ? '實秤可食重量（g）' : '你估計吃下的重量（g）'}
                <input type="number" inputMode="decimal" min="0" step="any" placeholder="克數"
                  className="mt-1 block w-full rounded-xl border px-3 py-2 text-base"
                  value={inputWeight ?? ''}
                  onChange={event => onAccuracyChange(measuring ? { consumed_weight_g: event.target.value } : { user_estimated_weight_g: event.target.value })} />
                {!validWeight && <span>請輸入大於 0 的克數。</span>}
              </label>
            )}
          </fieldset>
        )}
        {(accuracy.is_ai_estimate || reviewPortion) && !confirmed && (!reviewPortion || editingWeight) && (
          <button
            type="button"
            onClick={() => onAccuracyChange({ user_confirmed: true })}
            disabled={editingWeight && !validWeight}
            className="w-full h-11 text-[14px] active:opacity-90"
            style={{
              borderRadius: 20,
              backgroundColor: TODAY.card,
              color: TODAY.mocha,
              fontWeight: 600,
              border: `1px solid ${BB_V2.divider}`,
            }}
          >
            {isGenericMenu ? '照目前估算記錄' : '這樣記錄可以'}
          </button>
        )}
      </div>
    )
  }

  return (
    <div
      className="space-y-4 p-4"
      style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}
    >
      <div className="space-y-1">
        <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
          這餐看起來像這樣
        </p>
        <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
          {accuracy.visual_parse.category_confidence === 'low'
            ? '照片辨識信心較低，請確認品項，或點「手動修正」。'
            : mustChoose ? accuracy.ui_message : '請選擇最接近的品項，也可以點「手動修正」。'}
        </p>
      </div>

      {accuracy.candidates.length > 0 && (
        <div
          className="max-h-[220px] overflow-y-auto overscroll-contain -mx-1 px-1"
        >
          <div className="flex flex-wrap gap-2">
            {accuracy.candidates.map(c => {
              const active = c.id === selectedId
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onAccuracyChange({ selected_candidate_id: c.id, user_confirmed: false })}
                  className="px-4 py-2.5 text-[14px] active:opacity-85 text-left"
                  style={{
                    borderRadius: 20,
                    backgroundColor: active ? TODAY.pillActiveBg : TODAY.card,
                    color: active ? TODAY.pillActiveText : TODAY.text,
                    fontWeight: active ? 600 : 500,
                    border: active ? 'none' : `1.5px solid ${TODAY.pillBg}`,
                    maxWidth: '100%',
                  }}
                >
                  {c.display_name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {questions.map(q => (
        <div key={q.id} className="space-y-2">
          <p className="text-[13px]" style={{ color: TODAY.textSecondary, fontWeight: 500 }}>
            {q.prompt}
          </p>
          <div className="flex flex-wrap gap-2">
            {q.options.map(opt => {
              const active = answerFor(q.id) === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onAccuracyChange({ [q.id]: opt.id, user_confirmed: false })}
                  className="px-3.5 py-2 text-[13px] active:opacity-85"
                  style={{
                    borderRadius: 18,
                    backgroundColor: active ? TODAY.pillBg : TODAY.card,
                    color: TODAY.text,
                    fontWeight: active ? 600 : 500,
                    border: `1.5px solid ${active ? TODAY.mocha : 'rgba(142, 131, 120, 0.18)'}`,
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}

      {!confirmed && questions.length > 0 && (
        <p className="text-[12px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
          選好之後，點下方「加入今日紀錄」。
        </p>
      )}

      {selectedId && !confirmed && (
        <button
          type="button"
          onClick={() => onAccuracyChange({ selected_candidate_id: selectedId, user_confirmed: true })}
          className="w-full h-11 text-[14px] active:opacity-90"
          style={{
            borderRadius: 20,
            backgroundColor: TODAY.card,
            color: TODAY.mocha,
            fontWeight: 600,
            border: `1px solid ${BB_V2.divider}`,
          }}
        >
          這樣記錄可以
        </button>
      )}

      {confirmed && ready && accuracy.show_macros && (
        <p className="text-[13px] text-center leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
          好，我記下來了。營養資料來自官方資料庫。
        </p>
      )}
    </div>
  )
}

function ReviewedProductPicker({ onChoose }: { onChoose: (product: VerifiedMenuProduct) => void }) {
  const [open, setOpen] = useState(false)
  const [store, setStore] = useState('')
  const storeNames = [...new Set(verifiedMenuChoices.map(item => item.store))]
  return (
    <div className="space-y-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="min-h-11 text-[15px] font-semibold" style={{ color: TODAY.mocha }}>
        選擇品牌與商品
      </button>
      {open && (
        <div className="space-y-2">
          <label className="block text-[14px]">
            <span className="block mb-1">品牌</span>
            <select value={store} onChange={event => setStore(event.target.value)}
              className="w-full min-h-11 px-3 rounded-xl border text-[16px]">
              <option value="">選擇品牌</option>
              {storeNames.map(name => <option key={name}>{name}</option>)}
            </select>
          </label>
          {store && <fieldset className="space-y-1">
            <legend className="text-[14px]">依實際吃的商品選擇</legend>
            {verifiedMenuChoices.filter(item => item.store === store).map(item => (
              <button key={item.id} type="button" className="block w-full min-h-11 text-left px-3 rounded-xl"
                style={{ backgroundColor: TODAY.surface, color: TODAY.text }}
                onClick={() => {
                  const product = verifiedProductForQuery(item.name, store)
                  if (product) {
                    onChoose(product)
                    setOpen(false)
                  }
                }}>
                {item.name} · {item.serving}
              </button>
            ))}
          </fieldset>}
        </div>
      )}
    </div>
  )
}

function ReviewStep({
  draft,
  accuracyEnabled,
  onBack,
  onClose,
  onDraftChange,
  onAccuracyChange,
  onSave,
  saving,
  onFoodCorrection,
  onOpenManualCorrection,
  onPhotoV2Select,
  onSavePhotoOnly,
  onRetryUpload,
  onReviewedProduct,
}: {
  draft: PhotoLogDraft
  accuracyEnabled?: boolean
  onBack: () => void
  onClose: () => void
  onDraftChange: Props['onDraftChange']
  onAccuracyChange?: Props['onAccuracyChange']
  onSave: () => void
  saving?: boolean
  onFoodCorrection?: Props['onFoodCorrection']
  onOpenManualCorrection?: () => void
  onPhotoV2Select?: Props['onPhotoV2Select']
  onSavePhotoOnly?: () => void
  onRetryUpload?: () => void
  onReviewedProduct?: (product: VerifiedMenuProduct) => void
}) {
  const nativeIOS = isNativeIOS()
  const iosLiteMode = nativeIOS && accuracyEnabled === true && !draft.accuracy
  const [expandedPreview, setExpandedPreview] = useState<string | null>(null)
  const photoExpanded = Boolean(draft.previewUrl && expandedPreview === draft.previewUrl)
  const accuracyMode = accuracyEnabled && !!draft.accuracy
  const labelServings = draft.accuracy?.reviewed_serving?.servings
  const scaledLabel = labelServings != null && labelServings !== 1
  const macroDisplay = draft.accuracy
    ? photoAccuracyDisplayMacros(draft.accuracy)
    : {
        calories: draft.calories,
        protein_g: draft.protein_g,
        carbs_g: draft.carbs_g ?? null,
        fat_g: draft.fat_g ?? null,
      }
  const unresolvedError = Boolean(draft.recognitionHint && !draft.accuracy && !draft.photo_v2)
  const readyForLog = !unresolvedError && (!accuracyMode || draft.accuracy!.ready_for_food_log)
  // Build 38 Task C — in accuracyMode, the three CASEs are mutually
  // exclusive: trust PhotoAccuracyState.show_macros as the single source of
  // truth. The old fallback (macroDisplay.calories != null) leaked a
  // "preview" of the top (possibly wrong) candidate's macros during CASE 2,
  // showing a nutrition card alongside the still-unresolved candidate
  // picker — exactly the duplicate-confirmation-UI bug.
  const showMacros = !draft.loading && !draft.matchingNutrition && !unresolvedError && !iosLiteMode &&
    (!accuracyMode || draft.accuracy!.show_macros)

  const [calText, setCalText] = useState(draft.calories != null ? String(draft.calories) : '')
  const [proText, setProText] = useState(draft.protein_g != null ? String(draft.protein_g) : '')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCalText(draft.calories != null ? String(draft.calories) : '')
      setProText(draft.protein_g != null ? String(draft.protein_g) : '')
    }, 0)
    return () => window.clearTimeout(timer)
  }, [draft.calories, draft.protein_g])

  if (draft.reviewedIngredients) {
    const { query, candidate } = draft.reviewedIngredients
    return <section className="space-y-4 px-5 py-6">
      <h2 className="text-lg font-semibold">確認食材與份量</h2>
      <p>{query}</p>
      <p>{candidate.macros.calories} kcal · 蛋白質 {candidate.macros.protein ?? '—'} g</p>
      <p className="text-sm">{candidate.nutrition_source}</p>
      <button type="button" disabled={saving} className="min-h-12 w-full rounded-xl bg-[#345e49] font-semibold text-white" onClick={onSave}>
        {saving ? '儲存中…' : '加入今日紀錄'}
      </button>
      <button type="button" disabled={saving} className="min-h-11 w-full rounded-xl border" onClick={() => onDraftChange({ reviewedIngredients: undefined })}>回去修改</button>
      <button type="button" disabled={saving} className="min-h-11 w-full" onClick={onClose}>取消</button>
    </section>
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 text-[13px]"
          style={{ color: TODAY.textSecondary, fontWeight: 500 }}
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={ICON_STROKE} />
          重選照片
        </button>
        <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="關閉">
          <X className="h-5 w-5" strokeWidth={ICON_STROKE} style={{ color: TODAY.textSecondary }} />
        </button>
      </div>

      <div className="ios-bottom-sheet__scroll flex-1 overflow-y-auto overscroll-contain px-5 pb-4 space-y-5 min-h-0">
        <div
          className="relative w-full overflow-hidden"
          style={{
            height: nativeIOS ? (photoExpanded ? 320 : 120) : 360,
            borderRadius: BB_V2.radius.sheet,
            backgroundColor: BB_V2.bg.pill,
          }}
        >
          {draft.previewUrl && nativeIOS ? (
            <button
              type="button"
              aria-label={photoExpanded ? '縮小餐點照片' : '放大餐點照片'}
              aria-expanded={photoExpanded}
              onClick={() => setExpandedPreview(photoExpanded ? null : draft.previewUrl)}
              className="relative flex h-full w-full items-center gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              <img src={draft.previewUrl} alt="本次選取的餐點照片" decoding="async"
                className={`h-full object-contain ${photoExpanded ? 'w-full' : 'w-2/5'}`} />
              {photoExpanded ? (
                <span className="absolute bottom-2 right-2 rounded-full bg-white px-3 py-1 text-[13px]" style={{ color: TODAY.mocha }}>縮小照片</span>
              ) : (
                <span className="min-w-0 flex-1 space-y-1 pr-4">
                  {draft.name && <span className="block line-clamp-2 text-[14px] font-semibold" style={{ color: TODAY.text }}>{draft.name}</span>}
                  <span className="block text-[13px] underline" style={{ color: TODAY.mocha }}>放大照片</span>
                </span>
              )}
            </button>
          ) : draft.previewUrl ? (
            <img
              src={draft.previewUrl}
              alt={draft.name || '食物照片'}
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : !draft.loading && draft.name && nativeIOS ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 py-3 text-center">
              <Camera className="h-7 w-7 shrink-0" strokeWidth={ICON_STROKE} style={{ color: TODAY.mocha }} />
              <p className="text-[14px] leading-snug line-clamp-3" style={{ color: TODAY.text, fontWeight: 600 }}>
                {draft.name}
              </p>
              <div className="flex flex-wrap justify-center gap-1.5 max-w-full">
                {guessFoodTags(draft.name).slice(0, 4).map(tag => (
                  <FoodTag key={tag} label={tag} />
                ))}
              </div>
            </div>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
              <Loader2 className="h-7 w-7 animate-spin" strokeWidth={ICON_STROKE} style={{ color: TODAY.mocha }} />
              <p className="text-[13px]" style={{ color: TODAY.textSecondary, fontWeight: 500 }}>
                {draft.loading ? '正在辨識…' : '照片預覽'}
              </p>
            </div>
          )}
          {!draft.loading && draft.name && !accuracyMode && !nativeIOS ? (
            <div className="absolute inset-0 p-4 flex flex-wrap content-start gap-2 pointer-events-none">
              {guessFoodTags(draft.name).map((tag, i) => (
                <FoodTag
                  key={tag}
                  label={tag}
                  style={{
                    marginTop: i === 0 ? '12%' : undefined,
                    marginLeft: i === 1 ? '45%' : i === 2 ? '8%' : undefined,
                  }}
                />
              ))}
            </div>
          ) : null}
        </div>

        {!draft.loading && !draft.matchingNutrition && onFoodCorrection && (
          (draft.accuracy?.v2 ?? draft.photo_v2)?.outcome.photo_review_reason === 'vegetable' ?
            <VegetablePhotoCorrection key={draft.previewUrl} label={draft.name} initial={draft.vegetablePortion} saving={saving}
              onChange={vegetablePortion => onDraftChange({vegetablePortion})} onChoose={onFoodCorrection} /> :
          <PhotoIngredientCorrection key={draft.previewUrl} detectedLabel={draft.name}
            needsIdentity={unresolvedError || (draft.accuracy?.v2 ?? draft.photo_v2)?.outcome.action === 'create_unknown'}
            measuredGrams={draft.accuracy?.answers.portion_size === 'measured' && Number(draft.accuracy.answers.consumed_weight_g) > 0
              ? Number(draft.accuracy.answers.consumed_weight_g) : undefined}
            saving={saving} onChoose={onFoodCorrection} />
        )}
        {!draft.loading && !draft.matchingNutrition && onReviewedProduct && (
          <ReviewedProductPicker onChoose={onReviewedProduct} />
        )}

        {draft.recognitionHint ? (
          <div
            className="p-4 space-y-2"
            style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}
          >
            <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
              需要你再確認一下
            </p>
            <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
              {draft.recognitionHint}
            </p>
            {onRetryUpload ? (
              <button
                type="button"
                onClick={onRetryUpload}
                className="text-[13px] underline underline-offset-2"
                style={{ color: TODAY.mocha, fontWeight: 600 }}
              >
                重新嘗試辨識
              </button>
            ) : null}
          </div>
        ) : null}

        {draft.loading ? (
          <p className="text-[14px] flex items-center gap-2" style={{ color: TODAY.textSecondary, fontWeight: 400 }} aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={ICON_STROKE} aria-hidden />
            {draft.previewUrl ? '正在辨識…' : '正在準備照片…'}
          </p>
        ) : draft.matchingNutrition ? (
          <p className="text-[14px] flex items-center gap-2" style={{ color: TODAY.textSecondary, fontWeight: 400 }} aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={ICON_STROKE} aria-hidden />
            載入營養選項…
          </p>
        ) : iosLiteMode && draft.photo_v2 ? (
          <IosLiteConfirmSection
            photoV2={draft.photo_v2}
            selectedId={draft.photo_v2.selected_candidate_id}
            onPhotoV2Select={onPhotoV2Select}
          />
        ) : iosLiteMode ? (
          <div className="space-y-2 p-4" style={{ backgroundColor: TODAY.surface, borderRadius: 24 }}>
            <p className="text-[14px]" style={{ color: TODAY.text, fontWeight: 600 }}>
              AI 幫你估算好了
            </p>
            <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
              若要記錄熱量，請用手動修正搜尋確認；也可以先保存照片，營養標成待確認。
            </p>
          </div>
        ) : accuracyMode && draft.accuracy && onAccuracyChange ? (
          <AccuracyConfirmSection
            accuracy={draft.accuracy} onAccuracyChange={onAccuracyChange}
            onCorrectIdentity={onOpenManualCorrection} onFoodCorrection={onFoodCorrection} saving={saving}
            componentSelection={draft.componentSelection}
            onComponentSelection={componentSelection => onDraftChange({ componentSelection })}
          />
        ) : (
          <p className="text-[13px] leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
            這餐看起來像這樣，你可以微調一下。
          </p>
        )}

        {showMacros && (
          <BBCard padding={20}>
            <p className="text-[18px] mb-1" style={{ color: BB_V2.text.primary, fontWeight: 700 }}>
              {draft.accuracy?.store ? draft.accuracy.store + ' · ' : ''}{draft.name || '這餐'}
            </p>
            <p className="text-[32px] tabular-nums mb-4" style={{ color: BB_V2.accent.orange, fontWeight: 700 }}>
              {scaledLabel && macroDisplay.calories != null ? Math.round(macroDisplay.calories) : macroDisplay.calories ?? '—'}
              <span className="text-[16px] ml-1" style={{ fontWeight: 600 }}>kcal</span>
            </p>
            {accuracyMode && !draft.accuracy!.show_macros && macroDisplay.calories != null && (
              <p className="text-[12px] mb-3" style={{ color: BB_V2.text.secondary, fontWeight: 400 }}>
                參考最接近選項的營養，確認後入帳。
              </p>
            )}
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: '蛋白質', value: macroDisplay.protein_g, unit: 'g', color: BB_V2.macro.protein },
                { label: '碳水', value: macroDisplay.carbs_g, unit: 'g', color: BB_V2.macro.carbs },
                { label: '脂肪', value: macroDisplay.fat_g, unit: 'g', color: BB_V2.macro.fat },
              ].map(row => (
                <div
                  key={row.label}
                  className="text-center py-3"
                  style={{ borderRadius: 16, backgroundColor: BB_V2.bg.canvas }}
                >
                  <p className="text-[11px] mb-1" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>{row.label}</p>
                  <p className="text-[18px] tabular-nums" style={{ color: row.color, fontWeight: 700 }}>
                    {scaledLabel && row.value != null ? portionGramsFormat.format(row.value) : row.value ?? '—'}
                    <span className="text-[11px] font-medium">{row.unit}</span>
                  </p>
                </div>
              ))}
            </div>
            {!accuracyMode && (
              <div className="mt-4 space-y-3 pt-4" style={{ borderTop: `1px solid ${BB_V2.divider}` }}>
                <label className="block space-y-1">
                  <span className="text-[12px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>食物名稱</span>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={e => onDraftChange({ name: e.target.value })}
                    placeholder="例如：雞腿便當"
                    className="w-full px-4 py-3 text-[16px] outline-none"
                    style={{
                      color: BB_V2.text.primary,
                      fontWeight: 500,
                      borderRadius: BB_V2.radius.input,
                      backgroundColor: BB_V2.bg.canvas,
                    }}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[12px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>熱量 kcal</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={calText}
                      onChange={e => {
                        setCalText(e.target.value)
                        const n = parseInt(e.target.value, 10)
                        onDraftChange({ calories: Number.isFinite(n) ? n : 0 })
                      }}
                      className="w-full px-4 py-3 text-[16px] outline-none tabular-nums"
                      style={{
                        color: BB_V2.text.primary,
                        fontWeight: 600,
                        borderRadius: BB_V2.radius.input,
                        backgroundColor: BB_V2.bg.canvas,
                      }}
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[12px]" style={{ color: BB_V2.text.secondary, fontWeight: 500 }}>蛋白質 g</span>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={proText}
                      onChange={e => {
                        setProText(e.target.value)
                        const n = parseInt(e.target.value, 10)
                        onDraftChange({ protein_g: Number.isFinite(n) ? n : 0 })
                      }}
                      className="w-full px-4 py-3 text-[16px] outline-none tabular-nums"
                      style={{
                        color: BB_V2.text.primary,
                        fontWeight: 600,
                        borderRadius: BB_V2.radius.input,
                        backgroundColor: BB_V2.bg.canvas,
                      }}
                    />
                  </label>
                </div>
              </div>
            )}
          </BBCard>
        )}
      </div>

      <PhotoReviewFooter
        draft={draft}
        saving={saving}
        readyForLog={readyForLog}
        iosLiteMode={iosLiteMode}
        onSave={onSave}
        onSavePhotoOnly={onSavePhotoOnly}
        onOpenManualCorrection={onOpenManualCorrection}
        onClose={onClose}
      />
    </div>
  )
}

function ProcessingStep({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex flex-col flex-1 min-h-[320px]">
      <div className="shrink-0 px-5 pt-5 pb-3 flex items-center justify-end">
        <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" aria-label="關閉">
          <X className="h-5 w-5" strokeWidth={ICON_STROKE} style={{ color: TODAY.textSecondary }} />
        </button>
      </div>
      <div className="flex-1 px-5 flex flex-col items-center justify-center gap-4 pb-8">
        <Loader2 className="h-8 w-8 animate-spin" strokeWidth={ICON_STROKE} style={{ color: TODAY.mocha }} />
        <p className="text-[15px]" style={{ color: TODAY.textSecondary, fontWeight: 500 }}>
          正在準備照片…
        </p>
        <p className="text-[12px] text-center leading-relaxed max-w-xs" style={{ color: TODAY.textSecondary, opacity: 0.85 }}>
          大圖會先壓縮再上傳，避免 App 當掉
        </p>
      </div>
    </div>
  )
}

export default function PhotoLogSheet({
  open,
  targetDate,
  draft,
  processing = false,
  accuracyEnabled,
  onClose,
  onPickFile,
  onDraftChange,
  onAccuracyChange,
  onSave,
  saving,
  onBackToCapture,
  onFoodCorrection,
  onOpenManualCorrection,
  onPhotoV2Select,
  onSavePhotoOnly,
  onRetryUpload,
  onReviewedProduct,
}: Props) {
  return (
    <AppOverlay open={open} onClose={onClose} variant="sheet">
      <div
        data-target-date={targetDate}
        className="ios-bottom-sheet max-w-lg mx-auto w-full"
        style={{
          fontFamily: BB_V2.font,
          backgroundColor: BB_V2.bg.card,
          borderRadius: `${BB_V2.radius.sheet}px ${BB_V2.radius.sheet}px 0 0`,
          boxShadow: BB_V2.shadow.card,
        }}
        onClick={e => e.stopPropagation()}
      >
        {processing ? (
          <ProcessingStep onClose={onClose} />
        ) : draft ? (
          <ReviewStep
            draft={draft}
            accuracyEnabled={accuracyEnabled}
            onBack={onBackToCapture ?? onClose}
            onClose={onClose}
            onDraftChange={onDraftChange}
            onAccuracyChange={onAccuracyChange}
            onSave={onSave}
            saving={saving}
            onFoodCorrection={onFoodCorrection}
            onOpenManualCorrection={onOpenManualCorrection}
            onPhotoV2Select={onPhotoV2Select}
            onSavePhotoOnly={onSavePhotoOnly}
            onReviewedProduct={onReviewedProduct}
            onRetryUpload={onRetryUpload}
          />
        ) : (
          <CaptureStep onPickFile={onPickFile} onClose={onClose} />
        )}
      </div>
    </AppOverlay>
  )
}
