/**
 * Build 38 BUG 4 — dish-first vision identification regression tests.
 * A photo of a composite dish (potato/cucumber salad) was decomposed by the
 * vision prompt into unrelated per-ingredient guesses (potato chips / lime /
 * seasoning powder). These tests lock the *systemic* prompt rule and schema
 * shape — never assert on any specific food name from that incident.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { FoodPhotoParseSchema } from '@/lib/claude/schemas'
import { parsePhotoApiResponse } from '@/lib/food-capture'

const CLIENT_SOURCE = readFileSync(
  path.join(process.cwd(), 'src/lib/claude/client.ts'),
  'utf8'
)

describe('Build 38 BUG 4 — CASE 1: dish-first vision prompt', () => {
  it('prompt instructs dish-first identification before ingredient decomposition', () => {
    // Generic rule keywords only — must not assert any specific food name.
    assert.match(CLIENT_SOURCE, /已經組合完成的料理/)
    assert.match(CLIENT_SOURCE, /不要.{0,60}拆成多個獨立食物/)
    assert.match(CLIENT_SOURCE, /is_composite_dish/)
    assert.match(CLIENT_SOURCE, /dish_name/)
  })

  it('prompt still forbids the model from estimating/outputting nutrition numbers', () => {
    assert.match(CLIENT_SOURCE, /不得估算或輸出任何營養數值/)
  })

  it('prompt does not hardcode any specific food name from the incident', () => {
    for (const banned of ['馬鈴薯沙拉', '洋芋片', '小黃瓜', '萊姆', '青檸']) {
      assert.equal(CLIENT_SOURCE.includes(banned), false, `prompt must not hardcode "${banned}"`)
    }
  })
})

describe('photographed ingredients and uncertain food identities', () => {
  it('requires serving evidence before counting food beside a finished dish', () => {
    assert.match(CLIENT_SOURCE, /只列已盛裝的成品/)
    assert.match(CLIENT_SOURCE, /不把旁物列入 items/)
    assert.match(CLIENT_SOURCE, /不由旁物推論已加進成品的食材或用量/)
  })

  it('retains a question about an unlabelled drink or visually similar cut food', () => {
    assert.match(CLIENT_SOURCE, /名稱以「（種類待確認）」結尾，該項 confidence 填 low/)
    assert.match(CLIENT_SOURCE, /脂肪比例、甜度和配方均須有各自的標示/)
    assert.match(CLIENT_SOURCE, /杯、碗的容量未知時，portion 留空/)
    assert.match(CLIENT_SOURCE, /殘留表皮、切面紋理或可對應的標示/)

    for (const [name, observation] of [
      ['乳白色飲品（種類待確認）', '杯中飲品基底不明，旁邊整顆水果是否食用待確認。'],
      ['根莖切塊（種類待確認）', '數塊去皮根莖，品種待確認。'],
      ['拌醬切絲食材（種類待確認）', '淺色切絲的主材料待確認。'],
    ]) {
      const data = FoodPhotoParseSchema.parse({
        items: [{ name, confidence: 'low' }],
        visual_portion_context: observation,
      })
      const result = parsePhotoApiResponse({ data })
      assert.equal(result.name, name)
      assert.equal(result.confidence, 'low')
      assert.equal(result.visual_portion_context, observation)
    }
  })
})

describe('Build 38 BUG 4 — CASE 2: schema still supports genuinely independent multi-item photos', () => {
  it('accepts a composite-dish response (is_composite_dish + dish_name, single logical item)', () => {
    const parsed = FoodPhotoParseSchema.parse({
      is_composite_dish: true,
      dish_name: '任意整道料理名稱',
      items: [{ name: '任意整道料理名稱', confidence: 'high' }],
      meal_summary: '一份任意料理',
    })
    assert.equal(parsed.is_composite_dish, true)
    assert.equal(parsed.dish_name, '任意整道料理名稱')
  })

  it('accepts a genuinely-independent multi-item response (is_composite_dish false, several items)', () => {
    const parsed = FoodPhotoParseSchema.parse({
      is_composite_dish: false,
      items: [
        { name: '獨立食物甲', confidence: 'high' },
        { name: '獨立食物乙', confidence: 'medium' },
        { name: '獨立食物丙', confidence: 'high' },
      ],
      meal_summary: '三樣分開擺放的食物',
    })
    assert.equal(parsed.is_composite_dish, false)
    assert.equal(parsed.items.length, 3)
  })

  it('dish_name/is_composite_dish are optional — old-shape responses (pre-FIX1) still validate', () => {
    const parsed = FoodPhotoParseSchema.parse({
      items: [{ name: '任意食物', confidence: 'medium' }],
    })
    assert.equal(parsed.is_composite_dish, undefined)
    assert.equal(parsed.dish_name, undefined)
  })
})

it('accepts a no-food response and bounds optional observations without discarding a valid dish', () => {
  assert.deepEqual(FoodPhotoParseSchema.parse({ items: [] }).items, [])
  const parsed = FoodPhotoParseSchema.parse({
    items: [{ name: '蔬菜', confidence: 'high' }], visual_portion_context: '菜'.repeat(300),
  })
  assert.equal(parsed.visual_portion_context?.length, 240)
})

it('only transfers model-reported grams or volume to a meal if a corresponding value was visible', () => {
  for (const [portion, evidence, expected] of [
    ['180g', 'none', undefined], ['180公克', 'visible_count', undefined], ['約半公斤', undefined, undefined],
    ['半碗', 'visible_count', undefined], ['1杯', 'none', undefined], ['2顆（約120g）', 'visible_count', '2顆'],
    ['250ml', undefined, undefined], ['47 克', 'scale_readout', '47 克'],
    ['240ml', 'serving_label', '240ml'], ['兩顆', 'visible_count', '兩顆'],
  ] as const) {
    const response = FoodPhotoParseSchema.parse({ items: [{ name: '食物', portion, portion_evidence: evidence, confidence: 'high' }] })
    assert.equal(response.items[0]?.portion, expected)
  }
})

it('also checks weight embedded in a recognized item or dish name', () => {
  const item = { name: '鳳梨（180g）', confidence: 'high' }
  for (const [evidence, expectedLabel] of [['none', '鳳梨'], ['scale_readout', '180g鳳梨']] as const) {
    const data = FoodPhotoParseSchema.parse({ is_composite_dish: true, dish_name: item.name,
      items: [{ ...item, portion_evidence: evidence }] })
    assert.equal(parsePhotoApiResponse({ data }).name, expectedLabel)
  }
})

it('carries only the supported portion into the food name used for matching', () => {
  for (const [name, portion, evidence, expected] of [
    ['5顆水煮蛋', '1顆', 'visible_count', '1顆水煮蛋'],
    ['3碗白飯', undefined, 'none', '白飯'],
    ['豆漿（兩杯）', undefined, 'visible_count', '豆漿'],
    ['1片起司披薩', '35g', 'scale_readout', '35g起司披薩'],
    ['葡萄10顆', undefined, 'visible_count', '10顆葡萄'],
    ['奇異果（切半，1顆）', '', 'visible_count', '1顆奇異果(切半)'],
    ['草莓（1盒、切片）', undefined, 'none', '草莓(切片)'],
    ['水煮蛋5顆', undefined, 'none', '水煮蛋'],
    ['三杯雞', undefined, 'none', '三杯雞'],
    ['三杯魷魚', undefined, 'none', '三杯魷魚'],
    ['三杯蛤蜊飯', undefined, 'none', '三杯蛤蜊飯'],
    ['九份芋圓', undefined, 'none', '九份芋圓'],
    ['雞肉＋白飯（150g）', undefined, 'scale_readout', '雞肉+白飯'],
    ['2顆水煮蛋＋1顆蘋果', undefined, 'visible_count', '水煮蛋+蘋果'],
    ['雞肉＋白飯', '200g', 'scale_readout', '雞肉＋白飯'],
    ['沙拉（含番茄、雞肉）', '150g', 'scale_readout', '150g沙拉（含番茄、雞肉）'],
  ] as const) {
    const item = { name, portion, portion_evidence: evidence, confidence: 'high' }
    for (const composite of [true, false]) {
      const data = FoodPhotoParseSchema.parse({ is_composite_dish: composite,
        dish_name: composite ? name : undefined, items: [item] })
      assert.equal(parsePhotoApiResponse({ data }).name, expected, String([name, portion, evidence, composite]))
    }
  }
})

it('keeps a visible slice count distinct from the number of original whole foods', () => {
  for (const [name, portion, form, evidence, expected] of [
    ['酪梨', '1顆', 'pieces', 'visible_count', '酪梨'],
    ['胡蘿蔔切塊', '1支', undefined, 'visible_count', '胡蘿蔔切塊'],
    ['蘋果切片', '1顆', 'whole', 'visible_count', '蘋果切片'],
    ['切片蘋果', '2片', 'pieces', 'visible_count', '2片切片蘋果'],
    ['切塊鳳梨', '3塊', 'pieces', 'visible_count', '3塊切塊鳳梨'],
    ['蘋果切片', '1顆', 'complete_cut_set', 'visible_count', '1顆蘋果切片'],
    ['一顆切片蘋果', undefined, undefined, 'visible_count', '1顆切片蘋果'],
    ['一顆切片蘋果', '3顆', undefined, 'visible_count', '切片蘋果'],
    ['一顆切片蘋果', undefined, 'pieces', 'visible_count', '切片蘋果'],
    ['水煮蛋（切半）', '半顆', undefined, 'visible_count', '0.5顆水煮蛋（切半）'],
    ['蘋果', '2顆', 'whole', 'visible_count', '2顆蘋果'],
    ['帶皮酪梨切片', '32g', 'pieces', 'scale_readout', '32g帶皮酪梨切片'],
  ] as const) {
    const item = { name, portion, counted_form: form, portion_evidence: evidence, confidence: 'high' }
    const data = FoodPhotoParseSchema.parse({ items: [item] })
    assert.equal(parsePhotoApiResponse({ data }).name, expected, JSON.stringify(item))
  }

  const mixed = FoodPhotoParseSchema.parse({ items: [
    { name: '切塊芭樂', portion: '1顆', counted_form: 'pieces', portion_evidence: 'visible_count', confidence: 'high' },
    { name: '水煮蛋', portion: '1顆', counted_form: 'whole', portion_evidence: 'visible_count', confidence: 'high' },
  ] })
  assert.equal(parsePhotoApiResponse({ data: mixed }).name, '切塊芭樂 + 1顆水煮蛋')
})
