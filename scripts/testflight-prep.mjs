#!/usr/bin/env node
/**
 * TestFlight prep — test + build + cap:sync.
 * Archive / Upload must run on Mac (see scripts/testflight-archive-mac.sh).
 */
import { execSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { canonicalApiOrigin, readProductPolicy, validateBuildNumber } from './lib/ios-release-policy.mjs'

const root = join(import.meta.dirname, '..')
const pbxproj = join(root, 'ios/App/App.xcodeproj/project.pbxproj')
const EXPECTED_BUILD = process.env.IOS_BUILD_NUMBER?.trim()
const productPolicy = readProductPolicy(root)

function run(cmd, opts = {}) {
  console.log(`\n> ${cmd}`)
  execSync(cmd, { stdio: 'inherit', cwd: root, ...opts })
}

function checkFeatureFlag() {
  const val = process.env.NEXT_PUBLIC_NUTRITION_ACCURACY_V1
  if (val === 'true') {
    console.warn('[WARN] NEXT_PUBLIC_NUTRITION_ACCURACY_V1=true — photo confirm UI will be enabled in this build.')
  } else {
    console.log('[OK] NEXT_PUBLIC_NUTRITION_ACCURACY_V1 is not true (legacy photo flow)')
  }
}

function checkIosBuildNumber() {
  const text = readFileSync(pbxproj, 'utf8')
  validateBuildNumber(text, EXPECTED_BUILD)
  console.log(`[OK] iOS CURRENT_PROJECT_VERSION = ${EXPECTED_BUILD}`)
}

function checkCapacitorServer() {
  const cfgPath = join(root, 'ios/App/App/capacitor.config.json')
  if (!existsSync(cfgPath)) {
    throw new Error('capacitor.config.json not found after cap sync')
  }
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
  if (cfg.webDir !== 'out' || cfg.server?.url) {
    throw new Error('local-hybrid requires webDir=out and no server.url')
  }
  console.log('[OK] Capacitor local hybrid — webDir=out, no server.url')

  if (!cfg.packageClassList?.includes('PurchasesPlugin')) {
    console.error('[FAIL] capacitor.config.json missing PurchasesPlugin in packageClassList')
    console.error('       Run: npx cap sync ios — then archive again')
    process.exit(1)
  }
  console.log('[OK] capacitor.config.json includes PurchasesPlugin')
}

console.log('=== TestFlight prep ===\n')
console.log(`Product policy: ${productPolicy.freeAccess ? 'free access' : 'paid access'}`)
if (process.env.IOS_BUILD_TARGET && process.env.IOS_BUILD_TARGET !== 'local-hybrid') {
  throw new Error('Release prep only supports local-hybrid; the historical remote-wrapper release path is retired')
}

checkFeatureFlag()
checkIosBuildNumber()

const buildEnv = {
  ...process.env,
  IOS_BUILD_TARGET: 'local-hybrid',
  NEXT_PUBLIC_API_BASE_URL: canonicalApiOrigin(process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_APP_URL),
  NEXT_PUBLIC_NUTRITION_ACCURACY_V1: process.env.NEXT_PUBLIC_NUTRITION_ACCURACY_V1 ?? 'false',
}

run('node --test scripts/tests/ios-release-policy.test.mjs')
run('npm test')
run('npm run build:ios-local', { env: buildEnv })
run('npm run cap:sync', { env: buildEnv })
checkCapacitorServer()
run('npm run preflight:ios-local', { env: buildEnv })

console.log('\n=== Prep complete ===')
console.log('Next (Mac + Xcode):')
console.log(`  IOS_BUILD_NUMBER=${EXPECTED_BUILD} bash scripts/testflight-archive-mac.sh`)
console.log('Or: open ios/App/App.xcodeproj → Product → Archive → Upload')
console.log('\nThis prepares local assets only; Archive, signing, upload, runtime QA and submitting for review are still required.')
if (productPolicy.freeAccess) {
  console.log('Free app access does not prove historical Apple/Stripe renewals have stopped; verify those providers separately.')
}
