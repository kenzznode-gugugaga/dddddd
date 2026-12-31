# MERIDIAN CITY

A browser-based, open-world metropolitan sandbox — a living European-inspired
city of twelve districts (~2.3 km across) that streams in around you as you
explore. No downloads, no engine install: open the page and play.

**Live:** https://kenzznode-gugugaga.github.io/dddddd/

> Everything is generated procedurally at runtime — geometry, textures and
> audio. There are no third-party assets and no server is required for
> single-player.

## The city

* **12 districts** — Central Business District, Financial District, Shopping
  Quarter, Entertainment District, Old Town, University, Luxury Quarter,
  Residential North, Suburban Belt, Industrial Park, Harbor, and the Airport.
  Each has its own skyline heights, facade styles, traffic levels and greenery.
* **Streaming world** — the city is generated in chunks (seeded, deterministic)
  with near/far LOD tiers, spatial-hash colliders and pooled geometry buckets.
* **Enterable interiors** — shops, apartments, offices, a nightclub, warehouse,
  loft, campus and hangar. Beds (sleep until morning), shop counters and bar
  service all work.
* **Harbor & water** — a quay with cranes and containers, animated water shader.

## Life in Meridian

* **Story campaign** — 8 missions (First Contact → The Grand Tour) with GPS
  markers, plus repeatable work: **taxi driver, courier runs, street races,
  bus route**.
* **Economy** — cash + bank (0.4%/day interest), shops, a vehicle dealership
  (9 vehicle types), property purchases, usable inventory (food, medkits,
  armor, repair kits, gifts…).
* **Citizens** — up to ~80 simulated people with names and daily schedules
  (home → commute → work → leisure). Talk to them; they remember you.
* **Police** — wanted stars from reckless driving, theft and street crime;
  pursuit units with chase driving and sirens; fines and busts.
* **Vehicles** — arcade physics with steering speed curves, body roll,
  damage deformation, smoke, headlights and synthesized engine audio.
* **Weather & seasons** — a 24h cycle, clear/overcast/rain/storm/snow systems,
  wet roads, four seasons with changing trees, and a full city calendar.

## Controls

| Action | Keys |
| --- | --- |
| Move / drive | `W A S D` (or arrows) |
| Sprint / brake | `Shift` / `Space` (in vehicle) |
| Jump | `Space` |
| Interact · enter/exit car · doors | `E` · `F` |
| Camera: first ⇄ third person | `C` |
| Horn | `H` |
| Phone | `Tab` |
| Inventory | `I` |
| Missions | `J` |
| Map (+ GPS routing) | `M` |
| Pause | `Esc` |

Mouse look uses pointer lock; scroll zooms the third-person camera.

## Graphics presets

Settings → Graphics offers **Low / Medium / High / Ultra** presets (resolution
scale, shadows, shadow resolution, bloom post-processing, streaming distance,
traffic and pedestrian counts) plus individual audio/control/gameplay options.
The defaults target a smooth 60 FPS on a typical laptop GPU at 1080p.

## Saves & accounts

* Single-player progress (money, inventory, vehicles, properties, story,
  character, position, time) autosaves to **IndexedDB** — no account needed.
* **Accounts are optional.** Without a backend, accounts live only in your
  browser's IndexedDB. Set `VITE_AUTH_SERVER` to the relay server (below) to
  enable real multi-device accounts.

## Multiplayer (optional, private rooms ≤ 8)

The game ships a real WebSocket relay in `server/server.cjs` (rooms with
6-character invite codes, position/vehicle/animation streaming). It runs
anywhere Node runs — free tiers on Render/Fly.io/Railway work fine:

```bash
npm install
npm run server           # PORT env var, default 8080
```

Point the built site at it (build-time env vars, or Settings → Gameplay):

```bash
VITE_MP_SERVER=wss://your-service.example.com npm run build
VITE_AUTH_SERVER=https://your-service.example.com npm run build
```

GitHub Actions exposes the same as repository variables
(`vars.VITE_MP_SERVER`, `vars.VITE_AUTH_SERVER`).

## Deployment modes

The site works in two ways:

1. **Bundled (recommended):** Settings → Pages → Source = *GitHub Actions*.
   The workflow builds `dist/` and publishes it; everything is self-contained.
2. **Branch fallback:** if Pages is set to serve the `main` branch, the raw
   source runs directly — `index.html` uses relative paths plus a Three.js
   import map (CDN), and `.nojekyll` disables Jekyll processing.

## Development

```bash
npm install
npm run dev      # local dev server (0.0.0.0)
npm run build    # static production build into dist/
npm run preview  # preview the production build
npm run server   # multiplayer/accounts relay (optional)
```

## Tech

* **Three.js 0.188** (WebGL 2) — custom streaming/LOD, bucket-merged geometry,
  canvas-generated PBR-ish texture atlases, procedural sky/water shaders.
* **Post-processing** — EffectComposer + UnrealBloom + ACES tone mapping.
* **Audio** — fully synthesized WebAudio (engines, crashes, sirens, ambience,
  rain) with distance attenuation.
* **Vite 5** build, deployed to **GitHub Pages** as a static site.

## Project layout

```
src/
  main.js            game orchestration
  core/              utils, procedural assets/materials, audio, time/weather,
                     effects, settings, IndexedDB saves
  world/             districts, streaming chunks, buildings, roads,
                     props, vegetation, water, interiors, citizens
  player/            character rigs, camera controller, player controller
  vehicles/          vehicle physics/models + AI traffic & police chase
  systems/           economy, police, missions
  net/               accounts + multiplayer client
  ui/                HUD, maps/GPS, phone, settings, character creator
server/server.cjs    WebSocket relay + account API (optional)
```

Build v1.0.0 · Aberration-free city generation — every street you see is
cooked fresh in your browser.
