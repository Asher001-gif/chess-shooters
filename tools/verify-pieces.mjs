// Sanity check: optimised pieces must match the source FBX pieces (same place, same size, valid geometry).
import fs from 'fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
const meta = JSON.parse(fs.readFileSync('../assets/chess/pieces.json')), b = fs.readFileSync('../assets/chess/pieces.bin');
const bin = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const geos = meta.geometries.map((g) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, g.pos, g.vertices * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bin, g.nrm, g.vertices * 3), 3));
  geo.setIndex(new THREE.BufferAttribute(g.wide ? new Uint32Array(bin, g.idx, g.indices) : new Uint16Array(bin, g.idx, g.indices), 1));
  return geo;
});
let worst = 0, bad = 0;
for (const color of ['Black', 'White']) {
  const f = fs.readFileSync(`../assets-src/chess/${color}_Chess_Pieces.fbx`);
  const root = new FBXLoader().parse(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength), '');
  for (const m of root.children) {
    const nm = meta.meshes.find((x) => x.name === m.name);
    const mesh = new THREE.Mesh(geos[nm.geo]); mesh.position.fromArray(nm.position); mesh.quaternion.fromArray(nm.quaternion); mesh.scale.fromArray(nm.scale); mesh.updateMatrixWorld(true);
    m.updateMatrixWorld(true);
    const A = new THREE.Box3().setFromObject(m), B = new THREE.Box3().setFromObject(mesh);
    const d = Math.max(...[...A.min.toArray(), ...A.max.toArray()].map((v, i) => Math.abs(v - [...B.min.toArray(), ...B.max.toArray()][i])));
    const size = A.getSize(new THREE.Vector3()).length();
    worst = Math.max(worst, d / size);
    const n = geos[nm.geo].attributes.normal.array; let nanN = 0; for (const v of n) if (!Number.isFinite(v)) nanN++;
    const maxIdx = Math.max(...geos[nm.geo].index.array.slice(0, 200000)), okIdx = maxIdx < geos[nm.geo].attributes.position.count;
    if (nanN || !okIdx) { bad++; console.log('BAD', m.name, nanN, okIdx); }
  }
}
console.log(`pieces checked: ${meta.meshes.length}, worst bounding-box difference: ${(worst * 100).toFixed(3)}% of piece size, invalid geometry: ${bad}`);
process.exit(bad || worst > 0.01 ? 1 : 0);
