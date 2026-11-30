// Run: node tests/trim.test.mjs
import { trimVoice } from '../src/boss/trim.js';

let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); };
const sr = 44100;
const amp = (db) => 10 ** (db / 20) * Math.SQRT2;                  // sine amplitude for a given RMS level in dB
// a clip shaped like the real ones: click 0-0.05, static to 0.2, voice 0.2-0.7, static, click 0.9-0.95, static tail to 1.2
const make = (voiceFrom, voiceTo, clickEnd = 0.95, total = 1.2) => {
  const d = new Float32Array(Math.floor(total * sr));
  for (let i = 0; i < d.length; i++) {
    const t = i / sr; let db = -33;
    if (t < 0.05 || (t >= clickEnd - 0.05 && t < clickEnd)) db = -20;
    else if (t >= voiceFrom && t < voiceTo) db = -14;
    d[i] = Math.sin(2 * Math.PI * 440 * t) * amp(db);
  }
  return d;
};
{
  const t = trimVoice(make(0.2, 0.7), sr);
  ok('starts just before the voice, after the key-up click', t.off > 0.14 && t.off < 0.2);
  ok('ends just after the voice, before the key-down click', t.off + t.len > 0.7 && t.off + t.len < 0.8);
}
{
  const t = trimVoice(new Float32Array(sr).fill(0), sr);
  ok('silence: the clip is left alone', t.off === 0 && Math.abs(t.len - 1) < 1e-6);
}
{
  const t = trimVoice(new Float32Array(100), sr);
  ok('tiny clip: left alone', t.off === 0);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
