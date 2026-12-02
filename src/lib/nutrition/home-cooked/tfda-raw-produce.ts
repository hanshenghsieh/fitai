import dataset from './data/tfda-raw-produce.json'
import ingredientDb from './data/ingredient-db.json'
import type { WholeFoodReference } from './types'

const rawReferences = (ingredientDb as WholeFoodReference[]).filter(food => food.state?.startsWith('生'))
const retainedReferences = new Map<string, string[]>()

export const tfdaRawProduce: WholeFoodReference[] = dataset.rows.flatMap(sample => {
  const existing = rawReferences.filter(food => food.food_id === sample.id ||
    [food.name_zh, ...food.aliases].some(name => name.replace(/（生）$/u, '') === sample.name))
  // Keep specifically cited references. An entry explicitly marked "estimate" without
  // a source identifier can be updated from the exact sample, under its original ID.
  const retained = existing.find(food => food.source_url || food.source !== 'USDA FDC / Taiwan FDA / estimate')
  if (retained || existing.length > 1) {
    if (retained) retainedReferences.set(retained.id, [...(retainedReferences.get(retained.id) ?? []), sample.name])
    return []
  }
  const previous = existing[0]
  const { name, id, description, per100g } = sample
  const aliases = [name, '生' + name]
  const preparation = description.split('前處理描述:')[1].replace(/,?混合均勻打碎$/u, '')
  if (sample.group === '水果類' && /去皮|取果肉/.test(preparation)) {
    aliases.push(name + '果肉', '去皮' + name)
  }
  const part = preparation ? '，樣品' + preparation.replaceAll(',', '、') : ''
  return [{
    id: previous?.id ?? 'tfda-raw-' + id.toLowerCase(), food_id: id, name_zh: name + '（生）',
    category: 'veg', excel_category: sample.group, state: '生/可食部', aliases,
    calories_per_100: per100g.kcal, protein_g_per_100: per100g.protein,
    carbs_g_per_100: per100g.carbs, fat_g_per_100: per100g.fat,
    fiber_g_per_100: per100g.fiber, sodium_mg_per_100: per100g.sodium,
    exact_name_only: true, default_unit: 'g', source: '台灣食藥署食品營養成分資料集', source_url: dataset.source,
    note: `食藥署 ${id} · ${name}每 100 克生重可食部${part}。烹調後請使用相應的熟重資料。`,
  }]
})

// These rows already have a specific reference. A typed query can reuse the same
// values as photo correction without labelling them as this TFDA measurement.
export const retainedProduceForText = [...retainedReferences].map(([ref, aliases]) => ({
  ref, aliases, exactSearchOnly: true,
}))
