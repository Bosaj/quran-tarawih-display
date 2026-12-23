// A screen of its own, from the link that `npm run lan` prints for a TV or a Raspberry Pi. Starts the
// server itself, opens the link through the network address as another device would, and plays the technician.
//   npm run build && CHROME=... node e2e/kiosk.mjs
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'

const PORT = Number(process.env.PORT ?? 8792)
const OUT = process.env.OUT ?? 'e2e/out'
mkdirSync(OUT, { recursive: true })
const results = []
const errors = []
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** Starts the server and returns what it prints. */
async function lan(cwd, env = {}, args = []) {
  const child = spawn(process.execPath, [resolve('tools/lan-server.mjs'), ...args], { cwd, env: { ...process.env, PORT: String(PORT), LAN_KEY: '', ...env } })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  for (let i = 0; i < 50 && !out.includes('Only these links'); i++) await wait(100)
  return { out, stop: () => new Promise((r) => (child.once('exit', r), child.kill())) }
}
const keyIn = (out) => out.match(/\?k=([\w-]+)/)?.[1]

// The key: made here, never a fixed one, the same the next night, and replaced on request
const tmp = mkdtempSync(join(tmpdir(), 'tarawih-lan-'))
mkdirSync(join(tmp, 'dist'))
writeFileSync(join(tmp, 'dist', 'index.html'), 'ok')
const keys = []
for (const args of [[], [], ['--new-key']]) {
  const s = await lan(tmp, {}, args)
  keys.push(keyIn(s.out))
  await s.stop()
}
check('the pairing key is kept for the next night', keys[0]?.length === 12 && keys[0] === keys[1])
check('--new-key replaces it', keys[2]?.length === 12 && keys[2] !== keys[0])
check('the key is in the file, not in the repository', readFileSync(join(tmp, '.lan-key'), 'utf8').trim() === keys[2])
rmSync(tmp, { recursive: true, force: true })

let server = await lan('.', { LAN_KEY: 'e2e-kiosk-key' })
const link = server.out.match(/http:\S+#\/screen\?kiosk=1/)?.[0] ?? `http://127.0.0.1:${PORT}/?k=e2e-kiosk-key#/screen?kiosk=1`
check('the server prints a link for the screen', /TV or Raspberry Pi: +http:\S+#\/screen\?kiosk=1/.test(server.out) || !Object.values(networkInterfaces()).flat().some((a) => a.family === 'IPv4' && !a.internal))

// The technician's side of the relay
const base = { riwaya: 'warsh', ayah: -1, token: 0, status: 'locked', blank: false, translation: 'none', showNext: false, mosque: 'مسجد الأندلس' }
let ws
const connect = () =>
  new Promise((ok, no) => {
    ws = new WebSocket(`ws://127.0.0.1:${PORT}/link?k=e2e-kiosk-key`)
    ws.onopen = ok
    ws.onerror = no
  })
const send = (patch) => ws.send(JSON.stringify({ type: 'state', state: { ...base, ...patch } }))
await connect()

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const open = async (options = '', viewport = { width: 1920, height: 1080 }) => {
  const page = await (await browser.newContext({ viewport, locale: 'en-US' })).newPage()
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  await page.goto(link + options, { waitUntil: 'networkidle' })
  return page
}
const look = (page) =>
  page.evaluate(() => {
    const g = (s) => getComputedStyle(document.querySelector(s))
    return { bg: g('.screen').backgroundColor, read: g('.word-read').color, verse: parseFloat(g('.ayah-box p').fontSize), surah: parseFloat(g('.screen-surah').fontSize) }
  })

const tv = await open()
check('the link opens the display, with no technician controls', (await tv.getByTestId('screen-idle').count()) === 1 && (await tv.getByRole('button').count()) === 0)
send({})
await tv.getByText('مسجد الأندلس').waitFor({ timeout: 5000 })
check('it waits in Arabic with the mosque name', /[\u0600-\u06ff]/.test(await tv.locator('.screen-idle-title').textContent()))
await tv.screenshot({ path: `${OUT}/kiosk-idle.png` })

const corpus = JSON.parse(readFileSync('public/data/warsh.json', 'utf8'))
const ayahs = corpus.ayahs
const at = (s, a) => ayahs.findIndex((r) => r[0] === s && r[1] === a)
send({ ayah: at(67, 3), token: 5 })
await tv.locator('[data-ref="67:3"]').waitFor({ timeout: 10000 })
check('it shows the verse the technician sends', true, '67:3')
await tv.waitForTimeout(700)
const themes = {}
for (const theme of ['oled', 'emerald', 'mushaf']) {
  themes[theme] = await look(tv)
  await tv.screenshot({ path: `${OUT}/kiosk-${theme}.png` })
  await tv.keyboard.press('t')
  await tv.waitForTimeout(400)
}
check('each theme has its own colours', new Set(Object.values(themes).map((t) => t.bg)).size === 3 && themes.mushaf.read !== themes.oled.read, Object.values(themes).map((t) => t.bg).join(' '))

const small = await look(tv)
for (let i = 0; i < 10; i++) await tv.keyboard.press('+')
await tv.waitForTimeout(400)
const big = await look(tv)
check('+ makes the headings larger', big.surah > small.surah * 1.4, `${Math.round(small.surah)} → ${Math.round(big.surah)}px`)
send({ ayah: at(112, 2), token: 1 })
await tv.locator('[data-ref="112:2"]').waitFor()
await tv.waitForTimeout(300)
const shortBig = (await look(tv)).verse
for (let i = 0; i < 10; i++) await tv.keyboard.press('-')
await tv.waitForTimeout(400)
const shortNormal = (await look(tv)).verse
check('+ makes a short verse larger', shortBig > shortNormal * 1.15, `${Math.round(shortNormal)} → ${Math.round(shortBig)}px`)

// Every letter stays inside the screen: the widest words, on the shapes of screen a mosque has
const widest = ayahs
  .map((r, i) => [i, Math.max(...r[4].split(/\s+/).map((w) => w.replace(/[^\u0621-\u064a\u0671]/g, '').length)), r[4].length])
  .filter(([, , length]) => length < 90)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 12)
  .map(([i]) => i)
let cut = []
for (const [name, viewport] of [['16:9', { width: 1280, height: 720 }], ['4:3', { width: 1024, height: 768 }], ['portrait', { width: 1080, height: 1920 }]]) {
  for (const scale of [100, 150]) {
    const page = await open(`&scale=${scale}`, viewport)
    for (const i of [...widest, at(2, 281)]) {
      send({ ayah: i, token: 1 })
      await page.locator(`[data-ref="${ayahs[i][0]}:${ayahs[i][1]}"]`).waitFor()
      await page.waitForTimeout(60)
      const out = await page.evaluate(() => {
        const box = document.querySelector('.ayah-box').getBoundingClientRect()
        const p = document.querySelector('.ayah-box p')
        const words = [...p.querySelectorAll('span')].map((s) => s.getBoundingClientRect())
        return Math.max(...words.map((r) => Math.max(box.left - r.left, r.right - box.right)), p.scrollHeight - box.height)
      })
      if (out > 2) cut.push(`${name} ${scale}% ${ayahs[i][0]}:${ayahs[i][1]} by ${Math.round(out)}px`)
    }
    await page.context().close()
  }
}
check('no word is cut at the edge, on wide, square and upright screens, at 100% and 150%', cut.length === 0, cut.slice(0, 6).join(', '))

// The translation and the next ayah show their last word too, even for the longest ayat
const long = ayahs.map((r, i) => [i, r[4].length]).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([i]) => i)
const hidden = []
let smallest = Infinity
for (const [name, viewport] of [['16:9', { width: 1920, height: 1080 }], ['4:3', { width: 1024, height: 768 }]]) {
  const page = await open('', viewport)
  for (const translation of ['fr', 'en']) {
    for (const i of long) {
      send({ ayah: i, token: 1, translation, showNext: true })
      await page.locator(`[data-ref="${ayahs[i][0]}:${ayahs[i][1]}"]`).waitFor()
      send({ ayah: i - 1, token: 1, translation, showNext: true })
      await page.locator(`[data-ref="${ayahs[i - 1][0]}:${ayahs[i - 1][1]}"] .screen-next`).waitFor()
      const nextOut = await page.evaluate(() => ((e) => e.scrollHeight - e.clientHeight)(document.querySelector('.screen-next')))
      send({ ayah: i, token: 1, translation, showNext: true })
      await page.locator(`[data-ref="${ayahs[i][0]}:${ayahs[i][1]}"] .screen-translation`).waitFor()
      const [out, size] = await page.evaluate(() => ((e) => [e.scrollHeight - e.clientHeight, parseFloat(getComputedStyle(e).fontSize) / innerHeight])(document.querySelector('.screen-translation')))
      smallest = Math.min(smallest, size)
      if (nextOut > 1 || out > 1) hidden.push(`${name} ${translation} ${ayahs[i][0]}:${ayahs[i][1]} (${nextOut}, ${out})`)
    }
  }
  if (name === '16:9') await page.screenshot({ path: `${OUT}/kiosk-long.png` })
  await page.context().close()
}
check('no translation and no next ayah loses its end', hidden.length === 0, hidden.slice(0, 5).join(', ') || `smallest type ${(smallest * 100).toFixed(1)}% of the height`)

// The small shift against marks must not add scroll bars
await tv.evaluate(() => (document.querySelector('.screen > div').style.transform = 'translate(2px, 2px)'))
check('the protection shift adds no scroll bar', await tv.evaluate(() => { const e = document.scrollingElement; return e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight }))

// The mosque computer restarts in the middle of the prayer: the screen keeps its verse, then follows again
await server.stop()
await tv.waitForTimeout(500)
check('the verse stays when the computer goes away', (await tv.getByTestId('screen-ayah').count()) === 1)
server = await lan('.', { LAN_KEY: 'e2e-kiosk-key' })
await connect()
await tv.waitForTimeout(3500)
send({ ayah: at(36, 1), token: 1 })
await tv.locator('[data-ref="36:1"]').waitFor({ timeout: 6000 }).then(
  () => check('it follows again after the computer restarts', true),
  () => check('it follows again after the computer restarts', false),
)

console.log(results.join('\n'))
console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} passed`)
console.log('page errors:', errors)
ws.close()
await browser.close()
await server.stop()
if (results.some((r) => r.startsWith('FAIL')) || errors.length) process.exit(1)
