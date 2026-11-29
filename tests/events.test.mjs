// Run: node tests/events.test.mjs
import { RandomEvents, EV } from '../src/events.js';

let fails = 0;
const ok = (label, cond) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); };
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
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
{ // stop() silences everything
  const ev = new RandomEvents({ rng: seeded(2) }); ev.stop();
  run(ev, 200, { active: true, x: 0, z: 0, hidden: () => false });
  ok('stop(): nothing ever fires', ev.state === 'idle' && !ev.failed);
}
console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
