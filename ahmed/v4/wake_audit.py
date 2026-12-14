#!/usr/bin/env python3
"""Classify reverse flow and score signed velocities on ERCOFTAC Case 082 probes.

Example from the project root
    python3 ahmed/v4/wake_audit.py ahmed/v3/results/air10 ahmed/v4/results/air10 \
        --labels V3 V4 -o ahmed/v4/plots/audit10

The output stem selects both a JSON document and a Chinese PNG.  No rendering
interpolation or symmetry averaging enters a score.  The rectangular core uses
the nominal body envelope in the experimental frame, independent of predictions.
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
from analyze import measurements
from v3.holdout.fetch import aligned
from plot_wake import AMBER, CYAN, DARK, RULE, SOFT, STATIONS, TICK, WHITE, font

COLUMNS = ('x_mm', 'y_mm', 'z_mm', 'U', 'V', 'W')
CORE_Y, CORE_Z0, CORE_Z1 = 194.5, 50, 338
PINK, PANEL, MUTED, BORDER = '#ff806d', '#0d1b2b', '#41566e', '#597089'


def order(a):
    if a.shape != (2520, 6) or not np.isfinite(a).all():
        raise ValueError('Need 2,520 finite samples with coordinates and all velocity components')
    return a[np.lexsort((a[:, 2], a[:, 1], a[:, 0]))]


def read_case(folder):
    run = json.loads((folder / 'run.json').read_text())
    if run['angle'] not in (25, 35) or run['U'] != 40:
        raise ValueError(f'{folder}: only the 25° and 35° cases at 40 m/s have measurements')
    raw = np.genfromtxt(folder / 'probes.csv', delimiter=',', names=True)
    return run, order(np.column_stack([raw[key] for key in COLUMNS]))


def rates(ref, pred):
    """Statistics for one region. Relative norms are dimensionless fractions."""
    u, v = ref[:, 3], pred[:, 3]
    actual, simulated = u < 0, v < 0
    tp = int(np.count_nonzero(actual & simulated))
    fp = int(np.count_nonzero(~actual & simulated))
    fn = int(np.count_nonzero(actual & ~simulated))
    tn = int(np.count_nonzero(~actual & ~simulated))
    delta = v - u
    # No precision or recall is inferred from a zero class denominator.
    def ratio(a, b):
        return float(a / b) if b else None

    def rel(actual, simulated):
        return ratio(np.sqrt(np.sum((actual - simulated)**2)), np.sqrt(np.sum(actual**2)))

    return dict(points=len(u), reverse_exp=tp+fn, reverse_cfd=tp+fp,
                TP=tp, FP=fp, FN=fn, TN=tn, precision=ratio(tp, tp+fp),
                recall=ratio(tp, tp+fn), reverse_iou=ratio(tp, tp+fp+fn),
                rmse_m_s=float(np.sqrt(np.mean(delta**2))),
                bias_m_s=float(delta.mean()), mae_m_s=float(np.abs(delta).mean()),
                rel_L2=rel(u, v), vector_rel_L2=rel(ref[:, 3:6], pred[:, 3:6]))


def score(ref, pred):
    if not np.array_equal(ref[:, :3], pred[:, :3]):
        raise ValueError('Probe coordinates differ from the wind-tunnel measurement grid')
    regions = {}
    for x in (*STATIONS, 'all'):
        take = np.ones(len(ref), dtype=bool) if x == 'all' else ref[:, 0] == x
        a, b = ref[take], pred[take]
        core = (np.abs(a[:, 1]) <= CORE_Y) & (a[:, 2] >= CORE_Z0) & (a[:, 2] <= CORE_Z1)
        result = rates(a, b)
        result['core'] = rates(a[core], b[core])
        result['outer'] = rates(a[~core], b[~core])
        for key in ('points', 'TP', 'FP', 'FN', 'TN'):
            if result[key] != result['core'][key] + result['outer'][key]:
                raise ValueError('Inconsistent region counts')
        regions[str(x)] = result
    return regions


def audit(before, after, labels):
    data = [read_case(folder) for folder in (before, after)]
    angle = data[0][0]['angle']
    if angle != data[1][0]['angle']:
        raise ValueError('The paired simulations must have the same slant angle')
    ref = order(measurements() if angle == 25 else aligned()[:, :6])
    info = dict(angle=angle, Uin_m_s=40, reference='ERCOFTAC Case 082',
                criterion='U < 0 m/s, signed time mean, equal weight per probe',
                core_mm=dict(y=[-CORE_Y, CORE_Y], z=[CORE_Z0, CORE_Z1]),
                outer='all remaining measured points',
                definitions=dict(TP='both reverse', FP='CFD only', FN='experiment only',
                                 TN='neither reverses', rel_L2='streamwise relative L2 fraction',
                                 vector_rel_L2='all 3 components, relative L2 fraction',
                                 undefined_ratio=None))
    for key, label, folder, (meta, pred) in zip(('before', 'after'), labels, (before, after), data):
        info[key] = dict(label=label, case=folder.name, h_mm=meta['h']*1000,
                         samples=meta.get('samples'), t_star=meta.get('t_star'),
                         wake=score(ref, pred))
    return info, ref, [p for _, p in data]


def render(info, ref, predictions, path):
    width, height = 2820, 2140
    img = Image.new('RGB', (width, height), DARK)
    dr = ImageDraw.Draw(img)
    x0, step_x, pw, ph = 282, 835, 800, 510
    y0, step_y = 365, 657
    right = x0 + 2 * step_x + pw

    def label(x, y, txt, size=32, color=WHITE, anchor='lm', bold=False, latin=False):
        dr.text((x, y), txt, fill=color, font=font(size, bold, latin), anchor=anchor)

    def symbol(x, y, tag, r):
        if tag == 'TP':
            dr.ellipse((x-r, y-r, x+r, y+r), fill=CYAN)
        elif tag == 'FP':
            dr.polygon([(x, y-r), (x+r, y), (x, y+r), (x-r, y)], fill=PINK)
        elif tag == 'FN':
            for s in (-1, 1):
                dr.line((x-r, y-r*s, x+r, y+r*s), AMBER, max(3, r//2))
        else:
            dr.ellipse((x-r, y-r, x+r, y+r), fill=MUTED)

    def box(x, y):
        left, r = x + 400 - CORE_Y, x + 400 + CORE_Y
        top, bot = y + 538 - CORE_Z1, y + 538 - CORE_Z0
        for i in range(int(left), int(r), 19):
            for a in (top, bot):
                dr.line((i, a, min(i+10, r), a), BORDER, 2)
        for j in range(top, bot, 19):
            for a in (left, r):
                dr.line((a, j, a, min(j+10, bot)), BORDER, 2)

    a, b = (info[k] for k in ('before', 'after'))
    labels = [s['label'] for s in (a, b)]
    label(72, 76, 'Ahmed 车体回流测点对照', 59, bold=True)
    label(right, 77, f"斜背 {info['angle']:g}°     /     来流 40 m/s     /     每个截面 840 个测点",
          37, SOFT, 'rm')
    dr.line((70, 140, right, 140), RULE, 3)
    for x, tag, caption in [(90, 'TP', '实测与模拟均回流'), (620, 'FP', '仅模拟回流'),
                            (1040, 'FN', '仅实测回流'), (1450, 'TN', '均无回流')]:
        symbol(x, 196, tag, 13 if tag != 'TN' else 9)
        label(x+32, 196, f'{caption}  {tag}', 34)
    label(right, 196, '回流判据为时均轴向速度 U < 0', 35, SOFT, 'rm')
    label(72, 293, '高度 z (mm)', 30, SOFT)
    focus = 200
    for ci, x in enumerate(STATIONS):
        h = x0 + ci*step_x
        exp = a['wake'][str(x)]['reverse_exp']
        color = AMBER if x == focus else WHITE
        label(h+pw//2, 291, f'车后 {x} mm   ·   实测回流 {exp} 点', 40, color, 'mm', True)
        take = ref[:, 0] == x
        for ri, (result, pred) in enumerate(zip((a, b), predictions)):
            top = y0 + ri*step_y
            stats = result['wake'][str(x)]
            dr.rectangle((h-10, top-10, h+pw+10, top+ph+10), PANEL,
                         '#8f7049' if x == focus else RULE, 3)
            for z in range(100, 501, 100):
                k = top + 538 - z
                dr.line((h, k, h+pw, k), '#16283b', 2)
                if ci == 0:
                    label(h-22, k, str(z), 27, SOFT, 'rm', latin=True)
            for y in range(-400, 401, 200):
                m = h + 400 + y
                dr.line((m, top, m, top+ph), '#203247', 2)
                if ri == 1:
                    anchor = {-400:'lm', 400:'rm'}.get(y, 'mm')
                    label(m, top+ph+41, str(y).replace('-', '−'), 28, SOFT, anchor, latin=True)
            box(h, top)
            for (_, y, z, u, _, _), v in zip(ref[take], pred[take, 3]):
                tag = ('TP' if u < 0 else 'FP') if v < 0 else ('FN' if u < 0 else 'TN')
                symbol(int(h+400+y), int(top+538-z), tag, 3 if tag == 'TN' else 7)
            if ci == 0:
                title = result['label']
                size = 54
                while size > 17 and font(size, True).getlength(title) > 172:
                    size -= 1
                if font(size, True).getlength(title) > 175:
                    raise ValueError('Use a shorter display name with --labels')
                label(105, top+216, title, size, WHITE if ri == 0 else CYAN, 'mm', True)
                label(105, top+278, f"{result['h_mm']:g} mm", 29, SOFT, 'mm', latin=True)
            line_y = top + ph + (66 if ri == 0 else 101)
            for offset, key, tint in [(24, 'TP', CYAN), (171, 'FP', PINK), (328, 'FN', AMBER)]:
                label(h+offset, line_y, f'{key}  {stats[key]}', 31, tint, bold=True, latin=True)
            label(h+pw-22, line_y, f"RMSE  {stats['rmse_m_s']:.2f} m/s",
                  31, SOFT, 'rm', latin=True)
    label(70, y0+step_y+ph+41, '横向 y (mm)', 30, SOFT)
    dr.line((70, 1700, right, 1700), RULE, 3)
    label(72, 1764, '车后 200 mm', 43, AMBER, bold=True)
    subtitle = f'{labels[0]}   →   {labels[1]}'
    title_size = 36
    while title_size > 16 and font(title_size, True).getlength(subtitle) > 580:
        title_size -= 1
    label(72, 1827, subtitle, title_size, WHITE, bold=True)
    fc = [v['wake'][str(focus)] for v in (a, b)]
    for x, name, field in [(685, '误报回流点数', 'FP'), (1130, '核心区 RMSE', 'core'),
                           (1720, '外围 RMSE', 'outer'), (2310, '三分量相对误差', 'vector_rel_L2')]:
        if field == 'FP':
            vals = [str(f[field]) for f in fc]
        elif field == 'vector_rel_L2':
            vals = [f'{f[field]:.1%}' for f in fc]
        else:
            vals = [f"{f[field]['rmse_m_s']:.2f}" for f in fc]
            name += ' (m/s)'
        label(x, 1764, name, 34, SOFT)
        label(x, 1831, vals[0], 43, WHITE, bold=True, latin=True)
        x += round(font(43, True, True).getlength(vals[0]))
        label(x+37, 1831, '→', 41, SOFT, 'mm')
        label(x+76, 1831, vals[1], 43, CYAN, bold=True, latin=True)
    dr.line((70, 1895, right, 1895), RULE, 3)
    label(73, 1953, '虚线框为车身正投影包围矩形。核心区取横向 ±194.5 mm、离地 50 至 338 mm，外围为其余测点。', 33)
    label(73, 2015, '每点对应一个原始测站。RMSE 按有符号时均轴向速度等权计算，三分量相对误差以实测速度矢量的范数归一化。', 32, SOFT)
    label(73, 2081, '实验数据    ERCOFTAC  Case 082    /    S. Becker, H. Lienhart & C. Stoots    ·    Erlangen–Nürnberg', 28, TICK)
    img.save(path)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('before', type=Path, help='baseline case directory with run.json and probes.csv')
    p.add_argument('after', type=Path, help='candidate case directory with run.json and probes.csv')
    p.add_argument('--labels', nargs=2, default=('基线', '新版'), metavar=('BASE', 'NEW'))
    p.add_argument('-o', '--output', type=Path, default=HERE / 'plots/wake_audit',
                   help='path stem for the pair of .json and .png files')
    args = p.parse_args()
    result, ref, pred = audit(args.before, args.after, args.labels)
    stem = args.output
    if stem.suffix.lower() in ('.png', '.json'):
        stem = stem.with_suffix('')
    stem.parent.mkdir(parents=True, exist_ok=True)
    png, doc = Path(str(stem)+'.png'), Path(str(stem)+'.json')
    render(result, ref, pred, png)
    doc.write_text(json.dumps(result, indent=2, allow_nan=False, ensure_ascii=False)+'\n')
    for key in ('before', 'after'):
        s = result[key]
        f = s['wake']['200']
        print(f"{s['label']}  200 mm  TP {f['TP']}  FP {f['FP']}  FN {f['FN']}  "
              f"RMSE {f['rmse_m_s']:.3f} m/s  vector L2 {f['vector_rel_L2']:.2%}")
    print(png, doc)


if __name__ == '__main__':
    main()
