# Oracle .nav footprint parity (row 1.228)

Judge-ruled: the sim's generated nav graph is data-parity with the oracle's own
`packages/sim/test/fixtures/oracle/nav-hiding-spots/aim_duztec.nav` (ReGameDLL nav v5,
md5 5d6f3432565b025fc53b5d118be31708, 131 areas). A sim node is valid only inside a .nav
area box, and a link exists only where the .nav connects the areas its endpoints stand
for. Every number below is parsed by code (`src/oraclenav.ts`) from the committed
fixture; nothing is a hand-set inset.

## Tolerances (judge-accepted)

- XY 25 u: the .nav's own area-grid quantum (every area extent in the file is a multiple
  of 25 u). Sensitivity on the pre-fix graph: no node sits at a footprint distance
  between 24.4 and 28 u, so any tolerance in that gap selects the same node set.
- Z 4 u around the four-corner height range: float noise in stored corners. A node past
  that is on a surface the .nav does not cover (bilinear area z is bounded by corners).
- Link attribution (not validity) adds one lattice step of z slack (32 u,
  `NAV_GATE_Z`): the .nav slices stair flights into z bands thinner than the 32 u
  lattice, so a stair node physically on a flight can stand one step above its band.

## Measured on the regenerated graph (2989 nodes, was 3233)

- Two weak components, 879/2110 nodes, claiming exactly the oracle's 67/64 area split;
  no area claimed from both; no area unclaimed. T spawns west, CT spawns east, no path
  across, matching the oracle.
- Every oracle area is claimed by a node in a spawn component (gate attribution), so
  every area stays spawn-reachable; the multi-spawn prune guarantees to-and-from.
- Max kept-node distance to a .nav box: 24.4 u.
- Removed (~244): plateau-lip columns (x -2690 west, x -891/-924 east, y -1027/-995
  south rim, old ids 3222-3232), the z-32 ledge x -2015, the z-64 terrace x -1377
  (judge: faithful, not .nav-covered). Bank nodes (24.4 u) and stair columns (21-22 u)
  are kept, so the bank-into-water fallback and the cross-half stair route survive.

## Strict-box coverage: the 58 areas with no node strictly inside

The judge's bar: every oracle area has a sim node inside its box, or the misses are
named with a reason. 58 of 131 areas have no node strictly inside (xy exact, z within
4 u of the corner range). Every one has a node within 16 u under gate attribution; the
reasons are lattice geometry, not missing coverage:

- Stair z-band slicing (areas 205-209, 241-245, 294): the .nav bands a flight in 16-32 u
  z slices; the sim's 32 u lattice z never lands inside the thin band. Nearest node
  0-16 u off in z, on the same flight.
- 25 u-wide slope/bank strips vs the 32 u lattice (areas 166, 168, 191, 194, 316,
  406-409, 410, 411, 430-433, 436-439, 450-453, 456-459, 464-467, 470-473, 479-481,
  484-487, 490-493, 496-498, 500, 501): the box is narrower than the lattice step, so
  columns straddle it by 1-16 u in x or y. Four of them (410 at 25.7 u, 485 at 20.4 u,
  486 at 24.7 u, 487 at 24.0 u) sit farther than 16 u from their nearest node — under
  the z-32 terrace row or across a 25 u strip — and are covered by the combined xy/z
  link-attribution gate (25 u xy and 32 u z), NOT by the 25 u xy footprint rule alone;
  all four are spawn-reachable.
- Area 368: float epsilon on the box edge (a node sits at the boundary coordinate).

## Distance to a drop (implementer 10's metric, hull-based)

Support = solid within a ±40 u vertical scan; distance-to-drop = shortest 8-direction
march (4 u steps, max 100) to a point with no support.

- Oracle areas (1179 samples: corners inset 4 u, edge midpoints, centres, all 131
  areas): min 24 u, zero samples under 20 u. (Implementer 10 measured min 20 median 36
  on area-edge probes; the centre/corner sampling here never gets closer than 24.)
- Sim nodes before the filter: min 4 u, median 48, 326 of 3233 under 20 u.
- Sim nodes after: min 4 u, median 52, 143 of 2989 under 20 u — classified: 74
  water-bank (the channel banks; the drowning lane is faithful, row 1.223), 59 pit-edge
  (fall ~292 u onto the pit-side floor at z -64), 10 stair-top (falls ≤ 72 u onto the
  next flight). ZERO void-lip: no node under 20 u from a fall to the void.

**Parity does NOT hold on this hull metric** (oracle min 24 u, sim min 4 u): the sim's
under-20 u nodes are 32 u-lattice overshoot inside the footprint, accepted by the judge
as lattice-inherent pending the fall-rate check. The deciding test is the 120-seed fall
rate by edge (bar .0052 per alive bot-s, band .0035-.0078, none fatal): above the band
with the strip as the main source means the tolerance gets tightened below 25 u.

### The 52 plateau-strip nodes at 4 u (judge-accepted as lattice-inherent)

The pit-edge class is dominated by the y≈34.7 strip at z 224 (52 nodes): area 1's south
box edge is y = 50 and the plateau's southern drop edge is at y ≈ 30.7-33, so the .nav
stops ~17-19 u short of the drop — with its 25 u grid quantum it cannot claim the next
cell without poking past the edge. The sim's 32 u lattice places a row at y ≈ 34.7,
4 u from the edge: a grid-quantum effect, not an inset choice. The ~292 u fall lands on
the pit-side floor (in bounds, damaging at ~683 u/s over the 500 u/s safe-fall limit,
not the void). Nodes (id (x, y, z)):

1279 (-2432.5, 34.7, 224.0), 1280 (-2496.6, 35.2, 224.0), 1281 (-2462.8, 32.0, 208.0), 1282 (-2528.9, 35.3, 224.0), 1283 (-2561.2, 35.4, 224.0), 1349 (-2401.0, 34.7, 224.0), 1356 (-2592.7, 35.4, 224.0), 1426 (-2369.6, 34.7, 224.0), 1437 (-2625.1, 36.2, 224.0), 1456 (-1024.3, 35.6, 224.0), 1457 (-1056.6, 35.7, 224.0), 1458 (-1088.9, 35.9, 224.0), 1459 (-1124.0, 32.0, 208.0), 1496 (-2338.1, 34.7, 224.0), 1511 (-2657.8, 35.8, 224.0), 1565 (-2306.7, 34.7, 224.0), 1591 (-2275.2, 34.7, 224.0), 1616 (-2243.8, 34.7, 224.0), 1644 (-2212.3, 34.7, 224.0), 1675 (-2180.9, 34.7, 224.0), 1706 (-2149.4, 34.7, 224.0), 1739 (-2118.0, 34.7, 224.0), 1773 (-2086.5, 34.7, 224.0), 1809 (-2055.1, 34.7, 224.0), 1842 (-2023.6, 34.7, 224.0), 1877 (-1992.2, 34.7, 224.0), 1912 (-1960.8, 34.7, 224.0), 1951 (-1929.3, 34.7, 224.0), 1992 (-1897.8, 34.7, 224.0), 2037 (-1866.4, 34.7, 224.0), 2082 (-1835.0, 34.7, 224.0), 2125 (-1803.5, 34.7, 224.0), 2171 (-1772.1, 34.7, 224.0), 2219 (-1740.6, 34.7, 224.0), 2273 (-1709.2, 34.7, 224.0), 2333 (-1677.7, 34.7, 224.0), 2389 (-1646.3, 34.7, 224.0), 2447 (-1614.8, 34.7, 224.0), 2507 (-1583.4, 34.7, 224.0), 2569 (-1551.9, 34.7, 224.0), 2599 (-1519.8, 35.0, 224.0), 2654 (-1487.7, 35.2, 224.0), 2682 (-1455.5, 35.2, 224.0), 2683 (-1423.9, 35.0, 224.0), 2711 (-1391.7, 35.0, 224.0), 2739 (-1359.5, 35.0, 224.0), 2767 (-1327.3, 35.0, 224.0), 2795 (-1295.0, 35.0, 224.0), 2823 (-1262.8, 35.0, 224.0), 2851 (-1230.6, 35.0, 224.0), 2879 (-1198.4, 35.0, 224.0), 2907 (-1166.2, 35.0, 224.0)

## .nav connections the sim's link search does not reproduce (19)

Stair-mid to pit-floor pairs the .nav links but the sim's physics search cannot
(207<>24, 208<>24, 209<>24 east; 241<>4, 242<>4, 243<>4, 244<>4 west — long drops onto
the pit floor that fail the safe-landing cap), bank/slope pairs (374<>9, 375<>9, 376<>9,
377<>3, 377<>9, 425<>3) and south-rim strip pairs (494<>498, 496<>500, 497<>501 plus
reverses). The east pit keeps its route via area 7, so no generator-coverage escalation
was needed.

## Mutants

scripts/mutation-check-nav.py gained gen: mutants for each piece (filter off, walk-gate
off, jump-gate off, tolerance x4, z-band off, gate z-slack off, single-team prune);
each must change the generated graph, which NAV_VERIFY catches.
