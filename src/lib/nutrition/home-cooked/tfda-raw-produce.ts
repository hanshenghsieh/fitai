import dataset from './data/tfda-raw-produce.json'
import ingredientDb from './data/ingredient-db.json'
import type { WholeFoodReference } from './types'

const rawReferences = (ingredientDb as WholeFoodReference[]).filter(food => food.state?.startsWith('生'))
const retainedReferences = new Map<string, string[]>()

// The MOA traceability label lists「茭白筍--履歷筊白筍」. Its food education
// portal identifies 火龍果 as 紅龍果; keep flesh color as part of the identity.
// https://taft.moa.gov.tw/sp-resume-code-9631375-25051202478-1.html
// https://fae.moa.gov.tw/theme_data.php?id=4657&sub_theme=knowledge&theme=topics
const sampleLabels: Record<string, string[]> = {
  E1300101: ['茭白筍', '筊白筍'],
  // MOA product names 171 and 179 distinguish Shimeji and White King Oyster.
  // https://taft.moa.gov.tw/dl-246-154aeca3d01649a187ac213fefdf098c.html#page=6
  G0600101: ['長型雪白菇', '長型白精靈菇', '雪白菇(長)'],
  G1900201: ['雪白菇', '鴻喜菇白變種', '白鴻喜菇'],
  D0700101: ['白肉火龍果', '白肉紅龍果', '紅龍果(白肉)'],
  D0700201: ['紅肉火龍果', '紅肉紅龍果', '紅龍果(紅肉)'],
}

export const tfdaRawProduce: WholeFoodReference[] = dataset.rows.flatMap(sample => {
  const names = sampleLabels[sample.id] ?? [sample.name]
  const name = names[0]!
  const existing = rawReferences.filter(food => food.food_id === sample.id ||
    [food.name_zh, ...food.aliases].some(name => names.includes(name.replace(/（生）$/u, ''))))
  // Keep specifically cited references. An entry explicitly marked "estimate" without
  // a source identifier can be updated from the exact sample, under its original ID.
  const retained = existing.find(food => food.source_url || food.source !== 'USDA FDC / Taiwan FDA / estimate')
  if (retained || existing.length > 1) {
    if (retained) retainedReferences.set(retained.id, [...(retainedReferences.get(retained.id) ?? []), sample.name])
    return []
  }
  const previous = existing[0]
  const { id, description, per100g } = sample
  const aliases = names.flatMap(label => [label, '生' + label])
  const preparation = description.split('前處理描述:')[1].replace(/,?混合均勻打碎$/u, '')
  if (sample.group === '水果類' && /去皮|取果肉/.test(preparation)) {
    aliases.push(name + '果肉', '去皮' + name)
  }
  const variety = id === 'G1900201' ? '（鴻喜菇白變種）' : ''
  const part = preparation ? '，樣品' + preparation.replaceAll(',', '、') : ''
  return [{
    id: previous?.id ?? 'tfda-raw-' + id.toLowerCase(), food_id: id, name_zh: name + '（生）',
    category: 'veg', excel_category: sample.group, state: '生/可食部', aliases,
    calories_per_100: per100g.kcal, protein_g_per_100: per100g.protein,
    carbs_g_per_100: per100g.carbs, fat_g_per_100: per100g.fat,
    fiber_g_per_100: per100g.fiber, sodium_mg_per_100: per100g.sodium,
    exact_name_only: true, default_unit: 'g', source: '台灣食藥署食品營養成分資料集', source_url: dataset.source,
    note: `食藥署 ${id} · ${sample.name}${variety}每 100 克生重可食部${part}。烹調後請使用相應的熟重資料。`,
  }]
})

// These rows already have a specific reference. A typed query can reuse the same
// values as photo correction without labelling them as this TFDA measurement.
export const retainedProduceForText = [...retainedReferences].map(([ref, aliases]) => ({
  ref, aliases, exactSearchOnly: true,
}))

export const cookedLotusSamples: WholeFoodReference[] = dataset.cookedLotus.map(sample => {
  const plain = sample.id === 'B0900201'
  const name = plain ? '去皮浸水熟蓮藕' : '水煮蓮藕切片（含檸檬酸）'
  const { kcal, protein, carbs, fat, fiber, sodium } = sample.per100g
  return {
    id: 'tfda-' + sample.id.toLowerCase(), food_id: sample.id, name_zh: name,
    category: 'veg', excel_category: sample.group, state: '熟/可食部',
    aliases: plain ? [name, '熟蓮藕（去皮浸水）'] : [name, '含檸檬酸水煮蓮藕切片'],
    calories_per_100: kcal, protein_g_per_100: protein, carbs_g_per_100: carbs,
    fat_g_per_100: fat, fiber_g_per_100: fiber, sodium_mg_per_100: sodium,
    default_unit: 'g', exact_name_only: true, source: '台灣食藥署食品營養成分資料集', source_url: dataset.source,
    note: `食藥署 ${sample.id} · ${sample.name}每 100 克成品。樣品${plain ? '去皮、去藕節並浸水' : '成分含蓮藕、檸檬酸等'}。`,
  }
})
