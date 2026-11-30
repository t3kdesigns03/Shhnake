# Shhnake

Classic Nokia-style Snake on a 2D grid, rendered in 3D as a street view: a raised camera rides behind
the snake's head down a sector of neon "space streets" (80s computer-space style), with a top-down minimap
of the whole sector for planning around your tail.

## Levels and worlds

18 levels in one `LEVELS` table (`src/game.js`). Clearing a level unlocks the next; pick any unlocked
level from the title screen. Quota counts energy + bonus orbs.

**Deep space** (the original three sectors):

| Sector | Grid | Base speed | Quota | Bonus | Twist |
| --- | --- | --- | --- | --- | --- |
| 7G · Training Grid | 20×20 | 6 | 25 | 1 in 6 | Tutorial |
| 12B · Asteroid Belt | 20×20 | 6 | 25 | 1 in 6 | 6 rock walls (hitting one ends the run) |
| 21C · Nebula Run | 24×24 | 6 | 25 | 1 in 4 | Bigger board, more bonuses |

**Three planets, 5 levels each.** The quota resets to 25 at each world and climbs 25 / 30 / 35 / 40 / 45;
the grid grows and rocks are added:

| World | Grids (L1 → L5) | Rocks (L1 → L5) | Bonus |
| --- | --- | --- | --- |
| Space Antarctica | 20, 22, 24, 26, 28 | 0, 3, 5, 7, 9 | 1 in 6 |
| Space Jungle | 20, 22, 24, 26, 28 | 2, 4, 6, 8, 10 | 1 in 6 |
| Underwater Space Ocean | 22, 24, 26, 28, 30 | 3, 5, 7, 9, 11 | 1 in 4 |

Rocks are placed by a seeded generator (`placeRocks`): never on the spawn row or near the spawn/runway,
never touching another rock (so no walls), never next to the edge, and the board always stays fully
connected from the spawn (flood fill).

**Speed.** Every level starts at 6 cells/s; difficulty comes from the grids, rocks and quotas. Each orb
adds `3 / quota` cells/s, so every level ramps evenly from 6 to 9 by its last orb (MAX_SPEED 14 is only a
safety ceiling). The HUD's SPD shows the current speed in cells/s, the same units as the level list.

Unlock chain: 21C → Antarctica L1, Antarctica L5 → Jungle L1, Jungle L5 → Ocean L1. Each of those three
hand-offs plays the **wormhole**: the snake flies down a swirling tunnel of light toward the next world,
arrives behind its name, and that world's level select appears. Any key or tap skips it.

Each world is a background diorama only (`src/env/*.js`): glaciers, meltwater falls, aurora and snow;
a jungle canopy with a patrolling space tiger, fireflies and spores; a deep ocean with jellyfish, a whale,
kelp, light shafts and bubbles. Nothing in the background can be hit or eaten. A new world is a new module
in `src/env/`, one loader line in `src/env/index.js`, and a ladder in `LEVELS`.

Worlds are loaded on demand, one at a time: each is its own build chunk, fetched and built when the
player enters it (selecting one of its levels, or flying the wormhole to it) and disposed when they leave.
The wormhole is the loading window; if the world isn't built by the end of the flight, the tunnel holds a
moment longer. Deep space is the boot world and always stays loaded.

## Performance

- **Touch devices:** pixel ratio capped at 1.5 (desktop 2); the bloom pass's working buffer is capped at
  720px on its long side (`src/quality.js`).
- **Minimap:** redrawn every other frame; the starfield and the board (streets, edge glow, rocks) are cached
  layers; no per-frame allocations.
- **`?perf=1`** shows a small readout: average frame time and CPU work per frame (60-frame rolling), pixel
  ratio, JS heap (where the browser exposes it), GPU geometries/textures and the resident world. Off unless
  the parameter is present; it works on the live site too, for checking on a real phone.

## Play

- **Desktop:** arrow keys or WASD. `P` / `Esc` pause, `R` restart, `M` mute. On the title, ↑ / ↓ choose a
  sector and Enter / ← / → start.
- **Phone / touch:** on-screen D-pad at the bottom, next to the minimap.
- **Steering** is relative to the street view: ← / → turn the snake to the screen's left / right, and ↑ / ↓
  do nothing (straight on). The minimap turns so your heading is always up.
- The snake starts near the west edge heading east with a long runway, and the first orb is ahead of it.
  The orb you see on the title screen is the one in your run.
- Pickup is forgiving: an orb is eaten when your head enters its cell or any cell next to it.
- Eat blue energy orbs (+10, grow by 1). Purple bonus orbs (+50) show up now and then and vanish after 10 s.
- Hitting the edge, a rock wall or your own tail ends the run (SIGNAL LOST). Tap or press any arrow to
  retry instantly.
- Turns pressed while paused are kept and applied when you resume; the snake holds still for 0.5 s first.
- Progress is kept in `localStorage`: `shhnake.best.<sector>.v1` per sector (7G also reads the older
  `shhnake.best.v1`) and `shhnake.unlocked.v1` for unlocked sectors.

## Develop

```sh
npm install
npm run dev       # local dev server
npm test          # grid logic, levels, render caps, world loader (node:test)
npm run build     # static site -> dist/
npm run preview   # serve dist/
npm run icons     # regenerate the PWA icons in public/icons/
```

Stack: Vite + Three.js, plain JavaScript. No backend. `dist/` is a static site that must be served from the domain root (`/`), because the manifest's `start_url` and `scope` are `/`.

## Layout

| Path | What |
| --- | --- |
| `src/game.js` | Pure grid logic: sectors (`LEVELS`), movement, direction queue, orbs, scoring, quota/win, death. Source of truth. |
| `src/progress.js` | Unlocked levels and per-level best scores (localStorage). |
| `src/env/` | Background worlds: `antarctica.js`, `jungle.js`, `ocean.js`, shared `common.js`, lazy registry `index.js`, one-at-a-time `loader.js`. |
| `src/quality.js` | Render-cost caps for touch devices (pixel ratio, bloom size). |
| `src/perf.js` | The `?perf=1` readout. |
| `src/cinematic.js` | Wormhole timeline (pure logic, tested). |
| `src/wormhole.js` | The wormhole scene: tunnel, rings, destination planet, flying snake. |
| `src/scene.js` | Three.js world: per-sector street grid, edge curtain, rock walls, retro grid below, sky, planets, skybox asteroids, bloom, street-view follow camera. |
| `src/snake3d.js` | Procedural low-poly snake (head, eyes, neon seam rings, glow trail). |
| `src/orbs3d.js` | Energy/bonus orbs and pickup particles. |
| `src/minimap.js` | Full-level heading-up minimap (canvas 2D): green trail with arrow head, tail tip, rocks, orbs, bonus countdown, look-ahead ray. |
| `src/audio.js` | Synthesized Web Audio sounds. |
| `src/fullscreen.js` | Fullscreen API + iPhone pseudo-fullscreen + Add to Home Screen hint. |
| `src/input.js` | Keyboard and D-pad. |
| `src/dev/og.js` | Dev-only: renders the link-preview card (`/?og`). |
| `public/og-image.jpg` | The link-preview image. |
| `Shhnake_image_pack/` | Art direction references only. These images are not shipped in the game. |

## Link preview

`index.html` has Open Graph and Twitter card tags pointing at `https://shhnake.clidk.com/og-image.jpg`
(1200×630). The image is a real render of the game. To regenerate it after art changes: `npm run dev`, open
`http://localhost:5173/?og`, and click **Save to public/og-image.jpg** (the save endpoint exists on the dev
server only). If the site moves to another domain, update the absolute URLs in `index.html`.

## Fullscreen notes

iPhone Safari has no Element Fullscreen API for web pages (WebKit bug 328773). There the toggle switches to a
pseudo-fullscreen mode that scrolls Safari's toolbars away and sizes the game from `visualViewport`.
Add to Home Screen is the only true fullscreen on iPhone, so iPhone users get a dismissible hint.
