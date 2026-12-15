import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { TargetImpact } from '../src/target-impact'

const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')

describe('opponent hit cue at room boundaries', () => {
  it('clears before handing off to the lobby and when starting another room', () => {
    const disconnect = source.slice(
      source.indexOf("if (playing && m.message === 'Disconnected')"),
      source.indexOf("} else if (m.t === 'snap')"),
    )
    const roomStart = source.slice(
      source.indexOf('function start()'),
      source.indexOf('let teamMenuOpen'),
    )
    expect(disconnect).toMatch(
      /m\.message === 'Disconnected'\) \{[\s\S]*?targetImpact\.reset\(\)[\s\S]*?playing = false/,
    )
    expect(roomStart).toMatch(/function start\(\) \{\s*targetImpact\.reset\(\)\s*playing = true/)
  })

  it('hides a visible impact immediately and does not revive it for a reused player ID', () => {
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(0, 0, 20)
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10))
    const cue = new TargetImpact(scene)
    const advance = (ms: number) =>
      cue.update(
        ms,
        camera,
        () => ({ mesh }),
        () => true,
      )
    cue.onHit(2, 'chest', 100)
    advance(120)
    expect(scene.children.some((child) => child.visible)).toBe(true)

    cue.reset()
    expect(scene.children.some((child) => child.visible)).toBe(false)
    advance(130)
    expect(scene.children.some((child) => child.visible)).toBe(false)
    cue.onHit(2, 'chest', 140)
    advance(150)
    expect(scene.children.some((child) => child.visible)).toBe(true)
  })
})
