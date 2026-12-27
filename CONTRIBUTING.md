# Contributing

Thanks for wanting to build the colony. Everything is plain JavaScript with no build step, so you can be running it in a minute.

## Getting going

```bash
git clone https://github.com/<you>/my_agents && cd my_agents
npm run serve        # http://localhost:8080
npm run check        # syntax check before you push
```

The page reads `data/colony.json`, so you don't need any agents of your own to work on the world.

## Where things live

- **`app.js`** is the whole world. Search for these names to find your way:
  - `duneHeight`, `TERRAIN_*`: sand and dunes
  - `buildBedouinTent`, `buildMajlisTent`, `buildHomes`: homes
  - `buildBot`, `strollUpdate`: sheikhs and how they walk
  - `legPose`: animal gaits
  - `pollColony`: live data
- **`scripts/widgets.mjs`** draws the README cards. Run `npm run widgets` and open the SVGs in `assets/readme/` to see your change.
- **`scripts/refresh-repos.mjs`** is what the scheduled Action runs.

## Good things to work on

The full list is in [ROADMAP.md](ROADMAP.md). Some good ones:

- New places, built on real elevation data (`scripts/fetch-dem.mjs` downloads it)
- A home beyond the palace, for the very busiest repos
- Weather: heat shimmer, flash floods in the wadi
- Performance on low-end laptops
- More README widgets

Open an issue first for anything big, so we can agree on the shape.

## Pull requests

- Keep each PR to one change, and add a screenshot or clip for anything visual.
- Run `npm run check` first. CI runs the same check.
- Don't edit `data/colony.json` or `assets/readme/*.svg` by hand: they're generated.
- Assets must be yours or openly licensed (CC0, CC-BY, MIT). Say where they came from in the PR.

## Be kind

Be respectful and assume good intent. The world depicts Gulf culture, so treat it with care.
