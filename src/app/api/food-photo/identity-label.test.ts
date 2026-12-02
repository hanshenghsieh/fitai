import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { NextRequest } from 'next/server'
import { normalizeFoodPhotoResponse, normalizePhotoIdentityLabel } from './identity-label'
import { parsePhotoApiResponse } from '@/lib/food-capture'

const observedLabel = '拌醬切絲蔬菜沙拉（配料未確認）'
const reviewLabel = '拌醬切絲蔬菜沙拉（種類待確認）'

test('only an explicit identity note in the food name is standardized', () => {
  for (const note of ['（配料未確認）', '( 主食材尚未確認 )', '（種類不明）', ' (主體身份：待確認)', '【身份未確認】', '[配料待確認]',
    '，食材種類無法辨認', ' 主要原料需確認', '（無法確認種類）', '(ingredients not confirmed)']) {
    assert.equal(normalizePhotoIdentityLabel('切絲食材' + note), '切絲食材（種類待確認）', note)
  }
  for (const label of ['無糖豆漿', '白飯（米種待確認）', '水煮蛋（份量未確認）',
    '生菜沙拉（醬料種類不明）', '綜合沙拉（可另加配料）', '蒸地瓜（已確認）']) {
    assert.equal(normalizePhotoIdentityLabel(label), label)
  }
  const known = { items: [{ name: '水煮蛋', confidence: 'high' as const }],
    visual_portion_context: '旁邊可另加的醬料配料未確認。' }
  const parsed = parsePhotoApiResponse({ data: normalizeFoodPhotoResponse(known) })
  assert.equal(parsed.name, '水煮蛋')
  assert.equal(parsed.confidence, 'high')
  assert.equal(parsed.visual_portion_context, known.visual_portion_context)

  const composite = normalizeFoodPhotoResponse({ is_composite_dish: true, dish_name: '切絲餐點', visual_portion_context: undefined,
    items: [{ name: '切絲配料(身份未確認)', confidence: 'low' }, { name: '配菜（配料待確認）', confidence: 'medium' }] })
  assert.equal(parsePhotoApiResponse({ data: composite }).name, '切絲餐點（種類待確認）')
})

test('the observed production label reaches review through both API routes without any nutrition estimate', async t => {
  const data = { dish_name: observedLabel, is_composite_dish: true,
    items: [{ name: observedLabel, confidence: 'medium' }] }
  const estimate = mock.fn(async () => { throw new Error('unresolved identity must bypass estimation') })
  t.mock.module('@/lib/api/auth', { namedExports: { requireApiUser: async () => ({ ok: true, user: { id: 'test' } }) } })
  t.mock.module('@/lib/claude/client', { namedExports: { parseFoodImage: async () => ({ data }) } })
  t.mock.module('@/lib/nutrition/ai-nutrition-fallback', { namedExports: { runAiNutritionFallback: estimate, aiEstimateToCandidate: () => null } })
  const priorKey = process.env.ANTHROPIC_API_KEY
  process.env.ANTHROPIC_API_KEY = 'test-fixture'
  t.after(() => {
    if (priorKey === undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY = priorKey
  })
  const { POST: recognize } = await import('./route')
  const { POST: match } = await import('./match/route')
  const post = (path: string, body: object) => new NextRequest('https://example.invalid/api/food-photo' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const recognition = await recognize(post('', { imageBase64: '/9j/2Q==', mimeType: 'image/jpeg' }))
  assert.equal(recognition.status, 200)
  const recognized = await recognition.json()
  assert.equal(recognized.data.dish_name, reviewLabel)
  assert.deepEqual(recognized.data.items, [{ name: reviewLabel, confidence: 'low' }])
  for (const label of [observedLabel, parsePhotoApiResponse(recognized).name]) {
    const response = await match(post('/match', { label }))
    assert.equal(response.status, 200)
    const { photo_v2: result } = await response.json()
    assert.equal(result.detected_label, reviewLabel)
    assert.equal(result.outcome.action, 'create_unknown')
    assert.equal(result.outcome.unknown_record.macros.calories, null)
    assert.deepEqual(result.outcome.candidates, [])
  }
  const control = await match(post('/match', { label: '水煮蛋', visual_portion_context: '可選醬料的種類不明。' }))
  assert.equal(control.status, 200)
  const { photo_v2: clear } = await control.json()
  assert.notEqual(clear.outcome.action, 'create_unknown')
  // Labels observed from three independent weighed photos, with no claimed image portion.
  for (const [label, id, kcal] of [
    ['鳳梨（去皮切塊）', 'wholefood-fr007', 50],
    ['熟白花椰菜', 'wholefood-vg002', 23],
    ['四季豆（燙熟切段）', 'wholefood-so034', 35],
  ] as const) {
    const response = await match(post('/match', { label }))
    assert.equal(response.status, 200)
    const { photo_v2: result } = await response.json()
    assert.equal(result.outcome.action, 'pick_candidate', label)
    assert.equal(result.outcome.official_record.id, id, label)
    assert.equal(result.outcome.official_record.macros.calories, kcal, label)
  }
  assert.equal(estimate.mock.callCount(), 0)
})
