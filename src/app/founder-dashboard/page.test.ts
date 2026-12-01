import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import FounderDashboardPage, { Row } from './page'
import { KPI_ALERT_COLOR } from '@/lib/founder-dashboard/kpi-alerts'

/**
 * Founder Attention System — render regression for the actual presentation
 * mechanism every alert-colored KPI in page.tsx goes through (Row's
 * valueColor prop). This does not render the full page (that needs a
 * Supabase client + admin auth session, out of scope for a "don't
 * refactor for tests" render check) — it proves the one shared rendering
 * primitive works, per PHASE 9's explicit "extract a pure presentation
 * helper" fallback.
 */
describe('Founder Attention System — Row render regression', () => {
  it('a danger-level KPI renders its value in the danger red color', () => {
    const html = renderToStaticMarkup(
      React.createElement(Row, { label: '拍照解析率', value: '26.1%', valueColor: KPI_ALERT_COLOR.danger })
    )
    assert.match(html, /26\.1%/)
    assert.match(html, new RegExp(KPI_ALERT_COLOR.danger!.replace('#', '')))
  })

  it('a normal-level KPI (no valueColor) renders with no color override at all', () => {
    const html = renderToStaticMarkup(React.createElement(Row, { label: '拍照解析率', value: '92%' }))
    assert.match(html, /92%/)
    // No danger or insufficient-data color leaked in when valueColor is omitted.
    assert.doesNotMatch(html, new RegExp(KPI_ALERT_COLOR.danger!.replace('#', '')))
    assert.doesNotMatch(html, new RegExp(KPI_ALERT_COLOR.insufficient_data!.replace('#', '')))
  })

  it('an insufficient_data KPI renders in the grey insufficient-data color, never the danger color', () => {
    const html = renderToStaticMarkup(
      React.createElement(Row, { label: '拍照解析率', value: '資料不足', valueColor: KPI_ALERT_COLOR.insufficient_data })
    )
    assert.match(html, /資料不足/)
    assert.match(html, new RegExp(KPI_ALERT_COLOR.insufficient_data!.replace('#', '')))
    assert.doesNotMatch(html, new RegExp(KPI_ALERT_COLOR.danger!.replace('#', '')))
  })

  it('the label itself is never recolored by valueColor — only the value span changes', () => {
    const dangerHtml = renderToStaticMarkup(
      React.createElement(Row, { label: '拍照解析率', value: '26.1%', valueColor: KPI_ALERT_COLOR.danger })
    )
    const normalHtml = renderToStaticMarkup(React.createElement(Row, { label: '拍照解析率', value: '92%' }))
    // Label color (#666) is identical regardless of the value's alert level.
    const labelColorMatch = /color:#666/
    assert.match(dangerHtml, labelColorMatch)
    assert.match(normalHtml, labelColorMatch)
  })
})

describe('Founder dashboard reads through the Supabase client', () => {
  async function renderFixture(failingTable?: string) {
    const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const oldKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const oldFetch = globalThis.fetch
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://dashboard-fixture.invalid'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only-key'
    globalThis.fetch = async input => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      assert.equal(url.origin, 'https://dashboard-fixture.invalid')
      const table = url.pathname.split('/').pop()
      if (table === 'app_release_config') {
        return table === failingTable
          ? Response.json({ message: 'internal fixture failure' }, { status: 403 })
          : Response.json(null)
      }
      // Fail after a successful first page to expose partial-count regressions.
      if (table === failingTable && url.searchParams.has('id')) {
        return Response.json({ message: 'internal fixture failure' }, { status: 403 })
      }
      if (failingTable && table === 'subscriptions' && !url.searchParams.has('id')) {
        return Response.json([{ id: '0001', billing_period: 'monthly' }])
      }
      if (failingTable === 'analytics_events' && table === failingTable && !url.searchParams.has('id')) {
        return Response.json([{ id: '0001', event_name: 'meal_log_succeeded', user_id: 'fixture-user', taipei_date: '2026-08-17', properties: null }])
      }
      return Response.json([])
    }
    try {
      return renderToStaticMarkup(await FounderDashboardPage())
    } finally {
      globalThis.fetch = oldFetch
      if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
      else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl
      if (oldKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
      else process.env.SUPABASE_SERVICE_ROLE_KEY = oldKey
    }
  }

  it('renders legitimate empty activity and revenue without a retry notice', async () => {
    const html = await renderFixture()
    assert.match(html, /活躍飲食記錄者（獨立用戶數）<\/span><span[^>]*>0</)
    assert.match(html, /NT\$0</)
    assert.doesNotMatch(html, /重新載入儀表板/)
  })

  it('discards an incomplete activity scan while keeping independently loaded revenue', async () => {
    const html = await renderFixture('analytics_events')
    assert.match(html, /href="\/founder-dashboard">重新載入儀表板/)
    assert.match(html, /今日（DAU）<\/span><span[^>]*>暫時無法載入</)
    assert.match(html, /NT\$190</)
    assert.doesNotMatch(html, /資料口徑異常|internal fixture failure|活躍飲食記錄者（獨立用戶數）/)
  })

  it('keeps a successful activity count and never displays partial or zero revenue for an interrupted scan', async () => {
    const html = await renderFixture('subscriptions')
    assert.match(html, /活躍飲食記錄者（獨立用戶數）<\/span><span[^>]*>0</)
    assert.match(html, /預估月經常性收入（新台幣）<\/span><span[^>]*>暫時無法載入</)
    assert.doesNotMatch(html, /NT\$(?:0|190)<|internal fixture failure/)
  })

  it('keeps the release editor unavailable when saved settings could not be loaded', async () => {
    const html = await renderFixture('app_release_config')
    assert.match(html, /重新載入儀表板/)
    assert.doesNotMatch(html, /<form|internal fixture failure/)
  })
})
