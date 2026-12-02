import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { NextRequest } from 'next/server'
import { normalizeFoodPhotoResponse, normalizePhotoIdentityLabel } from './identity-label'
import { photoIdentityNeedsReview } from '@/lib/nutrition/photo-identity'
import { previewPhotoIngredients } from '@/lib/nutrition/photo-ingredient-correction'
import { photoAccuracyStateFromV2, updatePhotoAccuracyState, buildPhotoLogCommitFromAccuracy } from '@/lib/nutrition/photo-log-accuracy'
import { applyReviewedPhotoProduct, createPhotoV2State, finalizePhotoV2ToFoodLogPayload } from '@/lib/nutrition/search-v2/photo-pipeline'
import { wholeFoodSearchCandidates } from '@/lib/nutrition/search-v2/whole-food-candidates'
import { verifiedProductForQuery } from '@/lib/nutrition/verified-product-lookup'
import { parsePhotoApiResponse } from '@/lib/food-capture'
import { searchPublicFoods } from '@/lib/public-food-search'
import { auditedKitchenPhotoOutcome } from '@/lib/nutrition/search-v2/photo-kitchen-reference'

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
  for (const observed of ['熟青蔥段（或韭菜段）', '熟青蔥段（或細青蔬莖段，種類待確認）', '韭菜或青蔥', '青蔥段（也可能是韭菜莖）', 'green onion or chives']) {
    data.dish_name = observed
    data.items[0]!.name = observed
    const recognition = await recognize(post('', { imageBase64: '/9j/2Q==', mimeType: 'image/jpeg' }))
    const recognized = await recognition.json()
    assert.equal(recognized.data.items[0].confidence, 'low', observed)
    const parsed = parsePhotoApiResponse(recognized)
    for (const label of [observed, parsed.name]) {
      const response = await match(post('/match', { label, recognition_confidence: 'high' }))
      const { photo_v2: snapshot } = await response.json()
      assert.equal(snapshot.outcome.action, 'create_unknown', label)
      assert.deepEqual(snapshot.outcome.candidates, [])
      const draft = photoAccuracyStateFromV2(snapshot)
      assert.equal(draft.show_macros, false)
      assert.equal(draft.requires_portion_choice, false)
      const confirmed = updatePhotoAccuracyState(draft, { portion_size: 'measured', consumed_weight_g: '34', user_confirmed: true })
      assert.equal(buildPhotoLogCommitFromAccuracy(confirmed, { id: 'photo-only' }).payload?.calories, null)
    }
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
  // Weighed photo y20 is plain white rice; yy10 is cottage cheese with the same model label.
  for (const label of ['白飯', '白米飯', '熟白飯', '白飯（熟）', '白米飯（熟）']) {
    const response = await match(post('/match', { label, recognition_confidence: 'high' }))
    const { photo_v2: snapshot } = await response.json()
    assert.equal(snapshot.outcome.action, 'pick_candidate', label)
    assert.equal(snapshot.outcome.official_record, undefined, label)
    const rice = snapshot.outcome.candidates[0]
    assert.equal(rice.id, 'wholefood-st001', label)
    assert.equal(rice.portion_basis, 'reference')
    const review = photoAccuracyStateFromV2(snapshot)
    assert.equal(review.show_candidate_picker, true)
    assert.equal(review.show_macros, false)
    const sizeAlone = updatePhotoAccuracyState(review, { portion_size: 'measured', consumed_weight_g: '54', user_confirmed: true })
    assert.equal(sizeAlone.ready_for_food_log, false)
    const identified = updatePhotoAccuracyState(review, { selected_candidate_id: rice.id, user_confirmed: true })
    assert.equal(identified.ready_for_food_log, false)
    for (const [grams, kcal] of [[54, 70], [137, 178]]) {
      const weighed = updatePhotoAccuracyState(identified, { portion_size: 'measured', consumed_weight_g: String(grams), user_confirmed: true })
      const confirmed = updatePhotoAccuracyState(weighed, { user_confirmed: true })
      assert.equal(buildPhotoLogCommitFromAccuracy(confirmed, { id: 'y20' }).payload?.calories, kcal)
    }
  }
  assert.equal(estimate.mock.callCount(), 0)
})


test('old estimated snapshots and newly ambiguous fallback names remain photo-only after a weight is provided', () => {
  const guessed = '熟青蔥段（或韭菜段）'
  for (const [detected, matched] of [[guessed, '青蔥'], ['切段青蔬', guessed]]) {
    const state = createPhotoV2State(detected!)
    const [candidate] = wholeFoodSearchCandidates('青蔥')
    assert.ok(candidate)
    const record = { ...candidate, name: matched!, nutrition_status: 'estimated' as const, estimate_provenance: 'ai_estimate' as const }
    const previous = { ...state, selected_candidate_id: record.id, user_confirmed: true,
      answers: { portion_size: 'measured', consumed_weight_g: '34' },
      outcome: { query: detected!, action: 'create_official' as const, level: 'C' as const,
        explanation: '', official_record: record, candidates: [record] } }
    const restored = photoAccuracyStateFromV2(previous)
    assert.equal(restored.v2.outcome.action, 'create_unknown')
    assert.equal(restored.show_macros, false)
    assert.equal(finalizePhotoV2ToFoodLogPayload(previous, { id: 'old-snapshot' })?.calories, null)
    const selected = verifiedProductForQuery('摩斯熱狗堡')!
    assert.equal(finalizePhotoV2ToFoodLogPayload(applyReviewedPhotoProduct(previous, selected), { id: 'reviewed' })?.calories, 278.4)
  }
})

test('correction needs a single identity for each eaten ingredient', () => {
  for (const ambiguous of ['青蔥或韭菜 34g', '細青蔬莖段，種類待確認', '洋蔥（品項待確認）']) {
    assert.ok('hint' in previewPhotoIngredients(ambiguous, 34))
  }
  for (const generic of ['豆腐', '142g 豆腐塊', '豆腐（切塊）100克']) {
    assert.equal(photoIdentityNeedsReview(generic), true, generic)
    assert.equal(createPhotoV2State(generic).outcome.action, 'create_unknown')
  }
  for (const known of ['豆腐炒蘑菇小番茄', '板豆腐 142g', '嫩豆腐', '番茄炒蛋', '番茄＋水煮蛋', '清炒四季豆', '四季豆（油量待確認）', '水煮蛋（可加鹽或胡椒）']) {
    assert.equal(photoIdentityNeedsReview(known), false, known)
  }
  const identified = previewPhotoIngredients('水煮蛋 34g')
  assert.ok('candidate' in identified)
  assert.ok(identified.candidate.macros.calories! > 0)
  const mixed = previewPhotoIngredients('番茄 100g＋水煮蛋 50g')
  assert.ok('candidate' in mixed)
})

test('a rice cooking method, seasoning, grain variety or mixed meal is never replaced by plain white rice', () => {
  for (const label of ['生白米', '糙米飯', '糯米飯', '五穀飯', '油飯', '白飯（拌油）', '白飯（淋醬）',
    '炒飯', '醋飯', '壽司飯', '白粥', '白飯配滷肉', '白飯＋雞肉', '電鍋白飯（白米加水1.1倍）']) {
    assert.equal(auditedKitchenPhotoOutcome(label), undefined, label)
    assert.notEqual(createPhotoV2State(label).outcome.official_record?.id, 'wholefood-st001', label)
  }
})

test('weighed rice uses the same traceable unsalted cooked reference for the public preview and a confirmed photo', () => {
  const source = 'https://fdc.nal.usda.gov/food-details/169757/nutrients'
  for (const weight of [54, 137, 150]) {
    const q = '白飯 ' + weight + 'g'
    const [record] = searchPublicFoods(q)
    const nutrition = record.portions[record.initialIndex]!
    const rice = auditedKitchenPhotoOutcome(q)?.candidates[0]!
    assert.equal(record.sourceUrl, source)
    assert.equal(rice.nutrition_source_url, source)
    assert.deepEqual([nutrition.calories, nutrition.protein_g, nutrition.carbs_g, nutrition.fat_g],
      [rice.macros.calories, rice.macros.protein, rice.macros.carbs, rice.macros.fat], q)
  }
  assert.equal(auditedKitchenPhotoOutcome('白飯約54g')?.candidates[0]?.portion_basis, 'reference')
  const typed = previewPhotoIngredients('熟白飯54g')
  assert.ok('candidate' in typed)
  assert.equal(typed.candidate.macros.calories, 70)
  assert.equal(typed.candidate.nutrition_source_url, source)
  assert.ok('hint' in previewPhotoIngredients('熟白飯約54g'))
  assert.ok('hint' in previewPhotoIngredients('白飯或茅屋起司54g'))
  assert.equal(auditedKitchenPhotoOutcome('熟白飯54g')?.official_record, undefined)
})
