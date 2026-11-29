// On-screen controls for phones / tablets (Pointer Events, so multi-touch just works).
//
//   left half of the screen  -> floating joystick (appears under your thumb)
//   right half of the screen -> drag to look
//   buttons                  -> FIRE (right + left), JUMP, RELOAD, PAUSE
//
// The game reads `moveX / moveY` (-1..1), `jump` and `fire`; look / reload / pause come in as callbacks.

export const prefersTouch = matchMedia('(pointer: coarse)').matches;

const DEADZONE = 0.12;
const $ = (id) => document.getElementById(id);

export class TouchControls {
  constructor(handlers = {}) {
    this.h = handlers;
    this.moveX = 0; this.moveY = 0;
    this.jump = false; this.fire = false;

    this.zone = $('touch-zone'); this.joy = $('joy'); this.knob = $('knob');
    this.joyId = null; this.lookId = null;
    this.origin = { x: 0, y: 0 }; this.last = { x: 0, y: 0 };
    this.travel = 40;
    this.firePtrs = new Set();

    const z = this.zone;
    z.addEventListener('pointerdown', (e) => this._down(e));
    z.addEventListener('pointermove', (e) => this._move(e));
    for (const t of ['pointerup', 'pointercancel']) z.addEventListener(t, (e) => this._up(e));

    this._button('btn-fire',   { down: (e) => this._fire(e, true),  up: (e) => this._fire(e, false) });
    this._button('btn-fire2',  { down: (e) => this._fire(e, true),  up: (e) => this._fire(e, false) });
    this._button('btn-jump',   { down: () => { this.jump = true; },  up: () => { this.jump = false; } });
    this._button('btn-reload', { down: () => this.h.onReload?.() });
    this._button('btn-pause',  { down: () => this.h.onPause?.() });

    // no long-press menus, no iOS pinch-zoom while playing
    $('touch').addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    addEventListener('blur', () => this.reset());
  }

  _button(id, { down, up }) {
    const el = $(id);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      el.classList.add('on'); down?.(e);
    });
    const end = (e) => { if (!el.classList.contains('on')) return; el.classList.remove('on'); up?.(e); };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _fire(e, on) {
    const key = (e.target?.id || '') + e.pointerId;
    if (on) { this.firePtrs.add(key); navigator.vibrate?.(6); this.h.onShoot?.(); }
    else this.firePtrs.delete(key);
    this.fire = this.firePtrs.size > 0;
  }

  // ---- joystick (left half) + look (right half) ----
  _down(e) {
    e.preventDefault();
    try { this.zone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (e.clientX < innerWidth * 0.5 && this.joyId === null) {
      this.joyId = e.pointerId;
      const w = this.joy.offsetWidth, hgt = this.joy.offsetHeight;
      this.travel = w * 0.36;
      this.origin.x = Math.max(w / 2 + 10, Math.min(innerWidth * 0.5 - w / 2, e.clientX));
      this.origin.y = Math.max(hgt / 2 + 10, Math.min(innerHeight - hgt / 2 - 10, e.clientY));
      this.joy.style.left = this.origin.x + 'px';
      this.joy.style.bottom = (innerHeight - this.origin.y) + 'px';
      this.joy.classList.add('on');
      this._stick(e);
    } else if (this.lookId === null) {
      this.lookId = e.pointerId; this.last.x = e.clientX; this.last.y = e.clientY;
    }
  }

  _move(e) {
    if (e.pointerId === this.joyId) { e.preventDefault(); this._stick(e); }
    else if (e.pointerId === this.lookId) {
      e.preventDefault();
      this.h.onLook?.(e.clientX - this.last.x, e.clientY - this.last.y);
      this.last.x = e.clientX; this.last.y = e.clientY;
    }
  }

  _up(e) {
    if (e.pointerId === this.joyId) {
      this.joyId = null; this.moveX = this.moveY = 0;
      this.joy.classList.remove('on');
      this.joy.style.left = this.joy.style.bottom = '';          // back to the resting spot (CSS)
      this.knob.style.transform = '';
    } else if (e.pointerId === this.lookId) this.lookId = null;
  }

  _stick(e) {
    let dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y;
    const dist = Math.hypot(dx, dy) || 1;
    const m = Math.min(1, dist / this.travel);
    const k = Math.min(dist, this.travel) / dist;
    this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    const s = m < DEADZONE ? 0 : (m - DEADZONE) / (1 - DEADZONE);
    this.moveX = dx / dist * s;
    this.moveY = -dy / dist * s;        // screen up = forward
  }

  // call when the game pauses / the tab hides so nothing stays "held"
  reset() {
    this.moveX = this.moveY = 0; this.jump = false; this.fire = false;
    this.joyId = this.lookId = null; this.firePtrs.clear();
    this.joy.classList.remove('on'); this.joy.style.left = this.joy.style.bottom = ''; this.knob.style.transform = '';
    for (const el of document.querySelectorAll('.tbtn.on')) el.classList.remove('on');
  }
}
