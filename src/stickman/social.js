// Neighbours (DS-23): Orange, Mochi and fsck notice each other. He sees the other widgets' creatures through the
// host's actor list (game.allActors(): ctx.desktop.actors(), read at most 4×/s and only while he decides or is in
// one of these acts) and touches them with WS-39 pokes (ctx.desktop.poke); they answer in their own widgets.
// Everything is an act in his chill loop or a reply to an `actor-poke` event: no periodic timers, no polling (only
// one-shot g.after delays inside an act or a reply, checked against the act when they fire).
// Rare by design: one moment of his own every ~2 min at most (shared by all neighbours), only with a creature that
// is awake, on his layer and within reach; fsck gets a wave only in the first seconds after it wakes up.
import { clamp, rand, pick, chance, dist, weighted } from '../util.js';

const REACH = 600;          // px: how far he notices a neighbour
const WAKE_WINDOW = 25;     // s after fsck wakes up in which he may wave at it

const LINES = {
  greetMochi: ['Hey, Mochi!', 'Morning, blob.', 'Mochi! My favourite jelly.', 'Hi, squishy.', 'Yo, Mochi.'],
  petMochi: ['Who\'s a good blob?', 'Pat pat.', 'So squishy.', 'Boing.'],
  tagMochi: ['Tag! You\'re it!', 'Tag! Can\'t catch me!', 'Boop. You\'re it.'],
  tagTaunt: ['Too slow!', 'Nyah nyah!', 'Over here!'],
  giftMochi: ['Cookie for you.', 'Share? Fine. Here.', 'Don\'t tell anyone I share.'],
  waveFsck: ['Morning, fsck!', 'Hey, tin can!', 'Look who\'s awake.', 'Rise and shine, daemon.'],
  // also his heckle while fsck repairs his own tear (layers.js actGiveWay)
  teaseFsck: ['You missed a spot.', 'More tape. MORE.', 'Is that a hole or a feature?', 'Nice hat. Very official.', 'Crooked. Just saying.', 'Is it supposed to look like that?'],
  // answers to pokes
  greetBack: ['Hi!', 'Hey yourself.', 'Oh, hello!'],
  tagged: ['Hey!', 'Oh, it\'s ON.', 'You\'re going down, jelly.'],
  tagBack: ['Tag! No tag-backs!', 'Gotcha back!', 'Ha! You\'re it.'],
  taggedBack: ['No fair!', 'Rematch!', 'I let you win.'],
  teased: ['Says the robot in a hard hat.', 'Rude.', 'I heard that.'],
  petted: ['Hehe.', 'Aw, thanks.'],
  frozenBrr: ['Brr!', 'Cold! Cold!', 'Hey! Ice is MY thing.'],
  scanned: ['No scanning without a warrant!', 'I\'m clean. Mostly.', 'Stop logging me!', 'Do I pass?'],
  gift: ['For me?', 'Yum.'],
  busyTag: ['Not now, jelly!', 'Later! Busy!', 'Time out!'],      // tagged while busy: no chase, so no "it's ON"
};
// what he says to a poke while busy (no pose, no act change)
const BUSY_REPLY = { greet: 'greetBack', pet: 'petted', gift: 'gift', tease: 'teased', tag: 'busyTag', freeze: 'frozenBrr' };
const KINDS = ['greet', 'pet', 'tag', 'tease', 'scan', 'gift', 'freeze'];   // the pokes he answers; any other is ignored
const CALM = ['idle', 'wander', 'sit', 'social', 'follow', 'windowSeat'];   // acts a neighbour may interrupt
const cx = (a) => a.rect.x + a.rect.w / 2;
const feet = (a) => a.rect.y + a.rect.h;

const social = {
  // Speak a line of `group` as a reply: never dropped by the chill talk budget, but silent with "Talks" off.
  sayS(group) { return this.say(pick(LINES[group]), false, true); },

  // Is x on platform pl clear of every other creature on his layer (none closer than its half width + 24 px)? So he
  // never stops on top of fsck while greeting Mochi, or on Mochi while running off.
  spotFree(x, pl) {
    return this.g.allActors().every((y) => y.layer !== this.s.layer || Math.abs(feet(y) - pl.y) > 30 || Math.abs(cx(y) - x) > y.rect.w / 2 + 24);
  },
  // The first of `xs` that is on pl (away from its ends and the screen edges) and clear of other creatures, or null.
  freeX(xs, pl) {
    return xs.find((x) => x > pl.x1 + 12 && x < pl.x2 - 12 && x > 40 && x < this.g.w - 40 && this.spotFree(x, pl)) ?? null;
  },

  // A moment he could start right now, as {a, kind, w} (w: its weight in choose()), or null. Called from choose(),
  // so it also notices fsck waking up (its actor's state leaves 'sleep') without any polling of its own.
  socialPick() {
    const g = this.g, s = this.s;
    if (g.mode !== 'chill' || !g.ctx.desktop.poke) return null;
    const list = g.allActors();
    const f = list.find((a) => a.role === 'repair');
    const fAwake = !!f && f.state !== 'sleep' && f.state !== 'stopped';
    // a wake-up only if it was seen asleep within the window (not on his first look after mounting, a night or a long act)
    if (fAwake && this.fsckUp === false && g.t - this.fsckSeen < WAKE_WINDOW) this.fsckWoke = g.t;
    this.fsckUp = fAwake; this.fsckSeen = g.t;
    const since = g.t - (g.socialT ?? -1e9);
    const near = (a) => a.layer === s.layer && dist(cx(a), feet(a), s.x, s.y) < REACH;
    // fsck just woke up: a wave, once per wake-up, even if a Mochi moment was a minute ago (but not right after one)
    if (fAwake && f.layer === s.layer && f.state === 'run' && g.t - this.fsckWoke < WAKE_WINDOW && this.wavedFor !== this.fsckWoke && since > 30) {
      return { a: f, kind: 'wave', w: 18 };   // about one wake-up in two gets a wave (~3 decisions in the window)
    }
    if (g.t < (g.socialAt || 0)) return null;
    const opts = [];
    const m = list.find((a) => a.role === 'pet' && a.state !== 'sleep');
    if (m && near(m)) {
      const k = weighted([{ k: 'greet', w: 3 }, { k: 'pet', w: 2 }, { k: 'tag', w: 2.5 }, { k: 'gift', w: 1 }].filter((o) => o.k !== this.lastSocial)).k;
      opts.push({ a: m, kind: k, w: 5 });
    }
    if (fAwake && f.state === 'work' && near(f)) opts.push({ a: f, kind: 'tease', w: 3 });
    return opts.length ? pick(opts) : null;
  },

  // His side of a moment. Mochi: greet, pet, tag, or a cookie, up close (he walks to 60–80 px beside it, never onto
  // it). fsck: a wave when it has just woken up, a tease while it works, from where he stands. Each pokes the other
  // creature, whose widget answers (a bubble, hearts, a hop, a tag back).
  actSocial(o) {
    const g = this.g, s = this.s, { kind } = o;
    const cur = () => g.allActors().find((y) => y.id === o.a.id) || null;
    const poke = (k, data = {}) => g.ctx.desktop.poke?.(o.a.id, { kind: k, ...data });
    // a delayed poke fires only if this act is still running and he is still in chill (not grabbed, fighting, replaced)
    const later = (ac, ms, fn) => g.after(ms, () => { if (this.act === ac && !ac.ended && g.mode === 'chill') fn(); });
    const walk = o.a.role === 'pet';
    if (walk) {
      const pl = g.platformUnderPoint(cx(o.a), feet(o.a) - 4);
      let side = Math.sign(s.x - cx(o.a)) || 1;
      const room = (sd) => (sd > 0 ? pl.x2 - cx(o.a) : cx(o.a) - pl.x1);
      if (kind === 'tag' && room(side) < 260 && room(-side) > room(side)) side = -side;   // tag: the side with room to run off
      const d = rand(60, 80);
      const x = this.freeX([side * d, -side * d, side * (d + 35), -side * (d + 35)].map((dx) => cx(o.a) + dx), pl);
      if (x == null) { g.socialAt = g.t + rand(15, 25); return this.actIdle(); }   // no room beside it (an edge, fsck there): not now, the cooldown stays unspent
      s.walkTo(x, pl);
    }
    g.socialT = g.t;
    g.socialAt = g.t + rand(100, 160);
    this.lastSocial = kind;
    if (kind === 'wave') this.wavedFor = this.fsckWoke;
    const st = { phase: walk ? 0 : 1, t0: 0 };
    this.start('social', (dt, ac) => {
      const a = cur();
      if (!a || a.state === 'sleep') return true;
      if (st.phase === 0) {                                              // walking up to Mochi
        if (ac.t > 9) return true;
        if (s.goal || !s.onGround) return false;
        if (Math.abs(cx(a) - s.x) > 150 || Math.abs(feet(a) - s.y) > 40) return true;   // it left meanwhile
        st.phase = 1;
      }
      if (st.phase === 1) {
        st.phase = 2; st.t0 = ac.t; st.ax = cx(a);
        s.faceTo(cx(a));
        if (kind === 'greet') { s.play('wave', 1.4); this.sayS('greetMochi'); later(ac, rand(350, 700), () => poke('greet')); }
        else if (kind === 'pet') { s.play('crouch', 1.2, { hold: true }); }
        else if (kind === 'tag') { s.play('punch', 0.3); this.sayS('tagMochi'); const r = poke('tag'); st.missed = !r || !!r.rejected; }   // refused (hidden, rate…): no run, no wait
        else if (kind === 'gift') { s.play('cast', 0.6); this.sayS('giftMochi'); }
        else if (kind === 'wave') { s.play('wave', 1.8); this.sayS('waveFsck'); later(ac, rand(400, 800), () => poke('greet')); }
        else { s.play('taunt', 1.4); this.sayS('teaseFsck'); later(ac, 300, () => poke('tease')); }
        return false;
      }
      const t = ac.t - st.t0;
      if (kind === 'pet') {
        if (t > 0.5 && !st.poked) { st.poked = true; poke('pet'); }
        if (t > 1.2 && !st.done) { st.done = true; if (s.action?.name === 'crouch') s.cancelAction(); s.play('cheer', 0.8); this.sayS('petMochi'); }
        return t > 3;
      }
      if (kind === 'gift' && t > 0.35 && !st.done) {
        st.done = true;
        g.ctx.particles?.burst({ emoji: '🍪', x: s.x + s.dir * 14, y: s.y - 50 * s.scale, count: 1, speed: 230, gravity: 700, life: 0.6, spread: 8, angle: s.dir > 0 ? -55 : -125, layer: s.layer });
        later(ac, 450, () => poke('gift', { item: 'cookie' }));
      }
      if (kind === 'tag') {                                              // off he runs, then waits for the tag back
        if (st.missed) return t > 1.2;                                   // the tag never reached it: nothing to wait for
        if (t > 0.35 && !st.ran) {
          st.ran = true;
          const pl = s.plat || g.floor, away = Math.sign(s.x - st.ax) || 1, d = rand(150, 230);
          // away from it (never past it: Mochi is hopping off that way), down to the floor if there's no room up here;
          // cornered, he stays and laughs; never stops on fsck or another creature (freeX)
          const xs = [away * d, away * (d - 80)].map((dx) => s.x + dx);
          let to = pl, x = this.freeX(xs, pl);
          if (x == null && pl !== g.floor) { to = g.floor; x = this.freeX(xs, to); }
          if (x != null) s.walkTo(x, to, true);
        }
        if (st.ran && !s.goal && s.onGround && !st.laughed) { st.laughed = true; st.tl = t; s.faceTo(cx(a)); s.play('laugh', 1.2); }
        if (st.laughed && !st.taunted && t - st.tl > 2.2) { st.taunted = true; s.faceTo(cx(a)); s.play('taunt', 1); if (chance(0.6)) this.sayS('tagTaunt'); }
        return t > 9;                                                    // a tag back (onActorPoke) ends it sooner
      }
      return t > (kind === 'wave' ? 2.4 : 2.2);
    }, { max: 14, end: () => { if (s.action?.name === 'crouch') s.cancelAction(); s.stop(); } });
  },

  // Their side reaching him (WS-39 `actor-poke`): a pose and a line, and for a first tag a tag back. A sleeping,
  // fighting or busy stickman (his hole, a defence, eating…) at most says something.
  onActorPoke(e, tries = 0) {
    const { kind, data, from } = e;
    const g = this.g, s = this.s;
    if (g.mode !== 'chill' || s.disabled || !KINDS.includes(kind)) return;   // a kind he doesn't answer doesn't touch his act
    if (!s.onGround && tries < 5) { g.after(400, () => this.onActorPoke(e, tries + 1)); return; }   // mid-jump: answer on landing
    const away = !s.onGround;                                            // still climbing or flying after 2 s: a line only
    const name = this.act?.name;
    if (name === 'sleep' || name === 'bedtime') return;                  // let him sleep
    const fa = from?.actor, fx = fa ? fa.rect.x + fa.rect.w / 2 : null;
    g.socialAt = Math.max(g.socialAt || 0, g.t + 45);                    // just had a moment: no new one of his own soon
    g.wake();
    if (away || g.challenge || !CALM.includes(name || 'idle')) {
      // busy (his hole, a trick, a fight challenge…): no pose, but always a line, so the other side's moment gets its answer
      if (kind === 'scan') g.after(2300, () => this.sayS('scanned'));   // after fsck's log line
      else if (BUSY_REPLY[kind]) this.sayS(BUSY_REPLY[kind]);
      return;
    }
    // a tag back while he waits for it after his own tag: "No fair!" and a laugh, the game is over
    if (kind === 'tag' && data?.back) {
      this.endAct('replaced');
      if (fx != null) s.faceTo(fx);
      s.play('hurt', 0.3);
      this.sayS('taggedBack');
      this.start('pokeReply', (dt, ac) => { if (ac.t > 0.5 && !ac.l) { ac.l = true; s.play('laugh', 1.2); } return ac.t > 2; }, { max: 4 });
      return;
    }
    this.endAct('replaced');
    if (s.action && ['sit', 'crouch', 'sleep'].includes(s.action.name)) s.cancelAction();
    s.sitting = false;
    s.stop();
    if (fx != null) s.faceTo(fx);
    let dur = 1.6;
    if (kind === 'greet') { s.play('wave', 1.3); if (!data?.back || chance(0.5)) this.sayS('greetBack'); }
    else if (kind === 'pet') { s.play('cheer', 0.9); g.ctx.particles?.burst({ x: s.head.x, y: s.head.y - 10, preset: 'hearts', count: 4, layer: s.layer }); this.sayS('petted'); }
    else if (kind === 'tease') { s.play('taunt', 1.2); this.sayS('teased'); }
    else if (kind === 'scan') { s.play('think', 2); dur = 3.6; }   // he answers once fsck's log line has closed (below)
    else if (kind === 'gift') { s.play('eat', 1.2); this.sayS('gift'); }
    else if (kind === 'freeze') {                                         // a short ice stun, his own frozen look
      s.st.frozen = clamp((Number(data?.ms) || 1500) / 1000, 0.6, 2);
      g.fx.frost?.(s.center.x, s.center.y, 10);
      this.sayS('frozenBrr');
      return;                                                             // frozen: no act until it melts
    } else if (kind === 'tag') {
      s.play('hurt', 0.3);
      this.sayS('tagged');
      dur = 1.6;
      if (fa) {                                                           // run over and tag back, once
        const pl = g.platformUnderPoint(fx, fa.rect.y + fa.rect.h - 4);
        const side = Math.sign(s.x - fx) || 1;
        const x = this.freeX([fx + side * 55, fx - side * 55], pl);
        if (x != null) { s.walkTo(x, pl, true); dur = pl.key === s.platKey ? 4 : 5; }
      }
    } else return;
    this.start('pokeReply', (dt, ac) => {
      if (kind === 'scan' && !ac.said && ac.t > 2.3) { ac.said = true; if (fx != null) s.faceTo(fx); s.play('taunt', 1); this.sayS('scanned'); }
      if (kind === 'tag' && !ac.tagged && ac.t > 0.5 && !s.goal && s.onGround) {
        ac.tagged = true;
        const a = g.allActors().find((y) => y.id === fa?.id);
        if (a && Math.abs(cx(a) - s.x) < 130 && Math.abs(feet(a) - s.y) < 40) {
          s.faceTo(cx(a));
          s.play('punch', 0.3);
          const r = g.ctx.desktop.poke?.(a.id, { kind: 'tag', back: true });
          if (r && !r.rejected) this.sayS('tagBack');                   // refused: no "Gotcha back!" for a tag that never landed
        }
      }
      return ac.t > dur;
    }, { max: 6, end: () => s.stop() });
  },
};

export function installSocial(Brain) {
  Object.assign(Brain.prototype, social);
}
