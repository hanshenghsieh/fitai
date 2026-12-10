import data from './data/tfda-audit-references.json'
import type { WholeFoodReference } from './types'

/** Exact samples reviewed after the December 2026 external-corpus audit. */
export const auditedReferences: WholeFoodReference[] = data.rows.map(row => {
  const p = row.sample.per100g
  return {
    id: row.id, food_id: row.sample_id, name_zh: row.name, aliases: row.aliases,
    category: row.category as WholeFoodReference['category'], state: row.state + '/可食部',
    calories_per_100: p.calories, protein_g_per_100: p.protein_g,
    carbs_g_per_100: p.carbs_g, fat_g_per_100: p.fat_g,
    sodium_mg_per_100: p.sodium_mg, fiber_g_per_100: 'fiber_g' in p ? p.fiber_g : undefined,
    default_unit: 'g', exact_name_only: true, reference_serving_g: row.reference_serving_g,
    source: 'TFDA ' + row.sample_id + ' ' + row.sample.name,
    source_url: data.source,
    note: `食藥署 ${row.sample_id} · ${row.name}，每100克可食部。${row.sample.description}。這是特定樣本；品牌、配方或製法不同時，請依包裝或實際配方記錄。`,
  }
})

export const auditedKitchenFoods = data.rows.map(row => ({
  ref: row.id, p0: row.p0 ?? undefined, replacesSearchId: row.replacesSearchId ?? undefined,
  exactSearchOnly: true, includeReferenceAliases: true, aliases: row.aliases,
  photoPreparation: row.state === '生' ? 'raw' as const : 'prepared' as const,
}))

const key = (s: string) => s.normalize('NFKC').replace(/\s+/gu, '').toLowerCase()
export const auditedIncompleteSeedIds = data.incomplete.map(row => `bb_p0_${String(row.p0).padStart(4, '0')}`)

/** Do not silently turn a preparation-free dish into a particular raw/cooked sample. */
export function auditedFoodChoices(name: string) {
  if (data.incomplete.some(row => row.aliases.some(label => key(label) === key(name)))) return {
    choices: [] as string[], ids: [] as string[],
    hint: `「${name}」的參考樣本缺少部分營養欄位，不能把缺值當成零。請依產品包裝輸入熱量與三大營養素，再填實際食用量。`,
  }
  const rows = data.rows.filter(row => row.clarifyNames.some(label => key(label) === key(name)))
  if (!rows.length) return undefined
  if (key(name) === '肉圓') rows.push(data.rows.find(row => row.sample_id === 'R0700201')!)
  return {
    choices: rows.map(row => row.name), ids: rows.map(row => row.id),
    hint: `請確認「${name}」的製法與秤重狀態。可選${rows.map(row => `「${row.name}」`).join('或')}並填可食克數；其他做法請依包裝標示或實際配方記錄，用油、醬料另計。`,
  }
}
