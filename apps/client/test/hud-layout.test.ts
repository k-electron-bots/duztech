import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Top-left HUD stack (spec 007): the stats line sits above the radar, never under it.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const rule = (id: string): string => {
  const m = html.match(new RegExp(`#${id}\\{([^}]*)\\}`))
  if (!m) throw new Error(`no #${id} rule`)
  return m[1] as string
}
const px = (id: string, prop: string): number => {
  const m = rule(id).match(new RegExp(`(?:^|;)${prop}:(-?\\d+)px`))
  if (!m) throw new Error(`#${id} has no ${prop} in px`)
  return Number(m[1])
}

describe('top-left HUD stack', () => {
  it('stats text is above the radar and does not overlap it', () => {
    const statsBottom = px('top', 'top') + px('top', 'line-height')
    expect(px('top', 'top')).toBeLessThan(px('radar', 'top'))
    expect(statsBottom).toBeLessThanOrEqual(px('radar', 'top'))
  })
  it('stats and radar share the top-left column', () => {
    expect(px('top', 'left')).toBeLessThanOrEqual(px('radar', 'left') + 8)
  })
  it('the stats line stays on one line so it cannot grow into the radar', () => {
    expect(rule('top')).toContain('white-space:nowrap')
  })
})
