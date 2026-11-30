// Plays the boss clips with WebAudio. Dumb on purpose: the Boss decides what is said and when; this only plays one clip id.
// Clips are fetched early (during loading) and decoded as soon as the AudioContext exists (first click). If a clip is missing or audio is blocked,
// nothing plays and the captions still run, so the boss never "goes silent" in text.
import { lineUrl, LINES } from './lines.js';

// The output device (speakers / Bluetooth / phone DAC) goes to sleep when nothing plays and takes a moment to wake up,
// which clipped the start of the boss's first words (heard as a recording-like gap). So a very quiet noise loop runs all the
// time, straight into the destination (it ignores mute): the stream is never idle and the boss is "always connected".
const KEEPALIVE_GAIN = 0.002;      // about -54 dBFS: inaudible, but real signal so nothing gates it as silence

export class BossVoice {
  constructor({ volume = 0.9 } = {}) {
    this.volume = volume; this.muted = false; this.ctx = null; this.master = null;
    this.raw = new Map(); this.buf = new Map(); this.live = new Set();
  }
  /** Start downloading all clips (small: ~1 MB). Safe to call before the AudioContext exists. */
  prefetch() {
    return Promise.all(Object.keys(LINES).map((k) => {
      const id = +k;
      return fetch(lineUrl(id)).then((r) => (r.ok ? r.arrayBuffer() : null)).then((ab) => {
        if (!ab) return;
        if (this.ctx) this._decode(id, ab); else this.raw.set(id, ab);
      }).catch(() => { /* a missing clip only costs its sound */ });
    }));
  }
  /** Call once the AudioContext exists (after a user gesture). */
  attach(ctx) {
    if (this.ctx === ctx) return;
    this.ctx = ctx; this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.volume; this.master.connect(ctx.destination);
    this._keepAlive();
    for (const [id, ab] of this.raw) this._decode(id, ab);
    this.raw.clear();
  }
  _keepAlive() {
    const ctx = this.ctx;
    try {
      const n = Math.max(1, Math.floor(ctx.sampleRate * 2)), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buf; src.loop = true; g.gain.value = KEEPALIVE_GAIN; src.connect(g); g.connect(ctx.destination); src.start();
      this.keep = src;
    } catch { /* no keep-alive: the clips still play, just with the old wake-up delay */ }
    const wake = () => { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume?.().catch?.(() => {}); };
    document.addEventListener('visibilitychange', wake);
    this.ctx.onstatechange = wake;
  }
  _decode(id, ab) {
    try {
      const p = this.ctx.decodeAudioData(ab, (b) => this.buf.set(id, b), () => {});
      p?.then?.((b) => b && this.buf.set(id, b)).catch(() => {});
    } catch { /* undecodable clip: captions only */ }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : this.volume; if (m) this.stop(); }
  play(id) {
    const b = this.buf.get(id);
    if (!this.ctx || !this.master || !b || this.muted) return false;
    if (this.ctx.state === 'suspended') this.ctx.resume?.();
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = b; src.connect(g); g.connect(this.master); src.start();
    const h = { src, g }; this.live.add(h);
    src.onended = () => this.live.delete(h);
    return true;
  }
  /** Cut off whatever is playing (a short fade so it does not click). */
  stop() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const { src, g } of this.live) { try { g.gain.setTargetAtTime(0, t, 0.01); src.stop(t + 0.06); } catch { /* already ended */ } }
    this.live.clear();
  }
}
