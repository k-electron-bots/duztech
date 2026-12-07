Spawn / non-spawn and round-time split, Default profile, 120 seeds, FG=20, window t=30..150 s.
Spawn rooms: z<-20 inside the two spawn boxes. Round-time bins: a <20 s, b 20-60 s, c >=60 s since the round went live.
Bases: main 47ad1af (main), bots/retreat + main (#593), bots/polite + main (port), #593+port (combined, local branch diag-both).
tagged-sampler.test.ts.txt is the tagged sampler (copy to packages/sim/test/tmp-pje.test.ts to run). agg9.py aggregates. RESULT.txt is the output.
Polite wait: waits with length >= 345 ticks count as repaths; repathStuck = moved <10u in the next 150 ticks; repathWaitAgain = waiting again at that point.
