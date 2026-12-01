import assert from 'node:assert/strict'
import { it } from 'node:test'
import { displayFrequent, type FrequentFood } from './food-memory'

const saved: FrequentFood = {
  id: 'rice', name: '白飯', calories: 130, protein_g: 2.7,
  count: 1, last_used: '2026-11-30T12:00:00Z',
}

it('shows no personal food history before the user logs a meal', () => {
  assert.deepEqual(displayFrequent(undefined), [])
  assert.deepEqual(displayFrequent({ frequent: [] }), [])
})

it('shows the first real item by itself and omits unrecorded suggestions', () => {
  const suggestion = { ...saved, id: 'sample', name: '雞胸肉', count: 0, last_used: '' }
  assert.deepEqual(displayFrequent({ frequent: [suggestion, saved] }), [saved])
})

it('preserves the order and eight-item limit for an established history', () => {
  const foods = Array.from({ length: 10 }, (_, i) => ({ ...saved, id: String(i) }))
  assert.deepEqual(displayFrequent({ frequent: foods }), foods.slice(0, 8))
})
