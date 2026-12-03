/**
 * Real-device bug report: tapping the rendered no-result CTA in
 * TodayFoodMore appeared to go straight to the old manual-estimate flow,
 * with no visible AI fallback. Every prior test for this feature
 * (text-search-ai-fallback-controller.test.ts, text-search-ai-fallback.test.ts)
 * exercised TextSearchAiFallbackController / resolveNutritionWithAiFallback
 * directly — never the actual <TodayFoodMore> render tree, never a real
 * DOM click on the actual rendered button. A wiring mistake in the JSX
 * itself (wrong prop, dead branch, stale closure) would not have been
 * caught by those tests. This file renders the real component into a real
 * DOM (jsdom) and drives it exactly as a user would: type -> tap the
 * rendered primary CTA -> observe network calls and rendered state.
 *
 * Uses jsdom + react-dom/client + act — no @testing-library dependency,
 * kept to the minimum needed to prove the actual click path.
 */
import assert from 'node:assert/strict'
import { test, mock, before, beforeEach, afterEach } from 'node:test'
import { JSDOM } from 'jsdom'

let dom: JSDOM

before(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' })
  const g = globalThis as unknown as Record<string, unknown>
  g.window = dom.window as unknown
  g.document = dom.window.document
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
  g.HTMLInputElement = dom.window.HTMLInputElement
  g.HTMLElement = dom.window.HTMLElement
  g.Event = dom.window.Event
  g.MouseEvent = dom.window.MouseEvent
  g.requestAnimationFrame = (cb: FrameRequestCallback) => dom.window.setTimeout(() => cb(Date.now()), 0) as unknown as number
  g.cancelAnimationFrame = (id: number) => dom.window.clearTimeout(id)
  g.IS_REACT_ACT_ENVIRONMENT = true

  mock.module('@/lib/supabase/client', {
    namedExports: {
      createClient: () => ({
        auth: {
          getSession: async () => ({ data: { session: { access_token: 'fake-jwt-token' } } }),
        },
      }),
    },
  })
})

type FetchCall = { url: string; body: unknown }
let fetchCalls: FetchCall[] = []
let aiEstimateResolve: ((res: { status: number; body: unknown }) => void) | null = null

function installFetchMock() {
  fetchCalls = []
  aiEstimateResolve = null
  ;(globalThis as unknown as { fetch: typeof fetch }).fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => {
    const url = typeof input === 'string' ? input : input.toString()
    const body = init?.body ? JSON.parse(init.body as string) : undefined
    fetchCalls.push({ url, body })

    if (url.includes('/api/food-text/ai-estimate')) {
      const result = await new Promise<{ status: number; body: unknown }>(resolve => {
        aiEstimateResolve = resolve
      })
      return new Response(JSON.stringify(result.body), { status: result.status })
    }
    // /api/analytics/track and anything else — swallowed by the caller anyway.
    return new Response('{}', { status: 200 })
  }) as typeof fetch
}

beforeEach(() => {
  installFetchMock()
})

afterEach(() => {
  fetchCalls = []
  aiEstimateResolve = null
})

async function renderHarness(initialQuery: string) {
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react')
  const TodayFoodMore = (await import('./TodayFoodMore')).default
  const { searchFoodMenu } = await import('@/lib/food-search')

  const container = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(container)
  const root = createRoot(container)

  const picked: unknown[] = []
  const estimateCreated: string[] = []
  const textOnly: {name: string; forceUnknown?: boolean}[] = []
  let currentQuery = initialQuery

  function Harness({ query }: { query: string }) {
    const results = searchFoodMenu(query, 6)
    return React.createElement(TodayFoodMore, {
      open: true,
      targetDate: '2026-08-28',
      onClose: () => {},
      activeSlot: 'meal1' as const,
      query,
      onQueryChange: (q: string) => {
        currentQuery = q
        act(() => {
          root.render(React.createElement(Harness, { query: currentQuery }))
        })
      },
      searchResults: results,
      onPickSearch: (item: unknown) => picked.push(item),
      frequentList: [],
      selectedFrequentId: '',
      onSelectFrequent: () => {},
      onCommitFrequent: () => {},
      onCreateEstimate: (name: string) => estimateCreated.push(name),
      onCreateFreeText: (name: string, options?: {forceUnknown?: boolean}) => textOnly.push({name, ...options}),
    })
  }

  act(() => {
    root.render(React.createElement(Harness, { query: currentQuery }))
  })

  return {
    container,
    body: dom.window.document.body,
    picked,
    estimateCreated,
    textOnly,
    act,
    setQuery: (q: string) => {
      currentQuery = q
      act(() => {
        root.render(React.createElement(Harness, { query: currentQuery }))
      })
    },
    cleanup: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

function findPrimaryButton(root: HTMLElement): HTMLButtonElement {
  const buttons = Array.from(root.querySelectorAll('button'))
  const btn = buttons.find(b => /建立|加入|正在查找|確認「/.test(b.textContent ?? ''))
  assert.ok(btn, `expected to find the primary CTA button in the rendered tree; saw buttons: ${buttons.map(b => b.textContent).join(' | ')}`)
  return btn as HTMLButtonElement
}

test('real-device repro: 麥脆雞 (DB miss) — tapping the rendered CTA triggers AI fallback, not the old manual-estimate flow', async () => {
  const { body, picked, estimateCreated, act, cleanup } = await renderHarness('麥脆雞')
  try {
    const bodyText = body.textContent ?? ''
    assert.match(bodyText, /找不到「麥脆雞」/, 'sanity check: reproduces the reported idle state')

    const btn = findPrimaryButton(body)
    assert.equal(btn.textContent, '建立「麥脆雞」', 'the exact rendered CTA text from the bug report')

    await act(async () => {
      btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
      // handlePrimaryAction fires triggerAiFallback fire-and-forget; let its
      // internal awaits (apiFetch -> fetch) actually reach the network call
      // before we inspect fetchCalls.
      await new Promise(r => dom.window.setTimeout(r, 0))
    })

    // The old manual-estimate flow must NOT have fired on this first tap.
    assert.equal(estimateCreated.length, 0, 'onCreateEstimate must NOT be called on the first tap for a DB miss — that would skip AI fallback entirely')

    const aiCalls = fetchCalls.filter(c => c.url.includes('/api/food-text/ai-estimate'))
    assert.equal(aiCalls.length, 1, 'exactly one AI-estimate request must be sent')
    assert.deepEqual(aiCalls[0]!.body, { query: '麥脆雞' })

    assert.match(body.textContent ?? '', /正在幫你查找/, 'loading state must be visible while the AI request is in flight')

    // Resolve the AI request.
    await act(async () => {
      aiEstimateResolve!({
        status: 200,
        body: {
          success: true,
          outcome: 'ai_fallback',
          candidate: {
            id: 'ai-estimate-1',
            name: '麥脆雞腿',
            macros: { calories: 320, protein: 18, fat: 14, carbs: 25, fiber: null, sugar: null, sodium: null },
            nutrition_status: 'estimated',
            nutrition_confidence: 'C',
            nutrition_source: 'AI 營養估算',
            source_tier: 'official',
            match_score: 75,
            explanation: '🟡 AI 營養估算',
            estimate_provenance: 'ai_estimate',
          },
        },
      })
      // let the controller's post-await state update flush
      await new Promise(r => dom.window.setTimeout(r, 0))
    })

    assert.match(body.textContent ?? '', /麥脆雞腿/, 'the AI estimate result must be rendered')
    assert.equal(picked.length, 0, 'no FoodLog may be committed before the user explicitly confirms')

    const confirmBtn = findPrimaryButton(body)
    assert.match(confirmBtn.textContent ?? '', /加入「麥脆雞腿」/)

    act(() => {
      confirmBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })

    assert.equal(picked.length, 1, 'tapping 加入 must commit exactly one result')
    assert.equal((picked[0] as { searchSource: string }).searchSource, 'ai_estimate')
    assert.equal(fetchCalls.filter(c => c.url.includes('/api/food-text/ai-estimate')).length, 1, 'still exactly one AI request total — confirming did not trigger another')
  } finally {
    cleanup()
  }
})

test('real-device repro: 蛋餅 (DB hit) — AI fallback is never invoked', async () => {
  const { body, picked, act, cleanup } = await renderHarness('蛋餅')
  try {
    assert.doesNotMatch(body.textContent ?? '', /找不到/, 'sanity check: 蛋餅 must resolve locally, not hit the no-result branch')

    const buttons = Array.from(body.querySelectorAll('button'))
    const searchHitBtn = buttons.find(b => (b.textContent ?? '').includes('蛋餅'))
    assert.ok(searchHitBtn, 'expected a rendered local search-result row for 蛋餅')

    act(() => {
      searchHitBtn!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })
    const primary = findPrimaryButton(body)
    act(() => {
      primary.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    })

    assert.equal(fetchCalls.filter(c => c.url.includes('/api/food-text/ai-estimate')).length, 0, 'AI must never be called for a local hit')
    assert.equal(picked.length, 1, 'the local hit should still commit normally')
  } finally {
    cleanup()
  }
})

test('Enter key and the bottom CTA tap take the exact same code path for a DB miss', async () => {
  const { body, act, cleanup } = await renderHarness('多多綠')
  try {
    const input = body.querySelector('input[type="text"]') as HTMLInputElement
    assert.ok(input)
    await act(async () => {
      input.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      )
      await new Promise(r => dom.window.setTimeout(r, 0))
    })
    assert.equal(fetchCalls.filter(c => c.url.includes('/api/food-text/ai-estimate')).length, 1, 'Enter must trigger AI fallback exactly like tapping the button does')
  } finally {
    cleanup()
  }
})

test('the primary button opens the declared egg portion without a second search selection', async () => {
  const { body, picked, estimateCreated, act, cleanup } = await renderHarness('兩顆水煮蛋')
  try {
    const button = findPrimaryButton(body)
    assert.equal(button.textContent, '確認「水煮蛋」份量')
    await act(async () => button.click())
    const [hit] = picked as Array<import('@/lib/food-search').FoodSearchHit>
    assert.equal(hit?.name, '水煮蛋')
    assert.equal(hit.initialPortionAmount, 2)
    assert.equal(hit.calories, 155)
    assert.equal(estimateCreated.length, 0)
    assert.equal(fetchCalls.filter(call => call.url.includes('/api/food-text/ai-estimate')).length, 0)
  } finally {
    cleanup()
  }
})

for (const [choice, food, kcal] of [
  ['乾燕麥片 30g', '燕麥片（乾）', 114],
  ['清水煮燕麥粥 30g', '清水煮燕麥粥', 21],
] as const) {
  test('燕麥片30g lets the user confirm ' + choice, async () => {
    const { body, picked, act, cleanup } = await renderHarness('燕麥片30g')
    try {
      assert.match(body.textContent ?? '', /加水前.*加水煮好/)
      const button = Array.from(body.querySelectorAll('button')).find(node => node.textContent === choice)
      assert.ok(button, choice)
      await act(async () => button.click())
      const confirm = findPrimaryButton(body)
      assert.equal(confirm.textContent, '確認「' + food + '」份量')
      await act(async () => confirm.click())
      const [hit] = picked as Array<import('@/lib/food-search').FoodSearchHit>
      assert.deepEqual([hit?.name, hit?.initialPortionAmount, hit?.initialPortionUnit, hit?.calories], [food, 30, 'g', kcal])
      assert.equal(fetchCalls.filter(call => call.url.includes('/api/food-text/ai-estimate')).length, 0)
    } finally {
      cleanup()
    }
  })
}

test('creating an estimate and manually choosing 單一食材 preserves two eggs through save', async () => {
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { act } = React
  const { default: EstimateMealSheet } = await import('./EstimateMealSheet')
  const { calculateFoodRecordNutrition } = await import('@/lib/nutrition/p0-common-foods/calculate')
  const container = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(container)
  const root = createRoot(container)
  let savedKcal: number | undefined
  function button(label: string) {
    const found = Array.from(dom.window.document.querySelectorAll('button'))
      .find(node => node.textContent?.startsWith(label))
    assert.ok(found, label)
    return found
  }
  try {
    await act(async () => root.render(React.createElement(EstimateMealSheet, {
      open: true, targetDate: '2026-08-28', query: '水煮蛋 2 顆', onClose() {},
      onSave(item, draft) {
        assert.equal(draft.amount, 2)
        assert.equal(draft.unit, '顆')
        assert.equal(draft.sauceLevel, 'none')
        savedKcal = calculateFoodRecordNutrition(item, draft).calories
      },
    })))
    await act(async () => button('修改類型').click())
    await act(async () => button('單一食材').click())
    await act(async () => button('套用類型並查看估算').click())
    assert.match(dom.window.document.body.textContent ?? '', /估算約 155 kcal/)
    await act(async () => button('加入所選日期紀錄').click())
    assert.equal(savedKcal, 155)
  } finally {
    act(() => root.unmount())
    container.remove()
  }
})

test('submitting a branded two-portion meal applies both servings', async () => {
  const { body, picked, estimateCreated, act, cleanup } = await renderHarness('麥當勞大麥克兩份')
  try {
    const button = findPrimaryButton(body)
    assert.equal(button.textContent, '加入「大麥克 兩份」')
    await act(async () => button.click())
    const [hit] = picked as Array<import('@/lib/food-search').FoodSearchHit>
    assert.equal(hit?.calories, 1006)
    assert.equal(hit.protein_g, 52)
    assert.equal(hit.store, '麥當勞')
    assert.equal(estimateCreated.length, 0)
  } finally {
    cleanup()
  }
})

test('a counted KFC order submits the exact Taiwan single-product label', async () => {
  const { body, picked, estimateCreated, act, cleanup } = await renderHarness('兩個肯德基咔啦雞腿堡')
  try {
    const button = findPrimaryButton(body)
    assert.equal(button.textContent, '加入「咔啦雞腿堡 兩個」')
    await act(async () => button.click())
    const [hit] = picked as Array<import('@/lib/food-search').FoodSearchHit>
    assert.deepEqual([hit?.name, hit?.calories, hit?.protein_g, hit?.store], ['咔啦雞腿堡', 890, 51.6, '肯德基'])
    assert.equal(estimateCreated.length, 0)
  } finally {
    cleanup()
  }
})

for (const query of ['漢堡王雙層華堡', '星巴克大杯拿鐵', '肯德基雞腿堡']) {
  test(query + ' keeps the brand and requested serving through the no-match button', async () => {
    const { body, picked, textOnly, estimateCreated, act, cleanup } = await renderHarness(query)
    try {
      assert.match(body.textContent ?? '', /營養標示|點餐名稱/)
      const keep = [...body.querySelectorAll('button')].find(b => b.textContent === '先記品名，營養待補')
      assert.ok(keep && !keep.disabled)
      await act(async () => keep.click())
      assert.deepEqual(textOnly, [{name: query, forceUnknown: true}])
      assert.deepEqual(estimateCreated, [])
      assert.deepEqual(picked, [])
      assert.equal(fetchCalls.some(call => call.url.includes('/api/food-text/ai-estimate')), false)
    } finally {
      cleanup()
    }
  })
}

test('weighed home recipe records the selected share and asks to complete an unknown ingredient before any request', async () => {
  const view = await renderHarness('白飯150g＋水煮蛋2顆＋橄欖油5g，分成2份')
  try {
    assert.match(view.body.textContent ?? '', /197 kcal/)
    await view.act(async () => findPrimaryButton(view.body).click())
    assert.equal((view.picked[0] as { calories: number }).calories, 197)
    view.setQuery('白飯150g＋神秘密醬10g')
    assert.match(view.body.textContent ?? '', /已收到「神秘密醬10g」的用量/)
    const disabled = [...view.body.querySelectorAll('button')].find(el => el.textContent === '請先補齊食材或份量')
    assert.equal(disabled?.disabled, true)
    assert.equal(fetchCalls.filter(call => call.url.includes('/food-text/ai-estimate')).length, 0)
    assert.equal(view.picked.length, 1)
  } finally {
    view.cleanup()
  }
})

test('cooked oats can confirm water or complete a weighed milk recipe from the same text box', async () => {
  const { body, picked, act, cleanup, setQuery } = await renderHarness('煮熟燕麥粥100g')
  const click = async (name: string) => {
    const button = Array.from(body.querySelectorAll('button')).find(el => el.textContent === name)
    assert.ok(button && !button.disabled, name)
    await act(async () => button.click())
  }
  try {
    await click('清水煮燕麥粥 100g')
    await click('確認「清水煮燕麥粥」份量')
    const hits = picked as Array<import('@/lib/food-search').FoodSearchHit>
    assert.deepEqual([hits[0]?.initialPortionAmount, hits[0]?.calories], [100, 71])

    setQuery('燕麥粥100g加奶、加糖')
    assert.doesNotMatch(body.textContent ?? '', /清水煮燕麥粥 100g/)
    await click('填我的燕麥粥配方')
    const input = body.querySelector<HTMLInputElement>('input[type=text]')!
    assert.equal(input.value, '燕麥粥配方：乾燕麥片＿g＋奶品名稱＿g＋白砂糖＿g，成品總重＿g，吃100g')
    assert.match(body.textContent ?? '', /把每個「＿」換成實際用量/)
    const weights = ['40', '100', '5', '250']
    setQuery(input.value.replace('奶品名稱', '全脂鮮奶').replace(/＿/gu, () => weights.shift()!))
    await act(async () => findPrimaryButton(body).click())
    assert.deepEqual([hits[1]?.portionLabel, hits[1]?.calories], ['食用 100／成品 250 克', 94])
    assert.equal(fetchCalls.filter(call => call.url.includes('/api/food-text/ai-estimate')).length, 0)
  } finally {
    cleanup()
  }
})
