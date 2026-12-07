# Sim jam/stand, origin/main 49755fe (same sampler and seeds as jam-stand-main-8f2e19e)

wasEngaging classes, events / windows:
- stand E 109/6934 = .0157, stand N 98/7603 = .0129, pooled stand 207/14537 = .0142
- jam E 36/6934 = .0052, jam N 36/7603 = .0047, pooled jam 72/14537 = .0050

Versus the 8f2e19e baseline (paired per seed, base = 8f2e19e, stack = 49755fe; mean difference in events per seed, SE of the mean). Nothing exceeds 2 SE, so the shifts in the pooled rates (jam .0033 to .0050, stand N .0100 to .0129) are not established as real:

```
paired stack-main per seed standE (-0.1, 0.42)
paired stack-main per seed standN (0.43, 0.47)
paired stack-main per seed jamE (0.25, 0.15)
paired stack-main per seed jamN (0.18, 0.22)
paired stack-main per seed standA (-0.12, 0.42)
paired stack-main per seed standB (0.45, 0.46)
paired stack-main per seed jamA (0.23, 0.15)
paired stack-main per seed jamB (0.2, 0.21)
```

Commits between the two (non-merge, from `git log 8f2e19e..49755fe`). Bot- or spawn-touching sim changes are the hiding-spot data load (bf352d3, #587) and the spawn fall and hull-centre respawn (40ad64c); the rest is docs, oracle data and tests:

```
49755fe docs(ledger): row 1.229 jam/stand above oracle (open), gate clarification (#611)
878672d docs(ledger): row 1.228, 1.225 reclassified faithful, 1.226 fix scope, 1.223 mechanism (#610)
98605aa docs(ledger): rows 1.225-1.227 (open), 1.223 cause note (#609)
d75cacd docs(ledger): row 1.224 closest-player filter divergence (open) (#608)
2f77a00 docs(ledger): 1.223 drowning bars, L1 reopened (#607)
b243d7f docs(ledger): row 1.223 rewritten as drowning parity (#604) (#606)
63a5e4b docs(ledger): fix stray pipes in row 1.223 (tally test) (#605)
d030e69 doc: world deaths are drowning, not falls; fix fall total (#604)
47e5e1b docs(ledger): 1.223 corrections and artifact (#600), kills note (#603)
fcf62bd oracle: round length and death causes (12 bots) (#600)
279ff3c docs(ledger): row 1.223 fall-damage parity (open), hunt bars on 1.221 (#602)
57867f1 docs(ledger): rows 1.219-1.222 (open), 1.208 mid-travel note (#599)
e2e69ff docs(ledger): jam/stand oracle and a-priori gate (#596) on 1.208 and 1.215 (#598)
a12b1a8 oracle: jam and stand rates (12 bots, per 2 s window) (#596)
0835a77 evals: source-profile bot hunt harness, named-bug end-to-end tests, ledger L4-L7 (#594)
f9f18fb docs(ledger): #587 hiding spots on 1.192, 1.217 text, #591 item kill delay (#592)
bf352d3 feat(sim): load the arena's nav hiding spots from the rig export; retreat-spot closest-player filter (#587) [R]
4e2f5de oracle: item kill delay measured (300 s) (#591)
c6b20e6 docs(ledger): row 1.207 closed VERIFIED (b995c7f), row 1.218 spawn-validity (open) (#590)
fa4985c docs(ledger): 1.207 spawn-fall fix (#556) and follow-ups (#589)
6f7f00a test(sim): spawn-fall reads Game.lastSpawn through a typed cast (tsc)
4aa256b docs(ledger): row 1.217 retreat-spot search shape (open) (#588)
727b38a test(sim): botsense bound documented as a gross-regression tripwire; fresh confirmation numbers
2070567 test(sim): botsense hunt bound restated from main's pooled 66-run distribution (982), 66 runs; provenance in comment
4fcbd14 docs: respawn-fall sim status, CT fall unmeasured
a7e24ac test(sim): botcamp 'still' means grounded and settled (mechanism: go leg ends mid-drop, momentum carries the bot down the ledges)
40ad64c feat(sim): respawn at spawn origin + 1 (hull centre) and fall (player.cpp:6231); pinned per frame to oracle rows 429-452
```

Compare a stack against main on the SAME base commit with paired SE. Use 120+ seeds when a decision depends on the oracle gap.
