// Runs the built app on the mosque's network, for a phone remote and for a screen of its own (TV, Raspberry Pi).
//   npm run build && npm run lan
//   npm run lan -- --new-key        change the pairing key: every phone and screen needs its new link
// Serves dist/ and relays messages between pages over a WebSocket at /link. Nothing leaves the network.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT ?? 8787)
// Pairing key: only pages opened from the printed links can drive the screen. Anyone else on the
// mosque Wi-Fi, or a web page in someone's browser, is refused. The key is made on this computer and
// kept in .lan-key (never in git), so the mosque's screen still connects the next night.
const KEY_FILE = '.lan-key'
function pairingKey() {
  if (process.env.LAN_KEY) return process.env.LAN_KEY
  const saved = existsSync(KEY_FILE) && !process.argv.includes('--new-key') ? readFileSync(KEY_FILE, 'utf8').trim() : ''
  if (saved.length >= 12) return saved
  const key = randomBytes(9).toString('base64url')
  writeFileSync(KEY_FILE, key + '\n', { mode: 0o600 })
  return key
}
const KEY = pairingKey()
const sameKey = (k) => typeof k === 'string' && k.length === KEY.length && timingSafeEqual(Buffer.from(k), Buffer.from(KEY))
const ROOT = join(process.cwd(), 'dist')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' }

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('dist/ is missing: run "npm run build" first.')
  process.exit(1)
}

const server = createServer((req, res) => {
  // As on the hosted site (vercel.json). Without these two, the browser gives the recognition a single
  // processor core: 4 to 9 seconds for a window instead of 1.4, so it falls behind the imam.
  res.setHeader('cross-origin-opener-policy', 'same-origin')
  res.setHeader('cross-origin-embedder-policy', 'credentialless')
  let path
  try {
    path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  } catch {
    // A malformed URL such as /%zz must not stop the relay in the middle of prayer
    res.statusCode = 400
    res.end('Bad request')
    return
  }
  if (path === '/lan.json') {
    res.setHeader('content-type', 'application/json')
    res.end('{"lan":true}')
    return
  }
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path))
  if (!file.startsWith(ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.statusCode = 404
    res.end('Not found')
    return
  }
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
  createReadStream(file).pipe(res)
})

server.on('clientError', (_err, socket) => socket.destroy())

const wss = new WebSocketServer({
  server,
  path: '/link',
  maxPayload: 64 * 1024,
  verifyClient: ({ origin, req }) => {
    // A page from another site can't connect, even from a browser on this network
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return false
      } catch {
        return false
      }
    }
    return sameKey(new URL(req.url, 'http://x').searchParams.get('k'))
  },
})
wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    for (const peer of wss.clients) if (peer !== ws && peer.readyState === 1) peer.send(data.toString())
  })
})

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use: the server may already be running. Close it, or choose another port with PORT=8788.` : e)
  process.exit(1)
})

server.listen(PORT, () => {
  console.log(`Technician (on this computer, for the microphone):\n  http://localhost:${PORT}/?k=${KEY}`)
  for (const [name, list] of Object.entries(networkInterfaces())) {
    // networks that exist only inside this computer: a phone or a TV can't reach them
    if (/^(vEthernet|VMware|VirtualBox|docker|br-|veth|virbr)/i.test(name)) continue
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue
      const base = `http://${a.address}:${PORT}/?k=${KEY}`
      console.log(`On the network "${name}":\n  Phone remote:           ${base}#/remote\n  TV or Raspberry Pi:     ${base}#/screen?kiosk=1`)
    }
  }
  console.log('Only these links can control the screen. To change the key: npm run lan -- --new-key')
})
