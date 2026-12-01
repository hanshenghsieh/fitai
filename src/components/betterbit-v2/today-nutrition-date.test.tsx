import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { getNutritionDayKey } from '@/lib/timezone'
import TodayV2Dashboard from './TodayV2Dashboard'
import Day1GuideBanner from '@/components/dashboard/today/Day1GuideBanner'

for (const [time, key, heading] of [
  ['2026-12-02T04:59:59+08:00', '2026-12-01', '12月1日 · 星期二'],
  ['2026-12-02T05:00:00+08:00', '2026-12-02', '12月2日 · 星期三'],
  ['2026-12-01T04:59:59+08:00', '2026-11-30', '11月30日 · 星期一'],
  ['2026-12-01T05:00:00+08:00', '2026-12-01', '12月1日 · 星期二'],
  ['2027-01-01T04:59:59+08:00', '2026-12-31', '12月31日 · 星期四'],
]) {
  test('Today displays the active nutrition date at ' + time, () => {
    const nutritionDate = getNutritionDayKey(new Date(time))
    assert.equal(nutritionDate, key)
    const html = renderToStaticMarkup(createElement(TodayV2Dashboard, {
      nutritionDate,
      caloriesLogged: 420, caloriesTarget: 1800, proteinLogged: 15,
      proteinTarget: 84, carbsTarget: 230, fatTarget: 60,
      remainingCalories: 1380, proteinGap: 69,
    }))
    assert.ok(html.includes(heading), 'expected displayed nutrition day ' + heading)
  })
}

test('first-day guide offers both capture methods until a meal is recorded', () => {
  const actions = { onDismiss() {}, onTextLog() {}, onPhotoLog() {} }
  function guide(hasLoggedMeal: boolean, captureBusy = false) {
    return renderToStaticMarkup(createElement(Day1GuideBanner, { ...actions, hasLoggedMeal, captureBusy }))
  }
  const empty = guide(false)
  assert.match(empty, /用照片記餐/)
  assert.match(empty, /輸入餐點名稱/)
  assert.doesNotMatch(empty, /disabled=""/)
  assert.equal((guide(false, true).match(/disabled=""/g) ?? []).length, 2)
  const recorded = guide(true)
  assert.match(recorded, /今天的餐點已記錄/)
  assert.doesNotMatch(recorded, /輸入餐點名稱|用照片記餐/)
})
