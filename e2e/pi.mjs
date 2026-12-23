// The Raspberry Pi scripts, run for real in an empty home folder: setup, start before the mosque computer
// is on, open the display, open it again after a crash, remove. Only `sudo` and `raspi-config` are stand-ins.
//   npm run build && CHROME=... xvfb-run node e2e/pi.mjs        (on Windows: BASH=<Git Bash>, no xvfb-run)
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const BASH = process.env.BASH_PATH ?? 'bash'
const CHROME = process.env.CHROME ?? chromium.executablePath()
const PORT = 8793
const DEBUG_PORT = 9333
const LINK = `http://127.0.0.1:${PORT}/?k=e2e-pi-key#/screen?kiosk=1&theme=emerald`
const results = []
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const windows = process.platform === 'win32'
const unix = (p) => (windows ? p.replaceAll('\\', '/').replace(/^([A-Z]):/i, (_, d) => `/${d.toLowerCase()}`) : p)

const home = mkdtempSync(join(tmpdir(), 'tarawih-pi-'))
const bin = join(home, 'stand-ins')
mkdirSync(bin)
const standIn = (name, body) => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`)
  chmodSync(join(bin, name), 0o755)
}
standIn('sudo', 'exec "$@"')
standIn('raspi-config', `echo "$@" >>"${unix(home)}/raspi-config.log"`)
standIn('apt-get', `echo "$@" >>"${unix(home)}/apt.log"`)
standIn('chromium', `exec "${unix(CHROME)}" "$@"`)
if (windows) standIn('id', 'echo 1000')
const env = { ...process.env, HOME: unix(home), CHROMIUM_EXTRA: `--remote-debugging-port=${DEBUG_PORT} --no-sandbox --test-type` }
// put the stand-ins first inside bash: Windows would translate PATH on the way in
const sh = (script, ...args) => [BASH, ['-c', `PATH="${unix(bin)}:$PATH"; exec bash "$@"`, 'sh', script, ...args], { env, encoding: 'utf8' }]
const setup = (...args) => spawnSync(...sh('rpi/setup-kiosk.sh', ...args))

const bad = [setup(), setup('https://example.com/'), setup('http://10.0.0.5:8787/?k=abc#/remote'), setup(`${LINK}" --renderer-cmd="x`)]
check('setup refuses anything but a screen link', bad.every((r) => r.status === 1 && !existsSync(join(home, '.config/tarawih'))), bad.map((r) => r.status).join(' '))

const done = setup(LINK)
const saved = join(home, '.config/tarawih/screen-link')
const launcher = join(home, '.local/bin/tarawih-screen')
const autostart = join(home, '.config/autostart/tarawih-screen.desktop')
check('setup finishes', done.status === 0, done.status ? done.stderr : '')
check('it keeps the link, readable by this user only', readFileSync(saved, 'utf8').trim() === LINK && (windows || (statSync(saved).mode & 0o077) === 0))
check('the desktop starts the display at login', readFileSync(autostart, 'utf8').includes(`Exec=${unix(launcher)}`) && existsSync(launcher))
check('it turns screen blanking off', readFileSync(join(home, 'raspi-config.log'), 'utf8').trim() === 'nonint do_blanking 1')
check('it does not reinstall Chromium', !existsSync(join(home, 'apt.log')))

const debug = () => fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`).then((r) => r.ok).catch(() => false)
const until = async (test, seconds) => {
  for (let i = 0; i < seconds * 4; i++) {
    if (await test()) return true
    await wait(250)
  }
  return false
}
if (await debug()) throw new Error(`Port ${DEBUG_PORT} is in use: a browser from an earlier run is still open.`)
const connect = () => chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`, { timeout: 15000 })
const closeBrowser = async (browser) => (await browser.newBrowserCDPSession()).send('Browser.close').catch(() => {})
const seen = async () => {
  const browser = await connect()
  const page = browser.contexts()[0].pages().find((p) => p.url().includes('/screen'))
  await page?.getByTestId('screen-idle').waitFor({ timeout: 15000 })
  const whole = () => Math.abs(innerWidth - screen.width) <= 1 && Math.abs(innerHeight - screen.height) <= 1
  const full = await page?.waitForFunction(whole, undefined, { timeout: 5000 }).then(() => true, () => false)
  const v = await page?.evaluate(() => ({ theme: document.querySelector('.screen')?.dataset.theme, buttons: document.querySelectorAll('button').length, window: `${innerWidth}×${innerHeight}`, screen: `${screen.width}×${screen.height}` }))
  return { browser, v: { ...v, full } }
}

// The Pi is on before the mosque computer
const kiosk = spawn(...((c) => [c[0], c[1], { ...c[2], stdio: 'ignore', detached: !windows }])(sh(unix(launcher))))
let server
try {
  await wait(2500)
  check('it waits while the mosque computer is off', !(await debug()))
  server = spawn(process.execPath, ['tools/lan-server.mjs'], { env: { ...process.env, PORT: String(PORT), LAN_KEY: 'e2e-pi-key' }, stdio: 'ignore' })
  check('it opens the browser when the computer comes on', await until(debug, 30))
  const first = await seen()
  check('the display fills the screen, with its theme and no controls', first.v.theme === 'emerald' && first.v.buttons === 0 && first.v.full, JSON.stringify(first.v))

  // The browser crashes in the middle of the prayer
  await closeBrowser(first.browser)
  check('the browser is gone', await until(async () => !(await debug()), 10))
  check('it comes back by itself', await until(debug, 20))
  const second = await seen()
  check('with the same display', second.v.theme === 'emerald' && second.v.buttons === 0)
} catch (e) {
  check('no error on the way', false, String(e).slice(0, 300))
} finally {
  // never leave a full-screen window behind: the launcher first, or it would open another one
  if (windows) {
    const stop = `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.Name -in 'bash.exe','chrome.exe' -and $_.CommandLine -like '*${home.split(/[\\/]/).at(-1)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
    spawnSync('powershell', ['-NoProfile', '-Command', stop])
  } else process.kill(-kiosk.pid)
  server?.kill()
}

const removed = setup('--remove')
check('--remove takes it away', removed.status === 0 && ![saved, launcher, autostart].some(existsSync))
await wait(1000)
try {
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
} catch {
  console.log('left behind:', home)
}

console.log(results.join('\n'))
console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} passed`)
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
