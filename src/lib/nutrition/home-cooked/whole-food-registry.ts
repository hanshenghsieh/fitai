import ingredientDb from '@/lib/nutrition/home-cooked/data/ingredient-db.json'
import { SYNTHETIC_WHOLE_FOODS, getSyntheticWholeFood } from '@/lib/nutrition/home-cooked/synthetic-foods'
import type { WholeFoodReference } from '@/lib/nutrition/home-cooked/types'

const REGISTRY = new Map<string, WholeFoodReference>(
  (ingredientDb as WholeFoodReference[]).map(f => [f.id, f])
)

export function listWholeFoods(): WholeFoodReference[] {
  return [...REGISTRY.values()]
}

export function getWholeFoodById(id: string): WholeFoodReference | null {
  const synthetic = getSyntheticWholeFood(id)
  if (synthetic) return synthetic
  const key = id.toLowerCase()
  return REGISTRY.get(key) ?? REGISTRY.get(id) ?? null
}

function normLabel(label: string): string {
  return label
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()
}

// Prepared products cannot inherit the nutrition of a single ingredient in their name.
export function packagedFoodForm(label: string): string | undefined {
  return label.match(/蛋白粉|乳清|高蛋白飲|巧克力|水餃|鍋貼|布丁|便當|冰淇淋|冰棒|餅乾|三明治|果汁|奶昔|奶茶|奶酥|果醬|汁$/)?.[0]
}

function exactLabel(label: string): string {
  return label.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
}

/** Match AI-detected label to IngredientDB row */
export function resolveWholeFoodLabel(rawLabel: string): {
  food: WholeFoodReference | null
  confidence: 'high' | 'medium' | 'low' | 'unmatched'
} {
  const exact = exactLabel(rawLabel)
  const form = packagedFoodForm(exact)
  const rawWeight = /生重|生肉|生魚片|^生(?=[鮭雞豬牛魚])|[（(]生(?:重|去皮|帶皮)?[）)]/.test(exact)
  const cookedWeight = /熟重|^熟(?=[白糙鮭雞豬牛魚])|[（(]熟(?:重|去皮|帶皮)?[）)]/.test(exact)
  const label = rawLabel.replace(/(?:生重|熟重)/g, '').replace(/^[熟生](?=[白糙鮭雞豬牛魚])/, '')
  const norm = normLabel(label)
  if (!norm) return { food: null, confidence: 'unmatched' }

  for (const food of Object.values(SYNTHETIC_WHOLE_FOODS)) {
    if (normLabel(food.name_zh) === norm) return { food, confidence: 'medium' }
    for (const alias of food.aliases) {
      if (normLabel(alias) === norm) return { food, confidence: 'medium' }
    }
  }

  const eligible = [...REGISTRY.values()].filter(food =>
    (!rawWeight || food.state?.startsWith('生')) && (!cookedWeight || food.state?.startsWith('熟'))
  )
  for (const food of eligible) {
    if ([food.name_zh, ...food.aliases].some(alias => exactLabel(alias) === exact)) {
      return { food, confidence: 'high' }
    }
  }

  for (const food of eligible) {
    if (normLabel(food.name_zh) === norm) {
      return { food, confidence: 'high' }
    }
    for (const alias of food.aliases) {
      if (normLabel(alias) === norm) {
        return { food, confidence: 'high' }
      }
    }
  }

  if (form) return { food: null, confidence: 'unmatched' }
  let best: WholeFoodReference | null = null
  let bestLen = 0
  for (const food of eligible) {
    const candidates = [food.name_zh, ...food.aliases]
    for (const c of candidates) {
      const n = normLabel(c)
      if (n.length < 2) continue
      if (norm.includes(n) && n.length > bestLen) {
        best = food
        bestLen = n.length
      }
      if (n.includes(norm) && norm.length > bestLen) {
        best = food
        bestLen = norm.length
      }
    }
  }

  if (best) {
    return { food: best, confidence: bestLen >= 3 ? 'medium' : 'low' }
  }

  return { food: null, confidence: 'unmatched' }
}
