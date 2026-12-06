"""Emit per-bone idle1 frame-0 world transforms (3x4: rotation rows + position) for a player model.
usage: python3 bone_frame0.py PATH.mdl [--armed]  (stdlib only; reuses hitbox.py's parser and bone_matrices)"""
import sys, os, struct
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

def armed(path):
    """Every ref_aim_* sequence: frame 0, CENTER blend cell (sub-anim 4 of 9, pitch controller 0 = level aim)."""
    d, bones, hbs, seqs = hitbox.load(path)
    numseq, seqindex = struct.unpack_from('<ii', d, 164)
    print(f"== {os.path.basename(path)}: {len(bones)} bones; ref_aim_* sequences, frame 0, center blend")
    for i, q in enumerate(seqs):
        if not q['label'].startswith('ref_aim_'):
            continue
        o = seqindex + i * 176
        nb, = struct.unpack_from('<i', d, o + 120)
        bt = struct.unpack_from('<2i', d, o + 128)
        bs = struct.unpack_from('<2f', d, o + 136)
        be = struct.unpack_from('<2f', d, o + 144)
        center = (nb - 1) // 2
        # center cell is level aim only if the blend is 9 cells over a symmetric range on the pitch controller
        assert nb == 9 and bs[0] == -be[0], (q['label'], nb, bs, be)
        mats = hitbox.bone_matrices_blend(d, bones, q, 0, center)
        print(f"## seq {i} {q['label']} numframes={q['numframes']} blends={nb} blendtype0={bt[0]} range=[{bs[0]:g},{be[0]:g}] center_sub={center}")
        for bi, (b, m) in enumerate(zip(bones, mats)):
            rows = ' | '.join(' '.join(f'{m[r][c]:.6f}' for c in range(4)) for r in range(3))
            print(f"{i} | {bi} | {b['name']} | {b['parent']} | {rows}")

if __name__ == '__main__':
    if '--armed' in sys.argv:
        armed(sys.argv[1])
    else:
        main(sys.argv[1])
