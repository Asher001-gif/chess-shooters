# Chess Hunter
3D browser FPS: shoot chess pieces while two bots play a game. Built with three.js (vendored in `lib/`).

**Run locally** (needs a static server because of ES modules + FBX loading):
`python3 -m http.server 8000` then open http://localhost:8000

**Controls (desktop):** WASD / arrows move · Space jump · mouse look (click to capture the cursor) · left click or `5` shoot · Esc pause

**Controls (phone / tablet):** auto-detected on the first tap. Left thumb = floating joystick (analog speed) · drag the right side to look · FIRE buttons (right and left; hold to keep shooting) · JUMP · RELOAD · pause button (top right). Goes fullscreen + landscape where the browser allows it. Touch code lives in `src/touch.js`.

**Layout:** `index.html`, `src/` (game + chess brain + bots), `assets/` (shipped), `assets-src/` (heavy source FBX, not shipped), `tools/` (offline asset tools), `lib/three/`

## Progress
- [x] Step 1: board + 32 named pieces, first-person movement, jump, piece collision, shoot ray stub
- [x] Step 2: Glock viewmodel (Draw/Idle/Fire/Reload/ReloadEmpty), muzzle flash, tracers, sounds, 36 rounds
- [x] Step 3: SHADOW AV splash + loading screen; piece HP by rank, damage, weak-point crits, red flash, removal event, slow repair, king immune, friendly-fire score
- [x] Step 4: chess brain + clocks, animated bot moves
  - [x] 4a: rules engine `src/chess.js` (legal moves, check/mate/stalemate/draws, castling, en passant, auto-queen, `removePiece(name)` for shot pieces) + bot `src/bot.js` (easy/normal/hard); `node tests/chess.test.mjs` (perft-verified)
  - [x] 4b: bots play on the board (`src/director.js` turn loop: think → warning tint → move → resolve); sliders glide, knights vanish/reappear, castling, promotion to queen, bot captures, shot pieces make the bots re-think; checkmate/stalemate/draw banner; `node tests/director.test.mjs`
  - [x] 4c: 10-minute clocks per side (only the side on move ticks, stop between moves, pause with the game), clock panel, flag fall ends the game (draw if no mating material)
- [x] Flying-platform spawn: you start on a hovering platform while the bots open; walk off the edge (or Space) to drop onto the board; the gun is holstered until you land, then Draw plays. Missing the board respawns you on the platform.

- [x] Fix pass 1 (walls, balance, damage zones)
  - [x] Invisible walls round the whole board edge (any height, corners included) + a catch zone below (`containPlayer` in `src/zones.js`). Dropping off the platform pushes you in over the board; falling below the board puts you back on the platform.
  - [x] Balance in windows (`src/balance.js`, one window = the 1.0 s bot-move warning). One lever: HP (~3x; pawn 6). Weak point x2.5. Ammo is finite: 36 rounds, no reload, no reserve; shooting an enemy piece off the board gives rounds back (pawn +6, knight/bishop +12, rook +18, queen +36, max 36). `node tests/balance.test.mjs` prints the table: pawn 1.56 windows, knight/bishop 4.7, rook 6.2, queen 9.4 (weak-point shots: 0.8 / 2.1 / 2.6 / 3.9).
  - [x] Damage zones: you have 100 HP and die from a moving piece's path (orange tiles in the warning) or a knight's landing square, only while it moves, 50 damage once per move. Touching a piece never hurts. Slow regen after 5 s. `node tests/zones.test.mjs`
  - [x] Piece collisions: every piece on the board is solid for you (cylinder hitbox from the real piece size, 0.9-1.4 m radius, 3.7-7.8 m tall, so a jump never clears one), including pieces that are sliding. Pushed into a wall by a piece, the wall wins. (The old hitbox read the wrong axes of the Z-up piece meshes and was ~2 cm wide; the weak-point test had the same axis bug and now uses the real top 28%.)

- [x] Random mission events (`src/events.js`, logic tested by `node tests/events.test.mjs`). First one after ~9-14 s on the board, then every ~12-22 s, alternating, never overlapping:
  - **Sniper**: an AWM sniper rifle floats far away (~63 m out, ~38 m up, random side, fogged, so it only shows as a small dark shape if you look for it) and scans the board with a red dot. The rifle turns to aim at the dot, the laser leaves its muzzle, and it flashes when it fires. (`src/awm.js`, `assets/awm/`, source in `assets-src/awm/`; `tools/convert-awm.py`. 2k triangles, one draw call. Falls back to a drone if the model fails to load.) If the dot finds you, a blinking **YOU ARE TARGETED — HIDE** warning shows at the bottom and 2-3 s later it shoots. Stand behind a piece (it blocks the line from the drone; the warning turns green) and you survive; stay in the open and the mission fails.
  - **Inspector**: an AW101 helicopter flies in and hovers ~21 m up; a cone of light leaves its belly onto a circle on the board (dim 1.8 s telegraph, then bright). The helicopter carries the light around the board (sometimes heading straight for you) and turns/tilts the way it moves. Inside the bright circle = mission failed. It flies up and away when the sweep ends.
  - **Helicopter** (`src/heli.js`, `assets/heli/`, made by `python3 tools/convert-heli.py AW101.obj AW101.png`): 5k triangles, 3 draw calls, 1024px texture (~330 KB total). Main rotor 9 rad/s, tail rotor 22 rad/s (`HELI` in `src/heli.js`); angles are computed from time, so the spin is smooth and cheap at any frame rate. If the model fails to load, the light still works without it.
  - **Retry screen**: shown on mission failed (sniper, inspector, crushed by a piece) and when the bots' game ends (checkmate / draw / flag). RETRY button or Enter reloads straight into the menu (the studio splash is skipped).
  - Tuning lives in `EV` at the top of `src/events.js`.

## Performance (why it should feel smooth)
- Pieces were ~660k triangles (a knight alone was 86k). `tools/optimize-pieces.mjs` decimates them to ~119k (error < 0.3% of piece size) into `assets/chess/pieces.json` + `pieces.bin` (575 KB instead of ~20 MB). Re-run it (`cd tools && npm install && node optimize-pieces.mjs`) if the source FBX in `assets-src/chess/` change; `node verify-pieces.mjs` checks the result.
- Bot search runs in a Web Worker (`src/bot-worker.js`), so thinking never blocks a frame (falls back to the main thread if module workers are unavailable).
- Shadows are static and only redrawn when a piece moves / dies.
- Adaptive resolution: render scale drops a little when frames get slow and creeps back up when there is headroom.
- Shaders, textures and the audio context are warmed up on the loading screen; tracers and sparks are pooled; per-frame DOM writes are throttled.
- Tests: `node tests/chess.test.mjs`, `node tests/director.test.mjs`, `node tests/worker.test.mjs`.
