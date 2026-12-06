// Feeds the colony with real data: the coding-agent sessions on this machine and your GitHub repos.
//
// Every few seconds it asks the Bot Crossing scanner (MIT, read-only: it never writes to any agent
// harness's files) for the agent threads on this machine, matches each thread's folder to one of
// your GitHub repos, and writes data/colony.json for the page to poll. The repo list comes from the
// `gh` CLI you're already logged in to.
//
// Run: npm run scan              (keeps running; Ctrl-C to stop)
//      node scripts/scan.mjs --once
// Env: BOT_CROSSING_DIR  where a checkout of github.com/Station-Sciences/bot-crossing lives
//                        (default: a folder named bot-crossing next to this repo)
//      AGENT_PROJECTS    comma-separated repo names whose agent sessions are shown (default: nexhire;
//                        set to * for every repo)
import fsp from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(HERE, '..', 'data', 'colony.json')
const TMP = path.join(HERE, '..', 'data', '.colony.json.tmp')
const UPSTREAM = path.join(process.env.BOT_CROSSING_DIR || path.join(HERE, '..', '..', 'bot-crossing'), 'server', 'scan.mjs')
const { scanThreads } = await import(UPSTREAM)

const EVERY_MS = 4000
const REPOS_EVERY_MS = 10 * 60 * 1000
const STALE_MS = 3 * 24 * 60 * 60 * 1000 // upstream's rule: three quiet days and a bot goes to sleep
const AGENT_PROJECTS = (process.env.AGENT_PROJECTS || 'nexhire').split(',').map((s) => s.trim().toLowerCase().replace(/[^a-z0-9*]/g, '')).filter(Boolean) // whose agents are shown
const TIERS = [[60, 'palace'], [20, 'fort'], [5, 'majlis'], [0, 'tent']] // agent sessions it takes to grow

let repos = [], reposAt = 0, reposError = ''
async function loadRepos() {
  try {
    const { stdout } = await run('gh', ['repo', 'list', '--limit', '400', '--json',
      'name,owner,isFork,isPrivate,pushedAt,primaryLanguage,description,url'], { maxBuffer: 8 << 20 })
    repos = JSON.parse(stdout).map((r) => ({
      name: r.name, owner: r.owner?.login || '', fork: r.isFork, private: r.isPrivate,
      pushedAt: Date.parse(r.pushedAt) || 0, lang: r.primaryLanguage?.name || '', url: r.url,
    }))
    reposError = ''
  } catch (e) {
    reposError = String(e?.message || e).split('\n')[0]
  }
  reposAt = Date.now()
}

const norm = (s) => String(s || '').toLowerCase().replace(/[-_ ](main|master)$/, '').replace(/[^a-z0-9]/g, '')

// A folder's GitHub repo: its git remote if it has one, else a folder named like the repo
// (a zip from GitHub unpacks as `<repo>-main`), else a parent folder named like it.
const remotes = new Map()
async function remoteOf(dir) {
  if (remotes.has(dir)) return remotes.get(dir)
  let slug = ''
  try {
    const { stdout } = await run('git', ['-C', dir, 'remote', 'get-url', 'origin'], { timeout: 3000 })
    const m = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\s*$/.exec(stdout)
    if (m) slug = `${m[1]}/${m[2]}`.toLowerCase()
  } catch {}
  remotes.set(dir, slug)
  return slug
}
async function repoFor(t) {
  const dir = t.projectPath || ''
  if (dir) {
    const slug = await remoteOf(dir)
    if (slug) { const r = repos.find((x) => `${x.owner}/${x.name}`.toLowerCase() === slug); if (r) return r }
  }
  const byName = repos.find((x) => norm(x.name) === norm(t.project))
  if (byName) return byName
  const segs = dir.split(/[\\/]/).filter(Boolean).slice(-3).map(norm)
  return repos.find((x) => segs.includes(norm(x.name))) || null
}

function statusFor(t, now) {
  if (t.hasError && now - t.lastActivityAt <= STALE_MS) return 'blocked'
  if (t.running) return 'working'
  if (t.prState === 'MERGED') return 'celebrating'
  if (t.unread) return 'waiting'
  if (now - t.lastActivityAt > STALE_MS) return 'sleeping'
  return 'idle'
}

async function scanOnce() {
  if (Date.now() - reposAt > REPOS_EVERY_MS) await loadRepos()
  const now = Date.now()
  const threads = (await scanThreads()).filter((t) => !t.archived)
  const homes = new Map()
  const home = (key, init) => homes.get(key) || (homes.set(key, { key, sessions: 0, lastActivityAt: 0, bots: [], ...init }), homes.get(key))

  // Every GitHub repo, own and forked, gets a home. Agents come only from this Mac's NexHire work.
  for (const r of repos) home(`gh:${r.owner}/${r.name}`, { name: r.name, kind: r.fork ? 'fork' : 'repo', repo: r })
  for (const t of threads) {
    const r = await repoFor(t)
    if (!r || !(AGENT_PROJECTS.includes('*') || AGENT_PROJECTS.includes(norm(r.name)))) continue
    const h = home(`gh:${r.owner}/${r.name}`, { name: r.name, kind: r.fork ? 'fork' : 'repo', repo: r })
    h.sessions += 1
    h.lastActivityAt = Math.max(h.lastActivityAt, t.lastActivityAt || 0)
    h.bots.push({
      id: t.id, title: t.title || 'Untitled session', status: statusFor(t, now),
      lastActivityAt: t.lastActivityAt || 0, branch: t.gitBranch || '', model: t.model || '', harness: t.harnessName || t.harness,
    })
  }
  const list = [...homes.values()].map((h) => {
    h.tier = TIERS.find(([n]) => h.sessions >= n)[1]
    h.bots.sort((a, b) => b.lastActivityAt - a.lastActivityAt)
    h.awake = h.bots.filter((b) => b.status !== 'sleeping').length
    return h
  })
  // busiest first: who is awake, then how much agent work, then how recent
  list.sort((a, b) => b.awake - a.awake || b.sessions - a.sessions || b.lastActivityAt - a.lastActivityAt || (b.repo?.pushedAt || 0) - (a.repo?.pushedAt || 0))
  const all = list.flatMap((h) => h.bots)
  const count = (s) => all.filter((b) => b.status === s).length
  const out = {
    generatedAt: now, reposError,
    counts: { homes: list.length, repos: repos.length, sessions: all.length, awake: all.length - count('sleeping'),
      working: count('working'), waiting: count('waiting'), blocked: count('blocked'), celebrating: count('celebrating') },
    homes: list,
  }
  await fsp.writeFile(TMP, JSON.stringify(out))
  await fsp.rename(TMP, OUT)
  return out
}

const once = process.argv.includes('--once')
const first = await scanOnce()
console.log(`colony: ${first.counts.homes} homes, ${first.counts.sessions} sessions, ${first.counts.working} working${first.reposError ? ' · gh: ' + first.reposError : ''}`)
if (!once) {
  const tick = async () => { try { await scanOnce() } catch (e) { console.warn('scan failed:', e?.message || e) } setTimeout(tick, EVERY_MS) }
  setTimeout(tick, EVERY_MS)
}
