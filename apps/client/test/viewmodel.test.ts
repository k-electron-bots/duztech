import { describe, expect, it } from 'vitest'
import { MUZZLE_FLASH_MS } from '../src/shot-fx'
import { ViewModel } from '../src/viewmodel'
import { type ViewSource, viewState } from '../src/viewmodel-spec'

const me = (over: Partial<ViewSource> = {}): ViewSource => ({
  alive: true,
  weapon: 'usp',
  silenced: false,
  scoped: 0,
  ...over,
})

describe('viewState', () => {
  it('shows the held weapon and silencer state of a living, unscoped player', () => {
    expect(viewState(me({ weapon: 'm4a1', silenced: true }))).toEqual({
      weapon: 'm4a1',
      silenced: true,
      visible: true,
    })
  })
  it('hides when scoped (either zoom level), when dead, and when there is no player', () => {
    expect(viewState(me({ scoped: 1 })).visible).toBe(false)
    expect(viewState(me({ scoped: 2 })).visible).toBe(false)
    expect(viewState(me({ alive: false })).visible).toBe(false)
    expect(viewState(undefined).visible).toBe(false)
  })
})

describe('ViewModel wiring', () => {
  it('update() swaps the shape with the weapon and carries the silencer flag', () => {
    const v = new ViewModel()
    v.update(me({ weapon: 'awp' }))
    expect([v.kind, v.silenced, v.visible]).toEqual(['awp', false, true])
    v.update(me({ weapon: 'm4a1', silenced: true }))
    expect([v.kind, v.silenced, v.visible]).toEqual(['m4a1', true, true])
    v.update(me({ weapon: 'knife' }))
    expect(v.kind).toBe('knife')
  })
  it('update() hides while scoped, dead or without a player', () => {
    const v = new ViewModel()
    for (const m of [me({ scoped: 1 }), me({ alive: false }), undefined]) {
      v.update(me())
      expect(v.visible).toBe(true)
      v.update(m)
      expect(v.visible).toBe(false)
    }
  })
  it('only the shown variant is visible, and silenced is a separate variant', () => {
    const v = new ViewModel()
    v.update(me({ weapon: 'usp', silenced: false }))
    v.update(me({ weapon: 'usp', silenced: true }))
    const shown = (v.scene.children[0] as { children: { visible: boolean }[] }).children.filter(
      (c) => c.visible,
    )
    expect(shown).toHaveLength(1)
  })
  it('render() clears depth before drawing, and draws nothing when hidden', () => {
    const calls: string[] = []
    const r = { clearDepth: () => calls.push('clearDepth'), render: () => calls.push('render') }
    const v = new ViewModel()
    v.update(me())
    v.render(r)
    expect(calls).toEqual(['clearDepth', 'render'])
    calls.length = 0
    v.update(me({ scoped: 1 }))
    v.render(r)
    expect(calls).toEqual([])
  })
})

describe('muzzle flash follows the viewmodel (#53)', () => {
  it('hides with the viewmodel when scoped or dead, and shows only for the flash window', () => {
    const v = new ViewModel()
    v.update(me({ weapon: 'm4a1' }))
    v.fire('m4a1', false, 1000)
    v.animate(1010)
    expect(v.flashVisible).toBe(true)
    v.render({ clearDepth: () => {}, render: () => {} })
    v.animate(1000 + MUZZLE_FLASH_MS)
    expect(v.flashVisible).toBe(false)
    v.fire('m4a1', false, 2000)
    v.update(me({ weapon: 'm4a1', scoped: 1 }))
    v.animate(2010)
    expect(v.flashVisible).toBe(false)
    v.update(me({ weapon: 'm4a1', alive: false }))
    expect(v.flashVisible).toBe(false)
  })
  it('draws an eligible flash once after a missed short window', () => {
    const v = new ViewModel()
    const frames: boolean[] = []
    const renderer = { clearDepth: () => {}, render: () => frames.push(v.flashVisible) }
    v.update(me({ weapon: 'glock18' }))
    v.fire('glock18', false, 1000)
    v.animate(1140)
    v.render(renderer)
    v.animate(1160)
    v.render(renderer)
    expect(frames).toEqual([true, false])
  })

  it('does not replay an undrawn flash after scope, death, weapon switch or a long gap', () => {
    for (const next of [me({ scoped: 1 }), me({ alive: false }), me({ weapon: 'awp' })]) {
      const v = new ViewModel()
      v.update(me())
      v.fire('usp', false, 1000)
      v.update(next)
      v.animate(1010)
      expect(v.flashVisible).toBe(false)
      v.update(me())
      v.animate(1050)
      expect(v.flashVisible).toBe(false)
    }
    const v = new ViewModel()
    v.update(me())
    v.fire('usp', false, 1000)
    v.animate(1200)
    expect(v.flashVisible).toBe(false)
  })

  it('a silenced gun never shows a flash', () => {
    const v = new ViewModel()
    v.update(me({ weapon: 'm4a1', silenced: true }))
    v.fire('m4a1', true, 1000)
    v.animate(1010)
    expect(v.flashVisible).toBe(false)
  })
})
