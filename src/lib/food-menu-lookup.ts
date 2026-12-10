import { eatOutMenu, type ConvenienceItem } from '@/lib/convenience-store-menu'
import { normalizeBrandName, normalizeFoodName, isKnownDishCategoryToken } from '@/lib/food-kb/normalize'
import { resolveAliasQuery, expandQueryWithAliases } from '@/lib/nutrition/alias-engine'
import { passesMenuAccessGate } from '@/lib/nutrition/menu-confidence-runtime'
import kbIndex from '../../data/food-kb/menu-lookup-index.json'
import { verifiedProductForQuery } from '@/lib/nutrition/verified-product-lookup'
import { canonicalRestaurantName, restaurantQuery, sameRestaurantServing } from '@/lib/nutrition/restaurant-query'
import { menuNutritionUsable } from '@/lib/nutrition/menu-nutrition-integrity'

export interface MenuLookupHit {
  id: string
  name: string
  store: string
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  sodium_mg?: number | null
  source: 'runtime_menu' | 'food_kb'
  confidence: number
  nutritionSourceType?: 'official' | 'database_estimate'
}

type KbRow = (typeof kbIndex)['items'][number]

const STORE_PREFIX =
  /^(7-11|711|seven\s*eleven|全家|family\s*mart|familymart|萊爾富|hi-?life|ok\s*mart|ok超商|美廉富|摩斯漢堡(?=\s+\S)|摩斯(?=\s+\S))\s*/i

export function parseStorePrefix(query: string): { store?: string; foodName: string } {
  const restaurant = restaurantQuery(query)
  if (restaurant) return restaurant
  const trimmed = query.trim()
  const m = trimmed.match(STORE_PREFIX)
  if (!m) return { foodName: trimmed }
  const store = normalizeBrandName(m[1]!)
  const foodName = trimmed.slice(m[0].length).trim() || trimmed
  return { store, foodName }
}

/**
 * Below this coverage ratio (shorter length / longer length of the two
 * normalized names), a substring-containment match is treated as weak
 * evidence rather than a confident match. Without this guard, a short name
 * that merely happens to be a prefix/substring of an unrelated, much larger
 * dish's name (e.g. "\u96de\u8089\u98ef" inside "\u96de\u8089\u98ef\u5fa1\u98ef\u7cf0" \u2014 a ~180kcal onigiri vs a
 * ~500kcal breakfast-shop rice plate that share no real relationship) scored
 * the same flat 80 as two names that are nearly identical.
 */
const SUBSTRING_COVERAGE_THRESHOLD = 0.8

/**
 * Proportional score for a substring-containment match whose coverage ratio
 * falls below SUBSTRING_COVERAGE_THRESHOLD. Deliberately kept well below the
 * exact/alias tiers (98-100) and the full substring tier (80), and computed
 * directly from length ratio rather than the CJK token-overlap fallback
 * below (which degrades to all-or-nothing for short, single-token queries).
 */
export function substringCoverageScore(shorterLen: number, longerLen: number): number {
  if (longerLen <= 0) return 0
  const ratio = shorterLen / longerLen
  return Math.round(30 + ratio * 40)
}

export function scoreNameMatch(queryNorm: string, itemName: string, store?: string): number {
  return scoreNormalizedName(queryNorm, normalizeFoodName(itemName), officialAliasForQuery(queryNorm, store))
}

function officialAliasForQuery(queryNorm: string, store?: string): string | undefined {
  const aliasHit = resolveAliasQuery(queryNorm, { store })
  return aliasHit ? normalizeFoodName(aliasHit.official_name) : undefined
}

// Only static catalogue names are cached. User queries are never stored here.
const normalizedMenuNames = new Map<string, string>()
function normalizedMenuName(name: string): string {
  const cached = normalizedMenuNames.get(name)
  if (cached != null) return cached
  const normalized = normalizeFoodName(name)
  normalizedMenuNames.set(name, normalized)
  return normalized
}

function scoreNormalizedName(queryNorm: string, nameNorm: string, officialAlias?: string): number {
  if (!queryNorm || !nameNorm || /^(?:(?:NT|售價|價格)?\d+(?:元|圓)|(?:營養標示|熱?量|每份|每)?\d+(?:kg|g|mg|ml|cc|kcal|公克|克|毫升|大卡))$/iu.test(nameNorm)) return 0
  if (officialAlias === nameNorm) return 98
  if (nameNorm === queryNorm) return 100
  if (nameNorm.includes(queryNorm) || queryNorm.includes(nameNorm)) {
    const shorter = Math.min(nameNorm.length, queryNorm.length)
    const longer = Math.max(nameNorm.length, queryNorm.length)
    if (shorter / longer >= SUBSTRING_COVERAGE_THRESHOLD) return 80
    // Short name is only a small fraction of the longer one \u2014 don't grant
    // full substring-match confidence (see SUBSTRING_COVERAGE_THRESHOLD).
    const base = substringCoverageScore(shorter, longer)
    // Exception: the query is a *known dish category* (e.g. "\u98ef\u5718") and a
    // genuine *prefix* of the item name (e.g. "\u98ef\u5718\u6885\u5b50\u7d2b\u8607" \u2014 a flavor
    // variant of the same base dish). This is the mirror case of the bug
    // SUBSTRING_COVERAGE_THRESHOLD itself was built to prevent ("\u96de\u8089\u98ef"
    // matching the unrelated "\u96de\u8089\u98ef\u5fa1\u98ef\u7cf0"): there the *query* "\u96de\u8089\u98ef" is
    // NOT a recognized category on its own, so it correctly stays low. Here
    // the query genuinely names the dish category and the remainder is just
    // a flavor modifier, so a small floor lets it clear the search filters
    // as a Level B "pick a variant" candidate \u2014 never Level A (kept well
    // below 80).
    if (nameNorm.startsWith(queryNorm) && isKnownDishCategoryToken(queryNorm)) {
      return Math.max(base, 58)
    }
    // Build 38 BUG 3 — a short (<=3 char) QUERY contained inside a much
    // longer candidate name (e.g. "火腿" inside "火腿起司蛋凱薩堡") is very
    // likely a bare generic ingredient, not a dish name — the linear
    // coverage formula above still lets some of these clear the 45/50
    // admission thresholds (e.g. ratio 0.4-0.5 already scores 46-50).
    // Excludes two legitimate cases: a recognized dish/category token
    // (isKnownDishCategoryToken, same whitelist as the exception above), and
    // a query that appears as the *suffix* of the candidate name — Chinese
    // dish names conventionally put the head noun last ("總匯三明治" = combo
    // + SANDWICH, "起司漢堡" = cheese + BURGER), so a suffix match means the
    // query is naming the actual dish category (even if not yet whitelisted,
    // e.g. "三明治"), not describing one ingredient among several.
    if (
      nameNorm.includes(queryNorm) &&
      !nameNorm.endsWith(queryNorm) &&
      queryNorm.length <= 3 &&
      !isKnownDishCategoryToken(queryNorm) &&
      shorter / longer < 0.55
    ) {
      return Math.round(20 + (shorter / longer) * 20)
    }
    return base
  }
  const qTokens = [...new Set(queryNorm.match(/[\u4e00-\u9fff]{2,}|[a-z0-9]{2,}/gi) ?? [])]
  if (!qTokens.length) return 0
  // A serving count or a package weight cannot establish a food-name match.
  const matchingTokens = qTokens.filter(token => nameNorm.includes(token))
  if (!matchingTokens.some(token => !/^\d+(?:kg|mg|g|ml|cc|kcal)?$/i.test(token))) return 0
  const hits = matchingTokens.length
  const hitRatio = hits / qTokens.length
  // Build 38 BUG 3 \u2014 a compound/multi-ingredient query (qTokens.length > 1,
  // e.g. a "+"-joined photo label "\u87ba\u65cb\u9eb5\u6c99\u62c9 + \u5c0f\u9ec3\u74dc + \u706b\u817f + \u7f8e\u4e43\u6ecb\u91ac")
  // that only shares a SMALL minority of its tokens with a candidate name
  // is weak evidence, not a dish match: one generic ingredient token
  // ("\u706b\u817f") happening to be a substring of an unrelated branded composite
  // item's name ("\u706b\u817f\u8d77\u53f8\u53ef\u980c") must not score as if the whole query
  // matched. Require genuine majority token coverage before granting the
  // normal fallback score; below that, cap well under every admission
  // threshold in this file (45/50) so the candidate never becomes trusted.
  // A single-token query (qTokens.length === 1, e.g. bare "\u8d77\u53f8\u6f22\u5821" or any
  // undelimited dish name) is unaffected \u2014 it never had multiple tokens to
  // require majority coverage of in the first place.
  if (qTokens.length > 1 && hitRatio < 0.5) {
    return Math.round(20 + hitRatio * 20)
  }
  return Math.round(40 + hitRatio * 35)
}

function rowToHit(
  row: Pick<ConvenienceItem, 'id' | 'name' | 'store' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'> & {
    confidence?: number
    nutrition_trace?: { source_type?: string; source_url?: string; nutrition_conflict_status?: string }
  },
  source: MenuLookupHit['source'],
  confidence: number
): MenuLookupHit {
  return {
    id: row.id,
    name: row.name,
    store: row.store,
    calories: row.calories,
    protein_g: row.protein_g,
    carbs_g: row.carbs_g ?? 0,
    fat_g: row.fat_g ?? 0,
    source,
    confidence,
    nutritionSourceType: row.nutrition_trace?.source_type === 'official' && row.nutrition_trace.source_url &&
      row.nutrition_trace.nutrition_conflict_status !== 'unresolved' ? 'official' : 'database_estimate',
  }
}

/** A restaurant/place listing is not in itself a nutrition source for a serving. */
export function restaurantServingHasReference(item: ConvenienceItem): boolean {
  const trace = (item as ConvenienceItem & { nutrition_trace?: { source_type?: string; nutrition_conflict_status?: string } }).nutrition_trace
  if (trace) return trace.source_type === 'official' && trace.nutrition_conflict_status !== 'unresolved'
  // Legacy restaurant menus recorded their source on named, single-serving orders.
  return item.description === '官方營養參考' && (item.role === 'combo' || /杯|份|顆|個|碗|盒/u.test(item.name))
}

function searchRuntimeMenu(query: string, storeHint?: string, limit = 8): MenuLookupHit[] {
  const restaurant = restaurantQuery(query, storeHint)
  const { store: parsedStore, foodName } = parseStorePrefix(query)
  const store = storeHint ? normalizeBrandName(storeHint) : parsedStore
  const qNorm = normalizeFoodName(foodName)
  const officialAlias = officialAliasForQuery(qNorm, store)

  return eatOutMenu
    .map(item => {
      if (restaurant && (!restaurantServingHasReference(item) || canonicalRestaurantName(item.store) !== restaurant.store || !sameRestaurantServing(restaurant.foodName, item.name))) return null
      let score = scoreNormalizedName(qNorm, normalizedMenuName(item.name), officialAlias)
      if (score === 0) return null
      if (store) {
        const itemStore = normalizeBrandName(item.store)
        if (itemStore === store) score += 15
        else score -= 25
      }
      return { item, score }
    })
    .filter((x): x is { item: ConvenienceItem; score: number } =>
      x !== null && x.score >= 45 && passesMenuAccessGate(x.item, 'search')
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item, score }) =>
      rowToHit(item, 'runtime_menu', Math.min(0.95, score / 100))
    )
}

/**
 * Below this raw name-match score, the evidence that this row is even the
 * right FOOD is too weak for the row's own data-quality confidence
 * (row.confidence) to be allowed to boost it — see rowToHit below. Set to
 * the same score this function's own admission filter already requires
 * (`.filter(x => x.score >= 50)` below, before the row.confidence addend) —
 * i.e. a row must already be admissible on name-match evidence alone
 * before its data-quality score gets to boost it further. Calibrated
 * against two real cases: "711竹筍排骨湯" -> "膳馨綠竹筍排骨湯" (nameScore 55,
 * a legitimate partial match that must still reach high confidence) vs.
 * "地瓜" -> "小菜籃有機地瓜葉" (nameScore 41, a false match that must not).
 */
const RELIABLE_NAME_MATCH_FLOOR = 50

function searchFoodKb(query: string, storeHint?: string, limit = 8): MenuLookupHit[] {
  const restaurant = restaurantQuery(query, storeHint)
  const { store: parsedStore, foodName } = parseStorePrefix(query)
  const store = storeHint ? normalizeBrandName(storeHint) : parsedStore
  const qNorm = normalizeFoodName(foodName)
  const officialAlias = officialAliasForQuery(qNorm, store)

  return (kbIndex.items as KbRow[])
    .map(row => {
      if (!menuNutritionUsable(row)) return null
      if (restaurant && (canonicalRestaurantName(row.store) !== restaurant.store || !sameRestaurantServing(restaurant.foodName, row.name))) return null
      const nameScore = scoreNormalizedName(qNorm, normalizedMenuName(row.name), officialAlias)
      if (nameScore === 0) return null
      let score = nameScore
      if (store) {
        const rowStore = normalizeBrandName(row.store)
        if (rowStore === store) score += 15
        else score -= 20
      }
      score += row.confidence * 10
      return { row, score, nameScore }
    })
    .filter((x): x is { row: KbRow; score: number; nameScore: number } => x !== null && x.score >= 50)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ row, score, nameScore }) =>
      rowToHit(
        {
          id: `kb-${row.id}`,
          name: row.name,
          store: row.store,
          calories: row.calories,
          protein_g: row.protein_g!, // All four nutrients passed menuNutritionUsable above.
          carbs_g: row.carbs_g,
          fat_g: row.fat_g,
        },
        'food_kb',
        // row.confidence (a data-quality score for this row's nutrition
        // numbers) may only boost the final confidence when the *name*
        // match is already reasonably reliable on its own
        // (nameScore >= RELIABLE_NAME_MATCH_FLOOR, e.g. "711竹筍排骨湯" ->
        // "膳馨綠竹筍排骨湯" at nameScore 80) — it must never rescue a weak
        // match into false confidence (e.g. "地瓜" matching the unrelated
        // "小菜籃有機地瓜葉" at nameScore 41, previously reported as 95%
        // confident purely because that row's own data happened to be
        // well-sourced).
        nameScore >= RELIABLE_NAME_MATCH_FLOOR
          ? Math.min(0.98, Math.max(row.confidence, score / 100))
          : Math.min(0.98, score / 100)
      )
    )
}

/** Best verified hit for a free-text label — prefer food-kb over runtime when scores tie. */
export function resolveMenuFromQuery(query: string, storeHint?: string): MenuLookupHit | null {
  const trimmed = query.trim()
  if (!trimmed) return null
  const verified = verifiedProductForQuery(trimmed, storeHint)
  if (verified) return verified

  const kb = searchFoodKb(trimmed, storeHint, 3)
  const runtime = searchRuntimeMenu(trimmed, storeHint, 3)
  const merged = [...kb, ...runtime].sort((a, b) => b.confidence - a.confidence)
  const best = merged[0]
  if (!best || best.confidence < 0.72) return null
  if (merged.length > 1 && merged[1]!.confidence >= best.confidence - 0.05) return null
  return best
}

export function searchFoodMenuExtended(query: string, limit = 8): MenuLookupHit[] {
  const trimmed = query.trim()
  if (!trimmed || limit <= 0) return []
  const verified = verifiedProductForQuery(trimmed)
  if (verified) return [verified]

  const queries = expandQueryWithAliases(trimmed)
  const seen = new Set<string>()
  const out: MenuLookupHit[] = []
  for (const q of queries) {
    for (const hit of [...searchFoodKb(q, undefined, limit), ...searchRuntimeMenu(q, undefined, limit)]) {
      const key = `${hit.store}::${normalizeFoodName(hit.name)}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(hit)
    }
  }
  return out.sort((a, b) => b.confidence - a.confidence).slice(0, limit)
}
