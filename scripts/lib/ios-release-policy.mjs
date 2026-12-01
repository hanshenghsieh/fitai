import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

export const BUILD_MANIFEST = 'betterbit-build.json'

// Keep the product flag in one place without requiring a TypeScript loader for
// release scripts. Anything other than an explicit boolean fails closed.
export function parseFreeAccessPolicy(source) {
  const matches = [...source.matchAll(/^export const BETTERBIT_FREE_ACCESS = (true|false)\s*;?\s*$/gm)]
  if (matches.length !== 1) throw new Error('Expected one literal BETTERBIT_FREE_ACCESS boolean in src/lib/free-access.ts')
  return matches[0][1] === 'true'
}

export function readProductPolicy(root) {
  const source = readFileSync(join(root, 'src/lib/free-access.ts'), 'utf8')
  return {
    freeAccess: parseFreeAccessPolicy(source),
    policyHash: createHash('sha256').update(source).digest('hex'),
  }
}

export function canonicalApiOrigin(value) {
  let url
  try {
    url = new URL(value?.trim())
  } catch {
    throw new Error('NEXT_PUBLIC_API_BASE_URL must be an absolute HTTPS origin')
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('NEXT_PUBLIC_API_BASE_URL must be an HTTPS origin without credentials, path, query or fragment')
  }
  if (url.hostname === 'betterbit.app') url.hostname = 'www.betterbit.app'
  return url.origin
}

export function validateIapEnvironment(env, freeAccess) {
  if (freeAccess) return []
  const errors = []
  if (env.NEXT_PUBLIC_APPLE_IAP_ENABLED?.trim() !== 'true') errors.push('NEXT_PUBLIC_APPLE_IAP_ENABLED must be true')
  if (!env.NEXT_PUBLIC_REVENUECAT_IOS_API_KEY?.trim().startsWith('appl_')) errors.push('NEXT_PUBLIC_REVENUECAT_IOS_API_KEY must be present and use an appl_ public key')
  if (env.NEXT_PUBLIC_APPLE_IAP_PRODUCT_ID?.trim() !== 'betterbit_pro_monthly') errors.push('NEXT_PUBLIC_APPLE_IAP_PRODUCT_ID must equal betterbit_pro_monthly')
  if (env.NEXT_PUBLIC_APPLE_IAP_ENTITLEMENT_ID?.trim() !== 'premium') errors.push('NEXT_PUBLIC_APPLE_IAP_ENTITLEMENT_ID must equal premium')
  return errors
}

export function validateBuildNumber(projectText, expected) {
  if (!/^[1-9]\d*$/.test(expected ?? '')) {
    throw new Error('Set IOS_BUILD_NUMBER to the build number verified against App Store Connect; no historical default is used')
  }
  const versions = [...new Set([...projectText.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map(match => match[1]))]
  if (versions.length !== 1 || versions[0] !== expected) {
    throw new Error(`Expected CURRENT_PROJECT_VERSION = ${expected}, got ${versions.join(', ') || 'none'}`)
  }
  return expected
}

export function assetHashes(directory) {
  const result = {}
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (/\.(?:html|js|css)$/.test(entry.name)) {
        result[relative(directory, file).replace(/\\/g, '/')] = createHash('sha256').update(readFileSync(file)).digest('hex')
      }
    }
  }
  walk(directory)
  return result
}

export function validateBuildManifest(manifest, { freeAccess, policyHash, apiOrigin }) {
  const errors = []
  if (manifest.schemaVersion !== 1 || manifest.target !== 'ios-local') errors.push('missing or unsupported iOS local build manifest')
  if (manifest.freeAccess !== freeAccess || manifest.policyHash !== policyHash) errors.push('bundle product policy differs from current source; rebuild')
  if (manifest.apiOrigin !== apiOrigin) errors.push('bundle API origin differs from release configuration; rebuild')
  if (!manifest.assets?.['index.html'] || typeof manifest.assets !== 'object' || Array.isArray(manifest.assets)) errors.push('manifest has no exported asset hashes')
  return errors
}

export function verifyAssetHashes(expected, actual, { allowAdditional = false } = {}) {
  const errors = []
  for (const [path, hash] of Object.entries(expected)) {
    if (actual[path] !== hash) errors.push(path)
  }
  if (!allowAdditional) {
    for (const path of Object.keys(actual)) {
      if (!(path in expected)) errors.push(path)
    }
  }
  return errors
}
