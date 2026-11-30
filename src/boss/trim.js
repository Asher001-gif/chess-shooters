// Finds the voice inside a boss clip. Every clip is recorded as: radio "key-up" click, ~0.2 s of static, the voice, ~0.2 s of static,
// a "key-down" click, ~0.25 s of static tail. Played raw, each piece of a sentence ("Kill the enemy" + "Pawn.") opened and closed the radio
// with a click and a hole of static. Pure maths (no WebAudio), so tests/trim.test.mjs can run it in node.
//   d: mono samples, sr: sample rate  ->  { off, len } in seconds (the voice with a little static kept around it)
export const TRIM = { win: 0.01, floor: -27, lead: 0.04, tail: 0.07 };    // floor (dB): above = click or voice, below = static

export function trimVoice(d, sr, o = TRIM) {
  const w = Math.max(1, Math.floor(sr * o.win)), n = Math.floor(d.length / w), L = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < w; j++) { const v = d[i * w + j]; s += v * v; } L[i] = 20 * Math.log10(Math.sqrt(s / w) + 1e-9); }
  const dur = d.length / sr, whole = { off: 0, len: dur };
  if (n < 20) return whole;
  let a = 0;
  while (a < n && L[a] > o.floor) a++;                    // the key-up click (and its decay)
  while (a < n && L[a] <= o.floor) a++;                   // static, up to the first word
  let b = n - 1;
  while (b > a && L[b] <= o.floor) b--;                   // the static tail
  while (b > a && L[b] > o.floor) b--;                    // the key-down click
  while (b > a && L[b] <= o.floor) b--;                   // static between the last word and the click
  if (a >= n || b - a < 8) return whole;                  // no clear voice: leave the clip alone
  const off = Math.max(0, a * w / sr - o.lead), end = Math.min(dur, (b + 1) * w / sr + o.tail);
  return { off, len: Math.max(0.1, end - off) };
}
