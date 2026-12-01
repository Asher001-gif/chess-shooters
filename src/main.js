import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { Gun } from './gun.js';
import { Chess, sqName } from './chess.js';
import { LEVELS } from './bot.js';
import { BotClient } from './bot-client.js';
import { Director } from './director.js';
import { TouchControls, prefersTouch } from './touch.js';
import { HP, DAMAGE, CRIT_MULT, REFILL, PLAYER, AMMO_MAX } from './balance.js';
import { pathSquares, zoneActive, squareAt, containPlayer } from './zones.js';
import { RandomEvents, EV } from './events.js';
import { loadHeli } from './heli.js';
import { loadAwm } from './awm.js';
import { createBoss } from './boss/index.js';

// ---------- constants ----------
const SQ = 4;                       // one chess square = 4 metres in the world
const SRC_SQ = 91.11;               // one square in the FBX files (units)
const S = SQ / SRC_SQ;              // FBX units -> metres
const BOARD_CENTER_SRC = -2.445;    // board centre in FBX units (x and z)
const EYE = 1.7, RADIUS = 0.35, SPEED = 6, JUMP = 6, GRAVITY = 16;
const LIMIT = 4 * SQ + 0.4;         // walkable half-size (board + a little border)
const CATCH_Y = -1.5;                // catch zone: below the board top, above the void floor; falling past it puts you back on the platform
const PLAT = { x: 0, z: LIMIT + 0.6, y: 10, r: 3.5 };   // the flying platform you spawn on (overhangs the board edge)

// ---- game balance (tune by playing) ----
const PLAYER_SIDE = 'White';                       // hitting your own side = friendly fire
const VALUE = { Pawn: 100, Knight: 300, Bishop: 300, Rook: 500, Queen: 900, King: 0 };
const CRIT_FROM = 0.72;                            // upper 28% of a piece (horse head, mitre, rook crown) = weak point (HP, DAMAGE, CRIT_MULT: balance.js)
const REPAIR_AFTER = 6, REPAIR_EVERY = 3;          // seconds untouched before a piece slowly heals, then +1 HP per interval
const FRIENDLY_HIT = -25, FRIENDLY_KILL = -150;

const FILES = 'abcdefgh';
// file a..h runs along world Z, rank 1..8 runs along world X (white at -X, black at +X)
export const squareToWorld = (file, rank) => new THREE.Vector3((rank - 1 - 3.5) * SQ, 0, (file - 3.5) * SQ);
export const worldToSquare = (v) => {
  const f = Math.round(v.z / SQ + 3.5), r = Math.round(v.x / SQ + 3.5) + 1;
  return (f < 0 || f > 7 || r < 1 || r > 8) ? null : FILES[f] + r;
};

// ---------- studio splash (SHADOW AV) ----------
const splash = document.getElementById('splash'), overlayEl = document.getElementById('overlay');
let quick = false;     // after RETRY the studio splash is skipped
try { quick = sessionStorage.getItem('ch-retry') === '1'; sessionStorage.removeItem('ch-retry'); } catch { /* storage blocked */ }
const wait = (ms) => new Promise((r) => setTimeout(r, quick ? Math.min(ms, 40) : ms));
const splashDone = (async () => {
  await wait(150); splash.classList.add('in');       // logo + name fade in
  await wait(2700); splash.classList.add('out');     // hold, then fade out
  overlayEl.style.display = 'flex'; await wait(30); overlayEl.classList.add('show');
  await wait(800); splash.remove();
})();
const stepDone = (id) => document.getElementById('st-' + id)?.classList.add('done');

// ---------- renderer / scene ----------
const MAX_PR = Math.min(devicePixelRatio, prefersTouch ? 1.5 : 2);   // phones: cap the resolution, the adaptive scaler does the rest
let pixelRatio = MAX_PR;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;     // the shadow pass is only redrawn when a piece actually moves (see shadowDirty)
let shadowDirty = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d12);
scene.fog = new THREE.Fog(0x0b0d12, 30, 90);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 200);
scene.add(camera);

scene.add(new THREE.HemisphereLight(0x9fb0d0, 0x1a1410, 0.8));
const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
sun.position.set(-12, 28, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 80 });
sun.shadow.bias = -0.0005;
scene.add(sun);
const warm = new THREE.PointLight(0xffb36b, 40, 40, 2);
warm.position.set(8, 9, -8);
scene.add(warm);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.95 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -52.2 * S;
floor.receiveShadow = true;
scene.add(floor);

// flying platform: you spawn here, then jump down onto the board
const platform = new THREE.Group();
const platBody = new THREE.Mesh(new THREE.CylinderGeometry(PLAT.r, PLAT.r * 0.85, 0.5, 48), new THREE.MeshStandardMaterial({ color: 0x2a2f3a, metalness: 0.6, roughness: 0.4 }));
platBody.position.y = PLAT.y - 0.25;
const platRim = new THREE.Mesh(new THREE.TorusGeometry(PLAT.r, 0.08, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffc23a }));
platRim.rotation.x = Math.PI / 2; platRim.position.y = PLAT.y;
const platLight = new THREE.PointLight(0xffb36b, 30, 24, 2); platLight.position.set(0, PLAT.y - 1.8, 0);
platform.add(platBody, platRim, platLight);
platform.position.set(PLAT.x, 0, PLAT.z);
scene.add(platform);

// ---------- loading chess assets ----------
const chess = new THREE.Group();      // everything from the FBX files lives here
chess.scale.setScalar(S);
chess.position.set(-BOARD_CENTER_SRC * S, 0, -BOARD_CENTER_SRC * S);
scene.add(chess);

// The game's piece table: pieces are tracked by NAME, never by square.
export const pieces = {};   // name -> { name, type, color, square, mesh, radius }
const pieceMeshes = [];
let pieceList = [];                       // cached Object.values(pieces): no per-frame array allocation
export const events = new EventTarget();   // 'pieceRemoved' -> the chess brain (step 4) listens to this
let score = 0;

const boardMats = {
  White_Plastic: () => new THREE.MeshStandardMaterial({ color: 0xdcd6c8, roughness: 0.35 }),
  Black_Plastic: () => new THREE.MeshStandardMaterial({ color: 0x2b2e38, roughness: 0.35 }),
  Dark_Black:    () => new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.6 }),
  Wood:          () => new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.7 }),
};

const loader = new FBXLoader();
const progress = {};
const bar = document.querySelector('#bar i');
const msg = document.getElementById('msg');
const onProg = (url) => (e) => {
  if (e.total) { progress[url] = e.loaded / e.total; const v = Object.values(progress); bar.style.width = (100 * v.reduce((a, b) => a + b, 0) / 4) + '%'; }
};
function load(url) { return new Promise((res, rej) => loader.load(url, res, onProg(url), rej)); }

function setupBoard(obj) {
  obj.traverse((m) => {
    if (!m.isMesh) return;
    const swap = (mat) => (boardMats[mat.name] ? boardMats[mat.name]() : mat);
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    m.receiveShadow = true;
  });
  chess.add(obj);
}

// Pieces come from assets/chess/pieces.json + pieces.bin (decimated by tools/optimize-pieces.mjs: ~119k triangles instead of ~660k).
async function loadPieceData() {
  const [meta, bin] = await Promise.all([fetch('assets/chess/pieces.json').then((r) => r.json()), fetch('assets/chess/pieces.bin').then((r) => r.arrayBuffer())]);
  const geos = meta.geometries.map((g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, g.pos, g.vertices * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bin, g.nrm, g.vertices * 3), 3));
    geo.setIndex(new THREE.BufferAttribute(g.wide ? new Uint32Array(bin, g.idx, g.indices) : new Uint16Array(bin, g.idx, g.indices), 1));
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    return geo;
  });
  return { meta, geos };
}
function buildPieceSet(data, color) {
  const grp = new THREE.Group();
  for (const m of data.meta.meshes) {
    if (m.color !== color) continue;
    const mesh = new THREE.Mesh(data.geos[m.geo], new THREE.MeshStandardMaterial());
    mesh.name = m.name; mesh.position.fromArray(m.position); mesh.quaternion.fromArray(m.quaternion); mesh.scale.fromArray(m.scale);
    grp.add(mesh);
  }
  return grp;
}

function setupPieces(obj, color) {
  const mat = color === 'White'
    ? () => new THREE.MeshStandardMaterial({ color: 0xece6d8, roughness: 0.3 })
    : () => new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.25, metalness: 0.1 });
  [...obj.children].forEach((m) => {
    if (!m.isMesh) return;
    m.material = mat();                 // own material per piece (so one can flash red alone)
    m.castShadow = m.receiveShadow = true;
    m.geometry.computeBoundingBox();
    const size = new THREE.Vector3(); m.geometry.boundingBox.getSize(size);
    const type = m.name.split('_')[0];
    chess.add(m);
    pieceMeshes.push(m);
    pieces[m.name] = { name: m.name, type, color, square: null, mesh: m, hp: HP[type], maxHp: HP[type], removed: false, dying: 0, flash: 0, lastHit: -1e9, repairT: 0,
      baseScale: m.scale.clone(), baseRot: m.rotation.clone(), doomed: false, radius: Math.max(size.x * m.scale.x, size.y * m.scale.y) / 2 * S * 0.95, height: m.geometry.boundingBox.max.z * m.scale.z * S };
  });
}

async function loadAll() {
  const gunObj = new Gun(innerWidth / innerHeight);
  const tick = (id) => (v) => { stepDone(id); return v; };
  const [board, pdata] = await Promise.all([
    load('assets/chess/Chess_Board_Collection.fbx').then(tick('board')),
    loadPieceData().then((d) => { stepDone('black'); stepDone('white'); progress.pieces = 2; return d; }),
    gunObj.load('assets/Glock17/Glock17.fbx', onProg('gun')).then(tick('gun')),
    loadAwm().then((r) => { rifle = r; addVisual(r.object); }).catch((e) => console.warn('Rifle failed to load, the sniper stays a drone:', e)),
    loadHeli().then((h) => { heli = h; addVisual(h.object); }).catch((e) => console.warn('Helicopter failed to load, the light stays without one:', e)),
  ]);
  setupBoard(board); setupPieces(buildPieceSet(pdata, 'Black'), 'Black'); setupPieces(buildPieceSet(pdata, 'White'), 'White');
  pieceList = Object.values(pieces);
  gun = gunObj;
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (const p of Object.values(pieces)) { p.mesh.getWorldPosition(v); p.square = worldToSquare(v); }
  for (const p of pieceList) p.init = { type: p.type, hp: p.maxHp, square: p.square, radius: p.radius, height: p.height, geo: p.mesh.geometry, pos: p.mesh.position.clone(), rot: p.baseRot.clone(), scale: p.baseScale.clone() };   // for RETRY
  shadowDirty = true;
  warmUp();
  console.log('Pieces:', Object.values(pieces).map((p) => `${p.name}@${p.square}`).join(' '));
}

let gun = null, heli = null, rifle = null;

// ---------- the boss (src/boss/): gives orders, pays ammo, talks with captions; a separate system, main.js only feeds it events ----------
const bossTmp = new THREE.Vector3();
const boss = createBoss({
  scene,
  giveAmmo: (n) => gun?.refill(n),
  squareOf: (name) => pieces[name]?.square ?? null,
  markerPos(name, out) {                                  // a marker floats over the ordered piece
    const p = pieces[name];
    if (!p || p.removed || !p.mesh.visible) return false;
    p.mesh.getWorldPosition(out); out.y += p.height + 1.6; return true;
  },
});
const bossCtx = {
  brain: null, active: false, ammo: 0, hp: PLAYER.hp, maxHp: PLAYER.hp, moving: false, edge: false,
  alive: (name) => { const p = pieces[name]; return !!p && !p.removed && !p.doomed; },
  dist: (name) => { const p = pieces[name]; if (!p) return null; p.mesh.getWorldPosition(bossTmp); return Math.hypot(bossTmp.x - player.pos.x, bossTmp.z - player.pos.z); },
};
let bossAimAcc = 0;
const whiteMeshes = () => pieceMeshes.filter((m) => pieces[m.name].color === PLAYER_SIDE && !pieces[m.name].removed && m.visible);
function bossTick(dt, sec) {
  bossCtx.brain = brain; bossCtx.hp = player.hp; bossCtx.ammo = gun ? gun.ammo : 0; bossCtx.moving = moving;
  bossCtx.active = player.mode === 'board' && !player.dead && !!director && !director.status?.over && !ended;
  bossCtx.edge = Math.max(Math.abs(player.pos.x), Math.abs(player.pos.z)) > LIMIT - 3;
  bossAimAcc += dt;
  if (bossCtx.active && bossAimAcc > 0.25) {              // "Hold your fire": the crosshair is on one of OUR pieces
    bossAimAcc = 0; ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    const h = ray.intersectObjects(whiteMeshes(), false)[0];
    boss.boss.aim(h && pieces[h.object.name].type !== 'King' && h.distance < 60 ? { friendly: true } : null);
  }
  boss.update(dt, bossCtx, sec);
}

// ---------- player ----------
const player = { pos: new THREE.Vector3(PLAT.x, PLAT.y, PLAT.z), vy: 0, onGround: true, yaw: 0, pitch: -0.35, mode: 'platform', hp: PLAYER.hp, dead: false, hurtAt: -1e9, invulnUntil: 0 };   // 'platform' -> falling -> 'board'
const keys = {};
let locked = false, started = false, drawn = false, moving = false;
const hintEl = document.getElementById('hint');
const overlay = document.getElementById('overlay');
const hud = document.getElementById('hud');

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if ((e.code === 'Digit5' || e.code === 'Numpad5') && !e.repeat) shoot();
  if (e.code === 'KeyR' && locked && player.mode === 'board') gun?.reload();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

// ---- input modes ----
// Mouse + keyboard: pointer lock (cursor look).   Touch: on-screen joystick / look-drag / buttons (no pointer lock on phones).
// `locked` really means "playing": it is true while the pointer is locked OR while touch play is running.
let touchMode = false, lastPointerType = prefersTouch ? 'touch' : 'mouse';
const TOUCH_LOOK = 0.0042;
const clampPitch = (v) => Math.max(-1.5, Math.min(1.5, v));
const touch = new TouchControls({
  onLook(dx, dy) { if (!locked) return; player.yaw -= dx * TOUCH_LOOK; player.pitch = clampPitch(player.pitch - dy * TOUCH_LOOK); },
  onShoot: () => shoot(),
  onReload() { if (locked && player.mode === 'board') gun?.reload(); },
  onPause: () => setPlaying(false),
});

function setPlaying(on) {
  locked = on;
  document.body.classList.toggle('touch', touchMode);
  document.body.classList.toggle('playing', on);
  overlay.style.display = on ? 'none' : 'flex';
  if (on && !started && gun) { started = true; startGame(); }   // the bots open as you spawn on the platform
  if (!on) {
    overlayArmed = false; touch.reset();
    msg.textContent = player.dead ? (touchMode ? 'You died — tap to restart' : 'You died — click to restart') : touchMode ? 'Paused — tap to continue' : 'Paused — click to continue';
  }
}
function goFullscreen() {
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  try { Promise.resolve(req?.call(el, { navigationUI: 'hide' })).catch(() => {}); } catch { /* iOS iPhone: no fullscreen API */ }
  try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch { /* not supported */ }
}

let overlayArmed = false;    // a resume needs a fresh press on the overlay (the tail of the PAUSE tap must not count)
overlay.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType; overlayArmed = true; });
overlay.addEventListener('click', () => {
  if (!ready || !overlayArmed) return;
  overlayArmed = false;
  if (player.dead) resetGame();
  initAudio();
  touchMode = lastPointerType === 'touch';
  hintEl.textContent = touchMode ? 'Walk off the platform edge (or tap JUMP) to drop onto the board' : 'Walk off the platform edge (or press Space) to jump down onto the board';
  if (touchMode) { goFullscreen(); setPlaying(true); }
  else renderer.domElement.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => { if (!touchMode) setPlaying(document.pointerLockElement === renderer.domElement); });
document.addEventListener('visibilitychange', () => { if (document.hidden && touchMode && locked) setPlaying(false); });
addEventListener('mousemove', (e) => {
  if (!locked || touchMode) return;
  player.yaw -= e.movementX * 0.0022;
  player.pitch = clampPitch(player.pitch - e.movementY * 0.0022);
});
addEventListener('mousedown', (e) => { if (locked && !touchMode && e.button === 0) shoot(); });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); gun?.resize(innerWidth / innerHeight); });

// ---------- shooting ----------
const ray = new THREE.Raycaster();
let lastHit = '';
const sparkTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  const r = g.createRadialGradient(16, 16, 1, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.4, '#ffc866'); r.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();

let actx = null, noise = null;
function initAudio() {      // on the first click (a user gesture), so the first shot doesn't stall
  actx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (actx.state === 'suspended') actx.resume();
  boss.attachAudio(actx);
  if (!noise) { noise = actx.createBuffer(1, actx.sampleRate * 0.3, actx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  loadSamples();
}

// ---------- danger audio: heartbeat that speeds up with the danger, helicopter rotor by distance, a real shot sound ----------
const samples = {};      // 'heli' / 'shot' -> AudioBuffer (null = missing: the game still works, just without that sound)
function loadSamples() {
  for (const [k, url] of Object.entries({ heli: 'assets/sfx/helicopter.mp3', shot: 'assets/sfx/shot.mp3' })) {
    if (samples[k] !== undefined) continue; samples[k] = null;
    fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => ab && new Promise((res, rej) => actx.decodeAudioData(ab, res, rej)))
      .then((b) => { samples[k] = b || null; }).catch(() => { samples[k] = null; });
  }
}
function playSample(k, vol = 1) {
  initAudio(); const b = samples[k]; if (!b) return false;
  const s = actx.createBufferSource(), g = actx.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(actx.destination); s.start(); return true;
}
const pulseEl = document.createElement('div');       // red edge pulse in time with the heartbeat
pulseEl.style.cssText = 'position:fixed;inset:0;z-index:2;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(200,0,0,0) 30%,rgba(200,0,0,.8) 100%)';
document.body.appendChild(pulseEl);
let tnS = 0, beatT = 0, beatFlash = 0, pulseW = '', hbBus = null;
function thump(t, f, amp, len) {        // one soft low "lub": a sine that drops in pitch, plus a little upper body so phone speakers can play it
  hbBus ??= (() => { const g = actx.createGain(); g.connect(actx.destination); return g; })();
  for (const [fq, a, l, type] of [[f, amp, len, 'sine'], [f * 2.4, amp * 0.3, len * 0.7, 'triangle']]) {
    const o = actx.createOscillator(), g = actx.createGain(); o.type = type;
    o.frequency.setValueAtTime(fq, t); o.frequency.exponentialRampToValueAtTime(fq * 0.55, t + l);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, a), t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + l);
    o.connect(g); g.connect(hbBus); o.start(t); o.stop(t + l + 0.03);
  }
}
let heliSrc = null, heliGain = null, heliPan = null;
function heliSound(vol, pan) {          // the rotor loop: fades in as the helicopter comes, louder when close, panned to where it is
  if (!actx || !samples.heli) return;
  if (vol > 0.01 && !heliSrc) {
    heliSrc = actx.createBufferSource(); heliSrc.buffer = samples.heli; heliSrc.loop = true;
    heliGain = actx.createGain(); heliGain.gain.value = 0; heliSrc.connect(heliGain);
    heliPan = actx.createStereoPanner ? actx.createStereoPanner() : null;
    if (heliPan) { heliGain.connect(heliPan); heliPan.connect(actx.destination); } else heliGain.connect(actx.destination);
    heliSrc.start();
  }
  if (!heliSrc) return;
  const t = actx.currentTime; heliGain.gain.setTargetAtTime(vol, t, 0.25); heliPan?.pan.setTargetAtTime(pan, t, 0.2);
  if (vol <= 0.01 && heliGain.gain.value < 0.01) { try { heliSrc.stop(); } catch { /* already stopped */ } heliSrc.disconnect(); heliSrc = null; }
}
const heliPos = { x: 0, y: 21, z: 0 };
function dangerAudio(dt, on) {          // every frame: the heartbeat follows missionEvents.tension, the rotor follows the helicopter
  const e = missionEvents, tension = on ? e.tension : 0;
  tnS += (tension - tnS) * Math.min(1, dt * (tension > tnS ? 5 : 2.5));
  if (tnS < 0.02 && tension === 0) tnS = 0;
  if (actx && actx.state === 'running' && tnS > 0.04) {
    beatT -= dt;
    if (beatT <= 0) {                   // lub-dub, faster and louder the closer the danger is
      const iv = 1.05 - 0.72 * tnS, t = actx.currentTime + 0.02, vol = 0.3 + 0.7 * tnS;
      beatT = iv; thump(t, 62, 0.9 * vol, 0.16); thump(t + Math.min(0.17, iv * 0.3), 52, 0.65 * vol, 0.14); beatFlash = 1;
    }
  } else beatT = 0;
  beatFlash = Math.max(0, beatFlash - dt * 4.5);
  const w = (tnS > 0.04 ? Math.min(1, tnS * (0.3 + 0.7 * beatFlash) * 1.15) : 0).toFixed(2);
  if (w !== pulseW) { pulseW = w; pulseEl.style.opacity = w; }
  let vol = 0, pan = 0;
  if (on && e.state.startsWith('inspector')) {
    const dx = e.light.x - player.pos.x, dz = e.light.z - player.pos.z, dy = heliPos.y - player.pos.y, dist = Math.hypot(dx, dy, dz), flat = Math.max(1, Math.hypot(dx, dz));
    const phase = e.state === 'inspector-telegraph' ? Math.min(1, e.t / EV.inspector.telegraph) : e.state === 'inspector-end' ? 1 - Math.min(1, e.t / EV.inspector.fade) : 1;
    vol = Math.pow(Math.max(0, 1 - dist / 60), 1.3) * 0.9 * phase;
    pan = Math.max(-1, Math.min(1, (dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / flat));
  }
  heliSound(vol, pan);
}
function sfx(kind) {
  initAudio();
  const t = actx.currentTime, out = actx.createGain(); out.connect(actx.destination);
  if (kind === 'click') {
    const o = actx.createOscillator(); o.type = 'square'; o.frequency.value = 1500; o.connect(out);
    out.gain.setValueAtTime(0.08, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.04); o.start(t); o.stop(t + 0.05); return;
  }
  const n = actx.createBufferSource(); n.buffer = noise; const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3500;
  n.connect(f); f.connect(out); out.gain.setValueAtTime(0.5, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.25); n.start(t);
  const o = actx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
  const og = actx.createGain(); og.gain.setValueAtTime(0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(og); og.connect(actx.destination); o.start(t); o.stop(t + 0.2);
}

const POOL = 8;
const mkPool = (make) => Array.from({ length: POOL }, () => { const obj = make(); obj.visible = false; obj.frustumCulled = false; scene.add(obj); return { obj, life: 0, max: 1 }; });
const tracerPool = mkPool(() => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true }));
});
const sparkPool = mkPool(() => new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })));
let tracerI = 0, sparkI = 0;

function shoot() { if (locked && !ended && gun && gun.ready && player.mode === 'board') doShot(); }   // gun comes out when you land

function doShot() {
  if (!gun.fire()) { if (!gun.busy && gun.ammo <= 0) sfx('click'); return; }
  sfx('shot');
  player.pitch = Math.min(1.5, player.pitch + 0.012);          // small recoil
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = ray.intersectObjects(pieceMeshes.filter((m) => !pieces[m.name].removed && !pieces[m.name].doomed), false)[0];
  const end = hit ? hit.point.clone() : ray.ray.at(80, new THREE.Vector3());
  lastHit = hit ? `hit ${hit.object.name} on ${pieces[hit.object.name].square}` : 'miss';
  boss.boss.shot(!!hit);
  if (hit) onPieceHit(hit.object.name, hit);
  // tracer from the muzzle to the impact point
  const start = gun.muzzleWorld(camera);
  const tr = tracerPool[tracerI++ % POOL], pa = tr.obj.geometry.attributes.position;
  pa.setXYZ(0, start.x, start.y, start.z); pa.setXYZ(1, end.x, end.y, end.z); pa.needsUpdate = true;
  tr.life = tr.max = 0.08; tr.obj.visible = true;
  if (hit) { const sp = sparkPool[sparkI++ % POOL]; sp.obj.position.copy(end); sp.obj.scale.setScalar(0.5); sp.life = sp.max = 0.12; sp.obj.visible = true; }
}

// ---------- damage, HP, removal ----------
const targetEl = document.getElementById('target'), tName = document.getElementById('tname'), tFill = document.getElementById('tfill'), scoreEl = document.getElementById('score');
let targetUntil = 0, targetPiece = null, tFillW = '';
const pretty = (p) => `${p.color} ${p.type}`;
function showTarget(p, text) {
  targetPiece = p; targetUntil = performance.now() + 2500;
  tName.textContent = text ?? pretty(p);
  tName.style.color = p.color === PLAYER_SIDE ? '#8fc4ff' : '#ffb0a0';
  tFill.style.background = p.color === PLAYER_SIDE ? '#4a90d9' : '#d94a3d';
  targetEl.classList.add('on');
}
function addScore(n) { score += n; scoreEl.firstChild.textContent = score; }

function onPieceHit(name, hit) {
  const p = pieces[name];
  if (p.type === 'King') { showTarget(p, `${pretty(p)} — can't be shot`); p.flash = 0.25; boss.boss.shotKing(); return; }
  const local = p.mesh.worldToLocal(hit.point.clone());                 // piece-local units; origin = base centre
  const crit = local.z > p.mesh.geometry.boundingBox.max.z * CRIT_FROM;   // geometry is Z-up
  damagePiece(p, DAMAGE * (crit ? CRIT_MULT : 1));
}

function damagePiece(p, dmg) {
  if (typeof p === 'string') p = pieces[p];
  if (!p || p.removed || p.type === 'King') return;
  p.hp = Math.max(0, p.hp - dmg); p.lastHit = performance.now(); p.repairT = 0; p.flash = 1;
  const friendly = p.color === PLAYER_SIDE;
  addScore(friendly ? FRIENDLY_HIT : 10 * dmg);
  showTarget(p);
  if (friendly) boss.boss.friendlyFire(p.type, p.hp <= 0);
  if (p.hp <= 0) removePiece(p, friendly);
}

function removePiece(p, friendly) {
  p.removed = true; p.dying = 0;
  addScore(friendly ? FRIENDLY_KILL : VALUE[p.type]);
  if (!friendly) gun?.refill(REFILL[p.type] ?? 0);      // objective done (an enemy piece shot off the board): rounds come back (max 36)
  if (!friendly) boss.boss.pieceKilled(p);                // an enemy piece shot off the board: the boss checks it against his order
  events.dispatchEvent(new CustomEvent('pieceRemoved', { detail: { name: p.name, type: p.type, color: p.color, square: p.square } }));
  p.square = null;
}

function updatePieces(dt, now) {
  for (const p of pieceList) {
    const mat = p.mesh.material;
    if (p.removed) {
      if (!p.mesh.visible) continue;
      p.dying += dt; const k = Math.min(1, p.dying / 0.6);
      p.mesh.rotation.z = k * 1.3; p.mesh.scale.copy(p.baseScale).multiplyScalar(1 - k * k);
      p.flash = Math.max(p.flash, 0.7); shadowDirty = true;
      if (k >= 1) p.mesh.visible = false;
    } else if (p.hp < p.maxHp && (now - p.lastHit) / 1000 > REPAIR_AFTER) {
      p.repairT += dt;
      if (p.repairT >= REPAIR_EVERY) { p.repairT = 0; p.hp = Math.min(p.maxHp, p.hp + 1); }
    }
    if (p.flash > 0) { p.flash = Math.max(0, p.flash - dt * 4); mat.emissive.setRGB(p.flash * 0.95, p.flash * 0.05, p.flash * 0.05); }
  }
  if (targetPiece) {
    if (now > targetUntil) { targetEl.classList.remove('on'); targetPiece = null; }
    else { const w = (targetPiece.type === 'King' ? 100 : 100 * targetPiece.hp / targetPiece.maxHp) + '%'; if (w !== tFillW) { tFillW = w; tFill.style.width = w; } }
  }
}

// ---------- chess brain + bots (step 4b) ----------
let brain = null, director = null, moveAnim = null, botClient = null;
const bannerEl = document.getElementById('banner');
const tintMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const tintFrom = new THREE.Mesh(new THREE.PlaneGeometry(SQ * 0.94, SQ * 0.94), tintMat(0xffc23a));
const tintTo = new THREE.Mesh(new THREE.PlaneGeometry(SQ * 0.94, SQ * 0.94), tintMat(0xff3a2a));
for (const t of [tintFrom, tintTo]) { t.rotation.x = -Math.PI / 2; t.visible = false; t.renderOrder = 2; scene.add(t); }
// the path a moving piece will sweep (damage zone): orange tiles between 'from' and 'to'
const pathMat = tintMat(0xff7a1a);
const pathTints = Array.from({ length: 12 }, () => { const t = new THREE.Mesh(new THREE.PlaneGeometry(SQ * 0.94, SQ * 0.94), pathMat); t.rotation.x = -Math.PI / 2; t.visible = false; t.renderOrder = 2; scene.add(t); return t; });
const hidePath = () => { for (const t of pathTints) t.visible = false; };
let zone = null;            // live damage zone while a bot move animates: { mv, squares:Set, k, hit }
const sqWorld = (i) => squareToWorld(i & 7, (i >> 3) + 1);
const clockEls = { White: document.getElementById('clk-White'), Black: document.getElementById('clk-Black') };
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function updateClocks() {
  if (!director) return;
  for (const c of ['White', 'Black']) {
    const el = clockEls[c], left = director.clocks[c];
    const txt = fmt(left), run = director.onClock === c, low = left < 30;
    if (el._t !== txt) { el._t = txt; el.querySelector('b').textContent = txt; }
    if (el._r !== run) { el._r = run; el.classList.toggle('run', run); }
    if (el._l !== low) { el._l = low; el.classList.toggle('low', low); }
  }
}
function updateTints(sec) {
  updateClocks();
  const a = 0.3 + 0.25 * Math.sin(sec * 10);
  tintFrom.material.opacity = a * 0.7; tintTo.material.opacity = a; pathMat.opacity = a * 0.85;
}

function killVisual(c) { if (c && !c.removed) { c.removed = true; c.dying = 0; c.square = null; } }   // bot capture: no score, no event

function promote(p) {
  const q = Object.values(pieces).find((x) => x.color === p.color && x.name.startsWith('Queen_'));
  if (!q) return;
  p.type = 'Queen'; p.hp = p.maxHp = HP.Queen;
  p.mesh.geometry = q.mesh.geometry; p.mesh.rotation.copy(q.baseRot);
  p.baseScale.copy(q.baseScale); p.mesh.scale.copy(q.baseScale); p.radius = q.radius; p.height = q.height; shadowDirty = true;
}

const hooks = {
  warn(mv) {
    const a = sqWorld(mv.from), b = sqWorld(mv.to);
    tintFrom.position.set(a.x, 0.04, a.z); tintTo.position.set(b.x, 0.04, b.z);
    tintFrom.visible = tintTo.visible = true;
    // damage zone preview: every square the move sweeps (a knight has none: only its landing square, already red)
    { const sq = squareAt(player.pos.x, player.pos.z, SQ); boss.boss.warn(mv, player.mode === 'board' && (sq === mv.to || pathSquares(mv).includes(sq))); }   // is the player in the way?
    pathSquares(mv).filter((i) => i !== mv.to).slice(0, pathTints.length).forEach((i, n) => { const w = sqWorld(i); pathTints[n].position.set(w.x, 0.03, w.z); pathTints[n].visible = true; });
  },
  unwarn() { tintFrom.visible = tintTo.visible = false; hidePath(); },
  moveStart(mv) {
    const entry = (name, from, to) => {
      const p = pieces[name], a = sqWorld(from), b = sqWorld(to);
      p.square = sqName(to);
      return { p, from: p.mesh.position.clone(), delta: new THREE.Vector3((b.x - a.x) / S, 0, (b.z - a.z) / S) };
    };
    zone = { mv, squares: new Set(pathSquares(mv)), k: 0, hit: false };      // the damage zone goes live with the move
    moveAnim = [entry(mv.piece.name, mv.from, mv.to)];
    if (mv.castle) moveAnim.push(entry(mv.castle.rook.name, mv.castle.rf, mv.castle.rt));
    if (mv.capture) { const c = pieces[mv.capture.name]; if (c) c.doomed = true; }
  },
  animate(mv, k) {
    if (zone) zone.k = k;
    if (!moveAnim) return;
    shadowDirty = true;
    const knight = mv.piece.type === 'Knight';
    for (const e of moveAnim) {
      if (e.p.removed) continue;                       // shot while moving: its death animation takes over
      if (knight && e === moveAnim[0]) {                 // knights vanish and reappear
        const gone = k < 0.4, s = gone ? 1 - k / 0.4 : (k - 0.4) / 0.6;
        e.p.mesh.position.copy(e.from); if (!gone) e.p.mesh.position.add(e.delta);
        e.p.mesh.scale.copy(e.p.baseScale).multiplyScalar(Math.max(0.001, s));
      } else {
        const t = k * k * (3 - 2 * k);                   // ease in/out
        e.p.mesh.position.copy(e.from).addScaledVector(e.delta, t);
      }
    }
  },
  moveEnd(mv) {
    boss.boss.moveEnd(mv);
    zone = null;                                       // the move is over: nothing hurts any more
    shadowDirty = true;
    for (const e of moveAnim || []) {
      e.p.mesh.position.copy(e.from).add(e.delta);
      if (!e.p.removed) e.p.mesh.scale.copy(e.p.baseScale);
    }
    moveAnim = null;
    if (mv.capture) killVisual(pieces[mv.capture.name]);
    if (mv.promotion) promote(pieces[mv.piece.name]);
  },
  gameOver(st) {
    bannerEl.textContent = st.result === 'timeout' ? `${st.reason.toUpperCase()} — ${st.winner} wins` : st.result === 'checkmate' ? `CHECKMATE — ${st.winner} wins` : st.result === 'stalemate' ? 'STALEMATE — draw' : `DRAW — ${st.reason}`;
    bannerEl.classList.add('on');
    boss.boss.gameOver(st);
    endGame('win', bannerEl.textContent, 'The bots finished their game.', 2600);
  },
};

function startGame() {
  if (brain) return;
  brain = new Chess(Object.values(pieces).filter((p) => p.square).map((p) => ({ name: p.name, type: p.type, color: p.color, square: p.square })));
  if (!brain.king.White || !brain.king.Black) { console.error('Chess brain: a king is missing, bots disabled'); brain = null; return; }
  if (brain.key().slice(0, 64) !== Chess.standard().key().slice(0, 64)) console.warn('Chess brain: pieces are not on the standard start squares:', Object.values(pieces).map((p) => `${p.name}@${p.square}`).join(' '));
  const bots = botClient = new BotClient(LEVELS.normal);   // search runs in a worker: never blocks a frame
  director = new Director({ brain, choose: (b) => bots.choose(b), hooks, clock: 600 });
  director.start();
  boss.boss.start();                                       // the boss comes on the radio while you are still on the platform
}

// the player shot a piece off the board: the brain forgets it and the bots re-think
events.addEventListener('pieceRemoved', (e) => { if (brain && brain.removePiece(e.detail.name)) director.notifyRemoval(); });

// ---------- player health: you die from a damage zone, never from touching a piece ----------
const hpEl = document.getElementById('hp'), hpFill = hpEl.querySelector('i'), hurtEl = document.getElementById('hurt');
let hpW = '';
function damagePlayer(n) {
  const now = performance.now() / 1000;
  if (player.dead || now < player.invulnUntil) return;
  player.hp = Math.max(0, player.hp - n); player.hurtAt = now; player.invulnUntil = now + PLAYER.iframes;
  hurtEl.style.opacity = 1;
  boss.boss.hurt(player.hp, PLAYER.hp);
  if (player.hp <= 0) die();
}
function die() {
  player.dead = true;
  boss.boss.failed();
  endGame('fail', 'MISSION FAILED', 'A moving piece crushed you.', 500);
}
// A piece hurts only while it MOVES: along its path, or on a knight's landing square. Once per move.
function zoneTick(dt) {
  const now = performance.now() / 1000;
  if (!player.dead && player.hp < PLAYER.hp && now - player.hurtAt > PLAYER.regenAfter) player.hp = Math.min(PLAYER.hp, player.hp + PLAYER.regenPerSec * dt);
  if (!zone || zone.hit || player.dead || player.mode !== 'board' || player.pos.y > PLAYER.zoneHeight) return;
  const mover = pieces[zone.mv.piece.name];
  if (!mover || mover.removed || !zoneActive(zone.mv, zone.k)) return;     // shot dead mid-move, or a knight still vanished
  if (zone.squares.has(squareAt(player.pos.x, player.pos.z, SQ))) { zone.hit = true; damagePlayer(PLAYER.zoneDamage); }
}
function updateHpHud(dt) {
  const w = (100 * player.hp / PLAYER.hp) + '%';
  if (w !== hpW) { hpW = w; hpFill.style.width = w; hpEl.classList.toggle('low', player.hp <= PLAYER.hp * 0.5); }
  const o = Math.max(0, parseFloat(hurtEl.style.opacity || 0) - dt * 1.6); hurtEl.style.opacity = o;
}

const wpTmp = new THREE.Vector3();
function step(dt) {
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + touch.moveY;
  const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + touch.moveX;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  let dx = -sin * f + cos * r, dz = -cos * f - sin * r;
  const len = Math.hypot(dx, dz);
  if (len > 0) { const mag = Math.min(1, len) * SPEED * dt / len; dx *= mag; dz *= mag; }   // analog stick = partial speed; keys = full speed
  moving = len > 0;
  player.pos.x += dx; player.pos.z += dz;

  // jump + gravity (platform -> fall -> board)
  if ((keys.Space || touch.jump) && player.onGround) { player.vy = JUMP; player.onGround = false; }
  const prevY = player.pos.y;
  player.vy -= GRAVITY * dt;
  player.pos.y += player.vy * dt;
  let ground = -Infinity;
  if (player.mode === 'board') ground = 0;
  else if (Math.hypot(player.pos.x - PLAT.x, player.pos.z - PLAT.z) < PLAT.r && prevY >= PLAT.y - 0.05) ground = PLAT.y;
  else if (Math.abs(player.pos.x) <= LIMIT && Math.abs(player.pos.z) <= LIMIT && prevY >= 0) ground = 0;
  if (player.pos.y <= ground) {
    player.pos.y = ground; player.vy = 0; player.onGround = true;
    if (player.mode === 'platform' && ground === 0) { player.mode = 'board'; boss.boss.landed(); if (!drawn && gun) { drawn = true; gun.draw(); } }   // landed: draw the gun
  } else player.onGround = false;
  // invisible walls round the whole board edge + a catch zone below (zones.js): nobody walks off or hides in a gap
  if (containPlayer(player.pos, { limit: LIMIT, wallTopY: PLAT.y - 0.6, catchY: CATCH_Y, hard: player.mode === 'board', dt }) === 'caught') {
    player.pos.set(PLAT.x, PLAT.y, PLAT.z); player.vy = 0; player.onGround = true; player.mode = 'platform';
  }

  // pieces are solid (you can jump over a pawn: low pieces only block below their height)
  const wp = wpTmp;
  for (const p of pieceList) {
    if (p.removed || !p.mesh.visible) continue;
    p.mesh.getWorldPosition(wp);
    if (player.pos.y > p.height) continue;                    // only above a piece's top (a pawn is ~3.5 m: a jump never clears it)
    const ox = player.pos.x - wp.x, oz = player.pos.z - wp.z, d = Math.hypot(ox, oz), min = p.radius + RADIUS;
    if (d < min) { const k = (min - d) / (d || 1); player.pos.x += (d ? ox : 1) * k; player.pos.z += (d ? oz : 0) * k; }
  }
  if (player.mode === 'board') { player.pos.x = Math.max(-LIMIT, Math.min(LIMIT, player.pos.x)); player.pos.z = Math.max(-LIMIT, Math.min(LIMIT, player.pos.z)); }   // pushed out of a piece into the wall: the wall wins

}

function updateCamera() {
  camera.position.set(player.pos.x, player.pos.y + EYE, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
}

// ---------- random events (src/events.js): sniper from above + inspector spotlight ----------
// Sniper: a red dot searches the board; when it finds you a warning shows, and 2-3 s later it shoots unless a piece blocks the line. Inspector: a circle of light sweeps the board; inside it = mission failed.
const alertEl = document.getElementById('alert');
const endEl = document.getElementById('end'), endTitle = document.getElementById('end-title'), endSub = document.getElementById('end-sub');
let ended = false, endTimer = 0, hiddenNow = false, hiddenAcc = 1, alertKey = '';
const sniperPos = new THREE.Vector3();
const eventVisuals = [];
const addVisual = (o) => { o.visible = false; o.frustumCulled = false; scene.add(o); eventVisuals.push(o); return o; };
const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });

const drone = new THREE.Group();
drone.add(new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), new THREE.MeshBasicMaterial({ color: 0x20252e, fog: false })));
const droneEye = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2a1a, fog: false })); droneEye.position.set(0, -0.8, 0); drone.add(droneEye);
addVisual(drone);
const muzzleFlash = addVisual(new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false })));
muzzleFlash.scale.setScalar(9);
const rifleMuzzle = new THREE.Vector3();
const laser = addVisual(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true), glow(0xff2a1a, 0.7)));
const reticle = new THREE.Group();
const ringA = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40), glow(0xff3a2a, 0.9)), dotA = new THREE.Mesh(new THREE.CircleGeometry(0.18, 16), glow(0xff3a2a, 1));
for (const m of [ringA, dotA]) { m.rotation.x = -Math.PI / 2; reticle.add(m); }
addVisual(reticle);
const lightGrp = new THREE.Group();
const lightDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 56), glow(0xfff0b0, 0.4)), lightRim = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 56), glow(0xffffff, 0.9));
const lightCone = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 1, 1, 40, 1, true), glow(0xfff0b0, 0.08));
for (const m of [lightDisc, lightRim]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 3; m.material.polygonOffset = true; m.material.polygonOffsetFactor = -4; m.material.polygonOffsetUnits = -4; }
lightDisc.position.y = lightRim.position.y = 0.07;
lightGrp.add(lightDisc, lightRim, lightCone);
addVisual(lightGrp);

const Y_AXIS = new THREE.Vector3(0, 1, 0), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
function aimBeam(a, b, width) {      // stretch the thin cylinder from a to b
  tmpA.subVectors(b, a); const len = tmpA.length();
  laser.position.copy(a).addScaledVector(tmpA, 0.5); laser.scale.set(width, len, width);
  laser.quaternion.setFromUnitVectors(Y_AXIS, tmpA.divideScalar(len || 1));
}
const losRay = new THREE.Raycaster();
function playerHidden() {            // is a piece between the sniper and you right now?
  tmpA.set(player.pos.x, player.pos.y + 1.0, player.pos.z); tmpB.subVectors(tmpA, sniperPos);
  const dist = tmpB.length(); losRay.set(sniperPos, tmpB.divideScalar(dist)); losRay.far = dist - 0.3;
  return losRay.intersectObjects(pieceMeshes.filter((m) => m.visible && !pieces[m.name].removed), false).length > 0;
}
alertEl.innerHTML = '<b></b><span></span>';
const alertTitle = alertEl.firstChild, alertSub = alertEl.lastChild;
function showAlert(text, cls, title = 'DANGER') {        // red box at the top centre: title + what is going on
  const key = text + '|' + cls + '|' + title; if (key === alertKey) return; alertKey = key;
  alertTitle.textContent = text ? title : ''; alertSub.textContent = text; alertEl.className = text ? 'on ' + (cls || '') : '';
}

const missionEvents = new RandomEvents({ hooks: {
  change(name) { boss.boss.event(name); },          // the DANGER banner follows the state every frame (drawEvents)
  fail(kind) {
    boss.boss.failed();
    if (kind === 'sniper') { hurtEl.style.opacity = 1; if (!playSample('shot', 1)) sfx('shot'); muzzleFlash.position.copy(rifle ? rifleMuzzle : drone.position); muzzleFlash.visible = true; setTimeout(() => { muzzleFlash.visible = false; }, 160); endGame('fail', 'MISSION FAILED', 'The sniper got you. Hide behind a piece when you are targeted.', 1100); }
    else { hurtEl.style.opacity = 1; endGame('fail', 'MISSION FAILED', 'The inspector spotted you in the light.', 1100); }
  },
} });
const evCtx = { active: false, x: 0, z: 0, hidden: playerHidden };
function eventsTick(dt) {
  evCtx.active = player.mode === 'board' && !player.dead && !!director && !director.status?.over;
  evCtx.x = player.pos.x; evCtx.z = player.pos.z;
  const st = missionEvents.state;
  if (st === 'sniper-search' || st === 'sniper-lock') sniperPos.set(missionEvents.sniper.x, missionEvents.sniper.y, missionEvents.sniper.z);
  if (st === 'sniper-lock') { hiddenAcc += dt; if (hiddenAcc > 0.12) { hiddenAcc = 0; hiddenNow = playerHidden(); } }
  missionEvents.update(dt, evCtx);
  drawEvents(performance.now() / 1000);
}
let heliYaw = 0, lastDraw = 0;
const HELI_Y = 21;        // hover height of the helicopter (metres above the board)
function drawEvents(sec) {
  const dtDraw = Math.min(0.1, Math.max(0, sec - lastDraw)); lastDraw = sec;
  const e = missionEvents, st = e.state, sn = st === 'sniper-search' || st === 'sniper-lock', ins = st.startsWith('inspector');
  drone.visible = sn && !rifle; laser.visible = reticle.visible = sn; if (rifle) rifle.object.visible = sn;
  if (sn) {
    const lock = st === 'sniper-lock';
    reticle.position.set(e.reticle.x, 0.08, e.reticle.z);
    reticle.scale.setScalar(lock ? 1.7 - 0.7 * e.tension : 1.2);
    ringA.material.opacity = lock ? 0.6 + 0.4 * Math.sin(sec * 24) : 0.7;
    tmpB.set(e.reticle.x, lock ? 0.9 : 0.08, e.reticle.z);    // what the sniper is aiming at: the dot (it chases you, so run and it falls behind)
    drone.position.set(e.sniper.x, e.sniper.y, e.sniper.z);
    if (rifle) {                                          // the rifle hangs far away and high up, pointed at its target
      rifle.object.position.copy(drone.position); rifle.object.lookAt(tmpB);
      tmpA.subVectors(tmpB, drone.position).normalize(); rifleMuzzle.copy(drone.position).addScaledVector(tmpA, rifle.half);
      aimBeam(rifleMuzzle, tmpB, lock ? 1.1 : 0.5);
    } else aimBeam(drone.position, tmpB, lock ? 1.1 : 0.5);
    laser.material.opacity = lock ? 0.3 + 0.55 * e.tension : 0.25;
    if (lock) { if (hiddenNow) showAlert('You are hidden — stay behind cover', 'safe', 'SAFE'); else showAlert('The sniper has you in his scope — hide behind a piece or run out of the red dot', ''); }
    else showAlert('The sniper is trying to find you — stay out of the red dot', '');
  }
  lightGrp.visible = ins && e.light.on > 0.01;
  if (heli) heli.object.visible = ins;
  if (lightGrp.visible) {
    const on = e.light.on, flash = st === 'inspector-sweep' ? 0.75 + 0.25 * Math.sin(sec * 14) : 1, r = e.light.r;
    lightGrp.position.set(e.light.x, 0, e.light.z);
    lightDisc.scale.set(r, r, 1); lightRim.scale.set(r, r, 1);
    let apex = 40;
    if (heli) {                                         // the helicopter is the source: it hovers over the circle and the cone leaves its belly
      const dx = e.light.tx - e.light.x, dz = e.light.tz - e.light.z, moving = Math.hypot(dx, dz) > 0.5;
      if (st === 'inspector-telegraph' && e.t < 0.1) heliYaw = Math.atan2(dx, dz);     // spawns already facing its way
      if (moving) { let d = Math.atan2(dx, dz) - heliYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); heliYaw += d * Math.min(1, dtDraw * 2.5); }
      const rise = st === 'inspector-telegraph' ? 1 - Math.min(1, e.t / EV.inspector.telegraph) : st === 'inspector-end' ? Math.min(1, e.t / EV.inspector.fade) : 0;   // flies in from above, leaves upward
      const y = HELI_Y + rise * rise * 16 + Math.sin(sec * 1.7) * 0.12;
      heliPos.y = y; heli.object.position.set(e.light.x, y, e.light.z); heli.object.rotation.set(moving ? 0.1 : 0.03, heliYaw, Math.sin(sec * 1.3) * 0.02, 'YXZ');
      heli.spin(sec); apex = y - heli.belly;
    }
    lightCone.scale.set(r, apex, r); lightCone.position.y = apex / 2;
    lightDisc.material.opacity = 0.42 * on * flash; lightRim.material.opacity = 0.95 * on; lightCone.material.opacity = 0.09 * on * flash;
  }
  if (st === 'inspector-sweep' && e.exposure > 0.05) showAlert('The helicopter has you in the light — get out of it!', '');
  else if (st === 'inspector-telegraph' || st === 'inspector-sweep') showAlert('The helicopter is trying to find you — avoid the spotlight', '');
  else if (!sn) showAlert('');
  if (st !== 'sniper-lock') hiddenNow = false;
}

function endGame(kind, title, sub, delay = 900) {
  if (ended) return; ended = true;
  missionEvents.stop(); showAlert(''); touch.reset();
  keys.KeyW = keys.KeyA = keys.KeyS = keys.KeyD = keys.Space = false;
  endTitle.textContent = title; endSub.textContent = sub; endEl.dataset.kind = kind;
  endTimer = setTimeout(() => {
    for (const o of eventVisuals) o.visible = false;
    document.exitPointerLock?.(); setPlaying(false);
    endEl.classList.add('show'); document.getElementById('end-retry').focus({ preventScroll: true });
  }, delay);
}
// RETRY restarts in place: no page reload, so the audio, the loaded models and the fullscreen / pointer lock all stay.
function resetGame() {
  clearTimeout(endTimer); ended = false;
  endEl.classList.remove('show'); bannerEl.classList.remove('on'); bannerEl.textContent = '';
  for (const p of pieceList) {                      // every piece back on its start square (promotions undone, shot pieces back)
    const i = p.init; if (!i) continue;
    p.type = i.type; p.hp = p.maxHp = i.hp; p.square = i.square; p.radius = i.radius; p.height = i.height;
    p.removed = false; p.doomed = false; p.dying = 0; p.flash = 0; p.lastHit = -1e9; p.repairT = 0;
    p.baseScale.copy(i.scale); p.mesh.geometry = i.geo; p.mesh.position.copy(i.pos); p.mesh.rotation.copy(i.rot); p.mesh.scale.copy(i.scale);
    p.mesh.visible = true; p.mesh.material.emissive.setRGB(0, 0, 0);
  }
  shadowDirty = true;
  botClient?.terminate(); botClient = null; brain = null; director = null; moveAnim = null; zone = null;   // the bots start a fresh game on the first shot / landing
  tintFrom.visible = tintTo.visible = false; hidePath();
  for (const c of ['White', 'Black']) { const el = clockEls[c]; el.querySelector('b').textContent = '10:00'; el._t = el._r = el._l = undefined; el.classList.remove('run', 'low'); }
  started = false; drawn = false; moving = false; lastHit = ''; score = 0; scoreEl.firstChild.textContent = 0;
  targetEl.classList.remove('on'); targetPiece = null;
  Object.assign(player, { vy: 0, onGround: true, yaw: 0, pitch: -0.35, mode: 'platform', hp: PLAYER.hp, dead: false, hurtAt: -1e9, invulnUntil: 0 });
  player.pos.set(PLAT.x, PLAT.y, PLAT.z);
  gun?.reset();
  hurtEl.style.opacity = 0; hpW = '';
  missionEvents.reset(); showAlert(''); hiddenNow = false; for (const o of eventVisuals) o.visible = false;
  tnS = 0; beatT = 0; pulseW = ''; pulseEl.style.opacity = 0; heliSound(0, 0);
  boss.reset(); touch.reset(); for (const k of Object.keys(keys)) keys[k] = false;
  msg.textContent = touchMode ? 'Tap to play' : 'Click to play';
}
function retry() {
  resetGame(); initAudio();
  if (touchMode) { goFullscreen(); setPlaying(true); }
  else { try { Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => {}); } catch { /* the overlay asks for a click instead */ } }
}
document.getElementById('end-retry').addEventListener('click', retry);
addEventListener('keydown', (e) => { if (ended && endEl.classList.contains('show') && (e.code === 'Enter' || e.code === 'NumpadEnter')) retry(); });

// ---------- main loop ----------
let ready = false, last = performance.now();

// Adaptive resolution: if frames get slow the render resolution drops a little, then creeps back up when there is headroom.
let perfAcc = 0, perfN = 0, perfWin = 0, perfBackoff = 8, lastDrop = -1e9, lastRaise = -1e9, hudAcc = 0;
function adaptResolution(rawMs, nowSec) {
  if (rawMs > 250) return;                         // tab was hidden / debugger pause: not a real measurement
  perfAcc += rawMs; perfN++; perfWin += rawMs;
  if (perfWin < 2000) return;
  const avg = perfAcc / perfN; perfAcc = perfN = perfWin = 0;
  if (avg > 21 && pixelRatio > 0.6) {              // under ~48 fps: render fewer pixels
    if (nowSec - lastRaise < 15) perfBackoff = Math.min(60, perfBackoff * 2);   // it struggled right after a raise: wait longer next time
    pixelRatio = Math.max(0.6, pixelRatio - 0.15); lastDrop = nowSec; renderer.setPixelRatio(pixelRatio);
  } else if (avg < 17.8 && pixelRatio < MAX_PR && nowSec - lastDrop > perfBackoff) {
    pixelRatio = Math.min(MAX_PR, pixelRatio + 0.1); lastRaise = nowSec; renderer.setPixelRatio(pixelRatio);
  }
}

// Compile every shader and upload every texture while the loading screen still covers the scene,
// so nothing hitches on the first warning glow, first shot, or the landing draw.
function warmUp() {
  const pooled = [...tracerPool, ...sparkPool];
  for (const f of pooled) f.obj.visible = true;
  for (const o of eventVisuals) o.visible = true;
  tintFrom.visible = tintTo.visible = true;
  updateCamera(); renderer.compile(scene, camera);
  renderer.shadowMap.needsUpdate = true;
  renderer.autoClear = false; renderer.clear();
  renderer.render(scene, camera); gun.render(renderer, true);
  for (const f of pooled) f.obj.visible = false;
  for (const o of eventVisuals) o.visible = false;
  tintFrom.visible = tintTo.visible = false;
}

const ammoEl = document.getElementById('ammo'), ammoNum = ammoEl.querySelector('b'), ammoCap = ammoEl.querySelector('small'), ammoNote = ammoEl.querySelector('em');
ammoCap.textContent = '/ ' + AMMO_MAX;
function updateAmmo() {
  if (!gun) return;
  const a = String(gun.ammo), note = gun.ammo <= 6 ? 'SHOOT A PIECE FOR AMMO' : '';
  if (ammoNum.textContent !== a) ammoNum.textContent = a;
  if (ammoNote.textContent !== note) ammoNote.textContent = note;
  ammoEl.classList.toggle('low', gun.ammo <= 3);
}

function frame(t) {
  const raw = t - last, dt = Math.min(0.05, raw / 1000); last = t;
  if (ready && locked) adaptResolution(raw, t / 1000);
  if (ready && locked && !ended) { if (touch.fire) shoot(); step(dt); director?.update(dt); zoneTick(dt); eventsTick(dt); }   // hold FIRE = keep shooting (the gun limits the rate)
  if (ready) dangerAudio(Math.min(0.1, raw / 1000), locked && !ended);   // heartbeat + rotor (silent while paused / on the end screen)
  updateTints(t / 1000);
  if (ready && (locked || ended)) bossTick(dt, t / 1000);   // keeps talking through the end screen delay, frozen while paused
  updateHpHud(Math.min(0.05, raw / 1000));
  hintEl.classList.toggle('on', locked && player.mode === 'platform');
  updateCamera();
  gun?.update(dt, moving && player.onGround && locked);
  if (ready) updatePieces(dt, performance.now());
  for (const pool of [tracerPool, sparkPool]) for (const f of pool) {
    if (f.life <= 0) continue;
    f.life -= dt; f.obj.material.opacity = Math.max(0, f.life / f.max);
    if (f.life <= 0) f.obj.visible = false;
  }
  hudAcc += raw;
  if (hudAcc > 120) { hudAcc = 0; updateAmmo(); hud.textContent = ready ? `square ${worldToSquare(player.pos) ?? '—'}   ammo ${gun ? gun.ammo : 0}/${AMMO_MAX}${gun?.busy ? ' (busy)' : ''}   ${lastHit}${director ? `   ${brain.turn} · ${director.phase}` : ''}` : ''; }
  renderer.shadowMap.needsUpdate = shadowDirty; shadowDirty = false;     // static shadows: redraw only when something moved
  renderer.autoClear = false; renderer.clear();
  renderer.render(scene, camera);
  gun?.render(renderer);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

loadAll().then(() => splashDone).then(() => { ready = true; window.game = { boss, missionEvents, endGame, step, damagePlayer, get zone() { return zone; }, get brain() { return brain; }, get director() { return director; }, gun, player, scene, camera, pieces, doShot, damagePiece, events, get score() { return score; } }; msg.textContent = prefersTouch ? 'Tap to play' : 'Click to play'; msg.classList.add('cta'); bar.parentElement.style.display = 'none';
    const chip = (t) => `<span>${t}</span>`;
    document.getElementById('controls').innerHTML = prefersTouch
      ? [chip('Left thumb: move'), chip('Drag right side: look'), chip('FIRE (hold to keep shooting)'), chip('JUMP')].join('')
      : ['WASD / Arrows: move', 'Space: jump', 'Mouse: look', 'Left click / 5: shoot', 'Esc: pause'].map(chip).join('');
  })
  .catch((e) => { msg.textContent = 'Failed to load assets: ' + e.message; console.error(e); });
