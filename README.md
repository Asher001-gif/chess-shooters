# Chess Hunter
3D browser FPS: shoot chess pieces while two bots play a game. Built with three.js (vendored in `lib/`).

**Run locally** (needs a static server because of ES modules + FBX loading):
`python3 -m http.server 8000` then open http://localhost:8000

**Controls:** WASD / arrows move · Space jump · mouse look · left click or `5` shoot · Esc pause

**Layout:** `index.html`, `src/main.js`, `assets/chess/*.fbx`, `lib/three/`

## Progress
- [x] Step 1: board + 32 named pieces, first-person movement, jump, piece collision, shoot ray stub
- [ ] Step 2: Glock viewmodel + animations + muzzle flash
- [ ] Step 3: piece HP, damage, removal
- [ ] Step 4: chess brain + clocks, animated bot moves
