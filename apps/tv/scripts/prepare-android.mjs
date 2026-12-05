import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function run(args) {
  const result = spawnSync('npx', ['--no-install', ...args], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

if (!existsSync(path.join(root, 'android'))) {
  run(['cap', 'add', 'android'])
}
run(['cap', 'sync', 'android'])

const manifestPath = path.join(root, 'android/app/src/main/AndroidManifest.xml')
const original = readFileSync(manifestPath, 'utf8')
let xml = original

if (!xml.includes('android.software.leanback')) {
  xml = xml.replace(
    /(<manifest[^>]*>)/,
    '$1\n    <uses-feature android:name="android.software.leanback" android:required="false" />\n    <uses-feature android:name="android.hardware.touchscreen" android:required="false" />',
  )
}

if (!xml.includes('LEANBACK_LAUNCHER')) {
  xml = xml.replace(
    /(<category\s+android:name="android\.intent\.category\.LAUNCHER"\s*\/>)/,
    '$1\n                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />',
  )
}

if (!xml.includes('usesCleartextTraffic')) {
  xml = xml.replace('<application', '<application\n        android:usesCleartextTraffic="true"')
}

if (xml !== original) {
  writeFileSync(manifestPath, xml)
}
