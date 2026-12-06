"""Emit per-bone idle1 frame-0 world transforms (3x4: rotation rows + position) for a player model.
usage: python3 bone_frame0.py PATH.mdl  (stdlib only; reuses hitbox.py's parser and bone_matrices)"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hitbox

def main(path):
    d, bones, hbs, seqs = hitbox.load(path)
    si = next(i for i, s in enumerate(seqs) if s['label'] == 'idle1')
    seq = seqs[si]
    mats = hitbox.bone_matrices(d, bones, seq, 0)
    print(f"== {os.path.basename(path)}: {len(bones)} bones, seq idle1 = index {si}, {seq['numframes']} frames, frame 0")
    print("# bone idx | name | parent | row0 (r00 r01 r02 px) | row1 | row2   (world, model space, z=0 at feet)")
    for i, (b, m) in enumerate(zip(bones, mats)):
        rows = ' | '.join(' '.join(f'{m[r][c]:.6f}' for c in range(4)) for r in range(3))
        print(f"{i} | {b['name']} | {b['parent']} | {rows}")
    print("# hitbox -> bone (group, bone idx, bbmin, bbmax in bone space)")
    for i, h in enumerate(hbs):
        print(f"{i} | group {h['group']} | bone {h['bone']} ({bones[h['bone']]['name']}) | min {' '.join(f'{v:.4f}' for v in h['bbmin'])} | max {' '.join(f'{v:.4f}' for v in h['bbmax'])}")

if __name__ == '__main__':
    main(sys.argv[1])
