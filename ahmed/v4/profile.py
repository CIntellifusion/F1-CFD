#!/usr/bin/env python3
"""Additional, disjoint ERCOFTAC 082 longitudinal measurement check.

From F1_CFD:
    python3 ahmed/v4/profile.py ahmed/v3/results/air10 ahmed/v4/results/air10 \
        --labels V3 V4 -o ahmed/v4/plots/profile10

Only retain measured positions that have four finite cell centres in BOTH
midplane.csv files. Never interpolate the reference, extrapolate through a
wall, or pool this symmetry-plane measurement with the 2520 wake probes.
"""
import argparse
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from experiment.fetch import FILES, verified
from plot_wake import AMBER, CYAN, DARK, RULE, SOFT, TICK, WHITE, font

DATA = 'y000-whole.dat'
REGIONS = [('upstream_nose', '上游和车头', -1442, -962),
           ('roof', '平车顶', -862, -262),
           ('slant', '斜背及前缘', -212, -12),
           ('wake', '车后尾流', 38, 638)]
BEFORE, PANEL = '#b5adff', '#0f1c2c'


def reference():
    p = ROOT / 'experiment/raw' / DATA
    if not p.exists():
        raise FileNotFoundError(f'{p} is required. Run python3 {ROOT}/experiment/fetch.py --all')
    data = verified(DATA, p.read_bytes())
    if not (np.all(data[:, 1] == 0) and len(np.unique(data[:, 0])) == 24 and
            np.unique(data[:, [0, 2]], axis=0).shape == (738, 2)):
        raise ValueError('Expected 738 distinct longitudinal sites with y=0')
    return data[:, [0, 2, 3]]


def interpolate(folder, ref):
    m = json.loads((folder / 'run.json').read_text())
    f = np.loadtxt(folder / 'midplane.csv', delimiter=',')
    nx, ny = m['nx'], m['ny']
    if (m['U'] != 40 or m['angle'] != 25 or f.shape != (ny, nx) or
            not np.allclose([nx*m['h'], ny*m['h']], [4.32, 1.44]) or
            np.isinf(f).any() or not np.isnan(f).any()):
        raise ValueError(f'{folder}: unexpected configuration or midplane')
    # x=0 at the trailing edge, z=0 on the floor. The exported slice is
    # the first layer next to the symmetry plane in the half-domain.
    x, z = ref[:, 0] / (m['h']*1000) + nx/2 - .5, ref[:, 1] / (m['h']*1000) - .5
    i, j = np.floor(x).astype(int), np.floor(z).astype(int)
    ok = (i >= 0) & (j >= 0) & (i+1 < nx) & (j+1 < ny)
    pred = np.full(len(x), np.nan)
    a, b = x[ok]-i[ok], z[ok]-j[ok]
    i, j = i[ok], j[ok]
    # Multiplication by zero does not hide a NaN in any corner.
    pred[ok] = ((1-b)*((1-a)*f[j, i] + a*f[j, i+1]) +
                    b*((1-a)*f[j+1, i] + a*f[j+1, i+1]))
    return m, pred


def metrics(ref, v):
    if not len(v):
        return None
    e = v-ref
    return dict(rmse_m_s=float(np.sqrt(np.mean(e**2))), mae_m_s=float(np.mean(abs(e))),
                bias_m_s=float(e.mean()), reverse_cfd=int((v < 0).sum()),
                reverse_exp=int((ref < 0).sum()))


def audit(before, after, labels):
    ref = reference()
    x, z, u = ref.T
    (m, a), (n, b) = [interpolate(d, ref) for d in (before, after)]
    for key in ('h', 'nx', 'ny', 'nu', 'U', 'angle', 't_star', 'discard_steps', 'steps', 'samples'):
        if m[key] != n[key]:
            raise ValueError(f'Mismatched simulations: {key}')
    good = np.isfinite(a) & np.isfinite(b)
    if not good.any():
        raise ValueError('No shared fluid interpolation stencil')
    def row(mask):
        take = mask & good
        return dict(available=int(mask.sum()), points=int(take.sum()),
                    before=metrics(u[take], a[take]), after=metrics(u[take], b[take]))
    regions = {k:dict(name=name, x_range_mm=[lo, hi], **row((x >= lo) & (x <= hi)))
               for k, name, lo, hi in REGIONS}
    if sum(r['available'] for r in regions.values()) != len(x):
        raise ValueError('Not all reference rows covered by the disjoint regions')
    def sample(v):
        return float(v) if np.isfinite(v) else None
    out = dict(reference='ERCOFTAC Case 082, 25 deg, ahmed-25-y000-whole.dat',
               sha256=FILES[DATA][2], h_mm=1000*m['h'], Uin_m_s=m['U'], angle=m['angle'],
               steps=m['steps'], samples=m['samples'], t_star=m['t_star'],
               criterion='Signed mean U, equal weights on the common four-fluid-corner stencils',
               before=labels[0], after=labels[1], all=row(np.ones(len(x), dtype=bool)),
               regions=regions, stations=[dict(x_mm=int(pos), **row(x == pos)) for pos in np.unique(x)],
               z363=row(z == 363),
               columns=['x_mm', 'z_mm', 'U_exp_m_s', 'U_before_m_s', 'U_after_m_s', 'common'],
               observations=[[int(X), int(Z), float(U), sample(A), sample(B), bool(Q)]
                             for X, Z, U, A, B, Q in zip(x, z, u, a, b, good)])
    return out, (x, z, u, a, b, good)


def render(info, arrays, path):
    x, z, u, a, b, good = arrays
    old, new = info['before'], info['after']
    img = Image.new('RGB', (2820, 2030), DARK)
    dr = ImageDraw.Draw(img)

    def text(x, y, title, size=34, c=WHITE, align='lm', bold=False, latin=False):
        dr.text((x, y), str(title), fill=c, font=font(size, bold, latin), anchor=align)

    def dots(X, Y, c, r=8):
        for i, j in zip(X, Y):
            dr.ellipse((i-r, j-r, i+r, j+r), fill=c, outline=DARK, width=2)

    def curve(X, Y, c, width=6):
        # Break lines at any excluded point.
        for i in range(len(X)-1):
            if np.isfinite([X[i], Y[i], X[i+1], Y[i+1]]).all():
                dr.line((X[i], Y[i], X[i+1], Y[i+1]), c, width=width)

    def legend(x0, y0):
        dots([x0], [y0], AMBER, 11)
        text(x0+26, y0, '风洞实测', 35, AMBER)
        for i, (label, c) in enumerate(((old, BEFORE), (new, CYAN))):
            start = x0+230+i*180
            dr.line((start, y0, start+52, y0), c, 7)
            text(start+68, y0, label, 37, c, bold=True)

    def score(r, key):
        return '—' if r[key] is None else f"{r[key]['rmse_m_s']:.2f}"

    text(72, 76, 'Ahmed 车体纵向流速对照', 59, bold=True)
    text(2748, 76, f"斜背 25°    /    来流 40 m/s    /    网格 {info['h_mm']:g} mm    /    中线 y = 0",
         36, SOFT, 'rm')
    dr.line((72, 147, 2748, 147), RULE, 3)
    text(72, 217, '01   分区速度误差', 45, bold=True)
    text(1260, 217, 'RMSE   (m/s)', 34, SOFT, 'rm', latin=True)
    columns = [92, 635, 848, 1050, 1240]
    for i, (title, c) in enumerate(zip(['区域', '距车尾 x (mm)', '共同点 / 总数', old, new],
                                     [SOFT, SOFT, SOFT, BEFORE, CYAN])):
        text(columns[i], 326, title, 31, c, 'rm' if i else 'lm')
    for i, (name, lo, hi, row) in enumerate(
            [(name, lo, hi, info['regions'][k]) for k, name, lo, hi in REGIONS] +
            [('全部测点', -1442, 638, info['all'])]):
        y0 = 426 + i*102
        if i == 4:
            dr.rectangle((72, y0-51, 1260, y0+51), PANEL)
        dr.line((72, y0-51, 1260, y0-51), RULE, 2)
        text(columns[0], y0, name, 35, WHITE, bold=(i == 4))
        text(columns[1], y0, f'{lo}   ~   {hi}', 34, SOFT, 'rm', latin=True)
        text(columns[2], y0, f"{row['points']} / {row['available']}", 33, WHITE, 'rm', latin=True)
        for k, c, col in [('before', BEFORE, 3), ('after', CYAN, 4)]:
            text(columns[col], y0, score(row, k), 42, c, 'rm', True, True)

    text(1390, 217, '02   车顶上方   z = 363 mm', 45, bold=True)
    legend(2200, 217)
    group = z == 363
    xx = x[group]
    X = 1490 + (xx+1000)*1200/800
    uu = [np.where(good[group], v[group], np.nan) for v in (u, a, b)]
    extent = np.array(uu)
    finite = extent[np.isfinite(extent)]
    ylo = min(0, np.floor(finite.min()/10)*10) if len(finite) else 0
    yhi = max(60, np.ceil(finite.max()/10)*10) if len(finite) else 60
    Y = lambda v: 803 - (v-ylo)*450/(yhi-ylo)
    text(1490, 304, 'U (m/s)', 34, SOFT, latin=True)
    text(2690, 304, 'x (mm)', 34, SOFT, 'rm', latin=True)
    for v in np.arange(ylo, yhi+1, 10):
        dr.line((1490, Y(v), 2690, Y(v)), RULE, 2)
        text(1460, Y(v), int(v), 30, SOFT, 'rm', latin=True)
    for p, col in zip(xx, X):
        dr.line((col, 353, col, 803), RULE, 2)
        text(col, 853, int(p), 32, SOFT, 'mm', latin=True)
    for j, c in ((1, BEFORE), (2, CYAN)):
        curve(X, Y(uu[j]), c)
        ok = good[group]
        dots(X[ok], Y(uu[j][ok]), c, 9)
    dots(X[good[group]], Y(u[group & good]), AMBER, 13)

    dr.line((72, 937, 2748, 937), RULE, 3)
    text(72, 1013, '03   沿车长方向的四个速度剖面', 45, bold=True)
    text(2748, 1013, '负速度表示回流。纵轴为离地高度，车后剖面显示更宽的高度范围。', 34, SOFT, 'rm')
    axes = [(-562, '平车顶'), (-112, '斜背中段'), (-12, '斜背末端'), (188, '近尾流')]
    for idx, (pos, title) in enumerate(axes):
        left = 72 + 680*idx
        dr.rounded_rectangle((left, 1095, left+636, 1768), 16, fill=PANEL)
        text(left+32, 1158, title, 38, bold=True)
        text(left+601, 1158, f'x = {pos} mm', 34, SOFT, 'rm', latin=True)
        text(left+109, 1233, 'z (mm)', 31, SOFT, latin=True)
        text(left+597, 1233, 'U (m/s)', 31, SOFT, 'rm', latin=True)
        low = 0 if idx == 3 else 250
        mask = (x == pos) & (z >= low) & (z <= 500)
        ok = good[mask]
        pred = [np.where(ok, v[mask], np.nan) for v in (u, a, b)]
        X = lambda v: left + 109 + (v+20)*486/80
        Y = lambda v: 1660 - (v-low)*370/(500-low)
        for mark in range(low, 501, 100 if idx == 3 else 50):
            dr.line((X(-20), Y(mark), X(60), Y(mark)), RULE, 2)
            text(X(-20)-17, Y(mark), mark, 29, SOFT, 'rm', latin=True)
        for mark in range(-20, 61, 20):
            dr.line((X(mark), 1290, X(mark), 1660), '#677e9c' if not mark else RULE, 3 if not mark else 2)
            text(X(mark), 1710, mark, 31, SOFT, 'mm', latin=True)
        for j, color in ((1, BEFORE), (2, CYAN)):
            curve(X(pred[j]), Y(z[mask]), color, 6)
        dots(X(u[mask & good]), Y(z[mask & good]), AMBER, 9)
    text(72, 1848, '每点按有符号时均轴向速度等权评分。仅使用两版双线性插值的四个相邻单元均为流体的测点。', 34)
    text(72, 1912, '表中误差覆盖各区全部有效高度。下方剖面仅显示离地 500 mm 以内的测点。车头与车顶的坐标 x 为负。', 33, SOFT)
    text(72, 1976, '实验数据    ERCOFTAC  Case 082    /    S. Becker, H. Lienhart & C. Stoots    ·    Erlangen–Nürnberg', 28, TICK)
    img.save(path)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('before', type=Path, help='baseline directory containing run.json and midplane.csv')
    p.add_argument('after', type=Path, help='candidate directory containing run.json and midplane.csv')
    p.add_argument('--labels', nargs=2, default=('V3', 'V4'), metavar=('BASE', 'NEW'))
    p.add_argument('-o', '--output', type=Path, default=HERE / 'plots/profile10')
    args = p.parse_args()
    info, arrays = audit(args.before, args.after, args.labels)
    stem = args.output
    if stem.suffix.lower() in ('.png', '.json'):
        stem = stem.with_suffix('')
    stem.parent.mkdir(parents=True, exist_ok=True)
    png, doc = Path(str(stem)+'.png'), Path(str(stem)+'.json')
    render(info, arrays, png)
    doc.write_text(json.dumps(info, indent=2, allow_nan=False, ensure_ascii=False)+'\n')
    for name, row in [('all', info['all']), *info['regions'].items(), ('z363', info['z363'])]:
        print(name, row['points'], '/', row['available'], 'RMSE in m/s',
              *(round(row[k]['rmse_m_s'], 4) if row[k] else None for k in ('before', 'after')))
    print(png, doc)


if __name__ == '__main__':
    main()
