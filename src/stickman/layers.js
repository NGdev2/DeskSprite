// Layers: when a widget goes full screen (the "sheet"), he lives behind it. Sometimes he tears
// the sheet like paper to come through to the front, sits in the hole, and later goes back.
// The host cuts the hole (a "tear" ticket) and enforces the rules; fsck repairs it.
import { clamp, rand, pick, chance, weighted } from '../util.js';

const HOLE_LINES = ['Just a minute!', 'Window seat!', 'Nice view from here.', 'Don\'t mind me.', 'So this is what you do all day.', 'I live here now.'];

// A seeded noisy lens: paper rips along the fiber, so it is taller than wide, with a few spikes.
function tearShape(w, h, seed) {
  let x = seed;
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
  const n = 24, pts = [];
  const spikes = new Set([Math.floor(rnd() * n), Math.floor(rnd() * n), Math.floor(rnd() * n)]);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = (spikes.has(i) ? 1.22 : 1) * (0.84 + rnd() * 0.3);
    pts.push([Math.cos(a) * (w / 2) * r, Math.sin(a) * (h / 2) * r]);
  }
  return pts;
}
const placed = (shape, cx, cy, sx, sy) => shape.map(([x, y]) => [Math.round(cx + x * sx), Math.round(cy + y * sy)]);

const layers = {
  actTearIn() {
    const g = this.g, s = this.s, T = g.ctx.desktop.tickets;
    const H = 90 * (g.settings.scale || 1);
    const w0 = Math.min(190, H * 0.8), h0 = Math.min(260, H * 1.25);
    const cx = clamp(s.x, 110, g.w - 110);
    const cy = clamp(s.y - h0 / 2 - 6, 70 + h0 / 2, g.h - 76 - h0 / 2);
    if (g.pointer.x >= 0 && Math.hypot(g.pointer.x - cx, g.pointer.y - cy) < 260) return this.actWander();
    const shape = tearShape(w0, h0, Math.floor(rand(1, 2e9)));
    // puncture, slit, open, full: four clip updates in total
    const stages = [[0.9, 0.12, 0.14], [1.3, 0.2, 0.62], [1.9, 0.62, 0.82], [2.6, 1, 1]];
    let k = 0, id = null;
    s.stop();
    s.faceTo(cx);
    this.say(pick(['Hello? Anyone out there?', 'Who put a wall here?', 'Hold on, coming through.', 'This panel is in my way.']));
    this.start('tearIn', (dt, a) => {
      if (k < stages.length && a.t >= stages[k][0]) {
        const pts = placed(shape, cx, cy, stages[k][1], stages[k][2]);
        if (k === 0) {
          const r = T.file({ kind: 'tear', points: pts, label: `torn by ${g.settings.name}` });
          if (r.rejected) { if (r.rejected !== 'busy') this.say(pick(['Hm. Reinforced.', 'Not here, then.'])); return true; }
          id = r.id;
          g.myTears.add(id);
        } else T.update(id, { points: pts });
        g.sfx('whoosh');
        if (++k === stages.length) {
          g.dropScraps(cx, cy + h0 / 2, id);
          T.update(id, { busy: true });      // nobody repairs a hole someone is climbing through
        }
      }
      if (k === stages.length && !a.climbed && a.t > 3.1) {
        a.climbed = true;
        g.setStickLayer('front');
        const p = g.platformByKey('t:' + id) || g.floor;
        Object.assign(s, { x: clamp(cx, p.x1 + 4, p.x2 - 4), y: p.y, platKey: p.key, plat: p, platX1: p.x1, mode: 'ground' });
        this.say(pick(['Knock knock.', 'Coming through!', 'Ta-da. New door.', 'Peekaboo.']));
      }
      if (a.climbed && a.t > 4) { this.actHoleShow(id); return false; }   // DS-22: the hole is part of the show
      return false;
    }, { max: 9, end: () => { if (k === stages.length) T.update(id, { busy: false }); } });   // even when interrupted (DS-27)
  },

  // DS-22: he enjoys his hole for a while (18–55 s of beats: sit with his legs dangling, wave, peek, sometimes a nap),
  // busy while he's in it. When fsck comes to repair it he notices; when it arrives he sometimes defends the hole
  // (game.chooseDefence: odds, no two defended repairs in a row, never the same defence twice), otherwise he gives way.
  actHoleShow(id) {
    const g = this.g, s = this.s, T = g.ctx.desktop.tickets;
    const D = rand(18, 55);
    g.fsckNearT = 0;   // fsck must stand beside this hole for 0.5 s before he reacts, even if it was already near
    const st = { beat: null, bt: 0, dur: 0, napped: false, noticed: false, busy: false };
    const setBusy = (on) => { if (st.busy !== on) { st.busy = on; T.update(id, { busy: on }); } };
    const held = () => { if (['sit', 'sleep', 'crouch'].includes(s.action?.name)) s.cancelAction(); s.sitting = false; };
    const beats = {
      sit: () => {
        st.dur = rand(3, 7);
        s.sitting = true;
        s.play('sit', st.dur + 1, { hold: true });
        if (chance(0.35)) this.say(pick(HOLE_LINES));
      },
      wave: () => {
        st.dur = rand(1.3, 1.8);
        const p = g.pointer;
        s.faceTo(p.x >= 0 ? p.x : g.w / 2);
        s.play('wave', st.dur);
        if (chance(0.4)) this.say(pick(['Hi!', 'Hello out there!', 'Nice desk!', 'Look, a window!']));
      },
      peek: () => {
        st.dur = rand(2.2, 3);
        s.play('crouch', st.dur, { hold: true });
        if (chance(0.3)) this.say(pick(['Anyone coming?', 'Coast is clear.', 'Psst.']));
      },
      nap: () => {
        st.dur = rand(6, 11);
        st.napped = true;
        s.play('sleep', st.dur + 1, { hold: true });
        this.say(pick(['Five more minutes.', 'Window seat nap…', 'Zzz… don\'t patch me…']));
        g.ctx.particles?.burst({ emoji: '💤', x: s.head.x + 12, y: s.head.y - 14, count: 1, speed: 30, gravity: -30, life: 1.6, layer: 'front' });
      },
    };
    const next = () => {
      held();
      const opts = [{ k: 'sit', w: 4 }, { k: 'wave', w: 2 }, { k: 'peek', w: 2 }, { k: 'nap', w: st.napped ? 0 : 1.1 }].filter((o) => o.k !== st.beat);
      st.beat = weighted(opts.map((o) => ({ ...o, f: null }))).k;
      st.bt = 0;
      beats[st.beat]();
    };
    this.start('holeShow', (dt, a) => {
      const t = g.myTear(id);
      if (!t || s.layer !== 'front' || g.tearRepairing === id) return true;
      const claimed = g.tearClaims.get(id);
      if (claimed && !st.noticed) {
        st.noticed = true;
        held(); st.beat = null; st.bt = 0; st.dur = 1.4;
        s.faceTo(g.fsckActor() ? g.fsckActor().rect.x : g.w / 2);
        s.play('think', 1.4);
        this.say(pick(['Uh oh.', 'Here comes the janitor.', 'Is that… fsck?', 'Oh no. Tape.']), false, true);
      }
      const f = claimed && g.fsckNear(t);
      if (f) {
        held();
        const kind = g.chooseDefence(t);
        if (kind) { this.actDefend(kind, id, f); return false; }
        if (chance(0.5)) this.actGiveWay(id);
        else { this.say(pick(['Okay, okay, I\'m going.', 'Fine, it\'s yours.', 'Party pooper.']), false, true); this.actReturnBack(); }
        return false;
      }
      st.bt += dt;
      if (st.bt >= st.dur) next();
      return (a.t > D && !claimed) || a.t > D + 15;
    }, { max: 80, end: () => { held(); setBusy(false); } });
    s.stop();      // after start(): ending tearIn clears the busy flag
    setBusy(true);
    next();
  },

  // He steps out onto the floor and watches the repair (DS-22), then goes back behind.
  actGiveWay(id) {
    const g = this.g, s = this.s;
    const x = clamp(s.x + rand(-90, 90), 60, g.w - 60);
    s.jumpTo(x, g.floor.y);
    this.say(pick(['Fine. I\'ll supervise.', 'Go on then.', 'Careful with my door.']), false, true);
    const tease = chance(0.5);   // DS-23: half the time he heckles the repair once fsck is at it
    this.start('giveWay', (dt, a) => {
      if (!a.landed) { if (s.onGround && a.t > 0.3) { a.landed = true; a.t2 = 0; } return a.t > 4; }
      a.t2 += dt;
      const f = g.fsckActor();
      if (f) s.faceTo(f.rect.x + f.rect.w / 2);
      // DS-23: right as fsck gets to work (not at the end: the "my door!" line on the repair's end would cut it off)
      if (tease && f && f.layer === 'front' && g.tearClaims.get(id) && g.myTear(id) && !a.teased && a.t2 > 1.4) {   // his give-way line has been up ~2 s
        a.teased = true;
        s.play('taunt', 1.2);
        this.sayS('teaseFsck');   // social.js: the same pool as his tease of a working fsck
        g.ctx.desktop.poke?.(f.id, { kind: 'tease' });
      }
      if (!g.myTear(id) && !a.after) { a.after = a.t2; }
      if (a.after != null && a.t2 - a.after > rand(1.5, 3)) { this.actReturnBack(); return false; }
      return a.t2 > 25;
    }, { max: 30 });
  },

  // A defence of the hole (DS-22): 'freeze' (wind-up, frost beam, fsck iced for 4–6 s), 'shoo' (fsck backs off for a
  // moment), 'argue' (a two-line exchange). He keeps the hole busy meanwhile, then gives way.
  actDefend(kind, id, f) {
    const g = this.g, s = this.s, T = g.ctx.desktop.tickets;
    const fc = () => { const a = g.fsckActor() || f; return { x: a.rect.x + a.rect.w / 2, y: a.rect.y + a.rect.h * 0.55, id: a.id }; };
    let st = { phase: 0, beam: 0, hit: null, fizzle: false };
    s.stop();
    s.faceTo(fc().x);
    g.noteDefence(kind);
    if (kind === 'freeze') {
      s.play('charge', 0.8);
      g.calmFps = 30;
      this.say(pick(['Not my window!', 'Hold it right there.', 'One step closer…']), false, true);
    } else if (kind === 'shoo') {
      s.play('taunt', 1.4);
      this.say(pick(['Shoo! Shoo!', 'Out! This is MY hole.', 'Nope. Go away.']), false, true);
      g.ctx.desktop.poke?.(fc().id, { kind: 'tease', defence: 'shoo' });
    } else {
      s.play('think', 1.2);
      // a short bubble: it closes before fsck's answer appears beside it (fsck answers after ~1.5–2 s)
      if (g.say(s, pick(['It\'s not a hole. It\'s a WINDOW.', 'This is a feature, not a bug.', 'I have squatter\'s rights.']), { important: true, duration: 2000 })) this.talkCd = rand(3, 6);
      g.ctx.desktop.poke?.(fc().id, { kind: 'tease', defence: 'argue' });
    }
    this.start('defend', (dt, a) => {
      if (kind === 'freeze') {
        if (a.t < 0.8) { a.anim = true; return false; }
        if (!st.phase) {
          st.phase = 1;
          const c = fc();
          const r = g.ctx.desktop.poke?.(c.id, { kind: 'freeze', ms: Math.round(rand(4000, 6000)) });
          s.play('cast', 0.7);
          if (r?.ok) {
            st.hit = c; st.beam = 0.4;
            g.ctx.particles?.burst({ x: c.x, y: c.y, count: 16, colors: ['#e0fbfc', '#bde0fe', '#a2d2ff', '#ffffff'], speed: 200, gravity: 80, life: 0.7, size: 3, layer: 'front' });
            g.sfx('zap');
            this.say(pick(['Chill out!', 'Freeze!', 'Stay frosty.', 'Ice to meet you.']), false, true);
          } else {
            st.fizzle = true;
            this.say(pick(['…out of ice?', 'Huh. Cooldown.', 'Pfft. It fizzled.']), false, true);
          }
        }
        st.beam = Math.max(0, st.beam - dt);
        a.anim = st.beam > 0;
        if (a.t > 1.6 && st.phase === 1) { st.phase = 2; g.calmFps = 0; if (!st.fizzle) { s.play('laugh', 1.6); if (chance(0.5)) g.after(500, () => this.say(pick(['Hehehe.', 'Classic.', 'Brrr, right?']))); } }
        if (a.t > 3.6) { this.actReturnBack(true); return false; }
        return false;
      }
      if (kind === 'shoo') {
        if (a.t > 2.6 && !a.said) { a.said = true; this.say(pick(['And stay there!', 'Good fsck.', 'Thank you.']), false, true); s.play('wave', 1); }
        if (a.t > 4.2) { this.actReturnBack(true); return false; }
        return false;
      }
      if (a.t > 4.9 && !a.said) { a.said = true; this.say(pick(['Fine. FINE.', 'Agree to disagree.', 'Ugh. Bureaucrats.']), false, true); s.play('taunt', 0.8); }   // after fsck's answer has closed
      if (a.t > 6) { this.actReturnBack(true); return false; }
      return false;
    }, {
      max: 8,
      end: () => { g.calmFps = 0; T.update(id, { busy: false }); },
      draw: (gx) => {
        if (kind !== 'freeze') return;
        const J = s.J; if (!J) return;
        const hx = (J.h1[0] + J.h2[0]) / 2, hy = (J.h1[1] + J.h2[1]) / 2;
        const t = this.act?.t || 0;
        if (t < 0.8) {   // frost gathering at his hands
          const k = t / 0.8;
          gx.save();
          for (let i = 0; i < 7; i++) {
            const ang = i * 0.9 + t * 7, r = 26 * (1 - k) + 4;
            gx.fillStyle = i % 2 ? 'rgba(224,251,252,0.9)' : 'rgba(162,210,255,0.85)';
            gx.beginPath(); gx.arc(hx + Math.cos(ang) * r, hy + Math.sin(ang) * r, 1.6 + k * 1.4, 0, Math.PI * 2); gx.fill();
          }
          gx.restore();
        } else if (st.beam > 0 && st.hit) {   // the frost blast: a jagged beam with a white core, thinning as it fades
          const k = st.beam / 0.4, { x, y } = st.hit;
          const pts = [[hx, hy]];
          for (let i = 1; i < 7; i++) { const u = i / 7; pts.push([hx + (x - hx) * u + rand(-5, 5), hy + (y - hy) * u + rand(-5, 5)]); }
          pts.push([x, y]);
          gx.save(); gx.lineCap = 'round'; gx.lineJoin = 'round';
          for (const [w, c] of [[10 * k, 'rgba(162,210,255,0.45)'], [5 * k, 'rgba(189,224,254,0.9)'], [2 * k, 'rgba(255,255,255,1)']]) {
            gx.strokeStyle = c; gx.lineWidth = Math.max(0.5, w);
            gx.beginPath(); pts.forEach(([px, py], i) => (i ? gx.lineTo(px, py) : gx.moveTo(px, py))); gx.stroke();
          }
          gx.restore();
        }
      },
    });
    T.update(id, { busy: true });   // after start(): ending the hole show clears it
  },

  // Window seat: sit on the bottom edge of a hole, legs dangling over the panel.
  actSitInHole() {
    const g = this.g, s = this.s;
    const ledge = pick(g.ledgePlatforms());
    if (!ledge) return this.actWander();
    if (s.platKey !== ledge.key) {
      Object.assign(s, { x: (ledge.x1 + ledge.x2) / 2, y: ledge.y, platKey: ledge.key, plat: ledge, platX1: ledge.x1, mode: 'ground' });
    }
    s.stop();
    const dur = rand(6, 10);
    s.play('sit', dur, { hold: true });
    if (chance(0.6)) this.say(pick(['Nice view from here.', 'Window seat!', 'So this is what you do all day.', 'Don\'t mind me.']));
    this.start('windowSeat', (dt, a) => a.t > dur, { max: 12, end: () => { if (s.action?.name === 'sit') s.cancelAction(); } });   // a held pose (DS-27)
  },

  // Go back behind the sheet: through a hole if there is one, otherwise with a quick poof.
  actReturnBack(quiet = false) {   // quiet: after a defence (DS-22), its last line stays up
    const g = this.g, s = this.s;
    const ledge = g.ledgePlatforms()[0];
    if (ledge) Object.assign(s, { x: (ledge.x1 + ledge.x2) / 2, y: ledge.y, platKey: ledge.key, plat: ledge, platX1: ledge.x1, mode: 'ground' });
    if (!quiet) this.say(pick(['Back to my side.', 'Okay, okay, I\'m going.', 'See you behind the scenes.']));
    this.start('returnBack', (dt, a) => {
      if (a.t > 0.8 && !a.went) {
        a.went = true;
        g.fx.ring(s.x, s.y - 40, 50, 'rgba(255,138,31,0.8)');
        g.setStickLayer('back');
      }
      return a.t > 1.2;
    }, { max: 3 });
  },
};

export function installLayers(Brain) {
  Object.assign(Brain.prototype, layers);
}
