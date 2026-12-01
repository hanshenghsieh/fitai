import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  canonicalApiOrigin,
  parseFreeAccessPolicy,
  validateBuildManifest,
  validateBuildNumber,
  validateIapEnvironment,
  verifyAssetHashes,
} from '../lib/ios-release-policy.mjs'

test('release mode reads the same literal product policy as the app', () => {
  assert.equal(parseFreeAccessPolicy('export const BETTERBIT_FREE_ACCESS = true\n'), true)
  assert.equal(parseFreeAccessPolicy('export const BETTERBIT_FREE_ACCESS = false;\n'), false)
  assert.throws(() => parseFreeAccessPolicy('export const BETTERBIT_FREE_ACCESS = process.env.FREE === "true"'))
  assert.throws(() => parseFreeAccessPolicy('export const BETTERBIT_FREE_ACCESS = true\nexport const BETTERBIT_FREE_ACCESS = false\n'))
  assert.throws(() => parseFreeAccessPolicy('// export const BETTERBIT_FREE_ACCESS = true'))
})

test('free release does not require a purchasable RevenueCat offering', () => {
  assert.deepEqual(validateIapEnvironment({}, true), [])
})

test('paid release retains all IAP environment guards', () => {
  assert.equal(validateIapEnvironment({}, false).length, 4)
  const valid = {
    NEXT_PUBLIC_APPLE_IAP_ENABLED: 'true',
    NEXT_PUBLIC_REVENUECAT_IOS_API_KEY: 'appl_test_public_key',
    NEXT_PUBLIC_APPLE_IAP_PRODUCT_ID: 'betterbit_pro_monthly',
    NEXT_PUBLIC_APPLE_IAP_ENTITLEMENT_ID: 'premium',
  }
  assert.deepEqual(validateIapEnvironment(valid, false), [])
  for (const name of Object.keys(valid)) {
    assert.equal(validateIapEnvironment({ ...valid, [name]: 'invalid' }, false).length, 1, name)
  }
})

test('canonical API origin avoids redirects without rewriting lookalike domains', () => {
  assert.equal(canonicalApiOrigin('https://betterbit.app/'), 'https://www.betterbit.app')
  assert.equal(canonicalApiOrigin(' https://www.betterbit.app '), 'https://www.betterbit.app')
  assert.equal(canonicalApiOrigin('https://betterbit.app.example.org'), 'https://betterbit.app.example.org')
  for (const invalid of [undefined, '', '[SENSITIVE]', 'http://betterbit.app', 'https://u:p@betterbit.app', 'https://betterbit.app/api', 'https://betterbit.app/?token=x', 'https://betterbit.app/#x']) {
    assert.throws(() => canonicalApiOrigin(invalid))
  }
})

test('release build must be explicit and identical for every Xcode configuration', () => {
  const project = 'CURRENT_PROJECT_VERSION = 43;\nCURRENT_PROJECT_VERSION = 43;'
  assert.equal(validateBuildNumber(project, '43'), '43')
  for (const invalid of [undefined, '', '0', '1; echo unsafe', '24']) {
    assert.throws(() => validateBuildNumber(project, invalid))
  }
  assert.throws(() => validateBuildNumber(project.replace('43;', '42;'), '43'))
})

test('manifest must match the app product policy and actual API origin', () => {
  const expected = { freeAccess: true, policyHash: 'test-policy-hash', apiOrigin: 'https://www.betterbit.app' }
  const manifest = { schemaVersion: 1, target: 'ios-local', ...expected, assets: { 'index.html': 'hash' } }
  assert.deepEqual(validateBuildManifest(manifest, expected), [])
  assert.ok(validateBuildManifest({ ...manifest, freeAccess: false }, expected).length)
  assert.ok(validateBuildManifest({ ...manifest, policyHash: 'stale' }, expected).length)
  assert.ok(validateBuildManifest({ ...manifest, apiOrigin: 'https://old.example' }, expected).length)
  assert.ok(validateBuildManifest({ ...manifest, assets: {} }, expected).length)
  assert.ok(validateBuildManifest({ ...manifest, schemaVersion: 0 }, expected).length)
})

test('every shipped web asset must match the exported build', () => {
  const exported = { 'index.html': 'hash-1', '_next/chunk.js': 'hash-2' }
  assert.deepEqual(verifyAssetHashes(exported, exported), [])
  assert.deepEqual(verifyAssetHashes(exported, { ...exported, '_next/chunk.js': 'stale' }), ['_next/chunk.js'])
  assert.deepEqual(verifyAssetHashes(exported, { 'index.html': 'hash-1' }), ['_next/chunk.js'])
  assert.deepEqual(verifyAssetHashes(exported, { ...exported, 'capacitor.js': 'native' }, { allowAdditional: true }), [])
  assert.deepEqual(verifyAssetHashes(exported, { ...exported, 'unexpected.html': 'stale' }), ['unexpected.html'])
})

test('all modern release scripts share policy and complete preflight before archive', () => {
  const build = readFileSync(new URL('../build-ios-local.mjs', import.meta.url), 'utf8')
  const preflight = readFileSync(new URL('../preflight-ios-local-hybrid.mjs', import.meta.url), 'utf8')
  const prep = readFileSync(new URL('../testflight-prep.mjs', import.meta.url), 'utf8')
  const archive = readFileSync(new URL('../testflight-archive-mac.sh', import.meta.url), 'utf8')
  for (const source of [build, preflight, prep]) assert.match(source, /readProductPolicy\(root\)/)
  assert.doesNotMatch(build, /const FREE_ACCESS =/)
  assert.ok(prep.indexOf("run('npm run preflight:ios-local'") > prep.indexOf("run('npm run cap:sync'"))
  assert.ok(archive.indexOf('npm run preflight:ios-local') < archive.indexOf('echo "=== Archive ==="'))
  assert.doesNotMatch(archive, /IOS_BUILD_NUMBER:-\d/)
})
