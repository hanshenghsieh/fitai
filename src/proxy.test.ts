import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { proxy } from './proxy'

for (const path of ['/robots.txt', '/sitemap.xml']) {
  test(`anonymous visitors can read ${path} without a session`, async () => {
    const response = await proxy(new NextRequest(`https://betterbit.tw${path}`))
    assert.equal(response.headers.get('x-middleware-next'), '1')
    assert.equal(response.headers.get('location'), null)
  })
}

test('the web OAuth callback reaches the exchange page before a session exists', async () => {
  const response = await proxy(new NextRequest('https://www.betterbit.app/auth/callback?code=test-code'))
  assert.equal(response.headers.get('x-middleware-next'), '1')
  assert.equal(response.headers.get('location'), null)
})
