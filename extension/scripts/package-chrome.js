// Zips dist-chrome into huh-chrome.zip. Run with `npm run package:chrome`, then attach the zip
// to a GitHub release. The website links to it by name in the latest release, so keep the name.
import { execFileSync } from 'child_process'
import { cpSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

const root = resolve(import.meta.dirname, '..')
const work = mkdtempSync(join(tmpdir(), 'huh-'))

// Unzips to one folder with an obvious name to pick in "Load unpacked"
cpSync(join(root, 'dist-chrome'), join(work, 'huh-chrome'), { recursive: true })
const zip = join(work, 'huh-chrome.zip')
// Windows' own tar writes zips; the one in Git Bash doesn't
if (process.platform === 'win32') {
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', work, 'huh-chrome'])
} else {
  execFileSync('zip', ['-qr', zip, 'huh-chrome'], { cwd: work })
}
cpSync(zip, join(root, 'huh-chrome.zip'))
rmSync(work, { recursive: true })
console.log('✔  extension/huh-chrome.zip written')
