import { AdaptiveQuality, pinnedQualityLevel, QUALITY_LEVELS } from './adaptive-quality'
import { lookFor } from './appearance'
import { makeAvatarHead } from './avatar-head'
import { lockPromptVisible, shouldRequestLock } from './pointerlock'
import { autobalForFill, botsFromQuery, botsMsg, levelOptions, maxOptions } from './botsetup'
import type { Cmd, NetEvent, PlayerSnap, ServerMsg } from '@duztech/protocol'
import {
  CONTENTS_WATER,
  eyeHeight,
  loadArena,
  newPlayerMove,
  ROUND_TIME_SECONDS,
  type UserCmd,
  weapon,
} from '@duztech/sim'
import * as THREE from 'three'
import { buildCmd, keepaliveCmd } from './cmd'
import { ammoText } from './hud-ammo'
import { AimTracker } from './aim-name'
import { newXhairState, xhairStep } from './crosshair'
import { decideOverlay } from './overlay-decision'
import { meleeEventSounds } from './melee-feedback'
import { QualityPipeline } from './quality-pipeline'
import { RadarTracker, drawRadar, radarVisible } from './radar'
import { renderDisabled } from './render-flag'
import { createPerfMeter, perfMeterEnabled } from './perf-meter'
import { sceneStats } from './scene-stats'
import { newScopeTrack, scopeToggleInput, scopeTrackReset, scopeTrackUpdate } from './scope'
import { lastCompassHitIndexes, PainCompass, showsPainDirection } from './damage-direction'
import { FireFeedback } from './fire-feedback'
import { ImpactDecals, decalPosition, puffAlpha, type Decal, type Puff } from './impact-decals'
import { InputSampler } from './input'
import { killConfirmActive, killFeedEntry, type FeedEntry } from './killfeed'
import { FLASH_MS, flashDmgFor, flashOpacity } from './damage-flash'
import {
  type SelectState,
  closeSelect,
  expireSelect,
  confirmSelect,
  loadAutoSwitch,
  loadFastSwitch,
  saveAutoSwitch,
  saveFastSwitch,
  slotKey,
  bracketKey,
  wheelNext,
  wheelPrev,
} from './weaponselect'
import {
  applyMouseLook,
  DEFAULT_FOV,
  keyLook,
  PITCH_CLAMP,
  scopedFov,
  zoomSensitivityMultiplier,
} from './look'
import {
  MAX_SENSITIVITY,
  clampSensitivity,
  loadSensitivity,
  parseSensitivity,
  saveSensitivity,
} from './sensitivity'
import { connectWs, type Transport } from './net'
import { updateViewCamera, type ViewPunch } from './punch'
import { scoreRowsHtml } from './scoreboard'
import {
  audioLatencyInfo,
  browserCtx,
  distanceGain,
  dryEventVol,
  fireSoundId,
  hitSoundId,
  Sfx,
  stepSoundId,
} from './sfx'
import {
  ejectShell as ejectShellFx,
  type MarkerState,
  markerAfter,
  type Shell,
  shellAlpha,
  stepShell,
} from './shell'
import { deadObserverInput, updateDeadView } from './dead-view'
import { Observer } from './observer'
import { predictStep } from './solid-others'
import { type PredState, reconcileSnap } from './reconcile'
import { FireLatchGate, MAX_FRAME_DT, TickAccumulator, sampleTickCmd } from './sim-loop'
import {
  MUZZLE_HOLD_DISTANCE,
  MUZZLE_LIGHT_COLOR,
  MUZZLE_LIGHT_DECAY,
  MUZZLE_LIGHT_PEAK,
  MUZZLE_LIGHT_REACH,
  MuzzleLight,
} from './muzzle-light'
import { TargetImpact } from './target-impact'
import { muzzleWorld, ThirdPersonFx, type TpShell } from './third-person-fx'
import { newBobState, viewBob } from './viewbob'
import { ViewModel } from './viewmodel'
import { cameraFovDeg, cameraZoomFovDeg, layoutViewport } from './viewport'
import { TickClock, renderTickAt, sampleAt, viewTickAt } from './interp'
import { sampleRemoteAt } from './remote-interp'
import { RemoteStride } from './remote-stride'
import { bannerState, roundRestarted } from './round-banner'
import { MODE_PRINT_MS, type ModeView, modePrint } from './mode-print'
import { ViewMotionTracker } from './viewmotion'
import { buildMap } from './world3d'
import {
  configureShadowMap,
  markShadowCasters,
  shadowMapNeedsUpdate,
  shadowQuality,
} from './lighting'

declare const __BUILD_SHA__: string
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const MAP = loadArena()
const INTERP_MS = 100

// ---------- three setup ----------
// antialias stays off on the canvas: MSAA lives on QualityPipeline's render target so the
// tier can change at runtime (a context's own MSAA is fixed at creation).
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
// #81: real sun shadows (world and avatars). #85 r3: wiring lives in lighting.ts under test.
const shadowQ = shadowQuality()
configureShadowMap(renderer, shadowQ)
let shadowFrame = 0
const nativePixelRatio = Math.min(devicePixelRatio, 2)
document.body.prepend(renderer.domElement)
// Adaptive quality (Karim, 2026-12-11): the controller watches engaged frame intervals and
// steps render scale / MSAA tier along its ladder; the pipeline applies each level. HUD is
// DOM and never scales. ?quality=off pins full quality for QA capture harnesses.
// ?quality=off|N pins a level for QA captures; otherwise the controller adapts live.
const qualityPin = pinnedQualityLevel(location.search)
const adaptive =
  !renderDisabled(location.search) && qualityPin === undefined ? new AdaptiveQuality() : undefined
const levelAt = () => adaptive?.current ?? QUALITY_LEVELS[qualityPin ?? 0]
const pipeline = new QualityPipeline(renderer, levelAt().msaa)
let appliedLevel = adaptive?.level ?? qualityPin ?? 0
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(cameraFovDeg(DEFAULT_FOV), 4 / 3, 2, 8000)
camera.up.set(0, 0, 1)
buildMap(MAP, scene)
// Spec 008: only 4:3, 16:10 and 16:9 are rendered; the rest of the window is black bars. The canvas
// and every HUD layer live inside this rectangle (CSS vars read by index.html).
let view = layoutViewport(innerWidth, innerHeight)
function sizeRenderBuffers() {
  const { scale } = levelAt()
  renderer.setDrawingBufferSize(view.width, view.height, nativePixelRatio * scale)
  pipeline.setSize(view.width, view.height, nativePixelRatio, scale)
}
function applyLayout() {
  view = layoutViewport(innerWidth, innerHeight)
  const rs = document.documentElement.style
  rs.setProperty('--vx', `${view.x}px`)
  rs.setProperty('--vy', `${view.y}px`)
  rs.setProperty('--vw', `${view.width}px`)
  rs.setProperty('--vh', `${view.height}px`)
  sizeRenderBuffers()
  const cs = renderer.domElement.style
  cs.width = `${view.width}px`
  cs.height = `${view.height}px`
  cs.position = 'fixed'
  cs.left = `${view.x}px`
  cs.top = `${view.y}px`
  camera.aspect = view.ratio
  camera.updateProjectionMatrix()
  viewModel.resize(view.ratio)
}
addEventListener('resize', applyLayout)

interface Avatar {
  g: THREE.Group
  body: THREE.Mesh
  head: THREE.Mesh
  gun: THREE.Mesh
  legs: THREE.Mesh[]
  legPivots: [THREE.Group, THREE.Group]
  stride: RemoteStride
}

function makeLegs(color: number): THREE.Mesh[] {
  const mat = new THREE.MeshLambertMaterial({ color })
  const l = new THREE.Mesh(new THREE.BoxGeometry(13, 14, 32), mat)
  l.position.set(0, -8.5, 16)
  const r = new THREE.Mesh(new THREE.BoxGeometry(13, 14, 32), mat)
  r.position.set(0, 8.5, 16)
  return [l, r]
}

// The local player's own legs, visible when looking down.
const ownLegs = new THREE.Group()
for (const l of makeLegs(0x8a3325)) ownLegs.add(l)
scene.add(ownLegs)
const avatars = new Map<number, Avatar>()
const targetImpact = new TargetImpact(scene)
function avatar(p: PlayerSnap): Avatar {
  let a = avatars.get(p.id)
  const look = lookFor(p.team, p.appearance)
  const look0 = look
  if (!a) {
    const g = new THREE.Group()
    const legs = makeLegs(look0.legs)
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(32, 32, 30),
      new THREE.MeshLambertMaterial({ color: look0.body }),
    )
    body.position.z = 47
    const head = makeAvatarHead(look0.head)
    const gun = new THREE.Mesh(
      new THREE.BoxGeometry(30, 4, 5),
      new THREE.MeshLambertMaterial({ color: 0x222222 }),
    )
    gun.position.set(20, -8, 44)
    const legPivots: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()]
    for (const [i, pivot] of legPivots.entries()) {
      const leg = legs[i] as THREE.Mesh
      pivot.position.set(0, leg.position.y, 32)
      leg.position.set(0, 0, -16)
      pivot.add(leg)
    }
    g.add(...legPivots, body, head, gun)
    markShadowCasters(g)
    scene.add(g)
    a = { g, body, head, gun, legs, legPivots, stride: new RemoteStride() }
    avatars.set(p.id, a)
  }
  ;(a.body.material as THREE.MeshLambertMaterial).color.setHex(look.body)
  ;(a.head.material as THREE.MeshLambertMaterial).color.setHex(look.head)
  for (const l of a.legs) (l.material as THREE.MeshLambertMaterial).color.setHex(look.legs)
  return a
}
const pickupMeshes = MAP.pickups.map((p) => {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(34, 8, 8),
    new THREE.MeshLambertMaterial({ color: p.weapon === 'awp' ? 0x2a5a2a : 0x333333 }),
  )
  m.position.set(p.pos[0], p.pos[1], p.pos[2] + 14)
  scene.add(m)
  return m
})
const boxMeshes = new Map<number, THREE.Mesh>()
const tracers: { m: THREE.Line; die: number }[] = []
function tracer(from: number[], to: number[]) {
  const g = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(from[0], from[1], from[2]),
    new THREE.Vector3(to[0], to[1], to[2]),
  ])
  const m = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffee66 }))
  scene.add(m)
  tracers.push({ m, die: performance.now() + 70 })
}

const impactDecals = new ImpactDecals()
const decalMeshes = new Map<Decal, THREE.Mesh>()
const puffSprites = new Map<Puff, THREE.Sprite>()

const shells: { m: THREE.Mesh; s: Shell; floor: number }[] = []
const shellGeo = new THREE.BoxGeometry(5, 1.5, 1.5)
const shellRig = { scene, camera, geo: shellGeo }
// The bounce floor comes from the shooter's sim feet z (pos is the feet centre), never from the camera.
function ejectShell(weaponId: string, feetZ: number) {
  ejectShellFx(shellRig, weaponId, feetZ, (v) => shells.push(v))
}
const painCompass = new PainCompass()
const painPool: HTMLElement[] = []

/** Row 1.41: render the pain compass into a small DOM pool, rotated with the live view yaw. */
function renderPainCompass(now: number): void {
  if (painPool.length === 0) {
    const el = $('dmgdir')
    for (let i = 0; i < 8; i++) {
      const seg = document.createElement('i')
      el.appendChild(seg)
      painPool.push(seg)
    }
  }
  const meAlive = lastSnap?.players.find((p) => p.id === myId)?.alive ?? false
  const entries = meAlive ? painCompass.active(now, yaw) : (painCompass.clear(), [])
  for (let i = 0; i < painPool.length; i++) {
    const seg = painPool[i] as HTMLElement
    const en = entries[i]
    if (!en) {
      seg.style.display = 'none'
      continue
    }
    seg.style.display = 'block'
    seg.style.transform = `rotate(${en.angleDeg}deg)`
    seg.style.opacity = String(en.opacity)
  }
}

let hitMarkerTimer: ReturnType<typeof setTimeout> | undefined
let marker: MarkerState | null = null
function showHitMarker(group: string, killed: boolean) {
  const now = performance.now()
  const next = markerAfter(marker, group, killed, now)
  if (next === marker) return // a stronger marker is still running: a body hit does not cut it short
  marker = next
  const el = $('hitm')
  el.style.color = next.color
  el.style.opacity = '1'
  clearTimeout(hitMarkerTimer)
  hitMarkerTimer = setTimeout(() => {
    el.style.opacity = '0'
  }, next.until - now)
}

// first-person weapon model: drawn in its own pass after the world (see viewmodel.ts)
const viewModel = new ViewModel()
applyLayout()
renderer.autoClear = false
/** Render the world, then the held weapon on top with a cleared depth buffer. */
const skipDraw = renderDisabled(location.search) // ?norender=1: test harness only, see render-flag.ts
const perfMeter =
  !skipDraw && perfMeterEnabled(location.search)
    ? createPerfMeter(
        renderer.domElement,
        renderer.getContext() as WebGL2RenderingContext,
        __BUILD_SHA__,
        adaptive ? () => `${adaptive.label}, ${adaptive.changes} changes since load` : undefined,
      )
    : undefined
function draw() {
  if (skipDraw) return
  pipeline.begin()
  // #85 r3: half-rate shadow updates on low; avatars move, so it's a rate cut, not a freeze.
  renderer.shadowMap.needsUpdate = shadowMapNeedsUpdate(shadowFrame++, shadowQ)
  renderer.render(scene, camera)
  if (!camOverride) viewModel.render(renderer) // pinned-camera shots show the world only
  pipeline.end()
}

// ---------- game state ----------
let net: Transport | null = null
let myId = -1
let code = ''
let host = false
let snaps: Extract<ServerMsg, { t: 'snap' }>[] = []
const tickClock = new TickClock()
let lastSnap: Extract<ServerMsg, { t: 'snap' }> | null = null
let lastSnapAt = 0
// View punch as rendered this frame (sim punch from the last snapshot, recovered since it arrived).
let viewPunch: ViewPunch = { pitch: 0, yaw: 0 }
const bobState = newBobState()
let bob = 0
// Client prediction state; the real reconcile logic lives in reconcile.ts (E21/E22).
const predSt: PredState = { pred: newPlayerMove([0, 0, 0]), predInit: false, pending: [] }
let seq = 0
const outbox: Cmd[] = []
let yaw = 0
let pitch = 0
const input = new InputSampler()
let playing = false
const feed: FeedEntry[] = []
let _myHealthPrev = 100
// Dead-player view state: when I died, where, who killed me (the dying cam chases them,
// rows 1.89/1.137), and which living teammate the chase cam follows.
let deadAt = 0
let deathPos: [number, number, number] = [0, 0, 0]
let deathAttacker: number | null = null
const observer = new Observer()
let observerOn = false
let obsAttack2 = false // right-button click latch (cleared while alive and during the death cam)
let attack2Held = false

function onMsg(m: ServerMsg) {
  if (m.t === 'welcome') {
    radarTracker.reset() // row 1.92: player ids belong to the previous room
    myId = m.id
    code = m.code
    host = m.host
    start()
  } else if (m.t === 'sping') {
    net?.send({ t: 'spong', n: m.n })
  } else if (m.t === 'error') {
    $('msg').textContent = m.message
    if (playing && m.message === 'Disconnected') {
      targetImpact.reset()
      scopeTrackReset(scopeTrack)
      playing = false
      document.exitPointerLock()
      $('lobby').style.display = 'flex'
      $('hud').style.display = 'none'
    }
  } else if (m.t === 'snap') {
    // Round restart (the dwell ended): the reference clears its decals, so the replica does too.
    if (roundRestarted(lastSnap, m)) impactDecals.clear()
    lastSnap = m
    lastSnapAt = performance.now()
    snaps.push(m)
    tickClock.onSnap(m.tick, lastSnapAt)
    // Who is dead since when, tracked while alive too (Observer_IsValidTarget, row 1.185).
    observer.track(
      lastSnapAt / 1000,
      m.players.map((p) => ({
        id: p.id,
        alive: p.alive,
        team: p.team,
        pos: p.pos as [number, number, number],
      })),
    )
    if (snaps.length > 30) snaps.shift()
    reconcileSnap(predSt, m, {
      bsp: MAP.bsp,
      myId,
      players: lastSnap?.players,
      maxSpeedFor,
      onFirstSnap: (y) => {
        yaw = y
      },
      onCorrection: logCorrection,
    })
    if (pendingWeapon && m.ack >= pendingWeapon.seq) pendingWeapon = null
    // Row 1.41 two-pass: preselect the last compass-eligible hit per occurrence tick BEFORE any
    // compass mutation (source: one Damage message per frame, last inflictor's Center,
    // basemonster.cpp:436-441). The loop itself stays in wire order and every other effect
    // (flash, confirmations, death/spawn ordering) is unchanged; only the compass add is skipped
    // for preselected-out hits.
    const keepIdx = lastCompassHitIndexes(m.events, myId)
    compassKeep = new Set(m.events.filter((_, i) => keepIdx.has(i)))
    for (const e of m.events) handleEvent(e, m)
  }
}

const _nameOf = (id: number) => lastSnap?.players.find((p) => p.id === id)?.name ?? '?'
// Row 1.41: the snap handler replaces this per message; a hit not in it adds no compass arc.
let compassKeep: ReadonlySet<unknown> = new Set()
function handleEvent(e: NetEvent, m: Extract<ServerMsg, { t: 'snap' }>) {
  if (e.t === 'shot') {
    for (const end of e.ends) tracer(e.from, end)
    impactDecals.spawn(e.worldHits ?? [], performance.now())
    if (e.id === myId) {
      // My own shot: plays only if the local prediction did not already show it (never doubles).
      // The crosshair counter does NOT increment here: g_iShotsFired counts the client-side fire
      // event (EV_IsLocal), which the prediction already played - the echo is FEV_NOTHOST.
      const mine = m.players.find((p) => p.id === myId)
      if (mine) fireFeedback.onShotEvent(mine, performance.now())
    } else {
      const shooter = m.players.find((p) => p.id === e.id)
      if (shooter) {
        const c = camera.position
        playFire(
          shooter.weapon,
          e.silenced ?? false,
          distanceGain(Math.hypot(e.from[0] - c.x, e.from[1] - c.y, e.from[2] - c.z)),
        )
        muzzleLight.onShot(
          performance.now(),
          shooter.weapon,
          e.silenced ?? false,
          muzzleWorld(shooter.pos, shooter.yaw),
        )
        // Slice 4: the shooter's muzzle flash and brass, from the same event.
        tpFx.onShot(
          performance.now(),
          shooter.weapon,
          e.silenced ?? false,
          shooter.pos,
          shooter.yaw,
        )
      }
    }
  } else if (e.t === 'melee') {
    // Knife attacks: the sound mapping (reference outcomes, own-id dedupe) lives in
    // melee-feedback.ts. Hit sounds come from the event for everyone - the client does not
    // predict traces.
    const c = camera.position
    const vol = distanceGain(Math.hypot(e.from[0] - c.x, e.from[1] - c.y, e.from[2] - c.z))
    for (const id of meleeEventSounds(e, myId)) sfx.play(id, vol)
  } else if (e.t === 'kill') {
    targetImpact.clear(e.victim)
    // The dying view chases the killer (rows 1.89/1.137); a suicide has no attacker to chase.
    if (e.victim === myId) deathAttacker = e.killer !== myId ? e.killer : null
    feed.push(
      killFeedEntry(
        e,
        myId,
        (id) => m.players.find((p) => p.id === id)?.name ?? '?',
        (id) => m.players.find((p) => p.id === id)?.team,
        performance.now(),
      ),
    )
  } else if (e.t === 'hit' && e.id === myId && e.target !== myId) {
    showHitMarker(e.group, e.killed)
    const shooter = m.players.find((p) => p.id === myId)
    const victim = m.players.find((p) => p.id === e.target)
    if (e.killed) targetImpact.clear(e.target)
    else if (e.dmg > 0 && shooter?.alive && victim?.alive && shooter.team !== victim.team)
      targetImpact.onHit(e.target, e.group, performance.now())
    sfx.play(hitSoundId(e.group), 1)
  } else if (e.t === 'step') {
    // Row 1.51: own steps non-positional, everyone else's at the normal distance curve.
    const id = stepSoundId(e.surface)
    if (e.id === myId) sfx.play(id, e.volume)
    else {
      const p = m.players.find((p) => p.id === e.id)
      if (p) {
        const c = camera.position
        sfx.play(
          id,
          e.volume * distanceGain(Math.hypot(p.pos[0] - c.x, p.pos[1] - c.y, p.pos[2] - c.z)),
        )
      }
    }
  } else if (e.t === 'dry') {
    // own click full volume; everyone else's at the distance curve (reference PlayEmptySound is
    // server-emitted and audible in earshot)
    const p = e.id === myId ? undefined : m.players.find((x) => x.id === e.id)
    const c = camera.position
    const vol = dryEventVol(
      e.id,
      myId,
      p ? Math.hypot(p.pos[0] - c.x, p.pos[1] - c.y, p.pos[2] - c.z) : null,
    )
    if (vol !== null) sfx.play('dry', vol)
  } else if (e.t === 'hit' && e.target === myId) {
    showDamageFlash(e.dmg)
    // Row 1.41: pain compass from the attacker origin; never for self damage (falls emit no hit).
    if (compassKeep.has(e) && showsPainDirection(e, myId) && e.from)
      painCompass.addHit(
        performance.now(),
        e.from[0],
        e.from[1],
        predSt.pred.pos[0],
        predSt.pred.pos[1],
      )
  } else if ((e.t === 'fall' || e.t === 'drown') && e.id === myId) {
    // Row 1.90 trigger [R]: the reference's Damage message covers every damage source; fall and
    // drown flash at the truncated integer damage (flashDmgFor, pinned in damage-flash.test.ts).
    showDamageFlash(flashDmgFor(e, myId) ?? 0)
  } else if (e.t === 'radar') radarTracker.onEvent(e)
  else if (e.t === 'spawn') {
    if (e.id === myId) predSt.predInit = false
    else {
      avatars.get(e.id)?.stride.reset()
      targetImpact.clear(e.id)
    }
  }
}

/** Row 1.90: damage flash; strength scales with damage taken (curve is a recorded interpretation). */
function showDamageFlash(dmg: number): void {
  $('flash').style.opacity = flashOpacity(dmg).toFixed(2)
  setTimeout(() => ($('flash').style.opacity = '0'), FLASH_MS)
}

const maxSpeedFor = (id: string) => weapon(id).speed
/** Locally predicted weapon switch (judge 2026-12-05 [R]: the reference's SelectItem applies the
 * new weapon's maxspeed the same tick the switch is processed - player.cpp:6397-6401,
 * 8106-8138): predicting with the last CONFIRMED weapon opens an overspeed window of one
 * confirmation round trip that the reference does not have. Cleared when the snap acks the
 * switch cmd (confirm or redirect - the snap is authoritative either way). */
let pendingWeapon: { id: string; seq: number } | null = null

// ---------- diagnostics (F3 toggles the overlay; corrections are logged to the console) ----------
const diag = {
  fps: 0,
  worstFrameMs: 0,
  corrections: 0,
  snaps: 0,
  lastErr: 0,
  maxErr: 0,
  pending: 0,
  ring: [] as { t: number; err: number; kind: string; pending: number }[],
}
let diagOn = false
function logCorrection(err: number, kind: string) {
  diag.lastErr = err
  diag.maxErr = Math.max(diag.maxErr, err)
  diag.pending = predSt.pending.length
  if (kind === 'snap') diag.snaps++
  else if (kind === 'smooth') diag.corrections++
  if (kind !== 'ok') {
    diag.ring.push({
      t: Math.round(performance.now()),
      err: Math.round(err * 10) / 10,
      kind,
      pending: predSt.pending.length,
    })
    if (diag.ring.length > 60) diag.ring.shift()
    if (err > 8)
      console.warn(
        `[duztech ${__BUILD_SHA__}] reconcile ${kind} err=${err.toFixed(1)} predSt.pending=${predSt.pending.length}`,
      )
  }
}

// ---------- input ----------
console.log(`duztech build ${__BUILD_SHA__}`)
$('credit').textContent += ` Build ${__BUILD_SHA__}.`
addEventListener('keydown', (e) => {
  if (!playing) return
  if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return // typing in the settings panel
  const k = e.code
  if (k === 'Tab') {
    e.preventDefault()
    $('score').style.display = 'block'
  }
  if (k === 'KeyR') input.setReload()
  if (k === 'KeyG') input.setDrop()
  if (k === 'KeyF') input.setFlashlight()
  if (k === 'F3') {
    e.preventDefault()
    diagOn = !diagOn
    $('diag').style.display = diagOn ? 'block' : 'none'
  }
  if (k === 'Digit1' || k === 'Digit2' || k === 'Digit3') {
    // HUD list position is [U] (stock: top-left beside the radar). Rows 1.178-1.182 weapon select: stock SelectSlot (hud_fastswitch on: direct; off: highlight, click confirms).
    expireWsel()
    const r = slotKey(wsel, Number(k.slice(5)), heldSlots(), fastSwitch)
    wsel = r.state
    wselSince = performance.now()
    if (r.send) input.setSlot(r.send)
  }
  if (k === 'KeyQ') input.setLastInv() // bind q "lastinv" (stock CS default)
  if (k === 'Escape') {
    wsel = closeSelect(wsel)
    teamMenuOpen = false
  }
  // M = chooseteam (stock default bind): opens the team menu at any time, including mid-round. Judge ruling 12-05.
  if (k === 'KeyM' && !e.repeat) {
    teamMenuOpen = !teamMenuOpen
    if (teamMenuOpen) document.exitPointerLock()
    else acquireLock() // closing the menu with M: the key press is the gesture
  }
  // Stock default binds: [ invprev, ] invnext (same highlight move as the wheel), ENTER +attack, END centerview.
  // A focused team-overlay button or select owns Enter, the arrows and the brackets (same exclusion as MOUSE1).
  const inForm = !!(e.target as HTMLElement | null)?.closest?.('#teams,#sensPanel,button,select')
  if (!inForm && !e.repeat && mySnap()?.alive) {
    expireWsel()
    wsel = bracketKey(k, wsel, activeSlot(), heldSlots())
    wselSince = performance.now()
  }
  if (k === 'Enter' && !e.repeat && !inForm) {
    enterHeld = true
    pressAttack()
  }
  if (k === 'AltLeft' || k === 'AltRight') e.preventDefault() // +strafe: keep the browser menu bar out
  if (['Space', 'ControlLeft', 'Quote', 'Slash'].includes(k)) e.preventDefault() // ' and / open Firefox quick-find
  if (inForm && k.startsWith('Arrow')) return
  input.keyDown(k)
})
addEventListener('keyup', (e) => {
  input.keyUp(e.code)
  if (e.code === 'Enter' && enterHeld) {
    enterHeld = false
    if (!mouse1Held) input.setFire(false)
  }
  if (e.code === 'Tab') $('score').style.display = 'none'
})
// ---------- weapon selection (wheel / slot keys / confirm), see weaponselect.ts ----------
let wsel: SelectState = null
let wselSince = 0
let wselRound = -1 // freezeUntil of the round the highlight belongs to
/** Idle highlight closes (weaponselect.ts SELECT_TIMEOUT_MS); every highlight move restarts the clock. */
function expireWsel() {
  wsel = expireSelect(wsel, wselSince, performance.now())
}
let fastSwitch = loadFastSwitch()
input.setAutoSwitch(loadAutoSwitch())
const optAuto = $<HTMLInputElement>('optAuto')
const optFast = $<HTMLInputElement>('optFast')
optAuto.checked = loadAutoSwitch() === 1
optFast.checked = fastSwitch
optAuto.onchange = () => {
  const v = optAuto.checked ? 1 : 0
  saveAutoSwitch(v)
  input.setAutoSwitch(v)
}
optFast.onchange = () => {
  fastSwitch = optFast.checked
  saveFastSwitch(fastSwitch)
}
function drawWsel(me: PlayerSnap) {
  const el = $('wsel')
  expireWsel()
  if (!me.alive) wsel = null
  // A new round (freeze deadline moved) drops a highlight left from the last one.
  if (lastSnap && lastSnap.freezeUntil !== wselRound) {
    wselRound = lastSnap.freezeUntil
    wsel = null
  }
  if (wsel === null) {
    el.textContent = ''
    return
  }
  const inv = me.inv ?? [null, me.weapon, 'knife']
  el.innerHTML = ([1, 2, 3] as const)
    .map((s) => {
      const id = inv[s - 1]
      if (!id) return ''
      const t = `${s}  ${weapon(id).name.toUpperCase()}`
      return wsel === s ? `<b>${t}</b>` : t
    })
    .filter(Boolean)
    .join('\n')
}
function mySnap() {
  return lastSnap?.players.find((p) => p.id === myId)
}
function heldSlots(): (1 | 2 | 3)[] {
  const inv = mySnap()?.inv
  if (!inv) return [2, 3]
  return ([1, 2, 3] as const).filter((s) => inv[s - 1])
}
function activeSlot(): 1 | 2 | 3 {
  const me = mySnap()
  return me ? weapon(me.weapon).slot : 2
}
addEventListener(
  'wheel',
  (e) => {
    if (!playing || document.pointerLockElement !== renderer.domElement) return
    e.preventDefault()
    if (!mySnap()?.alive) return
    expireWsel()
    wselSince = performance.now()
    // mwheelup = invprev, mwheeldown = invnext (stock bindings)
    wsel =
      e.deltaY < 0
        ? wheelPrev(wsel, activeSlot(), heldSlots())
        : wheelNext(wsel, activeSlot(), heldSlots())
  },
  { passive: false },
)
/** +attack press (MOUSE1 or ENTER). Think(): the attack press confirms an open selection and is swallowed (it does not fire). */
let enterHeld = false
let mouse1Held = false
function pressAttack() {
  expireWsel()
  const c = confirmSelect(wsel)
  wsel = c.state
  if (c.send) input.setSlot(c.send)
  if (!c.swallowed) input.setFire(true)
}
addEventListener('mousedown', (e) => {
  if (!playing || (e.target as HTMLElement).closest?.('#teams,#sensPanel,button,select,input'))
    return
  if (document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock()
  if (e.button === 0) {
    mouse1Held = true
    pressAttack()
  }
  if (e.button === 2) {
    obsAttack2 = true // dead: previous target (the observer reads and clears it)
    attack2Held = true
    input.setScope()
    scopeToggleInput(scopeTrack, performance.now())
  }
})
addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    mouse1Held = false
    if (!enterHeld) input.setFire(false)
  }
  if (e.button === 2) attack2Held = false
})
addEventListener('contextmenu', (e) => e.preventDefault())
// Player sensitivity (row 1.176): stock default 3, saved in localStorage. The lobby field and the
// in-game panel (shown while the pointer is released, e.g. after Esc) edit the same value.
let sensitivity = loadSensitivity()
const sensInputs = ['sensLobby', 'sensRange', 'sensNum'].map((id) => $<HTMLInputElement>(id))
function showSens() {
  for (const el of sensInputs) if (document.activeElement !== el) el.value = String(sensitivity)
}
function setSens(raw: string) {
  const v = parseSensitivity(raw)
  sensitivity = clampSensitivity(v)
  saveSensitivity(sensitivity)
  showSens()
}
for (const el of sensInputs) {
  el.addEventListener('input', () => {
    if (el.value.trim() === '' || Number(el.value) <= 0) return // mid-typing
    const over = Number(el.value) > MAX_SENSITIVITY
    setSens(el.value)
    if (over) el.value = String(sensitivity) // show the clamped value, not the typed 25
  })
  el.addEventListener('change', () => {
    setSens(el.value)
    el.value = String(sensitivity)
  })
}
showSens()
const overlayOpen = () => $('teams').style.display === 'flex'
/** Ask for the mouse lock; only valid inside a user gesture (click or key), so call it from those handlers. */
function acquireLock() {
  const st = {
    playing,
    locked: document.pointerLockElement === renderer.domElement,
    overlayOpen: false,
  }
  if (!shouldRequestLock(st)) return
  try {
    void (
      renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined
    )?.catch?.(() => {})
  } catch {}
}
const syncLockHint = () => {
  $('lockhint').style.display = lockPromptVisible({
    playing,
    locked: document.pointerLockElement === renderer.domElement,
    overlayOpen: overlayOpen(),
  })
    ? 'block'
    : 'none'
}
const syncSensPanel = () => {
  syncLockHint()
  $('sensPanel').style.display =
    playing && document.pointerLockElement !== renderer.domElement ? 'block' : 'none'
}
document.addEventListener('pointerlockchange', syncSensPanel)
setInterval(syncSensPanel, 500)
addEventListener('mousemove', (e) => {
  if (!playing || document.pointerLockElement !== renderer.domElement) return
  const mine = lastSnap?.players.find((p) => p.id === myId)
  const zoom = mine
    ? zoomSensitivityMultiplier(scopedFov(weapon(mine.weapon).scope, mine.scoped))
    : 1
  const next = applyMouseLook(yaw, pitch, e.movementX, e.movementY, zoom, sensitivity)
  yaw = next.yaw
  pitch = next.pitch
})

// test hook for automated playthroughs (same inputs a human would produce)
;(window as unknown as { __duz: unknown }).__duz = {
  look: (y: number, p: number) => {
    yaw = y
    pitch = Math.max(-PITCH_CLAMP, Math.min(PITCH_CLAMP, p))
  },
  keys: {
    add: (k: string) => input.keyDown(k),
    delete: (k: string) => input.keyUp(k),
    has: (k: string) => input.held.has(k),
  },
  press: (down: boolean) => input.setFire(down),
  // Debug (row 1.163): the console `kill` command; no default key in the reference's keybinds.
  kill: () => input.setSuicide(),
  // Debug (rows 1.89/1.15): observer state for the live spectate pass.
  observer: () => ({
    on: observerOn,
    mode: observer.mode,
    target: observer.target,
    pos: [...observer.pos],
    vel: [...observer.vel],
    deathCam: !!deadAt && (performance.now() - deadAt) / 1000 < 3,
    sinceDeath: deadAt ? (performance.now() - deadAt) / 1000 : 0,
    camera: [camera.position.x, camera.position.y, camera.position.z],
  }),
  // Debug (muzzle light, row 1.128): hold(true) keeps the light at peak in front of the camera;
  // dark(true) drops the sun and ambient to 5% so the light can be judged away from daylight.
  muzzleHold: (on: boolean) => {
    muzzleHeld = on
  },
  dark: (on: boolean) => {
    scene.traverse((o) => {
      const l = o as THREE.Light
      if (!l.isLight || l === muzzlePoint) return
      if (!(l.userData as { fullIntensity?: number }).fullIntensity)
        l.userData.fullIntensity = l.intensity
      l.intensity = (l.userData as { fullIntensity: number }).fullIntensity * (on ? 0.05 : 1)
    })
  },
  diag: () => diag,
  camAt: (x: number, y: number, z: number, yaw: number, pitch: number) => {
    camOverride = { x, y, z, yaw, pitch }
  },
  // Playtest seam (adaptive quality): the live controller (undefined when ?quality=off|N
  // pins a level), its current label, and the shading resolution the pipeline is using.
  quality: () => ({
    adaptive: adaptive?.label,
    changes: adaptive?.changes,
    render: [pipeline.renderWidth, pipeline.renderHeight],
    msaa: pipeline.samples,
  }),
  qualityRecord: (now: number, active: boolean) => adaptive?.record(now, active),
  camClear: () => {
    camOverride = null
  },
  // Playtest seam: GPU resource counts (renderer.info) and scene object counts, computed only when called.
  resources: () => ({
    memory: { ...renderer.info.memory },
    render: { ...renderer.info.render },
    programs: renderer.info.programs?.length ?? 0,
    scene: sceneStats(scene),
    decals: decalMeshes.size,
    puffs: puffSprites.size,
    tracers: tracers.length,
    tpShells: tpShellMeshes.size,
  }),
  // Row E13: the browser-reported output-latency fields (null ctx before the first user gesture).
  audioLatency: () => audioLatencyInfo(browserCtx()),
  state: () => ({
    pos: predSt.pred.pos,
    vel: predSt.pred.vel,
    yaw,
    pitch,
    viewPunch,
    snap: lastSnap,
    myId,
  }),
}

const sfx = new Sfx(browserCtx)
function playFire(weaponId: string, silenced: boolean, vol: number) {
  const id = fireSoundId(weaponId, silenced)
  if (id) sfx.play(id, vol)
}
// Own-shot flash/kick/brass/sound wiring (predicted locally, deduped against server events) lives in a
// tested module; main.ts only supplies the effects.
const viewMotion = new ViewMotionTracker()
// Row 1.128: one pooled warm point light, always in the scene (intensity 0 idle, so no recompiles).
const muzzleLight = new MuzzleLight()
let muzzleHeld = false
const aimTracker = new AimTracker()
const muzzlePoint = new THREE.PointLight(MUZZLE_LIGHT_COLOR, 0, 192, MUZZLE_LIGHT_DECAY)
muzzlePoint.castShadow = false
scene.add(muzzlePoint)
const fireFeedback = new FireFeedback({
  viewFire: (weapon, silenced, nowMs) => {
    // g_iShotsFired++ (ammo.cpp:52, event_*.cpp under EV_IsLocal): the crosshair kick counts the
    // PLAYED fire event - predicted shots, burst follow-ups and the rare unpredicted server event
    // all land here, exactly once each. Never reset on weapon switch (the source resets nothing).
    xhairShots++
    viewModel.fire(weapon, silenced, nowMs)
    {
      const d = camera.getWorldDirection(new THREE.Vector3())
      const c = camera.position
      muzzleLight.onShot(nowMs, weapon, silenced, [
        c.x + d.x * MUZZLE_HOLD_DISTANCE,
        c.y + d.y * MUZZLE_HOLD_DISTANCE,
        c.z + d.z * MUZZLE_HOLD_DISTANCE,
      ])
    }
    viewMotion.startShot(weapon, nowMs) // AWP bolt-cycle motion
  },
  eject: (weapon, feetZ) => ejectShell(weapon, feetZ),
  play: (id, vol) => sfx.play(id, vol),
  swing: (stab, nowMs) => viewMotion.startSwing(stab, nowMs),
})
// Third-person flash/brass (slice 4): logic in the tested module, meshes synced here each frame.
const tpFx = new ThirdPersonFx()
const tpShellMeshes = new Map<TpShell, THREE.Mesh>()
const tpFlashPool: THREE.Sprite[] = []
const tickAcc = new TickAccumulator()
// Apply-forward input (row E2, judge ruling 2026-12-04): sim ticks sample this frame-boundary
// snapshot, not the live sampler - the window's ticks use the state latched at the window's START.
const frameInput = new InputSampler()
// Edge presses while dead are eaten (reference observer.cpp HandleButtons [R]), never replayed on
// respawn; held state is untouched and resumes.
const fireGate = new FireLatchGate()
let prevT = performance.now()
const keepaliveAcc = new TickAccumulator()
function simTicks(dt: number) {
  const me = lastSnap?.players.find((p) => p.id === myId)
  if (!playing || !predSt.predInit || !me?.alive) {
    // Row E34: keep talking while dead or in the lobby - the server drops a seat after 30 s
    // without cmds, and the reference streams usercmds in all states. Keepalives are neutral
    // (zero movement, no buttons, current view) and never enter predSt.pending. A hidden tab
    // stops rAF, so no keepalives flow and the seat drops at 30 s (ratified default).
    keepaliveAcc.advance(dt, () => {
      outbox.push(keepaliveCmd({ seq: ++seq, yaw, pitch }))
    })
    if (playing && predSt.predInit) {
      fireGate.onFrame(frameInput, false)
      fireFeedback.onTick(performance.now(), false, false, me, false) // death cancels burst follow-ups
    }
  } else {
    fireGate.onFrame(frameInput, true) // respawn transition: edge presses made while dead do not fire
    tickAcc.advance(dt, () => {
      const serverTick = lastSnap
        ? lastSnap.tick + ((performance.now() - lastSnapAt) / 1000) * 100
        : 0
      const frozen = lastSnap ? serverTick < lastSnap.freezeUntil : false
      const { inp, cmd, user } = sampleTickCmd(frameInput, {
        seq: ++seq,
        yaw,
        pitch,
        seed: Math.floor(Math.random() * 256),
        viewTick: viewTickAt(tickClock, performance.now(), INTERP_MS),
      })
      // Own-shot flash and kick start now, on the local click (the server event confirms it later, never doubles it).
      fireFeedback.onTick(performance.now(), inp.fire, inp.firePresses > 0, me, frozen, inp.scope)
      // Empty slots fall back to the confirmed weapon, like the server's p.guns[...] check.
      if (cmd.slot >= 1 && cmd.slot <= 3) {
        const w = me.inv?.[(cmd.slot - 1) as 0 | 1 | 2]
        if (w) pendingWeapon = { id: w, seq: cmd.seq }
      }
      if (!frozen)
        predictStep(
          MAP.bsp,
          predSt.pred,
          user,
          maxSpeedFor(pendingWeapon?.id ?? me.weapon),
          lastSnap?.players,
          myId,
        )
      predSt.pred.yaw = cmd.yaw
      predSt.pred.pitch = cmd.pitch
      predSt.pending.push(cmd)
      if (predSt.pending.length > 120) predSt.pending.shift()
      outbox.push(cmd)
    })
  }
  if (outbox.length >= 3) {
    net?.send({ t: 'input', cmds: outbox.splice(0, 10) })
  }
}

function interpolated(
  id: number,
  renderTick: number,
  life: 'remote' | 'unchanged' = 'unchanged',
): { pos: number[]; yaw: number; s: PlayerSnap } | null {
  const r =
    life === 'remote' ? sampleRemoteAt(snaps, id, renderTick) : sampleAt(snaps, id, renderTick)
  if (r) return r
  const last = lastSnap?.players.find((p) => p.id === id)
  return last ? { pos: last.pos, yaw: last.yaw, s: last } : null
}

function frame() {
  requestAnimationFrame(frame)
  const now = performance.now()
  // A backing resize clears the canvas. Apply the selected tier before this frame draws.
  if (adaptive && adaptive.level !== appliedLevel) {
    appliedLevel = adaptive.level
    pipeline.setSamples(adaptive.current.msaa)
    if (renderer.getPixelRatio() !== nativePixelRatio * adaptive.current.scale) sizeRenderBuffers()
  }
  const dt = Math.min((now - prevT) / 1000, MAX_FRAME_DT)
  if (playing) {
    const kl = keyLook(yaw, pitch, input.held, dt)
    yaw = kl.yaw
    pitch = kl.pitch
  }
  if (now - prevT > 0) diag.fps = diag.fps * 0.9 + (1000 / (now - prevT)) * 0.1
  diag.worstFrameMs = Math.max(diag.worstFrameMs * 0.995, now - prevT)
  if (diagOn) {
    const el = $('diag')
    const recent = diag.ring
      .slice(-5)
      .map((r) => `${r.kind} ${r.err}`)
      .join(', ')
    el.textContent = `build ${__BUILD_SHA__} | fps ${diag.fps.toFixed(0)} worst ${diag.worstFrameMs.toFixed(0)}ms | predSt.pending ${predSt.pending.length} | err ${diag.lastErr.toFixed(1)} max ${diag.maxErr.toFixed(1)} | smooth ${diag.corrections} snap ${diag.snaps}\n${recent}`
  }
  updateTeamsOverlay(now)
  renderPainCompass(now)
  if (lastSnap) {
    const fz = $('freeze')
    const bs = bannerState(lastSnap, lastSnapAt, now, playing)
    // the round banner owns the center element; the fire-mode print shows only when it is idle
    const printing = now < modePrintUntil
    fz.style.display = bs.visible || printing ? 'block' : 'none'
    fz.textContent = bs.visible ? bs.text : printing ? modePrintText : ''
  }
  prevT = now
  if (!playing || !lastSnap) {
    viewModel.update(undefined)
    viewMotion.onSnapshot(undefined, now) // not playing / no snap: reset so the next alive snapshot draws
    input.captureFrame(frameInput)
    draw()
    perfMeter?.record(now, false, 0, 0)
    adaptive?.record(now, false)
    return
  }
  const simStart = perfMeter ? performance.now() : 0
  simTicks(dt)
  const simTime = perfMeter ? performance.now() - simStart : 0
  const renderT = renderTickAt(tickClock, now, INTERP_MS)
  const me = lastSnap.players.find((p) => p.id === myId)
  const seen = new Set<number>()
  for (const p of lastSnap.players) {
    seen.add(p.id)
    const a = avatar(p)
    if (p.id === myId || !p.alive) {
      a.g.visible = false
      a.stride.reset()
      continue
    }
    const ip = interpolated(p.id, renderT, 'remote')
    if (!ip) continue
    a.g.visible = true
    a.g.position.set(ip.pos[0] as number, ip.pos[1] as number, ip.pos[2] as number)
    a.g.rotation.z = (ip.yaw * Math.PI) / 180
    a.g.scale.z = p.ducked ? 0.62 : 1
    const pos = ip.pos as [number, number, number]
    const hull = MAP.bsp.hulls[0]
    // Same feet+1 point used by the movement water query, at the displayed location.
    const wet =
      ip.s.onGround &&
      !!hull &&
      MAP.bsp.pointContents(hull, [pos[0], pos[1], pos[2] + 1]) === CONTENTS_WATER
    const [left, right] = a.stride.sample(pos, { alive: true, grounded: ip.s.onGround, wet })
    a.legPivots[0].rotation.y = left
    a.legPivots[1].rotation.y = right
  }
  for (const [id, a] of avatars)
    if (!seen.has(id)) {
      scene.remove(a.g)
      avatars.delete(id)
    }
  for (let i = 0; i < pickupMeshes.length; i++)
    (pickupMeshes[i] as THREE.Mesh).visible = lastSnap.pickups[i] ?? true
  for (const m of pickupMeshes) m.rotation.z += dt * 1.5
  const liveBoxes = new Set<number>()
  for (const b of lastSnap.boxes ?? []) {
    liveBoxes.add(b.id)
    let m = boxMeshes.get(b.id)
    if (!m) {
      m = new THREE.Mesh(
        new THREE.BoxGeometry(34, 8, 8),
        new THREE.MeshLambertMaterial({ color: b.weapon === 'awp' ? 0x2a5a2a : 0x333333 }),
      )
      scene.add(m)
      boxMeshes.set(b.id, m)
    }
    m.position.set(b.pos[0], b.pos[1], b.pos[2] + 14)
  }
  for (const [id, m] of boxMeshes)
    if (!liveBoxes.has(id)) {
      scene.remove(m)
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
      boxMeshes.delete(id)
    }
  for (let i = shells.length - 1; i >= 0; i--) {
    const sh = shells[i] as (typeof shells)[number]
    sh.s = stepShell(sh.s, dt, sh.floor)
    const a = shellAlpha(sh.s.ageMs)
    if (a <= 0) {
      scene.remove(sh.m)
      ;(sh.m.material as THREE.Material).dispose()
      shells.splice(i, 1)
      continue
    }
    sh.m.position.set(sh.s.pos[0], sh.s.pos[1], sh.s.pos[2])
    ;(sh.m.material as THREE.MeshBasicMaterial).opacity = a
  }
  tpFx.onTick(now, dt * 1000)
  {
    const ml = muzzleLight.state(now)
    const mp = muzzleLight.position()
    muzzlePoint.position.set(mp[0], mp[1], mp[2])
    muzzlePoint.intensity = ml.intensity
    muzzlePoint.distance = ml.distance
    if (muzzleHeld) {
      const d = camera.getWorldDirection(new THREE.Vector3())
      muzzlePoint.position.set(
        camera.position.x + d.x * MUZZLE_HOLD_DISTANCE,
        camera.position.y + d.y * MUZZLE_HOLD_DISTANCE,
        camera.position.z + d.z * MUZZLE_HOLD_DISTANCE,
      )
      muzzlePoint.intensity = MUZZLE_LIGHT_PEAK
      muzzlePoint.distance = 512 * MUZZLE_LIGHT_REACH
    }
  }
  for (const [sh, mesh] of tpShellMeshes)
    if (!tpFx.shells.includes(sh)) {
      scene.remove(mesh)
      ;(mesh.material as THREE.Material).dispose()
      tpShellMeshes.delete(sh)
    }
  for (const sh of tpFx.shells) {
    let mesh = tpShellMeshes.get(sh)
    if (!mesh) {
      mesh = new THREE.Mesh(
        shellRig.geo,
        new THREE.MeshBasicMaterial({ color: 0xd9a441, transparent: true }),
      )
      scene.add(mesh)
      tpShellMeshes.set(sh, mesh)
    }
    mesh.position.set(sh.shell.pos[0], sh.shell.pos[1], sh.shell.pos[2])
    ;(mesh.material as THREE.MeshBasicMaterial).opacity = shellAlpha(sh.shell.ageMs)
  }
  const tpFlashes = tpFx.activeFlashes()
  for (let i = 0; i < Math.max(tpFlashes.length, tpFlashPool.length); i++) {
    let s = tpFlashPool[i]
    if (!s) {
      s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          color: 0xffd080,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      )
      scene.add(s)
      tpFlashPool.push(s)
    }
    const f = tpFlashes[i]
    s.visible = !!f
    if (f) {
      s.position.set(f.pos[0], f.pos[1], f.pos[2])
      s.scale.set(f.size, f.size, 1)
    }
  }
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i] as (typeof tracers)[number]
    if (t.die < now) {
      scene.remove(t.m)
      tracers.splice(i, 1)
    }
  }
  // Impact decals (slice 6): meshes mirror the decal list (FIFO-capped), puffs fade and prune.
  impactDecals.prune(now)
  for (const [d, mesh] of decalMeshes)
    if (!impactDecals.decals.includes(d)) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
      decalMeshes.delete(d)
    }
  for (const d of impactDecals.decals) {
    let mesh = decalMeshes.get(d)
    if (!mesh) {
      // [U] look: small dark quad facing back along the ray.
      mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2, 2),
        new THREE.MeshBasicMaterial({ color: 0x141414 }),
      )
      const pos = decalPosition(d)
      mesh.position.set(pos[0], pos[1], pos[2])
      mesh.lookAt(pos[0] - d.dir[0] * 10, pos[1] - d.dir[1] * 10, pos[2] - d.dir[2] * 10)
      scene.add(mesh)
      decalMeshes.set(d, mesh)
    }
  }
  for (const [p, sprite] of puffSprites)
    if (!impactDecals.puffs.includes(p)) {
      scene.remove(sprite)
      ;(sprite.material as THREE.Material).dispose()
      puffSprites.delete(p)
    }
  for (const p of impactDecals.puffs) {
    let sprite = puffSprites.get(p)
    if (!sprite) {
      // [U] look: small gray dust sprite.
      sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ color: 0x999999, transparent: true, depthWrite: false }),
      )
      sprite.scale.set(6, 6, 1)
      scene.add(sprite)
      puffSprites.set(p, sprite)
    }
    sprite.position.set(p.at[0], p.at[1], p.at[2])
    ;(sprite.material as THREE.SpriteMaterial).opacity = puffAlpha(now - p.bornMs)
  }

  // camera
  ownLegs.visible = !!(me?.alive && predSt.predInit)
  if (ownLegs.visible && me) {
    ownLegs.position.set(
      predSt.pred.pos[0] as number,
      predSt.pred.pos[1] as number,
      predSt.pred.pos[2] as number,
    )
    ownLegs.rotation.z = (yaw * Math.PI) / 180
    for (const l of ownLegs.children)
      ((l as THREE.Mesh).material as THREE.MeshLambertMaterial).color.setHex(
        lookFor(me.team, me.appearance).legs,
      )
  }
  if (me?.alive && predSt.predInit) {
    const eye = eyeHeight(predSt.pred)
    // Row 1.59: view bob, render-only; aim and the sim never see it.
    bob = viewBob(
      bobState,
      dt,
      Math.hypot(predSt.pred.vel[0], predSt.pred.vel[1]),
      predSt.pred.onGround,
    )
    camera.position.set(predSt.pred.pos[0], predSt.pred.pos[1], predSt.pred.pos[2] + eye + bob)
    // The camera kicks by the sim's punch and recovers as it decays. Input angles (yaw/pitch,
    // sent in commands) are untouched: the server already applies the punch to the fire direction.
    viewPunch = updateViewCamera(camera, me, yaw, pitch, (now - lastSnapAt) / 1000, predSt.pred.vel)
    camera.fov = cameraZoomFovDeg(weapon(me.weapon).scope, me.scoped)
    camera.updateProjectionMatrix()
  } else if (me) {
    viewPunch = { pitch: 0, yaw: 0, roll: 0 }
    camera.fov = cameraFovDeg(DEFAULT_FOV)
    camera.updateProjectionMatrix()
    if (!deadAt) {
      deadAt = now
      deathPos = [...predSt.pred.pos] as [number, number, number]
    }
    const si = input.sample()
    const attack2 = attack2Held || obsAttack2
    obsAttack2 = false
    const dv = updateDeadView(observer, observerOn, {
      nowMs: now,
      dtSec: dt,
      deadAtMs: deadAt,
      deathPos,
      input: deadObserverInput(si, attack2, yaw, pitch),
      attackerId: deathAttacker,
      players: lastSnap.players.map((p) => ({
        id: p.id,
        alive: p.alive,
        team: p.team,
        pos: p.pos as [number, number, number],
      })),
      myId,
      targetPose: (id) => {
        const ip = interpolated(id, renderT)
        return ip
          ? {
              pos: ip.pos as [number, number, number],
              yaw: ip.yaw,
              pitch: ip.s.pitch,
              ducked: ip.s.ducked,
            }
          : null
      },
    })
    observerOn = dv.on
    camera.position.set(dv.view.pos[0], dv.view.pos[1], dv.view.pos[2])
    camera.lookAt(
      dv.view.pos[0] + dv.view.dir[0],
      dv.view.pos[1] + dv.view.dir[1],
      dv.view.pos[2] + dv.view.dir[2],
    )
  }
  if (me?.alive) {
    deadAt = 0
    deathAttacker = null
    observerOn = false
    obsAttack2 = false
  }
  // Held weapon and silencer state straight from the snapshot; hidden when dead or scoped.
  viewModel.update(me?.alive && predSt.predInit ? me : undefined)
  viewMotion.onSnapshot(me?.alive && predSt.predInit ? me : undefined, now)
  viewModel.animate(
    performance.now(),
    me?.alive && predSt.predInit ? bob : 0,
    viewMotion.offset(now),
  )
  fireFeedback.onGunState(me?.alive ? me : undefined)
  // Fire-mode center print (reference: HUD_PRINTCENTER on the Glock's attack2): the snapshot's
  // burst edge is the only signal, the sim emits no event.
  const curMode: ModeView | undefined = me?.alive
    ? { weapon: me.weapon, burst: me.burst }
    : undefined
  if (curMode) {
    const print = modePrint(prevMode, curMode)
    if (print) {
      modePrintText = print
      modePrintUntil = now + MODE_PRINT_MS
    }
  }
  prevMode = curMode
  // Capture the frame-boundary input AFTER the dead-view sample above (line ~1058): while dead the
  // observer controls own the live sampler's latches, exactly as before this change.
  input.captureFrame(frameInput)
  applyCamOverride()
  targetImpact.update(
    now,
    camera,
    (id, group) => {
      const a = avatars.get(id)
      const victim = lastSnap?.players.find((p) => p.id === id)
      if (!me?.alive || !victim?.alive || victim.team === me.team || !a?.g.visible) return undefined
      if (group === 'head') return { mesh: a.head }
      if (group === 'legs' && a.legs[0]) return { mesh: a.legs[0] }
      return { mesh: a.body, localZ: group === 'stomach' ? -8 : undefined }
    },
    (from, to) => {
      const hull = MAP.bsp.hulls[0]
      return !!hull && MAP.bsp.trace(hull, from.toArray(), to.toArray()).fraction === 1
    },
  )
  const submitStart = perfMeter ? performance.now() : 0
  draw()
  const submitTime = perfMeter ? performance.now() - submitStart : 0
  hud(me, renderT)
  const engaged =
    me?.alive === true &&
    !lastSnap.waiting &&
    lastSnap.tick >= lastSnap.freezeUntil &&
    !document.hidden &&
    document.pointerLockElement === renderer.domElement
  perfMeter?.record(now, engaged, simTime, submitTime)
  adaptive?.record(now, engaged)
}

// Playtest seam (`__duz.camAt`): pins the camera at a world point for same-camera screenshot diffs and
// culling checks. Null (default) leaves the normal first-person camera untouched.
let camOverride: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null
function applyCamOverride() {
  const o = camOverride
  if (!o) return
  const y = (o.yaw * Math.PI) / 180
  const p = (o.pitch * Math.PI) / 180
  camera.position.set(o.x, o.y, o.z)
  camera.lookAt(o.x + Math.cos(y) * Math.cos(p), o.y + Math.sin(y) * Math.cos(p), o.z + Math.sin(p))
  camera.updateMatrixWorld(true)
  // World-only: the moving parts (avatars, pickups, dropped weapons) would differ run to run.
  for (const a of avatars.values()) a.g.visible = false
  for (const m of pickupMeshes) m.visible = false
  for (const m of boxMeshes.values()) m.visible = false
}

let prevMode: ModeView | undefined
let modePrintText = ''
let modePrintUntil = 0

const scopeTrack = newScopeTrack()
const radarTracker = new RadarTracker()
const radarCanvas = $('radar') as HTMLCanvasElement
const radarCtx = radarCanvas.getContext('2d')
const ARM_W = 1 // crosshair arm thickness px (the source fills 1 px wide, ammo.cpp:1716-1729)
// Legacy dynamic crosshair state [R cs16-client] and the client-side g_iShotsFired counter:
// incremented by the FireFeedback viewFire sink (the predicted fire event), wrapped > 600 -> 1
// after each redraw (ammo.cpp:1685), never reset on weapon switch.
const xhair = newXhairState()
let xhairShots = 0
const crossArms = Array.from($('cross').children) as HTMLElement[]
function setArm(el: HTMLElement | undefined, l: number, t: number, w: number, h: number) {
  if (!el) return
  el.style.left = `${l}px`
  el.style.top = `${t}px`
  el.style.width = `${w}px`
  el.style.height = `${h}px`
}
function hud(me: PlayerSnap | undefined, renderTick: number) {
  if (!me || !lastSnap) return
  // Dead: no HP/ammo readout while spectating.
  $('hp').textContent = me.alive ? `HP ${me.health}  AP ${Math.floor(me.armor)}` : ''
  $('ammo').textContent = me.alive ? ammoText(me) : ''
  drawWsel(me)
  // Row 1.92: teammate radar, living players only; dead and spectating players see none.
  radarCanvas.style.display = radarVisible(me) ? 'block' : 'none'
  if (radarVisible(me) && radarCtx)
    drawRadar(
      radarCtx,
      radarTracker.markers(
        {
          id: myId,
          team: me.team,
          alive: me.alive,
          pos: predSt.pred.pos as [number, number, number],
        },
        yaw,
        lastSnap.players,
      ),
    )
  // One pure decision for both overlays (overlay-decision.ts): the sims lane's headless
  // detector and this render path share it, so they can never drift.
  const overlay = decideOverlay(me)
  const sl = overlay.scopedLevel
  $('scope').style.display = overlay.scopeOverlayVisible ? 'block' : 'none'
  // Scope in/out sound only for the player's own zoom toggle; forced unscopes and death stay silent.
  for (const s of scopeTrackUpdate(scopeTrack, sl, performance.now())) sfx.play(s, 1)
  const showCross = overlay.crosshairVisible
  $('cross').style.display = showCross ? 'block' : 'none'
  if (showCross) {
    const xh = xhairStep(
      xhair,
      me.weapon,
      {
        ducked: me.ducked,
        onGround: me.onGround,
        // g_flPlayerSpeed = pev->velocity.Length(): the 3D length, z included.
        speed: Math.hypot(predSt.pred.vel[0], predSt.pred.vel[1], predSt.pred.vel[2]),
        silenced: me.silenced,
        burst: me.burst,
        shots: xhairShots,
      },
      view.width,
    )
    if (xhairShots > 600) xhairShots = 1 // the source wraps the counter at the redraw (ammo.cpp:1685)
    if (xh) {
      const gap = xh.gapPx
      const len = xh.lenPx
      for (const a of crossArms) {
        if (a) a.style.opacity = xh.alpha.toFixed(2)
      }
      setArm(crossArms[0], -gap - len, -ARM_W / 2, len, ARM_W)
      setArm(crossArms[1], gap, -ARM_W / 2, len, ARM_W)
      setArm(crossArms[2], -ARM_W / 2, -gap - len, ARM_W, len)
      setArm(crossArms[3], -ARM_W / 2, gap, ARM_W, len)
    }
  }
  // Row 1.138: the name under the crosshair (mp_playerid 0: teammates and enemies); hidden when scoped or dead.
  const aimName = $('aimname')
  const aimed =
    me.alive && !sl
      ? aimTracker.update(performance.now(), {
          // Server ray origin: predicted position + eye height, no view bob.
          eye: [
            predSt.pred.pos[0] as number,
            predSt.pred.pos[1] as number,
            (predSt.pred.pos[2] as number) + eyeHeight(predSt.pred),
          ],
          dir: (() => {
            const d = camera.getWorldDirection(new THREE.Vector3())
            return [d.x, d.y, d.z]
          })(),
          myId,
          myTeam: me.team,
          players: lastSnap.players.map((p) => {
            const ip = interpolated(p.id, renderTick, p.id !== myId ? 'remote' : 'unchanged')
            return {
              id: p.id,
              name: p.name,
              team: p.team,
              alive: p.alive,
              ducked: p.ducked,
              health: p.health,
              pos: (ip?.pos ?? p.pos) as [number, number, number],
            }
          }),
          worldDist: (from, dir) => {
            const far = 8192
            const hull = MAP.bsp.hulls[0]
            if (!hull) return far
            const tr = MAP.bsp.trace(hull, from, [
              from[0] + dir[0] * far,
              from[1] + dir[1] * far,
              from[2] + dir[2] * far,
            ])
            return tr.fraction * far
          },
        })
      : null
  // Source text: "Friend: name" then "Health: N%" for a teammate, "Enemy: name" otherwise ([U] wording).
  aimName.textContent = aimed
    ? `${aimed.mate ? 'Friend' : 'Enemy'}: ${aimed.name}${aimed.health !== undefined ? `\nHealth: ${aimed.health}%` : ''}`
    : ''
  aimName.style.color = aimed?.mate ? '#7fd0ff' : '#ff8a7f'
  aimName.style.display = aimed ? 'block' : 'none'
  $('dead').style.display = me.alive ? 'none' : 'block'
  $('dead').textContent = 'You are dead. Spectating until the next round.'
  const left =
    Math.min(
      ROUND_TIME_SECONDS * 100, // shows the full time during freeze [R]; 0:00 is a floor, expiry ends nothing
      Math.max(
        0,
        lastSnap.freezeUntil +
          ROUND_TIME_SECONDS * 100 -
          (lastSnap.tick + ((performance.now() - lastSnapAt) / 1000) * 100),
      ),
    ) / 100
  const clock = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`
  $('top').innerHTML =
    `Room <b>${code}</b> &middot; <span style="color:#f86">RED</span> ${lastSnap.score.T} : ${lastSnap.score.CT} <span style="color:#6af">BLUE</span> &middot; ${clock}${host ? ' &middot; host' : ''}`
  const t = performance.now()
  while (feed.length && (feed[0] as (typeof feed)[number]).die < t) feed.shift()
  // Slice 7: your own kill's entry highlights briefly (the kill-confirmation).
  $('feed').innerHTML = feed
    .map((f) => `<div${killConfirmActive(f, t) ? ' class="kc"' : ''}>${f.text}</div>`)
    .join('')
  if ($('score').style.display === 'block') {
    const rows = (team: 'T' | 'CT') =>
      scoreRowsHtml(lastSnap?.players.filter((p) => p.team === team) ?? [], myId)
    $('score').innerHTML =
      `<table width="100%"><tr><th align=left style="color:#f86">RED</th><th>K</th><th>D</th></tr>${rows('T')}<tr><th align=left style="color:#6af">BLUE</th><th>K</th><th>D</th></tr>${rows('CT')}</table>`
  }
  _myHealthPrev = me.health
}

// ---------- lobby ----------
function start() {
  targetImpact.reset()
  playing = true
  snaps = []
  for (const a of avatars.values()) a.stride.reset()
  tickClock.reset()
  predSt.predInit = false
  $('lobby').style.display = 'none'
  $('hud').style.display = 'block'
  const q = new URLSearchParams(location.search)
  if (host) {
    const b = botsFromQuery(q)
    $<HTMLSelectElement>('teammax').innerHTML = maxOptions(b.max)
    $<HTMLInputElement>('fillbots').checked = b.fill
    $<HTMLSelectElement>('botlevel').innerHTML = levelOptions(b.difficulty)
    syncAutobal() // with the fill off the checkbox starts disabled
    net?.send(b)
  }
  // No lock here: the team overlay opens next and needs a free mouse; Join Red/Blue takes the lock.
  $('tcode').textContent = code
  $('hostrow').style.display = host ? 'block' : 'none'
}

let teamMenuOpen = false
$('joinT').onclick = () => {
  net?.send({ t: 'team', team: 'T' })
  teamMenuOpen = false
  acquireLock()
}
$('joinCT').onclick = () => {
  net?.send({ t: 'team', team: 'CT' })
  teamMenuOpen = false
  acquireLock()
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === renderer.domElement) teamMenuOpen = false
})
const sendBots = () =>
  net?.send(
    botsMsg(
      $<HTMLSelectElement>('teammax').value,
      $<HTMLInputElement>('fillbots').checked,
      $<HTMLSelectElement>('botlevel').value,
      $<HTMLInputElement>('autobal').checked,
    ),
  )
let autobalChoice = true // the user's own pick, restored when the fill comes back on [R default on]
const syncAutobal = () => {
  const filling = $<HTMLInputElement>('fillbots').checked
  $<HTMLSelectElement>('botlevel').disabled = !filling
  const box = $<HTMLInputElement>('autobal')
  box.disabled = !filling
  box.checked = autobalForFill(filling, autobalChoice)
}
for (const id of ['teammax', 'botlevel'])
  $<HTMLSelectElement>(id).onchange = () => {
    syncAutobal()
    sendBots()
  }
$<HTMLInputElement>('fillbots').onchange = () => {
  syncAutobal()
  sendBots()
}
$<HTMLInputElement>('autobal').onchange = () => {
  autobalChoice = $<HTMLInputElement>('autobal').checked
  sendBots()
}

/** Pregame overlay: team picking while waiting for both teams, switching during freeze. */
function updateTeamsOverlay(now: number) {
  const meNow = lastSnap?.players.find((p) => p.id === myId)
  const show = playing && !!lastSnap && (lastSnap.waiting || !meNow || teamMenuOpen)
  $('teams').style.display = show ? 'flex' : 'none'
  if (!show || !lastSnap) return
  const snap = lastSnap
  const names = (t: string) =>
    snap.players
      .filter((p) => p.team === t)
      .map((p) => p.name)
      .join('<br>')
  $('listT').innerHTML = names('T')
  $('listCT').innerHTML = names('CT')
  $('tstatus').textContent = snap.waiting
    ? 'Waiting for both teams to have at least one player...'
    : ''
}
const nameVal = () =>
  (
    $<HTMLInputElement>('name').value.trim() || `Player${Math.floor(Math.random() * 900 + 100)}`
  ).slice(0, 16)
async function go(kind: 'create' | 'join') {
  $('msg').textContent = ''
  scopeTrackReset(scopeTrack)
  try {
    net = await connectWs()
    net.onmsg = onMsg
    if (kind === 'create') net.send({ t: 'create', name: nameVal() })
    if (kind === 'join') {
      const c = $<HTMLInputElement>('code').value.trim().toUpperCase()
      net.send({ t: 'join', code: c, name: nameVal() })
    }
  } catch (e) {
    $('msg').textContent = (e as Error).message
  }
}
$('create').onclick = () => go('create')
$('join').onclick = () => go('join')
$('code').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.repeat) go('join')
}
$('name').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.repeat) go('create')
}
setInterval(() => net?.send({ t: 'ping', c: Date.now() }), 2000)
frame()
