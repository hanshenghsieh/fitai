import { isCornWithCob, kitchenAliases, kitchenFoods } from './kitchen-reference-map'
import { normalizeP0Name } from '../p0-common-foods/normalize'
import ingredientDb from '@/lib/nutrition/home-cooked/data/ingredient-db.json'
import { SYNTHETIC_WHOLE_FOODS, getSyntheticWholeFood } from '@/lib/nutrition/home-cooked/synthetic-foods'
import { cookedLotusSamples, tfdaRawProduce } from './tfda-raw-produce'
import type { WholeFoodReference } from '@/lib/nutrition/home-cooked/types'
import { auditedReferences, auditedFoodChoices } from './tfda-audit-references'

const REGISTRY = new Map<string, WholeFoodReference>(
  [...(ingredientDb as WholeFoodReference[]), ...tfdaRawProduce, ...cookedLotusSamples, ...auditedReferences].map(f => [f.id, f])
)

// Use the same preparation-qualified names in photo correction and typed food lookup.
const kitchenByLabel = new Map<string, WholeFoodReference>()
const exactOnlyReferences = new Set(kitchenFoods.filter(food => food.exactSearchOnly).map(food => food.ref))
for (const food of kitchenFoods) {
  const ref = REGISTRY.get(food.ref)
  if (!ref || food.friedVegetable) continue
  for (const label of kitchenAliases(food, ref.name_zh, ref)) {
    const key = normalizeP0Name(label)
    if (!kitchenByLabel.has(key)) kitchenByLabel.set(key, ref)
  }
  // The unqualified name of common produce describes a raw ingredient by default.
  if (food.p0 && ref.category === 'veg' && ref.state?.startsWith('生')) {
    kitchenByLabel.set(normalizeP0Name(ref.name_zh.split('（')[0]!), ref)
  }
}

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

// Only accept cutting/handling terms that cover the entire description.
export function isPlainProducePreparation(text: string): boolean {
  const tokens = /不含額外油|不加油|不加醬|無調味|無油|無醬|清燙|新鮮|去皮|帶皮|去籽|去芯|去核|水煮|汆燙|川燙|燙熟|煮熟|蒸熟|清蒸|泡發|冷凍|生|熟|燙|蒸|切(?:成)?(?:兩半|二半|小朵|小塊|大塊|細絲|薄片|塊|段|片|丁|條|絲)|小朵|分朵|分瓣|[、，,／/]/gyu
  while (tokens.lastIndex < text.length) {
    if (!tokens.exec(text)) return false
  }
  return true
}

/** Match AI-detected label to IngredientDB row */
export function resolveWholeFoodLabel(rawLabel: string): {
  food: WholeFoodReference | null
  confidence: 'high' | 'medium' | 'low' | 'unmatched'
} {
  if (auditedFoodChoices(rawLabel)) return { food: null, confidence: 'unmatched' }
  if (isCornWithCob(rawLabel)) return { food: null, confidence: 'unmatched' }
  const exact = exactLabel(rawLabel)
  const drink = exact.replace(/[()]/g, '')
  if (/^(?:原味)?豆[漿奶]$/.test(drink)) return { food: null, confidence: 'unmatched' }
  if (/^(?:無糖豆[漿奶]|豆[漿奶]無糖)$/.test(drink)) return { food: getWholeFoodById('so006'), confidence: 'high' }
  if (/^(?:(?:有糖|含糖)豆[漿奶]|豆[漿奶](?:有糖|含糖))$/.test(drink)) return { food: getWholeFoodById('so040'), confidence: 'high' }
  // Keep stated preparation even when stripping parentheses or matching a substring
  // would otherwise turn a dressed, sweetened or breaded dish into a single raw food.
  const seasoned = /糖漬|蜜漬|糖醋|糖浸|糖煮|糖霜|糖衣|加糖|加油|淋(?:橄欖|沙拉|芝麻)油|拌(?:橄欖|沙拉|芝麻)油|油漬|油浸|油炒|油炸|乾煸|干煸|淋油|拌油|淋醬|拌醬|醬拌|裹粉|奶油炒|[（(][^()]*?(?:含糖|有糖|醬|沙拉油|橄欖油|奶油)/u
  const qualifiers = [...exact.matchAll(/\(([^()]*)\)/gu)].map(match => match[1]!)
  const unknownQualifier = qualifiers.some(value =>
    value.includes('帶皮') || (!isPlainProducePreparation(value) && !/^(?:生|熟|乾)重$/.test(value)))
  const hydratedDryFood = /乾|干/.test(exact) && /泡發|煮熟|燙熟|水煮|熟重/.test(exact)
  if (unknownQualifier || hydratedDryFood || seasoned.test(exact.replace(/不加油|無油|不加糖|無糖/g, ''))) {
    const base = exact.replace(/\([^()]*\)/g, '')
    const known = [...REGISTRY.values(), ...Object.values(SYNTHETIC_WHOLE_FOODS)].find(food => {
      const names = [food.name_zh, ...food.aliases].map(exactLabel)
      // A parenthetical can also be an exact synonym of the same food, e.g. 溏心蛋（半熟水煮蛋）.
      return names.includes(exact) || (qualifiers.length > 0 && names.includes(base) && qualifiers.every(q => names.includes(q)))
    })
    return { food: known ?? null, confidence: known ? 'high' : 'unmatched' }
  }
  const statePrefix = exact.match(/^(泡發|冷凍)(.+)$/u)
  if (statePrefix) {
    const reference = [...REGISTRY.values()].find(food => {
      const name = exactLabel(food.name_zh)
      return name === exact || name === statePrefix[2] + '(' + statePrefix[1] + ')'
    })
    return { food: reference ?? null, confidence: reference ? 'high' : 'unmatched' }
  }
  const form = packagedFoodForm(exact)
  if (/(帶殼|含殼|連殼)/.test(exact) && /蛤[蜊蠣]|文蛤|蜆/.test(exact)) {
    return { food: null, confidence: 'unmatched' }
  }
  const rawWeight = /生重|生肉|生魚片|^生(?=[鮭雞豬牛魚])|[（(]生(?:重|去皮|帶皮)?[）)]/.test(exact)
  const cookedWeight = /熟重|^熟(?=[白糙鮭雞豬牛魚])|[（(]熟(?:重|去皮|帶皮)?[）)]/.test(exact)
  const label = rawLabel.replace(/(?:生重|熟重)/g, '').replace(/^[熟生](?=[白糙鮭雞豬牛魚])/, '')
  const norm = normLabel(label)
  // Unlike the fuzzy fallback, do not strip unknown parentheticals or assembly words from a dish.
  const kitchen = kitchenByLabel.get(normalizeP0Name(rawLabel))
  if (kitchen && !form && (!/[（(]/.test(rawLabel) || /[（(](?:生|熟|乾|水煮|清蒸|蒸|烤|生去皮|熟去皮|生帶皮|熟帶皮|水煮去皮)(?:重)?[)）]/.test(rawLabel))) {
    return { food: kitchen, confidence: 'high' }
  }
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

  // A verified preparation must not leak into a different ingredient or cooking state.
  const fuzzyEligible = eligible.filter(food => !exactOnlyReferences.has(food.id))
  for (const food of fuzzyEligible) {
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
  for (const food of fuzzyEligible) {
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
