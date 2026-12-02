// Xcode resolves these local packages from project-owned, product-named directories.
// Capacitor regenerates its manifest during both cap update ios and cap sync ios.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

if (process.env.CAPACITOR_PLATFORM_NAME && process.env.CAPACITOR_PLATFORM_NAME !== 'ios') {
  process.exit(0)
}

const plugins = {
  CapacitorApp: '@capacitor/app',
  CapacitorBarcodeScanner: '@capacitor/barcode-scanner',
  CapacitorCamera: '@capacitor/camera',
  CapacitorLocalNotifications: '@capacitor/local-notifications',
  CapacitorSplashScreen: '@capacitor/splash-screen',
  CapacitorStatusBar: '@capacitor/status-bar',
  RevenuecatPurchasesCapacitor: '@revenuecat/purchases-capacitor',
}
const project = join(process.cwd(), 'ios', 'App')
const manifestPath = join(project, 'CapApp-SPM', 'Package.swift')
const nativePlugins = join(project, 'NativePlugins')
const manifest = readFileSync(manifestPath, 'utf8')
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
mkdirSync(nativePlugins, { recursive: true })

// Keep a complete prior package available if a copy or replacement fails.
function refreshPackage(source, destination) {
  const staging = mkdtempSync(join(nativePlugins, '.stage-'))
  const replacement = join(staging, 'new')
  const previous = join(staging, 'previous')
  mkdirSync(replacement)
  try {
    for (const file of ['Package.swift', 'LICENSE', 'package.json', 'ios']) {
      cpSync(join(source, file), join(replacement, file), { recursive: true, dereference: true })
    }
    if (existsSync(destination)) renameSync(destination, previous)
    try {
      renameSync(replacement, destination)
    } catch (error) {
      if (existsSync(previous)) renameSync(previous, destination)
      throw error
    }
  } finally {
    rmSync(staging, { force: true, recursive: true })
  }
}

const packages = /\.package\(name: "([^"]+)", path: "[^"]+"/g
const updated = manifest.replace(packages, (dependency, product) => {
  const module = plugins[product]
  if (!module) return dependency

  const destination = join(nativePlugins, product)
  const source = join('node_modules', module)
  const metadata = readFileSync(join(source, 'package.json'), 'utf8')
  const installed = JSON.parse(metadata)
  if (installed.version !== lock.packages[source]?.version || installed.name !== module) {
    throw new Error(`Install the locked version of ${module} before syncing iOS`)
  }
  const previousMetadata = join(destination, 'package.json')
  if (!existsSync(previousMetadata) || readFileSync(previousMetadata, 'utf8') !== metadata ||
      !existsSync(join(destination, 'Package.swift')) || !existsSync(join(destination, 'ios', 'Sources'))) {
    refreshPackage(source, destination)
  }
  return `.package(name: "${product}", path: "../NativePlugins/${product}"`
})

if (updated !== manifest) writeFileSync(manifestPath, updated)
