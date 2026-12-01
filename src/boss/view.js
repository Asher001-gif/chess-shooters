// What the player sees of the boss: a radio caption box with a typewriter effect, an ORDER chip, and a marker above the target piece.
// Builds its own DOM + CSS (index.html stays untouched).
import * as THREE from 'three';

const CSS = `
#boss{--bb:34px;position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + var(--bb));transform:translateX(-50%);z-index:4;pointer-events:none;width:min(64vw,580px);opacity:0;transition:opacity .35s;text-shadow:0 1px 3px #000}
#boss.on{opacity:1}
#boss .bx{display:block;padding:7px 16px 8px;border-radius:8px;background:rgba(8,10,14,.74);border:1px solid rgba(74,163,255,.45);border-left:4px solid #4aa3ff;box-shadow:0 4px 18px rgba(0,0,0,.45);text-align:left}
#boss .tag{font-weight:800;color:#4aa3ff;font-size:clamp(14px,2.5vmin,19px);letter-spacing:.02em;margin-right:.4em;text-shadow:0 0 8px rgba(74,163,255,.45),0 1px 3px #000}
#boss .tx{font-size:clamp(14px,2.5vmin,19px);line-height:1.3;letter-spacing:.02em;color:#fff}
#boss .tx.cur::after{content:"\\258C";margin-left:2px;color:#4aa3ff;animation:bk .5s steps(2,start) infinite}
@keyframes bk{50%{opacity:0}}
#boss.mute .tag::after{content:" (muted · M)";font-size:.6em;font-weight:500;color:#ff9a8a;text-shadow:none}
#boss-order{--bb:34px;position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + var(--bb) + var(--bh,0px) + 6px);transform:translateX(-50%);z-index:4;pointer-events:none;opacity:0;transition:opacity .3s;font-size:12px;letter-spacing:.12em;padding:3px 12px;border-radius:999px;background:rgba(120,30,24,.72);border:1px solid #ff8a78;white-space:nowrap;text-shadow:0 1px 2px #000;font-variant-numeric:tabular-nums}
#boss-order.on{opacity:1}
#boss-order.done{background:rgba(20,110,50,.82);border-color:#7fe0a0}
#boss-order.shrug{background:rgba(120,90,10,.78);border-color:#f1d58a}
body.touch #boss{width:min(50vw,580px)}
@media (max-height:520px){#boss,#boss-order{--bb:30px}#boss .bx{padding:5px 10px 6px}#boss .tx{font-size:13px}#boss-order{font-size:10px;padding:2px 10px}}
`;

const markerTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.lineWidth = 9; g.strokeStyle = '#ff3a2a'; g.fillStyle = 'rgba(255,58,42,.9)';
  g.beginPath(); g.arc(64, 44, 30, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(34, 78); g.lineTo(94, 78); g.lineTo(64, 120); g.closePath(); g.fill();
  g.strokeStyle = '#000'; g.lineWidth = 2; g.stroke();
  return new THREE.CanvasTexture(c);
})();

export class BossView {
  /** @param {{scene:THREE.Scene, markerPos:(name:string,out:THREE.Vector3)=>boolean}} o  markerPos fills `out` above the piece, false if it is gone */
  constructor({ scene, markerPos }) {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.box = document.createElement('div'); this.box.id = 'boss';
    this.box.innerHTML = '<div class="bx"><span class="tag">Commander:</span><span class="tx"></span></div>';
    this.tx = this.box.querySelector('.tx');
    this.chip = document.createElement('div'); this.chip.id = 'boss-order';
    document.body.append(this.box, this.chip);
    this.full = ''; this.shown = 0; this.rate = 30; this.drawn = -1; this.hold = 0; this.speaking = false; this.chipKey = '';
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTex, depthTest: false, depthWrite: false, transparent: true, fog: false }));
    this.marker.visible = false; this.marker.renderOrder = 20; this.marker.frustumCulled = false; scene.add(this.marker);
    this.markerPos = markerPos; this.target = null; this.tmp = new THREE.Vector3(); this.flashT = 0;
  }
  /** A clip starts: type its words over the clip's length. */
  clip({ full, from, dur, first }) {
    if (first) { this.shown = 0; this.drawn = -1; }
    else this.shown = Math.min(this.shown, from);
    this.full = full; this.hold = 0; this.speaking = true;
    this.rate = Math.max(14, (full.length - this.shown) / Math.max(0.2, dur * 0.85));    // done typing before the clip ends
    this.box.classList.add('on', 'talk'); this.tx.classList.add('cur');
  }
  end() { this.speaking = false; this.hold = 1.6; this.box.classList.remove('talk'); }
  cancel() { this.shown = this.full.length; this.speaking = false; this.box.classList.remove('talk'); this.hold = 0.5; }
  setMuted(m) { this.box.classList.toggle('mute', m); }
  /** RETRY: clear the caption, the order chip and the marker. */
  reset() {
    this.full = ''; this.shown = 0; this.drawn = -1; this.hold = 0; this.speaking = false; this.flashT = 0; this.chipKey = ''; this.target = null;
    this.tx.textContent = ''; this.tx.classList.remove('cur'); this.box.classList.remove('on', 'talk');
    this.chip.className = ''; this.chip.textContent = ''; this.marker.visible = false;
  }
  /** The player's current order: a chip under the caption + a marker over the target piece. */
  setOrder(o) {
    this.target = o?.kind === 'piece' ? o.target : null;
    if (!o) { this.chipKey = ''; if (!this.flashT) this.chip.classList.remove('on', 'shrug'); }
  }
  status({ order, left }, square) {
    if (!order) return;
    const label = order.kind === 'piece' ? `${order.color} ${order.type}${square ? ' on ' + square : ''}`
      : order.kind === 'type' ? `any ${order.color} ${order.type}` : 'shoot any Black piece';
    const text = `ORDER · ${label.toUpperCase()} · ${Math.ceil(left)}s`;
    if (text !== this.chipKey && !this.flashT) { this.chipKey = text; this.chip.textContent = text; this.chip.className = 'on' + (order.kind === 'piece' ? '' : ' shrug'); }
  }
  flash(text, cls = 'done') { this.chip.textContent = text; this.chip.className = 'on ' + cls; this.flashT = 2.4; this.chipKey = ''; }
  tick(dt, sec) {
    if (this.shown < this.full.length) this.shown = Math.min(this.full.length, this.shown + this.rate * dt);
    const n = Math.floor(this.shown);
    if (n !== this.drawn) { this.drawn = n; this.tx.textContent = this.full.slice(0, n); }
    if (!this.speaking && this.hold > 0 && (this.hold -= dt) <= 0) { this.box.classList.remove('on'); this.tx.classList.remove('cur'); }
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) { this.flashT = 0; this.chip.classList.remove('on', 'done'); }
    this.chip.style.setProperty('--bh', (this.box.classList.contains('on') ? this.box.offsetHeight : 0) + 'px');   // the ORDER chip sits right above the caption box
    const show = this.target && this.markerPos(this.target, this.tmp);
    this.marker.visible = !!show;
    if (show) {
      const k = 1 + 0.12 * Math.sin(sec * 6);
      this.marker.position.copy(this.tmp); this.marker.position.y += 0.35 * Math.sin(sec * 4);
      this.marker.scale.setScalar(2.4 * k);
    }
  }
}
