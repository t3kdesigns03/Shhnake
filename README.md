# Shhnake

Classic Nokia-style Snake on a 2D grid, rendered in 3D as a street view: a raised camera rides behind
the snake's head down a sector of neon "space streets" (80s computer-space style), with a top-down minimap
of the whole sector for planning around your tail.

## Sectors

Eat **25 orbs** (energy or bonus) to clear a sector. Clearing one unlocks the next; pick any unlocked
sector from the title screen.

| Sector | Grid | Base speed | Bonus chance | Twist |
| --- | --- | --- | --- | --- |
| 7G · Training Grid | 20×20 | 6 | 1 in 6 | Tutorial |
| 12B · Asteroid Belt | 20×20 | 7 | 1 in 6 | 6 rock walls (hitting one ends the run) |
| 21C · Nebula Run | 24×24 | 8 | 1 in 4 | Bigger and faster |

Speed rises +0.25 cells/s per orb inside a sector, capped at 14. Sectors live in the `LEVELS` table in
`src/game.js`, so adding one is a data change.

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
npm test          # grid-logic tests (node:test)
npm run build     # static site -> dist/
npm run preview   # serve dist/
npm run icons     # regenerate the PWA icons in public/icons/
```

Stack: Vite + Three.js, plain JavaScript. No backend. `dist/` is a static site that must be served from the domain root (`/`), because the manifest's `start_url` and `scope` are `/`.

## Layout

| Path | What |
| --- | --- |
| `src/game.js` | Pure grid logic: sectors (`LEVELS`), movement, direction queue, orbs, scoring, quota/win, death. Source of truth. |
| `src/progress.js` | Unlocked sectors and per-sector best scores (localStorage). |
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
