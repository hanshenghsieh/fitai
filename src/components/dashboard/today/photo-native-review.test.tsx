import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Capacitor } from '@capacitor/core'
import { JSDOM } from 'jsdom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { prepareFoodPhotoFile } from '@/lib/food-capture'
import PhotoLogSheet, { type PhotoLogDraft } from './PhotoLogSheet'

test('iOS reviews only a local bounded thumbnail, including after offline recognition and a new selection', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
  const canvas = dom.window.HTMLCanvasElement.prototype
  const encodes: number[][] = []
  const decoded: File[] = []
  let oversized = false
  let native = true
  const source = new File(['original-with-metadata'], 'meal.jpg', { type: 'image/jpeg' })
  for (const [key, value] of Object.entries({
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    CustomEvent: dom.window.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
    createImageBitmap: async (file: File) => {
      decoded.push(file)
      return file === source ? { width: 4032, height: 3024, close() {} } : { width: 1280, height: 960, close() {} }
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  t.mock.method(Capacitor, 'isNativePlatform', () => native)
  t.mock.method(Capacitor, 'getPlatform', () => native ? 'ios' : 'web')
  t.mock.method(canvas, 'getContext', () => ({ drawImage() {} }))
  t.mock.method(canvas, 'toBlob', function(this: HTMLCanvasElement, done: (blob: Blob) => void) {
    encodes.push([this.width, this.height])
    const bytes = this.width === 1280 || this.width === 320 || oversized ? 30_000 : 12_000
    done(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
  })
  const previews: Blob[] = []
  t.mock.method(URL, 'createObjectURL', (blob: Blob) => {
    previews.push(blob)
    return 'blob:preview-' + previews.length
  })
  const prepared = await prepareFoodPhotoFile(source)
  assert.deepEqual(encodes, [[1280, 960], [320, 240], [160, 120]])
  assert.deepEqual(decoded, [source, prepared.file, prepared.file])
  assert.equal(prepared.file.size, 30_000)
  assert.deepEqual(previews.map(blob => blob.size), [12_000])
  assert.notEqual(previews[0], source)
  const draft: PhotoLogDraft = { ...prepared, source: 'library', name: '疑似四季豆', calories: null,
    protein_g: null, loading: false, recognitionHint: '目前沒有網路，照片已保留。' }
  const root = createRoot(dom.window.document.getElementById('root')!)
  const body = dom.window.document.body
  const noop = () => {}
  const render = async (photo: PhotoLogDraft) => {
    await act(async () => root.render(<PhotoLogSheet open targetDate="2026-12-02" draft={photo}
      onClose={noop} onDraftChange={noop} onPickFile={noop} onSave={noop} onRetryUpload={noop} />))
  }
  try {
    await render(draft)
    const photo = () => body.querySelector('img')
    const toggle = () => body.querySelector<HTMLButtonElement>('button[aria-expanded]')
    assert.equal(photo()?.getAttribute('src'), prepared.previewUrl)
    assert.match(photo()?.alt ?? '', /餐點照片/)
    assert.match(photo()?.className ?? '', /object-contain/)
    assert.match(body.textContent ?? '', /重新嘗試辨識/)
    assert.equal(toggle()?.getAttribute('aria-expanded'), 'false')
    await act(async () => toggle()!.click())
    assert.equal(toggle()?.getAttribute('aria-expanded'), 'true')
    await render({ ...draft, name: '熟四季豆' })
    assert.equal(photo()?.getAttribute('src'), prepared.previewUrl)
    assert.equal(toggle()?.getAttribute('aria-expanded'), 'true')
    const second = await prepareFoodPhotoFile(source)
    await render({ ...draft, ...second, source: 'camera' })
    assert.equal(photo()?.getAttribute('src'), second.previewUrl)
    assert.equal(toggle()?.getAttribute('aria-expanded'), 'false')

    oversized = true
    const fallback = await prepareFoodPhotoFile(source)
    assert.equal(fallback.file.size, 30_000)
    assert.equal(fallback.previewUrl, '')
    assert.equal(previews.length, 2)
    await render({ ...draft, ...fallback })
    assert.equal(photo(), null)
    assert.match(body.textContent ?? '', /疑似四季豆/)
    assert.match(body.textContent ?? '', /重新嘗試辨識/)

    native = false
    const web = await prepareFoodPhotoFile(source)
    assert.equal(web.file, source)
    assert.equal(previews.at(-1), source)
    await render({ ...draft, ...web })
    assert.equal(photo()?.getAttribute('src'), web.previewUrl)
    assert.equal(toggle(), null)
    assert.equal(dom.window.localStorage.length, 0)
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
