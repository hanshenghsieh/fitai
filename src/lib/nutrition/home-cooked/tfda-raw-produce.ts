import dataset from './data/tfda-raw-produce.json'
import ingredientDb from './data/ingredient-db.json'
import type { WholeFoodReference } from './types'

const existingNames = new Set<string>()
const existingSampleIds = new Set<string>()
for (const reference of ingredientDb) {
  if (!reference.state?.startsWith('生')) continue
  existingSampleIds.add(reference.food_id)
  for (const name of [reference.name_zh, ...reference.aliases]) {
    existingNames.add(name.replace(/（生）$/u, ''))
  }
}

export const tfdaRawProduce: WholeFoodReference[] = dataset.rows
  .filter(sample => !existingSampleIds.has(sample.id) && !existingNames.has(sample.name))
  .map(sample => {
    const { name, id, description, per100g } = sample
    const aliases = [name, '生' + name]
    const preparation = description.split('前處理描述:')[1].replace(/,?混合均勻打碎$/u, '')
    if (sample.group === '水果類' && /去皮|取果肉/.test(preparation)) {
      aliases.push(name + '果肉', '去皮' + name)
    }
    const part = preparation ? '，樣品' + preparation.replaceAll(',', '、') : ''
    return {
      id: 'tfda-raw-' + id.toLowerCase(), food_id: id, name_zh: name + '（生）',
      category: 'veg', excel_category: sample.group, state: '生/可食部', aliases,
      calories_per_100: per100g.kcal, protein_g_per_100: per100g.protein,
      carbs_g_per_100: per100g.carbs, fat_g_per_100: per100g.fat,
      fiber_g_per_100: per100g.fiber, sodium_mg_per_100: per100g.sodium,
      exact_name_only: true, default_unit: 'g', source: '台灣食藥署食品營養成分資料集', source_url: dataset.source,
      note: `食藥署 ${id} · ${name}每 100 克生重可食部${part}。烹調後請使用相應的熟重資料。`,
    }
  })
