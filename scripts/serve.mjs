// Serves the colony locally: npm run serve → http://localhost:8080
// Plain static files, with the live data never cached so the page sees each scan.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT) || 8080
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.wav': 'audio/wav', '.ico': 'image/x-icon' }

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '') || 'index.html'
  const file = path.join(ROOT, rel)
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403).end(); return }
  try {
    const body = await fs.readFile((await fs.stat(file)).isDirectory() ? path.join(file, 'index.html') : file)
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': rel.startsWith('data/') ? 'no-store' : 'no-cache' })
    res.end(body)
  } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found') }
}).listen(PORT, () => console.log(`colony on http://localhost:${PORT}`))
