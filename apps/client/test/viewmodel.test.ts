import { describe, expect, it } from 'vitest'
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
