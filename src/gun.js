import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { MAG, FIRE_MS, START_RESERVE, RESERVE_MAX } from './balance.js';

// The FBX stores all animations on one shared timeline; each clip is just a time window of it.
const START = { Reload: 0, Fire: 2.83, ReloadEmpty: 3.53, Draw: 7.07 };
export { MAG };                    // magazine size lives in balance.js

function flashTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,230,1)'); r.addColorStop(0.25, 'rgba(255,200,90,.9)');
  r.addColorStop(0.6, 'rgba(255,120,30,.35)'); r.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

// First-person viewmodel: its own scene + camera, drawn on top of the world so it never clips into pieces.
export class Gun {
  constructor(aspect) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(49.3, aspect, 0.01, 10);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x555560, 1.8);
    this.scene.add(this.hemi);
    const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(-1, 2, 1); this.scene.add(d);
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    this.ready = false; this.shown = false; this.busy = false; this.ammo = MAG + 1; this.reserve = START_RESERVE;
    this.nextShot = 0; this.flashT = 0; this.kick = 0; this.t = 0;
    this.muzzleVm = new THREE.Vector3();
  }

  async load(url, onProgress) {
    const fbx = await new Promise((res, rej) => new FBXLoader().load(url, res, onProgress, rej));
    fbx.updateMatrixWorld(true);

    // The FBX points at Windows .tga files (which three.js can't load); we ship .png/.jpg copies, so apply them by material name.
    const dir = url.slice(0, url.lastIndexOf('/') + 1), tl = new THREE.TextureLoader();
    const tex = (f, srgb) => { const t = tl.load(dir + f); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    const glockMap = tex('Glock_D.png', true), glockNrm = tex('Glock_N.png', false), bulletMap = tex('Bullet_9mm_D.jpg', true);
    fbx.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of [].concat(o.material)) {
        if (m.name === 'Glock_D') { m.map = glockMap; m.normalMap = glockNrm; m.color.set(0xffffff); m.needsUpdate = true; }
        else if (m.name === 'Bullet_9mm_D') { m.map = bulletMap; m.color.set(0xffffff); m.needsUpdate = true; }
      }
    });

    // muzzle marker (the model has none): front of the slide, on the barrel line, parented to the frame
    const main = fbx.getObjectByName('Main');
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.copy(main.worldToLocal(new THREE.Vector3(-4.8, 149.3, 27.6)));
    main.add(this.muzzle);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthTest: false, transparent: true }));
    this.flash.scale.setScalar(12); this.flash.visible = false;
    this.muzzle.add(this.flash);

    // Put the model's own FPS_Camera at our camera origin. Model: cm, looks along +Z, so rotate 180° about Y.
    const cp = fbx.getObjectByName('FPS_Camera').getWorldPosition(new THREE.Vector3());
    const s = 0.01;
    fbx.scale.setScalar(s); fbx.rotation.y = Math.PI;
    fbx.position.set(cp.x * s, -cp.y * s, cp.z * s);
    fbx.traverse((o) => { o.frustumCulled = false; });
    this.holder.add(fbx);
    this.model = fbx;

    this.mixer = new THREE.AnimationMixer(fbx);
    this.actions = {};
    for (const clip of fbx.animations) this.actions[clip.name] = this.mixer.clipAction(clip);
    for (const n of Object.keys(START)) { this.actions[n].setLoop(THREE.LoopOnce, 1); this.actions[n].clampWhenFinished = false; }
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.actions.Idle) return;
      this.busy = false;
      this.actions.Idle.reset().play();
    });
    this.actions.Idle.play();
    this.ready = true;
  }

  _play(name) {
    const a = this.actions[name];
    this.actions.Idle.stop();
    for (const n of Object.keys(START)) if (n !== name) this.actions[n].stop();
    a.reset(); a.time = START[name]; a.play();
  }

  draw() { if (!this.ready) return; this.shown = true; this.busy = true; this._play('Draw'); }

  // returns true if a shot was actually fired
  fire(now = performance.now()) {
    if (!this.ready || this.busy || now < this.nextShot) return false;
    if (this.ammo <= 0) { this.reload(); return false; }
    this.ammo--; this.nextShot = now + FIRE_MS;
    this._play('Fire');
    this.flashT = 1; this.kick = 1;
    return true;
  }

  reload() {
    if (!this.ready || this.busy || this.ammo >= MAG + 1 || this.reserve <= 0) return;
    const empty = this.ammo === 0;
    this.busy = true; this._play(empty ? 'ReloadEmpty' : 'Reload');
    const dur = empty ? 3.07 : 2.83;
    clearTimeout(this._rt);
    this._rt = setTimeout(() => {      // the magazine fills from the reserve
      const take = Math.min((empty ? MAG : MAG + 1) - this.ammo, this.reserve);
      this.ammo += take; this.reserve -= take;
    }, dur * 1000 * 0.75);
  }

  /** An objective was completed: add to the reserve. */
  refill(n) { this.reserve = Math.min(RESERVE_MAX, this.reserve + n); }

  // muzzle position in the MAIN camera's world space (for tracers)
  muzzleWorld(mainCamera, out = new THREE.Vector3()) {
    this.scene.updateMatrixWorld(true);
    this.muzzle.getWorldPosition(out);
    return mainCamera.localToWorld(out);
  }

  update(dt, moving) {
    if (!this.ready) return;
    this.t += dt;
    this.mixer.update(dt);
    const m = moving ? 1 : 0;
    this.kick = Math.max(0, this.kick - dt * 7);
    this.holder.position.set(Math.sin(this.t * 6) * 0.004 * m, Math.abs(Math.cos(this.t * 6)) * 0.004 * m, this.kick * 0.025);
    this.holder.rotation.x = this.kick * 0.05;
    this.flashT = Math.max(0, this.flashT - dt * 18);
    this.flash.visible = this.flashT > 0;
    this.flash.material.opacity = this.flashT;
    this.flash.material.rotation = Math.random() * 6.28;
    this.hemi.intensity = 1.8 + this.flashT * 1.5;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  render(renderer, force = false) {
    if (!this.ready || (!this.shown && !force)) return;   // holstered until the draw (landing); force = warm-up render
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
