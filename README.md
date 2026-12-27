<div align="center">

# 🏜️ my_agents

**A living desert colony. Every GitHub repo is a home; every AI agent session is a sheikh at work.**

[![Live colony](https://github.com/mohammedraiyan1/my_agents/actions/workflows/live.yml/badge.svg)](https://github.com/mohammedraiyan1/my_agents/actions/workflows/live.yml)
[![Deploy](https://github.com/mohammedraiyan1/my_agents/actions/workflows/pages.yml/badge.svg)](https://mohammedraiyan1.github.io/my_agents/)
[![Last update](https://img.shields.io/github/last-commit/mohammedraiyan1/my_agents?label=last%20update&color=e9a35a)](https://github.com/mohammedraiyan1/my_agents/commits/main)
[![Stars](https://img.shields.io/github/stars/mohammedraiyan1/my_agents?style=flat&color=f5b942)](https://github.com/mohammedraiyan1/my_agents/stargazers)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-3ecf8e)](CONTRIBUTING.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-9fb3c8)](LICENSE)

### [▶ Walk the colony live](https://mohammedraiyan1.github.io/my_agents/)

<img src="assets/readme/fort.webp" width="800" alt="The NexHire fort in the desert, hand-laid mud walls with a wind tower, a round tower and a palm in the courtyard, as the camera swings slowly around it and a sheikh waits on the carpet by the fire">

</div>

## Live from the colony

These cards are redrawn from [`data/colony.json`](data/colony.json) every time the colony updates.

<p align="center"><img src="assets/readme/stats.svg" width="860" alt="Colony stats: homes, agent sessions, and how many are working, waiting or stuck"></p>
<p align="center"><img src="assets/readme/agents.svg" width="860" alt="Each agent session drawn as a small sheikh, with its title, status, repo and when it was last active"></p>
<p align="center"><img src="assets/readme/homes.svg" width="860" alt="The busiest homes, with each repo's tier, language, and agent sessions"></p>

## What you're looking at

<img src="assets/readme/hero.jpg" width="49%" alt="The NexHire fort in the afternoon sun: a sheikh on a carpet by a brazier outside its wooden gate, a camel resting by the wall, and black goat-hair tents and dunes behind"> <img src="assets/readme/sheikhs.jpg" width="49%" alt="Close-up of a sheikh in a white thobe and black bisht at the fort gate at night, the mud walls lit by pierced brass lanterns">

- **Homes are repos.** Each repo gets a black goat-hair tent. As agents work in it, it grows: a **majlis** at 5 agent sessions, a **fort** at 20, a **palace** at 60. The fort is hand-laid mud that leans and stains under its rain spouts, with a wind tower and a courtyard. The palace is white plaster and blue tile under a ribbed gold dome, with a pool and fountain out front.
- **Sheikhs are agent sessions.** Each one shows what its agent is doing:
  - 🟢 working, at a laptop
  - 🟡 waiting for you, and waving
  - 🔴 stuck
  - 🟣 celebrating a merge
  - 💤 asleep after three quiet days

  Click a sheikh and he greets you with *salam*.
- **The desert is real.** Five places, each on real elevation data: the Empty Quarter, Liwa, Khor Al Adaid, a wadi in the Hajar mountains, and Wadi Rum in Jordan. The world has a day and night cycle, wind-shaped dunes, camels and horses with proper gaits, and sheikhs who step around each other.
- **Drawn from real desert camps.** The plants are native Arabian species: arta and rimth bushes, each on its own wind-built sand mound, thmam grass, and lone ghaf and samr trees. The camps have trodden paths to the well, woodsmoke from every hearth, firewood piles, water tanks, and hooded falcons on their perches.
- **The wind moves the sand.** When it gusts, sand streams off the dune crests in thin veils that glow when you look toward the sun. Each crest has its own gusts.
- **A camel racing track.** Next to every sand camp is a groomed oval with white rails, a grandstand, a timing tower and a finish line. By day, racing camels gallop round it in their owners' silks with robot jockeys on their backs, kicking up dust. The owners follow in white 4x4s on the road inside the rails. Press **🐪 Race track** to watch: press once for the whole track, and again to stand at the finish line.

<img src="assets/readme/race.webp" width="49%" alt="Racing camels in coloured silks, robot jockeys on their backs, charge toward the finish line and the grandstand in a cloud of dust, while their owners' white 4x4s keep pace on the road inside the rails"> <img src="assets/readme/sand.webp" width="49%" alt="Thin veils of sand streaming off the crests of tall dunes in the wind, glowing in the low sun">

- **Wadi Rum.** The valley where the big desert films are shot. Sheer sandstone cliffs rise hundreds of metres out of red sand, red at the foot and pale at the top, streaked dark where rain runs down. There's a natural rock arch behind the camp, and the daylight is bleached and hazy.
- **Moonrise.** Press **🌕 Moonrise** in any place. The camera walks out onto open ground, the clock runs on to evening, and a long lens frames the rising moon just over a cliff top (or, in the dunes, over a crest), the way photographers shoot it.
- **Weather.** Morning fog lies in banks between the tents. A sandstorm rolls down on the camp as a wall and passes over you. Rain is rare: it turns the sand dark, stands in puddles, and brings lightning with thunder after it. Before it hits, an awning goes up over the sheikhs, the camels lie down and the race is called off. It comes and goes by itself, mostly clear, or pick it in the panel.
- **On your phone.** A tab bar at the bottom opens one small sheet at a time, so the desert keeps the screen. Drag to look around, pinch to zoom, slide two fingers to move, double-tap the sand to go there, and tap a sheikh to poke him.
<img src="assets/readme/rain.jpg" width="76%" alt="Rain over the fort: lightning behind the towers, puddles on dark sand, lamps lit in the windows, and a sheikh dry under a black awning"> <img src="assets/readme/phone.jpg" width="20%" alt="The colony on a phone: the fort fills the screen above a small weather sheet and a five-tab bar">

- **Film mode.** Press **🎬 Play film** and the colony plays as a short widescreen film with its own score, up to two minutes long. The camp at first light, tents in the morning mist, a falcon the camera follows down over the tents, a camel caravan, the race, a wall of sand rolling in over the camp, camels crossing a dune crest at sundown, the sheikhs up close, under their awning in the rain and by the fire if any are awake, and the moon. It is shot from whatever is really there, so every place and every day gives a different cut. The music (oud, ney, frame drums and strings) and the wind, hooves, fire and tent cloth are all made in the browser, with no recordings. **Save film as video** draws it frame by frame and saves a smooth 1920 px MP4 with the sound in it (needs a browser with WebCodecs, such as Chrome, Edge or Safari).

<img src="assets/readme/rum.jpg" width="49%" alt="The mud fort in Wadi Rum, a red sandstone arch on the sand behind it and a sheer cliff, red below and pale above, filling the sky"> <img src="assets/readme/moonrise.jpg" width="49%" alt="Through a long lens, a huge full moon rises half hidden behind the dark cliff line of Wadi Rum in a deep blue evening sky">
## How it stays live

```
your Mac ── npm run live ──► data/colony.json ──► GitHub Pages (3D colony)
                                   ▲          └──► README widgets
GitHub Action, every 3 h ──────────┘
  (refreshes repos, ages sessions)
```

| What | Updates when | How |
|---|---|---|
| Repos and homes | every 3 hours | [`live.yml`](.github/workflows/live.yml) reads the GitHub API |
| Agent sessions | whenever the owner runs `npm run live` | the scanner reads local agent sessions (read-only) and pushes a snapshot |
| Session status | every 3 hours | the scheduled refresh ages old activity, so a session never reads "working" hours after it stopped |
| The 3D page | after every push and every refresh | [`pages.yml`](.github/workflows/pages.yml) deploys to GitHub Pages |

## Run it yourself

```bash
git clone https://github.com/mohammedraiyan1/my_agents && cd my_agents
npm run serve          # http://localhost:8080
```

No install step and no dependencies: three.js loads from a CDN. To feed it your own agents, you need [`gh`](https://cli.github.com) logged in, plus a checkout of [bot-crossing](https://github.com/Station-Sciences/bot-crossing) next to this folder for its session scanner:

```bash
npm run scan           # rescans every few seconds; the open page picks it up live
npm run live           # scan once, redraw the widgets, commit and push
```

Set `AGENT_PROJECTS=*` to show agents from every repo, not only NexHire.

## Make it your own

To make your own colony, fork this repo, empty `data/colony.json` down to `{"homes":[],"counts":{}}`, run `npm run refresh` and `npm run widgets`, then turn on Pages with source **GitHub Actions**.

The refresh can only see public repos with the default token. To include private repos, add a repo secret named `COLONY_TOKEN`: a fine-grained token with read-only *Metadata* access to your repos.

## Contributing

PRs and ideas are very welcome. There's lots to build: new places, new animals and new kinds of home. See [CONTRIBUTING.md](CONTRIBUTING.md). Good first issues are labelled [`good first issue`](https://github.com/mohammedraiyan1/my_agents/labels/good%20first%20issue).

```
app.js                 the whole 3D world (three.js): terrain, homes, sheikhs, animals, sky
index.html             the page and its HUD
data/colony.json       the live snapshot everything reads
scripts/scan.mjs       local agent sessions + gh repos → colony.json
scripts/refresh-repos.mjs   the Action's GitHub-only refresh
scripts/widgets.mjs    colony.json → the animated SVG cards above
assets/                textures, elevation tiles, README art
```

## Credits

- [three.js](https://threejs.org) (MIT) for rendering.
- Textures from [Poly Haven](https://polyhaven.com) (CC0).
- Elevation from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), built from SRTM and other open sources.
- Inspired by [Bot Crossing](https://github.com/Station-Sciences/bot-crossing) (MIT), whose read-only session scanner feeds the colony. This project is not affiliated with it.
- Greetings are spoken with your browser's speech voices.

<div align="center"><sub>Made in the desert with agents at work. ⭐ Star it to watch the colony grow.</sub></div>
