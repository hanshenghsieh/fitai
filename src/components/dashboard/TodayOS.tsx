'use client'

import { claimPublicFoodReview, clearPublicFoodReview, type PublicFoodReview } from '@/lib/public-food-preview'
import { PhotoDraftSession } from './today/photo-draft-session'
import { GuardedUserIdContext } from '@/features/auth/AppAuthGuard'
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { format, subDays, parseISO } from 'date-fns'
import { searchFoodMenu, type FoodSearchHit } from '@/lib/food-search'
import { deriveNutritionProvenanceFromHit } from '@/lib/nutrition/ai-fallback-search-hit'
import FoodTypePortionSheet from '@/components/dashboard/today/FoodTypePortionSheet'
import EstimateMealSheet from '@/components/dashboard/today/EstimateMealSheet'
import { getP0FoodById } from '@/lib/nutrition/p0-common-foods/catalog'
import { resolveP0FoodByLabel } from '@/lib/nutrition/p0-common-foods/resolve-p0-food'
import { foodRecordDraftForQuery } from '@/lib/nutrition/p0-common-foods/portion-from-query'
import { applyFoodRecordToLog } from '@/lib/nutrition/p0-common-foods/apply-to-log'
import type { CommonFoodItem, FoodRecordDraft } from '@/lib/nutrition/p0-common-foods/types'
import {
  defaultFoodRecordDraft,
  inferPresetFromAmount,
} from '@/lib/nutrition/p0-common-foods/calculate'
import {
  createUnknownFreeTextMeal,
  resolveOrEstimateFreeTextMeal,
} from '@/lib/food-estimate'
import { enrichFoodLog, sumItemMacros } from '@/lib/food-log-macros'
import { sumCountedCalories } from '@/lib/food-log-totals'
import { trackClient } from '@/lib/analytics/track-client'
import type { ConfidenceBucket, MealLogSource } from '@/lib/analytics/events'
import { classifyPipelineFailure } from '@/lib/observability/photo-outcome'
import {
  fileToDataUrl,
  buildDeferredPhotoThumbnail,
  FoodPhotoError,
  prepareFoodPhotoFile,
  uploadFoodPhotoFile,
  fetchPhotoMatch,
  type FoodPhotoSource,
} from '@/lib/food-capture'
import { storesInText } from '@/lib/dice-store-names'
import { isCapacitorNative } from '@/lib/capacitor-native'
import { isNutritionAccuracyV1 } from '@/lib/nutrition-accuracy-flag'
import {
  buildPhotoLogCommitFromAccuracy,
  createPhotoAccuracyState,
  photoAccuracyStateFromV2,
  photoAccuracyDisplayMacros,
  photoAccuracyReadyForLog,
  updatePhotoAccuracyState,
} from '@/lib/nutrition/photo-log-accuracy'
import type { VerifiedMenuProduct } from '@/lib/nutrition/verified-product-lookup'
import { resolvePhotoOfficialRecord, updatePhotoV2State } from '@/lib/nutrition/search-v2/photo-pipeline'
import type { UserConfirmationAnswers } from '@/lib/nutrition/types'
import { buildUserBanks } from '@/lib/banks/build-banks'
import { formatPostureLine } from '@/lib/copy/zaijian'
import { getCorrectionMessage } from '@/lib/engines/correction-engine'
import { buildAdherenceState } from '@/lib/engines/adherence-engine'
import { mergeBankIntoAdherence } from '@/lib/engines/calorie-bank-engine'
import {
  avgDailyKcalFromLogs,
  computeTodayMealState,
} from '@/lib/engines/next-meal-engine'
import type { CalorieBankRow } from '@/lib/banks/calorie-bank-types'
import { getFoodMemoryGreeting, getFoodPrediction } from '@/lib/engines/food-prediction'
import type { FoodLogEntry } from '@/lib/banks/types'
import {
  displayFrequent,
  frequentToLogEntry,
  learnFromLog,
  newFoodLogId,
  type FoodDna,
} from '@/lib/food-memory'
import {
  mealHoursFromLogs,
  logMatchesFoodSlot,
  normalizeFoodLogSlot,
  customEatOutMealTypeForSlot,
  type FoodSlot,
} from '@/lib/food-slots'
import {
  loadPhotoSettingsRuntime,
  resolvePhotoMealSlotFromLogs,
  shouldReopenPhotoConfirmation,
  isLowConfidencePhotoResult,
} from '@/lib/settings/photo-settings-runtime'
import type { PhotoSettings, UserSettingsPreferences } from '@/lib/settings/user-settings-types'
import { DEFAULT_PHOTO_SETTINGS } from '@/lib/settings/user-settings-types'
import {
  getTaipeiHour,
  getNutritionDayKey,
  isLocalDateKey,
  loggedAtForNutritionDate,
} from '@/lib/timezone'
import {
  rollMealSuggestion,
  mealSuggestionAllowedByDiet,
  suggestionToSelections,
  memoryFromCheckinMeta,
  type MealSuggestion,
} from '@/lib/meal-engine'
import { USE_RECOMMENDATION_V2 } from '@/lib/recommendation/v2/engine'
import {
  foodAllowedByDiet,
  normalizeDietaryPreferenceContext,
  readPersistedDietaryPreferenceContext,
} from '@/lib/recommendation/dietary-preference-filter'
import type { RecommendationQueueState } from '@/lib/recommendation/v2/types'
import { preloadDiceMenuBulk, isDiceMenuBulkReady, getDiceMenuSource } from '@/lib/dice-menu-pool'
import {
  clearTodaySheetParams,
  todayActionContextFromSearch,
  todaySheetFromSearch,
  TODAY_OPEN_PHOTO_EVENT,
  TODAY_OPEN_TEXT_LOG_EVENT,
  TODAY_CONFIRM_DICE_EVENT,
  TODAY_ROLL_DICE_EVENT,
  foodSlotForCaptureLabel,
  targetMealSlotForFoodSlot,
  type FoodCaptureContext,
} from '@/lib/today-actions'
import { linesToDisplayItems } from '@/lib/meal-suggest'
import { traceRecordDate } from '@/lib/record-date-trace'
import { formatEatOutDiceLabel, deserializeCustomCombo, selectedToDisplayItems } from '@/lib/eat-out-builder'
import DiceMealPreview, { type MealPreviewItem } from '@/components/dashboard/DiceMealPreview'
import DishRecommendationCard from '@/components/dashboard/DishRecommendationCard'
import {
  buildFoodLogFromDishRecommendation,
  buildDishRecommendationReasons,
  dishRecommendationToMealSuggestion,
  getDishVariantById,
  recommendationDisplayName,
  scoreDishTemplateForUserDay,
  type DishRecommendationQueueState,
} from '@/lib/recommendation/dish-first'
import type { BrandItem } from '@/lib/recommendation/dish-first/types'
import { buildRecommendationCoachBullets } from '@/lib/recommendation/recommendation-coach-copy'
import TodayFoodMore from '@/components/dashboard/today/TodayFoodMore'
import BarcodeLogSheet from '@/components/dashboard/today/BarcodeLogSheet'
import PhotoLogSheet, { applyReviewedProductToDraft, type PhotoLogDraft } from '@/components/dashboard/today/PhotoLogSheet'
import ManualPhotoCorrectionSheet from '@/components/dashboard/today/ManualPhotoCorrectionSheet'
import {
  buildFoodLogFromManualPhotoCorrection,
  buildPhotoAiMeta,
  type ManualPhotoCorrectionResult,
} from '@/lib/nutrition/photo-manual-correction'
import { buildDeferredPhotoLog } from '@/lib/nutrition/pending-photo-log'
import { buildPhotoVisualParse } from '@/lib/nutrition/photo-visual-parse'
import { isNutritionPendingConfirmation } from '@/lib/nutrition/food-log-display'
import { enqueueUnknownFromLog } from '@/lib/nutrition/unknown-food-flow'
import {
  appendSeenForMeal,
  recordMealRoll,
  seenIdsForMeal,
  type MealType,
  type UserMemoryMeta,
  type DailyRollState,
  type MealSuggestState,
  type CustomEatOutSelection,
} from '@/lib/checkin-utils'
import { useGeolocation } from '@/lib/use-geolocation'
import type { DayPlan, UserProfile } from '@/types'
import { mealMacroSplit } from '@/lib/goal-calculator'
import { currentMealSlotForSchedule, type WorkSchedule } from '@/lib/human-mode'
import { TODAY } from '@/lib/today-design'
import BBCard from '@/components/ui/BBCard'
import { toast } from 'sonner'
import { isNearDailyTarget, nearTargetRollMessage } from '@/lib/light-snack-suggest'

interface GoalSnapshot {
  daily_deficit?: number
  total_deficit_kcal?: number
  weeks_remaining?: number
}


/**
 * Appends a new entry onto the *current* logs array. Callers must pass the
 * live source of truth (foodLogsRef.current), never a value captured in a
 * useCallback closure — a stale closure snapshot silently drops any entry
 * committed between when that closure was created and when it's called
 * (see the P0-2 commitLog race-condition fix).
 */
export function nextFoodLogsAfterCommit(
  currentLogs: FoodLogEntry[],
  entry: FoodLogEntry
): FoodLogEntry[] {
  return [...currentLogs, entry]
}

/** Maps a FoodLogEntry's raw source into the canonical analytics meal_log_started/succeeded source bucket. */
export function mealLogSourceForAnalytics(source: FoodLogEntry['source']): MealLogSource {
  if (source === 'photo') return 'photo'
  if (source === 'search' || source === 'free_text') return 'manual'
  return 'other'
}

/** Maps a FoodLogEntry's nutrition_confidence into the canonical analytics confidence_bucket. */
export function confidenceBucketForAnalytics(
  confidence: FoodLogEntry['nutrition_confidence']
): ConfidenceBucket {
  if (confidence === 'A' || confidence === 'user_confirmed') return 'high'
  if (confidence === 'B') return 'medium'
  if (confidence === 'C') return 'low'
  return 'unknown'
}

function namesFromFoodLog(log: FoodLogEntry): string[] {
  if (!log.name) return []
  return log.name.split(/\s*\+\s*/).map(part => part.trim()).filter(Boolean)
}

function suggestionUsesOnlyNames(suggestion: MealSuggestion, blocked: Set<string>): boolean {
  if (!blocked.size) return false
  const names = suggestion.lines.map(line => line.item.name)
  return names.length > 0 && names.every(name => blocked.has(name))
}

function scheduleDiceRoll(run: () => void) {
  if (isCapacitorNative()) {
    queueMicrotask(run)
    return
  }
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(run, { timeout: 80 })
    return
  }
  requestAnimationFrame(run)
}

function parseDiceLogSegment(segment: string): { store?: string; name: string } {
  const trimmed = segment.trim()
  const sep = trimmed.indexOf(' · ')
  if (sep === -1) return { name: trimmed }
  return { store: trimmed.slice(0, sep).trim(), name: trimmed.slice(sep + 3).trim() }
}

function lookupMenuItemForLog(name: string, store?: string) {
  const menu = getDiceMenuSource()
  const byName = menu.filter(i => i.name === name)
  if (store && store !== '已記錄') {
    const hit = byName.find(i => i.store === store)
    if (hit) return hit
  }
  return byName[0]
}

export function logToDisplayItems(log: FoodLogEntry): MealPreviewItem[] {
  const names = log.name.split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean)
  if (!names.length) return []
  const store = log.store ?? '已記錄'
  const unknown = isNutritionPendingConfirmation(log)
  if (names.length === 1) {
    const parsed = parseDiceLogSegment(names[0]!)
    const menuHit = lookupMenuItemForLog(parsed.name, parsed.store ?? store)
    if (menuHit && !unknown) {
      return [
        {
          ...menuHit,
          id: `${log.id}-0`,
          calories: log.calories,
          protein_g: log.protein_g,
          carbs_g: log.carbs_g ?? 0,
          fat_g: log.fat_g ?? 0,
          nutrition_status: log.nutrition_status,
        },
      ]
    }
    return [
      {
        id: `${log.id}-0`,
        name: parsed.name,
        store: parsed.store ?? store,
        source: 'convenience',
        category: 'lunch',
        role: 'main',
        portionable: false,
        tags: [],
        // Build 38 BUG 5 — UNKNOWN != ZERO. calories/protein_g already
        // respected `unknown`; carbs_g/fat_g must too, or a genuinely
        // unknown record silently displays half its macros as a confident
        // literal 0 instead of "not yet known". `?? 0` still applies for a
        // KNOWN record with just an omitted carbs/fat field (unchanged).
        calories: unknown ? null : log.calories,
        protein_g: unknown ? null : log.protein_g,
        carbs_g: unknown ? null : (log.carbs_g ?? 0),
        fat_g: unknown ? null : (log.fat_g ?? 0),
        price: 0,
        photo_url: '',
        description: '',
        nutrition_status: log.nutrition_status,
      },
    ]
  }
  if (unknown || log.calories == null || log.protein_g == null) {
    // Build 38 BUG 5 — this branch means no trustworthy aggregate exists for
    // the whole log (explicitly unknown, or the calorie/protein aggregate
    // itself is missing) — none of the four macros are reliable here, so
    // none of them may be a literal 0 (see the sibling single-item branch
    // above for the same UNKNOWN != ZERO principle).
    return names.map((segment, i) => {
      const parsed = parseDiceLogSegment(segment)
      return {
        id: `${log.id}-${i}`,
        name: parsed.name,
        store: parsed.store ?? store,
        source: 'convenience' as const,
        category: 'lunch' as const,
        role: 'main' as const,
        portionable: false,
        tags: [],
        calories: null,
        protein_g: null,
        carbs_g: null,
        fat_g: null,
        price: 0,
        photo_url: '',
        description: '',
        nutrition_status: log.nutrition_status,
      }
    })
  }

  const resolved = names.map((segment, i) => {
    const parsed = parseDiceLogSegment(segment)
    const menuHit = lookupMenuItemForLog(parsed.name, parsed.store ?? store)
    if (menuHit) {
      return {
        ...menuHit,
        id: `${log.id}-${i}`,
        nutrition_status: log.nutrition_status,
      } satisfies MealPreviewItem
    }
    return null
  })

  if (resolved.every(item => item !== null)) {
    const totals = sumItemMacros(resolved)
    const sameServing = (['calories', 'protein_g', 'carbs_g', 'fat_g'] as const).every(
      key => Math.abs(totals[key] - (log[key] ?? 0)) < 0.000001
    )
    if (sameServing) return resolved
  }

  // Only the combined nutrition is displayed. When current menu servings do not
  // match the recorded meal, keep its saved totals on one row to avoid rounding drift.
  return names.map((segment, i) => {
    const parsed = parseDiceLogSegment(segment)
    return {
      id: `${log.id}-${i}`,
      name: parsed.name,
      store: parsed.store ?? store,
      source: 'convenience' as const,
      category: 'lunch' as const,
      role: 'main' as const,
      portionable: false,
      tags: [],
      calories: i === 0 ? log.calories : 0,
      protein_g: i === 0 ? log.protein_g : 0,
      carbs_g: i === 0 ? (log.carbs_g ?? 0) : 0,
      fat_g: i === 0 ? (log.fat_g ?? 0) : 0,
      price: 0,
      photo_url: '',
      description: '',
      nutrition_status: log.nutrition_status,
    }
  })
}

function diceSessionKey(mealType: MealType): string {
  return `dice-session-${getNutritionDayKey(new Date())}-${mealType}`
}

function loadDiceSession(mealType: MealType): {
  stores: string[]
  ids: string[]
  queue?: RecommendationQueueState
  dishQueue?: DishRecommendationQueueState
} {
  if (typeof window === 'undefined') return { stores: [], ids: [] }
  try {
    const raw = sessionStorage.getItem(diceSessionKey(mealType))
    if (!raw) return { stores: [], ids: [] }
    const parsed = JSON.parse(raw) as {
      stores?: string[]
      ids?: string[]
      queue?: RecommendationQueueState
      dishQueue?: DishRecommendationQueueState
    }
    return {
      stores: parsed.stores ?? [],
      ids: parsed.ids ?? [],
      queue: parsed.queue,
      dishQueue: parsed.dishQueue,
    }
  } catch {
    return { stores: [], ids: [] }
  }
}

function saveDiceSession(
  mealType: MealType,
  stores: string[],
  ids: string[],
  queue?: RecommendationQueueState,
  dishQueue?: DishRecommendationQueueState
) {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.setItem(
      diceSessionKey(mealType),
      JSON.stringify({ stores, ids, queue, dishQueue })
    )
  } catch {
    /* quota / private mode */
  }
}

function mealTypeForFoodSlot(slot: FoodSlot, schedule: WorkSchedule): MealType {
  if (slot === 'meal1') return 'breakfast'
  if (slot === 'meal2') return 'lunch'
  if (slot === 'meal3') return 'dinner'
  return currentMealSlotForSchedule(schedule) as MealType
}

interface Props {
  todayPlan: DayPlan
  profile?: UserProfile | null
  userPreferences?: UserSettingsPreferences | null
  goalSnapshot?: GoalSnapshot | null
  userMemory: UserMemoryMeta
  foodDna: FoodDna
  dayOfWeek: number
  recentMissedDays: number
  recentFoodLogs?: FoodLogEntry[]
  dailyRolls: DailyRollState
  mealSuggest: Partial<Record<MealType, MealSuggestState>>
  customEatOut: Partial<Record<MealType, CustomEatOutSelection[]>>
  dayIndex?: number
  workoutDone: number
  workoutTotal: number
  calorieBank?: CalorieBankRow | null
  onLogFood: (
    logs: FoodLogEntry[],
    userMemory: UserMemoryMeta,
    context: Required<Pick<FoodCaptureContext, 'targetDate'>> & FoodCaptureContext
  ) => void
  onClearMealSelection?: (mealType: MealType) => void
  onPostureLine?: (line: string) => void
  onDiceApply: (payload: {
    mealType: MealType
    selection: CustomEatOutSelection[]
    dailyRolls: DailyRollState
    mealSuggest: Partial<Record<MealType, MealSuggestState>>
    userMemory: UserMemoryMeta
    logEntry: FoodLogEntry
    targetDate: string
  }) => void
  registerDeleteLog?: (handler: (logId: string) => void) => void
  onOpenNutritionConfirmation?: (log: FoodLogEntry) => void
  onMealUiState?: (state: {
    hasDicePreview: boolean
    rolling: boolean
    confirming: boolean
    allowDiceAndSuggest: boolean
  }) => void
}

function buildAdherenceContext(
  logs: FoodLogEntry[],
  memory: UserMemoryMeta,
  todayPlan: DayPlan,
  goalSnapshot: GoalSnapshot | null | undefined,
  workoutDone: number,
  workoutTotal: number,
  recentMissedDays: number,
  recentFoodLogs: FoodLogEntry[],
  lastDelta = 0,
  calorieBank?: CalorieBankRow | null
) {
  const dailyPace =
    goalSnapshot?.daily_deficit ??
    Math.max(200, Math.round((goalSnapshot?.total_deficit_kcal ?? 0) / Math.max(1, (goalSnapshot?.weeks_remaining ?? 12) * 7)))
  const todayTarget = todayPlan.daily_targets.calories
  const todayLogged = sumCountedCalories(logs)

  const adherence = mergeBankIntoAdherence(
    buildAdherenceState(
      {
        workSchedule: memory.work_schedule,
        todayLogs: logs,
        recentLogs: recentFoodLogs,
        todayTargetKcal: todayTarget,
        dailyPaceKcal: dailyPace,
        todayLoggedKcal: todayLogged,
        recentMissedDays,
        workoutDone,
        workoutTotal,
        daysSinceLastLog: recentMissedDays >= 1 ? recentMissedDays : undefined,
      },
      lastDelta
    ),
    calorieBank
  )
  const banks = buildUserBanks(todayPlan, goalSnapshot, logs, workoutDone, workoutTotal, adherence, calorieBank)
  const line = getCorrectionMessage({ banks, adherence, calorieBank, lastLogDeltaKcal: lastDelta })
  return { adherence, banks, line }
}

export default function TodayOS({
  todayPlan,
  profile,
  userPreferences,
  goalSnapshot,
  userMemory,
  foodDna,
  dayOfWeek,
  recentMissedDays,
  recentFoodLogs = [],
  dailyRolls,
  mealSuggest,
  customEatOut,
  dayIndex = 0,
  workoutDone,
  workoutTotal,
  calorieBank = null,
  onLogFood,
  onClearMealSelection,
  onPostureLine,
  onDiceApply,
  registerDeleteLog,
  onOpenNutritionConfirmation,
  onMealUiState,
}: Props) {
  const pathname = usePathname()
  const onDashboard = pathname === '/dashboard'

  useEffect(() => {
    if (!onDashboard) return
    trackClient({ name: 'today_viewed', properties: {} })
    const APP_OPENED_SESSION_KEY = 'betterbit:analytics:app-opened-this-session'
    if (typeof window !== 'undefined' && !window.sessionStorage.getItem(APP_OPENED_SESSION_KEY)) {
      window.sessionStorage.setItem(APP_OPENED_SESSION_KEY, '1')
      trackClient({ name: 'app_opened', properties: {} })
    }
  }, [onDashboard])

  const coords = useGeolocation(userMemory.eat_out_prefs?.work_location)
  const memory = memoryFromCheckinMeta({ user_memory: userMemory })
  const [dietaryContextRevision, setDietaryContextRevision] = useState(0)
  const recommendationProfile = useMemo(
    () =>
      profile
        ? {
            ...profile,
            diet_restrictions: userPreferences?.diet_extras?.diet_restrictions ?? [],
            blocked_foods: userPreferences?.diet_extras?.blocked_foods ?? [],
          }
        : profile,
    [profile, userPreferences]
  )
  const dietaryPreferences = useMemo(
    () => {
      const persisted = readPersistedDietaryPreferenceContext(recommendationProfile?.id)
      return normalizeDietaryPreferenceContext({
        restrictions: [
          ...(recommendationProfile?.diet_restrictions ?? []),
          ...(persisted?.restrictions ?? []),
          ...(recommendationProfile?.is_vegetarian ? ['vegetarian'] : []),
          ...(recommendationProfile?.is_vegan
            ? ['vegetarian', 'no_egg', 'no_dairy']
            : []),
        ],
        allergens: [
          ...(recommendationProfile?.allergens ?? []),
          ...(persisted?.allergens ?? []),
        ],
        blockedFoods: [
          ...(recommendationProfile?.blocked_foods ?? []),
          ...(recommendationProfile?.disliked_foods ?? []),
          ...(persisted?.blockedFoods ?? []),
        ],
      })
    },
    [recommendationProfile, dietaryContextRevision]
  )

  const foodLogs = userMemory.food_logs_today ?? []

  const [photoSettings, setPhotoSettings] = useState<PhotoSettings>(DEFAULT_PHOTO_SETTINGS)

  useEffect(() => {
    void loadPhotoSettingsRuntime().then(setPhotoSettings).catch(() => {})
  }, [])

  const automaticSlot = useMemo<FoodSlot>(
    () =>
      resolvePhotoMealSlotFromLogs(photoSettings, getTaipeiHour(), [
        ...recentFoodLogs,
        ...foodLogs,
      ]),
    [recentFoodLogs, foodLogs, photoSettings]
  )
  const [captureContext, setCaptureContext] = useState<FoodCaptureContext>({
    targetDate: getNutritionDayKey(),
    source: 'global',
  })
  const requiredRecordTargetDateRef = useRef<string | null>(null)
  const applyCaptureContext = useCallback((context: FoodCaptureContext): boolean => {
    if (context.source === 'record') {
      if (!isLocalDateKey(context.targetDate)) {
        traceRecordDate('capture-context-rejected', {
          targetDate: context.targetDate,
          targetMealSlot: context.targetMealSlot,
          reason: 'record-target-date-missing',
        })
        toast.error('所選日期已遺失，未儲存餐點。請返回記錄頁重試。')
        return false
      }
      requiredRecordTargetDateRef.current = context.targetDate
    } else {
      requiredRecordTargetDateRef.current = null
    }
    traceRecordDate('capture-context-applied', {
      targetDate: context.targetDate,
      targetMealSlot: context.targetMealSlot,
      captureTargetDate: context.targetDate,
    })
    setCaptureContext(context)
    return true
  }, [])
  const clearCaptureContext = useCallback(() => {
    requiredRecordTargetDateRef.current = null
    setCaptureContext({ targetDate: getNutritionDayKey(), source: 'global' })
  }, [])
  const activeSlot = foodSlotForCaptureLabel(captureContext.targetMealSlot) ?? automaticSlot
  const captureTargetDate =
    requiredRecordTargetDateRef.current ?? captureContext.targetDate ?? getNutritionDayKey()
  const mealSlotLegacy = useMemo(
    () => mealTypeForFoodSlot(activeSlot, userMemory.work_schedule ?? 'standard'),
    [activeSlot, userMemory.work_schedule]
  )
  const adherenceState = useMemo(
    () =>
      buildAdherenceContext(
        foodLogs,
        userMemory,
        todayPlan,
        goalSnapshot,
        workoutDone,
        workoutTotal,
        recentMissedDays,
        recentFoodLogs,
        0,
        calorieBank
      ).adherence,
    [foodLogs, userMemory, todayPlan, goalSnapshot, workoutDone, workoutTotal, recentMissedDays, recentFoodLogs, calorieBank]
  )
  const dayState = useMemo(() => {
    const todayStr = getNutritionDayKey()
    const dayKeys7 = Array.from({ length: 7 }, (_, i) =>
      format(subDays(parseISO(todayStr), i), 'yyyy-MM-dd')
    )
    const allLogs = [...recentFoodLogs, ...foodLogs]
    const maintenance =
      (goalSnapshot as { tdee?: number } | undefined)?.tdee ??
      todayPlan.daily_targets.calories + (goalSnapshot?.daily_deficit ?? 0)
    return computeTodayMealState({
      todayFoodLogs: foodLogs,
      normalTargetKcal: todayPlan.daily_targets.calories,
      internalTargetKcal: calorieBank?.internal_target_kcal,
      proteinTargetG: todayPlan.daily_targets.protein_g,
      fatTargetG: todayPlan.daily_targets.fat_g,
      carbsTargetG: todayPlan.daily_targets.carbs_g,
      calorieBank,
      mealSlot: mealSlotLegacy,
      hourOfDay: getTaipeiHour(),
      maintenanceKcal: maintenance,
      avg7DayKcal: avgDailyKcalFromLogs(allLogs, dayKeys7),
      weightPlateauDays: adherenceState.events.includes('plateau') ? 15 : 0,
      adherencePct: foodLogs.length > 0 ? Math.min(100, 80 + foodLogs.length * 3) : 70,
      sleepDebt: adherenceState.events.includes('sleep_debt'),
    })
  }, [
    foodLogs,
    recentFoodLogs,
    todayPlan.daily_targets,
    calorieBank,
    mealSlotLegacy,
    goalSnapshot,
    adherenceState.events,
  ])

  const [rolling, setRolling] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const rollingRef = useRef(false)
  const confirmingRef = useRef(false)
  const loggingRef = useRef(false)
  const autoRollKeyRef = useRef('')
  const lastPostureLineRef = useRef('')
  const [photoSession] = useState(() => new PhotoDraftSession())
  useLayoutEffect(() => () => photoSession.discard(), [photoSession])
  const [dicePreviewByMeal, setDicePreviewByMeal] = useState<Partial<Record<MealType, MealSuggestion>>>({})
  const [dishVariantByMeal, setDishVariantByMeal] = useState<Partial<Record<MealType, string | null>>>({})
  const [diceRollHint, setDiceRollHint] = useState<string | null>(null)
  const rawDicePreview = dicePreviewByMeal[mealSlotLegacy] ?? null
  const dicePreview = useMemo(
    () =>
      mealSuggestionAllowedByDiet(rawDicePreview, dietaryPreferences)
        ? rawDicePreview
        : null,
    [rawDicePreview, dietaryPreferences]
  )
  const [localDiceRolls, setLocalDiceRolls] = useState(0)
  const [moreOpen, setMoreOpen] = useState(false)
  const [barcodeOpen, setBarcodeOpen] = useState(false)
  const [p0PortionFood, setP0PortionFood] = useState<CommonFoodItem | null>(null)
  const [p0SearchQuery, setP0SearchQuery] = useState('')
  const [p0InitialDraft, setP0InitialDraft] = useState<FoodRecordDraft | undefined>(undefined)
  const [pendingEstimate, setPendingEstimate] = useState<{
    query: string
    selectedHit?: FoodSearchHit
  } | null>(null)

  useEffect(() => {
    const clearStaleDietaryRecommendations = () => {
      setDicePreviewByMeal({})
      setDishVariantByMeal({})
      setDietaryContextRevision(value => value + 1)
      autoRollKeyRef.current = ''
    }
    window.addEventListener('betterbit:diet-preferences-changed', clearStaleDietaryRecommendations)
    return () =>
      window.removeEventListener(
        'betterbit:diet-preferences-changed',
        clearStaleDietaryRecommendations
      )
  }, [])
  const [photoOpen, setPhotoOpen] = useState(false)
  const [photoDraft, setPhotoDraft] = useState<PhotoLogDraft | null>(null)
  const [photoProcessing, setPhotoProcessing] = useState(false)
  const [photoSaving, setPhotoSaving] = useState(false)
  const [manualPhotoOpen, setManualPhotoOpen] = useState(false)

  const [searchQuery, setQuery] = useState('')
  const [claimedReview, setClaimedReview] = useState<PublicFoodReview | null>(null)
  const guardedUserId = useContext(GuardedUserIdContext)
  const reviewOwner = onDashboard && guardedUserId === profile?.id ? guardedUserId : null
  const publicReview = claimedReview?.ownerId === reviewOwner ? claimedReview : null
  const query = publicReview?.query ?? searchQuery

  useEffect(() => {
    if (reviewOwner) setClaimedReview(claimPublicFoodReview(reviewOwner))
  }, [reviewOwner])

  const finishPublicReview = useCallback(() => {
    if (!publicReview) return
    clearPublicFoodReview(publicReview)
    setClaimedReview(null)
  }, [publicReview])
  const foodLogsRef = useRef(foodLogs)
  const activeSlotRef = useRef(activeSlot)
  const dayStateRef = useRef(dayState)
  /** Set when a photo capture begins, read (and cleared) by commitLog to report meal_log_succeeded's duration_ms. */
  const mealLogStartRef = useRef<number | null>(null)

  useEffect(() => {
    foodLogsRef.current = foodLogs
    activeSlotRef.current = activeSlot
    dayStateRef.current = dayState
  }, [foodLogs, activeSlot, dayState])

  const frequentList = useMemo(
    () =>
      displayFrequent(foodDna).filter(item =>
        foodAllowedByDiet({ name: item.name }, dietaryPreferences)
      ),
    [foodDna, dietaryPreferences]
  )
  const [selectedFrequentId, setSelectedFrequentId] = useState('')

  const slotLogs = useMemo(
    () =>
      foodLogs
        .map((log, index) => ({ log, index }))
        .filter(({ log }) => logMatchesFoodSlot(log, activeSlot)),
    [foodLogs, activeSlot]
  )

  const lastSlotLog = slotLogs.length > 0 ? slotLogs[slotLogs.length - 1]!.log : null

  const slotLoggedItems = useMemo(
    () => (lastSlotLog ? logToDisplayItems(lastSlotLog) : []),
    [lastSlotLog]
  )

  const slotSelectedItems = useMemo(() => {
    const customMealType = customEatOutMealTypeForSlot(activeSlot)
    if (!customMealType) return []
    const custom = customEatOut[customMealType]
    if (!custom?.length) return []
    return selectedToDisplayItems(deserializeCustomCombo(custom, getDiceMenuSource()))
  }, [customEatOut, activeSlot])

  const slotMealSuggest = mealSuggest[mealSlotLegacy]

  useEffect(() => {
    if (frequentList.length === 0) {
      setSelectedFrequentId('')
      return
    }
    if (!selectedFrequentId || !frequentList.some(f => f.id === selectedFrequentId)) {
      setSelectedFrequentId(frequentList[0]!.id)
    }
  }, [frequentList, selectedFrequentId])

  const prediction = useMemo(
    () => getFoodPrediction(frequentList, dayOfWeek),
    [frequentList, dayOfWeek]
  )

  const updatePostureLine = useCallback(
    (logs: FoodLogEntry[], memory: UserMemoryMeta, lastDelta = 0) => {
      let line: string
      if (logs.length === 0) {
        line = formatPostureLine(prediction ?? getFoodMemoryGreeting())
      } else {
        line = formatPostureLine(
          buildAdherenceContext(
            logs,
            memory,
            todayPlan,
            goalSnapshot,
            workoutDone,
            workoutTotal,
            recentMissedDays,
            recentFoodLogs,
            lastDelta,
            calorieBank
          ).line
        )
      }
      if (line !== lastPostureLineRef.current) {
        lastPostureLineRef.current = line
        onPostureLine?.(line)
      }
    },
    [prediction, todayPlan, goalSnapshot, workoutDone, workoutTotal, recentMissedDays, recentFoodLogs, onPostureLine, calorieBank]
  )

  const schedulePostureLine = useCallback(
    (logs: FoodLogEntry[], memory: UserMemoryMeta, lastDelta = 0) => {
      const run = () => updatePostureLine(logs, memory, lastDelta)
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(run, { timeout: 120 })
      } else {
        queueMicrotask(run)
      }
    },
    [updatePostureLine]
  )

  useEffect(() => {
    if (!dicePreview) {
      confirmingRef.current = false
      setConfirming(false)
    }
  }, [dicePreview])

  useEffect(() => {
    updatePostureLine(foodLogs, userMemory)
  }, [foodLogs, userMemory, updatePostureLine])

  const mealTargets = useMemo(() => {
    const dailyCalories = dayState.todayTarget
    const split = mealMacroSplit(
      {
        dailyCalories,
        proteinGrams: todayPlan.daily_targets.protein_g,
        carbsGrams: todayPlan.daily_targets.carbs_g,
        fatGrams: todayPlan.daily_targets.fat_g,
      },
      mealSlotLegacy
    )
    return { calories: split.calories, protein: split.protein }
  }, [todayPlan.daily_targets, mealSlotLegacy, dayState.todayTarget])

  const results = useMemo(() => searchFoodMenu(query, 6), [query])

  const patchLog = useCallback(
    (logId: string, patch: Partial<FoodLogEntry>) => {
      if (loggingRef.current) return
      loggingRef.current = true
      const current = foodLogsRef.current
      const prev = current.find(l => l.id === logId)
      const nextLogs = current.map(l => {
        if (l.id !== logId) return l
        return enrichFoodLog({ ...l, ...patch })
      })
      const updated = nextLogs.find(l => l.id === logId)
      let nextDna = userMemory.food_dna ?? foodDna
      if (updated && patch.capture_status === 'resolved' && updated.name !== '未知食物') {
        nextDna = learnFromLog(nextDna, updated)
      }
      const nextMemory = { ...userMemory, food_logs_today: nextLogs, food_dna: nextDna }
      const delta =
        updated && prev ? (updated.calories ?? 0) - (prev.calories ?? 0) : 0
      onLogFood(nextLogs, nextMemory, {
        targetDate: captureTargetDate,
        targetMealSlot: targetMealSlotForFoodSlot(activeSlot),
      })
      if (delta !== 0) schedulePostureLine(nextLogs, nextMemory, delta)
      queueMicrotask(() => {
        loggingRef.current = false
      })
    },
    [userMemory, foodDna, onLogFood, schedulePostureLine, captureTargetDate, activeSlot]
  )

  const commitLog = useCallback(
    (entry: Omit<FoodLogEntry, 'logged_at' | 'user_declared'>) => {
      if (loggingRef.current) return
      loggingRef.current = true
      const full: FoodLogEntry = enrichFoodLog({
        ...entry,
        slot: entry.slot ?? activeSlot,
        logged_at: loggedAtForNutritionDate(
          captureTargetDate,
          entry.slot ?? activeSlot
        ),
        user_declared: true,
      })
      const nextLogs = nextFoodLogsAfterCommit(foodLogsRef.current, full)
      const nextDna = full.learning
        ? (userMemory.food_dna ?? foodDna)
        : learnFromLog(userMemory.food_dna ?? foodDna, full)
      const nextMemory = { ...userMemory, food_logs_today: nextLogs, food_dna: nextDna }
      finishPublicReview()
      setQuery('')
      setMoreOpen(false)
      traceRecordDate('food-log-commit', {
        targetDate: captureTargetDate,
        captureTargetDate,
        nutritionDate: captureTargetDate,
        loggedAt: full.logged_at,
        loggedAtLocalDate: getNutritionDayKey(new Date(full.logged_at)),
        mealSlot: full.slot,
        foodLogId: full.id,
      })
      onLogFood(nextLogs, nextMemory, {
        targetDate: captureTargetDate,
        targetMealSlot: targetMealSlotForFoodSlot(full.slot),
        source: captureContext.source,
      })
      clearCaptureContext()
      schedulePostureLine(nextLogs, nextMemory, (full.calories ?? 0) - mealTargets.calories)
      const startedAt = mealLogStartRef.current
      mealLogStartRef.current = null
      trackClient({
        name: 'meal_log_succeeded',
        properties: {
          source: mealLogSourceForAnalytics(full.source),
          meal_type: full.slot ?? 'other',
          nutrition_status: full.nutrition_status ?? 'unknown',
          match_type: full.match_type ?? 'unknown',
          confidence_bucket: confidenceBucketForAnalytics(full.nutrition_confidence),
          duration_ms: startedAt != null ? Date.now() - startedAt : 0,
        },
      })
      trackClient({ name: 'first_meal_logged', properties: {} })
      queueMicrotask(() => {
        loggingRef.current = false
      })
    },
    [
      userMemory,
      foodDna,
      activeSlot,
      captureTargetDate,
      mealTargets.calories,
      schedulePostureLine,
      onLogFood,
      captureContext.source,
      finishPublicReview,
      clearCaptureContext,
    ]
  )

  const removeLogById = useCallback(
    (logId: string) => {
      const currentLogs = foodLogsRef.current
      const removed = currentLogs.find(l => l.id === logId)
      const prevLogs = currentLogs
      const prevMemory = userMemory
      const nextLogs = currentLogs.filter(l => l.id !== logId)
      const nextMemory = { ...userMemory, food_logs_today: nextLogs }
      onLogFood(nextLogs, nextMemory, { targetDate: getNutritionDayKey() })
      if (removed) {
        const mt = customEatOutMealTypeForSlot(normalizeFoodLogSlot(removed))
        if (mt) onClearMealSelection?.(mt)
        const slot = normalizeFoodLogSlot(removed)
        const legacy =
          slot === 'meal1' ? 'breakfast' : slot === 'meal2' ? 'lunch' : slot === 'meal3' ? 'dinner' : null
        if (legacy) {
          saveDiceSession(legacy, [], [])
          setDicePreviewByMeal(prev => {
            if (!prev[legacy]) return prev
            const next = { ...prev }
            delete next[legacy]
            return next
          })
        }
      }
      autoRollKeyRef.current = ''
      schedulePostureLine(nextLogs, nextMemory)
      toast('已移除這筆紀錄', {
        duration: 5000,
        action: {
          label: '復原',
          onClick: () => {
            onLogFood(prevLogs, prevMemory, { targetDate: getNutritionDayKey() })
            schedulePostureLine(prevLogs, prevMemory)
          },
        },
      })
    },
    [userMemory, schedulePostureLine, onLogFood, onClearMealSelection]
  )

  useLayoutEffect(() => {
    registerDeleteLog?.(removeLogById)
  }, [registerDeleteLog, removeLogById])

  const parsePhotoDraft = useCallback(async (
    request: AbortSignal,
    file: File,
    previewUrl: string,
    source: FoodPhotoSource
  ) => {
    let parsedName = ''
    try {
      const parsed = await uploadFoodPhotoFile(file, source)
      if (request.aborted) return
      parsedName = parsed.name.trim() || '未知食物'
      const photoId = `photo-parse-${Date.now()}`

      // Both native iOS and web must resolve real nutrition (fetchPhotoMatch)
      // before the food log can be committed with real macros — native used
      // to short-circuit here with everything nulled out, which is why the
      // first save always landed as an unknown/pending placeholder until the
      // user re-ran a real match via Manual Correction.
      setPhotoDraft(prev =>
        prev && !request.aborted
          ? {
              ...prev,
              previewUrl,
              file,
              name: parsedName,
              loading: false,
              matchingNutrition: true,
            }
          : prev
      )

      const store = storesInText(parsedName)?.[0]
      let accuracy
      try {
        const photo_v2 = await fetchPhotoMatch(parsedName, {
          store,
          photo_id: photoId,
          recognition_confidence: parsed.confidence,
          visual_portion_context: parsed.visual_portion_context,
        })
        if (request.aborted) return
        accuracy = photoAccuracyStateFromV2(photo_v2)
      } catch (matchErr) {
        if (request.aborted) return
        console.warn('Photo match API failed, using client fallback', matchErr)
        accuracy = createPhotoAccuracyState(parsedName, { store, photo_id: photoId, recognition_confidence: parsed.confidence })
      }

      const resolved = accuracy.v2.outcome.official_record
      const display = photoAccuracyDisplayMacros(accuracy)

      setPhotoDraft(prev =>
        prev && !request.aborted
          ? {
              ...prev,
              previewUrl,
              file,
              name: resolved?.name ?? accuracy.label,
              calories: display.calories,
              protein_g: display.protein_g,
              carbs_g: display.carbs_g,
              fat_g: display.fat_g,
              loading: false,
              matchingNutrition: false,
              photo_v2: undefined,
              accuracy,
            }
          : prev
      )
    } catch (err) {
      if (request.aborted) return
      const photoError =
        err instanceof FoodPhotoError
          ? err
          : new FoodPhotoError(
              'PHOTO_SERVER_ERROR',
              '照片辨識暫時失敗，請稍後再試。'
            )
      if (photoError.code !== 'PHOTO_CANCELLED') {
        toast.error(photoError.message)
        trackClient({
          name: 'meal_log_failed',
          properties: { source: 'photo', failure_type: classifyPipelineFailure(err), stage: 'recognition' },
        })
      }
      setPhotoDraft(prev =>
        prev && !request.aborted
          ? {
              ...prev,
              name: parsedName || '這餐',
              calories: null,
              protein_g: null,
              carbs_g: null,
              fat_g: null,
              loading: false,
              matchingNutrition: false,
              accuracy: undefined,
              recognitionHint: photoError.message,
            }
          : prev
      )
    }
  }, [])

  const resetPhotoCapture = useCallback(() => {
    photoSession.discard()
    setPhotoDraft(null)
    setPhotoProcessing(false)
    setPhotoSaving(false)
    setManualPhotoOpen(false)
  }, [photoSession])

  const handlePhotoPick = useCallback(
    (file: File, source: FoodPhotoSource) => {
      resetPhotoCapture()
      const request = photoSession.start()
      setPhotoOpen(true)
      setPhotoProcessing(true)
      mealLogStartRef.current = Date.now()
      trackClient({ name: 'meal_log_started', properties: { source: 'photo' } })

      void (async () => {
        try {
          const prepared = await prepareFoodPhotoFile(file)
          if (!photoSession.adoptPreview(request, prepared.previewUrl)) return
          setPhotoProcessing(false)
          setPhotoDraft({
            file: prepared.file,
            source,
            previewUrl: prepared.previewUrl,
            name: '',
            calories: null,
            protein_g: null,
            carbs_g: null,
            fat_g: null,
            loading: true,
          })
          await parsePhotoDraft(request, prepared.file, prepared.previewUrl, source)
        } catch (err) {
          if (request.aborted) return
          setPhotoProcessing(false)
          const message = err instanceof Error ? err.message : '無法處理照片'
          toast.error('照片無法使用', { description: message })
          setPhotoDraft(null)
          trackClient({
            name: 'meal_log_failed',
            properties: { source: 'photo', failure_type: classifyPipelineFailure(err), stage: 'prepare' },
          })
        }
      })()
    },
    [parsePhotoDraft, photoSession, resetPhotoCapture]
  )

  const retryPhotoUpload = useCallback(() => {
    if (!photoDraft || photoDraft.loading) return
    const current = photoDraft
    const request = photoSession.start()
    setPhotoDraft(prev =>
      prev
        ? {
            ...prev,
            loading: true,
            recognitionHint: undefined,
          }
        : prev
    )
    void parsePhotoDraft(request, current.file, current.previewUrl, current.source)
  }, [photoDraft, parsePhotoDraft, photoSession])

  const closePhotoSheet = useCallback(() => {
    resetPhotoCapture()
    setPhotoOpen(false)
    clearCaptureContext()
  }, [clearCaptureContext, resetPhotoCapture])

  const beginPhotoEdit = useCallback(() => {
    photoSession.start()
    setPhotoSaving(false)
  }, [photoSession])

  const handleAccuracyChange = useCallback((patch: Partial<UserConfirmationAnswers>) => {
    beginPhotoEdit()
    setPhotoDraft(prev => {
      if (!prev?.accuracy) return prev
      const accuracy = updatePhotoAccuracyState(prev.accuracy, patch)
      const picked = resolvePhotoOfficialRecord(accuracy.v2)
      const display = photoAccuracyDisplayMacros(accuracy)
      return {
        ...prev,
        name: picked?.name ?? accuracy.label,
        calories: display.calories,
        protein_g: display.protein_g,
        carbs_g: display.carbs_g,
        fat_g: display.fat_g,
        accuracy,
      }
    })
  }, [beginPhotoEdit])

  const handleReviewedPhotoProduct = useCallback((product: VerifiedMenuProduct) => {
    beginPhotoEdit()
    setPhotoDraft(previous => previous ? applyReviewedProductToDraft(previous, product) : previous)
  }, [beginPhotoEdit])

  const handlePhotoV2Select = useCallback((candidateId: string) => {
    beginPhotoEdit()
    setPhotoDraft(prev => {
      if (!prev?.photo_v2) return prev
      const v2 = updatePhotoV2State(prev.photo_v2, {
        selected_candidate_id: candidateId,
        user_confirmed: true,
      })
      const picked = resolvePhotoOfficialRecord(v2)
      return {
        ...prev,
        photo_v2: v2,
        name: picked?.name ?? prev.name,
      }
    })
  }, [beginPhotoEdit])

  const savePhotoOnly = useCallback(() => {
    if (!photoDraft || photoSaving || photoDraft.loading) return
    const label = photoDraft.name.trim()
    if (!label) return
    setPhotoSaving(true)
    const request = photoSession.start()
    const logId = `photo-${Date.now()}`
    const finish = async (url: string) => {
      if (request.aborted) return
      const preview = await buildDeferredPhotoThumbnail(photoDraft.file)
      if (request.aborted) return
      const original = photoDraft.accuracy?.v2 ?? photoDraft.photo_v2
      const review = photoDraft.accuracy?.recipe_review
      const selection = review?.components ? (
        photoDraft.componentSelection?.reviewId === review.id ? photoDraft.componentSelection :
          { reviewId: review.id, suggested: review.components, kept: review.components }
      ) : undefined
      const entry = buildDeferredPhotoLog(
        label, original, Boolean(photoDraft.accuracy?.requires_portion_choice),
        { id: logId, photo_data_url: url, slot: activeSlot }, preview, selection, photoDraft.vegetablePortion
      )
      commitLog({
        id: entry.id,
        name: entry.display_label ?? entry.name,
        display_label: entry.display_label ?? entry.name,
        user_input_label: entry.user_input_label,
        matched_item_label: entry.matched_item_label,
        matched_restaurant: entry.matched_restaurant,
        match_type: entry.match_type,
        store: entry.store,
        calories: entry.calories,
        protein_g: entry.protein_g,
        carbs_g: entry.carbs_g,
        fat_g: entry.fat_g,
        source: entry.source,
        photo_data_url: entry.photo_data_url,
        photo_thumbnail_data_url: entry.photo_thumbnail_data_url,
        photo_component_selection: entry.photo_component_selection,
        photo_vegetable_portion: entry.photo_vegetable_portion,
        photo_ai_meta: entry.photo_ai_meta,
        photo_correction_meta: entry.photo_correction_meta,
        capture_status: entry.capture_status,
        nutrition_status: entry.nutrition_status,
        nutrition_confidence: entry.nutrition_confidence,
      })
      closePhotoSheet()
      setPhotoSaving(false)
    }
    void fileToDataUrl(photoDraft.file)
      .then(finish)
      .catch(err => {
        if (request.aborted) return
        setPhotoSaving(false)
        toast.error(err instanceof Error ? err.message : '照片處理失敗，請重試')
      })
  }, [photoSession, photoDraft, photoSaving, commitLog, closePhotoSheet, activeSlot])

  const savePhotoDraft = useCallback(() => {
    if (!photoDraft || photoSaving || photoDraft.loading || photoDraft.matchingNutrition) return

    const accuracy =
      photoDraft.accuracy ??
      (photoDraft.photo_v2 ? photoAccuracyStateFromV2(photoDraft.photo_v2) : null)
    if (!accuracy) {
      toast.error(photoDraft.recognitionHint ?? '這張照片還沒辨識完成，請重新嘗試辨識或改用手動輸入')
      return
    }
    if (!photoAccuracyReadyForLog(accuracy)) {
      toast.message('請先確認品項後再加入紀錄')
      return
    }
    setPhotoSaving(true)
    const request = photoSession.start()
    const logId = `photo-${Date.now()}`
    const finish = (url: string) => {
      if (request.aborted) return
      const { payload, meta } = buildPhotoLogCommitFromAccuracy(accuracy, {
        id: logId,
        photo_data_url: url,
      })
      if (!payload) {
        setPhotoSaving(false)
        toast.error('這張照片辨識結果不完整，請重新嘗試辨識或改用手動輸入')
        trackClient({
          name: 'meal_log_failed',
          properties: { source: 'photo', failure_type: 'schema_error', stage: 'save' },
        })
        return
      }
      commitLog({
        id: payload.id,
        name: payload.display_label ?? payload.name,
        display_label: payload.display_label ?? payload.name,
        user_input_label: payload.user_input_label,
        matched_item_label: payload.matched_item_label,
        matched_restaurant: payload.matched_restaurant,
        match_type: payload.match_type,
        store: payload.store,
        calories: payload.calories,
        protein_g: payload.protein_g,
        carbs_g: payload.carbs_g ?? undefined,
        fat_g: payload.fat_g ?? undefined,
        fiber_g: payload.fiber_g ?? undefined,
        sugar_g: payload.sugar_g ?? undefined,
        sodium_mg: payload.sodium_mg ?? undefined,
        source: 'photo',
        photo_data_url: url,
        photo_ai_meta: payload.photo_ai_meta,
        capture_status: payload.capture_status,
        nutrition_status: payload.nutrition_status,
        nutrition_confidence: payload.nutrition_confidence,
        slot: activeSlot,
        nutrition_accuracy_meta: meta
          ? {
              accuracy_level: meta.accuracy_level,
              source_type: meta.source_type,
              user_confirmed: meta.user_confirmed,
              portion_adjustments: payload.measured_portion ? { portion_size: 'measured', ...payload.measured_portion } : payload.estimated_portion
                ? { portion_size: accuracy.answers.portion_size, ...payload.estimated_portion } : payload.reference_serving
                ? { servings: payload.reference_serving.servings, portion_size: accuracy.answers.portion_size }
                : accuracy.is_ai_estimate && accuracy.answers.portion_size ? { portion_size: accuracy.answers.portion_size } : {},
              candidate_label: meta.candidate_label,
              source_url: payload.nutrition_source_url,
              serving_size: payload.serving_size,
              per_serving: payload.reference_serving?.macros,
            }
          : undefined,
      })
      const logEntry = {
        id: payload.id,
        name: payload.display_label ?? payload.name,
        display_label: payload.display_label ?? payload.name,
        calories: payload.calories,
        protein_g: payload.protein_g,
        nutrition_status: payload.nutrition_status,
        nutrition_confidence: payload.nutrition_confidence,
        slot: activeSlot,
        source: 'photo' as const,
        logged_at: loggedAtForNutritionDate(captureTargetDate, activeSlot),
      }
      const needsConfirm = shouldReopenPhotoConfirmation(
        accuracy.answers.user_confirmed === true,
        photoSettings.confirm_mode,
        {
          nutrition_confidence: payload.nutrition_confidence,
          nutrition_status: payload.nutrition_status,
        }
      )
      if (photoSettings.low_confidence_alert && isLowConfidencePhotoResult({
        nutrition_confidence: payload.nutrition_confidence,
        nutrition_status: payload.nutrition_status,
      })) {
        toast.message('這餐信心較低，建議你再確認一下')
      }
      if (needsConfirm) {
        onOpenNutritionConfirmation?.(logEntry as FoodLogEntry)
      }
      closePhotoSheet()
      setPhotoSaving(false)
    }
    void fileToDataUrl(photoDraft.file)
      .then(finish)
      .catch(err => {
        if (request.aborted) return
        setPhotoSaving(false)
        toast.error(err instanceof Error ? err.message : '照片處理失敗，請重試')
        trackClient({
          name: 'meal_log_failed',
          properties: { source: 'photo', failure_type: classifyPipelineFailure(err), stage: 'save' },
        })
      })
  }, [photoSession, photoDraft, photoSaving, commitLog, closePhotoSheet, activeSlot, captureTargetDate, photoSettings, onOpenNutritionConfirmation])

  const handleManualPhotoCorrection = useCallback(
    (result: ManualPhotoCorrectionResult) => {
      if (!photoDraft) return
      setPhotoSaving(true)
      const request = photoSession.start()
      const logId = `photo-${Date.now()}`
      const finish = (url: string) => {
        if (request.aborted) return
        const entry = buildFoodLogFromManualPhotoCorrection(result, {
          id: logId,
          photo_data_url: url,
          slot: activeSlot,
        })
        commitLog({
          id: entry.id,
          name: entry.display_label ?? entry.name,
          display_label: entry.display_label ?? entry.name,
          user_input_label: entry.user_input_label,
          matched_item_label: entry.matched_item_label,
          matched_restaurant: entry.matched_restaurant,
          match_type: entry.match_type,
          store: entry.store,
          calories: entry.calories,
          protein_g: entry.protein_g,
          carbs_g: entry.carbs_g,
          fat_g: entry.fat_g,
          sodium_mg: entry.sodium_mg,
          fiber_g: entry.fiber_g,
          sugar_g: entry.sugar_g,
          home_cooked_meta: entry.home_cooked_meta,
          source: entry.source,
          photo_data_url: entry.photo_data_url,
          photo_ai_meta: entry.photo_ai_meta,
          photo_correction_meta: entry.photo_correction_meta,
          capture_status: entry.capture_status,
          nutrition_status: entry.nutrition_status,
          nutrition_confidence: entry.nutrition_confidence,
          user_nutrition_meta: entry.user_nutrition_meta,
        })
        setManualPhotoOpen(false)
        closePhotoSheet()
        setPhotoSaving(false)
        if (result.mode === 'unknown_photo' || entry.nutrition_status === 'unknown') {
          const pendingEntry = {
            ...entry,
            slot: activeSlot,
            logged_at: loggedAtForNutritionDate(captureTargetDate, activeSlot),
          }
          enqueueUnknownFromLog(pendingEntry)
          onOpenNutritionConfirmation?.(pendingEntry)
        }
      }
      void fileToDataUrl(photoDraft.file)
        .then(finish)
        .catch(err => {
          if (request.aborted) return
          setPhotoSaving(false)
          toast.error(err instanceof Error ? err.message : '照片處理失敗，請重試')
        })
    },
    [photoSession, photoDraft, commitLog, activeSlot, captureTargetDate, closePhotoSheet, onOpenNutritionConfirmation]
  )

  const rollDice = useCallback(() => {
    if (!dayStateRef.current.allowDiceAndSuggest || rollingRef.current) return
    if (customEatOut[mealSlotLegacy]?.length) {
      onClearMealSelection?.(mealSlotLegacy)
    }
    rollingRef.current = true
    setRolling(true)

    const slot = mealSlotLegacy
    const preview = dicePreviewByMeal[slot] ?? null
    const slotLoggedNames = foodLogsRef.current
      .filter(log => logMatchesFoodSlot(log, activeSlotRef.current))
      .flatMap(namesFromFoodLog)
    const blockedNames = new Set([
      ...(preview ? preview.lines.map(line => line.item.name) : []),
      ...slotLoggedNames,
    ])
    let session = loadDiceSession(slot)
    if (!preview && slotLoggedNames.length > 0) {
      session = { ...session, queue: undefined }
    }

    const runRoll = () => {
      try {
        const buildRoll = (queueState: RecommendationQueueState | null | undefined, seedBump = 0) => {
          const excludeIds = [...new Set([
            ...seenIdsForMeal(dailyRolls, slot),
            preview?.id,
          ].filter(Boolean))]
          return rollMealSuggestion({
            meal_type: slot,
            daily_targets: todayPlan.daily_targets,
            profile: recommendationProfile,
            memory,
            day_index: dayIndex,
            seen_ids: excludeIds,
            exclude_names: [...blockedNames],
            exclude_template_ids: [],
            exclude_stores: [],
            rolls_used: localDiceRolls + seedBump,
            user_lat: coords?.lat,
            user_lng: coords?.lng,
            adherence: adherenceState,
            calorie_bank: calorieBank,
            day_state: dayStateRef.current,
            today_food_logs: foodLogsRef.current,
            queue_state: queueState,
            dish_queue_state: session.dishQueue ?? null,
            dietary_preferences: dietaryPreferences,
            seed: Date.now() + (localDiceRolls + seedBump) * 9973,
          })
        }

        let result = buildRoll(session.queue)
        if (
          !result.suggestion ||
          suggestionUsesOnlyNames(result.suggestion, blockedNames)
        ) {
          result = buildRoll(null, 1)
        }

        setLocalDiceRolls(n => n + 1)
        if (!result.suggestion) {
          const ds = dayStateRef.current
          const hint =
            isNearDailyTarget(ds) || ds.skipMealRecommendation
              ? nearTargetRollMessage(ds.remainingCalories)
              : '暫時想不到別的組合，試試文字紀錄或拍今天吃的。'
          setDiceRollHint(hint)
          toast.message(hint)
          return
        }
        if (suggestionUsesOnlyNames(result.suggestion, blockedNames)) {
          const hint = '暫時想不到別的組合，試試文字紀錄。'
          setDiceRollHint(hint)
          toast.message(hint)
          return
        }

        setDiceRollHint(null)
        const store = result.suggestion.stores[0]
        const id = result.suggestion.id
        const nextStores = store ? [...new Set([...session.stores, store])].slice(-20) : session.stores
        const nextIds = [...new Set([...session.ids, id])].slice(-40)
        saveDiceSession(slot, nextStores, nextIds, result.queue_state ?? undefined, result.dish_queue_state ?? undefined)
        setDicePreviewByMeal(prev => ({ ...prev, [slot]: result.suggestion! }))
      } finally {
        rollingRef.current = false
        setRolling(false)
      }
    }

    if (USE_RECOMMENDATION_V2) {
      scheduleDiceRoll(runRoll)
    } else if (isDiceMenuBulkReady()) {
      scheduleDiceRoll(runRoll)
    } else {
      void preloadDiceMenuBulk().finally(() => scheduleDiceRoll(runRoll))
    }
  }, [mealSlotLegacy, dicePreviewByMeal, foodLogs, customEatOut, todayPlan, recommendationProfile, dietaryPreferences, memory, dayIndex, coords, localDiceRolls, dailyRolls, adherenceState, calorieBank, onClearMealSelection])

  const confirmDice = useCallback(() => {
    if (!dicePreview || confirmingRef.current) return
    confirmingRef.current = true
    setConfirming(true)

    let logEntry: FoodLogEntry
    if (dicePreview.dish_recommendation) {
      const variantId =
        dishVariantByMeal[mealSlotLegacy] ??
        dicePreview.dish_recommendation.selectedVariantId ??
        dicePreview.dish_recommendation.variant?.id ??
        null
      const variant = variantId ? getDishVariantById(variantId) : dicePreview.dish_recommendation.variant
      logEntry = buildFoodLogFromDishRecommendation({
        result: dicePreview.dish_recommendation,
        selectedVariant: variant,
        slot: activeSlot,
        id: `dice-${dicePreview.id}`,
      })
    } else {
      const items = linesToDisplayItems(dicePreview.lines)
      const totals = sumItemMacros(items)
      logEntry = {
        id: `dice-${dicePreview.id}`,
        name: items.map(i => formatEatOutDiceLabel(i)).join(' + '),
        store: dicePreview.stores[0] ?? (items.length === 1 ? items[0]?.store : undefined),
        calories: totals.calories,
        protein_g: totals.protein_g,
        carbs_g: totals.carbs_g,
        fat_g: totals.fat_g,
        slot: activeSlot,
        logged_at: new Date().toISOString(),
        user_declared: true,
        source: 'dice',
      }
    }
    logEntry = {
      ...logEntry,
      slot: activeSlot,
      logged_at: loggedAtForNutritionDate(captureTargetDate, activeSlot),
    }

    const nextLogs = [...foodLogs, logEntry]
    const nextDna = learnFromLog(userMemory.food_dna ?? foodDna, logEntry)
    const nextMemory = { ...userMemory, food_logs_today: nextLogs, food_dna: nextDna }
    traceRecordDate('recommendation-log-commit', {
      targetDate: captureTargetDate,
      captureTargetDate,
      nutritionDate: captureTargetDate,
      loggedAt: logEntry.logged_at,
      loggedAtLocalDate: getNutritionDayKey(new Date(logEntry.logged_at)),
      mealSlot: logEntry.slot,
      foodLogId: logEntry.id,
    })
    onDiceApply({
      mealType: mealSlotLegacy,
      selection: suggestionToSelections(dicePreview),
      dailyRolls: recordMealRoll(appendSeenForMeal(dailyRolls, mealSlotLegacy, dicePreview.id), mealSlotLegacy),
      mealSuggest: {
        ...mealSuggest,
        [mealSlotLegacy]: {
          current_highlight: dicePreview.highlight,
          current_highlight_key: dicePreview.highlight_key,
        },
      },
      userMemory: nextMemory,
      logEntry,
      targetDate: captureTargetDate,
    })
    clearCaptureContext()
    setDicePreviewByMeal(prev => {
      const next = { ...prev }
      delete next[mealSlotLegacy]
      return next
    })
    schedulePostureLine(nextLogs, nextMemory, logEntry.calories - mealTargets.calories)
    confirmingRef.current = false
    setConfirming(false)
  }, [dicePreview, dishVariantByMeal, activeSlot, captureTargetDate, foodLogs, userMemory, foodDna, mealSlotLegacy, dailyRolls, mealSuggest, mealTargets.calories, schedulePostureLine, onDiceApply, clearCaptureContext])

  const handleSelectDishVariant = useCallback(
    (variantId: string | null) => {
      if (!dicePreview?.dish_recommendation) return
      const variant = variantId ? getDishVariantById(variantId) : null
      const template = dicePreview.dish_recommendation.template
      const copy = buildDishRecommendationReasons({ template, variant, day: dayState })
      const score = scoreDishTemplateForUserDay(template, dayState, variant)
      const next = dishRecommendationToMealSuggestion(
        {
          ...dicePreview.dish_recommendation,
          variant,
          selectedVariantId: variantId,
          reasons: copy.reasons,
          benefitPoints: copy.benefitPoints,
          eatingTips: copy.eatingTips,
          score,
        },
        mealSlotLegacy,
        variant
      )
      setDishVariantByMeal(prev => ({ ...prev, [mealSlotLegacy]: variantId }))
      setDicePreviewByMeal(prev => ({ ...prev, [mealSlotLegacy]: next }))
    },
    [dicePreview, mealSlotLegacy, dayState]
  )

  const handleSelectDishBrand = useCallback(
    (brandItem: BrandItem) => {
      if (!dicePreview?.dish_recommendation || confirmingRef.current) return
      confirmingRef.current = true
      setConfirming(true)

      const variantId =
        dishVariantByMeal[mealSlotLegacy] ??
        dicePreview.dish_recommendation.selectedVariantId ??
        dicePreview.dish_recommendation.variant?.id ??
        null
      const variant = variantId ? getDishVariantById(variantId) : dicePreview.dish_recommendation.variant

      const logEntry = {
        ...buildFoodLogFromDishRecommendation({
          result: dicePreview.dish_recommendation,
          selectedVariant: variant,
          selectedBrandItem: brandItem,
          slot: activeSlot,
          id: `dish-brand-${brandItem.id}-${Date.now()}`,
        }),
        logged_at: loggedAtForNutritionDate(captureTargetDate, activeSlot),
      }

      const nextLogs = [...foodLogs, logEntry]
      const nextDna = learnFromLog(userMemory.food_dna ?? foodDna, logEntry)
      const nextMemory = { ...userMemory, food_logs_today: nextLogs, food_dna: nextDna }
      traceRecordDate('recommendation-brand-log-commit', {
        targetDate: captureTargetDate,
        captureTargetDate,
        nutritionDate: captureTargetDate,
        loggedAt: logEntry.logged_at,
        loggedAtLocalDate: getNutritionDayKey(new Date(logEntry.logged_at)),
        mealSlot: logEntry.slot,
        foodLogId: logEntry.id,
      })
      onDiceApply({
        mealType: mealSlotLegacy,
        selection: suggestionToSelections(dicePreview),
        dailyRolls: recordMealRoll(appendSeenForMeal(dailyRolls, mealSlotLegacy, dicePreview.id), mealSlotLegacy),
        mealSuggest: {
          ...mealSuggest,
          [mealSlotLegacy]: {
            current_highlight: dicePreview.highlight,
            current_highlight_key: dicePreview.highlight_key,
          },
        },
        userMemory: nextMemory,
        logEntry,
        targetDate: captureTargetDate,
      })
      clearCaptureContext()
      setDicePreviewByMeal(prev => {
        const next = { ...prev }
        delete next[mealSlotLegacy]
        return next
      })
      schedulePostureLine(nextLogs, nextMemory, logEntry.calories - mealTargets.calories)
      toast.message(`記錄 ${logEntry.name}`)
      confirmingRef.current = false
      setConfirming(false)
    },
    [
      dicePreview,
      dishVariantByMeal,
      activeSlot,
      captureTargetDate,
      foodLogs,
      userMemory,
      foodDna,
      mealSlotLegacy,
      dailyRolls,
      mealSuggest,
      mealTargets.calories,
      schedulePostureLine,
      onDiceApply,
      clearCaptureContext,
    ]
  )

  const confirmDiceRef = useRef(confirmDice)
  const dicePreviewRef = useRef(dicePreview)
  const allowDiceRef = useRef(dayState.allowDiceAndSuggest)

  useEffect(() => {
    confirmDiceRef.current = confirmDice
    dicePreviewRef.current = dicePreview
    allowDiceRef.current = dayState.allowDiceAndSuggest
  }, [confirmDice, dicePreview, dayState.allowDiceAndSuggest])

  const previewItems = dicePreview ? linesToDisplayItems(dicePreview.lines) : []
  const hasSlotLogs = slotLogs.length > 0
  const displayItems =
    previewItems.length > 0
      ? previewItems
      : hasSlotLogs && slotLoggedItems.length > 0
        ? slotLoggedItems
        : slotSelectedItems.length > 0
          ? slotSelectedItems
          : []
  const showingConfirmedSelection = !dicePreview && slotSelectedItems.length > 0 && !hasSlotLogs
  const showingLoggedOnly = !dicePreview && slotLoggedItems.length > 0
  const hasDicePreview = Boolean(dicePreview && dayState.allowDiceAndSuggest)

  const previewCoachBullets = useMemo(() => {
    if (!dicePreview || previewItems.length === 0) return []
    const totals = sumItemMacros(previewItems)
    return buildRecommendationCoachBullets({
      proteinGap: dayState.proteinGap,
      remainingCalories: dayState.remainingCalories,
      effectiveMealCalTarget: dayState.effectiveMealCalTarget,
      mealCalories: totals.calories,
      mealProtein: totals.protein_g,
      mealFat: totals.fat_g,
      existingLabels: dicePreview.recommendation_benefit_points,
    })
  }, [dicePreview, previewItems, dayState.proteinGap, dayState.remainingCalories, dayState.effectiveMealCalTarget])

  useEffect(() => {
    onMealUiState?.({
      hasDicePreview,
      rolling,
      confirming,
      allowDiceAndSuggest: dayState.allowDiceAndSuggest,
    })
  }, [hasDicePreview, rolling, confirming, dayState.allowDiceAndSuggest, onMealUiState])

  useEffect(() => {
    if (dayState.overTargetProtection) return
    if (customEatOut[mealSlotLegacy]?.length) return
    if (dicePreviewByMeal[mealSlotLegacy]) return
    if (slotLogs.length > 0) return
    autoRollKeyRef.current = `${mealSlotLegacy}:empty`
  }, [
    dayState.overTargetProtection,
    mealSlotLegacy,
    customEatOut,
    dicePreviewByMeal,
    slotLogs.length,
  ])

  useEffect(() => {
    if (slotLogs.length > 0 || customEatOut[mealSlotLegacy]?.length) {
      autoRollKeyRef.current = ''
    }
  }, [slotLogs.length, customEatOut, mealSlotLegacy])

  useEffect(() => {
    if (dayState.overTargetProtection) {
      setDicePreviewByMeal({})
      setRolling(false)
      rollingRef.current = false
    }
  }, [dayState.overTargetProtection])

  const closeMore = useCallback(() => {
    finishPublicReview()
    setMoreOpen(false)
    clearCaptureContext()
  }, [clearCaptureContext, finishPublicReview])
  const closeAllOverlays = useCallback(() => {
    setMoreOpen(false)
    setBarcodeOpen(false)
    setPhotoOpen(false)
    resetPhotoCapture()
  }, [resetPhotoCapture])
  const handleDraftChange = useCallback(
    (patch: Partial<Pick<PhotoLogDraft, 'name' | 'calories' | 'protein_g' | 'componentSelection' | 'vegetablePortion' | 'reviewedIngredients'>>) => {
      beginPhotoEdit()
      setPhotoDraft(prev => (prev ? { ...prev, loading: false, matchingNutrition: false, ...patch } : prev))
    },
    [beginPhotoEdit]
  )
  const handlePickSearch = useCallback(
    (item: FoodSearchHit) => {
      const trimmedQuery = query.trim()
      if (item.p0FoodId) {
        const food = getP0FoodById(item.p0FoodId)
        if (food) {
          const initialDraft = defaultFoodRecordDraft(food)
          setP0InitialDraft(
            item.initialPortionAmount != null
              ? {
                  ...initialDraft,
                  amount: item.initialPortionAmount,
                  unit: item.initialPortionUnit ?? food.defaultUnit,
                  portionPreset: item.initialPortionUnit && item.initialPortionUnit !== food.defaultUnit
                    ? 'custom' : inferPresetFromAmount(food, item.initialPortionAmount),
                }
              : undefined
          )
          setP0SearchQuery(trimmedQuery || item.name)
          setP0PortionFood(food)
          setQuery('')
          setMoreOpen(false)
          return
        }
      }
      if (item.dishTemplateId) {
        setPendingEstimate({ query: trimmedQuery || item.name, selectedHit: item })
        setQuery('')
        setMoreOpen(false)
        return
      }
      const provenance = deriveNutritionProvenanceFromHit(item)
      const loggedName = item.portionLabel ? `${item.name}（${item.portionLabel}）` : item.name
      commitLog({
        id: newFoodLogId(),
        name: loggedName,
        display_label: loggedName,
        user_input_label: trimmedQuery || item.name,
        matched_item_label: item.name,
        matched_restaurant: item.store,
        match_type: item.searchSource === 'recipe' ? 'measured_ingredient_recipe' :
          item.searchSource === 'ai_estimate' ? 'ai_nutrition_fallback' : 'user_selected_verified_item',
        store: item.store,
        calories: item.calories,
        protein_g: item.protein_g,
        carbs_g: item.carbs_g,
        fat_g: item.fat_g,
        sodium_mg: item.sodium_mg,
        source: 'search',
        nutrition_status: provenance.nutrition_status,
        nutrition_confidence: provenance.nutrition_confidence,
        capture_status: 'resolved',
      })
      setQuery('')
      closeMore()
    },
    [commitLog, query, closeMore, activeSlot]
  )

  const handleP0PortionSave = useCallback(
    (item: CommonFoodItem, draft: FoodRecordDraft) => {
      const trimmedQuery = p0SearchQuery.trim()
      const patch = applyFoodRecordToLog(item, draft, {
        user_input_label: trimmedQuery || item.name,
        matched_item_label: item.name,
        match_type: 'user_selected_p0_food',
        slot: activeSlotRef.current,
      })
      commitLog(patch)
      setP0PortionFood(null)
      setP0InitialDraft(undefined)
      setP0SearchQuery('')
      toast.message(captureTargetDate === getNutritionDayKey() ? '已加入今日紀錄' : '已加入所選日期紀錄', {
        description: item.sourceType === 'user_custom' ? '自訂估算' : '資料庫估算',
      })
    },
    [commitLog, p0SearchQuery, captureTargetDate]
  )
  const handleBarcodeSave = useCallback(
    (item: CommonFoodItem, draft: FoodRecordDraft) => {
      const gtin = item.barcodeMetadata?.gtin
      const patch = applyFoodRecordToLog(item, draft, {
        id: `barcode-${gtin ?? item.id}-${Date.now()}`,
        user_input_label: gtin,
        matched_item_label: item.name,
        matched_restaurant: item.brand,
        match_type: 'barcode_open_food_facts',
        slot: activeSlotRef.current,
        source: 'search',
        nutrition_accuracy_meta: {
          accuracy_level: 'B',
          source_type: 'open_food_facts_barcode',
          user_confirmed: true,
          portion_adjustments: {
            amount: draft.amount,
            unit: draft.unit,
            nutrition_basis: item.barcodeMetadata?.nutritionBasis,
          },
          candidate_label: item.name,
        },
      })
      commitLog(patch as Omit<FoodLogEntry, 'logged_at' | 'user_declared'>)
      setBarcodeOpen(false)
      toast.message(captureTargetDate === getNutritionDayKey() ? '已加入今日紀錄' : '已加入所選日期紀錄', {
        description: 'Open Food Facts · 資料庫估算',
      })
    },
    [commitLog, captureTargetDate]
  )

  const handleEstimateSave = useCallback(
    (item: CommonFoodItem, draft: FoodRecordDraft) => {
      const trimmedQuery = pendingEstimate?.query.trim() ?? item.name
      const selectedHit = pendingEstimate?.selectedHit
      const patch = applyFoodRecordToLog(item, draft, {
        user_input_label: trimmedQuery,
        matched_item_label: item.canonicalName ?? item.name,
        matched_restaurant: selectedHit?.store,
        match_type: selectedHit ? 'user_selected_search_estimate' : 'user_custom_estimate',
        slot: activeSlotRef.current,
        source: selectedHit ? 'search' : 'free_text',
      })
      commitLog(patch)
      setPendingEstimate(null)
      setQuery('')
      toast.message('已建立估算餐點', {
        description:
          captureTargetDate === getNutritionDayKey()
            ? '這次紀錄只會留在今日。'
            : '這次紀錄只會留在所選日期。',
      })
    },
    [commitLog, pendingEstimate, captureTargetDate]
  )
  const handleCreateFreeText = useCallback(
    (name: string, options?: { forceUnknown?: boolean }) => {
      const trimmed = name.trim()
      if (!trimmed) return

      const p0 = options?.forceUnknown ? null : resolveP0FoodByLabel(trimmed)
      if (p0) {
        setP0InitialDraft(foodRecordDraftForQuery(p0, trimmed))
        setP0SearchQuery(trimmed)
        setP0PortionFood(p0)
        setQuery('')
        setMoreOpen(false)
        return
      }

      const est = options?.forceUnknown
        ? createUnknownFreeTextMeal(trimmed)
        : resolveOrEstimateFreeTextMeal(trimmed)

      if (est.match_type === 'p0_common_food_pending_portion') {
        const p0 = resolveP0FoodByLabel(trimmed)
        if (p0) {
          setP0InitialDraft(foodRecordDraftForQuery(p0, trimmed))
          setP0SearchQuery(trimmed)
          setP0PortionFood(p0)
          setQuery('')
          setMoreOpen(false)
          return
        }
      }

      if (est.blocked) {
        toast.message('需要再確認一下', {
          description: est.explanation ?? '請從搜尋建議選擇正確品項，或輸入更明確的菜名。',
        })
        return
      }
      const displayLabel = est.display_label ?? est.name
      const pending: Omit<FoodLogEntry, 'logged_at' | 'user_declared'> = {
        id: est.id,
        name: displayLabel,
        display_label: displayLabel,
        user_input_label: est.user_input_label ?? trimmed,
        matched_item_label: est.matched_item_label,
        matched_restaurant: est.matched_restaurant,
        match_type: est.match_type,
        store: est.store,
        calories: est.calories,
        protein_g: est.protein_g,
        carbs_g: est.carbs_g ?? undefined,
        fat_g: est.fat_g ?? undefined,
        sodium_mg: est.sodium_mg,
        source: est.source,
        nutrition_status: est.nutrition_status,
        nutrition_confidence: est.nutrition_confidence,
        capture_status: est.capture_status,
      }
      commitLog(pending)
      setQuery('')
      closeMore()
      if (est.nutrition_status === 'unknown') {
        const full: FoodLogEntry = enrichFoodLog({
          ...pending,
          slot: activeSlot,
          logged_at: loggedAtForNutritionDate(captureTargetDate, activeSlot),
          user_declared: true,
        })
        enqueueUnknownFromLog(full)
        onOpenNutritionConfirmation?.(full)
      }
    },
    [commitLog, activeSlot, captureTargetDate, onOpenNutritionConfirmation, closeMore]
  )
  const handleCommitFrequent = useCallback(
    (frequentId?: string) => {
      const f = frequentList.find(x => x.id === (frequentId ?? selectedFrequentId))
      if (f) commitLog(frequentToLogEntry(f, activeSlot))
    },
    [frequentList, selectedFrequentId, activeSlot, commitLog]
  )

  useEffect(() => {
    void preloadDiceMenuBulk()
  }, [])

  useEffect(() => {
    const contextFromEvent = (event: Event): FoodCaptureContext => {
      const detail = (event as CustomEvent<FoodCaptureContext | undefined>).detail
      return {
        targetDate: detail?.targetDate ?? getNutritionDayKey(),
        targetMealSlot: detail?.targetMealSlot,
        source: detail?.source ?? 'global',
      }
    }
    const openPhoto = (event: Event) => {
      if (!applyCaptureContext(contextFromEvent(event))) return
      setPhotoOpen(true)
    }
    const openTextLog = (event: Event) => {
      if (!applyCaptureContext(contextFromEvent(event))) return
      setMoreOpen(true)
    }
    const handleRollDice = (event: Event) => {
      if (!onDashboard) return
      const detail = (event as CustomEvent<FoodCaptureContext & { contextApplied?: boolean }>).detail
      if (detail?.contextApplied) {
        rollDice()
        return
      }
      const context = contextFromEvent(event)
      if (!applyCaptureContext(context)) return
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent(TODAY_ROLL_DICE_EVENT, {
            detail: { ...context, contextApplied: true },
          })
        )
      }, 0)
    }
    const handleConfirmDice = () => {
      if (!onDashboard) return
      if (!dicePreviewRef.current || !allowDiceRef.current) return
      confirmDiceRef.current()
    }
    const handleRouteChange = () => {
      if (todaySheetFromSearch(window.location.search)) return
      closeAllOverlays()
    }

    window.addEventListener(TODAY_OPEN_PHOTO_EVENT, openPhoto)
    window.addEventListener(TODAY_OPEN_TEXT_LOG_EVENT, openTextLog)
    window.addEventListener(TODAY_ROLL_DICE_EVENT, handleRollDice)
    window.addEventListener(TODAY_CONFIRM_DICE_EVENT, handleConfirmDice)
    window.addEventListener('betterbit:route-change', handleRouteChange)

    if (typeof window !== 'undefined' && onDashboard) {
      const actionContext = todayActionContextFromSearch(window.location.search)
      if (actionContext?.intent === 'photo') {
        clearTodaySheetParams()
        window.setTimeout(() => {
          if (!applyCaptureContext(actionContext)) return
          setPhotoOpen(true)
        }, 0)
      } else if (actionContext?.intent === 'text') {
        clearTodaySheetParams()
        window.setTimeout(() => {
          if (!applyCaptureContext(actionContext)) return
          setMoreOpen(true)
        }, 0)
      }
    }

    return () => {
      window.removeEventListener(TODAY_OPEN_PHOTO_EVENT, openPhoto)
      window.removeEventListener(TODAY_OPEN_TEXT_LOG_EVENT, openTextLog)
      window.removeEventListener(TODAY_ROLL_DICE_EVENT, handleRollDice)
      window.removeEventListener(TODAY_CONFIRM_DICE_EVENT, handleConfirmDice)
      window.removeEventListener('betterbit:route-change', handleRouteChange)
    }
  }, [applyCaptureContext, closeAllOverlays, onDashboard, rollDice])

  useEffect(() => {
    if (!onDashboard) closeAllOverlays()
  }, [onDashboard, closeAllOverlays])

  if (!onDashboard) return null

  return (
    <div className="pb-2 space-y-4 max-w-[640px] mx-auto" style={{ fontFamily: TODAY.font }}>
      <BBCard className="space-y-4">
        <div className="flex items-center justify-between gap-3 px-0.5">
          <h2 className="text-[16px]" style={{ color: TODAY.text, fontWeight: 600 }}>
            {showingLoggedOnly ? '最近一次記餐' : '餐點推薦'}
          </h2>
          {dicePreview && dayState.allowDiceAndSuggest && (
            <span
              className="text-[11px] px-2.5 py-1 rounded-full shrink-0"
              style={{ backgroundColor: TODAY.pillBg, color: TODAY.mocha, fontWeight: 600 }}
            >
              推薦中 · 尚未記錄
            </span>
          )}
          {showingConfirmedSelection && (
            <span
              className="text-[11px] px-2.5 py-1 rounded-full shrink-0"
              style={{ backgroundColor: 'rgba(76, 140, 106, 0.12)', color: 'var(--bb-icon-color-success)', fontWeight: 600 }}
            >
              待記錄
            </span>
          )}
          {showingLoggedOnly && (
            <span
              className="text-[11px] px-2.5 py-1 rounded-full shrink-0"
              style={{ backgroundColor: 'rgba(76, 140, 106, 0.12)', color: 'var(--bb-icon-color-success)', fontWeight: 600 }}
            >
              已記錄
            </span>
          )}
        </div>

        {rolling && !dicePreview && displayItems.length === 0 ? (
          <div className="py-10 text-center text-[14px]" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
            想一下…
          </div>
        ) : displayItems.length > 0 || dicePreview?.dish_recommendation ? (
          <>
            {dicePreview?.dish_recommendation ? (
              <DishRecommendationCard
                suggestion={dicePreview}
                dayState={dayState}
                selectedVariantId={dishVariantByMeal[mealSlotLegacy] ?? null}
                onSelectVariant={handleSelectDishVariant}
                onSelectBrand={handleSelectDishBrand}
                brandLogging={confirming}
                coachBullets={previewCoachBullets}
                dietaryPreferences={dietaryPreferences}
              />
            ) : (
              <DiceMealPreview
                items={displayItems}
                recorded={showingLoggedOnly}
                recommendationReasons={dicePreview?.recommendation_reason}
                benefitPoints={dicePreview?.recommendation_benefit_points}
                coachBullets={previewCoachBullets}
                confidenceLevel={dicePreview?.confidence_level}
              />
            )}
            {showingConfirmedSelection && slotMealSuggest?.current_highlight && (
              <p className="text-[13px] px-0.5 leading-relaxed" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
                {slotMealSuggest.current_highlight}
              </p>
            )}
            {dicePreview && dayState.allowDiceAndSuggest && (
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={confirming}
                  onClick={confirmDice}
                  className="w-full h-12 rounded-[20px] text-[15px] disabled:opacity-40 touch-manipulation"
                  style={{ backgroundColor: TODAY.mocha, color: '#FFFFFF', fontWeight: 600 }}
                >
                  {confirming
                    ? '記錄中…'
                    : dicePreview.dish_recommendation
                      ? `記錄${recommendationDisplayName(
                          dicePreview.dish_recommendation.template,
                          dicePreview.dish_recommendation.variant
                        )}`
                      : '記錄這餐'}
                </button>
                <button
                  type="button"
                  disabled={rolling}
                  onClick={rollDice}
                  className="w-full h-11 rounded-[18px] text-[14px] disabled:opacity-40 touch-manipulation"
                  style={{ backgroundColor: TODAY.pillBg, color: TODAY.text, fontWeight: 500 }}
                >
                  {rolling ? '換選中…' : '換一個選擇'}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="py-8 text-center space-y-3">
            {diceRollHint ? (
              <div
                className="mx-1 px-4 py-3 rounded-2xl text-left space-y-2"
                style={{ backgroundColor: TODAY.surface }}
              >
                <p className="text-[14px] leading-relaxed" style={{ color: TODAY.text, fontWeight: 500 }}>
                  {diceRollHint}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDiceRollHint(null)
                      rollDice()
                    }}
                    className="text-[13px] px-3 py-1.5 rounded-full active:opacity-85"
                    style={{ backgroundColor: TODAY.pillBg, color: TODAY.mocha, fontWeight: 600 }}
                  >
                    再試一次推薦
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDiceRollHint(null)
                      window.dispatchEvent(new CustomEvent(TODAY_OPEN_TEXT_LOG_EVENT))
                    }}
                    className="text-[13px] px-3 py-1.5 rounded-full active:opacity-85"
                    style={{ backgroundColor: TODAY.card, color: TODAY.textSecondary, fontWeight: 500 }}
                  >
                    改用文字記錄
                  </button>
                </div>
              </div>
            ) : null}
            <p className="text-[14px]" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
              {foodLogs.length === 0
                ? '我需要先知道你今天吃了什麼，才好推薦下一餐。'
                : '還沒有這餐的推薦'}
            </p>
            <p className="text-[12px]" style={{ color: TODAY.textSecondary, fontWeight: 400 }}>
              {foodLogs.length === 0
                ? '先記錄一餐，我會幫你算今天比較適合吃什麼。'
                : '點上方「幫我推薦下一餐」或「＋ 記錄」開始'}
            </p>
            {foodLogs.length === 0 && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent(TODAY_OPEN_TEXT_LOG_EVENT))}
                className="mx-auto mt-1 h-11 px-5 rounded-[18px] text-[14px]"
                style={{ backgroundColor: TODAY.mocha, color: '#FFFFFF', fontWeight: 600 }}
              >
                記錄一餐
              </button>
            )}
          </div>
        )}
      </BBCard>

      <TodayFoodMore
        open={moreOpen || Boolean(publicReview && !p0PortionFood && !pendingEstimate)}
        targetDate={captureTargetDate}
        onClose={closeMore}
        activeSlot={activeSlot}
        query={query}
        preselectedId={publicReview?.id}
        onQueryChange={value => {
          finishPublicReview()
          setMoreOpen(true)
          setQuery(value)
        }}
        searchResults={results}
        onPickSearch={handlePickSearch}
        frequentList={frequentList}
        selectedFrequentId={selectedFrequentId}
        onSelectFrequent={setSelectedFrequentId}
        onCommitFrequent={handleCommitFrequent}
        onCreateFreeText={handleCreateFreeText}
        onCreateEstimate={q => {
          setPendingEstimate({ query: q })
          setMoreOpen(false)
        }}
        onOpenBarcode={() => {
          finishPublicReview()
          setMoreOpen(false)
          setBarcodeOpen(true)
        }}
      />

      {barcodeOpen ? (
        <BarcodeLogSheet
          open
          targetDate={captureTargetDate}
          onClose={() => {
            setBarcodeOpen(false)
            clearCaptureContext()
          }}
          onCommit={handleBarcodeSave}
        />
      ) : null}

      {p0PortionFood ? (
        <FoodTypePortionSheet
          open
          item={p0PortionFood}
          title={captureTargetDate === getNutritionDayKey() ? '加入今日紀錄' : '加入所選日期紀錄'}
          subtitle={
            captureTargetDate === getNutritionDayKey()
              ? '這次紀錄只會留在今日。'
              : '這次紀錄只會留在所選日期。'
          }
          saveLabel={
            captureTargetDate === getNutritionDayKey() ? '加入今日紀錄' : '加入所選日期紀錄'
          }
          initialDraft={p0InitialDraft}
          onClose={() => {
            finishPublicReview()
            setP0PortionFood(null)
            setP0InitialDraft(undefined)
            clearCaptureContext()
          }}
          onSave={(draft, _nutrition) => handleP0PortionSave(p0PortionFood, draft)}
        />
      ) : null}

      <EstimateMealSheet
        key={pendingEstimate ? `${pendingEstimate.query}:${pendingEstimate.selectedHit?.id ?? 'custom'}` : 'estimate-closed'}
        open={pendingEstimate != null}
        targetDate={captureTargetDate}
        query={pendingEstimate?.query ?? ''}
        selectedHit={pendingEstimate?.selectedHit}
        onClose={() => {
          finishPublicReview()
          setPendingEstimate(null)
          clearCaptureContext()
        }}
        onSave={handleEstimateSave}
      />

      <PhotoLogSheet
        open={photoOpen}
        targetDate={captureTargetDate}
        draft={photoDraft}
        processing={photoProcessing}
        accuracyEnabled={isNutritionAccuracyV1()}
        onClose={closePhotoSheet}
        onPickFile={handlePhotoPick}
        onDraftChange={handleDraftChange}
        onAccuracyChange={handleAccuracyChange}
        onReviewedProduct={handleReviewedPhotoProduct}
        onFoodCorrection={(query, candidate) => {
          beginPhotoEdit()
          setPhotoDraft(prev => prev ? { ...prev, reviewedIngredients: { query, candidate } } : prev)
        }}
        onSave={() => {
          if (!photoDraft?.reviewedIngredients) return savePhotoDraft()
          if (photoSaving) return
          const { query, candidate } = photoDraft.reviewedIngredients
          const original = photoDraft.accuracy?.v2 ?? photoDraft.photo_v2
          const visual = original?.visual_parse ?? buildPhotoVisualParse(photoDraft.name)
          handleManualPhotoCorrection({
            mode: 'verified', candidate, label: query, category: visual.visual_category,
            photoAi: buildPhotoAiMeta(visual, original?.photo_ai_original_candidates ?? []),
          })
        }}
        onBackToCapture={resetPhotoCapture}
        onOpenManualCorrection={() => {
          beginPhotoEdit()
          setManualPhotoOpen(true)
        }}
        onPhotoV2Select={handlePhotoV2Select}
        onSavePhotoOnly={savePhotoOnly}
        onRetryUpload={retryPhotoUpload}
        saving={photoSaving}
      />

      {photoDraft && (photoDraft.accuracy || photoDraft.photo_v2 || photoDraft.name) && (
        <ManualPhotoCorrectionSheet
          open={manualPhotoOpen}
          initialLabel={photoDraft.accuracy?.label ?? photoDraft.photo_v2?.detected_label ?? photoDraft.name}
          initialRestaurant={photoDraft.accuracy?.store ?? photoDraft.photo_v2?.store}
          visualParse={
            photoDraft.accuracy?.visual_parse ??
            photoDraft.photo_v2?.visual_parse ??
            buildPhotoVisualParse(photoDraft.name)
          }
          originalCandidates={
            photoDraft.accuracy?.photo_ai_original_candidates ??
            photoDraft.photo_v2?.photo_ai_original_candidates ??
            []
          }
          onClose={() => setManualPhotoOpen(false)}
          onCommit={handleManualPhotoCorrection}
        />
      )}

    </div>
  )
}
