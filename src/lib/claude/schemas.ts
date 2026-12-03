import { z } from 'zod'
import { readFoodQuantity } from '@/lib/nutrition/food-quantity'

const MealItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  name_zh: z.string(),
  calories: z.number().min(0).max(2000),
  protein_g: z.number().min(0),
  carbs_g: z.number().min(0),
  fat_g: z.number().min(0),
  portion: z.string(),
  preparation: z.string(),
})

const DailyMealSchema = z.object({
  type: z.enum(['breakfast', 'lunch', 'dinner', 'snack']),
  type_zh: z.string(),
  items: z.array(MealItemSchema).min(1),
  total_calories: z.number().min(0),
})

const WorkoutSetSchema = z.object({
  exercise_id: z.string(),
  exercise_name: z.string(),
  exercise_name_zh: z.string(),
  youtube_id: z.string().nullable(),
  sets: z.number().int().min(1).max(10),
  reps: z.number().int().min(1).max(100).nullable(),
  duration_secs: z.number().int().min(5).max(3600).nullable(),
  rest_secs: z.number().int().min(0).max(300),
  notes: z.string(),
})

const DailyWorkoutSchema = z.object({
  type: z.enum(['strength', 'cardio', 'flexibility', 'rest', 'active_recovery']),
  type_zh: z.string(),
  warmup: z.array(WorkoutSetSchema),
  main: z.array(WorkoutSetSchema),
  cooldown: z.array(WorkoutSetSchema),
  estimated_duration_mins: z.number().min(0).max(180),
  calories_burned_est: z.number().min(0),
})

const DayPlanSchema = z.object({
  day: z.number().int().min(1).max(7),
  date: z.string(),
  meals: z.array(DailyMealSchema).min(3).max(5),
  workout: DailyWorkoutSchema,
  daily_targets: z.object({
    calories: z.number().min(1000).max(5000),
    protein_g: z.number().min(50).max(500),
    carbs_g: z.number().min(50).max(600),
    fat_g: z.number().min(20).max(200),
    water_ml: z.number().min(1500).max(5000),
  }),
})

export const WeeklyPlanSchema = z.object({
  week_number: z.number().int().min(1),
  weekly_targets: z.object({
    avg_daily_calories: z.number().min(1000).max(5000),
    avg_daily_protein_g: z.number().min(50).max(500),
    workout_days: z.number().int().min(0).max(7),
  }),
  days: z.array(DayPlanSchema).length(7),
  grocery_list: z.array(z.object({
    category: z.string(),
    items: z.array(z.string()),
  })),
  coach_note: z.string().max(1000),
})

export type WeeklyPlanOutput = z.infer<typeof WeeklyPlanSchema>

export const InBodyParseSchema = z.object({
  weight_kg: z.number().nullable(),
  body_fat_pct: z.number().nullable(),
  muscle_mass_kg: z.number().nullable(),
  bmi: z.number().nullable(),
  waist_cm: z.number().nullable(),
  visceral_fat_level: z.number().nullable(),
  basal_metabolic_rate: z.number().nullable(),
  confidence: z.enum(['high', 'medium', 'low']),
  raw_values: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
})

export const FoodPhotoParseSchema = z.object({
  /**
   * Build 38 BUG 4 — dish-first identification. True when the model judged
   * the photo to be one already-composed dish (e.g. a salad, a mixed dish, a
   * bento) rather than several independently-plateable foods. When true,
   * `dish_name` is the whole-dish label to prefer over joining `items[].name`
   * — see parsePhotoApiResponse in food-capture.ts, which is the only place
   * that reads these two fields.
   */
  is_composite_dish: z.boolean().optional(),
  dish_name: z.string().transform(name => readFoodQuantity(name)?.name ?? name).optional(),
  items: z.array(z.object({
    name: z.string(),
    portion: z.string().optional(),
    portion_evidence: z.enum(['visible_count', 'scale_readout', 'serving_label', 'none']).nullish(),
    counted_form: z.enum(['whole', 'complete_cut_set', 'pieces']).nullish(),
    confidence: z.enum(['high', 'medium', 'low']),
  }).transform(item => {
    // Validate portions in the food name too. An explicit portion field takes precedence.
    const embedded = readFoodQuantity(item.name)
    if (embedded) item = { ...item, name: embedded.name, portion: item.portion?.trim() || embedded.token }
    if (!item.portion) return item
    // A total for one list cannot be assigned to its first ingredient. Separate
    // items with their own counts or scale readings are processed independently.
    const mainName = item.name.replace(/[（(][^()（）]*[）)]/gu, '')
    if (/[+＋、]/u.test(mainName)) return { ...item, portion: undefined }
    if (item.portion_evidence === 'scale_readout' || item.portion_evidence === 'serving_label') return item
    const quantity = readFoodQuantity(item.portion)
    const reportedMetric = quantity?.unit === 'g' || quantity?.unit === 'ml'
    const counted = reportedMetric ? readFoodQuantity(item.portion.normalize('NFKC').replace(quantity.token, '')) : quantity
    if (item.portion_evidence !== 'none' && counted && /^(顆|個|粒|塊|支|片|瓶|包|盒)$/.test(counted.unit)) {
      if (/^(顆|個|粒|支)$/u.test(counted.unit)) {
        const cutFood = /切(?:成)?[片塊丁條絲瓣半]|對半|楔形[片塊]/u.test(item.name)
        const explicitWhole = embedded?.unit === counted.unit && embedded.value === counted.value
        // A handful of slices cannot establish the number of original fruits or vegetables.
        // Older responses may explicitly say e.g. "一顆切片蘋果" without counted_form.
        if (item.counted_form === 'pieces' || (cutFood && counted.value >= 1 && !explicitWhole && item.counted_form !== 'complete_cut_set')) {
          return { ...item, portion: undefined }
        }
      }
      return { ...item, portion: counted.token }
    }
    return { ...item, portion: undefined }
  })).max(8),
  meal_summary: z.string().optional(),
  visual_portion_context: z.string().nullish().transform(value => value?.trim().slice(0, 240) || undefined),
})

/**
 * Build 37 — Level 2 AI nutrition fallback (LEVEL 1 trusted-DB match failed).
 * Every field is required and bounded — strict schema validation is the
 * guardrail against free-text AI output ever reaching nutrition math
 * un-checked. `source_type` is a fixed literal so a downstream consumer can
 * never mistake this for verified/official data.
 */
export const AiNutritionEstimateSchema = z.object({
  canonical_name: z.string().min(1).max(60),
  estimated_weight_g: z.number().finite().positive().max(3000),
  calories: z.number().finite().min(0).max(3000),
  protein_g: z.number().finite().min(0).max(300),
  carbs_g: z.number().finite().min(0).max(500),
  fat_g: z.number().finite().min(0).max(300),
  confidence: z.number().finite().min(0).max(1),
  reason: z.string().min(1).max(300),
  source_type: z.literal('ai_estimate'),
})

export type AiNutritionEstimate = z.infer<typeof AiNutritionEstimateSchema>
