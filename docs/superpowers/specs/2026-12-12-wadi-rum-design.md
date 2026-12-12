# Wadi Rum: a fifth place (short design)

## Intent

A new place for the colony that feels like a film set: huge scale, sheer red rock, moonlit drama. The look comes from three Dune: Awakening clips the owner shared. The place is the real valley behind that look: the Dune films shot their desert scenes in Wadi Rum, Jordan.

## Goals

- **Wadi Rum on its real elevation**, from AWS Terrain Tiles, the same source as the other four places. A wide valley of red sand runs between sandstone mountains that rise 400–700 m in near-vertical walls, with ledges, dark weathered tops and paler bands. Sand ramps and small dunes pile against the cliff feet.
- **A natural rock arch** standing in the valley.
- **A 🌕 Moonrise camera**: a long-lens shot from far across the valley, so the rising moon looms huge behind a rock tower.
- **Hazier, bleached daylight**, with the far mountains fading to blue-grey.
- The homes, sheikhs, animals and plants come along, as they do in every place.

## Non-goals and anti-goals

- No sandworms, flying machines, factions, names or art from the film or the game. Build the look, not the franchise.
- No change to the other four places.
- It must not cost noticeably more frame time than the wadi.

## Approaches considered

1. **Real elevation for Wadi Rum (picked).** It matches every other place and the owner's wish for real data. Costs a 9-tile download (~300 KB).
2. **Invented canyon terrain.** No download, but it isn't the real valley.
3. **Restyle an existing place.** Cheapest, but the owner asked for another map.

## The how (my calls)

- A new ground type, `'canyon'`: dune-style sand on the valley floor, and the wadi's layered-rock shading on the steep walls, in Wadi Rum's colours. The terrain shader gets a third rock mode instead of a new shader.
- The real relief is kept sharper than in the other places (lighter smoothing) and given ledges, so the walls read as cliffs.
- Things that need open sand (the race track, blowing sand off crests, the herds) follow the same rules they already use, so they appear only where the ground allows.
- `scripts/fetch-dem.mjs` gets the new spot and can fetch one place by name, so the existing tiles are not downloaded again.
- The Moonrise view stands the camera far up the valley and narrows its field of view, then restores it on the next view change.

## Left to the builder

The exact spot in the valley, the arch's size and position, the rock colours, and the camera distance for Moonrise. Each is tuned by looking at the result in the browser.
