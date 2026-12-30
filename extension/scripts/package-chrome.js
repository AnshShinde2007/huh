// Zips dist-chrome for the download button on the website.
// Run with `npm run release:chrome`, then redeploy the site.
import { execFileSync } from 'child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

const root = resolve(import.meta.dirname, '..')
const downloads = resolve(root, '../landing/public/downloads')
const work = mkdtempSync(join(tmpdir(), 'huh-'))

// Unzips to one folder with an obvious name to pick in "Load unpacked"
cpSync(join(root, 'dist-chrome'), join(work, 'huh-chrome'), { recursive: true })
mkdirSync(downloads, { recursive: true })
const zip = join(work, 'huh-chrome.zip')
// Windows' own tar writes zips; the one in Git Bash doesn't
if (process.platform === 'win32') {
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', work, 'huh-chrome'])
} else {
  execFileSync('zip', ['-qr', zip, 'huh-chrome'], { cwd: work })
}
cpSync(zip, join(downloads, 'huh-chrome.zip'))
rmSync(work, { recursive: true })
console.log('✔  landing/public/downloads/huh-chrome.zip written')
