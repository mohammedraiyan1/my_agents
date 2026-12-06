// npm run live: scan the agent sessions on this Mac once, redraw the README widgets, and push.
// This is how the public colony learns what your agents are doing; the scheduled Action only sees GitHub.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit', ...opts })
const out = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8' }).trim()

sh('node', ['scripts/scan.mjs', '--once'])
sh('node', ['scripts/widgets.mjs'])
sh('git', ['add', 'data/colony.json', 'assets/readme'])
if (!out('git', ['status', '--porcelain', 'data/colony.json', 'assets/readme'])) { console.log('live: nothing changed'); process.exit(0) }
sh('git', ['commit', '-m', 'colony: agents update', '--quiet'])
try { sh('git', ['pull', '--rebase', '--autostash', '--quiet']) } catch { console.warn('live: pull failed; pushing anyway') }
sh('git', ['push', '--quiet'])
console.log('live: pushed. The page and README update within a minute or two.')
