// Plays the boss clips with WebAudio. Dumb on purpose: the Boss decides what is said and when; this only plays one clip id.
// Clips are fetched early (during loading) and decoded as soon as the AudioContext exists (first click). If a clip is missing or audio is blocked,
// nothing plays and the captions still run, so the boss never "goes silent" in text.
//
// "Always connected" radio:
//  * a quiet radio-static bed runs ALL the time from the first click (never fades in or out), so the line is never dead between words and
//    the noise never "arrives" unexpectedly. While a clip plays the bed ducks, because the clip carries its own static: the level stays the same;
//  * every clip has a radio key-up click + ~0.2 s of static before the voice and a key-down click + static after it, which opened and closed
//    the radio around each piece of a sentence ("Kill that ... pawn"). Each clip is trimmed to the voice itself (trim.js) and chained straight onto the previous one on the audio
//    clock, and the bed carries the static in between, so it sounds like one open line;
//  * a nearly inaudible keep-alive noise stops speakers / Bluetooth from sleeping and clipping the first word.
import { lineUrl, LINES } from './lines.js';
import { trimVoice } from './trim.js';

const KEEPALIVE_GAIN = 0.002;      // about -54 dBFS: inaudible, but real signal so nothing gates it as silence
const BED_RMS = 0.02;              // about -34 dBFS: low, and the same level as the static baked into the clips, so the line sounds even

export class BossVoice {
  constructor({ volume = 0.9 } = {}) {
    this.volume = volume; this.muted = false; this.ctx = null; this.master = null;
    this.raw = new Map(); this.buf = new Map(); this.live = new Set();
    this.tail = 0; this.bed = null;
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
    this._keepAlive(); this._bed();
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
  /** Radio static: band-limited noise (roughly 300 Hz - 3 kHz), looped seamlessly, normalised to BED_RMS. Plays constantly from the first click. */
  _bed() {
    const ctx = this.ctx;
    try {
      const n = Math.floor(ctx.sampleRate * 3), F = 2048, raw = new Float32Array(n + F);
      let lp = 0, hp = 0;
      for (let i = 0; i < raw.length; i++) { lp += 0.35 * ((Math.random() * 2 - 1) - lp); hp += 0.05 * (lp - hp); raw[i] = lp - hp; }
      const buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = i < F ? raw[i] * (i / F) + raw[n + i] * (1 - i / F) : raw[i];       // crossfade the seam: no tick when it loops
      let s = 0; for (let i = 0; i < n; i++) s += d[i] * d[i];
      const k = BED_RMS / Math.sqrt(s / n || 1); for (let i = 0; i < n; i++) d[i] *= k;
      const src = ctx.createBufferSource(); this.bed = ctx.createGain(); this.bed.gain.value = 0;
      src.buffer = buf; src.loop = true; src.connect(this.bed); this.bed.connect(this.master); src.start();
      this.bed.gain.setTargetAtTime(1, ctx.currentTime, 0.1);       // on from the start, constant from then on
    } catch { /* no static bed: the clips still play */ }
  }
  _store(id, b) {
    if (!b) return;
    const t = trimVoice(b.getChannelData(0), b.sampleRate); this.buf.set(id, { b, off: t.off, len: t.len });
    if (LINES[id]) LINES[id].len = t.len;       // the boss times the caption and the next clip by the real, trimmed length
  }
  _decode(id, ab) {
    try {
      const p = this.ctx.decodeAudioData(ab, (b) => this._store(id, b), () => {});
      p?.then?.((b) => b && this._store(id, b)).catch(() => {});
    } catch { /* undecodable clip: captions only */ }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : this.volume; if (m) this.stop(); }
  play(id) {
    const e = this.buf.get(id);
    if (!this.ctx || !this.master || !e || this.muted) return false;
    if (this.ctx.state === 'suspended') this.ctx.resume?.();
    const t0 = Math.max(this.ctx.currentTime + 0.01, this.tail);       // join straight onto the previous clip of the sentence
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(), fo = Math.min(0.04, e.len * 0.3);
    src.buffer = e.b; src.connect(g); g.connect(this.master);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + 0.012);
    g.gain.setValueAtTime(1, t0 + e.len - fo); g.gain.linearRampToValueAtTime(0, t0 + e.len);
    src.start(t0, e.off, e.len);
    this.tail = t0 + e.len;
    if (this.bed) {                                                     // the clip brings its own static: duck the bed under it, bring it back after the last clip
      const bg = this.bed.gain, now = this.ctx.currentTime;
      bg.cancelScheduledValues(now); bg.setValueAtTime(bg.value, now);
      bg.setTargetAtTime(0, t0, 0.02); bg.setTargetAtTime(1, this.tail, 0.05);
    }
    const h = { src, g }; this.live.add(h);
    src.onended = () => this.live.delete(h);
    return true;
  }
  /** Cut off whatever is playing (a short fade so it does not click). */
  stop() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const { src, g } of this.live) { try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.setTargetAtTime(0, t, 0.01); src.stop(t + 0.06); } catch { /* already ended */ } }
    this.live.clear(); this.tail = 0;
    if (this.bed) { const bg = this.bed.gain; bg.cancelScheduledValues(t); bg.setValueAtTime(bg.value, t); bg.setTargetAtTime(1, t, 0.05); }
  }
}
