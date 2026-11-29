// The sniper's rifle (AWM): one mesh, 2k triangles, one draw call (assets/awm/, made by tools/convert-awm.py).
// The muzzle points along +Z of `object`, so object.lookAt(target) aims it.
import * as THREE from 'three';

export const AWM = { length: 3.4 };      // metres: bigger than life, so it still reads as a rifle from ~60 m away (fog keeps it faint)

export async function loadAwm() {
  const [meta, bin] = await Promise.all([fetch('assets/awm/awm.json').then((r) => r.json()), fetch('assets/awm/awm.bin').then((r) => r.arrayBuffer())]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, meta.pos, meta.vertices * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(bin, meta.nrm, meta.vertices * 3), 3));
  g.setIndex(new THREE.BufferAttribute(meta.wide ? new Uint32Array(bin, meta.idx, meta.indices) : new Uint16Array(bin, meta.idx, meta.indices), 1));
  g.computeBoundingSphere();
  const s = AWM.length / meta.length;
  const body = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6a717c, metalness: 0.35, roughness: 0.5, emissive: 0x2a303a, side: THREE.DoubleSide }));
  body.scale.setScalar(s); body.rotation.y = Math.PI;      // model muzzle is -Z: turn it to +Z
  const root = new THREE.Group(); root.add(body);
  return { object: root, half: AWM.length / 2 };            // muzzle = position + aimDirection * half
}
