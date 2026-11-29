# Chess Hunter
3D browser FPS: shoot chess pieces while two bots play a game. Built with three.js (vendored in `lib/`).

**Run locally** (needs a static server because of ES modules + FBX loading):
`python3 -m http.server 8000` then open http://localhost:8000

**Controls:** WASD / arrows move · Space jump · mouse look · left click or `5` shoot · Esc pause

**Layout:** `index.html`, `src/main.js`, `assets/chess/*.fbx`, `lib/three/`

## Progress
- [x] Step 1: board + 32 named pieces, first-person movement, jump, piece collision, shoot ray stub
- [x] Step 2: Glock viewmodel (Draw/Idle/Fire/Reload/ReloadEmpty), muzzle flash, tracers, sounds, 17+1 ammo, R to reload
- [x] Step 3: SHADOW AV splash + loading screen; piece HP by rank, damage, weak-point crits, red flash, removal event, slow repair, king immune, friendly-fire score
- [x] Step 4: chess brain + clocks, animated bot moves
  - [x] 4a: rules engine `src/chess.js` (legal moves, check/mate/stalemate/draws, castling, en passant, auto-queen, `removePiece(name)` for shot pieces) + bot `src/bot.js` (easy/normal/hard); `node tests/chess.test.mjs` (perft-verified)
  - [x] 4b: bots play on the board (`src/director.js` turn loop: think → warning tint → move → resolve); sliders glide, knights vanish/reappear, castling, promotion to queen, bot captures, shot pieces make the bots re-think; checkmate/stalemate/draw banner; `node tests/director.test.mjs`
  - [x] 4c: 10-minute clocks per side (only the side on move ticks, stop between moves, pause with the game), clock panel, flag fall ends the game (draw if no mating material)
- [x] Flying-platform spawn: you start on a hovering platform while the bots open; walk off the edge (or Space) to drop onto the board; the gun is holstered until you land, then Draw plays. Missing the board respawns you on the platform.
