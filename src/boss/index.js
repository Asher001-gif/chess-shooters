// Boss system entry point: wires the logic (boss.js) to voice, captions and the target marker.
// main.js only needs: createBoss(...) once, boss.update(dt, ctx) every frame, and the event calls (see the bottom of main.js).
import { Boss } from './boss.js';
import { BossVoice } from './voice.js';
import { BossView } from './view.js';
import { BOSS } from './config.js';

export function createBoss({ scene, markerPos, giveAmmo, squareOf }) {
  const voice = new BossVoice({ volume: BOSS.volume }), view = new BossView({ scene, markerPos });
  const logic = new Boss({
    hooks: {
      clip: (c) => { voice.play(c.id); view.clip(c); },
      cancel: () => { voice.stop(); view.cancel(); },
      end: () => view.end(),
      order: (o) => view.setOrder(o),
      giveAmmo: (n, o) => { giveAmmo?.(n); view.flash(`ORDER DONE · +${n} AMMO`, 'done'); },
      status: (s) => view.status(s, s.order?.kind === 'piece' ? squareOf?.(s.order.target) : null),
    },
  });
  voice.prefetch();                                              // ~1 MB, downloads in the background while the game loads
  addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat) { voice.setMuted(!voice.muted); view.setMuted(voice.muted); } });   // M mutes his voice, captions stay
  return {
    boss: logic, voice, view,
    attachAudio: (ctx) => voice.attach(ctx),
    reset() { logic.reset(); voice.stop(); view.reset(); },          // RETRY without reloading the page
    update(dt, ctx, sec) { logic.update(dt, ctx); view.tick(dt, sec); },
  };
}
