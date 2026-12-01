import { readFileSync } from 'node:fs'

const ledger = JSON.parse(readFileSync(new URL('./sources/official-ref.json', import.meta.url), 'utf8'))
const reviewed = new Map()
for (const row of ledger) {
  if (!row.verified_at || !row.serving_size || !row.source_url) continue
  // Search aliases may omit sizes. Only explicit same-serving names inherit the nutrition label.
  for (const name of [row.name, ...(row.same_serving_names ?? [])]) {
    reviewed.set(row.store + '::' + name, row)
  }
}

/** Exact brand and portion names only. Synthetic sizes, sides, and combos keep their own data. */
export function applyReviewedMenu(items) {
  for (const item of items) {
    const row = reviewed.get(item.store + '::' + item.name)
    if (!row) continue
    const { calories, protein_g, carbs_g, fat_g } = row.nutrition
    Object.assign(item, { calories, protein_g, carbs_g, fat_g })
    item.description = '台灣' + row.store + ' · ' + row.name + ' · 官方單點營養標示'
    item.nutrition_trace = {
      source_type: 'official',
      source_name: '台灣' + row.store + ' 單份商品營養標示',
      source_url: row.source_url,
      verified_at: row.verified_at,
      verification_count: 1,
      confidence: 'A',
      last_reviewed: row.verified_at,
      nutrition_conflict_status: 'none',
    }
  }
}
