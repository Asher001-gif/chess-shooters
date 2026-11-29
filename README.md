# Chess Hunter
3D browser FPS: shoot chess pieces while two bots play a game. Built with three.js (vendored in `lib/`).

**Run locally** (needs a static server because of ES modules + FBX loading):
`python3 -m http.server 8000` then open http://localhost:8000

**Controls (desktop):** WASD / arrows move · Space jump · mouse look (click to capture the cursor) · left click or `5` shoot · R reload · Esc pause

**Controls (phone / tablet):** auto-detected on the first tap. Left thumb = floating joystick (analog speed) · drag the right side to look · FIRE buttons (right and left; hold to keep shooting) · JUMP · RELOAD · pause button (top right). Goes fullscreen + landscape where the browser allows it. Touch code lives in `src/touch.js`.

**Layout:** `index.html`, `src/` (game + chess brain + bots), `assets/` (shipped), `assets-src/` (heavy source FBX, not shipped), `tools/` (offline asset tools), `lib/three/`

## Progress
- [x] Step 1: board + 32 named pieces, first-person movement, jump, piece collision, shoot ray stub
- [x] Step 2: Glock viewmodel (Draw/Idle/Fire/Reload/ReloadEmpty), muzzle flash, tracers, sounds, 17+1 ammo, R to reload
- [x] Step 3: SHADOW AV splash + loading screen; piece HP by rank, damage, weak-point crits, red flash, removal event, slow repair, king immune, friendly-fire score
- [x] Step 4: chess brain + clocks, animated bot moves
  - [x] 4a: rules engine `src/chess.js` (legal moves, check/mate/stalemate/draws, castling, en passant, auto-queen, `removePiece(name)` for shot pieces) + bot `src/bot.js` (easy/normal/hard); `node tests/chess.test.mjs` (perft-verified)
  - [x] 4b: bots play on the board (`src/director.js` turn loop: think → warning tint → move → resolve); sliders glide, knights vanish/reappear, castling, promotion to queen, bot captures, shot pieces make the bots re-think; checkmate/stalemate/draw banner; `node tests/director.test.mjs`
  - [x] 4c: 10-minute clocks per side (only the side on move ticks, stop between moves, pause with the game), clock panel, flag fall ends the game (draw if no mating material)
- [x] Flying-platform spawn: you start on a hovering platform while the bots open; walk off the edge (or Space) to drop onto the board; the gun is holstered until you land, then Draw plays. Missing the board respawns you on the platform.

## Performance (why it should feel smooth)
- Pieces were ~660k triangles (a knight alone was 86k). `tools/optimize-pieces.mjs` decimates them to ~119k (error < 0.3% of piece size) into `assets/chess/pieces.json` + `pieces.bin` (575 KB instead of ~20 MB). Re-run it (`cd tools && npm install && node optimize-pieces.mjs`) if the source FBX in `assets-src/chess/` change; `node verify-pieces.mjs` checks the result.
- Bot search runs in a Web Worker (`src/bot-worker.js`), so thinking never blocks a frame (falls back to the main thread if module workers are unavailable).
- Shadows are static and only redrawn when a piece moves / dies.
- Adaptive resolution: render scale drops a little when frames get slow and creeps back up when there is headroom.
- Shaders, textures and the audio context are warmed up on the loading screen; tracers and sparks are pooled; per-frame DOM writes are throttled.
- Tests: `node tests/chess.test.mjs`, `node tests/director.test.mjs`, `node tests/worker.test.mjs`.
