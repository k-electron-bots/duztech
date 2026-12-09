import { describe, expect, it } from 'vitest'
import { duelEnv, replayCell } from './support/diffloop'
import { type Csv, compare } from './support/divergence'
import {
  isPoseDependent,
  isQuarantined,
  ledgerLine,
  POSE_DEPENDENT,
  POSE_UNINJECTED_TAG,
  RESYNC_MATCH_TAG,
  RESYNC_MAX,
  type ResyncEvent,
} from './support/resync'

// Resync tool (docs/temperature-streams-spec.md section 4): at the first row where an injectable quantity
// leaves its bar, the replay injects the reference row's state into the sim and continues. Test tool, off by
// default; every resync is a ledger line (tick, quantity, value pair) for parity; N = 5 resyncs quarantines
// the match. f10-s0-r1 is a committed divergence-suite cell (manifest p1-glock-v2, r1 replayed) and passes NO_DIVERGENCE, so these tests corrupt the PARSED rig copy
// (never the fixture file) to manufacture first divergences with known rows and value pairs. The quiet
// window is rows 0-99: the shooter fires from row 100 and both healths are flat at 100 before it.
const D = 'duel/p1-glock-v2/'
const STEM = 'f10-s0-r1'
const MSEC = 10

const shift =
  (col: string, lo: number, hi: number, by: number) =>
  (rig: [{ header: string[]; rows: number[][] }, { header: string[]; rows: number[][] }]) => {
    const j = rig[0].header.indexOf(col)
    for (let k = lo; k <= hi; k++) (rig[0].rows[k] as number[])[j] += by
  }

describe('resync tool (spec section 4)', () => {
  it('off by default / clean replay: no resyncs, outs byte-identical to the unarmed replay', () => {
    const events: ResyncEvent[] = []
    const armed = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, { events })
    const plain = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv())
    expect(events).toEqual([])
    expect(armed.sim.out[0].rows).toEqual(plain.sim.out[0].rows)
    expect(armed.sim.out[1].rows).toEqual(plain.sim.out[1].rows)
  })

  it('position divergence: injects at the divergence rows, ledger pairs, then matches the rig again', () => {
    const events: ResyncEvent[] = []
    // Shift the rig's ent1 ox by +5 over rows 20..69 (bar is 0.5 u). Expected: resync at row 20 (sim true,
    // rig shifted), the sim then tracks the shifted rig, and a second resync at row 70 when the rig returns
    // to the true trajectory (sim shifted, rig true).
    const cell = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, {
      events,
      mutate: shift('ox', 20, 69, 5),
    })
    expect(events.length).toBe(2)
    const [e1, e2] = events as [ResyncEvent, ResyncEvent]
    expect([e1.ent, e1.row, e1.col]).toEqual([1, 20, 'ox'])
    expect(e1.rig - e1.sim).toBe(5)
    expect([e2.ent, e2.row, e2.col]).toEqual([1, 70, 'ox'])
    expect(e2.sim - e2.rig).toBe(5)
    // The resyncd rows themselves keep their pre-injection print (the injection fixes the NEXT row on), so
    // the full compare opens at row 20 on ox; between and after the two resyncs the sim matches the rig.
    const report = compare(cell.rig[0], cell.sim.out[0], { scenario: 'resync ox' })
    expect(report.status).toBe('DIVERGES')
    expect([report.first?.row, report.first?.quantity]).toEqual([20, 'ox'])
    const slice = (c: Csv, lo: number, hi?: number): Csv => ({
      header: c.header,
      rows: c.rows.slice(lo, hi),
    })
    expect(
      compare(slice(cell.rig[0], 21, 70), slice(cell.sim.out[0], 21, 70), { scenario: 'mid' })
        .status,
    ).toBe('NO_DIVERGENCE')
    expect(
      compare(slice(cell.rig[0], 71), slice(cell.sim.out[0], 71), { scenario: 'tail' }).status,
    ).toBe('NO_DIVERGENCE')
  })

  // The nextattack [D] can mask a divergence in exactly one case: a deploy deadline and a reload deadline
  // that GENUINELY differ at the divergence tick print one max() value, the injection sets both countdowns
  // to that value, and the masked shorter one fires late or never without leaving the bar (judge 12-08,
  // condition 4: named, accepted as disclosed).
  it('non-injectable column (acc): a divergence there does not resync', () => {
    const events: ResyncEvent[] = []
    const cell = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, {
      events,
      mutate: (rig) => {
        const j = rig[0].header.indexOf('acc')
        ;(rig[0].rows[20] as number[])[j] += 0.5
      },
    })
    expect(events).toEqual([])
    const report = compare(cell.rig[0], cell.sim.out[0], { scenario: 'resync acc' })
    expect(report.status).toBe('DIVERGES')
  })

  it('bad bar: resyncs cap at N = 5 and the caller quarantines the match', () => {
    const events: ResyncEvent[] = []
    // Eight isolated single-row ox spikes, rows 10, 20, ..., 80. Each spike costs two resyncs (inject the
    // shifted row, then inject the true row after), so the cap lands mid-way: events stop at 5 and the
    // post-cap divergence is left standing.
    const cell = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, {
      events,
      mutate: (rig) => {
        const j = rig[0].header.indexOf('ox')
        for (const k of [10, 20, 30, 40, 50, 60, 70, 80]) (rig[0].rows[k] as number[])[j] += 5
      },
    })
    expect(events.length).toBe(RESYNC_MAX)
    expect(cell.resyncSpec?.overflow).toBe(true)
    expect(isQuarantined(events, cell.resyncSpec?.overflow)).toBe(true)
    const report = compare(cell.rig[0], cell.sim.out[0], { scenario: 'resync quarantine' })
    expect(report.status).toBe('DIVERGES')
  })

  it('spec 4: exactly 5 resyncs with no further divergence is NOT quarantined', () => {
    const events: ResyncEvent[] = []
    // Two finite ent1 ox ranges in the quiet window (2 events each: inject the shifted row, inject the true
    // row after) plus one ent1 ox tail range over the idle end of the file (last shot row 2543, last
    // movement row 2119, so rows 2600+ carry no shots and no cascade) = 1 event. Total exactly 5.
    const cell = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, {
      events,
      mutate: (rig) => {
        shift('ox', 20, 39, 5)(rig)
        shift('ox', 50, 69, 5)(rig)
        shift('ox', 2600, rig[0].rows.length - 1, 5)(rig)
      },
    })
    expect(events.map((e) => e.row)).toEqual([20, 40, 50, 70, 2600])
    expect(cell.resyncSpec?.overflow).toBeFalsy()
    expect(isQuarantined(events, cell.resyncSpec?.overflow)).toBe(false)
  })

  it('spec 4: a 6th divergence sets overflow and quarantines; the first-divergence list is preserved', () => {
    const events: ResyncEvent[] = []
    // The exactly-5 shape, with the tail replaced by a single-row ent1 ox spike at row 80: the spike is the
    // 5th event, the row after it is the 6th divergence - no injection, overflow = true, quarantined. The
    // five recorded events are the quarantined match's first-divergence list.
    const cell = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, {
      events,
      mutate: (rig) => {
        shift('ox', 20, 39, 5)(rig)
        shift('ox', 50, 69, 5)(rig)
        shift('ox', 80, 80, 5)(rig)
      },
    })
    expect(events.map((e) => [e.row, e.col])).toEqual([
      [20, 'ox'],
      [40, 'ox'],
      [50, 'ox'],
      [70, 'ox'],
      [80, 'ox'],
    ])
    expect(cell.resyncSpec?.overflow).toBe(true)
    expect(isQuarantined(events, cell.resyncSpec?.overflow)).toBe(true)
  })

  it('punch injection: sign (punchx = -punchPitch)', () => {
    const events: ResyncEvent[] = []
    // Single-row ent1 punchx spike (+2 deg at row 20, bar 0.01): inject at 20 stores punchPitch = -punchx,
    // the decayed remainder diverges at 21 and is re-injected to the rig's true value. The SIGN assertion:
    // at row 21 the sim's print must stay on the positive side of the rig (sim > rig); a sign slip in the
    // injection (punchPitch = +punchx) flips it negative and fails here.
    const cell = replayCell('p1-glock-v2', D, STEM, MSEC, duelEnv(), undefined, {
      events,
      mutate: shift('punchx', 20, 20, 2),
    })
    expect(events.map((e) => [e.row, e.col])).toEqual([
      [20, 'punchx'],
      [21, 'punchx'],
    ])
    const [e1, e2] = events as [ResyncEvent, ResyncEvent]
    expect([e1.sim + 0, e1.rig]).toEqual([0, 2]) // +0: the sim print is -punchPitch, which is -0 at rest
    expect(e2.sim).toBeGreaterThan(e2.rig)
    const slice = (c: Csv, lo: number, hi?: number): Csv => ({
      header: c.header,
      rows: c.rows.slice(lo, hi),
    })
    expect(
      compare(slice(cell.rig[0], 22), slice(cell.sim.out[0], 22), { scenario: 'tail' }).status,
    ).toBe('NO_DIVERGENCE')
  })

  it('ledger line: tick, quantity, value pair, constant injection tag (judge 12-08 condition 1)', () => {
    const e: ResyncEvent = {
      ent: 1,
      row: 20,
      tick: 421,
      col: 'ox',
      sim: -1964.0238,
      rig: -1959.0238,
    }
    expect(ledgerLine('duel f10-s0-r1', e)).toBe(
      'RESYNC duel f10-s0-r1 ent=1 row=20 tick=421 col=ox sim=-1964.0238 rig=-1959.0238 injection=out.csv-only pose=not-injected',
    )
  })

  it('judge 12-08 tags: a resynced match is never a pass; pose-dependent quantities are tagged', () => {
    expect(RESYNC_MATCH_TAG).toContain('never a pass')
    expect(POSE_UNINJECTED_TAG).toBe('pose-uninjected, cause unknown')
    for (const q of ['hitgroup', 'flinch', 'aimframe', 'gaitbox'])
      expect(isPoseDependent(q)).toBe(true)
    for (const q of ['ox', 'health', 'clip', 'nextattack']) expect(isPoseDependent(q)).toBe(false)
    expect(POSE_DEPENDENT.length).toBe(4)
  })
})
