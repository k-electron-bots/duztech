/**
 * reference game weapon table. Price, damage, magazine, reserve, RPM, move speed, armor
 * penetration: a public weapon-stats database (verified Dec 2 2026), except M4A1,
 * Dual Elites damage/speed, which are [R]. Reload times, range modifiers, spread
 * and recoil constants are [R] (recalled reference implementation values), tune by feel.
 */
export type WeaponClass = 'pistol' | 'smg' | 'rifle' | 'sniper' | 'shotgun' | 'lmg' | 'knife'
export type Team = 'T' | 'CT' | 'both'

export interface WeaponDef {
  id: string
  name: string
  cls: WeaponClass
  team: Team
  slot: 1 | 2 | 3
  price: number
  damage: number
  pellets: number
  mag: number
  reserve: number
  rpm: number
  speed: number // max run speed while held
  armorRatio: number // fraction of damage that bypasses armor absorb (armor penetration)
  rangeMod: number // damage *= rangeMod ^ (dist/500) [R]
  reload: number // seconds [R]
  auto: boolean
  // spread at first shot (unit-direction half-width), scaled by shot-count accuracy
  spreadStand: number
  spreadMove: number
  spreadAir: number
  accCap: number // cap on shot-count accuracy factor (legacy curve, UNVERIFIED)
  // Reference accuracy mechanism (VERIFIED for glock via reverse-engineered server
  // sources + differential harness): spread = k * (1 - acc); after each shot,
  // acc -= (decayConst - dtSinceLastShot) * decayRate, clamped to [min, max].
  // Firing under decayConst seconds apart degrades accuracy; pausing longer restores it.
  accModel?: {
    init: number
    min: number
    max: number
    decayConst: number // seconds
    decayRate: number
    kStand: number
    kDuck: number
    kMove: number
    kAir: number
  }
  /** Auto-sniper cone (g3sg1 flat, sg550 acc-scaled): wpn_g3sg1/sg550.cpp PrimaryAttack branch
   * order air -> moving (>0 u/s) -> ducked -> standing. flat* marks a cone that ignores accuracy. */
  autoSniperSpread?: {
    air: number
    move: number
    duck: number
    stand: number
    flatMove?: true
    unscopedAdd: number
    /** g3sg1: the fire function multiplies (1-acc) AFTER adding the unscoped 0.025, so the add is
     * inside the acc factor there; sg550 adds it outside. */
    unscopedInsideAcc?: true
    /** acc = min(cap, secondsSinceLastShot * slope + base), computed AT the shot (no idle decay).
     * g3sg1's first shot fires at firstShot; sg550 has no else-branch and fires at init. */
    acc?: { init: number; slope: number; base: number; cap: number; firstShot?: number }
  }
  /** Burst-mode accuracy factors (glock): replace the accModel k-values while burstMode is on. */
  burstAccModel?: {
    kStand: number
    kDuck: number
    kMove: number
    kAir: number
  }
  /**
   * Attachable silencer (USP). Toggling is the secondary attack: it blocks firing for
   * toggleSeconds, swaps damage and the spread factors, and removes the muzzle flash.
   */
  silencer?: {
    damage: number
    rangeMod?: number // silenced range modifier when it differs from rangeMod (M4A1)
    toggleSeconds: number
    kStand?: number // accModel weapons (USP): silenced spread factors
    kDuck?: number
    kMove?: number
    kAir?: number
  }
  /** A shot blocks the secondary timer (zoom, silencer) for the whole cycle. VERIFIED by source for M4A1 and AWP only. */
  shotBlocksSecondary?: boolean
  /** The shot ASSIGNS nextSecondaryAttack = nextPrimaryAttack (glock18, wpn_glock18.cpp:239). */
  shotSetsSecondary?: boolean
  /** Track the reference m_iShotsFired per press frame in GunState.shotsFired (semi-auto pistols: the counter, not the press edge, is the gate). */
  shotsFiredMirror?: boolean
  /** Flat vertical view punch (reference KickBack(up,0,0,0,0,0,0)): +recoil pitch per shot, no lateral, no cap. */
  flatKick?: boolean
  /** Shotgun flat random-range punch (row 1.147, wpn_m3/wpn_xm1014 #else): punch.x -=
   * SharedRandomLong(seed+1, lo, hi) directly, boundaryless, no lateral. Branches on FL_ONGROUND
   * (NOT duck - the row text once said duck; the air range is rig-blocked [R]). */
  flatKickRange?: { ground: [number, number]; air: [number, number] }
  /** Shell-by-shell reload (row 1.158, DefaultShotgunReload + WeaponIdle): seconds. start = the
   * start-reload delay (also the next-attack lock), perShell = the insert delay, pump = the
   * delay after the last shell, idleAfterFire = the idle timer a shot with rounds left sets. */
  shell?: { start: number; perShell: number; pump: number; idleAfterFire: number }
  /** Auto-sniper punch (row 1.147, wpn_sg550/wpn_g3sg1 #else): punch.x -= SharedRandomFloat(seed+4,
   * upMin, upMax) + punch.x x 0.25 - in the reference's negative-up coordinates the 0.25 term leaks
   * 25% of the standing punch per shot; punch.y += SharedRandomFloat(seed+5, -lat, lat),
   * independent sign per shot, no direction memory, no clamps. */
  autoSniperKick?: { upMin: number; upMax: number; compound: number; lat: number }
  recoil: number // view punch pitch degrees per shot [R]
  recoilMax: number
  scope?: number[] // fov list for scoped weapons
  /** Max run speed while zoomed. Weapons without it fall back to DEFAULT_ZOOM_SPEED ([R], parked weapons). */
  zoomSpeed?: number
  /**
   * Burst-fire mode toggled by the secondary attack (Glock-18 issue #22, FAMAS 12-04 oracle). One press fires
   * `rounds` rounds; `spacingTicks` is the gap before each follow-up - a single value (glock: every follow-up
   * 1 tick, the source checks no time) or a per-follow-up list (famas: [5, 10] from m_flFamasShoot +0.05 then
   * FireRemaining's nexttime 0.1f, strict time >). `gateTicks` is the primary gate after a burst starts (and
   * the secondary gate, both set to the cycle); `toggleTicks` blocks the toggle. Optional famas fields:
   * `round1Damage` (FAMAS_DAMAGE_BURST 34 on the burst press), `followUpDamage`/`followUpRangeMod` override the
   * glock-locked 18 / 0.9 FireRemaining model, `round1Spread` flies follow-ups with the spread captured at
   * round 1 (m_fBurstSpread) instead of flat 0.05, `spreadAdjust` applies to the round-1 cone (the burst
   * branch skips the auto mode's +0.01, wpn_famas.cpp:121).
   */
  burst?: {
    rounds: number
    spacingTicks: number | readonly number[]
    gateTicks: number
    toggleTicks: number
    round1Damage?: number
    followUpDamage?: number
    followUpRangeMod?: number
    round1Spread?: boolean
    spreadAdjust?: number
  }
  /**
   * Deploy (switch, spawn, round restart): the weapon cannot fire for `deployTicks` (default DEFAULT_DEPLOY_TICKS) and,
   * when `scopeLockTicks` is set, cannot zoom for that long. [R] source-read, rig-blocked (issue #39, row 1.25).
   */
  deployTicks?: number
  scopeLockTicks?: number
  /** Primary-fire cycle in sim ticks (100 Hz = reference frames). Overrides the rpm-derived cycle. */
  cycleTicks?: number
  /** Stored-accuracy curve (M4A1, AK family): m_flAccuracy is a stored value - Deploy writes `deploy`
   * (or `base`), a successful reload start writes `reloadAcc` (or `deploy`, or `base`) and zeroes the shot
   * counter, and each shot replaces it AFTER firing with min(cap, n^3 / divisor + base) (unfloored under FIXES), n the
   * post-increment integer counter. Idle decays only the counter, never the stored value; trigger release
   * clamps the counter to 15 (#90 r3). */
  cubicAcc?: {
    base: number
    divisor: number
    cap: number
    deploy?: number
    reloadAcc?: number
    /** Ladder power: 3 for the rifle family, 2 for the SMGs (MP5/UMP45/P90). Default 3. */
    power?: 2 | 3
    /** False = no integer floor on ladder/divisor. Under the fixes flag every
     *  *_ACCURACY_DIVISOR is a float (weapons.h), so the ladder is unfloored for ALL
     *  cubicAcc weapons; the oracle build defines FIXES (CMakeLists.txt:375-377). */
    floor?: boolean
    /** FIXES idle decay reset (weapons.cpp:1152-1156): when the shots counter decays to 0,
     *  m_flAccuracy = GetBaseAccuracy(id) (weapons.cpp:53-75). */
    resetAcc?: number
  }
  /** Per-stance spread constants for a cubicAcc weapon. stand/silStand multiply acc; move/air are
   * base + slope*acc. Only `stand` is required (#91 AUG: rig measured the stand cone only);
   * states with no constants fall back to the legacy placeholder normalization. */
  cubicSpread?: {
    stand: number
    /** Added flat to the stand cone (famas auto mode: +0.01, wpn_famas.cpp:121). Default 0. */
    standBase?: number
    silStand?: number
    moveBase?: number
    moveSlope?: number
    airBase?: number
    airSlope?: number
    /** Move gate in u/s when the source's is not the generic 140 (P90: 170, wpn_p90.cpp). */
    moveAbove?: number
  }
  /** KickBack parameter sets per stance (reference contract, see KickBack in gun.ts). Every stance
   * is optional (row 1.147): only rig-verified branches are ported; a missing stance falls back to
   * the legacy [R] heuristic in tryFire until the rig verifies it. */
  kick?: { stand?: KickBack; duck?: KickBack; move?: KickBack; air?: KickBack }
  /** Branch check order of the reference KickBack if/else chain (row 1.147): most weapons check
   * move before air (wpn_ak47.cpp:156-170); M249/UMP45 (and MAC10 when ported) check air before
   * move (wpn_m249.cpp:153-167). First matching branch wins, then a missing tuple falls back to
   * the legacy [R] heuristic. */
  kickAirFirst?: true
  /** State-based spread (AWP): no accuracy growth. */
  stateSpread?: {
    air: number
    fast: number // above fastAbove u/s
    fastAbove: number
    mid: number // above midAbove u/s
    midAbove: number
    duck: number
    stand: number
    unscopedAdd: number
  }
  /** FireBullets3 inputs. Penetration count (VERIFIED in slice 2f) and bullet type, resolved to power/distance in penetration.ts. */
  fire?: { range: number; penetration: number; bullet: string }
  verified: boolean
}

/** Reference KickBack(upBase, lateralBase, upMod, lateralMod, upMax, lateralMax, directionChange). */
export interface KickBack {
  upBase: number
  lateralBase: number
  upMod: number
  lateralMod: number
  upMax: number
  lateralMax: number
  directionChange: number
}
const kb = (
  upBase: number,
  lateralBase: number,
  upMod: number,
  lateralMod: number,
  upMax: number,
  lateralMax: number,
  directionChange: number,
): KickBack => ({ upBase, lateralBase, upMod, lateralMod, upMax, lateralMax, directionChange })

/** Zoomed max speed for scoped weapons without a measured value. [R], parked weapons only. */
export const DEFAULT_ZOOM_SPEED = 150

const W = (
  d: Partial<WeaponDef> &
    Pick<
      WeaponDef,
      | 'id'
      | 'name'
      | 'cls'
      | 'team'
      | 'slot'
      | 'price'
      | 'damage'
      | 'mag'
      | 'reserve'
      | 'rpm'
      | 'speed'
      | 'armorRatio'
    >,
): WeaponDef => ({
  pellets: 1,
  rangeMod: 0.98,
  reload: 2.2,
  auto: true,
  spreadStand: 0.0055,
  spreadMove: 0.054,
  spreadAir: 0.12,
  accCap: 1.25,
  recoil: 1.0,
  recoilMax: 8,
  verified: true,
  ...d,
})

export const WEAPONS: WeaponDef[] = [
  W({
    id: 'knife',
    name: 'Knife',
    cls: 'knife',
    team: 'both',
    slot: 3,
    price: 0,
    damage: 20,
    mag: 0,
    reserve: 0,
    rpm: 120,
    speed: 250,
    armorRatio: 0.85, // [R] flRatio switch value, unmeasured
    auto: false,
    reload: 0,
    recoil: 0,
    recoilMax: 0,
    spreadStand: 0,
    spreadMove: 0,
    spreadAir: 0,
  }),
  W({
    id: 'glock18',
    shotSetsSecondary: true,
    shotsFiredMirror: true,
    name: 'Glock-18',
    cls: 'pistol',
    team: 'T',
    slot: 2,
    price: 400,
    damage: 25, // VERIFIED (harness: 23/18/13 at 128/512/1024u, chest+arm)
    fire: { range: 8192, penetration: 1, bullet: '9mm' }, // penetration 1 VERIFIED (slice 2f harness: 0 damage events through the 8u arena wall, 4 taps)
    mag: 20,
    reserve: 120,
    cycleTicks: 16, // oracle 12-04 tap-pair (weapons-pair-glock): +14/+15 refused, +16 fires. The source float32 countdown of 0.2f - 0.05f = 0.15000000596 crosses zero one frame past the float64 floor of 15 (wpn_glock18.cpp:143-153; ledger 1.201).
    rpm: 400, // semi cycle 0.15 s [R] (sources: 0.2 cycle less the 0.05 semi adjustment; the gate is 16 frames, see cycleTicks). Rig bracket (0.10, 0.17] s, precision pass queued. The earlier 0.2 s claim was retracted.
    // VERIFIED (issue #22 rig): attack2 toggles burst, 3 rounds 10 ms apart (source-correct: glock ItemPostFrame weapons.cpp:990-992 calls FireRemaining with no time check; the 0.1 s shootTime is ignored), secondary gate 0.3 s.
    // Burst refire gate 0.5 s is rig-bracketed (0.43, 0.52]: blocked at 0.21 and 0.43 s, fired at 0.52 and 0.92 s.
    burst: { rounds: 3, spacingTicks: 1, gateTicks: 51, toggleTicks: 31 }, // gate 51: oracle 12-04 tap-pair weapons-burst-glock (0.5f float32 countdown crosses one frame past 50); toggle 31: the 0.3f store (wpn_glock18.cpp:111) crosses one frame past 30
    speed: 250,
    armorRatio: 0.525, // [R] flRatio 1.05 (source switch; the rig's 0.5 mark also fit the old int-truncated harness pin - source value wins)
    rangeMod: 0.75, // VERIFIED (harness: corrected fit, 0.725 was a mis-fit that agreed at 128/512/1024u only without the floor step)
    reload: 2.2, // [R] source: GLOCK18_RELOAD_TIME 2.2f (weapons.h:1063), pinned in weapon-table-source.test.ts
    auto: false,
    spreadStand: 0.01, // UNVERIFIED
    spreadMove: 0.06, // UNVERIFIED
    spreadAir: 0.1, // UNVERIFIED
    accCap: 2.5, // UNVERIFIED
    // VERIFIED (reverse-engineered server sources, confirmed by differential harness):
    // standing spread sequence 0.01/0.01/0.0143/0.0185/0.0228/0.0271/0.0313/0.0356,
    // cap 0.04, pause-recovery curve reproduced across 4 pause lengths.
    accModel: {
      init: 0.9,
      min: 0.6,
      max: 0.9,
      decayConst: 0.325,
      decayRate: 0.275,
      kStand: 0.1,
      kDuck: 0.075,
      kMove: 0.165,
      kAir: 1.0,
    },
    // Burst-mode k-table (wpn_glock18.cpp PrimaryAttack ~114-153): stand 0.3 RIG-VERIFIED 2026-12-03
    // (burst round-1 standing cone 0.0300 = 0.3 x (1 - 0.9), rig-exact); air 1.2 / move 0.185 /
    // duck 0.095 stay [R] source-reads. Rounds 2-3 do NOT use this table (FireRemaining, flat 0.05, rig).
    burstAccModel: {
      kStand: 0.3,
      kDuck: 0.095,
      kMove: 0.185,
      kAir: 1.2,
    },
    recoil: 0, // VERIFIED: reference view punch stays 0.00000 under sustained fire
    recoilMax: 0,
  }),
  W({
    id: 'usp',
    shotsFiredMirror: true,
    name: 'USP',
    cls: 'pistol',
    team: 'CT',
    slot: 2,
    price: 500,
    damage: 34, // VERIFIED (harness, spec 003 slice 2c: 34 unsilenced)
    fire: { range: 4096, penetration: 1, bullet: '45acp' }, // penetration 1 VERIFIED (slice 2f harness: 0 damage events through the 8u arena wall, 4 taps); range 4096 per source wpn_usp.cpp (was 8192)
    mag: 12,
    reserve: 100,
    rpm: 400, // VERIFIED: 15-frame semi cycle (0.15 s) both modes
    speed: 250, // [R] source-extracted; not measurable on fake clients
    armorRatio: 0.5, // VERIFIED (issue #26, rig: raw 31.99 -> 16 hp, 8 armor)
    rangeMod: 0.79, // VERIFIED, both modes
    reload: 2.7, // VERIFIED (harness, Dec 3 2026: 270 frames between press and refill, issue #4) = 271 frames inclusive under the float32 countdown (pinned in weapon-timing-source)
    auto: false,
    spreadStand: 0.008,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    // VERIFIED (harness, Dec 3 2026, m_flAccuracy readout): acc starts 0.92, shot 1 fires
    // at 0.92, then decays ~0.036/shot at 16-17 frame cadence to the 0.60 floor; fire with
    // the current acc, then update. Cones are factor * (1 - acc), all measured draws inside.
    // Duck factors 0.08 / 0.125 are verified per the issue #4 harness comment.
    accModel: {
      init: 0.92,
      min: 0.6,
      max: 0.92,
      decayConst: 0.3,
      decayRate: 0.275,
      kStand: 0.1,
      kDuck: 0.08,
      kMove: 0.225,
      kAir: 1.2,
    },
    // VERIFIED silenced: damage 30, stand 0.15, duck 0.125. Toggle 3.13 s VERIFIED (oracle rig,
    // docs/usp-silencer-toggle.md, oracle/usp-silencer/usp-sil2). weapons.h:518-522 sets
    // USP_ADJUST_SIL_TIME to 3.13f under the fixes flag (3.0f stock), and the oracle builds with
    // FIXES on; the 3.0 s stock value was binary-verified before the FIXES divergence was pinned.
    // Silenced move 0.25 and air 1.3 are source-read, not harness-measured [R].
    silencer: {
      damage: 30,
      toggleSeconds: 3.13,
      kStand: 0.15,
      kDuck: 0.125,
      kMove: 0.25,
      kAir: 1.3,
    },
    // VERIFIED: KickBack(2.0,0,0,0,0,0,0) flat punch; shot 1 -2.00 growing to -4.32 by shot 12 at 16f cadence.
    flatKick: true,
    recoil: 2.0,
    recoilMax: 0,
  }),
  W({
    id: 'p228',
    shotsFiredMirror: true,
    name: 'P228',
    cls: 'pistol',
    team: 'both',
    slot: 2,
    price: 600,
    damage: 32,
    mag: 13,
    reserve: 52,
    cycleTicks: 16, // the source stores 0.2f - 0.05f = 0.15000000596 (wpn_p228.cpp:103), crossing one frame past the float64 floor of 15 (fire-countdown.test.ts)
    rpm: 400, // source: P228Fire cycle 0.2 s minus its 0.05 adjustment = 0.15 s (wpn_p228.cpp:103); the gate is 16 frames, see cycleTicks
    speed: 250,
    armorRatio: 0.625, // RIG-CONFIRMED 2026-12-03 (flRatio 1.25)
    rangeMod: 0.8,
    reload: 2.7,
    auto: false,
    spreadStand: 0.009,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    recoil: 2.0, // flat -2.0 punch magnitude (row 1.147, rig-verified 12-04)
    recoilMax: 0,
    // Row 1.147: flat -2.0 punch, no lateral, NO cap (up_max 0 is boundaryless on the binary) -
    // rig-verified 12-04 (punch runs, 3 spaced shots, exactly -2.000/0.000 every shot).
    flatKick: true,
    accModel: {
      // source wpn_p228.cpp: spread = k*(1-acc); decay (x - dt)*y after each shot
      init: 0.9,
      min: 0.6,
      max: 0.9,
      decayConst: 0.325,
      decayRate: 0.3,
      kStand: 0.15,
      kDuck: 0.075,
      kMove: 0.255,
      kAir: 1.5,
    },
    fire: { range: 4096, penetration: 1, bullet: '357sig' }, // source wpn_p228.cpp
  }),
  W({
    id: 'deagle',
    shotsFiredMirror: true,
    name: 'Desert Eagle',
    cls: 'pistol',
    team: 'both',
    slot: 2,
    price: 650,
    damage: 54,
    mag: 7,
    reserve: 35,
    cycleTicks: 23, // first tick at/after 0.225 s (0.22 < 0.225 < 0.23); oracle 12-04 confirms: nextattack opens at shot+23, the 24-frame shot gaps in that capture are an even-press artifact; rpm 267 kept for display
    rpm: 267, // source: 0.3 - 0.075 = 0.225 s (wpn_deagle.cpp:104); see cycleTicks
    speed: 250,
    armorRatio: 0.75, // RIG-CONFIRMED 2026-12-03 (flRatio 1.5)
    rangeMod: 0.81,
    reload: 2.2,
    auto: false,
    spreadStand: 0.01,
    spreadMove: 0.08,
    spreadAir: 0.12,
    accCap: 4.5,
    recoil: 2.0, // flat -2.0 punch magnitude (row 1.147, rig-verified 12-04)
    recoilMax: 0,
    // Row 1.147: flat -2.0 punch, no lateral, NO cap (up_max 0 is boundaryless on the binary) -
    // rig-verified 12-04 (punch runs, 3 spaced shots, exactly -2.000/0.000 every shot).
    flatKick: true,
    accModel: {
      // source wpn_deagle.cpp: spread = k*(1-acc); decay (x - dt)*y after each shot
      init: 0.9,
      min: 0.55,
      max: 0.9,
      decayConst: 0.4,
      decayRate: 0.35,
      kStand: 0.13,
      kDuck: 0.115,
      kMove: 0.25,
      kAir: 1.5,
    },
    fire: { range: 4096, penetration: 2, bullet: '50ae' }, // source wpn_deagle.cpp
  }),
  W({
    id: 'elites',
    shotsFiredMirror: true,
    name: 'Dual Elites',
    cls: 'pistol',
    team: 'both',
    slot: 2,
    price: 800,
    damage: 36,
    mag: 30,
    reserve: 120,
    rpm: 800, // source stock: ELITEFire cycle 0.2 - 0.125 = 0.075 s (wpn_elite.cpp:105; the fixes flag would subtract 0.078); 7.5 ticks rounds to 8
    speed: 250,
    armorRatio: 0.525, // [R] flRatio 1.05
    rangeMod: 0.75,
    reload: 4.5,
    auto: false,
    spreadStand: 0.01,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    recoil: 2.0, // flat -2.0 punch magnitude (row 1.147, rig-verified 12-04)
    recoilMax: 0,
    // Row 1.147: flat -2.0 punch, no lateral, NO cap (up_max 0 is boundaryless on the binary) -
    // rig-verified 12-04 (punch runs, 3 spaced shots, exactly -2.000/0.000 every shot).
    flatKick: true,
    accModel: {
      // source wpn_elite.cpp: spread = k*(1-acc); decay (x - dt)*y after each shot
      init: 0.88,
      min: 0.55,
      max: 0.88,
      decayConst: 0.325,
      decayRate: 0.275,
      kStand: 0.1,
      kDuck: 0.08,
      kMove: 0.175,
      kAir: 1.3,
    },
    fire: { range: 8192, penetration: 1, bullet: '9mm' }, // source wpn_elite.cpp
  }),
  W({
    id: 'fiveseven',
    shotsFiredMirror: true,
    name: 'Five-SeveN',
    cls: 'pistol',
    team: 'CT',
    slot: 2,
    price: 750,
    damage: 20,
    mag: 20,
    reserve: 100,
    cycleTicks: 16, // the 0.05 DOUBLE literal (wpn_fiveseven.cpp:103) stores the same 0.15000000596 via the double promotion; crosses at 16 (fire-countdown.test.ts)
    rpm: 400, // source: 0.2 - 0.05 = 0.15 s (wpn_fiveseven.cpp:103); the gate is 16 frames, see cycleTicks
    speed: 250,
    armorRatio: 0.75, // RIG-CONFIRMED 2026-12-03 (flRatio 1.5)
    rangeMod: 0.885,
    reload: 2.7,
    auto: false,
    spreadStand: 0.008,
    spreadMove: 0.06,
    spreadAir: 0.1,
    accCap: 2.5,
    recoil: 2.0, // flat -2.0 punch magnitude (row 1.147, rig-verified 12-04)
    recoilMax: 0,
    // Row 1.147: flat -2.0 punch, no lateral, NO cap (up_max 0 is boundaryless on the binary) -
    // rig-verified 12-04 (punch runs, 3 spaced shots, exactly -2.000/0.000 every shot).
    flatKick: true,
    accModel: {
      // source wpn_fiveseven.cpp: spread = k*(1-acc); decay (x - dt)*y after each shot
      init: 0.92,
      min: 0.725,
      max: 0.92,
      decayConst: 0.275,
      decayRate: 0.25,
      kStand: 0.15,
      kDuck: 0.075,
      kMove: 0.255,
      kAir: 1.5,
    },
    fire: { range: 4096, penetration: 1, bullet: '57mm' }, // source wpn_fiveseven.cpp
  }),
  W({
    id: 'm3',
    name: 'M3 Super 90',
    cls: 'shotgun',
    team: 'both',
    slot: 1,
    price: 1700,
    damage: 20,
    pellets: 9,
    mag: 8,
    reserve: 32,
    rpm: 68,
    speed: 230, // source weapons.h
    armorRatio: 0.5, // [R] no flRatio case (default 0.5)
    rangeMod: 0.7,
    reload: 0.55,
    auto: false,
    spreadStand: 0.0675,
    spreadMove: 0.0675,
    spreadAir: 0.0675,
    accCap: 1,
    recoil: 6,
    recoilMax: 6,
    // Row 1.147: flat random-range punch, grounded 4..6 rig-verified (frozen pick 5);
    // airborne 8..11 [R] (rig-blocked). Source branches on FL_ONGROUND, not duck.
    flatKickRange: { ground: [4, 6], air: [8, 11] },
    shell: { start: 0.55, perShell: 0.45, pump: 1.5, idleAfterFire: 2.5 }, // wpn_m3.cpp
    fire: { range: 3000, penetration: 0, bullet: 'buckshot' }, // source wpn_m3.cpp (legacy FireBullets, pen 0; the spec carries the range cap)
  }),
  W({
    id: 'xm1014',
    name: 'XM1014',
    cls: 'shotgun',
    team: 'both',
    slot: 1,
    price: 3000,
    damage: 20,
    pellets: 6,
    mag: 7,
    reserve: 32,
    rpm: 240,
    speed: 240, // source weapons.h
    armorRatio: 0.5, // [R] no flRatio case (default 0.5)
    rangeMod: 0.7,
    reload: 0.5,
    auto: false,
    spreadStand: 0.0725,
    spreadMove: 0.0725,
    spreadAir: 0.0725,
    accCap: 1,
    recoil: 4,
    recoilMax: 6,
    // Row 1.147: flat random-range punch, grounded 3..5 rig-verified (frozen pick 3);
    // airborne 7..10 [R] (rig-blocked). Source branches on FL_ONGROUND, not duck.
    flatKickRange: { ground: [3, 5], air: [7, 10] },
    shell: { start: 0.55, perShell: 0.3, pump: 1.5, idleAfterFire: 2.25 }, // wpn_xm1014.cpp
    fire: { range: 3048, penetration: 0, bullet: 'buckshot' }, // source wpn_xm1014.cpp (legacy FireBullets, pen 0)
  }),
  W({
    // Row 1.150 [R]: acc ladder n^3/200+0.6, cap 1.65, deploy 0.15, reload 0.0 -
    // CMAC10::Reload sets m_flAccuracy = 0 (wpn_mac10.cpp ~175). FIXES: float divisor 200.0f (weapons.h:1451), unfloored; retail integer division:
    // the divisor is a const int in the stock branch (MP5's 220.1 is the double
    // exception). Cones (wpn_mac10.cpp:67-77): TWO branches only - !FL_ONGROUND 0.375*acc, else
    // 0.03*acc; no velocity or duck branch, so the move entry mirrors the stand cone and the
    // cubicSpread >140 gate is an equivalent mutant here.
    id: 'mac10',
    name: 'MAC-10',
    cls: 'smg',
    team: 'T',
    slot: 1,
    price: 1400,
    damage: 29,
    mag: 30,
    reserve: 100,
    rpm: 750,
    speed: 250,
    armorRatio: 0.475, // RIG-CONFIRMED 2026-12-03 (flRatio 0.95)
    rangeMod: 0.82,
    reload: 3.2,
    cubicSpread: { stand: 0.03, moveBase: 0, moveSlope: 0.03, airBase: 0, airSlope: 0.375 },
    cubicAcc: {
      base: 0.6,
      divisor: 200,
      cap: 1.65,
      deploy: 0.15,
      reloadAcc: 0.0,
      resetAcc: 0.15,
      floor: false,
    },
    recoil: 0.9,
    recoilMax: 6,
    // Row 1.147: stand tuple rig-verified 8 shots deep (12-04 PM); move/air/duck stay [R].
    kickAirFirst: true, // air/move/duck/stand (row 1.147, wpn_mac10.cpp)
    kick: {
      stand: kb(0.775, 0.425, 0.2, 0.03, 3, 2.75, 9),
    },
    fire: { range: 8192, penetration: 1, bullet: '45acp' }, // source wpn_mac10.cpp
  }),
  W({
    // Row 1.151 [R]: acc ladder n^3/200+0.55 (FIXES float divisor, weapons.h:1715), cap 1.4, deploy 0.2. Cones
    // (wpn_tmp.cpp PrimaryAttack): TWO branches only - !FL_ONGROUND 0.25*acc, else 0.03*acc;
    // no velocity or duck branch, so the move entry mirrors the stand cone.
    id: 'tmp',
    name: 'TMP',
    cls: 'smg',
    team: 'CT',
    slot: 1,
    price: 1250,
    damage: 20,
    mag: 30,
    reserve: 120,
    rpm: 857,
    speed: 250,
    armorRatio: 0.5, // [R] no flRatio case (default 0.5)
    rangeMod: 0.85,
    reload: 2.12,
    cubicSpread: { stand: 0.03, moveBase: 0, moveSlope: 0.03, airBase: 0, airSlope: 0.25 },
    cubicAcc: { base: 0.55, divisor: 200, cap: 1.4, deploy: 0.2, resetAcc: 0.2, floor: false },
    recoil: 0.8,
    recoilMax: 6,
    // Row 1.147: stand tuple rig-verified 8 shots deep (12-04 PM); move/air/duck stay [R].
    kick: {
      stand: kb(0.725, 0.375, 0.15, 0.025, 2.75, 2.25, 9),
    },
    fire: { range: 8192, penetration: 1, bullet: '9mm' }, // source wpn_tmp.cpp
  }),
  W({
    // Row 1.115 RIG-VERIFIED: acc ladder n^2/220.1+0.45 UNFLOORED (4-decimal rig match, n=1..10),
    // cap 0.75 (stored from shot 9), deploy/reload 0.0. Quadratic, unlike the rifle family.
    id: 'mp5',
    name: 'MP5 Navy',
    cls: 'smg',
    team: 'both',
    slot: 1,
    price: 1500,
    damage: 26,
    mag: 30,
    reserve: 120,
    rpm: 750,
    speed: 250,
    armorRatio: 0.5, // [R] no flRatio case (default 0.5)
    // Cones (wpn_mp5navy.cpp:68-78): TWO branches only - !FL_ONGROUND 0.2*acc, else 0.04*acc;
    // no velocity or duck branch, so the move entry mirrors the stand cone.
    rangeMod: 0.84,
    reload: 2.6,
    cubicSpread: { stand: 0.04, moveBase: 0, moveSlope: 0.04, airBase: 0, airSlope: 0.2 },
    cubicAcc: {
      base: 0.45,
      divisor: 220.1,
      cap: 0.75,
      deploy: 0.0,
      reloadAcc: 0.0,
      power: 2,
      floor: false,
      resetAcc: 0.0,
    },
    recoil: 0.8,
    recoilMax: 5,
    // Row 1.147: stand tuple rig-verified 8 shots deep (12-04 PM); move/air/duck stay [R].
    kick: {
      stand: kb(0.25, 0.175, 0.125, 0.02, 2.25, 1.25, 10),
    },
    fire: { range: 8192, penetration: 1, bullet: '9mm' }, // source wpn_mp5navy.cpp
  }),
  W({
    // Row 1.152 [R]: acc ladder n^2/210+0.5 (FIXES float divisor, weapons.h:1935), cap 1.0, deploy/reload 0.0 (QUADRATIC).
    // Source cones (air 0.24*acc, ground 0.04*acc) unmeasured - legacy placeholders ASSUMED.
    id: 'ump45',
    name: 'UMP-45',
    cls: 'smg',
    team: 'both',
    slot: 1,
    price: 1700,
    damage: 30,
    mag: 25,
    reserve: 100,
    rpm: 571,
    speed: 250,
    armorRatio: 0.5, // [R] no flRatio case
    // Cones (wpn_ump45.cpp:71-81): same 2-branch shape - !FL_ONGROUND 0.24*acc, else 0.04*acc;
    // no velocity or duck branch, so the move entry mirrors the stand cone.
    rangeMod: 0.82,
    reload: 3.5,
    cubicSpread: { stand: 0.04, moveBase: 0, moveSlope: 0.04, airBase: 0, airSlope: 0.24 },
    cubicAcc: {
      base: 0.5,
      divisor: 210,
      cap: 1.0,
      deploy: 0.0,
      reloadAcc: 0.0,
      power: 2,
      resetAcc: 0.0,
      floor: false,
    },
    recoil: 0.9,
    recoilMax: 5,
    // Row 1.147: stand tuple, shot 1 rig-verified (0.275 up / 0.2 lateral, 4th tuple = stand); the
    // mod/max values are [R] source-read. Other branches file-order [R] - not ported.
    kick: {
      stand: kb(0.275, 0.2, 0.15, 0.0225, 2.5, 1.5, 10),
    },
    kickAirFirst: true, // air/move/duck/stand (row 1.147, wpn_ump45.cpp)
    fire: { range: 8192, penetration: 1, bullet: '45acp' }, // source wpn_ump45.cpp
  }),
  W({
    // Row 1.153 [R]: acc ladder n^2/175+0.45 (FIXES float divisor, weapons.h:1568), cap 1.0, deploy 0.2 (QUADRATIC). Cones
    // (wpn_p90.cpp PrimaryAttack): THREE branches - air 0.3*acc, velocity >170 0.115*acc, else
    // 0.045*acc; the move gate is the P90-specific 170, not the generic 140 (moveAbove).
    id: 'p90',
    name: 'P90',
    cls: 'smg',
    team: 'both',
    slot: 1,
    price: 2350,
    damage: 21,
    mag: 50,
    reserve: 100,
    rpm: 857,
    speed: 245,
    armorRatio: 0.75, // RIG-CONFIRMED 2026-12-03 (flRatio 1.5; P90_DAMAGE 21)
    rangeMod: 0.885,
    reload: 3.4,
    cubicSpread: {
      stand: 0.045,
      moveBase: 0,
      moveSlope: 0.115,
      airBase: 0,
      airSlope: 0.3,
      moveAbove: 170,
    },
    cubicAcc: {
      base: 0.45,
      divisor: 175,
      cap: 1.0,
      deploy: 0.2,
      power: 2,
      resetAcc: 0.2,
      floor: false,
    },
    recoil: 0.8,
    recoilMax: 6,
    // Row 1.147: stand tuple rig-verified 8 shots deep (12-04 PM); move/air/duck stay [R].
    kick: {
      stand: kb(0.3, 0.225, 0.125, 0.02, 3.25, 1.25, 8),
    },
    fire: { range: 8192, penetration: 1, bullet: '57mm' }, // source wpn_p90.cpp
  }),
  W({
    id: 'galil',
    name: 'Galil',
    cls: 'rifle',
    team: 'T',
    slot: 1,
    price: 2000,
    damage: 30,
    mag: 35,
    reserve: 90,
    rpm: 666,
    speed: 240, // source weapons.h
    armorRatio: 0.775, // [R] flRatio switch value, unmeasured
    rangeMod: 0.98,
    reload: 2.5,
    accCap: 1.25,
    recoil: 1.0,
    // RIG-VERIFIED (builder, 2026-12-03): identical to the AK model, divisor 200 confirmed;
    // +0.35, cap 1.25, deploy/reload 0.2 source-quoted.
    // FIXES: the divisor is float (weapons.h:2033 const float 200.0f), so the ladder is unfloored.
    cubicAcc: { base: 0.35, divisor: 200, cap: 1.25, deploy: 0.2, floor: false, resetAcc: 0.2 },
    // CONES RIG-VERIFIED (builder, 2026-12-03 PM, same +0.14u offset): stand 0.0375 x acc,
    // move AK-identical; the whole air cone (base + slope) is [R] source-read (IN_JUMP dead on fake
    // clients); crouch = stand (source else-branch). Row 1.109.
    cubicSpread: { stand: 0.0375, moveBase: 0.04, moveSlope: 0.07, airBase: 0.04, airSlope: 0.3 },
    // Row 1.147: GALIL = M4A1 KickBack values; stand VERIFIED (0.65 + 0.25n, clamp -3.5),
    // move VERIFIED at 240 u/s (1.0 + 0.28n). Air/duck file-order [R] - not ported.
    kick: {
      stand: kb(0.65, 0.35, 0.25, 0.015, 3.5, 2.25, 7),
      move: kb(1, 0.45, 0.28, 0.045, 3.75, 3, 7),
    },
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // source wpn_galil.cpp
  }),
  W({
    id: 'famas',
    cycleTicks: 9, // source cycle time (wpn_famas.cpp FamasFire 0.0825 auto) = 8.25 frames; the next<=time gate lands the second shot on frame 9 (row 1.159)
    // Oracle 12-04 tap-pair (weapons-burst-famas): rounds at P/P+5/P+15, gate 56 from the press
    // (0.55f float32 countdown, the 1.201 shift class). weapons.cpp:813-876 FireRemaining.
    burst: {
      rounds: 3,
      spacingTicks: [5, 10],
      gateTicks: 56,
      toggleTicks: 31, // wpn_famas.cpp:88 stores +0.3f; the float32 countdown crosses one frame past 30 (fire-countdown.test.ts)
      round1Damage: 34, // weapons.h FAMAS_DAMAGE_BURST
      followUpDamage: 30, // weapons.h FAMAS_DAMAGE (FireRemaining)
      followUpRangeMod: 0.96, // FAMAS_RANGE_MODIFER
      round1Spread: true, // m_fBurstSpread captured at round 1
      spreadAdjust: -0.01, // the burst branch skips the auto +0.01 cone (wpn_famas.cpp:121)
    },
    name: 'FAMAS',
    cls: 'rifle',
    team: 'CT',
    slot: 1,
    price: 2250,
    damage: 30,
    mag: 25,
    reserve: 90,
    rpm: 666,
    speed: 240, // source weapons.h
    armorRatio: 0.7, // [R] flRatio switch value, unmeasured
    rangeMod: 0.96,
    reload: 3.3,
    recoil: 0.95,
    // LADDER RIG-VERIFIED (builder, 2026-12-03 PM, row 1.149): floor(n^3/215) + 0.3, cap 1.0
    // (0.3 flat shots 1-5, cap stored after shot 6, FIRES from shot 7); deploy 0.2. Reload
    // resets acc to 0 [R] (wpn_famas.cpp Reload), like the rig-verified AUG.
    cubicAcc: {
      base: 0.3,
      divisor: 215,
      cap: 1,
      deploy: 0.2,
      reloadAcc: 0,
      resetAcc: 0.2,
      floor: false,
    },
    // CONES RIG-VERIFIED (builder, 2026-12-03 PM): auto mode adds +0.01 to EVERY cone
    // (wpn_famas.cpp:121) - folded into standBase/moveBase/airBase here; burst-mode spread
    // (m_fBurstSpread) stays [R], unported. The whole air cone (base + slope) is [R] source-read
    // (IN_JUMP dead on fake clients); crouch = stand (source else-branch).
    cubicSpread: {
      stand: 0.02,
      standBase: 0.01,
      moveBase: 0.04, // 0.030 + 0.01
      moveSlope: 0.07,
      airBase: 0.04, // 0.030 + 0.01
      airSlope: 0.3,
    },
    // Row 1.147: stand VERIFIED 7 shots deep (0.625 + 0.25n); move VERIFIED at 240 u/s (1.0 + 0.275n).
    // Air/duck file-order [R] - not ported.
    kick: {
      stand: kb(0.625, 0.375, 0.25, 0.0125, 3.5, 2.25, 8),
      move: kb(1, 0.45, 0.275, 0.05, 4, 2.5, 7),
    },
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // source wpn_famas.cpp
  }),
  W({
    id: 'ak47',
    name: 'AK-47',
    cls: 'rifle',
    team: 'T',
    slot: 1,
    price: 2500,
    damage: 36,
    mag: 30,
    reserve: 90,
    rpm: 600,
    speed: 221,
    armorRatio: 0.775, // [R] flRatio switch value, unmeasured
    rangeMod: 0.98,
    reload: 2.45,
    accCap: 1.25,
    recoil: 1.0,
    // RIG-VERIFIED (builder, 2026-12-03): n^3/200 + 0.35, cap 1.25, deploy/reload 0.2 -
    // deploy, ladder, idle-stale and (empty-clip) reload reset all confirmed.
    // FIXES: the divisor is float (weapons.h:706 const float 200.0f), so the ladder is unfloored.
    cubicAcc: { base: 0.35, divisor: 200, cap: 1.25, deploy: 0.2, floor: false, resetAcc: 0.2 },
    // CONES RIG-VERIFIED (builder, 2026-12-03 PM; rig = source + a constant +0.14u trace
    // offset): stand/move measured, the whole air cone (base + slope) [R] source-read (IN_JUMP dead
    // on fake clients); crouch = stand (source
    // else-branch, rig-blocked). Row 1.108.
    cubicSpread: { stand: 0.0275, moveBase: 0.04, moveSlope: 0.07, airBase: 0.04, airSlope: 0.4 },
    // Row 1.147: stand VERIFIED (1.0, then +0.175n); move VERIFIED (akmove3 at 240 u/s: 1.5 + 0.225n;
    // branch order move/air/duck/stand confirmed). Duck/air tuples source-read (wpn_ak47.cpp:161-169).
    kick: {
      stand: kb(1, 0.375, 0.175, 0.0375, 5.75, 1.75, 8),
      move: kb(1.5, 0.45, 0.225, 0.05, 6.5, 2.5, 7),
      duck: kb(0.9, 0.35, 0.15, 0.025, 5.5, 1.5, 9),
      air: kb(2.0, 1.0, 0.5, 0.35, 9.0, 6.0, 5),
    },
    fire: { range: 8192, penetration: 2, bullet: '762mm' }, // source wpn_ak47.cpp
  }),
  W({
    id: 'm4a1',
    name: 'M4A1',
    cls: 'rifle',
    team: 'CT',
    slot: 1,
    price: 3100,
    damage: 32, // VERIFIED (harness 2026-12-03: 31 at 512u = floor(32*0.97^1.024))
    mag: 30,
    reserve: 90,
    rpm: 686, // VERIFIED: cycle 9 frames (0.0875 s), see cycleTicks
    cycleTicks: 9,
    shotBlocksSecondary: true,
    speed: 230, // [R] maxspeed, not harness-measurable
    armorRatio: 0.7, // VERIFIED (issue #30, rig float log: raw 30.99 -> int(21.693) = 21 hp, armor consumed 4.6485 float). Supersedes the 0.6775 fit of #26
    rangeMod: 0.97, // consistent with the 512u spot check (one floored point only brackets it); silenced 0.95 VERIFIED
    reload: 3.05, // VERIFIED (m4rel2: tap frame 323, refill 629: 305 frames between, 306 inclusive under the float32 countdown)
    accCap: 1.0,
    recoil: 0.9,
    spreadStand: 0.02,
    // VERIFIED (m4scatter2.csv, 30 shots + m_flAccuracy dumps, 2026-12-03): integer division, 0.3 flat, cap from shot 8.
    // VERIFIED (m4pershot per-shot series, 2026-12-03): shot 1 after a deploy fires at acc 0.2 exact (the source Deploy
    // value); a successful reload start re-arms it (source Reload). Spaced shots settle at 0.3 exact, never back at the
    // deploy value - but only in the 1-shot case: idle decays only the shot counter, never the stored accuracy, so after
    // a spray to the cap and 1.5 s idle the FIXES build resets the stored accuracy to GetBaseAccuracy
    // (weapons.cpp:1145-1156, decayed counter hits 0), so the next shot fires at 0.2. The retail rig
    // (2026-12-03) kept the stale 1.0; FIXES supersedes.
    cubicAcc: { base: 0.3, divisor: 220, cap: 1, deploy: 0.2, resetAcc: 0.2, floor: false },
    // stand/silenced-stand/move/air cones: stand VERIFIED, silenced stand VERIFIED, move and air CONSISTENT with measured draws (cones, not envelope maxima).
    cubicSpread: {
      stand: 0.02,
      silStand: 0.025,
      moveBase: 0.035,
      moveSlope: 0.07,
      airBase: 0.035,
      airSlope: 0.4,
    },
    // All four sets VERIFIED (m4stand, m4duck, m4move, m4air, 2026-12-03). The move branch is ANY 2D motion (velocity > 0), not the 140 spread threshold.
    kick: {
      stand: kb(0.65, 0.35, 0.25, 0.015, 3.5, 2.25, 7),
      duck: kb(0.6, 0.3, 0.2, 0.0125, 3.25, 2.0, 7),
      move: kb(1.0, 0.45, 0.28, 0.045, 3.75, 3.0, 7),
      air: kb(1.2, 0.5, 0.23, 0.15, 5.5, 3.5, 6),
    },
    // VERIFIED: silenced 33 damage / 0.95 rangeMod, 2.0 s SecondaryAttack toggle that blocks firing.
    silencer: { damage: 33, rangeMod: 0.95, toggleSeconds: 2.0 },
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // penetration VERIFIED (slice 2f harness, through-wall positive)
    verified: false, // maxspeed 230 is still [R]
  }),
  W({
    id: 'sg552',
    cycleTicks: 9, // source cycle time (wpn_sg552.cpp 0.0825 unzoomed (zoomed 0.135 unmodeled)) = 8.25 frames, gate next<=time gives 9 (row 1.159)
    name: 'SG 552',
    cls: 'rifle',
    team: 'T',
    slot: 1,
    price: 3500,
    damage: 33,
    mag: 30,
    reserve: 90,
    rpm: 666,
    speed: 235, // source weapons.h
    zoomSpeed: 200, // source weapons.h
    armorRatio: 0.7, // RIG-CONFIRMED 2026-12-03 (flRatio 1.4)
    rangeMod: 0.955,
    reload: 3.0,
    scope: [55],
    recoil: 0.95,
    // RIG-VERIFIED (builder, 2026-12-03): identical to the M4 model - deploy 0.2,
    // floor(n^3/220)+0.3, cap 1.0 (plateau shots 1-6, cap stored from shot 7). Reload 0.2
    // source-quoted.
    cubicAcc: { base: 0.3, divisor: 220, cap: 1, deploy: 0.2, floor: false, resetAcc: 0.2 },
    // CONES RIG-VERIFIED (builder, 2026-12-03 PM, same +0.14u offset): stand/move measured;
    // the whole air cone (base + slope) [R] source-read (IN_JUMP dead on fake clients); crouch =
    // stand (source else-branch). Zoom-state cones unmeasured (fov
    // gate rig-blocked); the source applies these same cones regardless of FOV [R]. Row 1.111.
    cubicSpread: { stand: 0.02, moveBase: 0.035, moveSlope: 0.075, airBase: 0.035, airSlope: 0.45 },
    // Row 1.147: stand VERIFIED 7 shots deep (0.625 + 0.25n); move VERIFIED at 240 u/s (1.0 + 0.28n).
    // Air/duck file-order [R] - not ported.
    kick: {
      stand: kb(0.625, 0.375, 0.25, 0.0125, 4, 2.25, 9),
      move: kb(1, 0.45, 0.28, 0.04, 4.25, 2.5, 7),
    },
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // source wpn_sg552.cpp
  }),
  W({
    id: 'aug',
    name: 'AUG',
    cls: 'rifle',
    team: 'CT',
    slot: 1,
    price: 3500,
    damage: 32,
    mag: 30,
    reserve: 90,
    rpm: 666,
    speed: 240, // source weapons.h
    zoomSpeed: 240, // weapons.h:781 CAUG::GetMaxSpeed returns AUG_MAX_SPEED unconditionally: zooming does not slow it (row 1.24)
    armorRatio: 0.7, // RIG-CONFIRMED 2026-12-03 (flRatio 1.4)
    rangeMod: 0.96,
    reload: 3.3,
    scope: [55],
    recoil: 0.9,
    // RIG-VERIFIED (builder, 2026-12-03): base 0.3, cap 1.0, floor(n^3/215)+0.3, cap flips at
    // post-shot 6; deploy 0.2; reload resets to 0.0. Corrects the earlier source-led ASSUMED
    // base 0.35 / cap 1.25.
    cubicAcc: {
      base: 0.3,
      divisor: 215,
      cap: 1,
      deploy: 0.2,
      reloadAcc: 0,
      floor: false,
      resetAcc: 0.2,
    },
    // Stand cone rig-VERIFIED at 0.02*acc (like the M4). Move/air cones unmeasured: the
    // optional cubicSpread fields stay absent and those states fall back to the legacy
    // placeholder normalization (cone * acc/0.35).
    cubicSpread: { stand: 0.02 },
    // Row 1.147: AUG = FAMAS KickBack values; stand VERIFIED (0.625 + 0.25n, clamp -3.5).
    // The move branch is NOT in the rig-verified set (unlike the other rifles); air/duck file-order [R] - not ported.
    kick: {
      stand: kb(0.625, 0.375, 0.25, 0.0125, 3.5, 2.25, 8),
    },
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // source wpn_aug.cpp
  }),
  W({
    id: 'scout',
    name: 'Scout',
    cls: 'sniper',
    team: 'both',
    slot: 1,
    price: 2750,
    damage: 75,
    mag: 10,
    reserve: 90,
    rpm: 48,
    speed: 260,
    zoomSpeed: 220, // source weapons.h
    armorRatio: 0.85, // [R] flRatio switch value, unmeasured
    rangeMod: 0.98,
    reload: 2.0,
    auto: false,
    accCap: 1,
    recoil: 2.0,
    recoilMax: 4,
    scope: [40, 15],
    // Row 1.155 (wpn_scout.cpp): flat cones, branch order air 0.2 -> moving >170 u/s 0.075 ->
    // ducked 0 -> stand 0.007; firing unscoped adds 0.025. Unscoped stand 0.032 rig-VERIFIED
    // 12-03; scoped cones rig-blocked [R]. mid shares the 170 edge so 140-170 u/s reads stand.
    // The old spreadMove 0.07 was a stale placeholder - source is 0.075.
    stateSpread: {
      air: 0.2,
      fast: 0.075,
      fastAbove: 170,
      mid: 0.007,
      midAbove: 170,
      duck: 0,
      stand: 0.007,
      unscopedAdd: 0.025,
    },
    fire: { range: 8192, penetration: 3, bullet: '762mm' }, // source wpn_scout.cpp
  }),
  W({
    id: 'awp',
    name: 'AWP',
    cls: 'sniper',
    team: 'both',
    slot: 1,
    price: 4750,
    damage: 115, // VERIFIED (scoped fov-40 shot at 512u: 113 = floor(115*0.99^1.024))
    mag: 10, // VERIFIED
    reserve: 30,
    rpm: 41,
    cycleTicks: 146, // VERIFIED: 146 frames (1.45 s + quantization)
    deployTicks: 145, // [R] source-read: deploy sets the primary timer to 1.45 s (issue #39)
    scopeLockTicks: 100, // [R] source-read: and the secondary (scope) timer to 1.0 s
    shotBlocksSecondary: true,
    speed: 210, // VERIFIED
    zoomSpeed: 150, // VERIFIED
    armorRatio: 0.975, // VERIFIED (issue #30, rig float log: raw 113.99 -> int(111.14) = 111 hp, armor consumed 1.4249 float)
    rangeMod: 0.99, // VERIFIED
    reload: 2.5, // VERIFIED (harness: 250 frames press-to-refill exclusive) = 251 frames inclusive under the float32 countdown (awp-harness)
    auto: false,
    spreadStand: 0.001,
    spreadMove: 0.25,
    spreadAir: 0.85,
    accCap: 1,
    recoil: 2.0,
    recoilMax: 0,
    // VERIFIED: unscoped standing 0.081. Scoped values are source constants (scoped scatter is sub-resolution on the rig); 0.1 mid-speed and duck 0.0 are source-only.
    stateSpread: {
      air: 0.85,
      fast: 0.25,
      fastAbove: 140,
      mid: 0.1,
      midAbove: 10,
      duck: 0,
      stand: 0.001,
      unscopedAdd: 0.08,
    },
    flatKick: true, // VERIFIED: KickBack(2.0,0,0,0,0,0,0), flat 2.0 up (recoil), no lateral, no cap
    scope: [40, 10], // VERIFIED: FOV 90 -> 40 -> 10 -> 90
    fire: { range: 8192, penetration: 3, bullet: '338mag' }, // penetration VERIFIED (slice 2f harness, through-wall positive)
  }),
  W({
    id: 'g3sg1',
    name: 'G3SG1',
    cls: 'sniper',
    team: 'T',
    slot: 1,
    price: 5000,
    damage: 80,
    mag: 20,
    reserve: 90,
    rpm: 240,
    speed: 210,
    armorRatio: 0.825, // [R] flRatio switch value, unmeasured
    rangeMod: 0.98,
    reload: 3.5,
    auto: true,
    spreadStand: 0.006,
    spreadMove: 0.1,
    spreadAir: 0.3,
    accCap: 1.5,
    recoil: 1.5,
    recoilMax: 6,
    scope: [40, 15],
    // Row 1.147: SharedRandomFloat punch + 0.25 leak (12-04 PM rig: constant 1.563 up under the
    // frozen seed - reproduces exactly at per-shot seed 0).
    autoSniperKick: { upMin: 0.75, upMax: 1.75, compound: 0.25, lat: 0.75 },
    // Row 1.156 (wpn_g3sg1.cpp): cone = (1-acc) x k; acc = dt*0.3 + 0.55 (cap 0.98) per shot,
    // first shot 0.98. +0.025 unscoped. The (1-acc) factor lives inside G3SG1Fire.
    autoSniperSpread: {
      air: 0.45,
      move: 0.15,
      duck: 0.035,
      stand: 0.055,
      unscopedAdd: 0.025,
      unscopedInsideAcc: true,
      acc: { init: 0.2, slope: 0.3, base: 0.55, cap: 0.98, firstShot: 0.98 },
    },
    fire: { range: 8192, penetration: 3, bullet: '762mm' }, // source wpn_g3sg1.cpp
  }),
  W({
    id: 'sg550',
    name: 'SG 550',
    cls: 'sniper',
    team: 'CT',
    slot: 1,
    price: 4200,
    damage: 70,
    mag: 30,
    reserve: 90,
    rpm: 240,
    speed: 210,
    armorRatio: 0.725, // [R] flRatio 1.45
    rangeMod: 0.98,
    reload: 3.35,
    auto: true,
    spreadStand: 0.006,
    spreadMove: 0.1,
    spreadAir: 0.3,
    accCap: 1.5,
    recoil: 1.3,
    recoilMax: 6,
    scope: [40, 15],
    // Row 1.147: SharedRandomFloat punch + 0.25 leak (12-04 PM rig: constant 0.750 up, lateral
    // -0.082, reproduced exactly). Up range 0.75..1.25 per source wpn_sg550.cpp #else: the
    // reference truncates the span to an integer (0), so the draw is exactly 0.75 (the row's
    // 0.75..1.75 would give 1.563, which the rig rules out).
    autoSniperKick: { upMin: 0.75, upMax: 1.25, compound: 0.25, lat: 0.75 },
    // Row 1.156 (wpn_sg550.cpp): stand/duck/air are k*(1-acc), moving is flat 0.15;
    // acc = dt*0.35 + 0.65 (cap 0.98) per shot, 0.9 on the first. +0.025 unscoped.
    autoSniperSpread: {
      air: 0.45,
      move: 0.15,
      duck: 0.04,
      stand: 0.05,
      flatMove: true,
      unscopedAdd: 0.025,
      acc: { init: 0.9, slope: 0.35, base: 0.65, cap: 0.98 },
    },
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // source wpn_sg550.cpp
  }),
  W({
    id: 'm249',
    cycleTicks: 10, // source cycle time (wpn_m249.cpp M249Fire 0.1); the rpm-derived rounding quantizes wrong (#123)
    name: 'M249',
    cls: 'lmg',
    team: 'both',
    slot: 1,
    price: 5750,
    damage: 32,
    mag: 100,
    reserve: 200,
    rpm: 750,
    speed: 220, // source weapons.h
    armorRatio: 0.75, // RIG-CONFIRMED 2026-12-03 (flRatio 1.5)
    rangeMod: 0.97,
    reload: 5.7,
    recoil: 1.0,
    recoilMax: 9,
    // LADDER RIG-VERIFIED (builder, 2026-12-03 PM, row 1.112; supersedes the 1.154 source-read):
    // floor(n^3/175) + 0.4, cap 0.9 (0.4 flat shots 1-5, cap stored after shot 6, FIRES from
    // shot 7); deploy/reload 0.2. The exact divisor 175 is [R] from weapons.h - the rig pins it
    // to (125, 216]. The legacy accCap/spreadStand entries were dead once cubicAcc wired and are
    // removed (the W() defaults that replace them are equally dead).
    cubicAcc: { base: 0.4, divisor: 175, cap: 0.9, deploy: 0.2, floor: false, resetAcc: 0.2 },
    // CONES RIG-VERIFIED (builder, 2026-12-03 PM, same +0.14u offset): stand/move measured;
    // the whole air cone (base + slope) [R] source-read (IN_JUMP dead on fake clients); crouch =
    // stand (source else-branch).
    cubicSpread: { stand: 0.03, moveBase: 0.045, moveSlope: 0.095, airBase: 0.045, airSlope: 0.5 },
    // Row 1.147: stand VERIFIED 7 shots deep (0.8 + 0.3n); move VERIFIED at 240 u/s (1.1 + 0.3n;
    // M249's branch order is air/move/duck/stand, confirmed wpn_m249.cpp:153-167 - the move tuple is
    // the 2nd, unlike AK47's move/air/duck/stand). Air/duck file-order [R] - not ported.
    kick: {
      stand: kb(0.8, 0.35, 0.3, 0.03, 3.75, 3, 9),
      move: kb(1.1, 0.5, 0.3, 0.06, 4, 3, 8),
    },
    kickAirFirst: true, // air/move/duck/stand (row 1.147, wpn_m249.cpp)
    fire: { range: 8192, penetration: 2, bullet: '556mm' }, // source wpn_m249.cpp
  }),
]

const byId = new Map(WEAPONS.map((w) => [w.id, w]))
/**
 * The source's burst PrimaryAttack cycle (the flCycleTime passed to GLOCK18Fire/FamasFire, stored
 * as the float32 m_flNextPrimaryAttack countdown, wpn_glock18.cpp:114-133 + :239 [R] @1f16a7f).
 * The burst-gate countdown port covers only the ids listed here (judge 12-09 condition 5: smallest
 * set = the glock's 0.5 s burst gate); every other burst gate keeps its integer gateTicks as an
 * OPEN ledger row. Kept out of the WeaponDef literal so the committed tap-pair def pins read
 * byte-identical.
 */
export const BURST_CYCLE_SECONDS: Partial<Record<string, number>> = {
  glock18: 0.5, // wpn_glock18.cpp:239
  famas: 0.55, // wpn_famas.cpp:117/183: FamasFire sets BOTH timers to GetNextAttackDelay(0.55f)
}

/** Cycles that store the same source float in both attack timers [R @1f16a7f].
 * Use the source expression, not the integer crossing or nominal RPM. The Elites use the
 * stock-build branch, as in the existing weapon definition. Other fire paths stay unported.
 */
export const PAIRED_FIRE_CYCLE_SECONDS: Partial<Record<string, number>> = {
  glock18: Math.fround(0.2) - Math.fround(0.05), // wpn_glock18.cpp:172/239
  usp: Math.fround(0.225) - Math.fround(0.075), // wpn_usp.cpp:162/201
  p228: Math.fround(0.2) - Math.fround(0.05), // wpn_p228.cpp:103/171
  deagle: Math.fround(0.3) - Math.fround(0.075), // wpn_deagle.cpp:104/172
  elites: Math.fround(0.2) - Math.fround(0.125), // wpn_elite.cpp:105/147
  fiveseven: Math.fround(0.2) - 0.05, // DOUBLE literal, wpn_fiveseven.cpp:103/171
  famas: 0.0825, // wpn_famas.cpp:97/183, automatic mode
}

export function weapon(id: string): WeaponDef {
  const w = byId.get(id)
  if (!w) throw new Error(`unknown weapon ${id}`)
  return w
}
/** armoury_entity item ids (reference implementation ArmouryItemPack, twhl.info) -> weapon ids. */
export const ARMOURY_ITEMS: Record<number, string> = {
  0: 'mp5',
  1: 'tmp',
  2: 'p90',
  3: 'mac10',
  4: 'ak47',
  5: 'sg552',
  6: 'm4a1',
  7: 'aug',
  8: 'scout',
  9: 'g3sg1',
  10: 'awp',
  11: 'm3',
  12: 'xm1014',
  13: 'm249',
}

/**
 * Armoury reserve per item (weapons.cpp:2656-2670 armouryItemInfo, stock items only): GiveNamedItem fills the clip, then
 * GiveAmmo(giveAmount, ammo, maxRounds) adds min(give, max carry). Weapons not in the stock armoury table keep the
 * weapon's full reserve (famas/sg550/galil/ump45/pistol armoury items are add-on-flag only).
 */
const ARMOURY_GIVE: Record<string, number> = {
  mp5: 60,
  tmp: 60,
  p90: 50,
  mac10: 60,
  ak47: 60,
  sg552: 60,
  m4a1: 60,
  aug: 60,
  scout: 30,
  g3sg1: 30,
  awp: 20,
  m3: 24,
  xm1014: 24,
  m249: 60,
}
export function armouryReserve(id: string): number {
  const max = weapon(id).reserve
  const give = ARMOURY_GIVE[id]
  return give === undefined ? max : Math.min(give, max)
}
