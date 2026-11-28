# Vom Chriesibaum ins Glas — Web AR

Web-AR story for the children's section of Stadtmagazin Zug (spring 2027, «Ausgegraben»).
Scan one code on the printed double page → the spread comes alive. No app, no accounts, no tracking.

## Run

```bash
npm install
npm run dev          # desktop: http://localhost:5173 (3D view)
npm run dev:phone    # phone on same Wi-Fi: prints a QR code (HTTPS, accept the certificate warning once)
npm run build        # typecheck + build + size report (fails above 6 MB)
```

URL flags: `?mode=ar|3d|2d` force a mode · `?lite` / `?full` force quality · `?perf` perf overlay in builds · `?era=1…7` jump to a chronicle page · `?speed=2` faster story time for reviewing · `?story=harvest` the original harvest scene · `?game` straight to the Chriesisturm game on the page (`&autoplay` dev pilot, `&speed=2`, `&at=orchard` start at the cherry trees).

## AR target (the printed spread)

The current target is compiled from **Variante F «Chriesiland»** (page 1 of the print PDF, 420 × 297 mm).
Design files live in `design/` (git-ignored — the repo is public, drafts stay local).

To recompile after a design change:
1. Render the spread to `design/spread.png` (~1600 px wide).
2. `npm run dev`, open `/tools/compile-target.html?src=/design/spread.png` → Compile → Save.
3. Commit `public/assets/targets/spread.mind` and push — GitHub Pages redeploys.

Without the print: open the spread on a monitor full-screen and scan that, or use "Generate test spread" in the tool.

**8th Wall (default; `?tracker=mindar` for the old MindAR tracker).** Image + room tracking (SLAM), so the page places the scene and the room holds it. After placing, two fingers make the map bigger, «Auf den Boden» + a tap on the floor puts it there (≥ 3× size, about 3 m: walk through it), «Aufs Heft» puts it back. The first sightings (≈ 0.7 s) are averaged and then the scene is pinned there; later sightings only move it if the page was clearly moved (> ¼ page width or 15° for 1 s). `&follow` keeps following the image instead (smoothed), for comparison. The camera pose is smoothed with a One Euro filter (strong when the phone is still, almost none when it moves fast); `&raw` turns that off. Engine: 8th Wall distributed binary 1.0.0 in `public/vendor/8thwall/` (`xr.js`, `xr-slam.js`, unmodified, with its LICENSE). Target: `public/assets/targets/8thwall/`, made with `npx @8thwall/image-target-cli` from `design/spread.png` (flat, default crop; then the luminance image saved as grayscale JPEG and `imagePath` set relative to the JSON). License: free use, no modification; the start screen shows the required credit «© 2026 Niantic Spatial, Inc.» with a link to the license whenever this tracker is used.

## Structure

```
src/core        clock (pausable story time), stage (render loop, tap picking), assets (GLB/Draco/KTX2 + size report), perf overlay
src/tracking    Tracker interface, MindAR tracker, 3D fallback tracker
src/audio       audio engine (iOS unlock), narrator + subtitles sync, synthesized sfx
src/scenes      intro (meadow, villager, dig), chronicle (pop-up book history), scene1 (harvest + picking game), shared placeholders/palette/models
src/game        Chriesisturm game after the story: race, orchard, kitchen, results (own renderer, metres)
src/story       narration text (de-CH) + story context
src/ui          start screen, HUD, subtitles, scan hint, notices (icon-only)
src/fallback2d  2D SVG version for devices without WebGL
tools/          dev-only target compiler
scripts/        size report, placeholder narration, phone QR
```

## Delivering models (3D team)

- GLB, Draco mesh compression, KTX2 textures; hero ≤ 5k tris, props < 1k.
- Units: page space, the whole double page is **1 unit wide** (≈ 42 cm). Y up, front = +Z (bottom edge of the page).
- Drop the file into `public/assets/models/` and add it to `MODEL_FILES` in `src/scenes/shared/models.ts`. The placeholder is replaced automatically.
- Rigged villagers: Meshy auto-rig (Mixamo bone names) + clips as animation-only GLBs (`clip_walk/run/cheer.glb`); see `src/scenes/shared/figures.ts`.
- Node names the code looks for: clock tower → `bell` (pivot at the top of the bell); cherry tree → optional empties `cherry_slot_*`; starling → `wing_L`, `wing_R`.
- Models in arbitrary units (e.g. AI-generated) can instead be listed in `MODEL_FIT` (`src/scenes/shared/models.ts`): they are then scaled onto the placeholder's bounds (`height`, `max`, `box`, or `strip` for backdrop cards).

### Current models (Meshy AI, Nov 2026)

Generated in Meshy (image → 3D, private licence), remeshed there to 1k–5k triangles, then prepared in Blender
(base-colour texture only at 256–512 px JPEG, `bell` / `wing_*` split out, Draco). Sources and the Blender script
output live in `design/meshy/` (git-ignored). Used in the harvest story (`?story=harvest`), the chronicle pages
(buildings, villagers, cheering crowd) and the Chriesisturm game (houses, tower, fountain, cheering spectators). Cherry trees stay procedural on purpose: picked cherries have to disappear from the crown.

## Narration

Text: `src/story/narration.de.json` (placeholder until SW04 approval). Audio: `public/assets/audio/narration/<id>.m4a`
(mono AAC). Missing audio → subtitles still play with estimated timing.

## Excavation intro prototype

The default 3D/AR story now uses the supplied villager: meadow arrival, search for a shovel, tap to help, pickup, digging and a chest revealing a book and cherry stone. Audio remains German placeholder narration. The shovel icon is a keyboard-accessible alternative to the 3D hit target; after 35 seconds without input the story continues automatically. `?story=harvest` opens the original harvest scene; the existing no-WebGL SVG fallback still tells that harvest story.

`assets-source/` keeps original FBX/textures local. `scripts/prepare-villager.py` imports the unrigged Meshy model in Blender, adds a 21-bone rig whose joints were measured on the mesh (hips, spine, chest, neck, head, collarbones, arms, legs, toes) and exports `public/assets/models/villager.glb`.

Character animation is procedural (`src/scenes/intro/motion.ts`): the walk cycle is driven by the distance actually travelled (planted feet do not slide, heel-toe roll, pelvis bob/sway, counter-rotating chest, arm swing), turns step on the spot, walks ease in and out, the shovel is picked up with a bend and swung onto the shoulder, and digging is a keyed cycle (lift, thrust, press, lever, toss) with both hands kept on the shaft by IK. `node tests/intro-motion.mjs` checks grip and foot sliding.

## Chronicle: «Die Geschichte der Zuger Chriesi»

After the intro, the book from the chest flies to the middle of the meadow, grows into a pop-up book and opens. Each page folds up out of the paper and back down before the leaf turns; the villager watches from the side and the cherry stone hovers next to the year sign as the thread through time. Everything happens in Canton Zug (facts: `docs/research-zuger-chriesi.md`, script and lines: `docs/storyboard-narration.md`):

| Page | Sign | Interaction |
|---|---|---|
| 1 | um 1000 v. Chr. · pile dwellings at Zug-Sumpf, wild cherries | — |
| 2 | um 200 n. Chr. · Roman mill at Cham-Hagendorn, flood → 1944 excavation | tap the water wheel |
| 3 | 1627 · Chriesimärt | — |
| 4 | 1711 · Allmend at night with the cherry guard, then the Chriesigloggä | tap the bell, choose a tree, pick cherries |
| 5 | 1915 · Heinrich Höhn's first Zuger Kirschtorte | stir with circles (or taps) |
| 6 | 1950 → 2000 · trees give way to houses | — |
| 7 | 2008 / heute · 1000 new trees, Chriesisturm in the old town | — |
| Finale | the book closes, the stone is planted where the chest was and grows into a tree | tap the stone |

Every interaction has an on-screen button as an accessible alternative and continues by itself after 20 s. Watching time (placeholder voice, child taps at once): intro 52 s + chronicle 158 s ≈ 3:30; the real, slower recording is expected around 4:15. In dev builds the console prints the split between watching time and time spent waiting for the child. Code: `src/scenes/chronicle/` (`popup.ts` book, pages and sign · `eras.ts` the seven pages · `prompt.ts` taps, stirring and pacing · `index.ts` the script).

## Chriesisturm game

After the story, the end screen offers two buttons: play the game (ladder icon) or replay the story. The game is a short race inspired by the real ladder race:
run through the Altstadt with a ladder (↑ jump over crates, ↓ slide under banners, ← → dodge carts), set the ladder against a tree with a timing gauge, pick 15 cherries with the arrows, run along the lake to the finish, then in the «Chriesi-Chuchi» kitchen wash (← →), pit (↓ on time), stir (↑ → ↓ ←) and fill jars (↓ start / ↓ stop).
It is played on the printed spread like the story (the course is a diorama clipped to the page), and obstacles block the runner until the right arrow is pressed. Every view fits on the page and reads from a 45° angle: houses lie flat at the front and back page edge and rise as they come onto the page, pieces beside the page are hidden, the tree is ≈ 28 cm tall, and the kitchen (with lower walls) always fits the spread; after the town folds away only the kitchen stays. A final screen shows the total time, the time for each stage, your place against 4 rivals and the best time (kept in localStorage on this device only).
Input: on-screen arrow buttons, keyboard arrows or WASD, or swipes. Asset specs: `docs/game-assets.md`, generation prompts: `docs/game-asset-prompts.md`.
