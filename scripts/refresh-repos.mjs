// Refreshes data/colony.json from GitHub, with no access to your Mac. The scheduled Action runs it.
//
// - Every public repo of the owner gets (or keeps) a home; new repos appear as tents.
// - Private repos and agent sessions stay as last pushed by `npm run live` (an Action can't see either).
//   Give the Action a token that can read your private repos (a repo secret named COLONY_TOKEN) and
//   private repos refresh too.
// - Sessions age honestly: one that said "working" hours ago now says idle, and after three quiet days
//   it's asleep, so the page never claims an agent is busy when nobody has pushed news of it.
//
// Run: GITHUB_TOKEN=… node scripts/refresh-repos.mjs   (env OWNER defaults to the repo's owner)
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const FILE = path.join(ROOT, 'data', 'colony.json')
const OWNER = process.env.OWNER || (process.env.GITHUB_REPOSITORY || 'mohammedraiyan1/').split('/')[0]
const TOKEN = process.env.COLONY_TOKEN || process.env.GITHUB_TOKEN || ''
const TIERS = [[60, 'palace'], [20, 'fort'], [5, 'majlis'], [0, 'tent']]
const STALE_MS = 3 * 24 * 3600e3, QUIET_MS = 30 * 60e3

const C = JSON.parse(await fs.readFile(FILE, 'utf8'))
const now = Date.now()

async function gh(url) {
  const r = await fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'colony-refresh', ...(TOKEN && { authorization: `Bearer ${TOKEN}` }) } })
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}
// With a token that belongs to the owner, /user/repos also lists private repos; otherwise public only.
async function listRepos() {
  const mine = process.env.COLONY_TOKEN ? 'https://api.github.com/user/repos?affiliation=owner&' : `https://api.github.com/users/${OWNER}/repos?type=owner&`
  const out = []
  for (let page = 1; page < 20; page++) {
    const batch = await gh(`${mine}per_page=100&page=${page}`)
    out.push(...batch)
    if (batch.length < 100) break
  }
  return out
}

let changed = false
try {
  const repos = await listRepos()
  const byKey = new Map(C.homes.map((h) => [h.key.toLowerCase(), h]))
  for (const r of repos) {
    const key = `gh:${r.owner?.login || OWNER}/${r.name}`
    const repo = { name: r.name, owner: r.owner?.login || OWNER, fork: r.fork, private: r.private, pushedAt: Date.parse(r.pushed_at) || 0, lang: r.language || '', url: r.html_url }
    let h = byKey.get(key.toLowerCase())
    if (!h) { h = { key, sessions: 0, lastActivityAt: 0, bots: [], name: r.name, kind: r.fork ? 'fork' : 'repo', repo, tier: 'tent', awake: 0 }; C.homes.push(h); byKey.set(key.toLowerCase(), h) }
    else h.repo = { ...h.repo, ...repo }
    h.name = r.name
  }
  C.reposError = ''
  changed = true
} catch (e) {
  console.warn('repo refresh failed, keeping the last list:', e.message)
  C.reposError = String(e.message).slice(0, 120)
}

// Age the sessions against the clock, then recount.
for (const h of C.homes) {
  for (const b of h.bots) {
    const quiet = now - (b.lastActivityAt || 0)
    if (b.status === 'waiting') continue // it stays up until it's answered, as in scan.mjs
    if (quiet > STALE_MS) b.status = 'sleeping'
    else if (quiet > QUIET_MS && (b.status === 'working' || b.status === 'celebrating')) b.status = 'idle'
  }
  h.awake = h.bots.filter((b) => b.status !== 'sleeping').length
  h.tier = TIERS.find(([n]) => h.sessions >= n)[1]
}
C.homes.sort((a, b) => b.awake - a.awake || b.sessions - a.sessions || b.lastActivityAt - a.lastActivityAt || (b.repo?.pushedAt || 0) - (a.repo?.pushedAt || 0))
const all = C.homes.flatMap((h) => h.bots), count = (s) => all.filter((b) => b.status === s).length
C.counts = { homes: C.homes.length, repos: C.homes.filter((h) => h.repo).length, sessions: all.length, awake: all.length - count('sleeping'),
  working: count('working'), waiting: count('waiting'), blocked: count('blocked'), celebrating: count('celebrating') }
C.generatedAt = now
C.refreshedBy = 'github-action'
await fs.writeFile(FILE, JSON.stringify(C))
console.log(`refresh: ${C.counts.homes} homes (${changed ? 'repo list updated' : 'repo list kept'}), ${C.counts.awake}/${C.counts.sessions} sessions awake`)
