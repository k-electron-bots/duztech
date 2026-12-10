import { describe, expect, it } from 'vitest'
import { DT } from '../src/constants'
import { type Body, liveBoxes } from '../src/damage'
import { Game } from '../src/game'
import { loadArena } from '../src/maps/arena'

// The aim-frame phase wired into the game loop and the victim hit boxes (PostThink StudioFrameAdvance; liveBoxes).
function mk() {
  const g = new Game(loadArena(), 5)
  g.awaitingStart = false
  const p = g.addPlayer(1, 'a', 'CT')
  for (let i = 0; i < 5; i++) g.step()
  return { g, p }
}
const bodyOf = (g: Game) =>
  (g as unknown as { bodies(t: number): Body[] }).bodies(g.tick)[0] as Body

describe('aim-frame phase in the game loop', () => {
  it('a static weapon keeps frame 0; switching to the knife starts at frame 0 plus one dt of 102.4/s', () => {
    const { g, p } = mk()
    p.slot = 2
    for (let i = 0; i < 10; i++) g.step()
    expect(p.aimFrame.frame).toBe(0)
    p.slot = 3
    g.step()
    expect(p.aimFrame.frame).toBeCloseTo(DT * 102.4, 9)
    for (let i = 0; i < 9; i++) g.step()
    expect(p.aimFrame.frame).toBeCloseTo(10 * DT * 102.4, 6)
    expect(bodyOf(g).aimFrame).toBeCloseTo(10 * DT * 102.4, 6)
  })
  it('the knife frame wraps at 256 (2.5 s) and resets when the aim class changes', () => {
    const { g, p } = mk()
    p.slot = 3
    for (let i = 0; i < 300; i++) g.step()
    expect(p.aimFrame.frame).toBeCloseTo(300 * DT * 102.4 - 256, 5)
    p.slot = 2
    g.step()
    expect(p.aimFrame.frame).toBe(0)
    p.slot = 3
    g.step()
    expect(p.aimFrame.frame).toBeCloseTo(DT * 102.4, 9)
  })
  it('a respawn resets the phase (spawn builds a fresh state)', () => {
    const { g, p } = mk()
    p.slot = 3
    for (let i = 0; i < 100; i++) g.step()
    expect(p.aimFrame.frame).toBeGreaterThan(50)
    g.spawn(p)
    expect(p.aimFrame.frame).toBe(0)
    expect(p.aimFrame.seq).toBeNull()
    expect(p.aimFrame.animtime).toBe(0)
  })
})

describe('liveBoxes for animated aim classes', () => {
  const base = (pose: Body['pose'], aimFrame: number, ducked = false): Body => ({
    id: 1,
    pos: [0, 0, 0],
    ducked,
    pose,
    aimFrame,
    gait: { b0: 181, b1: 127, yaw: 0, anglesX: 0, seq: 1 },
    health: 100,
    armor: 0,
    helmet: false,
    alive: true,
  })
  const armZ = (b: Body) =>
    (liveBoxes(b) ?? []).filter((x) => x.group === 4 || x.group === 5).map((x) => x.t.join(','))
  it('knife and dualpistols run the live path (a standing body); ducked knife serves the static crouch grid, ducked dualpistols (no crouch dump) does not', () => {
    expect(liveBoxes(base('knife', 0))).not.toBeNull()
    expect(liveBoxes(base('dualpistols', 0))).not.toBeNull()
    expect(liveBoxes(base('knife', 0, true))).not.toBeNull()
    expect(armZ(base('knife', 20, true))).toEqual(armZ(base('knife', 150, true))) // crouch_aim_knife is 2-frame static
    expect(liveBoxes(base('dualpistols', 0, true))).toBeNull()
    expect(liveBoxes(base('ak47', 0))).toBeNull()
  })
  it('the arm boxes follow pev->frame', () => {
    expect(armZ(base('knife', 20))).not.toEqual(armZ(base('knife', 150)))
    expect(armZ(base('dualpistols', 20))).not.toEqual(armZ(base('dualpistols', 150)))
    expect(armZ(base('knife', 128))).toEqual(armZ(base('knife', 128)))
  })
})
