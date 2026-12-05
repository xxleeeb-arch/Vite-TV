import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const androidDir = path.join(root, 'android')
const isWindows = process.platform === 'win32'
const wrapper = path.join(androidDir, isWindows ? 'gradlew.bat' : 'gradlew')

if (!existsSync(wrapper)) {
  console.error('Gradle wrapper not found: ' + wrapper)
  process.exit(1)
}

if (!isWindows) {
  chmodSync(wrapper, 0o755)
}

const result = spawnSync(wrapper, ['assembleDebug', '--no-daemon'], {
  cwd: androidDir,
  stdio: 'inherit',
  shell: isWindows,
})

process.exit(result.status ?? 1)
