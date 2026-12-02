import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PhotoDraftSession } from './photo-draft-session'

test('a late preparation releases its own preview and leaves the newer photo active', t => {
  const revoked: string[] = []
  t.mock.method(URL, 'revokeObjectURL', (url: string) => revoked.push(url))
  const photos = new PhotoDraftSession()
  const first = photos.start()
  photos.discard()
  const second = photos.start()
  assert.equal(photos.adoptPreview(second, 'blob:chicken'), true)
  assert.equal(photos.adoptPreview(first, 'blob:rice'), false)
  assert.deepEqual(revoked, ['blob:rice'])
  assert.equal(second.aborted, false)
  photos.discard()
  photos.discard()
  assert.deepEqual(revoked, ['blob:rice', 'blob:chicken'])
})

test('retry and user edits invalidate old work without releasing the visible photo', t => {
  const revoked: string[] = []
  t.mock.method(URL, 'revokeObjectURL', (url: string) => revoked.push(url))
  const photos = new PhotoDraftSession()
  const matching = photos.start()
  photos.adoptPreview(matching, 'blob:meal')
  const retry = photos.start()
  const editing = photos.start()
  assert.equal(matching.aborted, true)
  assert.equal(retry.aborted, true)
  assert.equal(editing.aborted, false)
  assert.deepEqual(revoked, [])
  photos.discard()
  assert.equal(editing.aborted, true)
  assert.deepEqual(revoked, ['blob:meal'])
})
