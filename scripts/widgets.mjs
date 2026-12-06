// Draws the README's live widgets from data/colony.json: animated SVGs that GitHub shows as images.
// No dependencies. Run: npm run widgets (the scheduled GitHub Action runs it after each refresh).
//
//   assets/readme/stats.svg   the colony at a glance: homes, repos, agent sessions and what they're doing
//   assets/readme/agents.svg  each agent as a little sheikh, doing what it's doing right now
//   assets/readme/homes.svg   the busiest homes, and what each has grown into
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, '..')
const OUT = path.join(ROOT, 'assets', 'readme')
const C = JSON.parse(await fs.readFile(path.join(ROOT, 'data', 'colony.json'), 'utf8'))
await fs.mkdir(OUT, { recursive: true })

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const ago = (t) => {
  if (!t) return ''
  const m = Math.max(0, (C.generatedAt - t) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
const when = new Date(C.generatedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
const STATUS = {
  working: { c: '#3ecf8e', label: 'working' }, waiting: { c: '#f5b942', label: 'waiting for you' },
  blocked: { c: '#ef5350', label: 'stuck' }, celebrating: { c: '#b388ff', label: 'celebrating' },
  idle: { c: '#9fb3c8', label: 'idle' }, sleeping: { c: '#5c6b7a', label: 'asleep' },
}
const FONT = `font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"`

// The desert every card sits in: dusk sky, the sun going down, dunes, and a caravan crossing.
const desert = (W, H, id) => `
  <defs>
    <linearGradient id="${id}sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2a44"/><stop offset="0.55" stop-color="#7a4b55"/><stop offset="1" stop-color="#e59a5c"/></linearGradient>
    <linearGradient id="${id}d1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9955a"/><stop offset="1" stop-color="#a8653a"/></linearGradient>
    <linearGradient id="${id}d2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b8743f"/><stop offset="1" stop-color="#7c4526"/></linearGradient>
    <radialGradient id="${id}sun"><stop offset="0" stop-color="#fff3c4"/><stop offset="0.5" stop-color="#ffc46b" stop-opacity="0.9"/><stop offset="1" stop-color="#ff9a4a" stop-opacity="0"/></radialGradient>
    <clipPath id="${id}clip"><rect width="${W}" height="${H}" rx="14"/></clipPath>
  </defs>
  <g clip-path="url(#${id}clip)">
    <rect width="${W}" height="${H}" fill="url(#${id}sky)"/>
    <g class="stars">${Array.from({ length: 26 }, (_, i) => `<circle cx="${(i * 137) % W}" cy="${(i * 53) % (H * 0.45)}" r="${i % 3 ? 0.8 : 1.3}" fill="#fff" style="animation-delay:${(i % 7) * 0.6}s"/>`).join('')}</g>
    <circle class="sun" cx="${W * 0.82}" cy="${H * 0.78}" r="${H * 0.42}" fill="url(#${id}sun)"/>
    <path d="M0 ${H * 0.8} C ${W * 0.2} ${H * 0.66}, ${W * 0.35} ${H * 0.7}, ${W * 0.5} ${H * 0.78} S ${W * 0.8} ${H * 0.64}, ${W} ${H * 0.74} V ${H} H 0 Z" fill="url(#${id}d1)" opacity="0.85"/>
    <g class="caravan">${[0, 1, 2].map((k) => camel(W * 0.08 + k * 38, H * 0.8 - 2, 0.55, k)).join('')}</g>
    <path d="M0 ${H * 0.9} C ${W * 0.25} ${H * 0.8}, ${W * 0.45} ${H * 0.86}, ${W * 0.62} ${H * 0.9} S ${W * 0.88} ${H * 0.82}, ${W} ${H * 0.88} V ${H} H 0 Z" fill="url(#${id}d2)"/>
    <rect width="${W}" height="${H}" fill="#0b1220" opacity="0.38"/>
  </g>`

// A camel in silhouette, its legs pacing (both on one side together, as camels walk).
function camel(x, y, s, k) {
  const leg = (lx, cls) => `<path class="${cls}" d="M${lx} 0 l-1 15" stroke="#3a2416" stroke-width="2.4" stroke-linecap="round"/>`
  return `<g transform="translate(${x} ${y - 30 * s}) scale(${s})"><g class="bob" style="animation-delay:${k * 0.27}s">
    <path d="M-16 -2 C -14 -14, -6 -18, 0 -10 C 4 -18, 10 -16, 13 -6 C 16 -10, 20 -18, 22 -24 C 24 -27, 29 -27, 30 -24 L 31 -21 C 28 -21, 26 -18, 25 -12 C 23 -4, 20 2, 14 4 L -12 4 C -16 4, -18 2, -16 -2 Z" fill="#3a2416"/>
    <path d="M-15 0 C -20 2, -21 8, -19 12" stroke="#3a2416" stroke-width="1.6" fill="none"/>
    <g transform="translate(0 3)">${leg(-11, 'la')}${leg(-7, 'lb')}${leg(8, 'la')}${leg(12, 'lb')}</g></g></g>`
}

// A little sheikh, drawn after the 3D ones: thobe, ghutra and agal, beard, and a pose for his status.
function sheikh(status, i, opts = {}) {
  const st = STATUS[status] || STATUS.idle, skin = ['#c68a5e', '#b07650', '#d39a6a', '#a86b45'][i % 4]
  const robe = ['#f4f1ea', '#e8dcc6', '#f7f4ee', '#ddd2bd'][i % 4], ghutra = i % 3 === 1 ? '#c8463d' : '#f7f5f0'
  const asleep = status === 'sleeping', slump = status === 'blocked'
  const arm = status === 'waiting' ? `<path class="wave" d="M8 -30 l9 -12" stroke="${robe}" stroke-width="5.5" stroke-linecap="round"/><circle class="wave" cx="17" cy="-43" r="2.6" fill="${skin}"/>`
    : status === 'celebrating' ? `<path d="M-8 -30 l-8 -13 M8 -30 l8 -13" stroke="${robe}" stroke-width="5.5" stroke-linecap="round"/>`
      : `<path d="M8 -30 l3 14" stroke="${robe}" stroke-width="5.5" stroke-linecap="round"/>`
  const laptop = status === 'working' ? `<g class="type"><rect x="-13" y="-17" width="26" height="3" rx="1" fill="#d4a54a"/><path d="M-11 -17 l3 -12 h17 l-3 12 z" fill="#c8973a"/><circle cx="1" cy="-24" r="1.6" fill="#fff8" class="glow"/></g>` : ''
  return `<g class="sheikh s-${status}" style="animation-delay:${(i % 5) * 0.35}s" ${opts.attrs || ''}>
    <ellipse cx="0" cy="1" rx="13" ry="3" fill="#000" opacity="0.25"/>
    <g ${slump ? 'transform="rotate(8)"' : ''}>
      <path d="M-11 0 C -12 -16, -11 -30, -6 -34 L 6 -34 C 11 -30, 12 -16, 11 0 Z" fill="${robe}"/>
      <path d="M0 -33 V -12" stroke="#c9a24a" stroke-width="1" opacity="0.8"/>
      <path d="M-8 -30 l-3 14" stroke="${robe}" stroke-width="5.5" stroke-linecap="round"/>
      ${arm}
      <g class="${asleep ? 'nod' : 'head'}">
        <path d="M-11 -36 C -12 -48, -6 -54, 0 -54 C 6 -54, 12 -48, 11 -36 L 9 -31 L -9 -31 Z" fill="${ghutra}"/>
        <ellipse cx="0" cy="-42" rx="6.6" ry="7.4" fill="${skin}"/>
        <path d="M-6.4 -40 C -6 -33, -2 -31.5, 0 -31.5 C 2 -31.5, 6 -33, 6.4 -40 C 4 -37, -4 -37, -6.4 -40 Z" fill="#2e241e"/>
        ${asleep ? '<path d="M-4 -43 h2.6 M1.4 -43 h2.6" stroke="#2a1a10" stroke-width="1"/>' : '<circle cx="-2.6" cy="-43" r="1" fill="#2a1a10"/><circle cx="2.6" cy="-43" r="1" fill="#2a1a10"/>'}
        <path d="M-3.5 -46.6 q1 -1 2.4 -0.4 M1.1 -47 q1.4 -0.6 2.4 0.4" stroke="#241a12" stroke-width="0.8" fill="none"/>
        <ellipse cx="0" cy="-50.5" rx="8.4" ry="2.3" fill="none" stroke="#151515" stroke-width="2"/>
      </g>
    </g>
    ${laptop}
    <circle class="dot" cx="13" cy="-50" r="3.6" fill="${st.c}" stroke="#0b1220" stroke-width="1.2"/>
    ${asleep ? '<text class="zz" x="10" y="-56" font-size="8" fill="#cfe0f0" ' + FONT + '>z</text>' : ''}
  </g>`
}

const STYLE = `<style>
  .stars circle { animation: tw 4s ease-in-out infinite; }
  @keyframes tw { 0%,100% { opacity: .2 } 50% { opacity: .9 } }
  .sun { animation: sun 9s ease-in-out infinite alternate; transform-origin: center; }
  @keyframes sun { from { opacity: .85 } to { opacity: 1 } }
  .caravan { animation: cross 38s linear infinite; }
  @keyframes cross { from { transform: translateX(-160px) } to { transform: translateX(1100px) } }
  .bob { animation: bob .9s ease-in-out infinite; }
  @keyframes bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-1.2px) } }
  .la { animation: legA .9s ease-in-out infinite; transform-box: fill-box; transform-origin: top; }
  .lb { animation: legA .9s ease-in-out infinite reverse; transform-box: fill-box; transform-origin: top; }
  @keyframes legA { 0%,100% { transform: rotate(18deg) } 50% { transform: rotate(-18deg) } }
  .sheikh { animation: breathe 3.2s ease-in-out infinite; }
  @keyframes breathe { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-0.8px) } }
  .s-working .type { animation: type .35s steps(2) infinite; }
  @keyframes type { 0% { transform: translateY(0) } 100% { transform: translateY(-0.8px) } }
  .s-working .head { animation: look 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: bottom; }
  @keyframes look { 0%,100% { transform: rotate(4deg) } 50% { transform: rotate(-2deg) } }
  .wave { animation: wave .8s ease-in-out infinite alternate; transform-box: fill-box; transform-origin: 0% 100%; }
  @keyframes wave { from { transform: rotate(-16deg) } to { transform: rotate(16deg) } }
  .s-celebrating { animation: hop .7s ease-in-out infinite; }
  @keyframes hop { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-5px) } }
  .nod { animation: nod 4s ease-in-out infinite; transform-box: fill-box; transform-origin: bottom; }
  @keyframes nod { 0%,100% { transform: rotate(0) } 50% { transform: rotate(10deg) } }
  .zz { animation: zz 2.4s ease-out infinite; }
  @keyframes zz { from { opacity: 1; transform: translate(0,0) } to { opacity: 0; transform: translate(6px,-10px) } }
  .dot { animation: pulse 1.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
  .s-sleeping .dot, .s-idle .dot { animation: none; }
  @keyframes pulse { 0%,100% { transform: scale(1); opacity: 1 } 50% { transform: scale(1.35); opacity: .7 } }
  .glow { animation: tw 1.2s ease-in-out infinite; }
  .rise { animation: rise .8s cubic-bezier(.2,.8,.2,1) both; }
  @keyframes rise { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
  .grow { animation: grow 1.4s cubic-bezier(.2,.8,.2,1) both; transform-box: fill-box; transform-origin: left; }
  @keyframes grow { from { transform: scaleX(0) } to { transform: scaleX(1) } }
  .live { animation: pulse 1.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style>`

// ---- stats
{
  const W = 860, H = 200, k = C.counts
  const tiles = [
    ['Homes', k.homes, '#e9c46a', 'every GitHub repo'], ['Agent sessions', k.sessions, '#f4a261', `${k.awake} awake`],
    ['Working', k.working, STATUS.working.c, 'right now'], ['Waiting', k.waiting, STATUS.waiting.c, 'for you'],
    ['Stuck', k.blocked, STATUS.blocked.c, 'need a look'], ['Merged', k.celebrating, STATUS.celebrating.c, 'celebrating'],
  ]
  const tw = 128, gap = 8, x0 = (W - (tiles.length * tw + (tiles.length - 1) * gap)) / 2
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Colony stats: ${k.homes} homes, ${k.sessions} agent sessions, ${k.working} working, ${k.waiting} waiting, ${k.blocked} stuck">
${STYLE}${desert(W, H, 'st')}
  <g ${FONT}>
    <circle class="live" cx="26" cy="27" r="5" fill="#3ecf8e"/>
    <text x="38" y="32" font-size="15" font-weight="700" fill="#fff">Live from the colony</text>
    <text x="${W - 22}" y="32" font-size="11.5" fill="#d8e2ee" text-anchor="end">updated ${esc(when)}</text>
    ${tiles.map(([label, n, c, sub], i) => `<g transform="translate(${x0 + i * (tw + gap)} 52)"><g class="rise" style="animation-delay:${0.1 + i * 0.12}s">
      <rect width="${tw}" height="92" rx="11" fill="#0b1220" fill-opacity="0.55" stroke="${c}" stroke-opacity="0.55"/>
      <rect x="12" y="12" width="26" height="4" rx="2" fill="${c}"/>
      <text x="12" y="52" font-size="30" font-weight="800" fill="#fff">${n}</text>
      <text x="12" y="70" font-size="12" font-weight="600" fill="${c}">${esc(label)}</text>
      <text x="12" y="84" font-size="10.5" fill="#b9c6d4">${esc(sub)}</text></g></g>`).join('')}
  </g>
</svg>`
  await fs.writeFile(path.join(OUT, 'stats.svg'), svg)
}

// ---- agents: one sheikh per session that's awake (and a few asleep), with what it's on
{
  const bots = C.homes.flatMap((h) => h.bots.map((b) => ({ ...b, home: h.name })))
  const order = { working: 0, blocked: 1, waiting: 2, celebrating: 3, idle: 4, sleeping: 5 }
  bots.sort((a, b) => order[a.status] - order[b.status] || b.lastActivityAt - a.lastActivityAt)
  const shown = bots.slice(0, 10), cols = 2, rowH = 64, W = 860, H = 70 + Math.ceil(Math.max(1, shown.length) / cols) * rowH + 12
  const cell = (b, i) => {
    const x = 24 + (i % cols) * (W / cols), y = 70 + Math.floor(i / cols) * rowH, st = STATUS[b.status] || STATUS.idle
    return `<g transform="translate(${x} ${y})"><g class="rise" style="animation-delay:${0.15 + i * 0.08}s">
      <rect x="-8" y="0" width="${W / cols - 32}" height="${rowH - 8}" rx="10" fill="#0b1220" fill-opacity="0.55"/>
      <g transform="translate(22 ${rowH - 13})">${sheikh(b.status, i)}</g>
      <text x="54" y="22" font-size="13" font-weight="600" fill="#fff">${esc(clip(b.title || 'Untitled session', 46))}</text>
      <text x="54" y="40" font-size="11" fill="#b9c6d4"><tspan fill="${st.c}" font-weight="600">${esc(st.label)}</tspan> · ${esc(b.home)} · ${esc(ago(b.lastActivityAt))}${b.model ? ' · ' + esc(b.model) : ''}</text></g></g>`
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="The colony's agents and what each is doing">
${STYLE}${desert(W, H, 'ag')}
  <g ${FONT}>
    <text x="24" y="38" font-size="16" font-weight="700" fill="#fff">The sheikhs at work</text>
    <text x="24" y="56" font-size="11.5" fill="#d8e2ee">${bots.length} agent sessions · ${C.counts.awake} awake · updated ${esc(when)}</text>
    ${shown.length ? shown.map(cell).join('') : `<text x="24" y="100" font-size="13" fill="#d8e2ee">All quiet in the colony: every sheikh is asleep.</text>`}
  </g>
</svg>`
  await fs.writeFile(path.join(OUT, 'agents.svg'), svg)
}

// ---- homes: what each repo has grown into (a tent, a majlis, a fort, a palace) as its agents work
{
  const TIER = { tent: ['Tent', '#2a2018'], majlis: ['Majlis', '#efe6d4'], fort: ['Fort', '#c39a6d'], palace: ['Palace', '#f4efe4'] }
  const icon = (t) => t === 'tent' ? '<path d="M-14 6 L -9 -6 Q 0 -10 9 -6 L 14 6 Z" fill="#2a2018"/><path d="M-14 6 h28" stroke="#c8463d" stroke-width="2"/>'
    : t === 'majlis' ? '<path d="M-14 6 V -2 L -7 -10 L 0 -2 L 7 -10 L 14 -2 V 6 Z" fill="#efe6d4"/><path d="M-14 -1 h28" stroke="#b33" stroke-width="1.6"/>'
      : t === 'fort' ? '<rect x="-13" y="-6" width="26" height="12" fill="#c39a6d"/><path d="M-13 -6 l3 -4 l3 4 l3 -4 l3 4 l3 -4 l3 4 l3 -4 l2 4" fill="#c39a6d"/>'
        : '<rect x="-14" y="-2" width="28" height="8" fill="#f4efe4"/><path d="M-6 -2 a6 6 0 0 1 12 0" fill="#d4a54a"/>'
  const list = C.homes.slice(0, 8), W = 860, rowH = 38, H = 74 + list.length * rowH + 10
  const max = Math.max(1, ...list.map((h) => h.sessions))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="The busiest homes in the colony">
${STYLE}${desert(W, H, 'hm')}
  <g ${FONT}>
    <text x="24" y="38" font-size="16" font-weight="700" fill="#fff">The village</text>
    <text x="24" y="56" font-size="11.5" fill="#d8e2ee">${C.counts.homes} homes, one for each repo · a tent grows into a majlis at 5 agent sessions, a fort at 20, a palace at 60</text>
    ${list.map((h, i) => {
      const y = 74 + i * rowH, tier = TIER[h.tier] || TIER.tent, w = 300 * (h.sessions / max)
      const awake = h.bots.filter((b) => b.status !== 'sleeping'), dots = awake.slice(0, 8).map((b, j) => `<circle class="dot" cx="${652 + j * 12}" cy="${y + 15}" r="4" fill="${(STATUS[b.status] || STATUS.idle).c}" style="animation-delay:${j * 0.2}s"/>`).join('')
      return `<g class="rise" style="animation-delay:${0.1 + i * 0.07}s">
        <rect x="16" y="${y}" width="${W - 32}" height="${rowH - 6}" rx="8" fill="#0b1220" fill-opacity="0.5"/>
        <g transform="translate(40 ${y + 16})">${icon(h.tier)}</g>
        <text x="64" y="${y + 20}" font-size="12.5" font-weight="600" fill="#fff">${esc(clip(h.name, 28))}</text>
        <text x="262" y="${y + 20}" font-size="11" fill="#b9c6d4">${esc(tier[0])}${h.kind === 'fork' ? ' · fork' : ''}${h.repo?.private ? ' · private' : ''}${h.repo?.lang ? ' · ' + esc(h.repo.lang) : ''}</text>
        <rect x="470" y="${y + 10}" width="140" height="10" rx="5" fill="#ffffff14"/>
        ${h.sessions ? `<rect class="grow" style="animation-delay:${0.3 + i * 0.07}s" x="470" y="${y + 10}" width="${Math.max(6, w * 140 / 300)}" height="10" rx="5" fill="#e9a35a"/>` : ''}
        <text x="618" y="${y + 20}" font-size="11" fill="#d8e2ee">${h.sessions || ''}</text>
        ${dots}
        <text x="${W - 30}" y="${y + 20}" font-size="10.5" fill="#9fb3c8" text-anchor="end">${esc(ago(h.lastActivityAt || h.repo?.pushedAt))}</text></g>`
    }).join('')}
  </g>
</svg>`
  await fs.writeFile(path.join(OUT, 'homes.svg'), svg)
}
console.log(`widgets: ${C.counts.homes} homes, ${C.counts.sessions} sessions → assets/readme/{stats,agents,homes}.svg`)
