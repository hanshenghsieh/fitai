import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasLargeEnergyMismatch } from './nutrition-override'
import { defaultFoodRecordDraft } from './p0-common-foods/calculate'
import { getP0FoodById } from './p0-common-foods/catalog'
import { applyFoodRecordToLog, patchFoodRecordOnLog } from './p0-common-foods/apply-to-log'
import type { FoodLogEntry } from '@/lib/banks/types'

test('flags calorie-only correction while retaining tolerance for rounded labels', () => {
  assert.equal(hasLargeEnergyMismatch({ calories: 100, protein_g: 20, carbs_g: 78, fat_g: 18 }), true)
  assert.equal(hasLargeEnergyMismatch({ calories: 73, protein_g: 1.4, carbs_g: 15.2, fat_g: 0.2 }), false)
  assert.equal(hasLargeEnergyMismatch({ calories: 100, protein_g: 5, carbs_g: 11, fat_g: 4 }), false)
})
test('manual overrides of official items cannot retain official provenance', () => {
  const item = { ...getP0FoodById('bb_p0_0502')!, sourceType: 'official' as const }
  const draft = { ...defaultFoodRecordDraft(item), manualOverride: { calories: 100 } }
  assert.equal(applyFoodRecordToLog(item, draft).nutrition_status, 'user_entered')
  assert.equal(patchFoodRecordOnLog({} as FoodLogEntry, item, draft).nutrition_status, 'user_entered')
})
