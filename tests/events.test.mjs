// Run: node tests/events.test.mjs
import { RandomEvents, EV } from '../src/events.js';

let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); };
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
// a player who flees: runs away from `from` at 6 m/s and curves back towards the middle near a wall
const flee = (p, from, dt) => {
  let dx = p.x - from.x, dz = p.z - from.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  const wall = Math.max(Math.abs(p.x), Math.abs(p.z)), k = Math.max(0, (wall - 9) / 6);
  const cd = Math.hypot(p.x, p.z) || 1; dx -= p.x / cd * k * 1.6; dz -= p.z / cd * k * 1.6;
  const n = Math.hypot(dx, dz) || 1; p.x = Math.max(-15, Math.min(15, p.x + dx / n * 6 * dt)); p.z = Math.max(-15, Math.min(15, p.z + dz / n * 6 * dt));
};
const run = (ev, secs, ctx, dt = 0.05) => { for (let t = 0; t < secs && !ev.failed; t += dt) ev.update(dt, typeof ctx === 'function' ? ctx() : ctx); };

{ // nothing happens while inactive (on the platform)
  const ev = new RandomEvents({ rng: seeded(1) });
  run(ev, 120, { active: false, x: 0, z: 0, hidden: () => false });
  ok('inactive: state stays idle, no failure', ev.state === 'idle' && !ev.failed);
}
{ // first event is a sniper; a player in the open gets shot
  const states = [];
  const ev = new RandomEvents({ rng: seeded(7), hooks: { change: (s) => states.push(s) } });
  ev.wait = 0; ev.next = 'sniper';
  run(ev, 60, { active: true, x: 0, z: 0, hidden: () => false });
  ok('sniper: search -> lock -> fail when in the open', states.includes('sniper-search') && states.includes('sniper-lock') && ev.failed === 'sniper');
}
{ // hiding behind a piece when the lock ends = survive
  const states = [];
  const ev = new RandomEvents({ rng: seeded(7), hooks: { change: (s) => states.push(s) } });
  ev.wait = 0; ev.next = 'sniper';
  for (let t = 0; t < 60 && !states.includes('sniper-evaded'); t += 0.05) ev.update(0.05, { active: true, x: 0, z: 0, hidden: () => true });
  ok('sniper: hidden at the end of the lock -> evaded, no failure', states.includes('sniper-lock') && states.includes('sniper-evaded') && !ev.failed);
}
{ // the lock lasts 2-3 s
  let lockAt = null, endAt = null, clock = 0;
  const ev = new RandomEvents({ rng: seeded(3), hooks: { change: (s) => { if (s === 'sniper-lock') lockAt = clock; if (s === 'sniper-evaded') endAt = clock; } } });
  ev.wait = 0; ev.next = 'sniper';
  for (; clock < 60 && endAt === null; clock += 0.02) ev.update(0.02, { active: true, x: 0, z: 0, hidden: () => true });
  const d = endAt - lockAt;
  ok(`sniper: lock lasts 2-3 s (${d.toFixed(2)} s)`, d >= EV.sniper.lock[0] - 0.05 && d <= EV.sniper.lock[1] + 0.05);
}
{ // inspector: standing still in the middle eventually gets lit up
  let failed = 0;
  for (let s = 1; s <= 20; s++) {
    const ev = new RandomEvents({ rng: seeded(s) });
    ev.wait = 0; ev.next = 'inspector';
    run(ev, 40, { active: true, x: 0, z: 0, hidden: () => false });
    if (ev.failed === 'inspector') failed++;
  }
  ok(`inspector: a player standing still is caught most of the time (${failed}/20)`, failed >= 10);
}
{ // inspector: the telegraph is harmless, and a player far from the light survives its whole sweep
  const ev = new RandomEvents({ rng: seeded(5) });
  ev.wait = 0; ev.next = 'inspector';
  ev.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
  ok('inspector: starts as telegraph', ev.state === 'inspector-telegraph');
  ev.light.x = 0; ev.light.z = 0; ev.light.tx = 0; ev.light.tz = 0;
  ev.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
  ok('inspector: light is not live during telegraph (no fail even right under it)', !ev.failed && !ev.inLight(0, 0));
}
{ // a long game sees both events, never overlapping, with gaps
  const seq = [], ev = new RandomEvents({ rng: seeded(11), hooks: { change: (s) => seq.push(s) } });
  let x = 14, z = 14, t = 0;     // dodge: always run to the corner opposite the light / dot
  for (; t < 400 && !ev.failed; t += 0.05) { ev.update(0.05, { active: true, x, z, hidden: () => true }); if (ev.state === 'inspector-sweep') { x = ev.light.x > 0 ? -15 : 15; z = ev.light.z > 0 ? -15 : 15; } }
  ok('long run: both event types appear', seq.includes('sniper-search') && seq.includes('inspector-sweep'));
  ok('long run: always returns to idle between events', seq.filter((s) => s === 'idle').length >= 3);
}
{ // sniper: running away escapes sometimes (the dot chases slower than you run), standing still in the open does not
  let escaped = 0, shotStill = 0;
  for (let sd = 1; sd <= 30; sd++) {
    const ev = new RandomEvents({ rng: seeded(sd) }); ev.wait = 0; ev.next = 'sniper';
    const pl = { x: 0, z: 0 };
    for (let t = 0; t < 40 && !ev.failed; t += 0.05) {
      if (ev.state === 'sniper-lock') flee(pl, ev.reticle, 0.05);
      ev.update(0.05, { active: true, x: pl.x, z: pl.z, hidden: () => false });
    }
    if (!ev.failed) escaped++;
    const st = new RandomEvents({ rng: seeded(sd) }); st.wait = 0; st.next = 'sniper';
    for (let u = 0; u < 40 && !st.failed; u += 0.05) st.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
    if (st.failed === 'sniper') shotStill++;
  }
  ok(`sniper: a player who runs away escapes sometimes, not always (${escaped}/30)`, escaped >= 10 && escaped <= 26);
  ok(`sniper: someone standing in the open is still shot (${shotStill}/30)`, shotStill >= 25);
}
{ // sniper: losing you sends it back to searching
  const states = [], ev = new RandomEvents({ rng: seeded(7), hooks: { change: (s) => states.push(s) } }); ev.wait = 0; ev.next = 'sniper';
  let x = 0;
  for (let t = 0; t < 40 && !ev.failed; t += 0.05) { if (ev.state === 'sniper-lock') x += 0.3; ev.update(0.05, { active: true, x, z: 0, hidden: () => false }); if (x > 14) x = -14; }
  ok('sniper: a lock that you break goes back to sniper-search', states.join(',').includes('sniper-lock,sniper-search'));
}
{ // heartbeat tension: rises through a lock, stays within 0..1, is 0 when idle
  const ev = new RandomEvents({ rng: seeded(7) }); ev.wait = 0; ev.next = 'sniper';
  let first = null, last = 0, max = 0;
  for (let t = 0; t < 40 && !ev.failed; t += 0.05) {
    ev.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
    if (ev.state === 'sniper-lock') { first ??= ev.tension; last = ev.tension; }
    max = Math.max(max, ev.tension);
  }
  ok(`tension: rises during a lock (${first?.toFixed(2)} -> ${last.toFixed(2)}), within 0..1`, first !== null && last > first && max <= 1);
  const idle = new RandomEvents({ rng: seeded(1) }); idle.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
  ok('tension: 0 when nothing is going on', idle.tension === 0);
}
{ // inspector: exposure builds gradually (not an instant catch) and drains when you leave; the light is slower than you and loses track sometimes
  const ev = new RandomEvents({ rng: seeded(5) }); ev.wait = 0; ev.next = 'inspector';
  ev.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
  for (let t = 0; t < 3 && ev.state !== 'inspector-sweep'; t += 0.05) ev.update(0.05, { active: true, x: 0, z: 0, hidden: () => false });
  ev.light.x = 0; ev.light.z = 0; ev.light.tx = 0; ev.light.tz = 0; ev.blind = 99;
  ev.update(0.5, { active: true, x: 0, z: 0, hidden: () => false });
  ok(`inspector: half a second in the light is not a catch (exposure ${ev.exposure.toFixed(2)})`, !ev.failed && ev.exposure > 0.1 && ev.exposure < 0.5);
  ev.update(0.05, { active: true, x: 15, z: 15, hidden: () => false });
  const before = ev.exposure; ev.update(0.5, { active: true, x: 15, z: 15, hidden: () => false });
  ok('inspector: exposure drains once you are out of the light', ev.exposure < before);
  ok(`inspector: the light is slower than you (${EV.inspector.speed} / follows at ${EV.inspector.trackSpeed}, you run at 6)`, EV.inspector.speed < 6 && EV.inspector.trackSpeed < 6);
  let blindSeen = 0, still = 0;
  for (let sd = 1; sd <= 30; sd++) {
    const e2 = new RandomEvents({ rng: seeded(sd) }); e2.wait = 0; e2.next = 'inspector'; let lost = false;
    for (let t = 0; t < 40 && !e2.failed; t += 0.05) { e2.update(0.05, { active: true, x: 0, z: 0, hidden: () => false }); if (e2.blind > 0) lost = true; }
    if (lost) blindSeen++; if (e2.failed) still++;
  }
  ok(`inspector: it sometimes loses track (${blindSeen}/30 runs), so it does not always catch a player standing still (${still}/30)`, blindSeen >= 5 && still < 30);
}
{ // reset() brings back a quiet board with a fresh first delay
  const ev = new RandomEvents({ rng: seeded(7) }); ev.wait = 0; ev.next = 'sniper';
  run(ev, 60, { active: true, x: 0, z: 0, hidden: () => false });
  ev.reset();
  ok('reset(): not failed, idle, no tension, first-delay wait again', !ev.failed && ev.state === 'idle' && ev.tension === 0 && ev.wait >= EV.firstDelay[0]);
  run(ev, 5, { active: true, x: 0, z: 0, hidden: () => false });
  ok('reset(): nothing happens right away', ev.state === 'idle');
}
{ // stop() silences everything
  const ev = new RandomEvents({ rng: seeded(2) }); ev.stop();
  run(ev, 200, { active: true, x: 0, z: 0, hidden: () => false });
  ok('stop(): nothing ever fires', ev.state === 'idle' && !ev.failed);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
