import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { Gun, MAG } from './gun.js';
import { Chess, sqName } from './chess.js';
import { chooseMove, LEVELS } from './bot.js';
import { Director } from './director.js';

// ---------- constants ----------
const SQ = 4;                       // one chess square = 4 metres in the world
const SRC_SQ = 91.11;               // one square in the FBX files (units)
const S = SQ / SRC_SQ;              // FBX units -> metres
const BOARD_CENTER_SRC = -2.445;    // board centre in FBX units (x and z)
const EYE = 1.7, RADIUS = 0.35, SPEED = 6, JUMP = 6, GRAVITY = 16;
const LIMIT = 4 * SQ + 0.4;         // walkable half-size (board + a little border)
const PLAT = { x: 0, z: LIMIT + 0.6, y: 10, r: 3.5 };   // the flying platform you spawn on (overhangs the board edge)

// ---- game balance (tune by playing) ----
const PLAYER_SIDE = 'White';                       // hitting your own side = friendly fire
const HP = { Pawn: 3, Knight: 6, Bishop: 6, Rook: 8, Queen: 12, King: Infinity };   // King can't be shot
const VALUE = { Pawn: 100, Knight: 300, Bishop: 300, Rook: 500, Queen: 900, King: 0 };
const DAMAGE = 1, CRIT_MULT = 2, CRIT_FROM = 0.72;  // upper 28% of a piece (horse head, mitre, rook crown) = weak point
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const splashDone = (async () => {
  await wait(150); splash.classList.add('in');       // logo + name fade in
  await wait(2700); splash.classList.add('out');     // hold, then fade out
  overlayEl.style.display = 'flex'; await wait(30); overlayEl.classList.add('show');
  await wait(800); splash.remove();
})();
const stepDone = (id) => document.getElementById('st-' + id)?.classList.add('done');

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
      baseScale: m.scale.clone(), baseRot: m.rotation.clone(), doomed: false, radius: Math.max(size.x, size.z) / 2 * S * 0.9 };
  });
}

async function loadAll() {
  const gunObj = new Gun(innerWidth / innerHeight);
  const tick = (id) => (v) => { stepDone(id); return v; };
  const [board, black, white] = await Promise.all([
    load('assets/chess/Chess_Board_Collection.fbx').then(tick('board')),
    load('assets/chess/Black_Chess_Pieces.fbx').then(tick('black')),
    load('assets/chess/White_Chess_Pieces.fbx').then(tick('white')),
    gunObj.load('assets/Glock17/Glock17.fbx', onProg('gun')).then(tick('gun')),
  ]);
  setupBoard(board); setupPieces(black, 'Black'); setupPieces(white, 'White');
  gun = gunObj;
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (const p of Object.values(pieces)) { p.mesh.getWorldPosition(v); p.square = worldToSquare(v); }
  console.log('Pieces:', Object.values(pieces).map((p) => `${p.name}@${p.square}`).join(' '));
}

let gun = null;

// ---------- player ----------
const player = { pos: new THREE.Vector3(PLAT.x, PLAT.y, PLAT.z), vy: 0, onGround: true, yaw: 0, pitch: -0.35, mode: 'platform' };   // 'platform' -> falling -> 'board'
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
overlay.addEventListener('click', () => { if (ready) renderer.domElement.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked ? 'none' : 'flex';
  if (locked && !started && gun) { started = true; startGame(); }   // the bots open as you spawn on the platform
  if (!locked) msg.textContent = 'Paused — click to continue';
});
addEventListener('mousemove', (e) => {
  if (!locked) return;
  player.yaw -= e.movementX * 0.0022;
  player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - e.movementY * 0.0022));
});
addEventListener('mousedown', (e) => { if (locked && e.button === 0) shoot(); });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); gun?.resize(innerWidth / innerHeight); });

// ---------- shooting ----------
const ray = new THREE.Raycaster();
let lastHit = '';
const fx = [];                                   // short-lived tracers / sparks
const sparkTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  const r = g.createRadialGradient(16, 16, 1, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.4, '#ffc866'); r.addColorStop(1, 'rgba(255,120,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();

let actx = null, noise = null;
function sfx(kind) {
  actx ??= new (window.AudioContext || window.webkitAudioContext)();
  const t = actx.currentTime, out = actx.createGain(); out.connect(actx.destination);
  if (kind === 'click') {
    const o = actx.createOscillator(); o.type = 'square'; o.frequency.value = 1500; o.connect(out);
    out.gain.setValueAtTime(0.08, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.04); o.start(t); o.stop(t + 0.05); return;
  }
  if (!noise) { noise = actx.createBuffer(1, actx.sampleRate * 0.3, actx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const n = actx.createBufferSource(); n.buffer = noise; const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3500;
  n.connect(f); f.connect(out); out.gain.setValueAtTime(0.5, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.25); n.start(t);
  const o = actx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
  const og = actx.createGain(); og.gain.setValueAtTime(0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(og); og.connect(actx.destination); o.start(t); o.stop(t + 0.2);
}

function addFx(obj, life) { scene.add(obj); fx.push({ obj, life, max: life }); }

function shoot() { if (locked && gun && gun.ready && player.mode === 'board') doShot(); }   // gun comes out when you land

function doShot() {
  if (!gun.fire()) { if (!gun.busy && gun.ammo <= 0) sfx('click'); return; }
  sfx('shot');
  player.pitch = Math.min(1.5, player.pitch + 0.012);          // small recoil
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = ray.intersectObjects(pieceMeshes.filter((m) => !pieces[m.name].removed && !pieces[m.name].doomed), false)[0];
  const end = hit ? hit.point.clone() : ray.ray.at(80, new THREE.Vector3());
  lastHit = hit ? `hit ${hit.object.name} on ${pieces[hit.object.name].square}` : 'miss';
  if (hit) onPieceHit(hit.object.name, hit);
  // tracer from the muzzle to the impact point
  const start = gun.muzzleWorld(camera);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true }));
  addFx(line, 0.08);
  if (hit) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); sp.position.copy(end); sp.scale.setScalar(0.5); addFx(sp, 0.12); }
}

// ---------- damage, HP, removal ----------
const targetEl = document.getElementById('target'), tName = document.getElementById('tname'), tFill = document.getElementById('tfill'), scoreEl = document.getElementById('score');
let targetUntil = 0, targetPiece = null;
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
  if (p.type === 'King') { showTarget(p, `${pretty(p)} — can't be shot`); p.flash = 0.25; return; }
  const local = p.mesh.worldToLocal(hit.point.clone());                 // piece-local units; origin = base centre
  const crit = local.y > p.mesh.geometry.boundingBox.max.y * CRIT_FROM;
  damagePiece(p, DAMAGE * (crit ? CRIT_MULT : 1));
}

function damagePiece(p, dmg) {
  if (typeof p === 'string') p = pieces[p];
  if (!p || p.removed || p.type === 'King') return;
  p.hp = Math.max(0, p.hp - dmg); p.lastHit = performance.now(); p.repairT = 0; p.flash = 1;
  const friendly = p.color === PLAYER_SIDE;
  addScore(friendly ? FRIENDLY_HIT : 10 * dmg);
  showTarget(p);
  if (p.hp <= 0) removePiece(p, friendly);
}

function removePiece(p, friendly) {
  p.removed = true; p.dying = 0;
  addScore(friendly ? FRIENDLY_KILL : VALUE[p.type]);
  events.dispatchEvent(new CustomEvent('pieceRemoved', { detail: { name: p.name, type: p.type, color: p.color, square: p.square } }));
  p.square = null;
}

function updatePieces(dt, now) {
  for (const p of Object.values(pieces)) {
    const mat = p.mesh.material;
    if (p.removed) {
      if (!p.mesh.visible) continue;
      p.dying += dt; const k = Math.min(1, p.dying / 0.6);
      p.mesh.rotation.z = k * 1.3; p.mesh.scale.copy(p.baseScale).multiplyScalar(1 - k * k);
      p.flash = Math.max(p.flash, 0.7);
      if (k >= 1) p.mesh.visible = false;
    } else if (p.hp < p.maxHp && (now - p.lastHit) / 1000 > REPAIR_AFTER) {
      p.repairT += dt;
      if (p.repairT >= REPAIR_EVERY) { p.repairT = 0; p.hp++; }
    }
    if (p.flash > 0) { p.flash = Math.max(0, p.flash - dt * 4); mat.emissive.setRGB(p.flash * 0.95, p.flash * 0.05, p.flash * 0.05); }
  }
  if (targetPiece) {
    if (now > targetUntil) { targetEl.classList.remove('on'); targetPiece = null; }
    else tFill.style.width = (targetPiece.type === 'King' ? 100 : 100 * targetPiece.hp / targetPiece.maxHp) + '%';
  }
}

// ---------- chess brain + bots (step 4b) ----------
let brain = null, director = null, moveAnim = null;
const bannerEl = document.getElementById('banner');
const tintMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
const tintFrom = new THREE.Mesh(new THREE.PlaneGeometry(SQ * 0.94, SQ * 0.94), tintMat(0xffc23a));
const tintTo = new THREE.Mesh(new THREE.PlaneGeometry(SQ * 0.94, SQ * 0.94), tintMat(0xff3a2a));
for (const t of [tintFrom, tintTo]) { t.rotation.x = -Math.PI / 2; t.visible = false; t.renderOrder = 2; scene.add(t); }
const sqWorld = (i) => squareToWorld(i & 7, (i >> 3) + 1);
const clockEls = { White: document.getElementById('clk-White'), Black: document.getElementById('clk-Black') };
const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function updateClocks() {
  if (!director) return;
  for (const c of ['White', 'Black']) {
    const el = clockEls[c], left = director.clocks[c];
    el.querySelector('b').textContent = fmt(left);
    el.classList.toggle('run', director.onClock === c);
    el.classList.toggle('low', left < 30);
  }
}
function updateTints(sec) {
  updateClocks();
  const a = 0.3 + 0.25 * Math.sin(sec * 10);
  tintFrom.material.opacity = a * 0.7; tintTo.material.opacity = a;
}

function killVisual(c) { if (c && !c.removed) { c.removed = true; c.dying = 0; c.square = null; } }   // bot capture: no score, no event

function promote(p) {
  const q = Object.values(pieces).find((x) => x.color === p.color && x.name.startsWith('Queen_'));
  if (!q) return;
  p.type = 'Queen'; p.hp = p.maxHp = HP.Queen;
  p.mesh.geometry = q.mesh.geometry; p.mesh.rotation.copy(q.baseRot);
  p.baseScale.copy(q.baseScale); p.mesh.scale.copy(q.baseScale); p.radius = q.radius;
}

const hooks = {
  warn(mv) {
    const a = sqWorld(mv.from), b = sqWorld(mv.to);
    tintFrom.position.set(a.x, 0.04, a.z); tintTo.position.set(b.x, 0.04, b.z);
    tintFrom.visible = tintTo.visible = true;
  },
  unwarn() { tintFrom.visible = tintTo.visible = false; },
  moveStart(mv) {
    const entry = (name, from, to) => {
      const p = pieces[name], a = sqWorld(from), b = sqWorld(to);
      p.square = sqName(to);
      return { p, from: p.mesh.position.clone(), delta: new THREE.Vector3((b.x - a.x) / S, 0, (b.z - a.z) / S) };
    };
    moveAnim = [entry(mv.piece.name, mv.from, mv.to)];
    if (mv.castle) moveAnim.push(entry(mv.castle.rook.name, mv.castle.rf, mv.castle.rt));
    if (mv.capture) { const c = pieces[mv.capture.name]; if (c) c.doomed = true; }
  },
  animate(mv, k) {
    if (!moveAnim) return;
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
  },
};

function startGame() {
  if (brain) return;
  brain = new Chess(Object.values(pieces).filter((p) => p.square).map((p) => ({ name: p.name, type: p.type, color: p.color, square: p.square })));
  if (!brain.king.White || !brain.king.Black) { console.error('Chess brain: a king is missing, bots disabled'); brain = null; return; }
  if (brain.key().slice(0, 64) !== Chess.standard().key().slice(0, 64)) console.warn('Chess brain: pieces are not on the standard start squares:', Object.values(pieces).map((p) => `${p.name}@${p.square}`).join(' '));
  director = new Director({ brain, choose: (b) => chooseMove(b, LEVELS.normal), hooks, clock: 600 });
  director.start();
}

// the player shot a piece off the board: the brain forgets it and the bots re-think
events.addEventListener('pieceRemoved', (e) => { if (brain && brain.removePiece(e.detail.name)) director.notifyRemoval(); });

function step(dt) {
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  let dx = -sin * f + cos * r, dz = -cos * f - sin * r;
  const len = Math.hypot(dx, dz);
  if (len > 0) { dx = dx / len * SPEED * dt; dz = dz / len * SPEED * dt; }
  moving = len > 0;
  player.pos.x += dx; player.pos.z += dz;

  // jump + gravity (platform -> fall -> board)
  if (keys.Space && player.onGround) { player.vy = JUMP; player.onGround = false; }
  const prevY = player.pos.y;
  player.vy -= GRAVITY * dt;
  player.pos.y += player.vy * dt;
  let ground = -Infinity;
  if (player.mode === 'board') ground = 0;
  else if (Math.hypot(player.pos.x - PLAT.x, player.pos.z - PLAT.z) < PLAT.r && prevY >= PLAT.y - 0.05) ground = PLAT.y;
  else if (Math.abs(player.pos.x) <= LIMIT && Math.abs(player.pos.z) <= LIMIT && prevY >= 0) ground = 0;
  if (player.pos.y <= ground) {
    player.pos.y = ground; player.vy = 0; player.onGround = true;
    if (player.mode === 'platform' && ground === 0) { player.mode = 'board'; if (!drawn && gun) { drawn = true; gun.draw(); } }   // landed: draw the gun
  } else player.onGround = false;
  if (player.mode === 'platform' && player.pos.y < -6) { player.pos.set(PLAT.x, PLAT.y, PLAT.z); player.vy = 0; player.onGround = true; }   // missed the board: back on the platform

  // keep on the board (only once you have landed)
  if (player.mode === 'board') {
    player.pos.x = Math.max(-LIMIT, Math.min(LIMIT, player.pos.x));
    player.pos.z = Math.max(-LIMIT, Math.min(LIMIT, player.pos.z));
  }

  // pieces are solid (you can jump over a pawn: low pieces only block below their height)
  const wp = new THREE.Vector3();
  for (const p of Object.values(pieces)) {
    if (p.removed || !p.mesh.visible) continue;
    p.mesh.getWorldPosition(wp);
    const topY = p.mesh.geometry.boundingBox.max.y * S;
    if (player.pos.y > topY) continue;
    const ox = player.pos.x - wp.x, oz = player.pos.z - wp.z, d = Math.hypot(ox, oz), min = p.radius + RADIUS;
    if (d < min) { const k = (min - d) / (d || 1); player.pos.x += (d ? ox : 1) * k; player.pos.z += (d ? oz : 0) * k; }
  }

}

function updateCamera() {
  camera.position.set(player.pos.x, player.pos.y + EYE, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
}

// ---------- main loop ----------
let ready = false, last = performance.now();
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (ready && locked) { step(dt); director?.update(dt); }
  updateTints(t / 1000);
  hintEl.classList.toggle('on', locked && player.mode === 'platform');
  updateCamera();
  gun?.update(dt, moving && player.onGround && locked);
  if (ready) updatePieces(dt, performance.now());
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.life -= dt; const k = Math.max(0, f.life / f.max); if (f.obj.material) f.obj.material.opacity = k;
    if (f.life <= 0) { scene.remove(f.obj); f.obj.geometry?.dispose(); f.obj.material.dispose(); fx.splice(i, 1); } }
  hud.textContent = ready ? `square ${worldToSquare(player.pos) ?? '—'}   ammo ${gun ? gun.ammo : 0}/${MAG + 1}${gun?.busy ? ' (busy)' : ''}   ${lastHit}   [R] reload${director ? `   ${brain.turn} · ${director.phase}` : ''}` : '';
  renderer.autoClear = false; renderer.clear();
  renderer.render(scene, camera);
  gun?.render(renderer);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

loadAll().then(() => splashDone).then(() => { ready = true; window.game = { get brain() { return brain; }, get director() { return director; }, gun, player, scene, camera, pieces, doShot, damagePiece, events, get score() { return score; } }; msg.textContent = 'Click to play'; bar.parentElement.style.display = 'none'; })
  .catch((e) => { msg.textContent = 'Failed to load assets: ' + e.message; console.error(e); });
