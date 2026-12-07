# Jam/stand, seeds 1-120, base main 33a2053

Sampler: packages/sim/test/jam-stand-sampler.test.ts (JAMSTAND=1 FG=20, skill 0.5, window t=30..150 s). Configs: main 33a2053; #593 alone (bots/retreat, main merged, head 1dc71c2); #595 stack (bots/ambush, includes #593, head after merging main). Per-seed counts are the .txt files; `python3 scripts/jam-stand-compare.py` prints the output below. Hide share = events whose bot is in the Hide state (trip or hold) at the sample, by the sampler's state tags.

```
main 33a2053: seeds 120 windows E 11650 N 18071
  standE 178/11650=0.0153 standN 232/18071=0.0128 pooled 410/29721=0.0138
  jamE 43/11650=0.0037 jamN 99/18071=0.0055 pooled 142/29721=0.0048
  hide share stand 0/410=0.000 jam 0/142=0.000; states {'jam:ambushOld': 6, 'jam:other': 9, 'jam:unstick': 127, 'stand:ambushOld': 102, 'stand:other': 38, 'stand:unstick': 270}
#593 alone: seeds 120 windows E 10536 N 18257
  standE 278/10536=0.0264 standN 508/18257=0.0278 pooled 786/28793=0.0273
  jamE 57/10536=0.0054 jamN 151/18257=0.0083 pooled 208/28793=0.0072
  hide share stand 177/786=0.225 jam 42/208=0.202; states {'jam:ambushOld': 4, 'jam:hide': 42, 'jam:other': 14, 'jam:unstick': 148, 'stand:ambushOld': 235, 'stand:hide': 177, 'stand:other': 31, 'stand:unstick': 343}
#595 stack: seeds 120 windows E 10386 N 17723
  standE 243/10386=0.0234 standN 332/17723=0.0187 pooled 575/28109=0.0205
  jamE 44/10386=0.0042 jamN 133/17723=0.0075 pooled 177/28109=0.0063
  hide share stand 194/575=0.337 jam 47/177=0.266; states {'jam:hide': 47, 'jam:other': 17, 'jam:unstick': 113, 'stand:hide': 194, 'stand:other': 46, 'stand:unstick': 335}
593 vs main
   standE +0.83 SE 0.34 (+2.4 SE)
   standN +2.30 SE 0.49 (+4.7 SE)
   jamE +0.12 SE 0.10 (+1.2 SE)
   jamN +0.43 SE 0.28 (+1.5 SE)
595 vs main
   standE +0.54 SE 0.28 (+1.9 SE)
   standN +0.83 SE 0.43 (+1.9 SE)
   jamE +0.01 SE 0.09 (+0.1 SE)
   jamN +0.28 SE 0.29 (+1.0 SE)
595 vs 593
   standE -0.29 SE 0.34 (-0.8 SE)
   standN -1.47 SE 0.49 (-3.0 SE)
   jamE -0.11 SE 0.10 (-1.1 SE)
   jamN -0.15 SE 0.28 (-0.5 SE)
```
