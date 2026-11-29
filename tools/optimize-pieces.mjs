// Offline: turns the heavy source piece FBX files (~660k triangles!) into a light runtime file.
//   cd tools && npm install && node optimize-pieces.mjs
// Reads  assets-src/chess/{Black,White}_Chess_Pieces.fbx
// Writes assets/chess/pieces.json + pieces.bin   (shared, decimated geometry + per-piece transforms)
import fs from 'fs';
import crypto from 'crypto';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { MeshoptSimplifier } from 'meshoptimizer';

await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;   // needed for simplifyWithAttributes (keeps shading)
const SRC = '../assets-src/chess/', OUT = '../assets/chess/';
// target triangle count per piece type (source: pawn 8.9k, rook 7.2k, king 8.3k, queen 13k, bishop 47k, knight 86k)
const TARGET = { Pawn: 2400, Rook: 2600, King: 3200, Queen: 4200, Bishop: 6000, Knight: 8000 };
const MAX_ERROR = 0.02;     // relative to the piece's size

const geos = new Map();     // hash -> { id, type, ... }
const meshes = [];

for (const color of ['Black', 'White']) {
  const buf = fs.readFileSync(`${SRC}${color}_Chess_Pieces.fbx`);
  const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  for (const m of root.children) {
    if (!m.isMesh) continue;
    const pos = m.geometry.attributes.position.array, nrm = m.geometry.attributes.normal.array;
    const hash = crypto.createHash('sha1').update(Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength)).digest('hex');
    if (!geos.has(hash)) geos.set(hash, { id: geos.size, type: m.name.split('_')[0], pos, nrm, out: null });
    meshes.push({ name: m.name, color, geo: geos.get(hash).id, position: m.position.toArray(), quaternion: m.quaternion.toArray(), scale: m.scale.toArray() });
  }
}

const SMOOTH = new Set(['Knight']);   // sculpted pieces: weld by position only, then recompute smooth normals
function optimise(g) {
  const smooth = SMOOTH.has(g.type);
  // weld identical vertices so the simplifier sees a connected mesh
  const n = g.pos.length / 3, map = new Map(), remap = new Uint32Array(n), P = [], N = [];
  const f = new Float32Array(6), u = new Uint32Array(f.buffer), q = (v) => Math.round(v * 1e5);
  for (let i = 0; i < n; i++) {
    f.set([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2], g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]]);
    const k = smooth ? `${q(f[0])},${q(f[1])},${q(f[2])}` : u.join(','); let id = map.get(k);
    if (id === undefined) { id = P.length / 3; map.set(k, id); P.push(f[0], f[1], f[2]); N.push(f[3], f[4], f[5]); }
    remap[i] = id;
  }
  const pos = new Float32Array(P), nrm = new Float32Array(N), idx = remap;   // non-indexed -> sequential triangles
  const target = Math.min(idx.length, TARGET[g.type] * 3);
  const [simp, err] = smooth
    ? MeshoptSimplifier.simplify(idx, pos, 3, target, 0.03, [])
    : MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nrm, 3, [0.4, 0.4, 0.4], null, target, MAX_ERROR, []);
  // compact: keep only vertices still used
  const used = new Map(), np = [], nn = [], ni = new Uint32Array(simp.length);
  simp.forEach((v, j) => { let id = used.get(v); if (id === undefined) { id = np.length / 3; used.set(v, id); np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); nn.push(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]); } ni[j] = id; });
  if (smooth) {                                   // area-weighted smooth normals from the simplified triangles
    nn.fill(0);
    for (let t = 0; t < ni.length; t += 3) {
      const [a, b, c] = [ni[t] * 3, ni[t + 1] * 3, ni[t + 2] * 3];
      const e1 = [np[b] - np[a], np[b + 1] - np[a + 1], np[b + 2] - np[a + 2]], e2 = [np[c] - np[a], np[c + 1] - np[a + 1], np[c + 2] - np[a + 2]];
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      for (const v of [a, b, c]) { nn[v] += cr[0]; nn[v + 1] += cr[1]; nn[v + 2] += cr[2]; }
    }
    for (let v = 0; v < nn.length; v += 3) { const l = Math.hypot(nn[v], nn[v + 1], nn[v + 2]) || 1; nn[v] /= l; nn[v + 1] /= l; nn[v + 2] /= l; }
  }
  g.out = { pos: new Float32Array(np), nrm: new Float32Array(nn), idx: ni };
  const size = MeshoptSimplifier.getScale(pos, 3);
  console.log(`${g.type.padEnd(7)} ${String(idx.length / 3).padStart(6)} -> ${String(ni.length / 3).padStart(5)} tris, ${(np.length / 3)} verts, error ${(err * 100).toFixed(2)}% of size ${size.toFixed(1)}`);
}
for (const g of geos.values()) optimise(g);

// pack: for each geometry  [positions f32][normals f32][indices u16|u32]
const chunks = [], info = []; let off = 0;
const push = (arr) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); const o = off; chunks.push(b); off += b.length; const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } return o; };
for (const g of geos.values()) {
  const o = g.out, wide = o.pos.length / 3 > 65535, idx = wide ? o.idx : Uint16Array.from(o.idx);
  info.push({ id: g.id, type: g.type, vertices: o.pos.length / 3, indices: idx.length, wide, pos: push(o.pos), nrm: push(o.nrm), idx: push(idx) });
}
fs.writeFileSync(OUT + 'pieces.bin', Buffer.concat(chunks));
fs.writeFileSync(OUT + 'pieces.json', JSON.stringify({ geometries: info, meshes }));
const total = [...geos.values()].reduce((s, g) => s + g.out.idx.length / 3, 0);
console.log(`\nwrote pieces.json + pieces.bin (${(off / 1024).toFixed(0)} KB), ${meshes.length} meshes, ${geos.size} unique shapes`);
const tris = meshes.reduce((s, m) => s + [...geos.values()][m.geo].out.idx.length / 3, 0);
console.log(`triangles drawn for all 32 pieces: ${Math.round(tris)} (was ~660,000)`);
