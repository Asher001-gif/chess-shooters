import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { Gun, MAG } from './gun.js';

// ---------- constants ----------
const SQ = 4;                       // one chess square = 4 metres in the world
const SRC_SQ = 91.11;               // one square in the FBX files (units)
const S = SQ / SRC_SQ;              // FBX units -> metres
const BOARD_CENTER_SRC = -2.445;    // board centre in FBX units (x and z)
const EYE = 1.7, RADIUS = 0.35, SPEED = 6, JUMP = 6, GRAVITY = 16;
const LIMIT = 4 * SQ + 0.4;         // walkable half-size (board + a little border)

const FILES = 'abcdefgh';
// file a..h runs along world Z, rank 1..8 runs along world X (white at -X, black at +X)
export const squareToWorld = (file, rank) => new THREE.Vector3((rank - 1 - 3.5) * SQ, 0, (file - 3.5) * SQ);
export const worldToSquare = (v) => {
  const f = Math.round(v.z / SQ + 3.5), r = Math.round(v.x / SQ + 3.5) + 1;
  return (f < 0 || f > 7 || r < 1 || r > 8) ? null : FILES[f] + r;
};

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

// ---------- loading chess assets ----------
const chess = new THREE.Group();      // everything from the FBX files lives here
chess.scale.setScalar(S);
chess.position.set(-BOARD_CENTER_SRC * S, 0, -BOARD_CENTER_SRC * S);
scene.add(chess);

// The game's piece table: pieces are tracked by NAME, never by square.
export const pieces = {};   // name -> { name, type, color, square, mesh, radius }
const pieceMeshes = [];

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
    pieces[m.name] = { name: m.name, type, color, square: null, mesh: m, hp: 0, radius: Math.max(size.x, size.z) / 2 * S * 0.9 };
  });
}

async function loadAll() {
  const [board, black, white] = await Promise.all([
    load('assets/chess/Chess_Board_Collection.fbx'),
    load('assets/chess/Black_Chess_Pieces.fbx'),
    load('assets/chess/White_Chess_Pieces.fbx'),
  ]);
  setupBoard(board); setupPieces(black, 'Black'); setupPieces(white, 'White');
  gun = new Gun(innerWidth / innerHeight);
  await gun.load('assets/Glock17/Glock17.fbx', onProg('gun'));
  scene.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (const p of Object.values(pieces)) { p.mesh.getWorldPosition(v); p.square = worldToSquare(v); }
  console.log('Pieces:', Object.values(pieces).map((p) => `${p.name}@${p.square}`).join(' '));
}

let gun = null;

// ---------- player ----------
const player = { pos: new THREE.Vector3(0, 0, 0), vy: 0, onGround: true, yaw: -Math.PI / 2, pitch: 0 };
const keys = {};
let locked = false, drawn = false, moving = false;
const overlay = document.getElementById('overlay');
const hud = document.getElementById('hud');

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if ((e.code === 'Digit5' || e.code === 'Numpad5') && !e.repeat) shoot();
  if (e.code === 'KeyR' && locked) gun?.reload();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
overlay.addEventListener('click', () => { if (ready) renderer.domElement.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => {
  locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked ? 'none' : 'flex';
  if (locked && !drawn && gun) { drawn = true; gun.draw(); }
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

function shoot() {
  if (!locked || !gun || !gun.ready) return;
  if (!gun.fire()) { if (!gun.busy && gun.ammo <= 0) sfx('click'); return; }
  sfx('shot');
  player.pitch = Math.min(1.5, player.pitch + 0.012);          // small recoil
  ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = ray.intersectObjects(pieceMeshes, false)[0];
  const end = hit ? hit.point.clone() : ray.ray.at(80, new THREE.Vector3());
  lastHit = hit ? `hit ${hit.object.name} on ${pieces[hit.object.name].square}` : 'miss';
  if (hit) onPieceHit(hit.object.name, hit);
  // tracer from the muzzle to the impact point
  const start = gun.muzzleWorld(camera);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true }));
  addFx(line, 0.08);
  if (hit) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); sp.position.copy(end); sp.scale.setScalar(0.5); addFx(sp, 0.12); }
}

// Step 3 will turn this into HP / damage / removal.
function onPieceHit(name, hit) { console.log('hit', name, pieces[name].square); }

function step(dt) {
  const f = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const r = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  let dx = -sin * f + cos * r, dz = -cos * f - sin * r;
  const len = Math.hypot(dx, dz);
  if (len > 0) { dx = dx / len * SPEED * dt; dz = dz / len * SPEED * dt; }
  moving = len > 0;
  player.pos.x += dx; player.pos.z += dz;

  // jump + gravity
  if (keys.Space && player.onGround) { player.vy = JUMP; player.onGround = false; }
  player.vy -= GRAVITY * dt;
  player.pos.y += player.vy * dt;
  if (player.pos.y <= 0) { player.pos.y = 0; player.vy = 0; player.onGround = true; }

  // keep on the board
  player.pos.x = Math.max(-LIMIT, Math.min(LIMIT, player.pos.x));
  player.pos.z = Math.max(-LIMIT, Math.min(LIMIT, player.pos.z));

  // pieces are solid (you can jump over a pawn: low pieces only block below their height)
  const wp = new THREE.Vector3();
  for (const p of Object.values(pieces)) {
    if (!p.mesh.visible) continue;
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
  if (ready && locked) step(dt);
  updateCamera();
  gun?.update(dt, moving && player.onGround && locked);
  for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.life -= dt; const k = Math.max(0, f.life / f.max); if (f.obj.material) f.obj.material.opacity = k;
    if (f.life <= 0) { scene.remove(f.obj); f.obj.geometry?.dispose(); f.obj.material.dispose(); fx.splice(i, 1); } }
  hud.textContent = ready ? `square ${worldToSquare(player.pos) ?? '—'}   ammo ${gun ? gun.ammo : 0}/${MAG + 1}${gun?.busy ? ' (busy)' : ''}   ${lastHit}   [R] reload` : '';
  renderer.autoClear = false; renderer.clear();
  renderer.render(scene, camera);
  gun?.render(renderer);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

loadAll().then(() => { ready = true; window.game = { gun, player, scene, camera }; msg.textContent = 'Click to play'; bar.parentElement.style.display = 'none'; })
  .catch((e) => { msg.textContent = 'Failed to load assets: ' + e.message; console.error(e); });
