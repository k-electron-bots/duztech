import { it } from 'vitest'
import { best } from './probe'
it('probe', () => {
  const r = best(0, 50, 1)
  console.log(`PROBE pre1 ${r.gait}\n  ` + Object.entries(r.res).map(([k,v])=>k+': '+v).join('\n  '))
})
