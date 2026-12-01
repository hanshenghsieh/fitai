import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { build } from 'esbuild'
import { messageForGeneratePlanError, safeGeneratePlanErrorForDisplay } from './generate-plan-errors'
import { HELP_FAQ_ITEMS } from './settings/help-center-content'

const root = new URL('../../', import.meta.url)
const source = (path: string) => readFileSync(new URL(path, root), 'utf8')
const freeMessage = '所有功能均免費開放。計畫暫時無法建立，請重新整理後再試一次。'

describe('free product removes stale trial prompts', () => {
  it('ignores a stale subscription-required server message in free mode', () => {
    for (const error of [undefined, '試用期已結束，請訂閱以繼續生成計畫', 'Subscription required']) {
      assert.equal(messageForGeneratePlanError({ code: 'SUBSCRIPTION_REQUIRED', error }), freeMessage)
    }
  })

  for (const message of [
    '試用期已結束，請訂閱以繼續生成計畫',
    '試用已到期',
    '14 天試用完了',
    '訂閱後可持續追蹤，並繼續使用。',
    '此功能需要訂閱',
    '會員已到期',
    'Trial expired',
    'Your trial period has ended',
    'SUBSCRIPTION_REQUIRED',
    'subscription_expired',
  ]) {
    it(`replaces cached paid-access message: ${message}`, () => {
      assert.equal(safeGeneratePlanErrorForDisplay(message), freeMessage)
    })
  }

  it('preserves authentication, missing-data and save-failure guidance', () => {
    assert.equal(messageForGeneratePlanError({ code: 'UNAUTHORIZED' }), '請先登入後再試一次。')
    assert.equal(messageForGeneratePlanError({ code: 'MISSING_PROFILE', error: '請填寫體重' }), '請填寫體重')
    assert.equal(messageForGeneratePlanError({ code: 'SAVE_FAILED' }), '計畫存檔失敗，再試一次。')
    assert.equal(safeGeneratePlanErrorForDisplay('請先登入'), '請先登入')
    assert.equal(safeGeneratePlanErrorForDisplay('所有功能免費開放'), '所有功能免費開放')
    assert.equal(safeGeneratePlanErrorForDisplay('TypeError: before initialization'), '計畫暫時無法建立，請再試一次。')
    assert.equal(safeGeneratePlanErrorForDisplay(null), '計畫暫時無法建立，請再試一次。')
  })

  it('renders the reachable invite page without Pro rewards and keeps sharing disabled', async () => {
    const result = await build({
      absWorkingDir: fileURLToPath(root),
      entryPoints: ['src/components/betterbit-v2/settings/subpages/InviteFriendsView.tsx'],
      bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', jsx: 'automatic',
      plugins: [{ name: 'mock-navigation-only', setup(builder) {
        builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'test-router' }))
        builder.onLoad({ filter: /.*/, namespace: 'test-router' }, () => ({
          contents: 'export const useRouter = () => ({ push() {} });', loader: 'js',
        }))
      } }],
    })
    const compiled = { exports: {} as { default: ComponentType } }
    new Function('require', 'module', 'exports', result.outputFiles[0].text)(
      createRequire(import.meta.url), compiled, compiled.exports
    )
    const html = renderToStaticMarkup(createElement(compiled.exports.default))
    assert.match(html, /所有功能免費開放/)
    assert.match(html, /沒有試用期限/)
    assert.doesNotMatch(html, /Pro 試用天數|專屬優惠|雙方都有獎勵/)
    assert.match(html, /<button[^>]*disabled=""[^>]*>[\s\S]*?分享邀請連結/)
    assert.match(html, /邀請好友功能即將開放/)
  })

  it('explains free use and preserves historical subscription cancellation help', () => {
    const free = HELP_FAQ_ITEMS.find(item => item.id === 'free-access')
    const legacy = HELP_FAQ_ITEMS.find(item => item.id === 'cancel-pro')
    assert.ok(free)
    assert.ok(legacy)
    assert.match(free.answer, /所有功能免費開放/)
    assert.match(free.answer, /沒有試用期限/)
    assert.match(legacy.question, /以前的訂閱/)
    assert.match(legacy.answer, /不代表既有訂閱已自動取消/)
    assert.match(legacy.answer, /Apple 帳號/)
    assert.match(legacy.answer, /設定 → Betterbit 免費使用中/)
  })

  it('uses the real free-settings entry label without removing billing management', () => {
    const premium = source('src/components/premium/PremiumFreeScreen.tsx')
    assert.match(premium, /subtitle="所有功能免費開放"/)
    assert.match(premium, /設定 → Betterbit 免費使用中/)
    assert.doesNotMatch(premium, /設定 → 會員/)
    assert.match(premium, /https:\/\/apps\.apple\.com\/account\/subscriptions/)
    assert.match(premium, /apiFetch\('\/api\/billing-portal'/)
    assert.match(premium, /免費開放不會自動取消既有訂閱/)
    const about = source('src/components/betterbit-v2/settings/subpages/AboutBetterBitView.tsx')
    assert.match(about, /既有 Apple 訂閱紀錄/)
    assert.match(about, /既有網頁訂閱與帳單管理/)
    assert.doesNotMatch(about, /iOS App 內付款|Web 付款使用/)
  })
})
