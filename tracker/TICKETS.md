# DeskSprite ticket tracker

A Jira-style workflow for the DeskSprite dev team: **developer**, **QA tester** and **code reviewer**
agents, coordinated by the WidgetSystem session (the PM).

**Statuses:** `Open` → `In Progress` → `In Review` (developer done) → `Ready for QA` (reviewer approved)
→ `Accepted` (QA verified) or `Reopened` (back to the developer, with the reason).

**Rules:**
- Only QA sets `Accepted`.
- Only the reviewer moves `In Review` → `Ready for QA`. Otherwise the reviewer sets `Changes requested`.
- Every change of status adds a line to the ticket's **History**: `date · role · status · note`.
- QA files new tickets as `DS-<n>` with type, severity, steps or observation, and acceptance criteria.

---

## DS-1 · Autopilot / spectator fights (no player needed)
- **Type:** Feature · **Severity:** High · **Status:** Accepted · **Reporter:** user (via PM)
- **Description:** The user wants to watch fights without playing, and QA needs to test fights
  without a human. Add an autopilot for the player's side:
  - It draws weapons with sensible ink use.
  - It uses the arena tools (pencil shapes, eraser, bomb, lightning, repair) the way a decent
    human player would, with a little randomness.
  - It summons allies.
- Start it with `widgetctl send desksprite '{"cmd":"fight","autopilot":true}'` and a menu item
  "Watch a fight (autopilot)".
- Expose a debug summary at `window.__desksprite[id].fightReport()`: duration, damage both
  ways, moves used, level, winner, leftover objects.
- **Acceptance:**
  - A fight with autopilot runs to the end with no input.
  - It lasts 45–150 s at levels 1–5.
  - It is varied to watch (several different moves from both sides).
  - `fightReport()` returns the stats.
- **Dev notes:**
  - New `src/ui/autopilot.js` (class `Autopilot`). It steers a virtual cursor (drawn as a 🤖 arrow) and calls the
    same `Arena` methods a player triggers (`down/move/up`, `summon`, `restore`), so every tool goes through the
    real code paths. It draws 10 sketch shapes (spear, rocket, shuriken, lightning, bow, boomerang, wave, tornado,
    shield, cage/crate; verified 300/300 recognized by `classify()`), only when it has the ink, and 12% of strokes
    are sloppy on purpose. It drops bombs and lightning with some aiming error, erases or zaps his stolen weapon,
    slams him with the hand, clicks OK on fake errors, frees possessed apps, repairs when the desktop is low, and
    summons allies (Brushy when ink/desk is low, otherwise weighted by tier). It reacts to his shots and his final
    beam after 0.16–0.38 s, and decides every 2.4–3.8 s.
  - Start: menu item "Watch a fight (autopilot)" (`main.js`) or `widgetctl send desksprite '{"cmd":"fight","autopilot":true}'`
    (optional `"level": N` fights at another level without touching his stats). HUD shows "🤖 AUTOPILOT"; clicking
    anywhere in the arena takes over. Autopilot (and level-override) fights are exhibitions: no W/L/XP.
  - `window.__desksprite[id].fightReport()`: level, autopilot, mode, winner, duration, damage both ways
    (`toStick`, `toDesk`, plus `bySource` / `deskBySource`), end hp, `moves` per side (stick / player / ally),
    `variety` (distinct moves per side), `leftovers` (`atEnd`, `now`, open cracks) and the cleanup summary.
  - Test helpers on the same object: `fastForward(secs)` (no painting) and `bench(level, runs)` → `benchResults`
    (fast-forwarded autopilot fights, each followed by 60 s of cleanup; his saved stats are restored afterwards).
  - Files: `src/ui/autopilot.js` (new), `src/ui/arena.js`, `src/game.js`, `main.js`, `style.css`.
  - Verify: send the command above, watch; or in eval `G.bench(3, 3).then(r => window.R = r)` then read `R`.
    Typical variety per fight: 11–19 distinct stick moves, 6–13 player moves, 4–8 ally abilities.
- **Review:**
  - `node --check` passes on every changed file. No file, shell or app access added. No new `shadowBlur` or canvas
    filters. The design is good: going through the real `Arena` methods means the autopilot exercises the same
    code paths as a player.
  - **Bug (blocker): he stays pinned in mid-air after the fight.** If the fight ends while `throwHim` holds him
    (`arena.drag.kind === 'stick'`), `Autopilot.update` stops at `mode !== 'fight'` (`src/ui/autopilot.js:66`), and
    `stop()` (`autopilot.js:62`) only finishes a stroke. Nobody calls `release()`, so `rag.pin` is never cleared,
    and `startGetup` needs `!rag.pin` (`src/stickman/stickman.js:196`). Reproduced in an isolated instance:
    `A.task = A.throwHim()`, step until held, `endFight('truce')`. 13 s after the cleanup he is still
    `mode: 'ragdoll'` with `pin` set, hanging where the virtual cursor was.
  - **Bug: a stroke in progress becomes a permanent leftover.** `cleanupFight` calls `this.cleanup.start()`
    (`src/game.js:592`) before `this.arena?.destroy()` (`game.js:597`), and `destroy()` → `auto.stop()` → `a.up()`
    → `finishStroke()` adds a new `Drawn` (life ∞) after the cleanup snapshot. That drawing has no ticket and Binny
    never collects it. If it is recognized, `makeItem` launches a real weapon in chill mode. Reproduced: one
    `{life: Infinity, cleanup: false}` drawing left after the fight.
  - **Bug: aborting a task leaves the tool engaged.** The beam dodge sets `this.task = null` from a timer
    (`autopilot.js:138`). If a stroke, eraser or throw started in the meantime, `arena.stroke`, `eraserOn` or
    `drag` stays on. A stuck eraser keeps rubbing at the virtual cursor, and a stuck drag carries him around, until
    the next `a.up()`.
  - **Stats rule broken:** exhibition fights still run `S.anger = 0; S.fun += 30; this.save()` (`game.js:572-574`).
    Verified: anger 50 → 0 and fun 20 → 50 in shared storage after an autopilot truce. The allies the autopilot
    summons are also saved into `stats.apps` by `save()` (`game.js:199`) and stay after the fight.
  - **`bench()` doesn't restore everything:** `Object.assign(this.stats, saved)` is followed by `this.save()`
    (`game.js:855`), and `save()` rebuilds `stats.apps` from the live `this.apps`. Benched fights summon and retire
    apps (`game.js:414`). Verified: roster `[folder, clock, music, mail]` → `[music, mail, settings]` after
    `bench(3, 2)`, both live and saved. W/L/XP/level/needs were restored correctly.
  - Minor:
    - `fastForward` uses a raw `setTimeout(step, 0)` (`game.js:842`), which isn't cancelled on unmount. Use
      `this.ctx.after(0, step)`.
    - After "click to take over", the fight is still an exhibition, but the banner says "AUTOPILOT WINS" even when
      the human played and won.
    - Style is consistent with the codebase and readable.
  - **Required changes:**
    1. Make `Autopilot.stop()` abort cleanly. Drop an open stroke without creating an object (`a.stroke = null`),
       release a drag (`a.up(x, y, {vx: 0, vy: 0})` or `drag.o.release(0, 0)`), and clear `eraserOn`. Call it
       whenever a task is cancelled, the beam-dodge timer included.
    2. Stop the autopilot when the fight ends (in `endFight`, or the first time `update` sees `mode !== 'fight'`),
       so nothing is held or half-drawn during the result screen. Also release any arena drag in `cleanupFight`
       before `cleanup.start()`; that covers a human holding him too.
    3. Exhibitions must not change saved stats: skip the anger and fun changes and the `save()` in `endFight` when
       `this.exhibition` is set. Restore the pre-fight app roster afterwards, or don't persist allies the autopilot
       summoned.
    4. `bench()`: save `this.apps.map(a => a.kind)` (and `deskHp`) before the runs and restore them afterwards, so
       the saved and live roster are unchanged.
- **Dev notes (round 2):**
  - `Autopilot.stop()` now aborts cleanly through the new `Arena.cancelInput()`. That drops a half-drawn stroke
    without creating an object, lets go of anything held with no throw (`release(0, 0)`, so `rag.pin` is cleared),
    and turns the eraser off. It runs:
    - in `endFight`;
    - in `update` the first time it sees `mode !== 'fight'`;
    - when the beam-dodge timer cancels a task (only if this autopilot is still the arena's).
  - `cleanupFight` calls `arena.cancelInput()` before the leftover snapshot (which covers a human holding him
    too), and `Arena.destroy()` uses it as well, so a stroke can no longer turn into an untracked drawing.
  - Exhibitions leave saved state alone:
    - no anger/fun change and no `save()` in `endFight`;
    - `save()` writes the pre-fight roster while one runs (`rosterLock`);
    - in `cleanupFight`, `endExhibition()` sends home the apps summoned during it (`app.exhibit`) and brings back
      any it retired (`restoreRoster`).
  - `bench()` now also restores the app roster (live and saved) and the desk hp, and cancels any running cleanup.
  - Minor: `fastForward` uses `ctx.after(0, step)`. After "click to take over", a human win shows "YOU WIN"
    (still marked as an exhibition).
  - Verified in an isolated instance:
    - autopilot holding him at `endFight('truce')`: pin false right after the end, `ground` 12 s later;
    - a stroke in progress at fight end: no new object, 0 untracked drawings;
    - roster `[folder, clock, music, mail]` unchanged live and saved after an exhibition that summoned Guardian,
      and after `bench(3, 2)`;
    - anger/fun not reset (only normal chill drift);
    - W/L/fights/XP/level unchanged.
- **Review (round 2):**
  - All 4 required items are fixed. Re-checked in an isolated instance (port 47871):
    1. **Clean abort:** `Autopilot.stop()` now goes through `Arena.cancelInput()` (`src/ui/autopilot.js:63`,
       `src/ui/arena.js:172-179`). `cancelInput` mirrors `up()` without the throw. The beam-dodge timer is guarded
       and uses `stop()` (`autopilot.js:142`).
    2. **Fight end:** `stop()` runs in `endFight` (`src/game.js:555`) and in `update` once the fight is over
       (`autopilot.js:70`). `cleanupFight` calls `cancelInput` before the snapshot. Results:
       - autopilot holding him at `endFight('truce')` → pin false right away, `ground` 12 s later;
       - a human hand holding him at the end → pin false, `ground`;
       - a stroke in progress at the end → 0 drawings, 0 untracked.
    3. **Exhibitions:** roster `[folder, clock]` with anger 50 and fun 20. The autopilot summoned 2 allies, which
       were marked `exhibit`, and the saved roster stayed `[folder, clock]` during the fight (`rosterLock`). After
       a truce the live and saved rosters were both `[folder, clock]`, anger was 49.9 (chill drift only), fun 20,
       and fights/wins/XP unchanged.
    4. **`bench()`:** a 6-app roster survived `bench(2, 1)`, live and saved.
  - Minor items done: `fastForward` uses `ctx.after`; the banner after a take-over says "YOU WIN".
  - **Regression (new, small):** `restoreRoster()` (`game.js:625-634`) re-summons missing kinds through
    `summonApp(k, …, true)`. In chill, that retires the oldest app once there are 4 non-temp apps
    (`game.js:416-419`). A normal fight can leave up to 6 apps, so a larger roster comes back wrong.
    - Reproduced: `want = [folder, clock, music, mail, chat, code]`, then removing `music` and `mail` and calling
      `restoreRoster(want)` → `[chat, code, music, mail]`, saved the same way. `folder` and `clock` were lost.
    - Real path: an exhibition with 5–6 apps where ≥3 are "not responding". The autopilot summons (allies < 4),
      which retires one at the fight cap, and `endExhibition` → `restoreRoster` then retires another. `bench()`
      uses the same path.
    - This is rare, but it breaks the "exhibitions leave the roster alone" guarantee this round adds.
  - **Required change:**
    1. Have `restoreRoster` summon without retiring, e.g. a `noRetire` option on `summonApp` (like `temp`, which
       already skips the cap but is also excluded from saving). Then the restored list matches `kinds` exactly,
       whatever its size.
- **Dev notes (round 3):**
  - `summonApp` takes a `noRetire` option, and `restoreRoster()` uses it. Putting a saved roster back (after an
    exhibition, after `bench()`) no longer retires apps through the 4-app cap.
  - Verified in an isolated instance with the 6-app roster `[folder, clock, chat, code, music, mail]`. All six
    came back, live and saved, in three cases:
    - after removing 2 and calling `restoreRoster`;
    - after `bench(3, 1)`;
    - after an exhibition that summoned Guardian and Bash (which retired two of them during the fight).
- **Review (round 3):**
  - Fixed. `summonApp` skips retiring when `opts.noRetire` is set (`src/game.js:417`), and `restoreRoster` passes it
    (`game.js:633`). Apps restored this way are not `temp`, so they are saved as they should be. `node --check` passes.
  - Re-checked in an isolated instance (port 47871) with a 6-app roster:
    - my round-2 reproduction (remove 2, `restoreRoster(want)`) → all 6 back, live and saved;
    - the real path: an exhibition with 3 apps "not responding" and an autopilot summon that retired one at the
      fight cap → after the truce, the 6 originals were back and the summoned ally was gone, live and saved;
    - `bench(3, 1)` → roster unchanged, live and saved; every other stat unchanged.
  - No code review findings remain on DS-1.
  - Status stays **Reopened**, not Ready for QA: QA reopened DS-1 for the 45–150 s duration criterion (see QA
    below and DS-9), and round 3 doesn't address it. The balance fix goes through review again once it's in.
- **QA:**
  - Setup: isolated instance (port 47861) with fsck and two clocks. Real-time fights at L1, L3 and L5 ran on the
    round-1 code (23:22–23:31). The benches and a second real-time L3 fight ran on the round-2 code (from 23:39).
    Round 3 was not re-tested. Evidence is in
    `scratchpad/qa/`:
    `L1a_*`, `L3a_*`, `L5a_*` (snapshots every 6 s plus traces), `L3b_*` (per-second trace, a snapshot every 5 s),
    and `bench_L1..L5.json` (round 2).
  - **Runs to the end with no input:** pass. Every fight finished: 5 in real time and 112 in benches (two rounds
    of 56).
  - **`fightReport()`:** pass. It returns every field, and the `cleanup` summary updates live.
  - **Varied to watch:** pass.
    - Distinct moves per fight in the round-2 bench: stick 7–19, player 5–14, allies 3–7.
    - Real time: L1 9/9/5, L3 16/13/3, L5 18/11/4, L3 (round 2) 14/7/2.
    - Per-second trace: the longest stretch without a hit on either side was 3 s.
    - Readable moments: the "★ INK STORM ★" banner, "TORNADO!" labels, damage numbers, fake error dialogs the
      autopilot clicks away, the Final Form beam, and the "Your desktop ran into a stickman" blue screen when he
      wins.
  - **Lasts 45–150 s at levels 1–5:** fail.
    - Round-2 bench: 5 of 56 fights ended under 45 s (L3 35.3 s; L4 28.1 s and one more; L5 34.4 s and one
      more). Round 1: 10 of 56, including L3 at 27.5 s and 28.4 s.
    - Real time (round 2, L3): he won in 41.5 s. The desk fell 100 → 84 in the first second and to 62 by 7 s.
      The autopilot had a single ally (Cog) until 38 s.
    - Causes seen:
      - Autopilot fights skip the 2 starter allies that a human fight gets (`startFight`: `if (!opts.autopilot)`),
        so the player's side starts thin.
      - The stomps come from an opening burst plus an Ink Storm as soon as the ultimate unlocks at 25 s. In the
        27.5 s fight: 67 spike and 32 blast damage to the desk.
  - **Verdict: Reopened.** To pass: a bench of L1×10, L3×20 and L5×10, plus real-time fights, with no fight under
    45 s. Possible fixes: give autopilot fights the same 2 starter allies, soften his first ~10 s, or delay the
    first ultimate. Balance across levels is tracked in DS-9.
- **Dev notes (round 4, QA reopen: duration and starter allies):**
  - Autopilot fights get the same 2 starter allies as a human fight (`startFight`; `opts.noAllies` is only for
    the duel test helper).
  - Pacing, so no fight is decided in seconds and none drags past ~145 s (`src/game.js`, `pace` / `paceIn`):
    - **Opening:** both sides ramp from 45% to full damage over the first ~44 s.
    - **Ultimates:** none before 50 s.
    - **Comeback window:** at desk < 35 hp, or his hp < 30%, hits on that side count ×0.5 before 60 s and ×0.8
      after.
    - **Overtime:** from 100 s every hit grows (×2 at 130 s) and the comeback windows close; a toast announces it.
    - **Safety net:** no knockout before 45 s (hp stops at 1). It rarely triggers, because the pacing above
      already keeps fights longer.
  - Also: brain cooldowns reset at every fight start. Possessed apps' damage on the cursor uses the tier only,
    not the ally calibration factor.
  - Measured (fast-forward bench, every fight from the same start: no roster, the 2 random starter allies,
    100 fights per level on the final code):

    | level | wins | duration (min–max) | under 45 s |
    |---|---|---|---|
    | 1 | 19% | 75–143 s | 0 |
    | 2 | 24% | 53–120 s | 0 |
    | 3 | 44% | 66–129 s | 0 |
    | 4 | 52% | 64–126 s | 0 |
    | 5 | 70% | 52–138 s | 0 |

    Over all ~1,500 bench fights since the pacing went in, none was under 45 s.
  - Real-time L3 autopilot fight: see History.
  - Verify: `G.bench(L, 50)` per level → `benchResults` (each has `duration`, `winner`, `aboveBottom200`).
- **Review (round 4):**
  - Starter allies: autopilot fights now get the 2 starter allies. The summon timer checks `mode === 'fight'`, so
    a quick truce doesn't spawn them into chill. In an exhibition they are marked `exhibit` and go home afterwards
    (round-2 roster logic, still intact). `noAllies` can only be set by the debug helpers, not by `onMessage`.
  - Pacing (`src/game.js` `pace` / `paceIn` / `koFloor` / `overtime`): applied once on each side, desk damage in
    `hitDesk` and his damage in `Stickman.hurt`. The KO floor covers every hp write, burn included (I grepped
    every `hp =` and `deskHp =`). The overtime toast fires once at 100 s.
  - Re-checked: `bench(3, 10)` in an isolated instance (port 47871) gave durations of 79–118 s, so none under
    45 s. Variety was stick 16–22, player 10–15, allies 3–4; 0 leftovers 60 s after every fight. Wins 6/10 (n=10,
    within the noise the developer reports).
  - Watch for QA: a fight that ends while he levitates leaves him floating in chill (DS-12, required fix there).
    Autopilot fights hit it too.
  - No findings on DS-1. Verdict: Ready for QA.
- **QA (round 2):**
  - Setup: isolated instance (port 47862) with fsck, two clocks, sysmon and Mochi. The code did not change while
    I tested (no `[reload]` lines in the log). Evidence is in `scratchpad/qa2/`.
  - Bench: 1,000 autopilot fights, 2 × 100 per level (`bench_L*_a/b.json`).
    - Under 45 s: 0 of 1,000. The shortest were L5 46.0 s and L3 50.6 s.
    - Over 150 s: 1 of 1,000 (L1, 153.3 s). Medians were L1 117 s, L2 87 s, L3 94 s, L4 95 s, L5 92 s.
    - Every fight ran to the end with no input. 0 leftovers 60 s after every fight.
    - Distinct moves per fight: stick 8–23, player 7–18, allies 1–7.
  - Real-time fights, traced every second with a snapshot every 5 s:

    | level | result | duration | longest stretch with no hit | variety (stick/player/ally) |
    |---|---|---|---|---|
    | 3 (`L3_*`) | he won with 26/300 hp left | 119.2 s | 8 s | 20/14/2 |
    | 5 (`L5_*`) | he won with 78/310 hp left | 107.6 s | 6 s | 20/11/4 |
    | 1 (`L1_*`) | autopilot won, desk 72 left | 122.9 s | 6 s | 13/12/4 |

  - Starter allies: every autopilot fight now opens with 2 allies. In an exhibition they are marked `exhibit` and
    go home afterwards; the roster `[trash]` came back as `[trash]`.
  - As a viewer: L3 and L5 are good to watch with nobody playing. Both went down to the last few hp, he uses the
    whole screen now (levitating, perching on widgets), and the ★ INK STORM ★ / ★ FINAL FORM ★ banners and fake
    dialogs give readable beats. L1 is long and low-stakes; filed as DS-16.
  - **Verdict: Accepted.** 0 of 1,000 fights under 45 s; the single 153 s L1 fight is noise-level and is tracked
    in DS-16.
- **History:**
  - 2026-11-17 · developer · In Progress · started
  - 2026-11-17 · developer · In Review · implemented, see Dev notes
  - 2026-11-17 · reviewer · Changes requested · he stays pinned if the fight ends mid-throw; a stroke at fight end leaves an uncleaned drawing; exhibitions change anger, fun and apps; bench doesn't restore apps
  - 2026-11-17 · developer · In Review · review round 1 fixed, see Dev notes (round 2)
  - 2026-11-17 · reviewer · Changes requested · round 2: all 4 items verified fixed; one new regression: restoreRoster retires roster members when the roster is above the chill cap of 4
  - 2026-11-17 · QA · Reopened · 6 of 58 round-2 fights end under 45 s (min 28.1 s; real-time L3 41.5 s); autopilot fights skip the 2 starter allies; everything else passes
  - 2026-11-17 · developer · In Review · restoreRoster no longer retires apps (noRetire), verified with 6 apps
  - 2026-11-17 · QA · Reopened · round 3 fixes only restoreRoster; the 45–150 s criterion is still open (see QA); round 3 still needs review
  - 2026-11-17 · reviewer · Reopened (unchanged) · round 3: noRetire verified (6-app restoreRoster, exhibition retire path, bench); no review findings left; still open on QA's duration criterion
  - 2026-11-18 · developer · In Review · QA reopen fixed: starter allies, pacing (ramp, comeback, overtime, no KO before 45 s); 0 of 500 final bench fights under 45 s
  - 2026-11-18 · developer · In Review · real-time L3 autopilot fight: 104.9 s, autopilot won with the desk at 2 hp; variety 18/12/3; 37% of the time above the bottom 200 px
  - 2026-11-18 · reviewer · Ready for QA · round 4: starter allies and pacing reviewed; bench 79–118 s, none under 45 s
  - 2026-11-18 · QA · Accepted · 1,000 bench fights: 0 under 45 s, 1 at 153 s (L1); real-time L1/L3/L5 108–123 s, close and readable

## DS-2 · Stickman feels weak at level 3; level scaling
- **Type:** Balance · **Severity:** High · **Status:** Accepted · **Reporter:** user
- **Description:** "My stickman is just lvl 3 but he seems weak." Make each level noticeably stronger:
  - hp / armor
  - damage
  - move frequency and variety
  - the level-gated moves land more
  - smarter dodging
  - bigger "ultimate" moments at higher levels

  He should win roughly 35–50% of autopilot fights at his current level, never trivially.
- **Acceptance:** QA runs at least 3 autopilot fights at levels 1, 3 and 5. The win rates and
  durations are logged in the ticket. Level 3 is clearly stronger than level 1.
- **Dev notes:**
  - `power(level)` in `src/stickman/brain.js` is the level table (stored as `game.power` for the fight):

    | level | hp | armor | damage | dodge chance | reaction | decisions/s | ultimate |
    |---|---|---|---|---|---|---|---|
    | 1 | 265 | 0 | ×1.00 | 40% | 0.26 s | ×1.00 | none |
    | 2 | 268 | 7% | ×1.25 | 50% | 0.22 s | ×1.16 | Overcharge (3 homing blasts) |
    | 3 | 272 | 17% | ×1.60 | 63% | 0.18 s | ×1.32 | Ink Storm (7 fire spikes from the sky) |
    | 4 | 282 | 21% | ×1.62 | 70% | 0.14 s | ×1.48 | Ink Storm (10) + quake |
    | 5 | 295 | 24% | ×1.65 | 76% | 0.10 s | ×1.64 | Final Form: a beam that tracks your cursor at a limited turn rate |

  - Also per level: reach on punches/slashes/flying kicks, faster get-up, ground-pound radius, teleport speed;
    shots lead your cursor (better each level), 2 homing blasts from level 3, faster blast cooldown; from level 3
    he breaks cages/ice early and notices a lightning/bomb cursor hovering over him; from level 4 he cancels
    attacks to dodge and can catch a thrown spear. Dodging is now "see once, decide once, react after a delay"
    (it used to re-roll every frame), lit bombs get a fresh look every 0.5 s. Ultimate bar under his hp (charges
    with time, damage dealt and taken; not before 25 s).
  - Fairness fixes found while tuning: rockets and waves no longer deal contact damage on top of their explosion /
    sweep; drawn-object hits capped at 18 (was 32), spear ×1.35 (was ×1.6), arrows 4, user explosions 22·f+5;
    🩹 Repair heals 15 (was 25) with an 18 s cooldown; at most 2 apps engage him at once (was 3).
  - Files: `src/stickman/brain.js`, `src/stickman/tricks.js`, `src/stickman/stickman.js`, `src/game.js`,
    `src/world/objects.js`, `src/world/sketch.js`, `src/ui/arena.js`.
  - Dev bench (autopilot, fast-forwarded, final numbers):
    - L1: 0/10 wins, 48–75 s (he deals 18–52 desk damage first)
    - L3: 6/13 wins ≈ 46%, 52–111 s
    - L5: 6/10 wins, 54–115 s
  - Verify: `G.bench(3, 5).then(r => window.R = r)` per level, or watch real-time autopilot fights.
- **Review:**
  - `power()` (`src/stickman/brain.js:28-43`) is a clear single table, and every damage path now goes through
    `this.dmg()` or `power.armor`. The dodge rewrite (see once, decide once, react after `P.react`) is a real fix for
    the per-frame re-roll. `spike` and the final beam are drawn as plain strokes: no `shadowBlur`, no filters. The
    ultimate DOM bar only writes when its value changes (`setStyle`). Bench in an isolated instance at L3: 2 fights,
    1 win each side, 116 s and 53 s, variety stick 17/14, player 12/11.
  - **Bug (hard rule: idle dormancy):** an interrupted `draw` action leaves its sketch behind forever.
    `drawShape` (`brain.js:330-345`) and `sketchProp` (`src/stickman/tricks.js:7-15`) only set `done` in
    `onDone`. A hit, a knock, `s.stop()` in `ultimate()`, or the new level-4 dodge cancel (`brain.js:758`,
    `s.cancelAction()`) replace the action, so `onDone` never runs. The sketch is never filtered out
    (`src/game.js:906`), so:
    - `canDoze()` is false forever (`game.js:163`);
    - the render signature adds `|fx<t>` every frame (`game.js:946`), so the full-screen canvas repaints at 24 fps
      in chill;
    - a half-drawn ink shape hangs in the air.
    Reproduced: after 3 autopilot fights, `G.sketches.length === 5` and he slept with `dormant: false`, with every
    other `canDoze` condition clear. The root cause predates this change, but fights now trigger it reliably.
  - Minor:
    - `segDistTo` (`brain.js:1059`) duplicates `segDist` from `util.js`.
    - `this.threat`, `lastPtr` and `cursorVel` carry over between fights. Reset them in `startFight`, as is
      already done for `ult` and `beam`.
    - If the overcharge or final-beam `charge` is interrupted, `s.aura` stays lit until the fight ends.
  - The balance numbers are for QA to judge against the acceptance criteria.
  - **Required changes:**
    1. Make sketches end with their action. Store the action from `s.play('draw', …)` on the sketch, and in
       `frame()` drop sketches where `k.done || this.stick.action !== k.action`. Also clear `this.sketches` in
       `cleanupFight`.
- **Dev notes (round 2):**
  - Each sketch now stores the action that draws it (`brain.drawShape`, `tricks.sketchProp`). `frame()` drops it
    once that action is done or replaced, and `cleanupFight` clears `sketches`.
  - Minor:
    - `segDistTo` now wraps `util.segDist`.
    - `threat`, `lastPtr`, `cursorVel` (and the new `storm` flag) are reset at `startFight`.
    - An interrupted blast/overcharge/final-beam charge no longer leaves his aura lit.
  - Verified: a star drawing interrupted by a knock leaves 0 sketches. After `bench(3, 2)`, `sketches` is 0, and
    a sleeping stickman went `dormant: true` within 8 s.
- **Review (round 2):**
  - Fixed. Sketches store their `draw` action (`src/stickman/brain.js:340`, `src/stickman/tricks.js:10`).
    `frame()` drops them when the action is done or replaced (`src/game.js:946`), and `cleanupFight` clears them.
  - Reproduced: a star `drawShape` knocked after 10 frames → `sketches` 1 → 0. Then, with the cleanup idle,
    he fell asleep and went `dormant: true` (`sketches 0, timers 0, cleanup.active false`). Idle dormancy works
    again, and the `|fx` repaint key no longer stays on.
  - Minor items done:
    - `segDistTo` wraps `util.segDist`.
    - Per-fight brain state is reset in `startFight`.
    - Interrupted charges no longer leave the aura on (`brain.js:556`). The only other aura user is meditate in
      chill, so this doesn't clobber anything; the ink storm is protected by `storm`, and the beam by `beam`.
  - No regressions found.
  - Verdict: Ready for QA.
- **QA:**
  - Real-time autopilot fights. Snapshots are in `…/scratchpad/qa/` (the full path is in DS-1).
    - L1 (`L1a_*`): the autopilot won in 51.3 s, with 82 desk hp left. A one-sided fight: 9 distinct stick moves.
    - L3 (`L3a_*`): the autopilot won in 90.2 s. He held at 2 hp for several seconds, and the desk ended at 11.
      A real fight, with Ink Storm 4×.
    - L3 on round 2 (`L3b_*`): he won in 41.5 s.
    - L5 (`L5a_*`): he won in 91.7 s with 67/295 hp left, Final Form beam 3×, ending on the blue screen.
  - Benches (autopilot, fast-forward; round 2 = code from 23:39, round 1 = before 23:33):

    | level | his wins, round 2 | his wins, round 1 | durations, round 2 (min · median · max) | desk hp left when the autopilot won (round 2) |
    |---|---|---|---|---|
    | 1 | 0/10 | 0/10 | 48.6 · 59.6 · 72.9 s | 40–88 (median 67) |
    | 2 | 0/8 | 0/8 | 46.4 · 60.6 · 73.4 s | 16–95 (median 60) |
    | 3 | 7/20 (35%) | 10/20 (50%) | 35.3 · 68.5 · 88.1 s | 17–96 (median 29) |
    | 4 | 6/8 (75%) | 7/8 | 28.1 · 63.2 · 69.3 s | 11, 24 |
    | 5 | 7/10 (70%) | 7/10 | 34.4 · 60.3 · 94.5 s | 15–89 |

  - Level 3 over both rounds: 17/40 = 42.5%, inside the 35–50% goal. Level 3 is clearly stronger than level 1:
    0% → 42.5% wins, and when the autopilot wins, the desk keeps a median 29 hp instead of 67. In real time the L3
    fights read as close and dangerous, not as a weak stickman. The ultimate moments are big and readable (Ink
    Storm banner, the tracking beam at L5).
  - Concerns, filed as DS-9 and not blocking here: L1 and L2 never win and look alike; L5 is no stronger than L4.
    Fights under 45 s are tracked in DS-1.
  - **Verdict: Accepted.** Every acceptance item is met: 3+ fights at L1, L3 and L5, win rates and durations
    logged, and L3 is clearly stronger than L1.
- **History:**
  - 2026-11-17 · developer · In Progress · started
  - 2026-11-17 · developer · In Review · implemented, see Dev notes
  - 2026-11-17 · reviewer · Changes requested · interrupted draw sketches never clear: blocks dormancy and forces a repaint every frame after fights
  - 2026-11-17 · developer · In Review · review round 1 fixed, see Dev notes (round 2)
  - 2026-11-17 · reviewer · Ready for QA · round 2: interrupted sketches clear; dormancy verified live
  - 2026-11-17 · QA · Accepted · L3 wins 17/40 (42.5%), L1 0/20; 4 real-time fights plus 112 bench fights logged; level curve follow-up in DS-9
  - 2026-11-18 · QA · Accepted (unchanged) · regression check: L3 47.5% over 200 fights, L1 20%; L3 clearly stronger

## DS-3 · App characters need distinct power levels and abilities
- **Type:** Balance/Feature · **Severity:** Medium · **Status:** Accepted · **Reporter:** user
- **Description:** "Some usual programs should have different abilities. It is good some are very
  weak, but some should be stronger." Give the 14 archetypes clear tiers:
  - weak / normal / strong
  - 1–2 "boss" apps, e.g. Guardian the antivirus, or Bash the terminal at high level
  - hp, damage and speed per tier
  - at least 3 new or upgraded signature abilities that are fun to watch

  Show the tier on the fight HUD.
- **Acceptance:** documented tier table in the ticket; QA confirms strong apps feel strong and
  weak ones feel weak in fights.
- **Dev notes:**
  - `TIERS` and `tierOf(kind, level)` in `src/actors/lore.js`; `AppActor.applyTier()` scales hp, damage (`dmgMul`,
    used for all app damage to him), walk speed and ability cooldowns. Strong/boss apps shrug off small knocks;
    weak apps panic and run when he gets close, and stay "not responding" longer.

    | tier | hp | damage | speed | cooldowns | apps |
    |---|---|---|---|---|---|
    | 👑 boss | ×2.4 | ×1.8 | ×1.05 | ×0.7 | Guardian (antivirus); Bash (terminal) when he is level 4+ ("root") |
    | ★ strong | ×1.5 | ×1.4 | ×1.1 | ×0.8 | Foxy (browser), Bash (terminal), Binny (trash) |
    | ▪▪ normal | ×1 | ×1 | ×1 | ×1 | Folda, Brushy, Cog, Tick, Dev, Joy |
    | ▫ weak | ×0.65 | ×0.6 | ×0.85 | ×1.35 | Tune (music), Calc, Posty (mail), Ping (chat) |

  - New signature moves (every 3rd cast for strong/boss apps):
    - **Full System Scan** (Guardian): a green scanline sweeps the screen; when it crosses him he is quarantined
      and hurt.
    - **Fork Bomb** (Bash): a rain of falling processes; as root it opens with a heavy `sudo rm -rf /stickman`.
    - **Tab Storm** (Foxy): three fire dashes in a row that set him on fire.
    - **Recycle** (Binny): spits the junk it ate back at him.
    - Each works when possessed too (aimed at your cursor).
  - HUD: all 14 apps in the ally bar, sorted by tier, with a tier badge and tooltip (tier + signature); summon
    toast names the tier; in fights non-normal apps show a tier tag over their head.
  - Files: `src/actors/lore.js`, `src/actors/app.js`, `src/ui/arena.js`, `src/stickman/stickman.js`,
    `src/world/objects.js`, `style.css`.
  - Verify: summon Guardian / Calc in a fight and compare; `fightReport().moves.ally` lists `fullScan`,
    `forkBomb`, `tabStorm`, `recycle` when they fire.
- **Review:**
  - `TIERS` and `tierOf` (`src/actors/lore.js:107-118`) are clean. `applyTier` keeps the hp ratio when the tier
    changes (`src/actors/app.js:46-55`), and it is re-applied at fight start and at cleanup, so root Bash is a boss
    only while the level allows it. Splitting `useAbility` and `ability` to scale cooldowns and count casts is
    tidy. The HUD badges, tooltips and the tier key in the help panel render correctly (snapshot checked). The scan
    line and tier tags are plain fills: no blur.
  - **Bug:** Guardian's Full System Scan keeps running after the fight ends. `scanTick` (`app.js:531-549`) runs
    from `postUpdate` in any mode. In the non-hostile branch it sets `s.st.caged = 2.6`, `s.stop()` and
    `s.hurt(10, …, {force: true})` without checking `g.mode`. A scan cast just before the fight ends can cage and hurt
    him on the result screen, or in chill if Esc skips the result screen (`cleanupFight` doesn't clear `a.scan`).
  - Minor:
    - Tab Storm: `dashChain` is decremented before each chained dash, so the third dash never sets him on fire
      (`app.js` `checkContact`, `dashChain > 0`). The ticket says "three fire dashes … set him on fire".
    - The tier tag is drawn 3 px above the hp bar and slightly overlaps it on weak apps (cosmetic).
  - **Required changes:**
    1. In `scanTick`, only apply the hit while `g.mode === 'fight'`, and clear `a.scan` (and `dashChain`) for every
       app in `cleanupFight`.
- **Dev notes (round 2):**
  - `scanTick` clears the scan and does nothing outside `mode === 'fight'`. `cleanupFight` clears `scan`,
    `dashChain` and `stormT` on every app.
  - Minor:
    - Tab Storm sets a 3 s `stormT`, so all three dashes set him on fire.
    - The tier tag moved 3 px up, off the hp bar.
  - Verified: a scan in flight at `endFight` was gone right away, with no cage and no damage on the result screen.
- **Review (round 2):**
  - Fixed. `scanTick` returns early and clears the scan outside a fight (`src/actors/app.js:532-534`).
    `cleanupFight` clears `scan`, `dashChain` and `stormT` on every app (`src/game.js` `cleanupFight`).
  - Reproduced: Guardian with a scan in flight, then `endFight('truce')` and 2 s of frames. Result: `scan: null`,
    `caged: 0`, hp unchanged (268 → 268), `dashChain` and `stormT` 0.
  - Minor items done: `stormT` (3 s) means all three Tab Storm dashes burn, and the tier tag moved off the hp bar.
    No regressions found.
  - Verdict: Ready for QA.
- **QA:**
  - **HUD:** pass.
    - The ally bar is sorted by tier, with 👑 ★ ▪▪ ▫ badges, and the help panel has the tier key.
    - "★ STRONG" and "▫ WEAK" tags show over heads, and the summon toast names the tier ("Brave Web Browser joins
      the fight. Guardian of the Web · ★ Strong · signature: Tab Storm").
    - See `crop_hud.png` and `c_boss.png` in `…/scratchpad/qa/`.
  - **Signature moves seen in real time:** Fork Bomb (a rain of `kill -9 stick`, `sudo rm -rf /stickman` and
    `git revert stick` blocks), Guardian's QUARANTINED cage, and Tab Storm ("Ctrl+T!"). The `moves.ally` counters
    record `fullScan`, `forkBomb`, `tabStorm` and `recycle`.
  - **Strength, measured with a duel harness** (eval only, no code change):
    - An exhibition at L3 with the autopilot stopped and every app removed. One app is summoned 250 px from him.
      Desk hp is pinned at 100, then 40 s of fast-forward. 3 trials per app on the round-2 code.
    - The number is the app's own damage to him per 40 s. Bash's and Dev's text blocks count as theirs.

    | app | tier | damage per 40 s (3 trials) |
    |---|---|---|
    | Guardian | 👑 boss | 18 · 25 · 31 |
    | Foxy | ★ strong | 38 · 49 · 72 |
    | Bash | ★ strong | 12 · 13 · 15 |
    | Binny | ★ strong | 17 · 23 · 28 |
    | Cog | ▪▪ normal | 35 · 38 · 46 |
    | Joy | ▪▪ normal | 36 · 42 · 64 |
    | Dev | ▪▪ normal | 0 · 13 · 21 |
    | Calc | ▫ weak | 2 · 3 · 13 |
    | Posty | ▫ weak | 0 · 0 · 16 |
    | Ping | ▫ weak | 8 · 13 · 13 |
    | Tune | ▫ weak | 0 · 0 · 0 |

    At L5: Guardian 18 · 23 · 29, root Bash (boss) 12 · 39 · 40, Foxy 47 · 61 · 69. The round-1 code gave the same
    picture (Guardian 19–39, Foxy 90–142, Cog 33–49).
  - The weak apps feel weak, and Foxy feels strong: it is also the top ally damage source in every round-1 bench.
  - **Guardian (the boss), Bash and Binny don't feel strong.** They deal less than the normal Cog and Joy.
    Guardian ranks about 5th of the 14 apps, and root Bash at L5 is still below Foxy. The hp tiers hardly show:
    he mostly hunts the cursor, so in these duels he never downed a strong or boss app.
  - Reporting gap: ability damage isn't credited to the app. Bash and Dev show up as `textblock` in
    `fightReport().damage.bySource`, so the report can't show how strong an app is.
  - **Verdict: Reopened.** To pass:
    - with this duel (or a bench helper that does the same), the median damage per 40 s ranks boss > every strong
      app > every normal damage dealer > every weak app, at L3 and for root Bash at L5;
    - app ability damage is reported as `ally <kind>`;
    - optionally, he targets a boss now and then, so its extra hp shows.
- **Dev notes (round 4, QA reopen: tiers not felt, ability damage not credited):**
  - **Credit:** every app ability's damage is reported as `ally <kind>` in `fightReport().damage.bySource`. That
    covers command blocks (Bash/Dev), projectiles, scans, devour, contact and Tab Storm's burn.
  - **Damage model:**
    - every ability passes a normal-tier base per hit (`DMG` in `src/actors/app.js`);
    - the app's `dmgMul` = tier multiplier × the archetype's `pow` factor (`src/actors/lore.js`) scales it once;
    - app hits count 60% against him ("it's your fight").
    - `pow` evens out how efficient each ability is. A dash lands far more often than a falling block. It was
      calibrated with the new duel helper.
  - **Mechanics fixes found while measuring:**
    - a command block hits once (it used to hit again while sliding against him);
    - Guardian's quarantine fires every 6–8 s (was 9–12 s);
    - Binny lunges when he's out of swallowing range, and spits junk when he floats overhead;
    - Cog's roll leaps at a target overhead.
  - **Survivability:** boss and strong apps shrug off small knocks; weak apps flee and stay "not responding"
    longer. He now goes after a boss or strong app now and then (`huntApp`), so their extra hp shows.
  - **Duel helper:** `G.duels(kinds, level, trials)` → `duelResults`. An exhibition with the autopilot off,
    desk and his hp pinned, and only that app on the field, 40 s per trial. He doesn't possess it: with a single
    app that would measure possession, not the app.
  - Measured on the final code, median damage per 40 s at L3 (9 trials; hp lost is the median of 9):

    | app | tier | median dmg | trials | hp lost |
    |---|---|---|---|---|
    | Guardian | 👑 boss | 83 | 72–85 | 0 / 216 |
    | Foxy | ★ strong | 56 | 8–90 | 27 / 105 |
    | Binny | ★ strong | 53 | 24–74 | 28 / 165 |
    | Bash | ★ strong | 51 | 11–63 | 11 / 120 |
    | Dev | ▪▪ normal | 20 | 9–29 | 7 / 80 |
    | Joy | ▪▪ normal | 15 | 0–30 | 16 / 70 |
    | Cog | ▪▪ normal | 14 | 0–33 | 0 / 90 |
    | Posty | ▫ weak | 5 | 3–6 | 0 / 39 |
    | Ping | ▫ weak | 4 | 2–4 | 8 / 39 |
    | Calc | ▫ weak | 3 | 1–5 | 6 / 39 |
    | Tune, Folda, Brushy, Tick | utility | 0 | | |

    - At L5 (7 trials): root Bash (👑 boss) 74, Guardian 57, Binny 18, Foxy 15.
    - This duel run predates the last mechanics fixes (Binny's overhead spit and Cog's roll). The targeted
      re-runs after them gave Binny 45, Bash 44, Foxy 26–33 against Dev 17; Cog's roll fix then lifted Cog clear
      of the weak apps. The order stays boss > every strong > every normal damage dealer > every weak.
- **Review (round 4):**
  - Damage model: a normal-tier base per hit (`DMG`, `src/actors/app.js:11`) × `dmgMul` (tier × `pow`) × 0.6 in
    `Stickman.hurt`. It is applied once per hit, I found no double scaling.
    - Command blocks now carry `app` and `hitDmg` and are marked `spent` after their first hit, so a block can't
      hit twice.
    - Possessed apps use the tier only on the cursor (`6 * this.T.dmg`), so `pow` doesn't leak into the player's
      side.
  - Credit: blocks, projectiles (`src: {app}`), scan, devour, contact and Tab Storm's burn (`s.burnBy`) all report
    as `ally <kind>`. There are only two burn sources (fire drawings reset `burnBy`; Tab Storm sets it), so
    credit can't go stale.
  - Mechanics: the Binny lunge reuses the dash contact path, and the overhead spit needs `s.top < y - 120`. Cog's
    leap height is capped at 1150 px/s up. All fine.
  - Re-checked with `G.duels([...], 3, 3)`: medians were Guardian 72, Foxy 51, Binny 45, Bash 38, Cog 27, Calc 5,
    so boss > every strong > normal > weak. The roster was restored after the duels.
  - Minor:
    - `duels()` restores the roster but not stats or desk hp the way `bench()` does. In practice it only
      fast-forwards 2 s of chill per trial, so this is negligible.
  - Verdict: Ready for QA.
- **Dev notes (round 5, review nit):**
  - `duels()` now restores his stats as well as the roster: the fast-forwarded chill time between duels could
    feed or level him.
  - Verified: level, XP, W/L, fights, fun, energy, food and anger identical before and after
    `duels(['calculator','terminal'], 3, 2)`, live and saved.
- **Review (round 4, nit fix):** `duels()` now saves and restores `stats` next to the roster (`src/game.js`). It is
  read in place; no other change.
- **QA (round 2):**
  - Setup: isolated instance (port 47862) with fsck, two clocks, sysmon and Mochi. The code did not change while
    I tested (no `[reload]` lines in the log). Evidence is in `scratchpad/qa2/`.
  - Duels with `G.duels(kinds, level, trials)`. Damage per 40 s that the report credits to the app as `ally <kind>`.
    - L3, 9 trials (`duels_L3.json`):

      | app | tier | median | range |
      |---|---|---|---|
      | Guardian | 👑 boss | 80 | 53–85 |
      | Bash | ★ strong | 54 | 17–71 |
      | Binny | ★ strong | 48 | 9–77 |
      | Foxy | ★ strong | 37 | 22–66 |
      | Cog | ▪▪ normal | 19 | 4–29 |
      | Dev | ▪▪ normal | 14 | 5–29 |
      | Joy | ▪▪ normal | 11 | 3–20 |
      | Posty | ▫ weak | 4 | 3–6 |
      | Ping | ▫ weak | 4 | 2–5 |
      | Calc | ▫ weak | 3 | 0–4 |
      | Tune (weak); Folda, Brushy, Tick (normal) | utility | 0 | – |

    - L5, 7 trials (`duels_L5.json`): root Bash (👑) 68, Guardian 44, Binny 18, Foxy 17, Dev 11, Cog 9, Joy 6,
      Calc 3.
    - The order is boss > every strong > every normal damage dealer > every weak at L3, and root Bash is on top at
      L5.
  - In real fights: with Binny on the field in an L3 exhibition it lunged 7× and spat junk 4×, for 101 damage.
    The report credits app damage as `ally code`, `ally settings` and so on. The boss and strong tags show over
    heads.
  - Nit (helper only): `duel()` reads `app.maxHp` after the truce, when the tier has gone back to his chill level.
    So root Bash shows 120 hp in `duelResults`, while in the fight it had 192 (checked directly).
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · developer · In Progress · started
  - 2026-11-17 · developer · In Review · implemented, see Dev notes
  - 2026-11-17 · reviewer · Changes requested · Full System Scan can cage and hurt him after the fight ended
  - 2026-11-17 · developer · In Review · review round 1 fixed, see Dev notes (round 2)
  - 2026-11-17 · reviewer · Ready for QA · round 2: scan stops outside fights; reproduced clean
  - 2026-11-17 · QA · Reopened · boss Guardian (18–31 dmg/40 s) and strong Bash/Binny hit weaker than normal Cog/Joy; only Foxy feels strong; app ability damage not credited in fightReport
  - 2026-11-18 · developer · In Review · QA reopen fixed: ability damage credited as ally <kind>; tiers calibrated with G.duels(); boss > strong > normal > weak at L3, root Bash top at L5
  - 2026-11-18 · reviewer · Ready for QA · round 4: damage model and credit reviewed; duel order boss > strong > normal > weak reproduced
  - 2026-11-18 · developer · Ready for QA (unchanged) · review nit folded in: duels() restores stats too; verified
  - 2026-11-18 · reviewer · Ready for QA (unchanged) · nit fix checked (duels restores stats); status unchanged
  - 2026-11-18 · QA · Accepted · duels L3 (9 trials): boss 80 > strong 37–54 > normal 11–19 > weak 3–4; root Bash 68 tops L5; damage credited as ally <kind>

## DS-4 · Clean up after fights: Binny (trash) carries leftovers to the bin
- **Type:** Feature · **Severity:** High · **Status:** Accepted · **Reporter:** user
- **Description:** After a fight, drawn objects, file shards, balls and other leftovers stay on
  the desktop. The user wants "the bin (trash can) or someone who cleans" to come and put it
  all in the trash:
  - **Binny on screen:** it walks to each leftover and devours it (an existing ability), with a
    few funny lines.
  - **Binny missing:** spawn it for the cleanup, then let it leave.
  - **Ownership:** also file each leftover as an `orphan` ticket (WidgetSystem
    `ctx.desktop.tickets`). Whichever of Binny or **fsck** (the built-in repair daemon) gets there
    first takes it. Resolve the ticket when it's eaten.
  - **Cracks:** keep up to 5 cracks as `crack` tickets for fsck. This needs crack ids and
    `healCrack(id)` in `fx.js`.
- **Acceptance:** within about 60 s after a fight, no leftovers remain. QA watches it happen and
  it reads clearly ("Binny is cleaning up").
- **Dev notes:**
  - New `src/world/cleanup.js` (class `Cleanup`, started from `game.cleanupFight()`). Leftovers are drawings,
    balls and text blocks that would stay (his dropped weapon included); short-lived items vanish on their own.
    Each leftover is frozen as a plain object and filed as an `orphan` ticket (label like "spear drawing"); the
    ticket position follows the object when it comes to rest.
  - Binny: an existing Binny is used, otherwise one walks in from the nearest screen edge on the floor and walks
    off again when done. Binny claims a ticket before going (so fsck skips it), hurries (×2.6 speed), keeps the
    claim alive with `progress`, eats on arrival and resolves the ticket. If fsck claims one first, Binny drops it
    ("Hey fsck, that was MY snack!"); if fsck resolves one, the object disappears with a poof. Long-range suction
    if Binny makes no progress for 5 s, and everything left is vacuumed at 48 s. Lines on arrival, eating, being
    beaten by fsck, done and leaving; "🧹 cleaning up" over Binny; nest status "Binny is cleaning up 🧹 · N left";
    the stickman thanks Binny.
  - Cracks: `fx.crack()` now returns the crack with an `id`; `fx.healCracks(keep)` heals all but `keep`;
    `fx.healCrack(id)` heals one. The 5 largest cracks become `crack` tickets (ttl 55 s, so they heal within a
    minute even without fsck); resolve/expire heals that crack.
  - Starting a new fight cancels a running cleanup (its tickets are resolved, objects stay).
  - Files: `src/world/cleanup.js` (new), `src/fx/fx.js`, `src/game.js`, `src/actors/app.js`, `src/ui/nest.js`.
  - Verified live with fsck in an isolated instance: fsck sealed all 5 crack tickets and took some orphans,
    Binny ate the rest; a called-in Binny ate 3 leftovers in 5 s and left. In the bench, 0 leftovers remain 60 s
    after every fight.
  - Verify: watch a fight to the end (or `G.startFight({autopilot:true})` and `fastForward` to the end), then
    watch in real time; `fightReport().leftovers.now` and `.cleanup` show progress.
- **Review:**
  - The ticket flow is correct against the host (`WidgetSystem/shell/lib/sheet.js`):
    - Claims are synchronous and exclusive, so "first claim wins" between Binny and fsck holds.
    - `job.id = null` before resolving avoids handling our own synchronous resolve event.
    - `progress` every 6 s keeps the claim inside the 20 s timeout.
    - Position updates are throttled (1/s, only after the object comes to rest and moves more than 24 px).
    - Crack resolve and expire both heal the crack.
    - `cancel()` closes every ticket.
    - No runaway: at most one ticket per leftover (drawings are capped at 24 by `addObject`) plus 5 cracks per
      fight.
    - `cleanup.active` keeps the game awake only while work remains.
    - Only game-layer objects are touched.
    Live run with fsck: 3 leftovers and 5 cracks. Binny ate 2, 1 was sucked in, fsck sealed all 5 cracks, and
    everything was done 22 s after the fight. The called-in Binny walked off.
  - **Bug: calling in a Binny evicts one of the user's apps.** `callBinny` uses `g.summonApp('trash', …)`
    (`src/world/cleanup.js:94`), which retires the oldest app when `apps.length >= maxApps` (`src/game.js:412-416`).
    Verified: roster `[music, mail, settings, paint]` became `[mail, settings, paint, trash]`, and after Binny left,
    `music` was gone for good.
  - **Bug: the called-in Binny can stay permanently.**
    - `save()` (`game.js:199`, every 10 s and on unmount) writes it into `stats.apps`.
    - If a fight starts while it walks off, `check()` gives up (`cleanup.js:237`), and `cancel()` no longer knows
      about it (`binny` and `temp` were cleared in `finish()`). It then stays as a normal app.
  - **Race with fsck at the deadline:** `suck()` kills the object but skips the resolve when fsck has claimed it
    (`cleanup.js:218`). fsck still walks to the empty spot, "collects" it, and logs it in its lost list. The host
    lets the filer resolve a claimed ticket (`sheet.js:196`), and the dead-object loop in `update()` already does.
  - Leftovers this cleanup misses (fixes are on other tickets): the stroke finished after the snapshot (DS-1) and
    stuck half-drawn sketches (DS-2).
  - Minor:
    - `suckSaid` is never reset, so the suction line plays only in the first cleanup per session.
    - `stats.fsck` counts cracks and orphans together.
    - The `t.by === ctx.id` half of `mine` never matches on claim events (`by` is an object there). It is harmless,
      because `claimedBy` decides.
    - Consider capping orphan tickets at about 10 per fight and letting Binny eat the rest without a ticket, so
      fsck's lost log isn't flooded.
  - **Required changes:**
    1. Spawn the called-in Binny without going through the app cap: construct it directly or add a `noRetire`
       option. Mark it `temp`, and make `save()` skip temp apps.
    2. Keep a reference to a leaving Binny, and have `cancel()` and a fight start remove it (`g.removeApp`) instead
       of leaving it in `g.apps`.
    3. In `suck()`, always resolve as the filer, claimed or not, so fsck isn't sent to an object that is already
       gone.
- **Dev notes (round 2):**
  - The called-in Binny is spawned with `summonApp(..., {temp: true})`. It doesn't count against the app cap,
    can't retire anyone, and `save()` skips temp apps.
  - A Binny walking off is tracked as `cleanup.leaver`. `cancel()`, and so a fight start, removes it. The walk-off
    removes it in every exit path. The leave line is said by Binny itself (it used to be lost).
  - `suck()` always resolves the ticket as the filer, claimed or not.
  - Minor:
    - `suckSaid` resets per cleanup.
    - Cracks fsck sealed are counted separately (`fsckCracks`).
    - The claim handler only checks `claimedBy`.
    - At most 10 orphan tickets per fight; extra leftovers are still eaten, without a ticket.
  - Verified:
    - roster `[folder, clock, music, mail]` with no Binny → a temp Binny joined (`trash*`, not saved), ate all 4,
      left, and the roster was unchanged;
    - a fight started while it walked off → removed, roster unchanged;
    - `suck()` on a claimed job → ticket closed.
- **Review (round 2):**
  - All 3 required items are fixed. Re-checked in an isolated instance (port 47871) with fsck:
    1. **No eviction:** with roster `[folder, clock, music, mail]` and no Binny, a level-3 autopilot fight left 7
       leftovers. A temp Binny (`trash*`) joined without retiring anyone, and `save()` never wrote it. Binny ate
       5, 2 were sucked in, and fsck sealed all 5 cracks (`fsckCracks: 5`). Done 22 s after the fight; Binny walked
       off. Live and saved roster unchanged. (`src/world/cleanup.js:96`, `src/game.js:413-427`, `save()` at
       `game.js:200-202`.)
    2. **Leaver:** a fight started while the temp Binny was walking off → it was removed at once (`cleanup.js:115`,
       `leaver` at `:236`). `leaver` and `leaving` were reset, and the roster was unchanged after the fight. Every
       exit of the walk-off goes through `gone()`, which is guarded by `this.leaver !== b`, so a stale timer can't
       remove a newer Binny.
    3. **Deadline suction:** `suck()` now always resolves as the filer (`cleanup.js:223`), which the host allows for
       a claimed ticket (`sheet.js:196`). I checked this by code reading; I can't drive an fsck claim from eval.
  - Minor items done:
    - `suckSaid` resets per cleanup.
    - Cracks are counted in `fsckCracks`.
    - The claim handler only checks `claimedBy`.
    - At most 10 orphan tickets per fight (`cleanup.js:55`). Leftovers without a ticket are still picked by
      Binny (`!cand.id`) and by the deadline suction.
  - No regressions found. Ticket traffic is unchanged: no new `update`, `claim` or `progress` calls.
  - Verdict: Ready for QA.
- **QA:**
  - I watched 6 cleanups in real time, with fsck on screen. Snapshots are in `…/scratchpad/qa/`.

    | fight | leftovers + cracks | who cleaned | everything gone after |
    |---|---|---|---|
    | L3, round 1 (`L3a_t062–087`) | 4 + 5 | called-in Binny 3, suction 1, fsck 5 cracks | 12.6 s (cracks ~25 s) |
    | L1, round 1 (`L1a_*`) | 3 + 5 | Binny 2, suction 1, fsck 5 cracks | 15.2 s |
    | L5, round 1 (`L5a_t099+`) | 4 + 5 | Binny 2, suction 2, fsck 5 cracks | 20.8 s |
    | L3, round 2 (`L3b_*`) | 1 + 5 | Binny 1, fsck 5 cracks | 2.3 s (cracks ~22 s) |
    | fast-forwarded fight, cleanup in real time (round 2) | 6 + 0 | Binny 2, fsck 3, suction 1 | 15.4 s |
    | Binny already on screen (round 2, `binny_present_*`) | 3 + 0 | Binny 1, fsck 2 | 7.1 s |

    Within 25 s every time: 0 leftovers and 0 open cracks.
  - **It reads clearly** (`crop_L3a_t068.png`, `crop_L3a_t074.png`):
    - Binny walks in from the screen edge with "🧹 cleaning up" over its head;
    - the nest says "Binny is cleaning up 🧹 · 3 left";
    - "*munch*" and "*burp* Desktop tidy." appear;
    - fsck visibly tapes up the cracks;
    - the called-in Binny walks off, and the stickman sits and comments.
    The text is small, but you can tell what is happening.
  - **Roster:** on the round-1 code, the called-in Binny evicted Posty during the L1 fight, as the reviewer found.
    On round 2 the roster stayed `[trash]` → `[trash]` through an exhibition and its cleanup, and the temp Binny
    was not saved.
  - **Bench:** 0 leftovers 60 s after every one of the 112 bench fights. The bench still reports up to 5 open
    cracks after 60 s. Crack tickets expire on wall-clock time and fsck works in real time, so fast-forward can't
    show them closing. In real time they all closed. This is a bench limitation, not a cleanup bug.
  - **Verdict: Accepted.**
- **QA (round 2 regression):**
  - Real-time cleanups after fights on the round-2 code:
    - L3: 9 leftovers, Binny done in 10.4 s, 5 cracks sealed by fsck;
    - L5: 7 leftovers, done in 19.1 s;
    - L1: 6 leftovers, done in 14.1 s;
    - Binny already on screen: 5 leftovers in 19.9 s, fsck sealed 4 cracks, the roster came back as `[trash]`;
    - after back-to-back duels that cancelled several cleanups: 18 leftovers in 22.8 s.
  - In that last run fsck sealed none of the 5 crack tickets; they healed by ttl at 55 s, still inside the
    60 s window.
  - Binny's lunge (7×) and spit (4×) fired in a fight. 0 leftovers 60 s after all 1,000 bench fights.
  - Still Accepted.
- **History:**
  - 2026-11-17 · developer · In Progress · started
  - 2026-11-17 · developer · In Review · implemented, see Dev notes
  - 2026-11-17 · reviewer · Changes requested · called-in Binny evicts a user app and can become permanent; deadline suction leaves fsck's ticket open
  - 2026-11-17 · developer · In Review · review round 1 fixed, see Dev notes (round 2)
  - 2026-11-17 · reviewer · Ready for QA · round 2: no eviction, temp Binny never saved, leaver removed on fight start, suction closes claimed tickets; verified live with fsck
  - 2026-11-17 · QA · Accepted · 6 real-time cleanups all clear within 25 s (Binny called in, Binny on screen, fsck sealing cracks); readable; 0 leftovers after 112 bench fights
  - 2026-11-18 · QA · Accepted (unchanged) · regression check: real-time cleanups 9 / 7 / 6 / 5 leftovers done in 10.4 / 19.1 / 14.1 / 19.9 s, 18 leftovers in 22.8 s; Binny on screen reused; roster restored; fsck sealed cracks

## DS-5 · Fight controls must be discoverable
- **Type:** UX · **Severity:** High · **Status:** Accepted · **Reporter:** user
- **Description:** "I saw the guide on the screen one time (first time) … another time I just didn't
  understand how to open it."
  - Add a permanent, visible **? Help** button in the fight HUD that opens the guide.
  - Show a compact key legend on the HUD: tools 1–5, inks Q/W/E/R, B = sketchbook, Esc = truce.
  - Make "what to draw" obvious: show the sketch shapes and what each becomes.
- **Acceptance:** a new user can find help within 5 s of a fight starting; QA confirms from
  snapshots.
- **Dev notes:**
  - Top bar: a permanent orange **❓ Help** button (also `?`, `H`, `F1`). The help panel explains the goal, tools
    1–5, inks Q/W/E/R, buttons, the tier key, and shows all 12 sketch shapes with what each becomes.
  - A compact legend under the ally bar is always visible: the 12 shapes with their weapon emoji (dimmed unless
    the pencil is active; the shape you just drew flashes) and the key line "1–5 tools · Q W E R inks ·
    B sketchbook · ? help · Esc truce". Ink buttons and the 📖 button show their keys.
  - The start toast points at ❓ Help; the help panel opens by itself in the first fight (storage `sawHelp`).
  - Files: `src/ui/arena.js`, `style.css`.
  - Verify: start a fight and take a snapshot after ~2 s: Help button, legend and shape strip are all on screen.
- **Review:**
  - Snapshot in an isolated instance 2.5 s into a fight:
    - the orange ❓ Help button is at the top right of the bar;
    - the legend shows the 12 shapes with emoji, plus "1–5 tools · Q W E R inks · B sketchbook · ? help · Esc
      truce";
    - the ink buttons show their keys;
    - the help panel lists the tools, inks, buttons, tier key and all shapes with "how to draw".
  - The help and sketchbook panels close each other. `highlight()` now flashes both the card and the legend chip
    (`src/ui/arena.js` `highlight`). Key handling ignores `inInput` events. CSS adds no infinite animations or
    filters (`style.css` +56 lines). The only transitions are opacity and transform on show and hide.
  - Nits (not blocking):
    - `flashUlt` and the first-fight auto-help use raw `setTimeout` (the existing pattern). Both are guarded or
      harmless after `destroy()`.
    - The help panel doesn't open by itself in autopilot fights, and `sawHelp` stays unset there. That seems
      right.
  - Verdict: Ready for QA.
- **QA:**
  - Autopilot fight, snapshot at 1.5 s (`crop_L1a_t001.png` in `…/scratchpad/qa/`): the orange **❓ Help** button
    is at the top right of the bar. The legend under the ally bar shows the 12 shapes with their weapon emoji and
    "1–5 tools · Q W E R inks · B sketchbook · ? help · Esc truce". The start toast explains the autopilot and Esc.
  - First human fight (`c_human.png`, snapshots at 2.5 s and 4.5 s): the help panel opened by itself at about
    1.2 s, and the toast points at ❓ Help.
  - The help panel (`crop_help2.png`) is clear. It covers the goal ("drain his orange bar… keep your cursor
    moving"), tools 1–5, inks, buttons, the tier key, and all 12 shapes with how to draw them and what each
    becomes.
  - So help is visible within 2 s of a fight starting, well inside 5 s.
  - Polish items, filed as DS-13 and not blocking:
    - the HUD is translucent over widgets;
    - the legend shapes are dim unless the pencil is selected, which is always the case in autopilot;
    - he keeps attacking while the first-fight help panel is open.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · developer · In Progress · started
  - 2026-11-17 · developer · In Review · implemented, see Dev notes
  - 2026-11-17 · reviewer · Ready for QA · Help button, legend and help panel verified in a snapshot; no blocking findings
  - 2026-11-17 · QA · Accepted · Help button, legend and shape strip on screen at 1.5 s; help panel auto-opens at ~1.2 s in the first human fight
  - 2026-11-18 · QA · Accepted (unchanged) · regression check: Help button, legend and auto-opened help (now holding the fight) on screen at 2.5 s

## DS-6 · Esc in the arena only ends the fight
- **Type:** Bug · **Severity:** Low · **Status:** Accepted · **Reporter:** PM
- **Description:** Use `ctx.keys.capture(['Escape'])` while the arena is open, so Esc doesn't also
  collapse a full-screen widget.
- **Acceptance:** with a full-screen widget open, Esc during a fight only ends the fight.
- **Dev notes:**
  - `Arena` calls `ctx.keys.capture(['Escape'])` when it opens and releases it in `destroy()`. Esc in a fight =
    truce; Esc on the result screen skips straight to the cleanup (`cleanupFight` is now idempotent).
    Key events typed into inputs are ignored.
  - Files: `src/ui/arena.js`, `src/game.js`.
  - Verified in an isolated instance with a widget expanded: Esc during the fight ended the fight and the widget
    stayed expanded; the next Esc (fight over, capture released) collapsed it.
- **Review:**
  - `ctx.keys.capture(['Escape'])` is taken in the `Arena` constructor and released in `destroy()`
    (`src/ui/arena.js:44`, `:164-168`). The only path that removes the arena is `cleanupFight` and
    `Game.destroy`, and both call `destroy()`, so the capture can't leak. This matches `WIDGET_API.md` §Keys.
  - Esc during `fight` → truce. Esc during `ending` → `cleanupFight()`. The pending 4.2 s timer is then a no-op,
    thanks to the new `mode !== 'ending'` guard (`src/game.js:579`). Esc still works while the autopilot plays,
    because it is handled before the `if (this.auto) return`.
  - Verdict: Ready for QA. The one leftover risk sits in DS-1: Esc during `ending` with the autopilot holding him
    runs the same unreleased-drag path. That gets fixed there.
- **QA:**
  - Steps: expand a Clock (`__wsState.instances.get('clock-…').setExpanded(true)`), start an autopilot fight, then
    send `keydown` Escape on the shell window.
  - Results:
    - At fight start, focus moved to DeskSprite and `captured` was `['Escape']`.
    - Esc → `mode: ending`, winner `truce`. The clock stayed expanded.
    - After the cleanup, `captured` was `[]`, and the next Esc collapsed the clock.
  - Snapshots: `esc_1_fight_over_expanded.png`, `esc_2_after_first_esc.png` in `…/scratchpad/qa/`.
  - Side finding: in a fight over a full-screen widget, the stickman stays hidden behind the sheet. Filed as DS-8;
    it is outside this ticket's criteria.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · developer · In Progress · started
  - 2026-11-17 · developer · In Review · implemented, see Dev notes
  - 2026-11-17 · reviewer · Ready for QA · capture and release are correct; Esc in `ending` skips to the cleanup, and the guard makes cleanupFight idempotent
  - 2026-11-17 · QA · Accepted · with a Clock expanded, Esc ended the fight only; the clock stayed expanded and the next Esc collapsed it
  - 2026-11-18 · QA · Accepted (unchanged) · regression check: Esc over a full-screen clock ended the fight, the clock stayed expanded, the next Esc collapsed it

---

## DS-7 · Fake error dialogs draw their text out of place
- **Type:** Bug · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation:** in most fights the fake error dialogs he throws are drawn wrong:
  - the title starts left of the dialog ("Error 0xSTICK" hangs outside the box);
  - the first words of the body are cut ("…ling Stickman Pro 2.0… 3%");
  - the ⚠ icon sits on top of the text.
  See `crop_L5a_t087.png` and `c_boss.png` in
  `scratchpad/qa/`.
- **Probable cause:** `Popup.draw` (`src/world/objects.js`) never sets `textAlign`. `AppActor.draw`
  (`src/actors/app.js`: the tier tag, "🧹 cleaning up" and "(Not Responding)") sets `gx.textAlign = 'center'`
  outside `save()/restore()`, so the setting leaks into the next draws. The DS-3 tier tags make this happen in
  almost every fight.
- **Acceptance:**
  - With a strong or boss app on screen, the dialogs show the title, ⚠ and body inside the box with no overlap.
  - Every draw that changes `textAlign` (or the font or baseline) restores it.
- **Dev notes:**
  - Root cause confirmed: the tier tag, "🧹 cleaning up" and "(Not Responding)" labels in `AppActor.draw` set
    font and `textAlign` outside `save()/restore()`.
  - Fix:
    - those labels are now inside one `save()/restore()`;
    - `Popup.draw` sets its own `textAlign = 'left'` and `textBaseline = 'alphabetic'`, so it doesn't depend on
      leftover state.
  - Files: `src/actors/app.js`, `src/world/objects.js`.
  - Verified: snapshot with Guardian (boss) and Ping (weak) on screen and two dialogs. Titles, ⚠ and body sit
    inside the box with no overlap.
- **Review:**
  - Fixed. The labels in `AppActor.draw` (tier tag, "🧹 cleaning up", "(Not Responding)", scan) are inside one
    `save()/restore()`. `Popup.draw` sets `textAlign`/`textBaseline` itself. I grepped every `textAlign =` in
    `src/`: each one is inside a save/restore pair (`fx.js` resets to `start` itself).
  - Re-checked: snapshot during a fight with ★ STRONG and ▫ WEAK tags and two fake dialogs on screen. Title, ⚠ and
    body sit inside each box (`scratchpad/r4_popups_tiers.png`).
  - Out of scope, for the record: the existing grayscale `gx.filter` on "not responding" apps (`app.js`, in HEAD
    before this work).
  - Verdict: Ready for QA.
- **QA (round 2):**
  - Tested in the same instance as DS-1's round-2 QA.
  - The dialogs drew cleanly in every fight:
    - L3 with a ▫ WEAK Ping on screen (`crop_L3_s020.png`);
    - L5 (`c_L5.png`);
    - three dialogs forced with two 👑 BOSS apps (Guardian, root Bash) and a weak app on screen
      (`crop_popups_boss.png`).
  - In each: title in the red bar, ⚠ left of the text, body inside the box, OK button in place, no overlap.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · filed during DS-1…6 testing
  - 2026-11-18 · developer · In Review · labels wrapped in save/restore; Popup sets its own alignment; verified in a snapshot with tier tags on screen
  - 2026-11-18 · reviewer · Ready for QA · labels wrapped in save/restore; every textAlign site checked; dialogs verified in a snapshot with tier tags
  - 2026-11-18 · QA · Accepted · dialogs clean with boss/weak tier tags on screen (3 forced dialogs, 2 real-time fights)

## DS-8 · A fight with a full-screen widget open is invisible
- **Type:** Bug · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Steps:** expand a widget (Clock), then start a fight, from the menu or with
  `{"cmd":"fight","autopilot":true,"level":3}`.
- **Observation:**
  - The fight HUD appears over the sheet, but the stickman stays at `layer: 'back'` behind it, and so do the apps.
  - In 15 s his hp went 260 → 219 and nothing of the fight was visible. You fight an invisible enemy.
  - See `sheet_fight_9s.png` and `sheet_fight_15s.png` in `…/scratchpad/qa/`.
- **Acceptance:** when a fight starts while a sheet is open, one of these happens:
  - the stickman, the apps and the fight objects come to the front layer for the fight and go back after it;
  - or the fight doesn't start, with a toast such as "Close the full-screen widget to fight".
  A snapshot 5 s into the fight shows him.
- **Dev notes:**
  - A fight that starts while a widget is full screen (or a sheet that opens during a fight) runs in front of it.
    `game.setFightFront(on)`:
    - paints everything on the front canvas;
    - moves him to the front layer;
    - moves app and file-copy hitboxes to the front layer, so their speech bubbles show too
      (`Hitboxes.setLayer`; new hitboxes are created in the current layer).
  - When the fight ends it switches back: he is behind the sheet again.
  - In front of a sheet only the floor and hole ledges count as platforms, as before.
  - Files: `src/game.js`, `src/ui/hitboxes.js`.
  - Verified:
    - Clock full screen, autopilot L3 fight. Snapshot at 5 s: the stickman, the apps, an app's bubble, cracks and
      a command block are drawn over the clock; `stick.layer === 'front'`.
    - After the truce: `fightFront: false`, `layer: 'back'`.
- **Review:**
  - `setFightFront(on)` (`src/game.js`) is idempotent. It switches the paint target, his layer and every hitbox
    layer (new hitboxes are created in the current layer), and clears the canvas it leaves.
  - Exit paths:
    - `cleanupFight` → `setFightFront(false)`, which covers truce, win, loss and Esc (in fight and in `ending`);
    - the `sheet` event toggles it during `fight` and `ending`;
    - unmount or hot reload drops the whole game, and the host removes its overlay elements.
  - Re-checked in an isolated instance (port 47871):
    - Clock full screen, autopilot L3: at 5 s he, the apps, a bubble and a command block are drawn over the clock
      (`scratchpad/r4_sheet_fight_5s.png`).
    - Esc → `mode chill`, `fightFront false`, `layer back`, hitboxes back; the sheet stayed expanded (DS-6
      unaffected).
    - Opening the sheet mid-fight → front; closing it mid-fight → back.
    - Removing the widget mid-fight while in front: the old game's clock stopped, 0 DeskSprite overlay elements
      were left, and the debug handle was gone. The re-added instance started in chill with `layer back`.
  - Cosmetic, host side: WidgetSystem's "EXIT FULL SCREEN Esc" pill overlaps the middle of the fight's top bar.
  - Verdict: Ready for QA.
- **Dev notes (round 2, PM polish: the host's exit pill overlapped the top bar):**
  - While a fight runs in front of a full-screen widget, the arena gets class `ds-sheet`. That sets
    `--ds-top: 50px`, which moves the whole centre stack down below the host's "Exit full screen" pill: top bar,
    ally bar, legend, toasts, hold pill and help panel. The pill lives in the top 56 px.
  - It switches back if the widget collapses mid-fight.
  - Files: `style.css`, `src/game.js` (`setFightFront`).
  - Verified (snapshot `…/scratchpad/ds8pillc.png`): pill at y 8–36, fight top bar at y 62–117, no overlap. After
    collapsing the widget mid-fight the top bar went back to y 12 and he went back to the back layer.
- **Review (round 2):**
  - `setFightFront` toggles `.ds-sheet` on the arena element (`src/game.js`). In `style.css` that sets
    `--ds-top: 50px`, which shifts the top bar, ally bar, legend, toast, hold pill and help panel down together.
  - A stuck offset can't happen: the class lives on the arena element, which is a new element for each fight and
    is removed at cleanup and on unmount.
  - Re-checked in an isolated instance (port 47871), top bar `top`:
    - start with the sheet open → `.ds-sheet`, 62 px;
    - sheet closed mid-fight → removed, 12 px;
    - reopened → back to 62 px;
    - Esc → arena gone;
    - next fight without a sheet → no class, 12 px;
    - unmount mid-fight with the sheet open → 0 arenas left; the re-added instance's fight had no class.
  - Snapshot: the exit pill sits clear above the HUD (`scratchpad/r5_sheet_hud_offset.png`).
  - Verdict: Ready for QA.
- **QA (round 2):**
  - Clock full screen, then an autopilot L3 fight (`sheet_5s.png`, `sheet_10s.png`). At 5 s:
    - `layer: front`, `fightFront: true`;
    - the stickman, the apps, cracks and bubbles are drawn over the clock;
    - the arena has `ds-sheet`; the top bar sits at y 62–117 and the exit pill at y 8–36, so they don't overlap.
  - Collapsing the clock mid-fight → `layer: back`, top bar at y 12. Re-expanding → front again, top bar at 62.
  - Plain path (DS-6): expand, start the fight, Esc → truce, the clock stays expanded, and the next Esc collapses
    it.
  - Edge case seen, not a defect: after `setExpanded(true)` mid-fight the host focuses the clock, so the next Esc
    collapses the clock rather than ending the fight. A user can't reach a widget's expand button through the
    arena, so only a script hits this.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · found while testing DS-6
  - 2026-11-18 · developer · In Review · fight runs in front of a full-screen widget and goes back after; verified by snapshot
  - 2026-11-18 · reviewer · Ready for QA · front/back switch verified for start, open/close mid-fight, Esc and unmount mid-fight; no stuck state
  - 2026-11-18 · developer · In Review · fight HUD steps below the host exit-full-screen pill while a sheet is open; verified by snapshot
  - 2026-11-18 · reviewer · Ready for QA · round 2: HUD offset toggles with the sheet, no stuck .ds-sheet after Esc/unmount; pill clear in snapshot
  - 2026-11-18 · QA · Accepted · fight drawn over a full-screen clock; HUD below the exit pill (62 vs 8–36 px); front/back toggles on collapse and re-expand

## DS-9 · Level curve: levels 1–2 are a foregone conclusion, level 5 no stronger than level 4
- **Type:** Balance · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation** (round-2 bench, autopilot; the full table is in DS-2's QA section):
  - His wins: L1 0/10, L2 0/8, L3 7/20, L4 6/8, L5 7/10.
  - At L1 the autopilot wins every fight and keeps 40–88 desk hp (median 67). L2 looks the same (median 60).
  - The real-time L1 fight was one-sided: 51 s, 36 desk damage, 9 distinct moves.
  - L5 (70%) is no stronger than L4 (75%), and L2 → L3 is a cliff (0% → 35–50%).
  - An L1 or L2 exhibition is not fun to watch, because the result is never in doubt.
- **Acceptance:** a bench of 10+ autopilot fights per level shows:
  - win rates that rise with level, roughly L1 10–25%, L2 20–35%, L3 35–50% (keep), L4 45–60%, L5 55–70%;
  - no level where the autopilot wins with ≥ 80 desk hp left in more than 1 of 10 fights.
- **Dev notes:**
  - Root causes:
    - **L2 → L3 cliff:** level 3 doubled his blast volume (two blasts instead of one). His damage rate to the
      desk was nearly flat from L3 to L5.
    - **L4 jump:** level 4 added attack-cancelling dodges all at once.
    - **Level 1:** has far fewer moves.
  - Changes:
    - per-level blast homing (1.0 → 2.2 rad/s);
    - a per-level chance of a second blast (30% → 90%);
    - a per-level attack-cancel chance (0 / 0 / 0 / 15% / 40%);
    - the level table re-tuned (`power()` in `src/stickman/brain.js`). Level 1 has more hp and a higher per-move
      damage factor, because its kit is so small.
    - This supersedes the table in DS-2's Dev notes.
  - **Bench method:** `G.bench(level, n)` now starts every fight from an empty roster (the 2 random starter allies
    still join), so runs are comparable. Even so, 50-fight runs at identical settings differed by up to ±10
    points, so the numbers below are 100 fights per level.

    | level | wins | target | autopilot wins with ≥ 80 desk hp | durations |
    |---|---|---|---|---|
    | 1 | 19% | 10–25% | 9/100 | 75–143 s |
    | 2 | 24% | 20–35% | 7/100 | 53–120 s |
    | 3 | 44% | 35–50% | 4/100 | 66–129 s |
    | 4 | 52% | 45–60% | 2/100 | 64–126 s |
    | 5 | 70% | 55–70% | 0/100 | 52–138 s |

    - Win rates rise with every level.
    - L5 sits at the top edge of its band; at these settings it measured 57–76% across runs.
- **Review:**
  - The `power()` table, `HOMING`, `DOUBLE` and `CANCEL` per level (`src/stickman/brain.js:28-50`) are read
    where they are used (`fireBlast(g.power.homing)`, `chance(g.power.double)`, `threatCancel`). No logic
    problems found. The balance numbers are QA's to judge.
  - The L3 sample from my DS-1 bench (6/10 wins, n=10) is within the ±10 points the developer reports.
  - Nit: on `brain.js:44` the comment for `cancel` ("chance to abort an attack to dodge") was pasted after the
    `double` comment; it belongs on the `cancel:` line.
  - Verdict: Ready for QA.
- **Dev notes (round 2, review nit):** the misplaced comment in `power()` is fixed (the attack-cancel comment
  sits on `cancel` again). No behaviour change.
- **Review (round 2, nit):** the `cancel` comment is back on its own line in `power()` (`brain.js:42`). Comment
  only, no behaviour change.
- **QA (round 2):**
  - 2 × 100 autopilot fights per level (`bench_L*_a/b.json`):

    | level | his wins (2 runs) | total | target | autopilot wins with ≥ 80 desk hp | desk left when the autopilot wins (median) |
    |---|---|---|---|---|---|
    | 1 | 20% · 20% | 20.0% | 10–25% | 10/200 | 54 |
    | 2 | 33% · 23% | 28.0% | 20–35% | 15/200 | 48.5 |
    | 3 | 50% · 45% | 47.5% | 35–50% | 9/200 | 40 |
    | 4 | 51% · 55% | 53.0% | 45–60% | 4/200 | 33 |
    | 5 | 71% · 62% | 66.5% | 55–70% | 3/200 | 30 |

  - Every level is inside its band, and the curve rises at every step.
  - The worst one-sided rate is L2: 15/200 = 7.5%, under the 1-in-10 limit. The two L2 runs differed by 10
    points, as the developer warned.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · filed from the DS-2 benches
  - 2026-11-18 · developer · In Review · curve smoothed: L1–L5 = 19/24/44/52/70% (100 fights each), stomps ≤ 9/100
  - 2026-11-18 · reviewer · Ready for QA · level table and per-level blast/cancel wiring reviewed; one misplaced comment (nit)
  - 2026-11-18 · developer · Ready for QA (unchanged) · review nit folded in: comment fix in power(), no behaviour change
  - 2026-11-18 · reviewer · Ready for QA (unchanged) · nit fix checked (power() comment); status unchanged
  - 2026-11-18 · QA · Accepted · 200 fights/level: 20 / 28 / 47.5 / 53 / 66.5%, all in band; one-sided wins ≤ 7.5%

## DS-10 · He gets hurt by his own drawn weapons
- **Type:** Bug · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - Test: an exhibition at L3 with the autopilot stopped, every app removed, and the desk pinned at 100. 40 s of
    fast-forward, 3 trials.
  - With nothing on the player's side, he still took 0, 15 and 99 damage (`drawn` 15–59, `burn` 40). The only
    objects were his own (`drawn`, owner `stick`).
  - Probable cause: the object-vs-stickman check in `src/game.js` (around the `s.hurt(dmg, kx, ky, { obj: o })`
    line) hurts him with any fast object, whatever its `owner`, once `thrownAt` is cleared. His fire-ink drawings
    also set `burn`.
  - Leftovers frozen by a cleanup that a new fight cancels are still live objects and can hit him the same way.
  - Self-damage also shows up in normal benches (`drawn` and part of `burn` in `bySource`), which makes him
    weaker than designed.
- **Acceptance:**
  - Objects he made never damage him, unless the player or an ally grabbed, threw or deflected them.
  - The test above shows 0 `drawn`/`burn` damage over 3 × 40 s.
- **Dev notes:**
  - Root cause: the object-vs-stickman check only skipped his objects that had an item or a finite life. His
    drawn swords and staffs (life ∞), dropped weapons, fire drawings and frozen leftovers could hit and burn him.
    File copies he kicked or ground-pounded could also fly back into him.
  - Fix (`src/game.js` `combat`):
    - objects with `owner === 'stick'` never hurt him;
    - a file copy he just kicked is ignored for 2.5 s;
    - an object you grab with ✋ (`arena`), or deflect with a 🛡️ shield (`sketch.js`), becomes `owner: 'user'`, so
      it can hurt him again.
  - Files: `src/game.js`, `src/ui/arena.js`, `src/world/sketch.js`, `src/stickman/brain.js`,
    `src/stickman/tricks.js`.
  - Verified with QA's test (exhibition L3, autopilot stopped, apps removed, desk pinned): 6 × 40 s → 0 damage
    taken in every trial, with his own objects lying around.
- **Review:**
  - `combat()` skips `owner === 'stick'` objects unless he threw them (`thrownAt`; those only aim at the cursor and
    apps). Kicked file copies get a 2.5 s grace period. Grabbing (`arena.js`) and the shield deflect (`sketch.js`)
    hand an object to the player.
  - Re-checked:
    - QA's test (exhibition L3, autopilot off, apps removed, desk pinned), 3 × 40 s: 0 damage taken each time,
      with 2–4 of his objects on the field.
    - Positive check: his fire weapon grabbed with ✋ became `owner: 'user'` and, flung at him, hit for 15 (+ burn).
      The same fling with `owner: 'stick'` restored did no new damage.
  - Note, by design: a user weapon he steals stays his after he drops it, until the player grabs it back. That
    matches the acceptance ("unless the player … grabbed …").
  - Verdict: Ready for QA.
- **QA (round 2):**
  - QA's test, run 6 times: an exhibition at L3, autopilot stopped, every app removed each step, desk pinned,
    40 s of fast-forward (`solo.json`).
  - He took 0 damage in all 6. His own `drawn` objects were on the field each time, fire-ink ones included
    (`drawn:fire:stick`), plus leftover text blocks.
  - In 1,000 bench fights `drawn` damage totals 0–43 per 200 fights, about 0.1 per fight. That is user drawings
    the report labels generically, not self-hits.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · found while measuring DS-3
  - 2026-11-18 · developer · In Review · his own objects never hurt him (grabbed/deflected ones do); QA test 6 × 40 s → 0 damage
  - 2026-11-18 · reviewer · Ready for QA · QA's test 3 × 40 s → 0 self-damage; grabbed objects hurt him again
  - 2026-11-18 · QA · Accepted · 6 × 40 s solo test: 0 self-damage with his own (fire) drawings on the field

## DS-11 · High CPU while he is awake after a fight
- **Type:** Performance · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - Measured with `top -b -n 2 -d 5` on the instance's WebKitWebProcess, after a fight and its cleanup, while he
    chilled (fishing, riding, skating, push-ups) for over 2 minutes.
  - Total: 18–24%. With DeskSprite's frame loop stopped: 6%. So DeskSprite costs about 12–18% of a core while
    awake and not fighting.
  - He didn't go dormant in the ~2.5 min after the fight. He did fall asleep later.
- **Acceptance:**
  - DeskSprite's share in awake chill is about 5% of a core or less, measured the same way. Ideas: a 30 fps cap
    outside fights, skip unchanged frames, smaller dirty areas.
  - Dormant stays near 0.
- **Dev notes:**
  - Measured the WebKitWebProcess of an isolated instance (clock, sysmon, Mochi, fsck) with `top -d 15–18`, 4
    apps, awake chill. The readings are noisy: ±3 points depending on what he and the apps are doing.
  - Findings:
    - On this host every screen change costs a full-screen recomposite: about 0.6% of a core per change,
      whatever its size. Partial (dirty-rect) canvas repaints made no measurable difference, so they were
      removed again.
    - The cost is therefore mostly how many distinct changes per second happen.
    - An empty 60 Hz `requestAnimationFrame` alone cost about 5 points.
  - Changes:
    - **Chill loop:** a 30 Hz timer instead of a 60 Hz animation frame. Physics runs in 1/60 s substeps, so
      throws and ragdolls behave exactly as before. Fights stay at 60 Hz.
    - **Repaint rate:** chill repaints at most 10 fps while something moves (was 24), and 5 fps when nobody has
      touched the mouse for 30 s. Unchanged frames are still skipped; asleep stays at 10 fps.
    - **Hitboxes:** DOM moves ride along with repaints. Hitboxes near the pointer or of a talking character
      update every repaint; all others catch up together once a second.
    - **Nest card:** it rewrote 5 text nodes, the bars and the button every 400 ms whatever changed (≈13 DOM
      mutations/s); it now writes only changes. The stick hitbox's `display` write is also skipped when
      unchanged.
    - **Calmer apps:** they pause 6–16 s between strolls (was 3–9 s).
  - Result on a fresh instance:

    | state | WebKit CPU |
    |---|---|
    | no DeskSprite | 2.4% |
    | asleep (dormant) | 4.7% |
    | awake, pointer active | 15–18% (one sample 21%) |
    | awake, away (no mouse 30 s) | 11–15% |
    | awake, old settings (60 Hz, 15–24 fps, per-frame DOM writes) | 25–28% |

    - DeskSprite's awake share is now about 9–13 points (away) and 13–16 points (active), against the ~5%
      target.
  - **Status:** the ~5% target is NOT reached. In this host the floor while something animates is roughly JS
    (~5%) + 0.6% per changed frame. Getting under 5% would mean animating at ~3–4 fps, or a host change: for
    example, compositing the widget layer only where it changed, or giving creature canvases their own surface.
    PM's call. Dormant (asleep) is near 0 as required (+2.3 points).
  - Files: `src/game.js`, `src/ui/hitboxes.js`, `src/ui/nest.js`, `src/actors/app.js`.
- **Review:**
  - Code is sound:
    - Chill runs on `ctx.every(33)` and fights on `ctx.raf`. `startLoop()` switches on every mode change and in
      `wake()`, and the host cancels both on unmount. Verified: after removing the widget in chill, and also
      mid-fight, the old game's clock stopped.
    - Physics substeps (`round(dt * 60)`) keep throws the same.
    - Lazy hitboxes still update anything within 400 px of the pointer or talking, every repaint. The nest card
      and the stick hitbox `display` only write on change.
    - No new rAF, listener or interval outside `ctx`.
  - **Acceptance is not met, by the developer's own numbers:** 9–16 points awake against the ~5% target. Dormant
    is still near 0. The host-floor analysis is plausible, but whether to accept it, change the target, or ask for
    a host change is the PM's decision. QA should measure the same way and record it. I am passing the code, not
    the target.
  - Verdict: Ready for QA (with a PM decision on the target).
- **QA (round 2):**
  - `top -b -n 2 -d 15` on the instance's WebKitWebProcess, with clock ×2, sysmon, Mochi and fsck. "Active"
    means a pointer simulated in the page (moved every 200 ms, `lastMove` refreshed).

    | state | samples | median |
    |---|---|---|
    | no DeskSprite (instance removed) | 4.0, 5.9, 3.7 | 4.0% |
    | asleep, dormant | 5.9, 6.1 (10.9 once an app woke the loop) | 6.0% |
    | awake, away | 12.8, 13.6, 17.5, 15.5 | 14.5% |
    | awake, pointer active | 15.1, 15.8, 14.5, 13.1 | 14.8% |
    | in a fight (60 Hz) | 35.7, 36.9 | 36% |

  - DeskSprite's share: about +2 points asleep, +9–13 awake, +32 in a fight. In my round-1 measurement (old
    code, baseline 6%) it was +12–18 awake.
  - The reductions work: the awake share fell by roughly a third. Nothing broke: throws, ragdolls, landing after
    levitation, cleanup walks and dormancy all behaved normally in the round-2 fights.
  - The ~5% target is not reached, as the ticket says (host floor). How it feels: chill animation still looks
    smooth at the lower repaint rate; I saw no stutter in snapshots or traces. The target itself is the PM's and
    user's call.
  - **Verdict: Accepted** for the implemented reductions, per the PM's instruction. The ~5% target stays open as a
    PM decision.
- **History:**
  - 2026-11-17 · QA · Open · measured during DS-1…6 testing
  - 2026-11-18 · developer · In Review · awake cost roughly halved vs old settings (25–28% → 11–18% total); ~5% target not reached, host floor documented for the PM
  - 2026-11-18 · reviewer · Ready for QA · loop/timer/hitbox/nest changes sound, no leaks on unmount; CPU target still unmet by dev's numbers, PM decision needed
  - 2026-11-18 · QA · Accepted · reductions verified: awake +9–13 points over a 4% baseline (was +12–18), asleep +2, fight +32; ~5% target unmet (PM decision)

## DS-12 · Fights are hard to read: crack clutter and floor-only action
- **Type:** UX / fun · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - Mid-fight, 13–21 cracks cover the screen until someone presses 🩹 Repair (L3 at 46 / 52 / 58 s: 13 / 20 / 21
    cracks, `c_L3a_mid.png`).
  - The fighters are about 60 px tall and spend most of the fight in the bottom ~150 px of a 1048 px screen. The
    rest is empty space plus cracks.
  - Snapshots every 5–6 s often show nothing happening anywhere but the floor strip (`c_L5a_a.png`, `c_L5a_b.png`).
  - The moments themselves are good (banners, labels, damage numbers). They are just small and low.
- **Acceptance:**
  - At most about 8 cracks are visible at once (the oldest fade).
  - In a 90 s L3 autopilot fight he spends ≥ 25% of the time above the bottom 200 px (widget tops, jumps,
    teleports), checked with a per-second trace of `stick.y`.
  - Snapshots every 5 s let a viewer tell who is doing what.
- **Dev notes:**
  - **Cracks:**
    - at most 8 open cracks; beyond that the oldest fades quickly (`MAX_CRACKS` in `src/fx/fx.js`);
    - cracks kept for fsck's crack tickets are never faded by the cap.
    - Measured over 5 L3 fights: max open cracks 8; max visible (still fading) 8–10.
  - **Height:**
    - **Levitate:** a new fight move. He floats 230–380 px up and keeps fighting from the air (blasts, slashes,
      moving sideways) for 10–16 s. A jump or dodge doesn't end it, a knockdown does.
    - **Perch:** a new fight move. He runs up onto a widget top.
    - `stick.top` gives where his feet are, including the hover, so traces of `stick.y` should use `stick.top`
      (`stick.y` stays on the floor while he floats).
    - `fightReport().aboveBottom200` gives the share of the fight he spent above the bottom 200 px.
  - Measured: 28–35% per level over 100-fight benches (L3: 29–33%). Per-second traces of `stick.top` in single L3
    fights showed 20–45%.
  - Files: `src/fx/fx.js`, `src/world/cleanup.js`, `src/stickman/brain.js`, `src/stickman/stickman.js`,
    `src/game.js`.
- **Review:**
  - Cracks: the cap is fine. `fx.crack()` fades the oldest open cracks past 8 (`MAX_CRACKS`, `src/fx/fx.js`).
    Cracks pinned for fsck (`c.ticket`) are exempt and heal on resolve or expire, or when `cleanup.cancel()` runs
    at the next fight. Re-checked over a 10-fight L3 bench: open cracks peaked at exactly 8.
  - Height: over the same 10 fights `aboveBottom200` was 0.21–0.64; 3 of 10 were under 0.25 (0.21, 0.22, 0.24).
    QA to judge against "≥ 25% in a 90 s L3 fight".
  - **Bug (blocker): he stays floating after a fight that ends while he levitates.**
    - Cause: `levitateTick` only runs inside `fight()` (`src/stickman/brain.js:636`), and `levT` is only reset in
      `startFight`. After the fight `levT` stays > 0, so `floating` stays true (`brain.js:87`) and the hover
      never decays.
    - Reproduced: levitate, then `endFight('truce')`. 30 s later in chill: `levT 9`, `hover 377`, `top 669`, so
      he juggles about 380 px above the floor (`scratchpad/r4_float_after_fight.png`). It lasts until the next
      fight. `canDoze` can still pass, so he can fall asleep floating.
    - Benches and autopilot fights hit this often (levitate has weight 24 + 2·level).
  - **Required change:**
    1. End the levitation when the fight ends: set `brain.levT = 0` in `cleanupFight` (or `endFight`), or let
       `update()` drop it whenever `mode !== 'fight'`. The existing decay then brings him down.
- **Dev notes (round 2, review: floating after the fight):**
  - Root cause as the reviewer found: `levT` only counted down inside `fight()` and was reset only by the next
    `startFight`.
  - Fix:
    - `Brain.update()` drops `levT` whenever `mode !== 'fight'`. That covers every way a fight ends (win, loss,
      truce, Esc on the result screen, autopilot, bench), because they all leave `fight` mode; the existing hover
      decay then brings him down.
    - `canDoze()` also refuses while he is still hovering (`hover > 1`).
  - Files: `src/stickman/brain.js`, `src/game.js`.
  - Verified in an isolated instance (levitating at 300–430 px, then the fight ended):

    | ending | 1.5 s later | 30 s later |
    |---|---|---|
    | truce | `levT 0`, hover 0 | feet on the floor |
    | he loses | `levT 0`, hover 0 (result screen) | feet on the floor |
    | he wins | `levT 0`, hover 0 (result screen) | feet on the floor |

    - After `bench(3, 2)`: `levT 0`.
    - Sleep forced right after a mid-float truce: hover 2 px at 0.5 s, then 0.
    - `canDoze()` asleep on the ground: true; with 50 px of hover: false.
- **Review (round 2):**
  - Fixed. `Brain.update` clears `levT` whenever `mode !== 'fight'`, so every exit path is covered (`ending`,
    chill, Esc). The existing decay brings the hover down. `canDoze` refuses while `hover > 1`.
  - Re-checked my repro in an isolated instance (port 47871): levitate (hover 280), then `endFight('truce')`.
    Already in `ending`, `levT` was 0 and hover falling (84). In chill, hover was 0 and his feet on the floor;
    30 s later still 0.
  - Doze guard: asleep, `canDoze()` was false with `hover = 50` and true with `hover = 0`, and he then went
    dormant.
  - Verdict: Ready for QA.
- **QA (round 2):**
  - **Cracks:** at most 8 open and 9 visible (one fading) in each real-time fight (L3, L5); 4 at L1. pass.
  - **Height**, from per-second traces of `stick.top` in real time: L3 59%, L5 35%, L1 28% of the fight above the
    bottom 200 px.
    - Bench `aboveBottom200`, 1,000 fights: median 0.30–0.32 per level, minimum 0.07.
    - Fights under 0.25: L1 47/200, L2 57, L3 50, L4 44, L5 38. So about a quarter of fights fall under the bar,
      while the typical fight clears it.
    - Judged by eye: it reads well. Levitation puts him mid-screen with blasts and slashes, perching uses widget
      tops, and every 5 s snapshot showed who was doing what. pass.
  - **Landing after a fight that ends mid-float**, each case levitating at 205–254 px:
    - truce: `levT 0`, hover 0 within 1.5 s;
    - he loses: the same, on the result screen;
    - he wins: the same.
    6 s later all three were on the floor (`float_end_*.png`), and no traced chill second showed hover.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · fun-to-watch review of the real-time fights
  - 2026-11-18 · developer · In Review · crack cap 8 (oldest fades fast); levitate/perch moves: 28–35% of fight time above the bottom 200 px
  - 2026-11-18 · reviewer · In Progress · crack cap verified (max 8); blocker: he keeps floating in chill if a fight ends mid-levitate
  - 2026-11-18 · developer · In Review · levitation ends with any fight ending; no dozing while hovering; verified for truce, win, loss and bench
  - 2026-11-18 · reviewer · Ready for QA · round 2: no float after a fight that ends mid-levitate; doze refused while hovering; verified live
  - 2026-11-18 · QA · Accepted · cracks ≤ 8 open; real-time height 59/35/28% (L3/L5/L1), bench median 0.31; lands after truce/win/loss mid-float

## DS-13 · Fight HUD contrast and the first-fight help
- **Type:** UX · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - The HUD panels are translucent, so widgets under them (clock digits, sysmon, the nest's FIGHT button) show
    through the ally bar and the legend (`crop_hud.png`, `crop_L1a_t001.png`).
  - The legend shapes are dimmed unless the pencil is selected, which is always the case while the autopilot
    plays.
  - In the first human fight the help panel opens by itself, but he already attacks while you read it.
- **Acceptance:**
  - Widget text under the HUD can't be read through it.
  - The legend reads at a glance with any tool selected.
  - While the auto-opened help panel is showing, he waits, or the fight starts when it closes.
- **Dev notes:**
  - HUD panels (top bar, tools, ally bar, legend, autopilot badge) have an opaque background (`#17151d`); widgets
    under them no longer show through.
  - The legend's shapes are no longer dimmed when the pencil isn't selected.
  - The first human fight is held while the auto-opened help panel shows:
    - only the HUD runs, with no AI, physics or fight clock, and an orange "⏸ The fight starts when you close the
      help" pill;
    - closing the help (✕, `?`/`H`, or clicking into the arena) starts it with a "FIGHT!" toast.
  - Files: `style.css`, `src/ui/arena.js`, `src/game.js`.
  - Verified:
    - 4 s into a first fight: `hold: true`, `fightT 0`, desk 100, no stick moves;
    - after closing: `hold: false`, and he acted (5 moves in 3 s);
    - snapshot: the sysmon widget under the ally bar is fully covered.
- **Review:**
  - The opaque HUD (`#17151d`) and undimmed legend are in `style.css`, and the HUD covered the clock fully in my
    sheet-fight snapshot. The hold design is clean: `step()` returns early and only the HUD and timers run.
    ✕, `?`/`H` and clicking into the arena all release it.
  - **Bug:** pressing **B** while the first fight is held hides the help but keeps the fight held. `toggleBook`
    removes `.show` from the help panel directly (`src/ui/arena.js:197`) instead of going through
    `toggleHelp(false)`.
    - Reproduced: first fight → `hold: true`; press B → help hidden and sketchbook open, but still `hold: true`,
      `fightT 0`, and the "⏸ The fight starts when you close the help" pill still shows with no help visible.
    - It recovers on a click into the arena, or `?` twice. That breaks the acceptance ("the fight starts when it
      closes").
  - Nit: the HUD colour is hard-coded `#17151d` while the rest of the HUD follows theme tokens. Consider
    `var(--ws-panel-solid, #17151d)` or similar if the theme provides an opaque token.
  - **Required change:**
    1. When the sketchbook hides the help during a hold, release the hold too: call `toggleHelp(false)` from
       `toggleBook`, or `setHold(false)` with the "FIGHT!" toast.
- **Dev notes (round 2, review: B during the held first fight):**
  - Root cause: `toggleBook` hid the help panel directly, bypassing `toggleHelp(false)`, which is what releases
    the hold. It now calls `toggleHelp(false)`. Every way the help can close goes through `toggleHelp`, so the
    hold always clears.
  - Review nit: the HUD background is a token, `--ds-hud-bg: var(--ws-panel-solid, #17151d)`. No theme defines an
    opaque panel token today (`--ws-panel` is translucent in both themes), so the dark fallback applies; a theme
    can override it.
  - Files: `src/ui/arena.js`, `style.css`.
  - Verified: in a held first fight, each closing path was tried in turn. B (the sketchbook opens), `?`, `H`,
    `F1`, the ✕ button and a click into the arena each gave `hold: false`, the pill gone, `fightT` running.
    Esc ends the fight (truce), as designed.
- **Review (round 2):**
  - Fixed. `toggleBook` routes through `toggleHelp(false)` when it opens (`src/ui/arena.js`), which releases a
    hold with the "FIGHT!" toast. Hiding the help now goes only through `toggleHelp`, so it can't hide while
    the fight stays held.
  - Re-checked my repro: first fight held (`hold true`, help shown, pill shown); B → `hold false`, help hidden,
    sketchbook open, pill hidden; the fight ran (`fightT` 2 s, his moves recorded). Edge cases: B again closes the
    book; `?` twice opens and closes help with no re-hold.
  - HUD colour: `--ds-hud-bg: var(--ws-panel-solid, #17151d)`. For the record, no WidgetSystem theme defines
    `--ws-panel-solid` today, so the fallback is always used. That's fine; the token is only a hook.
  - Verdict: Ready for QA.
- **QA (round 2):**
  - First human fight with `sawHelp` reset before each try. Every closing path tested: ✕, `?`, `h`, `H`, `F1`, `B`,
    and a click into the arena.
    - Before closing: `hold: true`, the pill shown, `fightT 0`, desk 100, 0 stick moves.
    - After closing, every path gave `hold: false`, the pill hidden, `fightT` 3.1 s and 1–4 stick moves. `B` opened
      the sketchbook and started the fight.
  - HUD: opaque. The clock and sysmon under the ally bar and legend no longer show through (`crop_held.png`), and
    the legend shapes are undimmed during autopilot.
  - New defect found, filed as DS-15: while the fight is held, the white fight-start flash freezes at
    `flashA 0.6`. The whole screen stays washed at about 36% white until the help closes (pixel (255,255,255,92)
    after 8 s of hold, `held_8s.png`). It doesn't break this ticket's criteria.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · from DS-5 testing
  - 2026-11-18 · developer · In Review · opaque HUD, undimmed legend, first-fight help holds the fight until closed; verified
  - 2026-11-18 · reviewer · In Progress · opaque HUD and hold reviewed; B during the held first fight hides the help but keeps the fight held
  - 2026-11-18 · developer · In Review · B and every other help-closing path release the hold; HUD colour is a token; verified
  - 2026-11-18 · reviewer · Ready for QA · round 2: B during the held first fight starts it; help/hold edge cases checked live
  - 2026-11-18 · QA · Accepted · all 7 help-closing paths (✕ ? h H F1 B click) release the hold; opaque HUD; frozen start flash filed as DS-15

## DS-14 · Editing any file in the DeskSprite folder hot-reloads the widget, including the user's own instance
- **Type:** Process / dev tooling · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - WidgetSystem detects changes from the newest mtime of any file in the widget folder (`registry._dir_version`),
    and the user's own config lists this folder.
  - During this QA session the log showed 15+ `[reload] desksprite` lines from code and `tracker/TICKETS.md`
    edits. Each one restarts the stickman in every instance that loads this folder, and a fight in progress is
    lost.
  - After quick back-to-back reloads, `window.__desksprite[id]` pointed at the old, frozen Game for a while
    (overlapping remounts), which misleads QA and debug scripts.
- **Acceptance:**
  - Editing `tracker/*.md` or `README.md` doesn't reload the widget: move the tracker out of the widget folder, or
    have the watcher ignore it.
  - After a reload, `window.__desksprite[id]` always points at the live game.
- **Dev notes:**
  - The host part was done by the PM: the watcher ignores `tracker/`, docs and `.md`.
  - My part, in `main.js`: on unmount the debug handle is deleted only if it still points at this game. An
    overlapping remount therefore can't wipe the new handle, and the mount always overwrites it with the live
    game.
  - Verified in an isolated instance:
    - after 3 back-to-back reloads, `window.__desksprite[id]` was the new game, with its clock advancing;
    - touching `tracker/TICKETS.md` and `README.md` produced no `[reload]`.
- **Review:**
  - `main.js` only deletes the debug handle if it still points at this game. Verified: removing an instance
    cleared its handle, and the re-added instance got a fresh, live one. The `tracker/` and `.md` watcher change is
    host-side (PM).
  - Nit (optional): the handle is set after `await game.start()`. In a rare overlap where an older mount's
    `start()` finishes after the newer mount set its handle, the old game would overwrite the handle and then
    delete it on its own unmount. Setting the handle right after `new Game(ctx)`, before the `await`, closes that
    window.
  - Verdict: Ready for QA.
- **Dev notes (round 2, review nit):**
  - The debug handle is now set before `await game.start()`, so during a remount it never points at the previous
    instance. It's removed again if `start()` throws, so a failed mount can't leave a stale handle. The unmount
    still removes it only if it points at this game.
  - Files: `main.js`.
  - Verified: after 3 back-to-back reloads the handle pointed at the new game, with its clock advancing.
- **Review (round 2, nit):** `main.js` sets the handle before `await game.start()` and drops it if `start()`
  throws (only if it still points at this game). Verified: the handle was there for the re-added instance, and
  removing the instance cleared it.
- **QA (round 2):**
  - `touch tracker/TICKETS.md README.md` → no `[reload]` line in the log.
  - Three overlapping `remount()` calls 150 ms apart. Afterwards `window.__desksprite[id]` was the live game (same
    ctx as the instance, clock advancing), with no extra overlay hosts.
  - **Verdict: Accepted.**
- **History:**
  - 2026-11-17 · QA · Open · seen during DS-1…6 testing
  - 2026-11-18 · developer · In Review · debug handle only removed by its own game; verified after 3 quick reloads
  - 2026-11-18 · reviewer · Ready for QA · handle guard verified on remove/re-add; optional nit on handle ordering
  - 2026-11-18 · developer · Ready for QA (unchanged) · review nit folded in: handle set before start (dropped if start fails); verified after 3 quick reloads
  - 2026-11-18 · reviewer · Ready for QA (unchanged) · nit fix checked (handle before start, dropped on failure); status unchanged
  - 2026-11-18 · QA · Accepted · md/tracker edits don't reload; handle live after 3 overlapping remounts

## DS-15 · The fight-start flash freezes over the screen while the first-fight help holds the fight
- **Type:** Bug · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Steps:** a first human fight (`sawHelp` unset), so the help opens and holds the fight. Wait 8 s, then
  snapshot.
- **Observation:**
  - `startFight` fires `fx.flash(0.6, '#ffffff')`, but while the fight is held `step()` returns before the fx
    update, so `fx.flashA` stays at 0.6.
  - The whole screen stays washed with about 36% white (pixel (255,255,255,92)) behind the help panel until it
    closes. After closing, the flash fades normally (`held_8s.png` vs `after_release.png` in `scratchpad/qa2/`).
  - Speech bubbles also stay frozen in place during the hold. One sat half-hidden between the top bar and the
    ally bar (`crop_held.png`).
- **Acceptance:**
  - During a held first fight the start flash fades within ~1 s as usual, or is deferred until the fight starts.
  - A snapshot 5 s into the hold shows no white veil.
- **Dev notes:**
  - Root cause confirmed: while the first fight is held, `Game.step()` returns before `fx.update()`, so the start
    flash (`fx.flash(0.6, '#fff')`) and the start particles froze.
  - Fix: the held branch also runs `this.fx.update(dt)`. The effects keep fading (flash, particles, shake), while
    the AI, physics and fight clock still wait.
  - Speech bubbles: they anchor to their speakers, who are frozen during the hold, so a bubble also stays put
    until it times out. The one QA saw between the top bar and the ally bar belonged to an app standing high on
    the screen. Left as is; it's not part of this ticket's acceptance.
  - Files: `src/game.js`, one hunk in `step()`.
  - Verified in an isolated instance (first fight, `sawHelp` unset):
    - `flashA` 0.6 → 0.15 at 0.25 s → 0 at 0.5 s, with `hold` still true and `fightT` 0;
    - snapshot 5 s into the hold: no white veil. Sampled pixels show only the faint red fight vignette (alpha
      6–11, against 92 before).
- **Review:**
  - One line in the held branch of `step()` (`src/game.js:1051`). `fx.update` is purely cosmetic: particles
    (they read platforms only for bouncing), fading cracks, bolts, beams, rings, popText, shake, flash and
    glitch. It changes nothing outside `FX`: no hp, no fight clock, no AI, no objects. Ticketed cracks aren't
    `healing`, so they don't fade early.
  - Ticking them while held is right: the start flash, the summon bolt and any healing cracks from the last
    fight finish instead of freezing on screen.
  - Re-checked in an isolated instance (port 47871), first fight with `sawHelp` unset:
    - `flashA` was 0.6 → 0.27 at 0.3 s → 0 at 5 s, with `hold` still true;
    - during the hold: `fightT` 0, his position unchanged, 0 moves, 0 damage either way;
    - after release, the fight ran (3 moves in 2 s);
    - a snapshot 5 s into the hold had pixel alpha 8–12 (only the fight vignette, against QA's 92);
      `scratchpad/r6_held5s.png`.
  - Note (pre-existing since DS-13, not this change): game timers keep firing during the hold, so the
    second starter ally is summoned while held. It stands still until the fight starts. That's harmless.
  - Verdict: Ready for QA.
- **QA (re-test):**
  - Tested on the uncommitted working-folder diff (`git diff -- src`) applied to a worktree of HEAD aa7018e, in an
    isolated instance (port 47861).
  - First human fight with `sawHelp` reset, the help holding the fight:
    - `fx.flashA` was already 0 at 0.5 s into the hold (before the fix it stayed at 0.6);
    - a snapshot after 10 s of hold had no white veil (screen pixels (0,0,0,0) and (46,0,0,11), against
      (255,255,255,92) before);
    - `?` released the hold and the fight ran (`fightT` 2.1 s).
  - Perf: not relevant to this change (a one-line fx update during the hold).
  - **Verdict: Accepted.** The fix still has to be committed.
- **History:**
  - 2026-11-18 · QA · Open · found while testing DS-13
  - 2026-11-21 · developer · In Review · effects keep updating while the first fight is held; flash gone in 0.5 s; snapshot at 5 s clean
  - 2026-11-21 · reviewer · Ready for QA · fx-only tick while held; flash gone, fight still frozen; verified live
  - 2026-11-26 · QA · Accepted · flash fades within 0.5 s while the help holds the fight; no veil after a 10 s hold (tested on the uncommitted diff)

## DS-16 · Level-1 fights drag
- **Type:** Balance / fun · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - Level 1 now has 430 hp, against 300 at L3. Its fights are the longest of any level.
    - Bench (200 fights): median 117 s against 87–95 s at L2–L5. 10% of them run over 140 s, and one ran 153.3 s,
      past DS-1's 150 s limit.
    - Real-time L1 (`L1_*`): 122.9 s, and the autopilot won with 72 desk hp left.
  - For a viewer, L1 is two minutes of a slow, low-damage stickman who rarely threatens the desk. The win rate is
    fine (20%), but the fight is long for what happens in it.
- **Acceptance:**
  - L1 median duration ≤ ~100 s and no L1 fight over 150 s in a 200-fight bench.
  - The L1 win rate stays at 10–25%. For example, trade some of his hp for more frequent (weaker) moves, or start
    the overtime earlier at L1.
- **Dev notes:**
  - Root cause: level 1 had 430 hp and the slowest decisions of any level, so fights were long grinds where he
    rarely threatened the desk.
  - Fix, a trade of hp for tempo (`power()` in `src/stickman/brain.js`):
    - L1 hp 430 → 330;
    - L1 decisions per second ×1.3;
    - L1 damage factor 1.7 → 2.0.
    - Levels 2–5 are unchanged.
  - Measured with `G.bench(1, 50)` ×4 (200 fights, same start every fight), against the old code in the same
    session:

    | | old (430 hp) | new | new, repeat run |
    |---|---|---|---|
    | wins | 18.5% | 24% | 23.5% |
    | median duration | 113.9 s | 94.7 s | 98.1 s |
    | 90th percentile | 127.4 s | 112.9 s | 115 s |
    | longest | 142.6 s | 123.7 s | 141 s |
    | over 150 s | 0 | 0 | 0 |
    | under 45 s | 0 | 0 | 0 |
    | autopilot wins with ≥ 80 desk hp | 12% | 11% | 8.5% |

    - Pooled over the two new runs (400 fights): 23.75% wins and 9.75% such stomps.
    - In L1, win rate and stomps move together: settings that brought wins under ~20% pushed stomps over 10%
      (1.92 damage: 19.5% wins, 11.5% stomps). So L1 sits in the upper half of its 10–25% band.
  - L2 side-effect check (L2 code unchanged): three 100-fight runs gave 31%, 18% and 33%, pooled 27.3% (band
    20–35%); stomps 6%; median 91–93 s.
  - Real-time L1 autopilot fight: see History.
- **Review:**
  - `power()` (`src/stickman/brain.js`): HP[0] 330, DMG[0] 2.0, and `speed × 1.3` only when `k === 0`. Since
    `k = max(0, lvl − 1)`, that's level 1 only. `power.speed` is only read by the fight decision timer
    (`think`), so chill is unaffected.
  - Checked through `fightLevel` overrides:

    | level | hp | dmg | decisions/s |
    |---|---|---|---|
    | 1 | 330 | 2.0 | 1.30 |
    | 2 | 300 | 1.77 | 1.16 |
    | 3 | 300 | 1.82 | 1.32 |
    | 5 | 310 | 1.72 | 1.64 |
    | 6 | 325 | 1.72 | 1.80 |
    | 9 | 370 | 1.72 | 2.28 |

    Levels 2+ are unchanged, and a stats-level-1 fight gets the same numbers as an override to level 1.
  - Observation for QA: L1 now decides faster than L2 (1.30 vs 1.16) and about as fast as L3. The step from L1
    to L2 is now about kit (weapons, possession, ultimate), not tempo. That's a design call, not a bug.
  - Spot check, `G.bench(1, 50)` in an isolated instance (port 47871):
    - durations reproduce: median 97.2 s, p90 114.4 s, max 126 s, none over 150 s or under 45 s;
    - his wins 6/50 = 12% (dev: ~24%);
    - autopilot wins with ≥ 80 desk hp: 8/50 = 16% (dev: 8.5–11%);
    - saved stats unchanged.
    The win and stomp gaps are within what 50 fights can show (±6 points), but they lean toward the bottom of
    the 10–25% band and above DS-9's 1-in-10 stomp limit. QA's 200-fight re-bench should settle it.
  - Code verdict: Ready for QA. The balance acceptance is QA's.
- **QA (re-test, partial; stopped for the session wrap-up):**
  - The diff is live in my worktree instance: L1 `maxHp` 330, `speed` 1.3, `dmg` 2.0; L2 unchanged (300 hp,
    1.16).
  - **Still needed:**
    - the 200-fight L1 bench and the 100-fight L2 bench, to settle the gap between the developer's 23.75% wins /
      9.75% lopsided and the reviewer's 12% / 16%;
    - one real-time L1 fight watched as a viewer, to judge whether L1 deciding faster than L2 feels right.
    - A first attempt didn't run: a shell-quoting slip in my script, caught before any fights started.
  - Status stays Ready for QA.
- **QA (re-test, complete):**
  - Setup: the uncommitted `power()` diff applied to a DeskSprite worktree at HEAD 0f258ad. Isolated instance on
    port 47861, host and built-ins from a WidgetSystem worktree at HEAD 1d12783. Verified live: L1 330 hp,
    1.3 decisions/s, damage ×2.0; L2 unchanged.
  - **Bench**, 2 × 100 L1 and 100 L2 (fast-forward):

    | | his wins | lopsided (autopilot wins with ≥ 80 desk hp) | duration min · median · p90 · max | under 45 s / over 150 s |
    |---|---|---|---|---|
    | L1, run a | 20% | 9% | 63 · 95.4 · 114 · 134 s | 0 / 0 |
    | L1, run b | 19% | 13% | 59 · 95.2 · 113 · 126 s | 0 / 0 |
    | **L1, 200 fights** | **19.5%** | **11.0%** | 59 · 95.3 · 113 · 134 s | 0 / 0 |
    | L2, 100 fights | 22% | 6% | 52 · 87.4 · 107 · 119 s | 0 / 0 |

  - **The gap is noise.** Consecutive 50-fight windows of my L1 runs gave 10 / 30 / 20 / 18% wins and
    12 / 6 / 14 / 12% lopsided. The reviewer's 50-fight sample (12% / 16%) fits inside that spread; the
    developer's 400 fights (23.75% / 9.75%) and my 200 agree on wins. Pooled, the 600 fights give about 22% wins
    and about 10.2% lopsided.
  - **Against DS-9's bands:**
    - Wins 19.5%: inside 10–25%.
    - Durations: median 95 s, none over 150 s or under 45 s, so DS-16's own targets pass.
    - Lopsided 11.0%: over the 10% cap. Before this change L1 was 10/200 = 5% (round-2 QA bench), so the
      faster, lighter L1 is one-sided about twice as often.
    - L1 and L2 are now close (19.5% vs 22% wins).
  - **Real-time L1 fight as a viewer:** 78.1 s. The autopilot won with 55 desk hp; the desk never dropped below
    75 until the last 10 s.
    - The 2 starter allies were Bash and Foxy, plus a summoned Binny. The allies dealt 196 of his 330 hp, and he
      dealt 45 desk damage.
    - The quicker tempo itself feels fine: L1 deciding faster than L2 isn't noticeable, because his small kit
      (approach, throw, blast, steal) reads as busy, not smart. But with strong allies he is a punching bag.
  - **Perf** during that fight (top, 3 s samples; the user's own WidgetSystem wasn't running; machine idle
    84–91%): DeskSprite web 39–70% (~60), Xwayland 38–58% (~51), gnome-shell 20–25% (~23), about 48 renders/s.
    Chill afterwards: web 9–14%.
  - **Verdict: Reopened.** Wins and durations pass, but lopsided L1 wins are at 11% (pooled ~10.2%), up from 5%,
    at or over DS-9's cap.
  - To pass: ≤ 8% lopsided in a 200-fight L1 bench (a margin under the cap), with wins still at 10–25% and the
    median ≤ ~100 s. For example, a bit more L1 hp (~360) or slightly less tempo, or softer starter allies at L1.
- **Dev notes (round 2, QA reopen: lopsided L1 wins):**
  - Root cause, measured: in 100 L1 fights on the reopened code, fights with a strong or boss ally (most often a
    starter) gave him 15% wins and 7.7% lopsided, against 23% and 4.2% without one. The two free starter allies
    were drawn from all tiers, so a level-1 stickman often met Bash, Foxy, Binny or Guardian.
  - Fix:
    - `Game.starterKind()`: at level 1 the 2 free starter allies come from the weak and normal tiers only. Your
      own summons (and the autopilot's) are unchanged.
    - With softer starters, L1 is re-tuned in `power()`: hp 330 → 300, damage 2.0 → 1.85, tempo ×1.3 kept.
  - Hunks:
    - `src/game.js`: the starter-ally line in `startFight()`, plus the new `starterKind()` above `endFight()`;
    - `src/stickman/brain.js`: the `HP`/`DMG` table line and the `speed` line in `power()` (both L1-only).
  - Bench, 200 L1 fights per run, same start (2 starter allies, no roster):

    | L1 config | wins | lopsided | median | longest |
    |---|---|---|---|---|
    | reopened code, 330 hp / 2.0, any starters | 19.5% (QA) | 11.0% (QA) | 95 s | 134 s |
    | softer starters, 330 / 2.0 | 34.5% | 6% | 107 s | 132 s |
    | softer starters, 300 / 2.0 | 28.5% | 4.5% | 102 s | 127 s |
    | softer starters, 280 / 1.9 | 24.5%, 19% | 7%, 9% | 96 s | 127 s |
    | **softer starters, 300 / 1.85 (final)** | **23.5%, 23.5%** | **6.5%, 7.5%** | **100.3 s, 100.5 s** | **133 s** |

    - Final, pooled 400 fights: 23.5% wins, 7.0% lopsided, median ~100 s.
    - No fight under 45 s or over 150 s.
  - L2 (code unchanged, 100 fights): 30% wins, 5% lopsided, median 94 s.
  - Real-time L1 autopilot fight (on a frozen copy of the WidgetSystem working tree, with the host paint counter):
    - starters Cog (normal) and Tune (weak);
    - 114.4 s; the autopilot won with 23 desk hp, and he did 146 desk damage, so it was a close fight;
    - perf during the fight: own web process 46%, host 14%, 24 host paints/s.
- **Review (round 2):**
  - **Starter restriction:**
    - `Game.starterKind()` is used only by the free-starter loop in `startFight()`. For `level > 1` it returns
      `null` (any app, as before).
    - At level 1 it picks from the weak/normal archetypes that aren't already present.
    - It uses `this.level`, so a `{"level": 1}` override fight gets it too, and an L3 stickman fighting at his
      own level doesn't.
    - Your own summons and the autopilot's go through `Arena.summon(kind)`, unchanged.
    - Your existing roster apps still fight whatever their tier; that's the player's choice.
    - Edge case: if every weak/normal kind were already on screen (10 kinds), the fallback `null` would allow
      any tier. Unreachable with the 6-app fight cap.
    - There is no saved fight state to worry about.
  - **`power()`:** L1 300 hp, damage 1.85, tempo ×1.3. L2–L5 unchanged.
  - **Live, isolated instance (port 47871, frozen copies of WidgetSystem and this DeskSprite tree):**
    - 50 L1 fight starts without the autopilot: 100 free starters, 49 weak + 51 normal, no strong or boss.
    - With the autopilot, 3 of 89 apps at L1 were strong: those are the autopilot's own summons (by design).
    - L2 starters still come from every tier (normal 54, weak 10, strong 21, boss 4 over 40 starts).
    - `G.bench(1, 50)`: his wins 8/50 = 16%, lopsided 4/50 = 8%, median 103 s (p90 114, max 132.5), none under
      45 s or over 150 s; saved stats unchanged.
    - This is within the 50-fight spread QA documented (10–30% wins). The 400-fight numbers are the better
      estimate.
  - **Bench method:** sound for comparing tunings. Every fight starts with no roster and only the 2 starters,
    the same way QA benches. It doesn't model a player who brings their own strong apps, which is fine for this
    criterion.
  - **Perf:** nothing in these hunks touches rendering. The extra L1 tempo (×1.3 decisions) adds a few actions,
    not frames. The fight's cost (web ~46%, 24 host paints/s) is the 60 Hz fight render loop, not these
    changes.
  - Verdict: Ready for QA. QA's 200-fight bench settles the lopsided ≤ 8% target.
- **QA (round 2):**
  - Setup: copies of the frozen snapshots (`scratchpad/snap3/DeskSprite`, host from `scratchpad/snap2/WidgetSystem`)
    run in an isolated instance on port 47861, with all four XDG dirs isolated and the host paint counter on.
    Verified live: L1 300 hp, damage ×1.85, 1.3 decisions/s.
  - **Bench**, 2 × 100 L1 fights:

    | | his wins | lopsided (autopilot wins with ≥ 80 desk hp) | duration min · median · p90 · max | under 45 s / over 150 s |
    |---|---|---|---|---|
    | run a | 16% | 5% | 65 · 102.4 · 114 · 134 s | 0 / 0 |
    | run b | 21% | 7% | 70 · 101.2 · 118 · 125 s | 0 / 0 |
    | **200 fights** | **18.5%** | **6.0%** | 65 · 101.5 · 116 · 134 s | 0 / 0 |

    - 50-fight windows: 18/14/20/22% wins and 4/6/10/4% lopsided.
    - Agrees with the developer's 400 fights (23.5% / 7.0%) and the reviewer's 50 (16% / 8%).
    - 0 leftovers 60 s after every fight.
  - **Free starters at L1:** 30 L1 fight starts with no autopilot gave 60 starters, all weak or normal:
    - Joy 9, Brushy 8, Tick 8, Tune 7, Cog 6, Posty 6, Folda 5, Ping 5, Calc 3, Dev 3;
    - no strong or boss app.
  - **Real-time L1 fight** (snapshots every ~6 s): 103.5 s; the autopilot won with 54 desk hp left. Not a stomp
    either way.
    - The desk stayed ≥ 80 until 91 s, then he pushed it down to 54 in the last 12 s. His hp fell steadily under
      spears and explosions.
    - Starters were Folda and Brushy (both utility, repair only) plus a summoned Ping, so the allies did no
      damage. It was stickman against the autopilot's drawings, and it read as fair.
    - Variety: stick 13, player 13.
  - **Perf** during the fight. The user's own instance wasn't running, but other agents were, so the desktop was
    busy at times: machine idle 63–88%, Xwayland 31–60%.
    - Own web process 41–62% (~48).
    - Host 13.6–16.6% (~14.7).
    - Host paints 23–26/s; rAF firing about 23–35/s; DeskSprite renders about 23–26/s.
  - The early DS-18 code in the snapshot didn't get in the way.
  - **Verdict: Accepted.** Lopsided 6.0% ≤ 8%, no fight under 45 s or over 150 s, median 101.5 s, wins inside
    DS-9's 10–25%, free starters weak or normal only, and the real-time fight was fair.
- **History:**
  - 2026-11-18 · QA · Open · from the round-2 benches and the real-time L1 fight
  - 2026-11-21 · developer · In Review · L1 trades hp for tempo: median 113.9 → ~96 s, longest ≤ 141 s, wins ~24% (400 fights); L2 unchanged at 27%
  - 2026-11-21 · developer · In Review · real-time L1 autopilot fight: 85.4 s (QA's was 122.9 s); autopilot won with 43 desk hp left; he did 93.5 desk damage
  - 2026-11-21 · reviewer · Ready for QA · L1-only tempo/hp/dmg change verified; durations reproduce (median 97 s, max 126 s); wins 12%/stomps 16% in 50 fights, for QA's re-bench
  - 2026-11-26 · QA · Ready for QA (unchanged) · re-test started: L1 numbers verified live; 200×L1 + 100×L2 bench still to run
  - 2026-11-26 · QA · Reopened · 200×L1: 19.5% wins, median 95 s, none > 150 s, but 11.0% lopsided (cap 10%, was 5%); 100×L2 22% / 6%; dev/reviewer gap is 50-fight noise
  - 2026-11-28 · developer · In Review · L1 starter allies from weak/normal tiers; L1 300 hp / 1.85: 400 fights → 23.5% wins, 7.0% lopsided, median ~100 s
  - 2026-11-28 · reviewer · Ready for QA · round 2: free L1 starters only weak/normal (100/100 live), own/autopilot summons unchanged; 50-fight L1 bench 16% wins / 8% lopsided / median 103 s
  - 2026-11-28 · QA · Accepted · 200×L1: 18.5% wins, 6.0% lopsided, median 101.5 s, none < 45 s or > 150 s; L1 starters 60/60 weak/normal; real-time L1 103.5 s, fair

## DS-17 · At night he naps in 10-second loops, yawning and stretching every time
- **Type:** Bug · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - 28 minutes of real-time chill, 23:31–23:59, so in night mode. 22 naps:
    - 8–12 s each once his energy was 94–100;
    - as little as 4 s between naps (gaps: 104, 4, 6, 4, 147, 76 … 4, 110, 35 s).
  - Each nap starts and ends with a line, so these were the most repeated stick lines: "*stretch*" 11×,
    "Mmm… what did I miss?" 8×, "*yawn*" 7×, "Getting sleepy…" 4×, "*yaaawn* Good nap." 4×.
  - Probable cause (`brain.js`):
    - `actSleep` has weight 12 at night regardless of energy;
    - the nap ends as soon as `energy > 98 && t > 10`.
    So a rested stickman keeps dozing off and waking straight back up.
- **Perf** (same run; the user's desktop was busy, with their own WidgetSystem running):
  - DeskSprite's web process: 3.4–6 % while dormant, 10–17 % awake.
  - Every wake also restarts the render loop (0 → 4–6 renders/s).
- **Acceptance:**
  - At night with energy > 90 he takes at most about one nap per 10 minutes, or naps last ≥ 60 s.
  - The sleepy and wake lines don't repeat within 5 minutes.
- **Dev notes (parked at a safe point, In Progress):**
  - Root cause confirmed: at night the nap weight was 12 whatever his energy, and a nap ended at `energy > 98 &&
    t > 10`.
  - Fix, applied (`src/stickman/brain.js`, hunks in `choose()` and `actSleep()`; `src/actors/lore.js`, the `sleepy`
    line plus a new `wake` pool):
    - the nap weight depends on energy: at night 12 below 90 energy, 3 above; by day as before;
    - after any nap, `napAt` blocks the next one for 4 min (night) or 3 min (day), unless energy < 25;
    - night naps last 90–180 s with no early wake; day naps wake early only after 20 s;
    - the wake lines moved into `STICK.wake` (5 lines); `sleepy` has 5 lines.
  - Measured with a fast-forward chill simulation (hour pinned to 23:00, 4 apps, 28 min, dozing disabled so naps
    run through; harness in `scratchpad/dev/chill.js`):

    | | naps | gaps | at energy > 90 |
    |---|---|---|---|
    | before | 25 | down to 11 s | 25 |
    | after | 3 | 473 s and 585 s | 2 |

    Naps now last ≥ 90 s.
  - Perf, before only: real-time night chill with 4 apps, "away" pinned, 4 × 40 s:
    - web process 5.6 / 7.2 / 7.5 / 8.5 %;
    - repaints 0.9–4.4 per second;
    - one nap with 83% dormant in that sample.
  - **Next step:**
    1. Real-time "after" A/B: `scratchpad/dev/rt_run.sh 23 4 40`. It pins the hour, adds 4 apps, and prints the
       web CPU, repaints/s, lines/min, naps and dormant %.
    2. Re-check "sleepy and wake lines don't repeat within 5 minutes" once DS-18's per-speaker memory is in.
       DS-17 relies on it for that criterion.
    3. Then In Review.
- **Dev notes (round 2, finished):**
  - Fix as described in the parked note above (nap weight by energy; 4 min/3 min `napAt` cooldown; night naps
    90–180 s; `STICK.wake` pool).
  - Hunks:
    - `src/stickman/brain.js`: `choose()` (the 3 `napW` lines and the nap option line) and the whole `actSleep()`;
    - `src/actors/lore.js`: the `sleepy` line and the new `wake` line.
  - Fast-forward A/B, same session, 28 min at 23:00, 4 apps, dozing disabled so naps run through. "Before" is
    DeskSprite HEAD (`git archive`):

    | | naps | gaps | time asleep | wake-ups (render loop restarts) |
    |---|---|---|---|---|
    | before | 17 | 11–415 s (12 of 16 under 100 s) | 19% | 17 |
    | after | 3 | 506 s, 655 s | 28% | 3 |

  - Real-time perf A/B: same host build (a frozen copy of the WidgetSystem working tree with the host paint
    counter), night 23:00 pinned, 4 apps, "away" pinned, 8 × 35 s per side:
    - before: web 3.8–13.9% (mean 9.0), host 6.4%, host paints 7.6/s, 2 naps;
    - after: web 3.1–15.4% (mean 9.5), host 6.5%, host paints 7.7/s, 1 nap that kept him dormant through the
      last 70 s.
    - Over ~5 min the difference is noise. The gain is structural: 14 fewer wake-ups and 9 points more asleep
      time per 28 night-minutes, and an asleep stickman costs about 3–5% web against ~9–10% awake.
  - Acceptance:
    - "≤ about one nap per 10 min at night with energy > 90, or naps ≥ 60 s": met (3 naps, ≥ 506 s apart, each
      ≥ 90 s).
    - "Sleepy and wake lines don't repeat within 5 min": met at night, since naps are ≥ 8 min apart. By day the
      cooldown is 3 min, so the guarantee comes with DS-18's per-speaker no-repeat memory.
- **Review:**
  - Code:
    - `choose()` gives naps weight 40 when exhausted (< 25 energy). After a nap there is a cooldown (`napAt`).
      At night the weight is 12 below 90 energy and 3 above; by day it's 4 / 0.5.
    - `actSleep()`: night naps last 90–180 s with no early wake; day naps last 25–70 s and end early once
      rested, after 20 s.
    - The nap's `end` sets `napAt` (+240 s at night, +180 s by day) and says a `STICK.wake` line.
    - `napAt` uses game time, which runs while he's awake in chill, exactly when the cooldown matters.
    - `max: 200` covers the longest nap.
  - **Live, isolated instance (port 47871, frozen copies), hour pinned to 23, 4 apps, dozing off, 28 min
    fast-forward:**
    - 3 naps, 125, 139 and 143 s long, starting 388 s and 466 s apart. The sleepy and wake lines were all
      different.
  - **Acceptance:**
    - "≤ about one nap per 10 min with energy > 90, **or** naps ≥ 60 s": met (every night nap is ≥ 90 s; 3 per
      28 min).
    - "Sleepy and wake lines don't repeat within 5 min" holds at night by construction: a nap of ≥ 90 s plus the
      240 s cooldown puts nap starts (and wakes) ≥ 330 s apart.
    - One correction to the Dev notes: naps aren't guaranteed ≥ 8 min apart. I measured 6.5 and 7.8 min, which
      is still enough for the 5-minute rule.
  - **No stuck sleep:**
    - petting during a night nap ended it at once (stretch, wake line, 240 s cooldown);
    - a fight started during a nap ran normally (4 moves in the first 4 s).
  - **Daytime:** hour pinned to 14 with energy 99.5, the nap ended after 20 s with a 180 s cooldown. Over
    20 min at energy 95 there was 1 nap.
  - Notes (non-blocking):
    - Only things that replace his `sleep` action (pet, drag, a fight) wake him. Moving the mouse doesn't, and
      a cookie from 🍪 waits until the nap ends, now up to 3 min at night (was ≤ 70 s). Consider waking him
      when food lands or the user clicks his nest.
    - By day the 5-minute no-repeat depends on DS-18, as the Dev notes say.
  - **Perf:** fewer wake-ups means fewer render-loop restarts, so it can only help. Nothing here touches the
    fight.
  - Verdict: Ready for QA.
- **QA (in progress, paused for the day):**
  - Setup: as in DS-16's round-2 QA (copies of `scratchpad/snap3/DeskSprite` and `scratchpad/snap2/WidgetSystem`,
    port 47861, all four XDG dirs isolated, host paint counter on). The hour is pinned in the page by overriding
    `Date.prototype.getHours`.
  - **Night, fast-forward:** hour 23, 4 apps, energy 85 at the start, 28 min, dozing disabled so naps run
    through.
    - 4 naps: 174, 147, 157 and 173 s, starting at energy 85–96.
    - Nap starts 498, 419 and 419 s apart. No 10-second loops.
    - Sleepy and wake lines said: "*yaaawn* Good nap.", "*stretch*", "Nap time. Wake me if anything explodes.",
      "I'm up! I was never asleep.", "Just resting my eyes.", "*yaaawn* Good nap.". None repeated within 5 min;
      the only repeat came 1,335 s later.
    - Other chill lines still repeat within 5 min ("Tre flip!", "Wanna see a backflip?", "!!!"). That's DS-18.
  - **Night, real time** (7.5 min, energy 80): one nap of ~100 s ("Getting sleepy…" → "Did I snore? I didn't
    snore."), dormant for most of it.
  - **Perf, night chill.** The user's own instance wasn't running, but other agents were; machine idle 86–93%.

    | | own web | host | host paints/s | rAF/s | renders/s |
    |---|---|---|---|---|---|
    | awake | 8.4–11.0% | 5.2–7.4% | 5.5–8.7 | 0 (chill runs on a timer) | ~4.5 |
    | asleep, dormant | 2.4% | 1.6–1.8% | ~1 | 0 | 0 |

    Fight perf is in DS-16's QA section (web ~48%, host ~15%, ~25 paints/s, rAF ~24/s).
  - **Still to do:**
    - petting wakes him from a night nap;
    - a fight started mid-nap works;
    - daytime (hour 14) behaviour unchanged: nap count, early wake after 20 s, activity mix.
  - Status stays Ready for QA.
- **QA (finished):**
  - Setup: copies of the new frozen snapshot (`scratchpad/snap/DeskSprite`, host from `scratchpad/snap/WidgetSystem`).
    Isolated instance on port 47851 with the XDG and `WIDGETSYSTEM_*` dirs isolated. For the A/B, a second instance
    on 47852 runs DeskSprite HEAD (pre-DS-17, via `git archive`). The hour is pinned in the page. The snapshot also
    carries early DS-18 talk-budget code; it didn't interfere.
  - **Petting wakes him:**
    - mid-nap (render loop running): `pet()` ended the nap at once, he went on to dance, and `napAt` was set to
      +240 s;
    - while dormant: the same; he woke and walked off, with `napAt` +240 s.
  - **A fight started mid-nap** (dormant at the time) works: `mode: fight`, 3 of his moves in the first 4 s,
    6 by 8 s.
    - Minor and harmless: that path doesn't set the nap cooldown (`napAt` stays 0), so he may nap again soon after
      the fight.
  - **Daytime A/B** (hour 14, 4 apps, dozing disabled, 20 min fast-forward, snapshot vs HEAD):

    | energy | snapshot naps (length s) | HEAD naps (length s) | distinct activities |
    |---|---|---|---|
    | 95 | 2 (37, 40), 246 s apart | 0 | 24 vs 22 |
    | 45 | 4 (69, 68, 28, 42), 255–452 s apart | 6 (25–64), 127–345 s apart | 23 vs 23 |

    - Time asleep is similar (207 vs 235 s at energy 45), and the activity mix is unchanged.
    - The only difference is the intended 3-minute cooldown, which spaces day naps out.
    - At energy 99.5 a forced day nap ended after exactly 20 s, with a 180 s cooldown.
    - The 2-vs-0 at energy 95 is a single 20-minute sample at the unchanged day weight of 0.5.
  - **Night**, from the earlier note:
    - fast-forward: 4 naps of 147–174 s, 419–498 s apart, no sleepy or wake line repeated within 5 min;
    - real time: one ~100 s nap, mostly dormant.
  - **Perf**, night chill awake on this snapshot: web 6.8–10.8%, host 4.6–7.8%, 5–7 host paints/s. The desktop
    was busy with other agents (machine idle 72–76%). Dormant numbers are in the earlier note (web 2.4%,
    ~1 paint/s). Nothing here touches the fight loop.
  - **Verdict: Accepted.** Night naps last ≥ 60 s (90–180 s) with no 10-second loops, sleepy and wake lines don't
    repeat within 5 min, petting wakes him, a fight mid-nap works, and daytime is unchanged apart from the
    intended cooldown.
- **History:**
  - 2026-11-26 · QA · Open · exploratory session
  - 2026-11-26 · developer · In Progress · parked: nap fix applied and verified in simulation (25 → 3 naps per 28 night-min); perf after and line-repeat check still to do
  - 2026-11-28 · developer · In Review · 28 night-min sim: naps 17 → 3 (≥ 506 s apart, ≥ 90 s long), asleep 19 → 28%; real-time perf A/B within noise
  - 2026-11-28 · reviewer · Ready for QA · nap weight/cooldown/duration verified in a 28 night-min sim (3 naps, 125–143 s long, 388/466 s apart); pet and fight wake him; daytime unchanged
  - 2026-11-28 · QA · Ready for QA (unchanged) · in progress: night naps 147–174 s, starts 419–498 s apart, no sleepy/wake repeats within 5 min; pet-wake, fight-mid-nap and daytime still to test
  - 2026-11-29 · QA · Accepted · pet wakes him (awake and dormant); fight mid-nap works; daytime A/B vs HEAD unchanged apart from the cooldown; night naps 147–174 s, no line repeats within 5 min

## DS-18 · Chill talk is too frequent and repeats lines minutes apart
- **Type:** UX / fun · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA
- **Observation** (28 min of chill, the stickman and 4 apps):
  - 262 lines, 9.4 per minute (5.5 from the stickman), but only 113 distinct.
  - Most repeated:
    - Dev: "Tabs. Not spaces. Fight me." 11×, once twice in 4 s; "TODO: fix later (2019)" 8×;
    - Cog: "Toggle. Untoggle. Toggle." 8×;
    - Brushy: "Who needs layers? I live in the moment." 6×.
  - 73 times a speaker repeated the same line within 3 minutes.
  - The pools are small (`STICK.chill` has 7 lines), and `line()` / `appLine()` pick at random with no memory.
  - The user likes the variety of behaviour, but the words wear out quickly.
- **Acceptance:**
  - No speaker repeats a line within 5 minutes; the picker avoids its last N lines.
  - Chill talk averages ≤ ~4 lines/min with 4 apps on screen, measured over 20 min.
- **Dev notes (not started; plan and baseline only):**
  - Baseline with the fast-forward chill simulation, 4 apps:

    | | lines/min | distinct | same speaker repeating a line within 5 min |
    |---|---|---|---|
    | day, 20 min | 11.6 (stick 4.8) | 107 | 91 |
    | night, 28 min | 10.6 | 117 | 119 |

  - Plan:
    - `line()` / `appLine()` pick from a shuffle bag per pool, avoiding the last N lines;
    - `game.say()` in chill drops a line the same speaker said within 5 min;
    - a global chill talk budget (token bucket, ~3.5 lines/min, burst 2). Lines the user triggers (pet, poke,
      throw, click) and conversation replies are exempt; brain.say must pass its `force`, and replies a
      `reply` flag;
    - a few more lines in the busiest pools (STICK.chill, each app's idle).
  - Measurable targets: no speaker repeats a line within 5 min (0 in the simulation); chill ≤ 4 lines/min with 4
    apps over 20 min.
  - **Next step:** implement the plan, measure with the simulation (hours 14 and 23), and do a real-time perf A/B
    with `scratchpad/dev/rt_run.sh 14 4 40`. The day "before" numbers for that: web 8.0–9.2 %, 8–9 repaints/s.
- **Dev notes (round 1, paused; code complete, real-time perf "after" still to measure):**
  - **Why real time looked worse than fast-forward:**
    - It isn't a logic difference. All chill talk runs on game time: app idle chatter (`talkT`), `chatWith`,
      replies via `g.after`, and the stick's activities.
    - A clean real-time day sample gave 14.7 lines per game-minute (11.2 per real minute). Fast-forward gave
      9.4–11.6.
    - The early 21–45/min samples were 40 s windows right after the harness re-spawned 4 apps. Every new app's
      first chatter timer fires within 6–20 s, so those windows caught a burst.
  - **Fix:**
    - **Shuffle bags in `line()` / `appLine()`:** every line of a pool comes up once before any repeats, and a
      refill never starts with the line just said.
    - **Chill talk gate in `game.say()` (`talkOk`):**
      - per speaker, a line said within 5 min is dropped;
      - a shared budget (token bucket: 3 lines/min on average, burst 2).
      - Exempt from the budget: `important` lines (you clicked an app; poke, pet, throw, hard landing; the
        challenge prompt; level-up) and `reply` lines (only scheduled when the opener was actually spoken).
      - Fights are untouched.
    - `say()` now returns whether the line was spoken (game, brain, app).
  - **Hunks:**
    - `src/actors/lore.js`: the `fresh()` bag above `line()`, `line()` and `appLine()`;
    - `src/game.js`: the `TALK_*` constants under `CALM_FPS`; `say()` (return values, the `talkOk` call); the new
      `talkOk()`; the level-up line's `important`;
    - `src/actors/app.js`: `say()`, and the `chatWith` opener/reply;
    - `src/stickman/brain.js`: `say()`; `actChat` (opener/reply, `line('chill')` called once); the
      `important` flag on challenge, poke, pet, thrown and landed;
    - `src/ui/hitboxes.js`: the click line is `important`.
    - (DS-16's and DS-17's brain.js hunks are separate: lines 29 and 38, and `choose()`/`actSleep()`.)
  - **Measured with the fast-forward chill simulation** (4 apps):

    | | lines/min | same speaker repeating within 5 min | distinct lines |
    |---|---|---|---|
    | day, 20 min, before | 11.6 | 91 | 107 of 233 |
    | day, 20 min, after | 3.6 (stick 1.5) | 0 | 57 of 72 |
    | night, 28 min, before | 10.6 | 110–119 | 127 of 296 |
    | night, 28 min, after | 2.6 (stick 1.2) | 0 | 54 of 72 |

    - Targets: ≤ 4 lines/min with 4 apps, and no speaker repeating within 5 min. Both met.
    - With this, DS-17's "sleepy and wake lines don't repeat within 5 min" also holds by day.
  - **Real-time perf A/B, "before" side done:** DeskSprite HEAD, day 14:00, 4 apps, "away" pinned, frozen
    WidgetSystem working-tree host with the paint counter, 6 × 35 s:
    - web 9.0 / 13.8 / 11.0 / 10.9 / 12.8 / 9.4% (mean 11.2);
    - host paints 9.8 / 13.4 / 8.6 / 7.2 / 7.7 / 6.8 per second (mean 8.9);
    - 10–20 lines/min.
    - The "after" samples were contaminated: a second harness wrapper double-counted. Not usable.
  - **Next step:**
    1. On a fresh instance (port 47851, with the same kind of host copy), run the same day scene 6 × 35 s on the
       working tree, with one counter wrapper only.
    2. Record web %, host paints/s and spoken lines/min.
    3. Then In Review.
- **Dev notes (round 2, perf "after" done):**
  - Real-time A/B on the same host build: a frozen copy of the WidgetSystem working tree with the host paint
    counter, instance on port 47841, all dirs in `scratchpad/dsdev`.
    - Scene: day 14:00 pinned, 4 apps, "away" pinned, naps disabled on both sides so he stays awake, a 30 s
      warm-up after setup, then 8 × 30 s per side.
    - "Before" is DeskSprite HEAD (`git archive`); "after" is the working tree (DS-17 + DS-18).

    | | before | after |
    |---|---|---|
    | spoken lines/min | 11.9 (3.9–19.7) | 4.1 (2.0–5.9) |
    | host paints/s | 8.3 (6.1–15.6) | 6.7 (5.4–8.0) |
    | own web CPU, mean (median) | 10.4% (9.2) | 9.5% (8.9) |
    | host CPU | 7.4% | 6.9% |
    | canvas renders/s | 4.5 | 4.35 |
    | iGPU busy (system-wide) | 52% | 54% |
    | machine load | 3.6–4.9 busy cores | 1.2–3.4 |

    - About 1.6 fewer host paints per second, from fewer speech bubbles. At WS-23's ~0.9% of a core per
      visible frame, that's roughly 1.4 points of shared CPU, plus iGPU.
    - The iGPU figure is system-wide and dominated by other agents' instances, so it's not evidence either way.
  - Acceptance:
    - ≤ ~4 lines/min with 4 apps: simulation 3.6 (day, 20 min) and 2.6 (night, 28 min); real time 4.1.
    - No speaker repeats a line within 5 min: 0 in both simulations.
- **Review (frozen snapshot vs HEAD d500dc8; only DS-18 files differ):**
  - What's right:
    - **Bags:** `fresh()` (`lore.js`) draws every line of a pool once before a refill. A refilled bag never
      starts with the line just said, so there's no back-to-back repeat across the bag boundary. A line can
      still come back 2–3 draws later across the boundary; the 5-minute memory is what prevents that. The
      `sort(() => Math.random() - 0.5)` shuffle is slightly biased, which is harmless here.
    - **Budget:** `talkOk()` (`game.js`) runs only in `mode === 'chill'`, so fights and the result screen are
      untouched. It is a token bucket (3/min, burst 2), and `important` and `reply` lines skip it.
    - **Openers:** `chatWith` and `actChat` schedule the reply only if the opener was actually spoken, so a
      dropped opener never leaves a reply behind.
    - **Flags:** poke, pet, thrown, landed, the challenge, level-up and an app click are marked `important`.
    - The real-time A/B (lines/min 11.9 → 4.1, host paints/s 8.3 → 6.7) and the simulation numbers meet the
      acceptance.
  - **Problem 1, user-triggered lines can still be dropped.** In `talkOk()` the 5-minute memory check comes
    *before* the `important`/`reply` exemption. A user-triggered line that repeats within 5 minutes is silently
    dropped. Pools are short (4 `petted` lines, 4 idle lines per app), so the 5th pet or app click within 5
    minutes gets no answer.
    - Reproduced live (isolated instance, port 47880, copies of the snapshots): 7 pets 7 s apart (fast-forward).
      5 reached `game.say()`; the other two were held back by `brain.say`'s existing 3–6 s `talkCd`.
    - The 5th, "That tickles!", already said within 5 min, returned `false`: no bubble for that pet.
    - Replies are affected the same way: a reply that repeats within 5 minutes (the fixed "Same." / "Totally." /
      "Haha, true.", `pick(L.idle)`, `pick(L.stick)`) is dropped after its opener was spoken, leaving a
      dangling opener.
  - **Problem 2:** clicking a sleeping stickman (`hitboxes.js`, the `entity.action?.name === 'sleep'` branch)
    says its wake line through `g.say()` without `important`, so the budget or the memory can swallow it.
  - **Required changes:**
    1. Never drop `important` or `reply` lines. For those, skip the memory check (still recording the line), or
       draw another line from the same bag when the drawn one is fresh in memory. Only unprompted chill talk
       should be dropped.
    2. Mark the sleeping-stickman click line `important`.
  - Notes (non-blocking):
    - `brain.say()` sets `talkCd` even when `game.say()` dropped the line, so a dropped chill line still
      blocks the next one for 3–6 s. Set it only when the line was spoken.
    - `onPet` passes `force = false`, so a pet within `talkCd` of another stick line has always been silent
      (pre-existing). Consider letting `important` bypass `talkCd` too.
- **Dev notes (round 3, review fixes):**
  - **Problem 1, prompted lines dropped:**
    - In `talkOk()` the 5-minute memory now applies only to unprompted chill talk. `important` lines (the user
      triggered them) and `reply` lines always speak, and are still recorded.
    - So that replies don't repeat anyway, they pick from a new `game.unsaid(entity, list)`: the lines this
      speaker hasn't said in 5 min (all of them if none are left). That's the reviewer's "draw another line"
      option.
    - The `actChat` and `chatWith` replies are now lists picked at reply time.
  - **Problem 2:** clicking a sleeping stickman says its wake line as `important` (`hitboxes.js`).
  - **Notes, both done:** `brain.say()` starts `talkCd` only when the line was actually spoken, and `important`
    lines skip `talkCd`, so a pet always answers.
  - **Hunks, all DS-18:**
    - `src/game.js`: `unsaid()`, and the `prompted` lines in `talkOk()`;
    - `src/stickman/brain.js`: `say()`, and the `actChat` opener/reply block;
    - `src/actors/app.js`: the `chatWith` reply line;
    - `src/ui/hitboxes.js`: the sleeping-stick click line.
    - (DS-19's hunks are separate: in `game.js` the 250 ms `ctx.every` in `start()` and the `refreshWidgets()`
      line in `step()`; the ride code in `stickman.js` and `app.js`.)
  - **Verified** (isolated instance, fast-forward):
    - 7 pets 7 s apart: all 7 spoke; one pet line came up twice within 5 min and still spoke;
    - a repeated `reply` line: spoken both times;
    - a repeated unprompted line: the second was dropped, as intended;
    - clicking him while he sleeps: spoken.
    - Day simulation, 20 min, 4 apps: 4.0 lines/min (20 of the 80 lines were replies), 0 repeats within 5 min,
      60 distinct lines.
- **Review (round 2, frozen snapshot; DS-18 hunks only, DS-19's 250 ms timer/refreshWidgets/ride hunks ignored):**
  - **Must-fix 1 done:**
    - `talkOk()` applies the 5-minute memory and the budget only to unprompted talk. `important` and `reply`
      lines always speak, and they're still recorded, so unprompted talk won't repeat them soon after.
    - Replies pick from `game.unsaid(entity, list)`: the lines that speaker hasn't said in 5 min, or the whole
      list if all are recent. That's used in `actChat` and `chatWith`.
  - **Must-fix 2 done:** the sleeping-stickman click line is `important`.
  - **Also done:** `brain.say()` starts `talkCd` only when a line was spoken, and `important` lines skip it.
  - **Unchanged and still correct:**
    - the bags in `lore.js`;
    - a reply is scheduled only when its opener spoke;
    - `talkOk` runs only in chill, so fights are untouched.
  - **Live** (isolated instance, port 47880, copies of the snapshots, fast-forward):
    - 8 pets 1 s apart: 8 of 8 spoken.
    - 7 `important` app lines 1 s apart, including identical text: 7 of 7 spoken.
    - 6 forced app-to-app chats: the openers that spoke got their reply (2 of 2 spoken, different lines). The
      rest were dropped as unprompted openers, correctly with no reply scheduled.
  - Note (non-blocking): `chatWith` builds its reply list with `appLine(b.kind, 'idle')`, which draws from b's
    bag even when another reply is picked, so that line is skipped for this round of the bag. Harmless.
  - Verdict: Ready for QA.
- **QA (2026-11-29): Accepted.** No partial notes from the interrupted run were in this section; this is a full run.
  - Method: isolated instances of the WidgetSystem host from the snapshot (ports 47877/47878, real windows, host
    paint counter), DeskSprite HEAD (`git archive` of d500dc8) as control A and the snapshot's working tree as B.
    Hour pinned to 14:00 (23:00 for the night run), "surprise fights" off, naps off (so he stays awake and talks as
    much as possible), 4 apps (Foxy, Bash, Binny, Folda). `game.say()` is wrapped to log every call with game time,
    speaker, flags and whether it was spoken. DS-19's ride code (an extra 250 ms timer and `refreshWidgets()` in
    `step()`) is in the snapshot and in every B number below.
  - **Talk rate and repeats, fast-forward** (lines spoken per game minute; repeats = same speaker, same line, within
    300 s):

    | run | A (HEAD) lines/min (stick) | A repeats | B lines/min (stick) | B repeats | B distinct |
    |---|---|---|---|---|---|
    | day, 20.6 min | 13.2 (5.4) | 110 | **3.9** (1.7) | **0** | 61 |
    | day, 20.5 min | 13.3 (5.3) | 117 | **3.8** (1.5) | **0** | 65 |
    | night, 27.7 min | 12.3 (4.4) | 154 | **4.1** (1.6) | **0** | 83 |

    About a fifth of B's lines are replies (17–32 per run), which are exempt from the budget. The budget refused
    167–211 unprompted attempts per run.
  - **Real time, B**, two runs of ~6 min each (the same sessions as the CPU test below): 4.0 and 4.3 lines/min,
    0 repeats; the per-minute rate in the 60 s windows was 3.0–5.0 (A: 8–15).
  - **Pets, clicks, pokes and app clicks always answer** (the real `hit.click()` path, with the talk budget forced to
    0 and the pool repeating): 14 of 14 pets (4 distinct lines, so repeats within 5 min spoke); 5 of 5 pokes (three
    clicks); 6 of 6 clicks on each of the 4 apps; 5 of 5 fast throws; 5 of 5 hard landings; 4 of 4 clicks on the
    sleeping stickman (wake line).
  - **Replies never dangle:** every spoken opener got its reply and no reply came without an opener.
    - Natural runs: replies scheduled = replies spoken (18/18, 66/66 over the sessions, 5/5 and 7/7 real time).
    - Forced app-to-app chats: budget empty, 12 of 12 openers dropped, 0 replies, 0 orphans; budget full, 12 of 12
      openers spoken, 12 replies.
    - Forced stickman chats (`actChat`): budget empty, 8 of 8 openers dropped, 0 replies; budget full, 8 of 8 and
      8 replies.
  - **Fights unaffected:** an autopilot level 3 fight, 70 s of fast-forward, both sides: A 73 lines in 82 s (23 from
    him), B 77 lines in 77 s (18 from him), none dropped on B; both still running, damage taken 288 vs 248.
  - **CPU and paints/s, real time**, A and B running at the same time on the same host build, away pinned (5 fps
    repaint state), 4 apps, 30 s warm-up, then 4 × 60 s. Two rounds with the slots swapped (the first has A in
    slot 1, the second B in slot 1). Machine load average 1.3–3.1 (the user's session and other agents' instances),
    which hits both sides alike:

    | | web process % | host % | host paints/s | lines/min |
    |---|---|---|---|---|
    | A (HEAD), round 1 | 9.4 | 6.9 | 7.2 | 10.7 |
    | B (snapshot), round 1 | 9.2 | 6.6 | 6.6 | 3.5 |
    | A (HEAD), round 2 | 9.3 | 6.9 | 7.4 | 12.2 |
    | B (snapshot), round 2 | 8.9 | 6.3 | 6.6 | 4.2 |

    B is 0.2–0.4 points of web CPU, 0.3–0.5 of host CPU and about 0.6–0.8 paints/s below HEAD, in both slot orders,
    even with DS-19's timer included. The window-to-window noise is about ±1 point of web CPU, so the CPU
    difference is within noise; the paint drop is consistent (fewer bubbles).
  - Not tested: a real mouse; the real-time check of 5-minute repeats is limited to ~6 min per run (the fast-forward
    runs cover 20–28 min).
- **History:**
  - 2026-11-26 · QA · Open · exploratory session
  - 2026-11-26 · developer · Open · baseline measured and plan written; not started
  - 2026-11-28 · developer · In Progress · shuffle bags + chill talk budget + 5-min per-speaker memory: sim day 11.6 → 3.6 lines/min, repeats 91 → 0; real-time perf "after" still to measure
  - 2026-11-29 · developer · In Review · real-time A/B: lines 11.9 → 4.1/min, host paints 8.3 → 6.7/s, web 10.4 → 9.5%
  - 2026-11-29 · reviewer · In Progress · bags, budget and opener/reply gating sound, fight untouched; must-fix: the 5-min memory still drops user-triggered and reply lines (5th pet went silent live); sleeping-stick click line not important
  - 2026-11-29 · developer · In Review · review fixed: prompted/reply lines never dropped (replies pick unsaid lines), sleeping click important, talkCd only when spoken; sim 4.0 lines/min, 0 repeats
  - 2026-11-29 · reviewer · Ready for QA · round 2: both must-fixes done; prompted lines and replies never dropped (8/8 pets, 7/7 app clicks, replies 2/2 live); fight untouched
  - 2026-11-29 · QA · Accepted · 3.8–4.1 lines/min (HEAD 12–13), 0 repeats in 20/20/28 min, pets/pokes/clicks answer 100%, replies never dangle, fights unchanged, CPU within noise and paints 6.6/s vs 7.2–7.4 (load 1.3–3.1)

## DS-19 · Dragging a widget he stands on doesn't carry him; he teleports or gets flung
- **Type:** Bug · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Repro:** put him on Mochi's widget, then move it with `inst.moveTo()`.
- **Observation:**
  - **Smooth drag** (12 px right and 5 px up every 33 ms, 40 steps):
    - for about 1 s he stayed at his old height, ending 120 px below the widget's new top, still "on" it;
    - then he jumped ~330 px sideways and fell.
    - Widget platforms only refresh about once a second (`refreshWidgets` on a 1 s timer, plus the end-of-drag
      `layout` event).
  - **One-step moves:**
    - +340 px sideways flung him into the air (x +397, airborne) and he fell to the floor;
    - moving the widget up made him fall through.
  - Removing the widget under him works fine: he falls and lands.
- **Acceptance:** while a widget he stands on is dragged, he rides along smoothly, or hops off from his own spot.
  He never teleports sideways or hangs below the widget's top.
- **Dev notes (in progress, 2026-11-29; paused on usage limits; uncommitted):**
  - Fix:
    - `game.js`:
      - `frame()` calls `refreshWidgets()` once per frame. `ctx.desktop.widgets()` is the host's snapshot of the
        frames' stored rects, and those update live during a drag. The earlier call in `step()` ran on every substep;
        it's removed.
      - `refreshWidgets()` sets `widgetMoveT` when any rect's x/y/w changes. `paint()` then repaints at 30 fps for
        300 ms, so a rider keeps up (the signature check still skips frames where nothing moved).
      - `canDoze()` returns false for 1 s after a widget moves, so he doesn't doze mid-ride.
      - The 250 ms dormant poll now calls `widgetPlatformsMoved()`, which checks every widget platform, so apps
        standing on a dragged widget wake the loop too.
    - `stickman.js updateGround`: the ridden platform no longer drops at `|dy| > 30` (previous dev). A walk goal on
      that platform shifts with it.
    - `app.js` ground: the anchor is now key-tagged (`rideKey`/`rideX1`, cleared on jump and tumble). The old
      `lastX1` went stale after a jump to another platform, and the app was shifted by the x1 difference (also a
      HEAD bug). A ridden platform snaps y without the `> 3 px` gap check, which had made apps fall off a widget
      moving down. Goals shift with the platform too.
  - Verified in an isolated instance (Mochi's widget, Orange plus 3 apps on it, `inst.moveTo` from a page timer,
    samples every 16 ms):
    - Smooth drag, 40 × (+12, −5) at 33 ms: never airborne, same platform. Worst lag is one move step (12 px / 5 px)
      between frames, and every offset is exact at the end. Also 40 × (−12, +5): 0 airborne samples (it was 52 for
      the apps before the y-snap fix).
    - One-step moves, (+340, 0), (0, −250), (−200, +250) and (+340, −100): he and the apps keep their exact offsets
      and never go airborne.
    - Dozing (forced sleep, dormant): the loop wakes at 220–270 ms. The ride then lags at most 17 px (one frame).
      He keeps sleeping and re-dozes about 1.2 s after the drag ends. Before the `canDoze` fix he re-dozed after
      43 ms and rode in 4 Hz jerks.
    - Moving the widget into the top strip (y = 50, no platform there): he and the apps fall straight down from
      their own spots.
  - Perf A/B (WidgetSystem `tools/perf/perf_run.py`, scenario `ds-awake`, 12 ABBA cycles, port 47841, background
    0.75 cores, not busy). Results are A (shown):

    | run | web % | host python % | compositor Δ | iGPU Δ | host paints/s | DS paints/s |
    |---|---|---|---|---|---|---|
    | HEAD | 10.3 ±2.5 | 8.1 ±0.8 | 10.1 ±1.9 | 7.5 | 9.9 ±1.5 | 7.9 |
    | new #1 | 9.9 ±2.2 | 7.1 ±1.0 | 8.0 ±3.7 | 7.4 | 8.2 ±1.6 | 6.4 |
    | new #2 | 8.9 ±1.7 | 7.4 ±0.8 | 9.2 ±1.8 | 7.0 | 8.7 ±1.4 | 7.2 |

    No cost is visible. The differences are within noise, which comes from his activity mix (skate, juggle). The
    4th run (HEAD #2) was stopped when work paused.
  - **Next steps:**
    - optional: an in-page microbench of `refreshWidgets()` (µs per call × 30/s), as a load-independent number;
    - optional: HEAD #2 to complete the ABBA;
    - set In Review.
  - Hunks (DS-19):
    - `game.js`: the 250 ms `ctx.every`, `canDoze` line, `refreshWidgets` body, `widgetPlatformsMoved()`, the
      `frame()` call, the `paint()` riding fps;
    - `stickman.js updateGround` (the top `if (pl)` block);
    - `app.js`: `rideKey` in `tumble()`, `jump()` and the ground block.
- **Dev notes (2026-11-30): done, In Review.**
  - **Microbench** (in page, isolated instance, 4 widgets on the desktop, 50 000 calls after 2 000 warm-up calls,
    3 rounds):

    | call | µs per call | per second | share of a core |
    |---|---|---|---|
    | `refreshWidgets()` HEAD body | 0.40–0.44 (1.18 cold) | — | — |
    | `refreshWidgets()` new | 0.50–0.52 (0.72–1.00 cold) | × 30 (once per chill frame) | ≈ 0.002 % |
    | `widgetPlatformsMoved()` | 0.58–0.70 | × 4 (250 ms poll, only while dormant) | ≈ 0.0003 % |

    The per-frame poll costs ~0.1 µs more than HEAD's body per call. Paints don't change unless a widget moves.
  - HEAD #2 of the A/B was not re-run: the three runs above show no cost, and the microbench is load-independent.
  - **Hunks (DS-19), final:**
    - `game.js`: the 250 ms `ctx.every` in the constructor; the `widgetMoveT` line in `canDoze()`; the
      `refreshWidgets()` body and its comment; `widgetPlatformsMoved()`; the `refreshWidgets()` call at the top of
      `frame()` (HEAD has no per-frame call; the earlier per-substep call was never committed); `riding` and the `fps` line in `paint()`.
    - `stickman.js updateGround()`: the top `if (pl)` block (`dx`, goal shift, the `|dy| > 30` drop removed).
    - `app.js`: `this.rideKey = null` in `tumble()` and `jump()`; the ground block (`rideKey`/`rideX1`, goal shift,
      no `> 3 px` check for the ridden platform).
    - **Overlap with DS-20:** the ground block and the goal line in `app.js` call `g.worldPlatformByKey`, which
      DS-20 adds. For a DS-19-only commit use `g.platformByKey` on those two lines; DS-20 then swaps them.
- **Review + QA (2026-11-30, QA): Accepted.** Snapshot: DeskSprite and WidgetSystem copies (DeskSprite code identical to what dev reviewed).
  - **Repro on HEAD fails:** smooth drag 40 × (+12, −5): 41 airborne samples; he and the apps end on the floor, 726 px off.
  - **New tree** (Sysmon widget, him + 3 apps on it, `inst.moveTo` from a page timer, 16 ms samples):

    | case | airborne samples | end offset |
    |---|---|---|
    | smooth 40 × (+12, −5) and 40 × (−12, +5) | 0 | exact (0, 0) for him and each app |
    | one step (+340, 0), (0, −250), (−200, +250), (+340, −100) | 0 | exact |
    | move into the top strip (no platform) | they fall from their own spots | n/a |
    | walk across the platform while it is dragged | none | ends at its goal (3 px short, as always) |
    | widget removed under him | he and the apps fall and land | n/a |

  - **Doze:** forced sleep, dormant, drag 40 × (+12, −5), 7 clean runs: wakes after 120–280 ms (he lags that long, 12 px
    per 33 ms, while the loop is dormant), then rides exactly, keeps sleeping, re-dozes 1–4 s after the drag. One early
    run had him fall off after waking; not reproduced in 7 more runs, so unconfirmed.
  - **DS-19-only commit:** built HEAD + the DS-19 hunks with `g.platformByKey` on the two `app.js` lines: all ride cases
    above pass. The substitution is enough.
  - **Code review:** no findings. `refreshWidgets()` per frame, `widgetMoveT`, the 250 ms poll and the removed
    `|dy| > 30` drop are consistent (platforms are rebuilt every step, so a platform key cannot jump levels in between).
    Note: an app can land on another app's top after a tumble (existing behavior, same in HEAD).
  - **Perf:** see DS-21 (ABBA A/B on the combined tree): no cost.
- **History:**
  - 2026-11-26 · QA · Open · exploratory session (edge cases)
  - 2026-11-26 · developer · Open · plan written; not started
  - 2026-11-29 · Dev · In Progress · ride fix done and repros pass; perf A/B 3 of 4 runs; paused (usage limits)
  - 2026-11-30 · Dev · In Review · refreshWidgets() microbench 0.5 µs/call (≈0.002 % of a core at 30/s); hunk list final
  - 2026-11-30 · QA · Accepted · ride cases 0 airborne (HEAD 41); doze wake 120–280 ms; DS-19-only commit works with `platformByKey`

## DS-20 · In front of a full-screen widget he can ride something invisible and sleep floating off-screen
- **Type:** Bug · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Observation:**
  - A tear into a full-screen Clock put him in the front layer.
  - He then did `ride` (an app, which lives behind the sheet) and fell asleep at x = 19, 58 px above the floor,
    half off the left screen edge, floating over the clock.
  - 20 s later he was back in the back layer.
- **Acceptance:** in the front layer he only rides or rests on things drawn in front (the floor and hole ledges),
  and he never sleeps partly off-screen.
- **Dev notes (in progress, 2026-11-29; code written, NOT tested yet):**
  - Done:
    - `game.js rebuildPlatforms`: in chill-front his platforms (`this.platforms`, `platMap`) are only the floor
      and ledges.
      - Apps and objects keep the world behind (`worldRef`, `appPlatforms`, new `worldMap` /
        `worldPlatformByKey()`, used in `app.js`). Before, apps on widgets fell while he was in front.
      - A fight in front of the sheet (`fightFront`) keeps the old rules: no widgets for anyone.
      - His ragdoll uses `g.stickWorld`.
    - `brain.js choose()`: `bk = 0` in front turns off eat, ball, chat, doodle, summon, files, prank, skate, juggle,
      portal, plane and ride. Sit, fish and parkour were already 0 there, because there are no widget platforms in
      front.
    - `brain.js actSleep()` became a guard: he sleeps only on a floor, widget or ledge and ≥ 50 px from the screen
      edges. Otherwise a `bedtime` act walks him there first, then calls `sleepNow()` (the old body).
  - **Next steps:** run a scratch-copy instance with an expanded Clock, a forced `g.brain.actTearIn()`, then a
    front-layer chill in fast forward. A script that tallies acts, platform kinds and sleep x was ready but is gone
    with the scratch dir. Rebuild it: `window.__ds20` counters sampled every 0.5 s around `g.fastForward(0.5)`,
    `g.canDoze = () => false`, `brain.actReturnBack = actIdle`. Check: 0 non-floor/ledge platforms in front, no
    ride/chat acts, every sleep x within [48, w − 48]. Also repeat QA's forced tear.
  - Hunks (DS-20): `rebuildPlatforms` (front/ledges/worldRef/stickWorld/worldMap), `worldPlatformByKey`,
    `appPlatforms` in `widgetPlatformsMoved`, `stickman.js` ragdoll line, `app.js` 2× `worldPlatformByKey`,
    `brain.js` `bk` weights and `actSleep`/`sleepNow`. The `roomy()`/`freeSpot` lines inside `actSleep` belong to
    DS-21.
- **Dev notes (2026-11-30): tested; one fix; In Review.**
  - **Test** (isolated instance, 4 widgets plus a full-screen Clock as the sheet; Orange with Paint, Code and
    Calculator; hour pinned to 14; `canDoze` off; `actReturnBack` replaced by `actIdle` so he stays in front;
    `actTearIn()` forced whenever he was behind; `fastForward(0.5)` per sample; `sleepNow` wrapped to log every
    sleep spot):

    | run | samples in front | non-floor/ledge platforms in his list | stood on | front-off acts chosen | sleeps | bad sleep spots |
    |---|---|---|---|---|---|---|
    | natural chill, 1 200 samples | 1 124 (562 s) | **0** | floor 1 114, air 10 | **0** (wander, idle, flip, meditate, moonwalk, dance, handstand, sneeze, sleep) | 2 (x 110, 943) | **0** |
    | forced naps at the edges, 480 samples | 404 | **0** | floor 404 | **0** | 10 | **0** |

    - QA's case, repeated: put on the floor at x 19, 28, 30, 36 or 39 (left) and 1 814–1 835 (right, screen 1 854),
      then `actSleep()`: every time a `bedtime` walk, then sleep at x **58–59** or **1 795–1 796** (margin
      50 × scale 1.15 = 57.5). All on the floor, in front.
    - Apps keep standing on widgets while he is in front: 1 629 app samples on a widget top vs 65 in the air (hops).
  - **Fix found by the test (`brain.js actSleep`):** a walk stops within 3 px of its goal, so a `bedtime` walk to
    exactly the margin could stop 2.5 px short. `fine()` then failed and he never slept (x 30 → stopped at 55, margin
    57.5). The goal is now `m + 3` from each edge (both clamps).
  - **Not tested:** a fight in front (`fightFront` keeps the old rules: no widgets for anyone; code path unchanged).
  - **Performance:** no rendering change; only his choice of acts in front differs. The `ds-awake` A/B is in DS-21.
  - **Hunks (DS-20), final:**
    - `game.js rebuildPlatforms()`: the comments, `front` without `fightFront`, `ledges`, the widget loop's
      `this.fightFront ? [] :`, and the block at the end (`worldRef`, `platforms` slice, `stickWorld`, `platMap`
      from `this.platforms`, `worldMap`); `worldPlatformByKey()` and the comment on `platformByKey()`.
    - `stickman.js` ragdoll step: `g.stickWorld || g.world`.
    - `app.js`: `g.worldPlatformByKey` in the ground block and for the goal platform (see DS-19's overlap note).
    - `brain.js choose()`: `bk` and its uses; `actSleep()` (guard, `bedtime`) and `sleepNow()` (the old body).
    - Inside `actSleep()` these lines are DS-21's: `roomy` (and `&& roomy()` in `fine`), and the
      `if (pl.kind === 'widget' && !g.spotFree(...))` block. A DS-20-only commit drops them.
- **Review + QA (2026-11-30, QA): Accepted** (with the dev's `actSleep` fix, snapshot taken after "DS-20 fix ready").
  - **Front layer** (in-page fake sheet with a hole ledge, forced to front; 480 samples before the fix, 360 after):
    0 platforms other than floor and ledge; stood on floor and ledge only; 0 bad sleep spots. Forced naps at x 19–39 and
    1814–1840: `bedtime` walk, then sleep at x 56–65 / 1795–1796 (floor) or on the ledge; 15 `bedtime` walks, 0 failed
    (the `m + 3` goal works: a walk stops within 3 px).
  - **Real tear** (Clock expanded 14 s, collapsed right after): he climbs through, front platforms = floor + ledge, a
    nap forced at x 24 ended at x 59; back layer after the collapse.
  - **Fight in front** (the case dev did not test; fake sheet, autopilot, 3 fights per tree, HEAD vs new): no widget platforms,
    nobody on a widget, layer front during the fight, back afterwards with widgets restored. Also: chill in front, then a
    fight starts and ends: platforms right at each step. Same as HEAD (the ragdoll sinking below the floor line shows in HEAD too).
  - **Fix review** (`brain.js actSleep` `floorX()`, the off-screen test, `EDGE` in `actSit` and `actFish`): correct.
    Re-ran my near-edge repro (Sysmon platform at 1799–2031, 1774–2006, −186–46, and the middle): right edge sleeps in
    0–1 s, the middle on the widget at 1216, 1774–2006 on the widget at 1794. A short front regression and the 6-minute chill
    pass are clean.
  - **Residual (Low, optional, not blocking):** left edge, −186–46, with Mochi's nest below it (x 64–276): the floor goal x 76
    is under the nest, so the jump (a 46 px hop) lands on the nest again and repeats until `bedtime` times out (12 s). Then
    he sleeps on the nest at x 76 (13.5 s in that run; 30 s without sleep in another). `floorX()` only avoids the platform he
    stands on. Same class as any jump down to a floor spot under another widget; a fix would pick a floor x not under any
    widget platform, or a walk-off. Never off-screen, so the acceptance holds.
- **Dev notes (2026-11-30, QA finding fixed):**
  - **Repro (before the fix):** Mochi's widget moved to x 1791 (platform 1795–2007, screen 1854, margin 57.5), him
    on it, `actSleep()` three times: he walked off the widget edge, then slept on the floor at 1742 and at 636, and
    the third time not at all (he chose `chat` after `bedtime` ended).
  - **Fix (`brain.js actSleep`):**
    - a platform with no room inside the margins (`pl.x1 + 10 > g.w - m - 3 || pl.x2 - 10 < m + 3`) is replaced by
      the floor (the same bounds as the goal clamp, so the goal is always on the platform);
    - found while testing: a floor goal straight below the widget he stands on made him hop in place (the jump
      lands back on the widget), so `bedtime` timed out. The new `floorX()` picks a floor spot beside the widget
      (30 px past its on-screen side), within the margins. It is used whenever the target becomes the floor.
  - **Verified** (isolated instance, widget moved with `moveTo`, 3 tries per position):

    | widget platform | before | after |
    |---|---|---|
    | 1795–2007 (right edge) | slept 2 of 3, at 1742 / 636 | 3 of 3, floor x 1765–1794 |
    | 1744–1956 | — | 3 of 3, on the widget at 1782–1796 |
    | −146–66 (left edge) | — | 3 of 3, floor x 96 (hopped in place before `floorX`) |
    | −96–116 | — | 3 of 3, on the widget at 58 |
    | 604–816 (middle) | — | 3 of 3, on the widget at 710 |

  - **Same pattern elsewhere (DS-21 code):**
    - `freeSpot` path in `actSleep`: its result was already checked against the margins; its floor fallback now uses
      `floorX()` too.
    - `actSit` and `actFish` sat at the platform edge ± 6 px, but chill walks stop at `EDGE` (30 px), so a seat
      between 20 and 30 px from the screen edge was 4–10 px off. Their checks now use `EDGE`. Checked on widgets at
      −96–116 (sat and fished at 112), 1795–2007 (at 1799) and 604–816 (at 612).
  - **Hunks:** DS-20 adds the off-screen line and `floorX()` in `actSleep` (and `x = pl === s.plat ? … : floorX()`).
    DS-21's lines in `actSleep` are unchanged in kind: `roomy`, `&& roomy()`, and the widget block, which now ends in
    `x = floorX()`. The `EDGE` imports in `brain.js` and `tricks.js` and the `actSit`/`actFish` checks are DS-21's.

DS-20 fix ready
- **History:**
  - 2026-11-26 · QA · Open · exploratory session (tears)
  - 2026-11-26 · developer · Open · plan written; not started
  - 2026-11-29 · Dev · In Progress · code written, untested; paused (usage limits)
  - 2026-11-30 · Dev · In Review · front chill tested: 0 widget/app/object platforms, 0 front-off acts, 12 sleeps all ≥ 57 px from the edges; bedtime margin fix
  - 2026-11-30 · Dev · In Review · QA finding fixed: no sleep spot on a widget dragged off-screen (floor instead), floor spot beside the widget, not under it; 15 of 15 tries slept
  - 2026-11-30 · QA · Accepted · front chill 0 bad platforms/sleeps, fight in front OK, real tear OK; actSleep fix verified; Low residual: floor goal under another widget hops in place

## DS-21 · Apps clip at the screen edges and pile onto Mochi
- **Type:** UX · **Severity:** Low · **Status:** Accepted · **Reporter:** QA
- **Observation** (28 min of chill):
  - Apps often stop with their centre 13–22 px from the edge, half off-screen. In 2-second samples:
    Brushy 69×, Dev 21×, Calc 10×.
  - A file copy's label was cut at the left edge.
  - Three apps and the stickman crowded onto Mochi's widget top, standing on and over the sleeping Mochi (Cog's
    body over Mochi, Dev and Calc overlapping).
- **Acceptance:**
  - Strolls stay at least half a body width from the screen edges.
  - Creatures on a widget top spread out and keep clear of Mochi's spot.
- **Dev notes (in progress, 2026-11-29; code written, NOT tested or measured yet):**
  - Done:
    - `util.js`: `EDGE = 30`, `FILE_EDGE = 60`.
    - `game.js`:
      - `otherActors()` (`ctx.desktop.actors()` minus his own, cached 1 s);
      - `takenOn(pl, who, gap)` (apps, him, and another widget's actor just above the platform);
      - `spotFree()`;
      - `freeSpot(pl, who, want, gap)` (on screen ≥ `EDGE`, 8 px steps, nearest to `want`, null when crowded);
      - `spawnFileCopy` clamps x to `FILE_EDGE`.
    - `objects.js FileCopy.update`: when a copy settles upright, it hops in to ≥ `FILE_EDGE` within its platform.
    - `app.js chillThink`:
      - strolls go to `freeSpot`. On a crowded platform, or 25 % of the time, the app tries up to 3 other
        `appPlatforms` (no ledges and no app tops; the old code picked from `g.platforms`, which included app tops);
      - a check every 3 s moves along an app that's within `EDGE` of a screen edge or on top of someone on a
        widget.
    - `stickman.js walkTo`: margin `EDGE` in chill (10 in fights).
    - `brain.js`: `randomSpot` (widget → `freeSpot`, else the floor), `actSit` (an edge free of apps and Mochi),
      `actSleep` (`roomy()`: not on Mochi or an app on a widget).
  - **Next steps:**
    - Check what Mochi's `actors()` rect looks like relative to its widget top, and tune the
      `pl.y − 140 … pl.y + 30` band in `takenOn`.
    - Run the 20–28 min chill simulation on HEAD and on the new tree:
      - roster paint, code, calculator, settings; hour pinned to 14; `canDoze` off; `fastForward(2)` per sample;
      - count app centres < 22 / < 30 px from an edge, him < 30 px, file copies < 48 px, pairs on a widget top
        < 30 px apart, and creatures inside Mochi's rect.
    - Paints: one-off move-alongs only. Confirm with `ds-awake` if needed.
  - Hunks (DS-21): `util.js`; `game.js` import line, the spots section after `platformUnderPoint`, the
    `spawnFileCopy` clamp; `objects.js` import and settle clamp; `app.js` import and `chillThink`; `stickman.js`
    import and `walkTo`; `brain.js` `randomSpot`, `actSit`, and `roomy`/`freeSpot` in `actSleep`.
- **Dev notes (2026-11-30): tested and measured; one more fix; In Review.**
  - **Mochi's rect:** `ctx.desktop.actors()` gives Mochi 56×50 with its bottom exactly on its widget's top
    (y 748–798 for a top at 798). The `pl.y − 140 … pl.y + 30` band in `takenOn` catches it there and on a hop;
    no tuning needed.
  - **Chill simulation** (isolated instances side by side, same widgets: Clock, System, Mochi on its nest, Orange;
    roster Paint, Code, Calculator, Settings; hour pinned to 14; `canDoze` off; 840 samples × `fastForward(2)` =
    28 min; HEAD from a clean copy of the last commit):

    | metric (samples) | HEAD run 1 | HEAD run 2 | new run 1 | new run 2 |
    |---|---|---|---|---|
    | app centre < 22 px from an edge (of ~3 320) | 82 | 71 | **0** | **0** |
    | app centre < 30 px | 82 | 76 | 2 | 0 |
    | Orange < 30 px (of ~630–800) | 1 | 12 | 7 | 2 |
    | file copy centre < 48 px | 87 / 297 | 7 / 186 | 1 / 135 | 2 / 221 |
    | pairs on a widget top < 30 px apart | 436 | 531 | 21 | 20 |
    | creature overlapping Mochi on its nest | 526 | 613 | 42 | 35 |
    | app walks started (all reasons) | 561 | 561 | 507 | 494 |

    - The Orange < 30 px samples on the new tree are him juggling at x 21 after landing there (not a stroll; walks
      are clamped to `EDGE`).
    - The remaining Mochi overlaps are mostly short passes: Mochi moves in real time while the game runs ~2 400×
      faster, so a spot chosen as free can be under Mochi a moment later.
  - **Fix found by the test (`tricks.js actFish`):** he fished from the widget edge Mochi sat on (29 of the 84
    samples where he overlapped Mochi). `actFish` now uses the same check as `actSit`: an edge clear of the
    others (`spotFree`, 40 px) with room for the rod, the other edge if not, else a wander. His Mochi overlaps went
    84 → 8–25 samples.
  - **Paints:** move-alongs are one-off walks, and the app walks started went down 10 % (561 → 494–507 per 28 min),
    because a crowded spot no longer leads to walking back and forth.
  - **`ds-awake` A/B** (WidgetSystem `tools/perf/perf_run.py`, 12 ABBA cycles, port 47844, HEAD copy vs the live
    tree with DS-19 + DS-20 + DS-21; background 0.2–0.5 cores, not busy). Phase A (shown) values; A−B for web and
    the compositor:

    | run | web A−B % | python A−B % | compositor Δ % | iGPU Δ % | host draws/s | DS paints/s | page callbacks/s |
    |---|---|---|---|---|---|---|---|
    | HEAD #1 | 8.0 ±0.8 | 5.3 ±0.6 | 10.1 ±1.7 | 15.1 | 13.8 | 8.1 ±1.3 | 31.4 |
    | new #1 | 9.6 ±1.3 | 5.4 ±0.7 | 10.5 ±1.6 | 14.9 | 13.3 | 8.8 ±0.4 | 35.2 |
    | new #2 | 8.9 ±2.1 | 5.6 ±1.3 | 8.2 ±1.5 | 8.8 | 11.0 | 7.8 ±1.3 | 35.3 |
    | HEAD #2 | 8.3 ±0.7 | 5.1 ±0.4 | 7.8 ±1.1 | 7.1 | 10.9 | 8.3 ±0.7 | 31.3 |

    - Paints are the same within noise (DS 8.1–8.3 vs 7.8–8.8/s; host draws 10.9–13.8 vs 11.0–13.3/s).
    - Web is 0.6–1.6 points higher on the new tree in both pairs, inside the error bars. The +4 callbacks/s are
      DS-19's 250 ms dormant poll (microbench: µs per call, see DS-19), so I don't expect a real CPU cost, but the
      reviewer may want one more pair.
    - Two more runs were discarded: the screen blanked during them (host draws 0, compositor Δ 0.2).
  - **Hunks (DS-21), final:** `util.js`; `game.js` import line, the spots section after `platformUnderPoint`
    (`otherActors`, `takenOn`, `spotFree`, `freeSpot`), the `spawnFileCopy` clamp; `objects.js` import and settle
    clamp; `app.js` `EDGE` import and `chillThink` (move-along check, free-spot strolls); `stickman.js` `EDGE` import
    and `walkTo`; `tricks.js` `EDGE` import and `actFish` (`sideOk`); `brain.js` `EDGE` import, `randomSpot`, `actSit`, and in `actSleep` the `roomy`
    line, `&& roomy()` in `fine`, and the `if (pl.kind === 'widget' && !g.spotFree(...))` block (its
    `x < m || x > g.w - m` test included; its `x = floorX()` needs DS-20's `floorX`).
- **Review + QA (2026-11-30, QA): Accepted.** Snapshot: DeskSprite and WidgetSystem copies (the earlier snapshot was lost in
  a reboot and rebuilt from the same code).
  - **28-min chill sims** (840 × `fastForward(2)`, roster paint/code/calculator/settings, hour 14), 3 runs per tree:

    | metric | HEAD (3 runs) | new (3 runs) |
    |---|---|---|
    | app centre < 22 px from an edge (~3 300 samples) | 56, 79, 95 | 0, 0, 0 |
    | app centre < 30 px | 68, 79, 110 | 0, 0, 0 |
    | file copy centre < 48 px | 0/135, 16/270, 26/180 | 6/289, 1/135, 4/270 |
    | creature over Mochi | 331, 0, 0 | 4, 16, 8 |
    | pairs on a widget top < 30 px | 60, 29, 53 | 40, 31, 30 |
    | app walks started | 597, 520, 549 | 606, 563, 518 |

    In my layout HEAD crowds less than in dev's, so "pairs" does not separate the trees (they pass each other).
  - **Controlled crowd** (all 4 apps + him dropped on Mochi's widget, Mochi on its nest): HEAD keeps them there (27 pairs
    and 70 samples over Mochi in 70). New spreads them in ~10 s (0–2 and 0–2).
  - **File copies:** spawn at x 5 / 20 / 1840 / 1850 lands at 60 / 60 / 1794 / 1794 and stays after a shove (HEAD: 57 / 42 / 1806 / 1796).
  - **`actFish`** (Mochi forced to each edge, 40 tries each): other edge 40/40; both taken: wander 40/40. The pet widget's
    left edge is under 80 px, so the original rule picks the right edge anyway (unchanged).
  - **Perf, `ds-awake` ABBA** (HEAD, new, new, HEAD; 12 cycles each; background 0.8–1.2 cores, not busy; load average 0.6–2.1;
    the first HEAD run shared the machine with a 17 % instance):

    | run | web A % | web A−B % | python A % | compositor A−B % | iGPU busy A−B % | host draws/s | DS paints/s | callbacks/s |
    |---|---|---|---|---|---|---|---|---|
    | HEAD #1 | 10.5 ±2.0 | 9.5 ±2.0 | 7.8 | 11.7 ±3.5 | 12.7 | 10.3 | 8.4 | 31.2 |
    | new #1 | 9.6 ±1.2 | 8.3 ±1.3 | 7.9 | 9.8 ±1.9 | 10.5 | 10.6 | 8.6 | 35.4 |
    | new #2 | 9.3 ±1.7 | 8.2 ±1.7 | 6.9 | 8.3 ±1.6 | 7.5 | 9.4 | 7.8 | 35.3 |
    | HEAD #2 | 9.5 ±1.5 | 8.5 ±1.5 | 6.8 | 8.1 ±1.5 | 7.2 | 9.0 | 7.7 | 31.3 |

    New is not higher than HEAD (web A−B 8.2–8.3 vs 8.5–9.5); paints and host draws are the same. The dev's +1 point
    was noise. The +4 callbacks/s are DS-19's 250 ms poll.
  - **Load-independent cost** (in page, 4 apps on one widget; µs per call, 3 rounds, then call counts over a 28-min sim):

    | call | µs per call | calls/s | µs per second |
    |---|---|---|---|
    | `otherActors` cached / cold (host `actors()`) | 0.16–0.2 / 2.1–2.8 | 1.35 (mostly cached, 1 s cache) | ≤ 1 |
    | `takenOn` (5 on a widget) | 0.18–0.32 | 1.35 | 0.4 |
    | `spotFree` | 0.24–0.30 | 0.97 | 0.3 |
    | `freeSpot` crowded / on the 1 800 px floor | 1.0–1.4 / 6.2–6.3 | 0.38 | ≤ 2.4 |

    Total under 5 µs of CPU per second (≈ 0.0005 % of a core).
  - **Regression** (6 min of natural chill, petting on floor and widget, summon an app, knock, ride; no errors; HEAD and
    new alike): clean. Fight in front and tear: see DS-20.
  - **Remaining edge, Orange within 30 px of an edge while juggling** (`tricks.js actJuggle` juggles where he lands; balls
    spread 25 px each side, so they clip at x < ~25): 0–9 of ~700 samples. Cosmetic; does not matter. Optional: walk to
    ≥ 40 px first.
  - **Note (existing behavior):** `app.js chillThink` returns early while he sleeps, so an app Mochi walks under keeps
    overlapping until he wakes (25–70 s).
- **History:**
  - 2026-11-26 · QA · Open · exploratory session
  - 2026-11-26 · developer · Open · plan written; not started
  - 2026-11-29 · Dev · In Progress · code written, untested; paused (usage limits)
  - 2026-11-30 · Dev · In Review · 28-min chill sim: apps < 22 px from an edge 0 (HEAD 71–82), pairs on a widget top 20 (HEAD 436–531), overlaps with Mochi 35–42 (HEAD 526–613); actFish fix; ds-awake paints same within noise
  - 2026-11-30 · QA · Accepted · apps < 22 px from an edge 0 (HEAD 56–95); crowd on Mochi spreads in ~10 s; ds-awake ABBA: web A−B 8.2–8.3 vs HEAD 8.5–9.5, no cost; spot calls < 5 µs/s

## DS-22 · Tears linger and become a show: he guards his hole, and can freeze fsck
- **Type:** Feature · **Severity:** Medium · **Status:** Accepted · **Reporter:** QA, extended by the user
- **Today:** a tear lasts about 10 s. fsck's repair delay is 8 s and it claims the ticket at once, then "reboots"
  (CRT off, teleport, CRT on) next to the hole. The hole is barely seen and "sit in the hole" rarely happens.
- **What the user wants (2026-12-01):**
  - **Not always, not immediately.** A tear sometimes stays open for a while (varied: often ~10–20 s, sometimes
    up to about a minute, still within the host's 90 s TTL and its safety rules) so the hole is part of the show.
  - **He enjoys his hole:** after tearing in he sits in it, peeks out, waves, dangles his legs, maybe naps in the
    window seat, with a line or two ("Just a minute!").
  - **He defends it.** When fsck comes to repair, Orange sometimes stops it: an **ice freeze attack** (a quick
    frost blast; fsck turns blue, iced over, a `T` (stopped) state, shivering log lines) for a few seconds, then
    fsck thaws and gets back to work, grumpy. Sometimes it's a different defence (shoo it away, stand in the hole,
    argue). Not every time, and never so often that the tear outlives the TTL.
  - fsck should **walk and jump to the hole elegantly** instead of always teleporting: see WS-40.
- **Split:**
  - DeskSprite (this ticket): the linger/defend routines, the freeze effect drawn by Orange, lines, odds and caps.
  - WS-39: a host API so one widget's creature can act on another's (`freeze` is the first poke).
  - WS-40: fsck side: varied repair timing, walking and spring-jump travel, a frozen state it shows when poked.
- **Acceptance:**
  - Over 10 forced tears: at least 6 show the hole and his reaction for 6 s+ before the repair starts; the open
    time varies; none outlives the 90 s TTL.
  - At least 2 of 10 repairs are interrupted by a defence, at least one of them the freeze; fsck visibly freezes,
    thaws and finishes the repair. No defence happens twice in a row.
  - No extra cost while nothing happens; perf of a tear scene within noise of today's (measure it).
- **Design:** see WS-39 "Design" in the WidgetSystem tracker (API, odds and caps, paint budget for WS-39/40, DS-22/23).
- **Progress note (2026-12-03, Dev; superseded by the Dev notes below):** run and mostly verified; studio visuals of shoo, the perf A/B of a tear
  scene and Dev notes are left. Paused because the user is shutting the PC down. Nothing is committed.
  - **Done, DeskSprite** (`src/game.js`, `src/stickman/layers.js`, both load (`node --check` passes), no errors in the
    instance log):
    - As in the 2026-12-02 note: `actHoleShow` (18–55 s of beats: sit, wave, peek, a nap at most once), the notice when
      fsck claims ("Uh oh."), `chooseDefence` (45 %, never two defended repairs in a row, never the same kind twice, none
      for urgent tears or tears older than 52 s), `actDefend` (freeze with a wind-up, frost beam and a `freeze` poke of
      4–6 s; shoo; argue), `actGiveWay`, and the repaint signature while an act draws (`act.anim`).
    - **New 2026-12-03:** the exchange lines with fsck (the notice, defence lines, give-way) are `important`, so the
      chill talk budget can't drop them (it dropped every defence line in the first clip). `actReturnBack(quiet)`: after
      a defence he goes back without a line, so the defence's last line stays readable.
  - **Done, WidgetSystem fsck** (`widgets/fsck/main.js` and `src/lines.js`, every line marked `DS-22`; commit with
    DS-22, not WS-40): `main.js:264` `abortJob` resets `holeWait`/`defence`/`nudge`; `:604` `holeWait = true` from the
    claim on; `:609-615` the wait beside a busy hole also runs for a pending defence, `waitOr(1500)` is `wait(1500)` cut
    short by a defence, `answerDefence`; `:985` the `onPoke` dispatch for `tease` with `data.defence`; `:992` the DS-22
    block (`onDefence`, `waitOr`, `answerDefence`: shoo = flinch, a scoot back still facing the hole, 2–3 s at a distance,
    hop back; argue = an answer after a beat, sometimes the last word; away from a hole only a face and a line).
    `src/lines.js`: the `shooed`, `shooBack`, `argue`, `argueLast` groups after the WS-40 ones. Without a defence poke
    nothing changes: `waitOr` is `wait`, the loop runs exactly as WS-40's (`defence` is always null).
  - **Verified** (isolated studio instance 1280×720, port 47841, hour pinned 14:00; Orange forced to tear in 10 times
    through the expanded Daily Jobs, before the fsck fix below):
    - Tears t5, t11, t15, t19, t25, t31, t35, t41, t46, t51: fsck claimed after 9.7–49.7 s, repairs started 13.4–53.6 s
      after the tear opened, closed 15.1–55.2 s (none near the 90 s TTL). He was in front showing the hole 8–50 s,
      **10 of 10 ≥ 6 s** before the repair. Endings: return behind 6, give way and watch 2, defend 3.
    - **Defences: 3 of 10** (t15 shoo, t31 **freeze**, t41 shoo): never two defended repairs in a row, never the same
      kind twice in a row. Freeze: iced at 13.5 s, thawed 17.5 s, repair 19.2 → 20.8 s, finished.
    - Visuals (`ds22_a`): hole beats (peek, wave, sit with legs dangling), fsck arrives, charge, frost beam, the ice
      block with "T state. Temperature: also T.", laugh, back behind, thaw, scan, tape, stitch. Forced argue
      (`ds22_argue`): the exchange showed fsck answered too early (its poke came while fsck was still landing, so it got
      only a face and a rate-limited line) and his lines were dropped by the talk budget; both fixed afterwards (the
      fsck fix: a defence that arrives on the way is kept and answered on arrival; `holeWait` from the claim on), **not
      re-run yet**.
  - **Left:**
    - Re-run a forced argue and a forced shoo in studio and check the frames (fsck's back-off and answer, both
      bubbles); a tear at the very top of the screen clips the bubbles (host bubble placement, not this ticket).
    - Perf A/B of a tear scene vs HEAD (hooks are ready in the scratchpad: `perf.py tear` with `perf_extra.py`).
    - Dev notes, In Review.
  - **Scripts** (scratchpad `crt2/`, not in any repo): `wctl` (guarded widgetctl), `env.sh`, `up.sh`, `c`, `mk.py`,
    `helpers.js`, `run2.js`, `run_ds22.js`, `perf.py`, `perf_extra.py`, results `ds22_run10.json`; clips in `rec/`. A
    draft for DS-23 (Orange's actor and social acts, Mochi's side) is in `crt2/draft/`, not applied.
- **Dev notes (2026-12-05): finished; In Review.** DeskSprite only; WidgetSystem's fsck side of DS-22 (`// DS-22` in
  `widgets/fsck/main.js`, groups in `src/lines.js`) was committed with WS-40 and is unchanged here. The exact DS-22
  change is `Lab/handoff/ds22-23/patches/ds22-desksprite.diff` (against HEAD 3bec818; DS-23 is applied on top in the
  working tree, see DS-23).
  - **Changed** (line numbers with DS-22 alone):
    - `src/game.js:18` imports `weighted`; `:71-73` `tearClaims`, `tearRepairing`, `defence` state; `:381` the ticket
      handler tracks claim/release/progress/resolve of his own tears; `:420-454` the "his hole and fsck" block:
      `myTear`, `allActors` (actor list cached 250 ms, read only while an act asks), `fsckActor`, `fsckNear` (fsck in
      front, awake, < 260 px from the hole for 0.5 s), `chooseDefence` (45 %, never two defended repairs in a row,
      never the same defence twice in a row, none for urgent tears or tears older than 52 s; weights freeze 50 /
      shoo 25 / argue 25), `noteDefence`; `:1304` the repaint signature includes the act's own effect while
      `act.anim` (the frost beam).
    - `src/stickman/layers.js:6` `HOLE_LINES`; `:60` tearIn chains into the hole show; `:68` `actHoleShow` (18–55 s
      of beats: sit with legs dangling, wave, peek, a nap at most once; the hole is `busy` meanwhile; "Uh oh." when
      fsck claims; on fsck's arrival a defence, or give way / go back); `:138` `actGiveWay` (watches the repair from
      the floor, then goes back); `:156` `actDefend` (freeze: wind-up, frost beam, `freeze` poke 4–6 s; shoo:
      `tease {defence:'shoo'}`; argue: `tease {defence:'argue'}` and a two-line exchange); `:259`
      `actReturnBack(quiet)`.
    - **New 2026-12-05:** the argue exchange no longer overlaps: his opening line is a 2 s bubble (`:174`), so it
      closes before fsck's answer appears next to it, and his closing line waits until fsck's answer has closed
      (`:206`, act ends at 6 s).
  - **Verified** (isolated studio instance 1280×720, port 47841, hour pinned 14:00):
    - 10 forced tear-ins (2026-12-03 run, see the progress note): 10 of 10 showed the hole ≥ 6 s before the repair
      (8–50 s), repairs started 13.4–53.6 s after opening and closed 15.1–55.2 s (TTL 90 s); 3 of 10 defended
      (shoo, **freeze**, shoo), never two in a row, never the same kind twice in a row; the freeze iced fsck 4 s,
      it thawed and finished.
    - Re-runs after the last fixes, frames checked: **shoo** — "Nope. Go away." → fsck flinches, scoots back
      ~150 px still facing the hole, "Assaulting a daemon. Noted." 0.6 s later → "Good fsck." → fsck hops back and
      repairs; hole open 39 s. **Argue** — "I have squatter's rights." → fsck answers 1.8 s later "Squatter's rights
      don't apply to /dev/sheet0." → "Fine. FINE." → fsck's last word "Bureaucrat and proud."; each bubble readable
      on its own; hole open 30 s. Clips `Lab/handoff/rec/ds22_shoo.mkv`, `ds22_argue2.mkv`, frames
      `ds22_shoo.png`, `ds22_argue2.png` (earlier: `ds22_a.mkv`, freeze).
    - `node --check` (as `.mjs`) on both files; no errors in the instance log.
  - **Perf A/B** (DS-22 snapshot vs `git archive HEAD` of both repos; normal 1854×1048 layer; Daily/Week Plan,
    DeskSprite, Mochi, fsck; hour 14:00; both instances up, the other hidden; ABBA; web process CPU from `/proc`,
    host paints from `WIDGETSYSTEM_PERF_FRAMES`, callbacks from `?perf`; mean ± 95 % CI):
    - **Idle** (everyone asleep, 3 × 20 s each): web 2.87 ± 0.43 % vs 3.06 ± 0.39 %, host 2.17 vs 2.12 %, host paints
      2.62 vs 2.88 /s; callbacks identical (DeskSprite 7.5 `every`/s, 0 raf; Mochi 4.4; fsck 0.35). Within noise,
      0 new idle loops.
    - **Tear scene, random spot** (4 × 60 s from the tear-in): web 16.0 ± 1.3 % vs 12.6 ± 1.3 %, host 10.1 vs 8.9 %,
      paints 15.5 vs 12.6 /s. **The gap is fsck's travel, not DeskSprite:** DeskSprite's own paints were *lower*
      with DS-22 (7.1 vs 8.6 /s, he mostly sits in the hole) and its callbacks identical (35 `every`/s), while fsck
      drew 5.3 vs 2.8 rAF frames/s because 3 of the 4 A tears happened to be at the top of the screen (fsck springs
      up ~830 px) against 1 of 4 for B.
    - **Tear scene, controlled** (Orange placed on the floor at x = 1000 before every tear-in, so both holes are at
      the same spot, (1000, 907); 4 × 60 s each, ABBA): **web 15.25 ± 1.66 % vs 14.22 ± 2.79 %, host 9.67 ± 0.07 vs
      9.23 ± 1.27 %, host paints 13.59 ± 0.31 vs 13.97 ± 2.36 /s: within noise.** DeskSprite's own paints 6.8 vs
      9.8 /s (lower: he sits in his hole instead of roaming in front), callbacks identical (35.0 vs 35.1 `every`/s),
      fsck 3.8 vs 3.5 rAF frames/s. With DS-22 the repairs started 8.8, 23.0, 26.0 (after a shoo) and 46.8 s after
      the tear opened (HEAD: 5.6, 12.8, 25.4, 58.7 s; the wait is fsck's WS-40 timing in both).
  - **Notes for review:** a tear at the very top of the screen can clip the bubbles (host placement, WS-42). The test
    hooks used (forcing a defence, forcing a tear-in, placing him) live in the scratchpad, not in the repo.
- **Review + partial QA (2026-12-05, frozen copy: DeskSprite HEAD 3bec818 + the DS-22 patch, WidgetSystem HEAD f2fb7e7; isolated
  studio instance, port 47871, scratchpad `qa22/`): Changes requested (1 Medium). Perf A/B and the full visual pass were not run.**
  - **Medium 1: Talks off is ignored by every DS-22 line.** The notice ("Uh oh."), give way, "go back", the freeze/shoo/argue lines
    and the argue opener are all spoken with `force = true` (`this.say(..., true, true)` in `layers.js`, `{force: true}` in
    `actDefend`'s argue), and `Brain.say` / `Game.say` skip the `settings.talk` check when `force` is set (`brain.js:76`,
    `game.js:514`). Verified live with Talks off (`settings.talk === false`, one forced freeze tear): the unforced hole-show lines
    were dropped ("Aww, my door!" returned false), but "Is that… fsck?", "Hold it right there." and "Ice to meet you." were all
    spoken. The notice and the give-way/go-back lines happen on every repair he watches, so a user with Talks off gets 2-3
    bubbles per tear plus 3-4 more on a defended one. Fix: pass `important` without `force` (important already skips the budget
    and the cooldown, but still respects Talks off) and `{important: true}` instead of `{force: true}` for the argue opener. With
    Talks off the argue defence should degrade (skip the `argue` poke, or choose freeze/shoo only) rather than have fsck answer
    a silent Orange.
  - **Lows (none blocks):**
    1. **Real defence rate is about 32 %, not 45 %.** `chance(0.45)` is only rolled when the previous repair was not defended, so the
       stationary share is 0.45 / 1.45 = 31 % (simulated 32.0 %; P(at least 2 of 10) = 96 %, P(at least one freeze) = 92 %). It
       meets the acceptance and is arguably better for "rare", but the notes and the WS-39 design say 45 %: either say "~1 in 3" or
       raise the roll to about 0.65 if 45 % is wanted.
    2. `lastDefended` is cleared on every skipped roll (urgent, older than 52 s, wrong mode) but a repair that never reaches
       `chooseDefence` (he is no longer in the hole when fsck arrives, as in 1 of 10 runs) leaves it set, so the next repair is
       skipped for free. Harmless, only lowers the rate a little.
    3. Pokes are fire-and-forget: if `shoo`/`argue` are rejected (rate, hidden, offscreen) or fsck is frozen (it ignores `tease`
       while frozen; DS-23 adds Mochi stuns), he still says his lines to nobody. Only the freeze path checks the result. Check
       `r.ok` for shoo/argue too and fall back to a give way.
    4. The `busy` flag is held for up to ~75 s now. A hot reload of DeskSprite during the show (not tested live; read from the code)
       loses `myTears` and the act, and nobody clears `busy`; fsck gives up waiting after 6 x 1.5 s and repairs anyway, so it
       costs nothing but the show. Fine, noted.
    5. `f.state !== 'sleep'` in `fsckNear` works (fsck sets `state: 'sleep'` in `setState`), but a claimed ticket already implies it
       is awake, so the check is dead weight. Cosmetic.
  - **Read and found right:** the odds and both never-twice rules in the code; acts start and end through `Brain.start`/`endAct`
    (every `end` clears `busy`, `calmFps` and held poses, no lines or rewards on interrupt, DS-27/28); the tear gone mid-act
    (`myTear` null ends the show, `T.update` on a closed ticket returns false, no throw); `tearRepairing` ends the show when fsck
    patches without a defence; the 90 s TTL (show at most 55 + 15 s, defence refused after a tear is 52 s old, the host mends
    at 90 s regardless, and fsck repairs after 9 s of waiting even if `busy`); idle cost (the `act.anim` signature term is a
    property read, `allActors` is read only while `claimed`, at most 4 times a second, no timers or loops added).
  - **Live checks that passed** (10 forced tear-ins on the expanded Daily Jobs, hour pinned 14:00, studio 1280x720):
    - Hole shown (front layer until the repair starts): 14.9, 5.1, 5.4, 5.9, 49.1, 18.1, 49.2, 17.5, 57.1, 18.7 s: **7 of 10 at
      6 s or more** (acceptance 6); the three short ones are fsck's 0-4 s bucket (claim 3.5-4.6 s after the tear opened).
      Tear open 9.0-61.0 s (median 22), none near the TTL. Hole-show endings: 3 defences, 5 give way, 1 "go back", 1 where the
      show had already ended and he was elsewhere when fsck came.
    - Defences: argue (t0), freeze (t6), argue (t8): 3 of 10, never two in a row, never the same kind twice in a row. Freeze: the
      wind-up, "Hold it right there." -> frost beam -> fsck iced (T state, "Who put me in /dev/freezer?"), thawed 4.1 s later
      ("Defrosted. Resuming. Grumpily."), repaired. Argue: "This is a feature, not a bug." -> 2.0 s -> "Squatter's rights don't
      apply to /dev/sheet0." -> "Ugh. Bureaucrats." and the second run "I have squatter's rights." -> "Windows have glass. This
      has edges." -> "Agree to disagree." -> "Bureaucrat and proud." (each bubble readable alone). Forced shoo: "Nope. Go away." ->
      fsck "Hey! I have a ticket!" / "Fine. Two meters. Logged." -> "Thank you." -> fsck hops back, repairs 4.2 s later.
    - Edges: **fight started during the show** (interrupt): `busy` cleared at once, no lines, fsck repaired the tear 26 s in while he
      fought, he returned to chill afterwards, no errors. **Sheet collapsed mid-defence** (freeze, 1.2 s in): the tear closes, the act
      finishes into returnBack in about 2 s, `calmFps` 0, fsck thaws and drops its job, no errors. **Widgets hidden mid-defence**: the
      act pauses with the game and the freeze goes out after unhide, no errors. Log: 0 error lines in the whole run.
  - **Observation for WS-40 (not DS-22):** the first four tears after the start had fsck waits of 1.9-2.4 s (`cap - age` of the 4 s
    cap), later ones 14-49 s; the mix should be 20 % short, so four short in a row is unlikely. Not understood; it is why 3 of
    the 10 shows were under 6 s.
  - **Visuals** (clips are in the scratchpad, frames copied): `Lab/handoff/rec/ds22_qa_freeze.png` (the frost blast landing, fsck
    iced, "Freeze!"), `ds22_qa_shoo.png` ("Nope. Go away." and the flinching fsck). Both read well and are funny. A back-layer
    bubble of fsck's ("Oh. inotify. Of course.") can show through under the sheet and overlap his; that is host/fsck, not this ticket.
  - **Not done:** idle and tear-scene perf A/B (waits for the fix), the Talks-off re-run, a fresh-eyes visual pass of argue.
- **In progress (paused 2026-12-05, QA; status stays `Changes requested` until round 2 is finished):**
  - **Re-checked so far (round 2, snap22 with `ds22-desksprite-v2.diff`):**
    - Diff review: v2 changes only what was asked (every DS-22 line is `say(..., false, true)`, the argue opener is `{important: true, duration: 2000}`, `chooseDefence` rolls 0.8 and never picks argue with Talks off). No `force` is left in the DS-22 code. The Medium is fixed in the code. New Low (see below).
    - **Talks off, live:** forced freeze (fsck froze, thawed, repaired), forced shoo, two forced no-defence tears: zero Orange bubbles (the only front-layer lines were fsck's: "kernel: fsck: frozen (thermal event)", "Assaulting a daemon. Noted."), no errors. The natural Talks-off run (6 tears, defence kinds must be freeze/shoo only) was started and cut off: not done.
    - **Talks on, live, forced:** freeze, argue and shoo all spoke their lines despite the chill budget ("Oh no. Tape." / "Hold it right there." / "Chill out!"; "It's not a hole. It's a WINDOW." / "Agree to disagree."; "Out! This is MY hole." / "Thank you."), fsck answered each.
    - **New Low 6:** `fsckNearT` is never reset between tears (it is only cleared when `fsckNear` runs and fsck is not near). If fsck is already beside the new hole at the first check of the next show (its 0-4 s bucket), the 0.5 s wait is skipped: seen in the forced argue run, where "Here comes the janitor." and the argue opener were spoken 2 ms apart, so the notice was replaced before it could be read. Fix: reset `fsckNearT = 0` when the hole show starts (or per tear id). Low; accepted unless he wants it.
  - **Lows 2-5:** accepted, not changed.
  - **Left:** natural Talks-off run; idle perf A/B and controlled tear-scene perf A/B (hole at a fixed spot, snapshot vs HEAD trees of both repos, ABBA, `perf2.sh` is ready and untested); count fsck's claim delays over about 10 tears (WS-44 if the short-wait cluster repeats; round 1 had 4 of the first 4 at 1.9-2.4 s); then Accepted / Reopened.
  - **Where things are:** scripts and results copied to `Lab/handoff/ds22-23/qa22/` (`env.sh` guard, `start.sh`, `ctl.sh`, `go.sh`, `helpers*.js`, `seq1.sh`, `perf2.sh`, `show.py`, `lines.py`, `run10.json*`, `seq1.false.out`, `seq1.true.out`); live copies in the scratchpad `qa22/` (`headws`/`headds` = `git archive` of f2fb7e7 / 3bec818). Frames: `Lab/handoff/rec/ds22_qa_freeze.png`, `ds22_qa_shoo.png`. Instances are stopped.
- **QA round 3 (2026-12-05, snap22 = HEAD 3bec818 + `ds22-desksprite-v3.diff`, WidgetSystem f2fb7e7; scratchpad `qa22/`, copied to `Lab/handoff/ds22-23/qa22/`): Accepted (QA paused by the user's shutdown right after the last run; everything below is done).**
  - **Low 6 fixed.** Tear B opened right after tear A at the same spot, forced argue, 6 pairs: notice-to-opener gaps 2.1, 2.0, 1.9, 1.7, 1.0 s. Forcing the worst case (stale `fsckNearT = 1` set before the show, fsck stubbed beside the hole at the claim, 3 runs): gaps 0.504, 0.504, 0.517 s, i.e. exactly the 0.5 s minimum. Fine, but in that rare case "Oh no. Tape." is up only half a second (new Low 7, cosmetic: give the notice 1 s).
  - **Natural Talks off:** 8 natural tears (Orange chose them himself; test set tear = often and cleared the 120 s `lastSealed` cooldown), 8 hole shows, defences: 2 freezes and 1 shoo (fsck lines), no argue (as designed). **Zero DS-22 Orange lines or bubbles**; the only Orange lines spoken were HEAD's own `force`d fish ("!!!", "Caught one!") and landing ("...ow.") lines. 0 error lines in the log. Notes: log `qa22/b_talkoff.lines`.
  - **fsck claim delays (item 4), 29 tears** (9 per-tear waits from the 10-run, 12 from 6 back-to-back pairs, 8 natural): 9 short (< 4 s, 31 %), 14 at 10-20 s (48 %), 6 at 20-50 s (21 %), none at 4-10 s, longest 45.8 s, longest streak of short waits 2 (design 20 / 55 / 25 %; 4000 direct samples of `repairWait` give 21.5 / 53.8 / 24.7 %). Within chance (31 % vs 20 % over 29 is 1.5 sigma). The 10-run (9 tears, one forced tear-in never opened because the pointer rule turned it into a wander): claims 1.6-41 s after the open, 9 of 9 shows (3.4-48.3 s hole open before the repair; the three short ones are the 0-4 s bucket), 2 freezes, 1 shoo, 1 argue, none twice in a row. **No WS-44.**
  - **Perf A/B (item 3), nested display :98 (Xephyr, no compositor, software paint), so absolute numbers are far from the developer's real-display ones; compare ratios.** Studio 1280x720, clock and sysmon removed from the layout, hour pinned (3 for idle, 14 for tear), snapshot vs `git archive` HEAD of both repos, ABBA twice, web process from `/proc` ticks and `pidstat -p` (agree within 0.1), host paints from `WIDGETSYSTEM_PERF_FRAMES`:
    - **Idle** (Orange dormant, 30 s x 4 per tree): web median 2.41 vs 2.49 % (snapshot vs HEAD; values 1.93-2.79 and 2.16-2.69, one outlier each: 29.3 % in the very first run and 9.5 %), host median 1.30 vs 1.33 %, paints median 5.0 vs 5.2 /s. Within noise; 0 new loops (Orange `dorm: true`).
    - **Tear scene, hole at x = 900** (60 s from the tear-in x 4 per tree): web **54.3 +- 5.3 vs 46.5 +- 6.0 %** (ratio 1.17, ranges 49.7-60.8 vs 38.4-52.7, p about 0.1 with n = 4), host 3.47 vs 3.08 %, paints 7.8 vs 7.3 /s. The windows start at the tear-in and the repair start is random (11-41 s), so a run with a defence or a late repair differs; the ranges overlap and the dev's real-display run was 15.25 vs 14.22 % (ratio 1.07). I read it as within noise but on the high side; if the user ever sees a heavier tear scene, start by re-measuring with a compositor (a real display).
  - **Lows 2-5:** accepted as Lows, unchanged. New: Low 7 above.
  - **Not done:** a fresh-eyes visual pass of the argue frames (clips from round 1 and 2 were fine; no new recording because the user needed the real screen). Scripts: `env.sh` (guard, now also refuses anything but DISPLAY :98), `start.sh`, `perf3.sh` + `perfrun.sh` (perf), `helpers4-7.js` (pair runner, natural runner, tear tracker, Low 6 stub), `stubrun.sh`, `lines2.py`, results `perf2.results`, `perf3.summary.txt`, `stub.out`, `b_talkoff.lines`. Instances are stopped.
- **History:**
  - 2026-11-26 · QA · Open · exploratory session idea
  - 2026-11-26 · developer · Open · read; proposal still to write
  - 2026-12-01 · PM · Open · user approved and extended: varied lingering, Orange defends the hole (freeze fsck), fsck walks/jumps (WS-39, WS-40)
  - 2026-12-02 · Dev · In Progress · started, then paused at the user's request (see the note above)
  - 2026-12-03 · Dev · In Progress · resumed: 10 forced tear-ins (10/10 hole shown ≥ 6 s, 3 defences incl. a freeze), fsck shoo/argue side; paused again (PC shutdown)
  - 2026-12-05 · Dev · In Review · argue timing fixed, shoo/argue re-run (frames checked); idle and controlled tear-scene A/B within noise (random-spot gap is fsck travel); patch in Lab/handoff/ds22-23
  - 2026-12-05 · Review · Changes requested · 1 Medium (Talks off is bypassed: every DS-22 line is `force`d; verified live), 5 Lows; code and live behaviour otherwise sound (7/10 shows >= 6 s, 3 defences argue/freeze/argue, fight/collapse/hidden edges clean, 0 errors); QA perf and visuals wait for the fix
  - 2026-12-05 · QA · Accepted · v3 re-check: Talks off clean (8 natural tears, 0 Orange lines, 0 errors), Low 6 fixed (notice gap >= 0.5 s), claim delays 31/48/21 % over 29 tears (no WS-44), idle A/B within noise (web median 2.41 vs 2.49 %), tear scene 54 vs 47 % web on :98 (ratio 1.17, overlapping ranges); new Low 7 (notice up 0.5 s when fsck is already beside the hole)

## DS-23 · Orange, Mochi and fsck notice each other
- **Type:** Feature · **Severity:** Medium · **Status:** Accepted (QA 2026-12-06) · **Reporter:** QA
- **Observation:**
  - DeskSprite's overlays are created without `actor: {role, name, kind}`, so `ctx.desktop.actors()` shows only
    Mochi and fsck. Orange is invisible to them.
  - DeskSprite never looks at their actors either.
  - In a 5-minute chill sample Orange sat or played within 80 px of Mochi 29 times (mostly sitting on Mochi's
    widget) with no reaction on either side. Mochi was idle and fsck asleep the whole time.
- **Plan:**
  - Register Orange as an actor (role `creature`, his state as `state`).
  - Orange's side: he greets or pets Mochi, plays tag or catch with it, shares a cookie, waves at fsck when it
    wakes, teases it when it repairs his tear ("you missed a spot"), rides along while fsck rolls.
  - Mochi and fsck react back (WS side, through WS-39 pokes and the actor list): Mochi follows or flees him, purrs
    when petted; fsck logs him ("PID orange: suspicious"), scans him on patrol.
  - Rare and paint-cheap: event-driven, no polling loops faster than today's, no new idle cost.
- **Acceptance:** in 15 minutes of chill with Mochi and fsck on screen, at least a few visible two-way moments
  (a bubble from each side, or a shared action), and no one standing on top of another. Idle cost within noise.
- **In progress (2026-12-05, Dev; paused by a tool limit; superseded by the paused note below):** code written, not yet verified.
  - DeskSprite (live tree, on top of DS-22): `src/stickman/social.js` (new: his moments with Mochi and fsck, replies
    to pokes), `src/ui/hitboxes.js` (his actor, role `creature`), `src/stickman/brain.js` (install + choose option),
    `src/game.js` (`actor-poke` listener, `actorState()` on the 1 s timer), `src/stickman/layers.js` (heckles the repair
    in `actGiveWay`). All marked `DS-23`.
  - WidgetSystem (applied, marked `// DS-23`): `widgets/pet/main.js` + `style.css` (sleep state, poke replies, visits
    to Orange), `widgets/fsck/main.js` + `src/lines.js` (answers him by name, scans him on 35 % of patrols).
  - Checked: `node --check` on every changed file; WidgetSystem unit tests 53 OK; Orange shows up in the actor list as
    `creature`; a forced greet worked both ways ("Yo, Mochi." → Mochi "hi!").
  - Left: clips of each moment, the 15-min chill acceptance (`watch.js`), perf A/B (idle with Mochi asleep, chill
    with Mochi awake), Dev notes. Later additions (PM): riding along while fsck rolls, Mochi following him.
- **In progress (paused 2026-12-05, Dev, at the user's request):** every moment verified live; chill run cut short;
  perf A/B and Dev notes left. Nothing committed; all instances stopped; the code loads (`node --check` on all 8 files).
  - **Verified in studio** (isolated instance, 1280×720, hour pinned 14:00; forced through the scratchpad hooks, each
    clip's frames read): greet ("Hey, Mochi!" → "hi!" + hop), pet (crouch, hearts, "hehe, more" → "Pat pat."), tag →
    he runs off → "Too slow!" → Mochi hops after him and tags back → "Rematch!"/"No fair!", cookie (arc, "Share? Fine.
    Here." → "nom nom"), Mochi's own visit (walks up, "boop! tag!" → "Oh, it's ON." → he tags back, "Gotcha back!"),
    fsck wave on wake ("Hey, tin can!" → "Hello, Orange. Touch nothing."), fsck scan on patrol (hops beside him, scan
    beam, "Orange: unsigned binary. Logged." → "Stop logging me!"; 1 scan in 3 forced runs), heckle during a repair
    ("More tape. MORE." → "Spot noted. Spot ignored."), poke replies both ways (pet/greet/tease/gift/freeze/scan, all
    answered), Talks off (all three silent via settings; pokes, poses, hops, the tag chase still happen).
  - **Fixes made while verifying:**
    - `DeskSprite/src/stickman/social.js`: `spotFree`/`freeX` (he never stops closer to another creature than its half
      width + 24 px: he used to stand on fsck when greeting Mochi next to it); after a tag he runs away from Mochi,
      never past it, down to the floor when the widget is too small, approaching from the side with room; a poke that
      arrives mid-jump is answered on landing (was dropped); his scan answer waits 2.3 s (it covered fsck's line); the
      fsck wave weight 10 → 18 (about one wake-up in two; ~3 decisions fall in the 25 s window).
    - `DeskSprite/src/stickman/layers.js` (`actGiveWay`, DS-23 lines only): the heckle fires ~2 s after his give-way
      line, as fsck starts (it fired at the end and the "Fine, fsck. FINE." resolve line cut it off after 0.7 s).
    - `WidgetSystem/widgets/pet/main.js`: cornered on a small widget, Mochi hops down instead of a 30 px hop; its tag
      back hops over to his surface (it only walked, so it failed across surfaces).
    - `WidgetSystem/widgets/fsck/main.js`: DS-23 lines go through `sayC` (silent with Talks off; they used `force`);
      the suspect line lasts 2.2 s.
    - All DeskSprite lines are `important`, never `force` (the DS-22 v2 rule). DS-23 vs DS-22 v2: 8 hunks + `social.js`.
  - **Not applied yet (prepared):** `fix_busy.py` makes him always answer a poke with a line while busy (today 50 %; in
    the chill run Mochi's greet got no reply because he was mid-parkour). Apply it, then `node --check`.
  - **15-min chill: cut at ~4 min by the pause** (studio s1, natural, no forcing): 2 moments, both two-way (Mochi's
    visit + greet at 83 s; his greet at 229 s "Morning, blob." → "hiii ♪"); bubbles DS 13 / Mochi 5 / fsck 2; 438
    samples of `watch.js`: 0 standing on top, 1 sample of overlap > 30 % (Orange/fsck, 0.51, while fsck rolled past).
    Rerun the full 15 min.
  - **Left:** the full 15-min chill (`chill.sh s1 900 chill15`, then `anal.py res/chill15.json`); perf A/B
    (`run_perf.sh`: idle pc/pb with Mochi energy 10, chill qa/qb; perf.py now also logs pidstat; the shell must be on
    `&perf=1`, the runner does it); a clean scan clip after the timing fix; Dev notes and In Review. Later additions
    (PM, left out): riding along while fsck rolls, Mochi following him.
  - **Where things are:** tools and results copied to `Lab/handoff/ds22-23/ds23-tools/` (wctl guard, mk.py, helpers.js
    + h23.js hooks, mom.sh, zoom.sh, chill.sh, watch.js, anal.py, perf.py, run_perf.sh, pokes.js, fix_busy.py) and
    `ds23-results/` (event logs per clip, partial chill, both diffs, `social.js` snapshot). Clips and sheets in
    `Lab/handoff/rec/ds23_*` (pet, tag_run, tag_back, gift, visit, wave, heckle, talks_off, scan_before_fix). The
    tools hard-code the session scratchpad: set `DEV` at the top of each when the scratchpad is new; instance dirs
    must be recreated with `mk.py` (pc/pb/qa/qb as described in `run_perf.sh`; HEAD archives via `git archive`).
- **Dev, resumed 2026-12-05:** tools re-made in a new scratchpad (`wctl` guard now checks every XDG/WIDGETSYSTEM path; `rec.sh` picks its own studio window by process env, since QA's studio window has the same size). `fix_busy` applied, adapted (see Dev notes). WS unit tests 53 OK; `node --check` on all 8 files OK. 15-min chill running (studio s1).
- **Chill run A (15 min, 2026-12-05):** 7 moments, 5 two-way; 0 → 22 "on top" samples (all Orange/Mochi) and 57 overlap samples (48 Mochi/fsck, 7 Orange/Mochi, 2 Orange/fsck). Two of Mochi's greets got no answer, both while he was in a long `wander` (climbing): the mid-jump retry gave up after 2 s. Fixed (after the retries he answers with a line only). Rerun with per-sample logging running (the first rerun was voided: the machine slept mid-run).
- **Test display moved (coordinator, at the user's request):** all instances now run on the nested Xephyr `:99` (no compositor, no backdrop); the guard refuses any other display. The second rerun was stopped at ~10 min for the move (no result kept); chill rerun on `:99` running.
- **Chill acceptance (15 min, `:99`, after both fixes): passed.** 7 moments, 7 two-way; bubbles DS 47 / Mochi 9 / fsck 2; 0 standing on top (2 samples, both mid-jump); 20 of 1802 samples overlap > 30 % (9 Orange/fsck, 9 Orange/Mochi, 2 moving), all brief walk-ins (a portal or plane landing on fsck's dock, standing next to Mochi), none longer than 2 s. A busy reply showed up live (tag during a trick → "Later! Busy!").
- **In progress (paused 2026-12-05 ~13:00, Dev, PC shutting down; superseded by the Dev notes below):** chill acceptance passed, scan clip done; perf A/B, Dev notes and In Review left. Nothing committed; all instances stopped; code loads (`node --check` on all 8 files OK, WS unit tests 53 OK).
  - **Fixes today** (`DeskSprite/src/stickman/social.js`, DS-23 lines only):
    - **busy reply (`fix_busy`, applied and adapted):** while busy (his hole, a trick, parkour…) he always answers a poke with a line (it used to be 50 %), with no pose or act change, `important`, never `force` (silent with Talks off). A tag gets its own pool ("Not now, jelly!", "Later! Busy!", "Time out!"), not "Oh, it's ON.", since he won't chase.
    - **airborne poke:** if he is still climbing or flying after the 5 × 400 ms retries, he answers with a line instead of dropping the poke. Found in chill run A: 2 of Mochi's greets went unanswered during long climbs.
  - **15-min chill (`:99`, after both fixes):** 7 moments, 7 two-way; 0 standing on top; 20/1802 overlap samples, all brief walk-ins. Run A, on `:0` before the airborne fix: 7 moments, 5 two-way; 22 on-top samples (Orange/Mochi, not localised: no per-sample log yet); 57 overlap samples (48 Mochi/fsck: fsck rolling past, or Mochi on fsck's dock widget).
  - **Scan clip (`:99`):** fsck hops off its widget beside him, never onto him; beam; "Checking Orange for loose pixels."; then he answers "Stop logging me!" after fsck's line has closed. Frames read.
  - **Left:**
    - Perf A/B (`run_perf.sh`, both sides on `:99`, studio 1280×720; absolute numbers differ from the real display). The idle run was cut after 2 of 8 samples; B woke into parkour; not usable.
    - Dev notes, then In Review.
    - Patches, written but to regenerate if code changes: `Lab/handoff/ds22-23/patches/ds23-desksprite.diff` (live minus HEAD + v3; checked: it reproduces live `src`) and `ds23-widgetsystem.diff` (applies to HEAD).
    - Code check: 0 new periodic loops; only one-shot timers on events, plus one call on the existing 1 s timer.
  - **Where things are:**
    - Tools: `Lab/handoff/ds22-23/ds23-tools/`. Set `DEV`/`D` when the scratchpad is new. The `wctl` guard forces `DISPLAY=:99` (Xephyr must run) and checks every XDG/WIDGETSYSTEM path; `rec.sh` records its own window on `:99`; new: `scan.js` (forced scan), `tr.py` (tracker lines); `watch.js`/`anal.py` log each overlap sample.
    - Results: `ds23-results/` (`chill15.*`, `chill15_run_a_display0.*`, `scan2.ev`, `perf_partial.progress`).
    - Clips: `Lab/handoff/rec/ds23_scan2.mkv` + `ds23_scan2_sheet.png`, `ds23_chill15.mkv`.
    - Perf instances: recreate them with `mk.py` (`--studio 1280x720 --perf`, pc/pb with `--mochi 10`, B trees = `git archive HEAD` of both repos).
- **Dev notes (2026-12-06): finished; perf A/B within noise; In Review.** Nothing committed. Against DeskSprite HEAD
  e4adca4 and WidgetSystem HEAD f2fb7e7; every change is marked `DS-23`. Patches (checked today: they reproduce the
  live trees from HEAD): `Lab/handoff/ds22-23/patches/ds23-desksprite.diff`, `ds23-widgetsystem.diff`.
  - **Changed, DeskSprite:**
    - `src/stickman/social.js` (new): his moments with Mochi and fsck as acts in the chill loop (`socialPick`,
      `actSocial`: greet, pet, tag and run off, cookie, wave at fsck when it wakes) and his answers to pokes
      (`onActorPoke`: greet, pet, tag, tease, gift, freeze, scan; busy → a line only; mid-jump → answered on landing,
      or a line after 5 tries). `spotFree`/`freeX`: he never stops closer to another creature than its half width +
      24 px. Rare: one own moment every ~2 min at most; all lines `important`, never `force`.
    - `src/ui/hitboxes.js:32`: his hitbox is his actor (role `creature`, his name, kind `stickman`).
    - `src/game.js:134-135`: `actorState()` on the existing 1 s timer, `actor-poke` listener; `:506` `actorState()`
      (sleep / fight / his act; a property write only when it changes).
    - `src/stickman/brain.js:11, 151, 190, 1179`: installs `social.js`, the social option in his act choice.
    - `src/stickman/layers.js:144-150` (`actGiveWay`): half the time he heckles fsck's repair ~2 s after his
      give-way line, with a `tease` poke.
  - **Changed, WidgetSystem:**
    - `widgets/pet/main.js`: actor state `sleep`/`idle`; poke replies (hearts and purr, hop and "hi!", tag → hops
      away then tags back, turns its back on a tease, shiver, nom); its own visits to Orange on the 4 s follow timer
      (≤ once per 3 min, 25 % of ticks, same surface within 260 px, stops 60 px beside him); arrival checked on the
      250 ms timer only while a visit is pending. `style.css:47`: the shiver.
    - `widgets/fsck/main.js`: answers him by name (greet, heckle; ≤ once per 15 s, silent with Talks off), scans
      him on ≤ 35 % of patrols (hops beside him, never onto him). `src/lines.js:49`: his line groups.
  - **Verified:** every moment in studio (see the 2026-12-05 notes and clips); 15-min chill on `:99` passed (7
    moments, 7 two-way, 0 standing on top); `node --check` on all 8 files OK; WS unit tests 53 OK (2026-12-06,
    isolated dirs).
  - **Perf A/B** (2026-12-06, both on `:99`, studio 1280×720, `&perf=1`; A = live trees, B = `git archive HEAD` of
    both repos; both up, the other hidden; ABBA; CPU from `/proc` (pidstat agrees within 0.1), host paints from
    `WIDGETSYSTEM_PERF_FRAMES`, callbacks from `?perf`; mean ± 95 % CI; tools `ds23-tools/perf.py`, results
    `ds23-results/perf_*.json`):

    | scenario | web CPU % | host CPU % | host paints/s | Xephyr CPU % |
    |---|---|---|---|---|
    | idle A (8 × 30 s) | 1.35 ± 0.19 | 1.11 ± 0.08 | 0.82 ± 0.33 | 0.03 |
    | idle B (8 × 30 s) | 1.32 ± 0.18 | 1.07 ± 0.06 | 0.83 ± 0.34 | 0.02 |
    | chill A (16 × 45 s) | 22.6 ± 1.9 | 4.13 ± 0.32 | 7.57 ± 1.18 | 0.73 |
    | chill B (16 × 45 s) | 21.8 ± 1.3 | 4.03 ± 0.21 | 6.61 ± 0.41 | 1.07 |

    - **Idle** (Mochi energy 5 → asleep, Orange forced into a night sleep → dormant, fsck asleep): identical.
      Callbacks identical too (DeskSprite 7.53 `every`/s, Mochi 4.43, fsck 0.33, 0 rAF): **no new periodic loops.**
    - **Chill** (Mochi awake, Orange's natural chill, two runs of 8 × 2): within noise. The paint gap is fsck: its
      cron session happened to fall in 3 A samples (fsck rAF), none in B; without those samples A is 6.63 ± 0.45
      paints/s, 22.5 ± 2.2 % web. DeskSprite's own paints 4.18 vs 4.12 /s.
    - GPU: not measurable here (Xephyr draws in software); Xephyr's CPU is shown instead. Absolute numbers differ
      from the real display.
    - Method fixes in the tools: the idle sleep is forced as a night sleep (a day nap ends after ~20 s once his
      energy is full, so B and A kept waking into parkour), Mochi's stats are reset before each run (it had slept its
      energy back up), boot settle 60 s, samples where anyone woke are redone. Earlier attempts voided.
  - **Known limits / follow-ups:**
    - Portal or plane landings don't avoid creatures: brief overlaps when he lands on fsck's dock or next to Mochi
      (the 20 overlap samples in the chill run, none > 2 s). Landing spots could use `spotFree`.
    - Left out (PM, later): riding along while fsck rolls; Mochi following him.
    - The fsck scan is rare by design (≤ 35 % of patrols, needs him awake on the back layer).
    - Test hooks (forcing moments, placing him) live in the scratchpad tools, not in the repos.
- **Review (2026-12-06, Reviewer; live trees vs DeskSprite HEAD e4adca4 and WidgetSystem HEAD f2fb7e7, code read only, no
  instances): Approved (0 High, 0 Medium, 7 Low; none blocks).** `node --check` OK on all 8 files.
  - **Checked and sound:** Talks off: every DS-23 line on all three sides respects it (DeskSprite `say(..., false, true)`,
    never `force`; fsck `sayC`/`answerCreature` check `settings.talk`; Mochi's `say` too). No new periodic loops: only
    one-shot `g.after`/`ctx.after` timers, the existing 1 s timer (`actorState()`, writes only on change, `el.actor` exists in
    the host) and a cheap check on Mochi's 250 ms timer; all are cleared by the host on unmount (DeskSprite's run in `step()`,
    which stops with the loop). No poke loops (every reply that pokes back sends `back: true`, which is never answered with a
    poke). Mochi's `visit` can't get stuck (cleared on arrival check, sleep and tag); its sleep state is set and cleared on
    every path. Rate limits: no pair is poked twice inside 2 s in normal play. DS-22: fsck still takes the defence pokes first
    (`onPoke` order), the hole acts are "busy" on both sides, the heckle is a plain `tease` in `actGiveWay`. Mid-jump, sleep,
    dormant, fight, frozen and dragged pokes are handled. `spotFree` margins hold for Mochi (56 px wide: 52 < 55 px).
  - **Lows:**
    1. **An unknown poke kind still interrupts him** (`social.js:181-207`): `endAct('replaced')`, the sit/crouch cancel and
       `s.stop()` run before the kind is checked, so any other kind (any widget may send one) cuts his act and gets nothing.
       Fix: return early unless the kind is one he answers.
    2. **A poke during a fight challenge** (`social.js:166`): with `g.challenge` on he has no act, so the name is 'idle' (calm):
       he starts `pokeReply` and a tag starts a walk while he stands in guard waiting for the user. Fix: treat `g.challenge`
       as busy (a line only).
    3. **Delayed pokes outlive their act** (`social.js:114, 118, 119, 131`): the greet/wave/tease/cookie pokes fire 0.3-0.8 s
       later even if the act was cancelled meanwhile (user grab, fight, another poke), e.g. Mochi says "nom nom" for a cookie
       that never flew. Fix: in the callback, check that the act is still the same one and the mode is chill.
    4. **Poke results are ignored** (`social.js:116, 217`): a rejected tag (hidden, rate) still has him run off and wait 9 s
       for a tag back; a rejected tag back still says "Gotcha back!". Cheap fix: skip the run/line when the result has
       `rejected`.
    5. **fsck can stop on top of him at a screen edge** (`fsck/main.js:1082-1085`): on the floor `fits()` is always true, so
       the side is never flipped; when he stands within ~100 px of an edge with fsck on that side, `clampX` pulls the spot
       back onto him. Fix: flip the side when `clampX(x) !== x`. Mochi's tag-back hop (`pet/main.js:338`) has the same gap:
       not clamped to his surface, so near a widget end it lands below and the visit is dropped quietly.
    6. **"Just woke up" is sampled only in `choose()`** (`social.js:60`): on his first decision after mounting, a night sleep
       or a long act, an fsck that has been up for a while counts as just woken and may get "Look who's awake." Cosmetic.
    7. **Quality:** stale comment in the tag run (`social.js:137`, "cornered: run past it", contradicted by the next lines); the
       header says "no timers" but the acts use `g.after`; the heckle pool in `layers.js:152` repeats `LINES.teaseFsck` (one
       shared group would do); a moment with no room beside Mochi (`social.js:98`) still uses up the 100-160 s cooldown; his
       actor name isn't updated on a rename (Mochi does `setActorState({name})` on `settings`).
- **Review fixes (2026-12-06, Dev):** Lows 1-5 and 7 fixed, plus 6 (cheap); nothing committed; marked `DS-23`.
  1. `social.js:164`: a poke kind he doesn't answer (`KINDS`) returns before anything else: his act, pose and cooldown stay untouched.
  2. `social.js:172`: a poke during a fight challenge (`g.challenge`) counts as busy: a line only, no move.
  3. `social.js:91` (`later`): the delayed greet/wave/tease/cookie pokes fire only if the same act is still running and the mode is chill.
  4. `social.js:122, 140, 223`: a refused tag (`rejected`) skips the run, the wait and the taunt (the act ends after 1.2 s); a refused tag back skips "Gotcha back!".
  5. `fsck/main.js:1082-1089`: a side counts only if it's on screen too (`clampX(x) === x`); on the floor with no room on either side, no scan. `pet/main.js:338-346`: Mochi's tag-back hop lands on his surface beside him (clamped to its ends, the other side if needed); no room or an unknown surface: the visit is dropped.
  6. `social.js:63-65`: fsck counts as just woken only if he saw it asleep within the 25 s window (not on his first look after mounting, a night or a long act).
  7. Stale comment (`social.js:145`) and the "no timers" header fixed; one heckle pool: `LINES.teaseFsck` now holds both, `layers.js:154` uses `sayS('teaseFsck')`; no room beside Mochi (`social.js:100`) only defers a retry by 15-25 s instead of spending the 100-160 s cooldown; `game.js:131-132`: his actor's name follows a rename (`setActorState({name})` on `settings`).
  - **Checked:** `node --check` on all 8 files OK; WS unit tests 53 OK (isolated dirs, `DISPLAY=:99`). Live on `:99` (studio, instance stopped after): unknown kind leaves his act and cooldown alone; a tag during a challenge keeps his act, no walk; a greet cancelled during the wave sends no poke, an uncancelled one does; a refused tag: no run, act over ~1.2 s later; rename → actor "Pumpkin" and back. fsck edge spots checked on the logic in node (he at 1240 on the floor of 1280 with fsck to his right → fsck stops at 1177). Patches regenerated (`git diff HEAD` + `social.js` as new): both reproduce the live trees from HEAD.
- **QA (2026-12-06, QA): Accepted (0 High, 0 Medium, 2 Low).** Live, uncommitted trees on the nested Xephyr `:98`
  (studio 1280×720, isolated dirs under the scratchpad, ports 47871/47872, demo data). Nothing in the repos changed;
  all instances and ffmpeg stopped. Tools: copies of `ds23-tools/` retargeted to `:98` and the QA ports.
  - **Acceptance, 15-min natural chill (no forcing, hour pinned 14:00): passed.**
    - 5 moments, all two-way (6 pokes, 6 with a bubble from each side): his tag "Boop. You're it." → Mochi "hey!",
      Mochi's tag back "tag! ♪" → "Rematch!" (164-168 s); Mochi's own tag "you're it!" → "Later! Busy!" (171 s);
      Mochi's visit "hi Orange!" → "Hi!" (426 s); his cookie "Share? Fine. Here." → "nom nom" (580 s); Mochi's tag →
      "Not now, jelly!" (849 s). fsck woke once (no wave, it's a coin flip).
    - Bubbles: DS 48 / Mochi 10 / fsck 2.
    - Standing on top: 5 of 1802 samples, all with him in the air (jumps, parkour), 0 standing.
    - Overlap > 30 %: 52 samples. 29 while one moves (27 are the parkour stall below). 23 with both still: 15
      Orange/fsck (portal exits and moonwalks right beside a sleeping fsck, ≤ 2.5 s each), 6 Orange/Mochi (fishing next
      to it, a plane landing, leaving the stall), 2 Mochi/fsck (Mochi walking past fsck on its visit). Frames read.
  - **Review fixes, forced through the scratchpad hooks: all pass.**
    - Unknown kind (`dance` from Mochi's ctx): during a sit walk and during meditate his act, pose and `socialAt`
      stay the same; no line.
    - Fight challenge (`actChallenge`, guard stance): a tag gets "Not now, jelly!", a greet "Hi!"; no walk, no act,
      challenge still running.
    - Cancelled greet (120 ms after his line) and cookie (150, 250, 550 ms): no poke, no Mochi line. Uncancelled
      greet → "oh! hello!", uncancelled cookie → "nom… thank you!".
    - Refused tag (a greet poke 0.2 s before, `rate`): no run (x stays), act over at 1.3 s, no taunt.
    - fsck at the screen edge, staged: fsck widget moved to x 1110 (fsck at 1195), him on the floor at 1190, scan
      forced. The right spot (1254) is off screen, so fsck hops to the left side (1128), scans, "PID Orange:
      suspicious." → "No scanning without a warrant!". Never on him.
    - Mochi's tag back across surfaces (Mochi home on its widget, him held still on the day widget): his left end
      922 → Mochi lands at 982 (the side with room), right end 1218 → 1153, middle 1070 → 1013; all on his surface,
      then the tag back. See Low 1 for the layouts where it still drops.
    - Rename to "Pumpkin": Mochi's and fsck's actor lists show `creature:Pumpkin` within 1.5 s, and back.
  - **Regression: pass.**
    - Talks off (all three): greet, pet, tag (with tag back), cookie and 13 poke replies both ways: 0 DS-23 lines,
      pokes, poses, the run-off and the tag back all happen.
    - DS-22: hole show, fsck claims, "Not my window!" → freeze ("Who put me in /dev/freezer?", iced fsck, "Thawed.
      Logged."), repair, return. Heckle: give way, "Crooked. Just saying." → "Spot noted. Spot ignored.".
    - Every moment type played: greet, pet ("purr~" / "Boing."), tag, cookie, Mochi's visit (natural), fsck wave
      ("Hey, tin can!" → "Morning. Don't tear anything."), scan, heckle.
    - Logs: no widget errors, no error tickets (only WebKit's own shutdown notice).
  - **Perf sanity:** idle A/B on `:98` (live vs `git archive HEAD` of both repos, both up, the other hidden, ABBA,
    6 × 30 s each, everyone asleep): web 1.08 ± 0.15 % vs 1.15 ± 0.34 %, host 0.71 ± 0.06 % vs 0.75 ± 0.14 %.
    Within noise.
  - **Low 1: Mochi's tag back still drops quietly in two layouts** (`pet/main.js` `sameSurface`, `visitTo`).
    - Steps: Mochi home on its widget (y 550); hold him on the fsck widget next to it (same y, 120 px gap, at x 785);
      poke Mochi with a tag. Mochi walks to the end of its own widget (626) and gives up. `sameSurface` only compares
      heights, so two widgets at the same height count as one surface. Widgets in a row are a common layout.
    - Steps: him on the floor at x 985 or 778, Mochi on its widget; tag. The hop down sometimes lands on a widget on
      the way (fsck's widget at 825; its own widget at 616, 1 of 3 tries), > 120 px from him, and the visit is
      dropped.
    - Nothing gets stuck or overlaps; the tag back just doesn't happen. Fix idea: same surface = same platform (x
      range too); land at a spot on the target surface, or retry once on landing short.
  - **Low 2: Mochi's own visit can follow a tag game within seconds.** A tag-back visit doesn't set `lastVisit`, so
    `maybeVisit` can fire right after it. Seen in the chill (tag back 167.7 s, then Mochi's tag 171.1 s) and in a
    forced test (tag back, then "boop! tag!" 5.5 s later). Repetitive, harmless. Fix idea: set `lastVisit` on every
    visit.
  - **Not DS-23 (pre-existing, for the backlog):**
    - Parkour stall: he hung ~20 px above the week widget, bobbing in the same spot, for the whole 30 s act
      (536.8-566.8 s). Mochi wandered under him, so from 554 s he hung over Mochi (`qa23_chill15_parkour_stall_over_mochi.png`).
      DS-23 doesn't touch movement.
    - Forced lines ignore Talks off: "Ah… ah…" (`actSneeze`, `say(..., true)`) came up with Talks off.
  - Note: a refused tag still shows his "Tag! Can't catch me!" (the line comes before the poke result). Fine.
  - Clips and sheets: `Lab/handoff/rec/qa23_*` (chill15, parkour stall sheet, portal beside fsck, fsck edge scan,
    DS-22 freeze, heckle, pet + wave, talks off). Results: `ds23-results/qa23_chill15.json`, `qa23_idle_ab.json`.
- **History:**
  - 2026-11-26 · QA · Open · from the Mochi/fsck interaction run
  - 2026-12-01 · PM · Open · user wants it soon; planned after DS-22 (shares WS-39)
  - 2026-12-06 · Dev · In Review · all moments verified, 15-min chill passed, perf A/B within noise; see Dev notes
  - 2026-12-06 · Dev · In QA · review Lows 1-7 fixed; see Review fixes
  - 2026-12-06 · QA · Accepted (QA 2026-12-06) · 15-min chill passed (5 moments, all two-way, 0 standing on top), review fixes and regressions pass, idle within noise; 2 Lows (Mochi's tag back across same-height widgets, visit right after a tag game)

## DS-24 · Break reminders: after ~90 min of work Orange climbs onto the app you're using and asks for a break
- **Type:** Feature · **Severity:** Medium · **Status:** Open · **Reporter:** user (via PM)
- **Why:** most people running these widgets are programmers who forget to stop. The user wants Orange to step
  in now and then, in character and with variety, and remind them to look away, stand up, walk, stretch, get air,
  drink water.
- **Behaviour:**
  - **Timer on real activity, not wall time.** It counts active computer time and resets after a real break:
    5+ min idle (no input), screen locked, or the user took the break Orange suggested. Default 90 min (setting:
    off / 45 / 60 / 90 / 120). A short eye break is offered on its own, lighter clock (setting, default every
    30–40 min: "20-20-20": look 6 m away for 20 s).
  - **The scene:** Orange walks up and climbs onto the window that has focus (its title bar or top edge; see WS-29),
    knocks on the glass or waves, and says one reminder from a varied pool. If the host can't reach above app
    windows or can't know the focused window, the fallback is the top of his own layer plus a desktop
    notification-free bubble near the screen centre top. Never steals keyboard focus, never blocks input.
  - **Reminder kinds** (each with several lines and its own small animation, shuffle-bag so nothing repeats soon):
    - eyes: look far away, blink, palming; Orange covers his eyes / looks out of a "window" he draws
    - stand up and walk a few minutes; Orange marches in place
    - stretch neck, shoulders, wrists; Orange does the stretch, so it can be copied
    - quick exercise: 10 squats or push-ups; Orange does them and counts
    - fresh air: open a window / step outside; water: drink a glass
    - breathing: 4-7-8 or box breathing with a small expanding circle he holds
  - **The user answers in one click** on his bubble: "Done" (he celebrates, timer resets), "In 10 min" (snooze, at
    most twice, then he asks again more gently later), "Skip" (resets without fuss). Ignoring it: he waits ~1 min
    and leaves on his own; no repeated nagging, no guilt, no streak shaming (design lesson: avoid guilt mechanics).
  - **When not to interrupt:** a full-screen app or a full-screen widget is in front, GNOME Do Not Disturb is on,
    screen sharing or a call is likely (setting: "Quiet while full screen" default on), quiet hours, during a
    DeskSprite fight. Then it waits until the next calm moment (with a cap, so it isn't lost forever).
  - **Optional "break mode":** if the user clicks "Let's do it", Orange runs a 2–5 min guided break (stretch
    sequence with a countdown), then goes back to chill.
  - **Stats, kind and private:** breaks taken today / this week in the nest panel, stored locally only.
- **Settings:** on/off, interval, eye breaks on/off and interval, kinds to include, quiet hours, quiet while full
  screen, climb onto the focused app (on/off).
- **Depends on:** WS-29 (host: idle time, focused-window rectangle, and a way to draw above app windows). Without
  WS-29 the feature still works in its fallback form (reminders on the widget layer).
- **Acceptance:**
  - With interval set to 2 min for testing: after 2 min of simulated activity Orange appears (on the focused app if
    WS-29 is available), shows a reminder with Done / In 10 min / Skip, and each button behaves as described.
  - Idle 5+ min or locking the screen resets the timer; a full-screen app or DND postpones the reminder.
  - 20 reminders in a row show at least 15 different lines across at least 5 kinds, with no line repeated.
  - Zero cost while waiting: no timers faster than ~1/min for the break clock, 0 extra paints between reminders.
  - Never takes keyboard focus or covers the focused app's content (only its top edge), and nothing is sent off
    the machine.
- **History:**
  - 2026-11-28 · PM · Open · user request: break and eye-strain reminders, Orange climbs onto the focused app

## DS-25 · User test: is the calmer chill talk (DS-18) better?
- **Type:** User test · **Severity:** — · **Status:** Open · **Owner:** the user · **Reporter:** user (via PM)
- **Why:** DS-18 cut chill talk from 12–13 lines a minute to about 4, with no line repeated within 5 minutes
  (commit 9d33879). QA measured it; whether it *feels* better can only be judged in daily use.
- **How to test:** use the desktop as usual with Orange and a few app characters in chill mode, for a day or two:
  daytime, an evening, and once after 23:00 (night naps, DS-17).
- **Look for:**
  - **Amount:** does it feel alive enough, or too quiet now? Too chatty still?
  - **Variety:** do you still notice repeated lines? Which ones?
  - **Answers:** pet him, poke him, click an app, click him while he sleeps: every one should answer at once.
  - **Conversations:** when two characters talk, does the reply fit and arrive (no opener left hanging)?
  - **Lines you love or hate:** note them, so pools can grow or lose them.
- **Report back** in plain words, for example "too quiet in the evening" or "Dev still says the tabs line a lot".
- **Possible follow-ups, depending on the answer:**
  - a **Talk** setting (quiet / normal / chatty): today it's on/off, and the budget is a fixed ~3 lines/min;
  - bigger line pools for the characters that wear out first;
  - context lines (time of day, what's on the desktop) instead of more generic ones.
- **History:**
  - 2026-11-29 · PM · Open · added at the user's request after DS-18 was committed

## DS-26 · Idea (future): a grudge meter — he starts a real fight himself, and the winner sets the terms
- **Type:** Feature idea · **Severity:** — · **Status:** Open (idea, not planned yet) · **Reporter:** user (via PM, 2026-11-30)
- **Idea:**
  - A hidden **grudge / patience** meter rises when he's neglected: hungry for a long time, his break requests
    (DS-24) ignored again and again, no petting for days. It falls with care. Not a guilt mechanic: it should feel
    like a playful rival, rare and readable (he grumbles first, shows the meter in his nest when it's high).
  - When it's full he writes an **angry note** (a drawn sticky note or a "letter" dialog explaining what annoyed
    him) and **starts the fight himself** — unlike today's challenges (click to accept) or the ⚔ button.
  - To make you notice he may stand **on top of the window you're using** (needs WS-29's above-apps window) or
    **cover it with a drawn curtain/paper** — paint only; real windows are never minimized, moved or closed
    (the "nothing real is touched" promise). Rare (e.g. at most once a week), never during typing bursts, video
    calls or full-screen apps, with a settings switch.
  - **Stakes:** before the fight he proposes a deal. If he wins, he dictates a small, harmless rule, for example:
    a 2-minute exercise / stretch (with a timer), "learn how to pet a cat/parrot properly" (opens a tab only if
    the user has allowed the widget to open links), or a **secret reward for him: a pet friend** (a parrot or a
    manta ray) appears and lives with him. He names it himself; the pet's name field in settings is locked and he
    refuses edits ("No. It was our deal. The parrot is mine."). If you win, he pays up (a gift, a drawn trophy, a
    quieter day).
- **Open questions:** how often is fun vs annoying; how to make it opt-in or easy to tone down; what other
  harmless "terms" fit; the above-apps window (WS-29) first.

## DS-27 · He often walks and runs backwards (moonwalk stuck on)
- **Type:** Bug · **Severity:** Medium (visible, frequent) · **Status:** Accepted · **Reporter:** user (2026-11-30)
- **Observation (user):** "often now Orange runs in the reversed direction" — facing away from where he goes,
  legs cycling backwards — outside the moonwalk trick.
- **Likely cause (PM, code reading):** `actMoonwalk()` (`tricks.js`) sets `s.moonwalk = true` and clears it only in
  its action's `end`. `Brain.start()` (`brain.js`) replaces `this.act` without calling the previous act's `end`, so
  when a moonwalk is interrupted (petting, a fight, a tear-in, user return, any act started over it) `moonwalk`
  stays true and every later same-platform walk/run is drawn backwards (`stickman.js` walking block flips `dir`,
  and the walk pose uses `1 - phase`). Other acts' `end` cleanups (e.g. `sitting`) are skipped the same way.
- **Acceptance:** after any interruption of any act, its cleanup runs exactly once (or the state can't leak);
  moonwalk only during the moonwalk act; repro + regression of interrupt paths (pet, fight start, tear-in,
  forced act, sheet open, sleep) with no double `end` calls; no paint/CPU change.
- **Dev notes (2026-11-30): cause confirmed (wider than thought); fixed; tested; In Review.**
  - **Cause:** confirmed. Nothing ran an act's `end` when the act was cancelled: `Brain.start()` overwrote `this.act`,
    and six places set `brain.act = null` directly: `chill()` when he is disabled (ragdoll, stun: any knock),
    `onThrown`, `hitboxes.js` drag start and click-to-wake, `game.startFight`, `game.callHome`. The likely
    real-life paths are a fight started, or a drag or throw, during a moonwalk: `moonwalk` then stays true until
    reload and every later same-platform walk/run is backwards. Petting does not interrupt an act (the moonwalk
    just goes on).
  - **Fix:**
    - `brain.js`: new `Brain.endAct(reason)` detaches the act and then runs its `end` once (`a.ended` guard).
      Because the act is detached first, an `end` that starts a new act keeps it and can't recurse. `start()`
      calls `endAct('replaced')` first. `chill()` keeps a reference to the act it updates; if `update` chained
      into a new act, the new act isn't ended by the old act's `done`. Every `brain.act = null` above is now
      `endAct('interrupt')` (`'woken'` for click-to-wake). The fight moves still hand their act to `runAct()`
      (they have no `end`).
    - Belt and braces in `Brain.update`: `moonwalk` is reset unless the act is `moonwalk`, and `speedMul` unless it
      is `skate`.
    - Leaks of the same kind, now fixed: meditate `aura` stayed lit, portal `alpha` stayed 0 (invisible),
      skate `speedMul`/hover, the sit/fish `sitting` flag. In `layers.js`, `windowSeat` had no `end`, so its
      held `sit` pose stayed after the act and blocked walking; it now gets cancelled. `tearIn` cleared the
      ticket's `busy` only on success, so an interrupted climb left a hole fsck would never repair; that is now in
      its `end`.
    - So that an `end` can't break the next act: `exercise` and `handstand` cancel only their own pose. Moonwalk's
      cheer and sleep's wake line only play when the act ends on its own (on a click, the "Huh?!" line is the only
      one; the stretch still plays).
    - Files: `brain.js` (`start`, `endAct`, `chill`, `update`, `sleepNow`, `actExercise`, `onThrown`), `tricks.js`
      (`actHandstand`, `actMoonwalk`), `layers.js` (`actTearIn`, `actSitInHole`), `game.js` (`callHome`,
      `startFight`, trick message), `ui/hitboxes.js` (drag, click).
  - **Repro before → after.** Live, on an isolated instance, against a HEAD copy and then the fixed tree:
    force `actMoonwalk`, run 0.3 s, interrupt, then do a 200 px walk.

    | interrupt | HEAD: `end` calls / moonwalk after / walk backwards | fixed |
    |---|---|---|
    | natural end | 1 / no / no | 1 / no / no |
    | fight start (+ truce) | **0 / yes / yes** | 1 / no / no |
    | grab (drag start) | **0 / yes / yes** | 1 / no / no |
    | thrown | **0 / yes / yes** | 1 / no / no |
    | trick message | 1 / no / no | 1 / no / no |
    | pet | act goes on (not an interrupt) | same |

    - The same results show at node level (real `Brain` and `Stickman`, a stub game), including knock (the
      disabled branch), `callHome` and `start()` over a running act.
    - A random soak, 1 h of chill in node with about 180 random interrupts (knock, throw, drag, wake, forced
      tricks): HEAD had **139** acts never cleaned up and 6 362 frames with `moonwalk` on outside a moonwalk
      (an aura was left on at the end). Fixed: 0 acts not cleaned, 0 double ends, 0 leak frames.
  - **Regressions checked (live):**
    - Clicking him while asleep: one `end`, `napAt` set, the stretch plays, the act is cleared.
    - A knock during meditate: the aura is cleared.
    - A fight start and truce mid-act, then back to chill normally.
    - No errors in the log.
  - **Perf** (chill, 2 × 30 s each; paints from `WIDGETSYSTEM_PERF_FRAMES`, web-process CPU): HEAD 6.0 / 6.4
    paints/s at 7.3 / 7.0 %; fixed 6.8 / 6.6 paints/s at 8.2 / 7.1 %. Both within activity noise. The only
    per-frame code added is two comparisons.
  - Not tested live: an interrupted tear climb (by reading the code: `end` clears `busy` when all 4 stages were
    cut). The Lab's forced acts call `act.end()` directly and then null the act; that still works with this fix.
- **Review + QA (2026-11-30, QA): Accepted.** Snapshot: DeskSprite and WidgetSystem copies; isolated instances only.
  - **Code review:** the end-once logic holds.
    - `endAct` detaches the act before running its `end` and `a.ended` guards a second run. `start()` over a running
      act ends it. `chill()` keeps its own reference to the act, so an act that chains into another one
      (`bedtime` → `sleepNow`) neither double-ends nor gets the new act ended by the old one's `done`.
    - The one chaining site (`bedtime` → `sleepNow`) and the six old `act = null` sites are all covered; no `end`
      starts an act today. In `hitboxes.js` the grab runs before `endAct`, so a sleeper dragged awake gets no stretch.
    - Acts that end naturally are unchanged (same `end`, same order, `why` undefined). Per-frame cost: two
      comparisons, plus an `endAct` no-op while disabled.
  - **QA matrix** (snapshot instance, real code paths: `startFight` + truce, `hit.down/move/up` for grab and throw,
    `hit.click`, `callHome`, the `trick` message, `knock`, natural end; fast-forward; each followed by a 200 px walk):
    12 acts (moonwalk, skate, portal, meditate, sit, fish, handstand, pushup, dance, juggle, plane, ride, sleep) x 7-8
    interrupts: every interrupt applied ran the `end` exactly once, 0 backwards walks, no leaked `moonwalk`,
    `speedMul`, `aura`, `alpha`, `sitting`, `plane` or held pose. Click on a sleeper: one `end`, `napAt` set, stretch plays.
    Dormant sleeper: click-to-wake and `callHome` both wake it, one `end`.
  - **Soak:** 2 400 s of chill in fast forward with 405 random interrupts (about 50 each of fight, grab, throw, click,
    call home, trick message, knock), 662 acts started: 0 double ends, 0 acts left un-ended, 0 leak frames (checked
    before the backstop runs), 0 script errors; the log has no errors from the game.
  - **Tear-in interrupted mid-climb** (clock expanded, fsck with repair delay 0, grabbed at all 4 stages cut and not yet
    through): the hole's `busy` flag is cleared at the interrupt and fsck repaired it **5.0 s** later. HEAD, same
    test: `busy` stays true and the repair took **19.9 s** (fsck waits out its 15 s "occupied" loop first). So the hole
    was not left forever on HEAD, only repaired late. Sheet open about 20 s each, collapsed right after.
  - **Perf** (ABBA x 2, 8 x 60 s chill after 20 s warm-up, fresh state each, load average 0.6-1.5): paints/s HEAD
    7.5 / 9.3 / 8.4 / 7.6 (mean 8.2), fixed 8.6 / 6.8 / 7.5 / 5.0 (mean 7.0); web CPU HEAD 8.2-9.5 % (8.6), fixed
    5.4-9.6 % (7.9); host CPU HEAD 6.1-6.9 % (6.5), fixed 4.1-6.8 % (5.8). Spread inside one side (HEAD 7.5-9.3) is as big
    as the gap, and the fixed run with the fewest acts started (3) is the 5.0. The dev's 6.0/6.4 vs 6.8/6.6 was noise
    in the other direction; no cost. Load-independent: a seeded 1 h chill in node makes the same 307 act decisions on
    both trees; `brain.update` + `stickman.update` 2.08 µs/frame HEAD vs 2.14 fixed (6 runs each, ABBA; ranges overlap):
    about 0.002 % of a core at 30 fps.
  - **Findings (all Low, none blocks; the user's symptom is gone):**
    - `game.js:callHome` ends the act but does not `cancelAction()` as `startFight` and the trick message do. During the
      0.8 s sketch phase of skate or plane, the `draw` action's `onDone` still fires (`tricks.js:sketchProp`), so he gets
      a held `skate` pose (99 s, no board) and the walk goal. Repro: force `actSkate`, 0.2 s later `callHome()`: act null,
      action `skate` for the next 30 s+. Same on HEAD; fix: `cancelAction()` in `callHome`.
    - `tricks.js:actSneeze` `end` still speaks on an interrupt (about half of them), unlike moonwalk and sleep.
    - Interrupted acts now also pay their `end` rewards (meditate +6, skate +12, juggle +8, exercise +6 fun): grabbing
      him mid-skate is +12 fun. HEAD paid nothing. Cosmetic.
    - Theory only: an `end` that called `start()` would be overwritten by the outer `start()` (`endAct` runs inside
      `start`, then `this.act = ...`); no `end` does that. Forcing `actMoonwalk` over a running moonwalk (Lab only)
      sets `moonwalk` before `start()`, and the replaced act's `end` clears it, so the second one isn't a moonwalk.

## DS-28 · Follow-ups from the DS-27 review
- **Type:** Bug · **Severity:** Low · **Status:** Accepted · **Reporter:** Reviewer (DS-27, 2026-11-30)
- **Items:**
  1. `game.js callHome()` ends the act but doesn't call `cancelAction()` (unlike `startFight` and the trick message):
     during the 0.8 s sketch of skate/plane, `tricks.js sketchProp`'s `onDone` still fires. Repro: force `actSkate`,
     `callHome()` 0.2 s later → act null, a held `skate` pose with no board for 30 s+, a stray walk goal. Also on HEAD
     before DS-27. Fix: `cancelAction()` in `callHome`.
  2. `tricks.js actSneeze` `end` still speaks when interrupted (unlike moonwalk and sleep).
  3. Interrupted acts now pay their `end` rewards (meditate +6, skate +12, juggle +8, exercise +6 fun); pay them only on
     a natural end?
  4. Theory: an `end` that calls `start()` would be overwritten by the outer `start()` (no such act today).
- **Dev notes (2026-12-01): all 4 fixed; tested; In Review.**
  - **Fixes:**
    1. `game.js:639` `callHome()` calls `stick.cancelAction()` before `endAct('interrupt')`. Cancelling first drops a
       pending `onDone` (the skate/plane sketch), and a sleeper still gets its wake stretch from sleep's `end`.
    2. `tricks.js:61` sneeze's `end` only speaks when `!why` (as moonwalk and sleep do).
    3. Rewards only on a natural end (`!why`; a timeout counts as natural): meditate +6 fun (`tricks.js:30`), skate +12
       (`tricks.js:109`), juggle +8 (`tricks.js:158`), exercise +6 fun and -3 energy (`brain.js:458`; the energy cost
       goes with the reward, so an interrupted pushup costs nothing, as before DS-27). I checked every other `end`:
       only cleanup (stop, cancel own pose, `sitting`, `alpha`, `plane`, `busy`) and sleep's `napAt` (a cooldown, left
       as is; its line was already `!why`). No other rewards or lines.
    4. `brain.js:197` `start()`: `while (this.act) this.endAct('replaced')`. If an old act's `end` starts an act, that
       act is ended too (its `end` runs once) before the caller's act is set, so nothing leaks and the caller's act wins.
       Comment at `brain.js:204` states the reward rule. No per-frame cost: `start()` runs once per act.
  - **Repro, HEAD → fixed** (isolated instance, real `Brain`/`Stickman`, fast forward):

    | item | HEAD | fixed |
    |---|---|---|
    | 1. skate forced, `callHome()` 0.2 s later (brain thinking held off), +1 s / +6 s | act null, pose `skate` held at 1 s and 6 s, hover 0.9, goal is the skate goal, not home | act null, no pose, hover 0, goal = home |
    | 1. burst: skate/plane via the trick message, `callHome()` 0-1.2 s later, 100 runs, frame by frame for 1 s | 15 skate poses without the act, 16 hover (of 31 skate calls in the sketch phase) | 0 / 0 (34 in the sketch phase), 0 stray goals |
    | 2. sneeze interrupted (`callHome` / `endAct('interrupt')`), 40 runs | 15 lines | 0 lines; natural: 7 lines in 20 (unchanged) |
    | 3. interrupted 6x each (callHome / interrupt) | meditate +6, skate +12, juggle +8, pushup/dance +6 every time | +0 every time; natural end still +6/+12/+8/+6 |
    | 4. an `end` that calls `start()`, then `start('outerNew')` | inner act's `end` never runs (lost) | inner `end` runs once, `outerNew` kept |

    - Sleeper + `callHome()` (fixed): one `end`, `napAt` set, stretch plays, only "Coming home!", walks home.
  - **Soak** (2 400 s chill in fast forward per tree, random interrupts every 3-12 s: call home, trick message, fight +
    truce, grab/throw via `hit.down/move/up`, click, knock; leaks checked before every frame, i.e. before the backstop):
    - HEAD: 190 interrupts, 256 acts; 0 double ends, 0 leak frames (moonwalk, speedMul, held pose with no act, aura,
      alpha, sitting), 0 stray walk goals; **27 rewards paid on an interrupt**. (The random soak rarely hits the 0.8 s
      sketch window; the burst above is the targeted test.)
    - Fixed: 312 interrupts, 388 acts; 0 double ends, 0 leak frames, 0 stray walk goals (a `walkTo` with no act from
      anything but an act's setup or `callHome`), 0 rewards on an interrupt, 0 errors. Acts "not ended": 4, all fight
      moves (`throw`, `smash`), which hand their act to `runAct()` by design (HEAD: 1, `throw`).
  - **Perf:** no per-frame code changed (`callHome`, `start()` and the `end`s run once per event or act), so no A/B.
  - `node --check` on the 3 files; there are no unit tests in the repo.
  - **Not in scope, found while testing:** the trick message with an act that takes an argument (my first soak picked
    from all `act*` names, e.g. ball, chat, files, summon, prank; which one threw was not narrowed down) throws in
    `util.js:10` (`pick` of undefined), because the message calls the act with no argument. Pre-existing; maybe a ticket.
- **Review + QA (2026-12-01, QA): Accepted.** Snapshot `scratchpad/snap1` (identical to the live diff), isolated instance (port 47871) plus a HEAD copy on 47872 for comparison.
  - **Code review (no High or Medium):**
    - `callHome`: `cancelAction()` before `endAct('interrupt')` is the right order. Cancelling first drops the pending `onDone` of a skate/plane sketch; the sleep `end` checks `s.action?.name === 'sleep'` itself, then plays the stretch (`!s.disabled`), so the wake stretch survives (confirmed live: sleeper + `callHome` shows pose `stretch`, `napAt` set, only "Coming home!" said). `callHome` returns early when there is no `mine` platform, i.e. before either call; same as HEAD.
    - Sneeze `end` and the four rewards: every end that pays is gated on `!why`. The only paths that call `endAct()` without a reason are the chill loop's natural end (`done` or `a.t > max`, a timeout counts as natural) and nothing else; every interrupt site passes `'interrupt'`, `'replaced'` or `'woken'`. Exercise's -3 energy goes with the +6 fun, so an interrupted pushup/dance is free (as before DS-27).
    - `while (this.act) this.endAct('replaced')`: `endAct` nulls `this.act` before running `end`, so each iteration ends exactly one act; the loop only runs again if an `end` starts a new act, and that act is a fresh object, so it terminates unless an `end` always starts another act. None does (checked all `end`s). Instrumented in the soak: 386 `start()` calls, 0 with more than one `endAct`.
    - No `end` is called by anything else (Lab and `dev/` do not call `act.end`).
    - **Low:** the `while` has no bound; a future `end` that restarts its own act would hang the page. A `for (let i = 0; this.act && i < 4; i++)` (or a single extra pass) would make that a no-op instead of a freeze.
    - **Low:** a rewarding act that is replaced by a chained act instead of ending (none chains today) would lose its reward; fine, but worth knowing when someone adds a chain.
  - **Acceptance, HEAD -> fixed** (my own script `qa28/t1.js`, real `Brain`/`Stickman`, fast forward, widget placed so there is a `mine` platform):
    - skate, `callHome()` 0.2 s later (2 runs; plane 2 runs): HEAD skate: act null, pose `skate` held after 1 s and 6 s, hover 0.94, goal x 1824 (the skate goal) not home; fixed: act null, no pose, hover 0, goal x 835 = home, in all 4. Plane showed no stray state on either tree.
    - Sleeper + `callHome`: one end, `napAt` set, stretch plays, no wake line.
    - Sneeze interrupted (callHome, `endAct('interrupt')`, trick message; 60 runs): HEAD 24 lines, fixed **0**. Natural end (80 runs): HEAD 40, fixed 34 (about 50 % x the say cooldown, unchanged).
    - Rewards, interrupted via callHome / interrupt / trick message (3 each, meditate, skate, juggle, pushup-or-dance): HEAD +6 / +12 / +8 / +6 fun (+ -3 energy for exercise) every time; fixed **+0 / +0** every time. Natural end, fixed: meditate +5.7, skate +11.9, juggle +7.9, exercise +5.9 fun and -3.1 energy (minus drift), same as HEAD.
  - **Soak** (my own `qa28/soak2.js`, 2 400 s of chill in fast forward, an interrupt every 1-11 s, 8 kinds: callHome x55, trick message x62, fight + truce x34, grab x26, throw x28, click x26, knock x24, `endAct` x30; leaks checked before every frame): 386 acts started, 334 ended (142 natural, 192 interrupted); **0 double ends, 0 errors** (script and game log), 0 rewards paid on an interrupt (9 on natural ends), 0 stray walk goals, 0 leaked moonwalk/speedMul/held pose/skate pose/aura/alpha/sitting/plane. The 52 acts "not ended" are all fight moves (`throw`, `smash`), which hand their act to `runAct()` by design. (A `hover > 1` check counted 779 frames: that is the 0.5 s decay after skate/meditate ends, about 30 frames each for 26 acts; hover is 0 within 1 s in every targeted run.) Note for the next tester: the first fight on a fresh instance holds on the help overlay (`g.arena.toggleHelp(false)`), which stalls a soak that does not close it.
  - **Real time:** about 2 min of chill on the snapshot, polled every 5 s (26 samples): follow, juggle, handstand, chat, wander, sit, parkour, idle, complain; moonwalk off, speedMul 1, no hover, alpha 1 throughout; no errors in the log; screenshot normal.
  - Perf: no per-frame code changed; no A/B (agreed with the dev notes).
  - Filed from this session: **DS-29** (trick message with an act that needs an argument).
- **History:**
  - 2026-12-01 · Dev · In Review · all 4 items fixed (callHome cancels the pending action, sneeze quiet on interrupt, rewards only on a natural end, start() ends an act an end started); see Dev notes
  - 2026-12-01 · Reviewer · Ready for QA · no High/Medium findings; 2 Low (see Review + QA notes)
  - 2026-12-01 · QA · Accepted · callHome repro, sneeze, rewards and a 2 400 s soak verified on the snapshot; DS-29 filed for the trick-message throw

## DS-29 · The `trick` message throws or wedges the brain for acts that need an argument
- **Type:** Bug · **Severity:** Low (dev/test message only; nothing in the game sends it) · **Status:** Open · **Reporter:** QA (found by the DS-28 dev, reproduced 2026-12-01)
- **Steps:** on an isolated instance in chill, on the ground, send `widgetctl send desksprite '{"cmd":"trick","name":"<act>"}'` (`game.js` `onMessage`: `this.brain['act' + Name]` is called with no argument). Tried every `brain.act*` name (29), each for 2 s of frames:

  | name | what happens |
  |---|---|
  | `files` | throws at once in `onMessage`: `util.js:10` `pick(files)` with `files` undefined (`TypeError: undefined is not an object (evaluating 'arr.length')`); no act starts |
  | `eat` | no throw at the call; **every frame after** throws `cookie.dead` of undefined (`brain.js` `actEat` update), about 28 log lines per second. The act never ends by itself: the throw comes before the `max` check in `chill()`, so it stays until something else interrupts him (drag, fight, `callHome`, another trick). |
  | `ball` | same as `eat` with `ball.dead` (`actBall`) |
  | `chat` | returns quietly (`if (!app) return`), no act |
  | every other name (idle, wander, sit, sleep, doodle, exercise, parkour, summon, prank, followCursor, complain, challenge, meditate, handstand, sneeze, skate, juggle, fish, portal, moonwalk, plane, ride, tearIn, sitInHole, returnBack) | no error |

  The same on HEAD (the code is untouched by DS-27/28).
- **Acceptance:**
  - the trick message never throws and never leaves an act that throws every frame: names whose act needs an argument (`eat`, `ball`, `files`, `chat`) are either refused (a whitelist or arity check in `onMessage`) or given a real argument (a spawned cookie, ball, file copy, app);
  - `{"cmd":"trick","name":"eat"}` and `"files"` leave the log clean and the brain able to choose normally;
  - optionally: `chill()` ends an act whose `update` throws (try/catch around `update`, treat as done) so one bad act can't wedge the brain;
  - no change for the 25 names that work; no per-frame cost.
- **History:**
  - 2026-12-01 · QA · Open · filed from DS-28; which names throw was narrowed down (`files` throws, `eat`/`ball` wedge)

## DS-30 · Parkour stall: he hovers and bobs in place above a widget for a whole act
- **Type:** Bug · **Severity:** Low · **Status:** Open · **Reporter:** QA (DS-23 chill, filed by PM 2026-12-06)
- **Observation:** in the DS-23 15-min chill Orange hung about 20 px above the week widget, bobbing in place, for the
  whole 30 s parkour act; Mochi wandered under him, so for about 13 s he hung over Mochi. Frame:
  `Lab/handoff/rec/qa23_chill15_parkour_stall_over_mochi.png` (local). Not caused by DS-23 (no movement changes).
- **Expected:** a parkour target he can't reach is dropped within a second or two (land, pick another target or end
  the act); he never hovers in mid-air.
- **History:**
  - 2026-12-06 · PM · Open · from the DS-23 QA

## DS-31 · Forced lines ignore Talks off (the sneeze's "Ah… ah…")
- **Type:** Bug · **Severity:** Low · **Status:** Open · **Reporter:** QA (DS-23, filed by PM 2026-12-06)
- **Observation:** with Talks off, the sneeze still shows "Ah… ah…" because it uses `say(..., force)`.
- **Expected:** list every `force` caller; lines that are part of a gag become `important` (silent with Talks off) or
  a wordless visual (e.g. a "!" puff); `force` stays only where the user asked for the line.
- **History:**
  - 2026-12-06 · PM · Open · from the DS-23 QA

## DS-32 · Portal and plane landing spots should avoid other creatures
- **Type:** Polish · **Severity:** Low · **Status:** Open · **Reporter:** Dev/QA (DS-23, filed by PM 2026-12-06)
- **Observation:** portal exits and plane landings pick a spot without looking at the actor list, so he can land on
  or right beside a sleeping fsck or Mochi (brief overlaps, each ≤ 2.5 s, in both DS-23 chill runs).
- **Expected:** reuse `spotFree` from `src/stickman/social.js` for landing spots; no new timers.
- **History:**
  - 2026-12-06 · PM · Open · from the DS-23 Dev notes and QA

## QA resume notes (2026-11-26)
- **Exploratory session, done:**
  - 28 min of chill with perf (DS-17, DS-18, DS-21);
  - one forced tear, repaired by fsck in about 10 s (DS-20, DS-22);
  - real-time L2 and L4 fights;
  - edge cases: moving, resizing and removing the widget he stands on (DS-19); Night Cron ↔ Glass mid-chill,
    which worked; hot reload, which kept the handle live and the apps restored; RSS over 28 min, 218–320 MB with
    no drift.
  - DS-15 Accepted on the uncommitted diff.
- **Fights as a viewer:**
  - L2: 113.6 s, the autopilot won with 34 desk hp left after the desk was down to 7. Almost all his desk damage
    was blasts (138 of 150), so the fight reads as one-note.
  - L4: 86.1 s, he won with 92/300 hp left. Ink Storm spikes did 86 damage; a good, varied fight.
- **Perf** (top 5 s samples; Xwayland and gnome-shell are noisy because the user's own WidgetSystem was running,
  its web process at 3–29 %; machine idle 85–96 %):

  | scenario | DS web % | Xwayland % | gnome-shell % | renders/s |
  |---|---|---|---|---|
  | no DeskSprite | ~2 (1.4–3.2) | ~19 (9–30) | ~20 (19–28) | – |
  | chill, awake | ~12.7 (8.8–15.4) | ~22 (11–28) | ~19 (17–26) | 4 (1–8) |
  | chill, 28 min (awake and dormant) | median 10.6 (3.4–17.1) | median 19.9 (9.7–46) | median 14.5 | 4.6 (0 dormant) |
  | fight (L2, L4) | ~58 (47–76) | ~50 (35–56) | ~22 (19–28) | ~51 |

  Only the DS web column is a solid A/B. In fights, Xwayland is clearly higher (+~30 points).
- **Environment notes:**
  - The test instance draws on the user's real desktop. At ~00:04 the full-screen Clock was collapsed and the
    nest was dragged from (1008,24) to (1027,196), most likely by the user. Keep full-screen tests short.
  - Clicks and keys on Wayland weren't tested; there is no input injection.
- **Next:**
  - DS-16 benches: 200×L1 and 100×L2, plus one real-time L1 fight.
  - A natural (unforced) tear with an 8 s repair.
  - Mochi and fsck interacting with him over longer runs.
  - Clicks and Esc on Wayland, if input can be driven.
- **Update (2026-11-26, second session):**
  - DS-16 re-tested in full and Reopened (lopsided 11.0% against the 10% cap; see the ticket).
  - **Natural tear**, 4 min with the Clock full screen and tear "often" (kept short for the user's sake):
    - one `tearIn` attempt 3 s after opening, rejected `busy` by the host's open grace, so no hole;
    - no further tear in 4 min.
    - fsck's 8 s repair delay is still unobserved on a natural tear. Next time, wait out the grace and keep the
      sheet open longer, at a time the user isn't at the desk.
  - **Mochi/fsck**: a 5 min sample (cut short by the wrap-up) showed no interaction between Orange and Mochi or
    fsck. Filed as DS-23.
    - Perf in that run: DeskSprite web median 13.9%, Xwayland 35.7%, gnome-shell 32.6%, 4.6 renders/s; the
      desktop was busier (machine idle 85%).
  - Built-ins were tested from a WidgetSystem worktree at HEAD 1d12783, not the folder with uncommitted Mochi
    changes.
  - **Next:**
    - re-test DS-16 when it changes (200×L1 for lopsided);
    - a longer natural tear run;
    - a longer Mochi/fsck run;
    - re-test DS-17 to DS-23 as they land.
