// The inspector's helicopter (AW101): one body + two rotors that spin on their own pivots.
// Assets come from assets/heli/ (made by tools/convert-heli.py: ~190 KB of geometry, 1024px texture, 5k triangles, 3 draw calls).
// Rotor angle is a pure function of time (no per-frame accumulation), so the spin is smooth at any frame rate.
import * as THREE from 'three';

export const HELI = {
  length: 13,                 // metres, nose to tail rotor
  mainSpeed: 9,               // rad/s main rotor  (~1.4 turns/s: clearly spinning, far from the speed where a 60 fps frame looks like it stands still / runs backwards)
  tailSpeed: 22,              // rad/s tail rotor
};

export async function loadHeli() {
  const [meta, bin, tex] = await Promise.all([
    fetch('assets/heli/heli.json').then((r) => r.json()),
    fetch('assets/heli/heli.bin').then((r) => r.arrayBuffer()),
    new Promise((res, rej) => new THREE.TextureLoader().load('assets/heli/heli.jpg', res, undefined, rej)),
  ]);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 2;
  const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x151515 });
  const mesh = (m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, m.pos, m.vertices * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bin, m.nrm, m.vertices * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, m.uv, m.vertices * 2), 2));
    g.setIndex(new THREE.BufferAttribute(m.wide ? new Uint32Array(bin, m.idx, m.indices) : new Uint16Array(bin, m.idx, m.indices), 1));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  };
  const part = Object.fromEntries(meta.parts.map((m) => [m.key, m]));
  const c = part.body.min.map((v, k) => (v + part.body.max[k]) / 2);                  // body centre = model origin
  const scale = HELI.length / (part.body.max[2] - Math.min(part.body.min[2], part.tail.min[2]));   // nose to tail-rotor tip

  const root = new THREE.Group(), inner = new THREE.Group();
  inner.scale.setScalar(scale); root.add(inner);
  inner.add(mesh(part.body).translateX(-c[0]).translateY(-c[1]).translateZ(-c[2]));
  const spinner = (key) => { const g = new THREE.Group(); g.position.set(part[key].pivot[0] - c[0], part[key].pivot[1] - c[1], part[key].pivot[2] - c[2]); g.add(mesh(part[key])); inner.add(g); return g; };
  const main = spinner('main'), tail = spinner('tail');
  root.userData.belly = (c[1] - part.body.min[1]) * scale;
  return {
    object: root,
    belly: root.userData.belly,
    /** sec: any monotonic clock in seconds */
    spin(sec) { main.rotation.y = sec * HELI.mainSpeed; tail.rotation.x = sec * HELI.tailSpeed; },
  };
}
