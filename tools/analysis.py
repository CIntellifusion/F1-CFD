#!/usr/bin/env python3
"""Check a 3-D snapshot and plot equal-scale sections. Requires NumPy and Pillow."""
import argparse
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REAR_X = 2.8
STATIONS = (1.0, 3.0)
BINS = (0, 15, 30, 45, 50, 60, 70, 80)
COLORS = ("402278", "554deb", "146feb", "05d7ec", "7cefe9", "ffe586", "ff9737", "f5431f")
RGB = np.array([list(bytes.fromhex(c)) for c in COLORS])
INK, TITLE, MUTED, CYAN = "#0a101b", "#f0f6ff", "#afbed1", "#7cefe9"


def load(root):
    m = json.loads((root / "data/field.json").read_text())
    nx, ny, nz = m["nx"], m["ny"], m["nz"]
    a = np.memmap(root / "data/field.bin", mode="r", dtype="<f4")
    if a.size != nx * ny * nz * 4:
        raise ValueError("Snapshot length does not match nx, ny, nz and four fields")
    a = a.reshape(nz, ny, nx, 4)
    if not np.all(np.isfinite(a[..., :3])) or np.isinf(a[..., 3]).any():
        raise ValueError("Invalid velocity or pressure")
    solid = np.isnan(a[..., 3])
    if np.any(a[solid, :3] != 0):
        raise ValueError("Invalid solid marker or nonzero velocity within the solid")
    axes = [lo + (np.arange(n) + .5) * m["h"] for lo, n in zip(m["origin"], (nx, ny, nz))]
    return m, a, axes


def interpolate(a, coords, target):
    """Linear interpolation between two adjacent planes along the last axis."""
    if not coords[0] <= target <= coords[-1]:
        raise ValueError(f"Sampling station {target} m is outside the available volume")
    i = min(len(coords) - 1, np.searchsorted(coords, target, side="right"))
    f = (target - coords[i-1]) / (coords[i] - coords[i-1])
    return a[..., i-1] * (1-f) + a[..., i] * f


def checks(m, a, axes):
    x, y, z = axes
    h = m["h"]
    # Use exact cell overlap with the rectangular wake aperture, including edge cells.
    def width(coord, lo, hi):
        return np.maximum(0, np.minimum(hi, coord + h/2) - np.maximum(lo, coord - h/2))
    area = width(z, -1, 1)[:, None] * width(y, 0, 1)[None, :]
    if abs(area.sum() - 2.) > 1e-5:
        raise ValueError("Volume does not cover the wake aperture")
    wake = []
    for d in STATIONS:
        u = interpolate(a[..., 0], x, REAR_X + d)
        mean = float((u * area).sum() / area.sum())
        wake.append(dict(distance_from_rear_m=d, x_m=round(REAR_X+d, 6),
                         mean_u_m_s=mean, deficit_percent=100 * (1 - mean/m["Uin"])))
    # Boundary face values are not present in field.bin. Compare adjacent cell layers.
    q = a[..., 0].sum(axis=(0, 1), dtype=np.float64) * h**2
    if q[0] <= 0:
        raise ValueError("Non-positive inlet flux")
    speed2 = np.einsum("...i,...i->...", a[..., :3], a[..., :3])
    k, j, i = np.unravel_index(speed2.argmax(), speed2.shape)
    return dict(fluid_cells=int(np.isfinite(a[..., 3]).sum()),
                solid_cells=int(np.isnan(a[..., 3]).sum()),
                peak_speed_m_s=float(np.sqrt(speed2[k, j, i])),
                peak_speed_xyz_m=[x[i], y[j], z[k]],
                inlet_cell_flux_m3_s=q[0], outlet_cell_flux_m3_s=q[-1],
                inlet_outlet_relative_error=abs(q[-1]-q[0]) / q[0],
                max_plane_relative_error=float(np.abs(q-q[0]).max()/q[0]),
                wake_window_m={"y": [0, 1], "z": [-1, 1]}, wake=wake)


def colormap(t):
    return np.stack([np.interp(t, BINS, channel) for channel in RGB.T], -1).astype("uint8")


@lru_cache(None)
def font(size, bold=False, latin=False):
    candidates = ([
        ("/System/Library/Fonts/Avenir Next.ttc", 0 if bold else 5),
        ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf", 0),
    ] if latin else []) + [
        ("/System/Library/Fonts/Hiragino Sans GB.ttc", 2 if bold else 0),
        ("/usr/share/fonts/opentype/noto/NotoSansCJK-" + ("Bold" if bold else "Regular") + ".ttc", 2),
        ("msyhbd.ttc" if bold else "msyh.ttc", 0)]
    for path, idx in candidates:
        try:
            return ImageFont.truetype(path, size, index=idx)
        except OSError:
            pass
    raise OSError("Install Noto Sans CJK for Chinese labels")


def plane(a, coords, target, axis):
    # Interpolate only between fluid samples. At a solid boundary use the nearer
    # cell's mask, so speed does not bleed into or darken the body silhouette.
    f = np.moveaxis(a, axis, -1)
    mask = np.isfinite(f[..., 3, :])
    den = interpolate(mask, coords, target)
    vel = interpolate(f[..., :3, :], coords, target) / np.maximum(den[..., None], 1e-6)
    return vel, mask[..., np.abs(coords-target).argmin()]


def texture(vec, fluid, side, rect, size):
    """Draw a colored, masked speed field with short in-plane direction arrows."""
    W, H = size
    def resample(a, method=Image.Resampling.BILINEAR):
        src = Image.fromarray(a[::-1].astype(np.float32))
        return np.asarray(src.resize(size, method, rect))

    valid = resample(fluid, Image.Resampling.NEAREST) > 0
    den = np.maximum(resample(fluid), 1e-6)
    speed = resample(np.linalg.norm(vec, axis=-1) * fluid) / den
    img = Image.fromarray(colormap(speed))
    # A regular vector grid: color shows 3-D speed, direction uses the 2-D projection.
    u, v = (resample(vec[..., k] * fluid) / den for k in (0, 1 if side else 2))
    arrows = Image.new("RGBA", (W, H))
    dr = ImageDraw.Draw(arrows)
    for j in range(32, H - 14, 56):
        for i in range(38, W - 16, 80):
            n = np.hypot(u[j, i], v[j, i])
            if n < 1 or not valid[j, i]:
                continue
            dx, dy = u[j, i]/n, -v[j, i]/n
            l = 6 + min(n * .26, 18)
            c = (7, 21, 42, 122) if speed[j, i] >= 40 else (244, 251, 255, 166)
            def point(s, t=0):
                return (i + dx*s - dy*t, j + dy*s + dx*t)
            dr.line([point(-l), point(l)], c, 2)
            dr.line([point(l-7, -4), point(l), point(l-7, 4)], c, 2)
    img.paste(arrows, mask=arrows)
    mask = Image.fromarray(np.uint8(~valid)*255)
    img.paste("#f4faff", mask=mask.filter(ImageFilter.MaxFilter(5)))
    img.paste(INK, mask=mask)
    return img


def plot(m, a, axes, stats, output):
    h = m["h"]
    x, y, z = axes
    x0, x1 = max(-4.5, x[0]-h/2), min(6.5, x[-1]+h/2)
    zlim = min(2., z[-1]+h/2, -z[0]+h/2)
    ymax = min(2., y[-1]+h/2)
    L, W = 124, 2376
    R = L + W
    ppm = W / (x1-x0)
    top_h, side_h = round(2*zlim*ppm), round(ymax*ppm)
    top, side = 334, 334 + top_h + 144
    bottom = side + side_h
    img = Image.new("RGB", (R+64, bottom + 302), INK)
    dr = ImageDraw.Draw(img)

    def label(x, y, s, size=32, color=TITLE, anchor="lm", bold=False):
        dr.text((round(x), round(y)), s, color, font(size, bold, s.isascii()), anchor)

    def xp(x):
        return L + round((x - x0)*ppm)

    label(L, 74, "F1 赛车风洞   /   流速剖面", 60, bold=True)
    inflow = f"{m['Uin']:g} m/s  ·  {3.6*m['Uin']:g} km/h"
    arrow_end = R - font(43, True).getlength(inflow) - 28
    label(arrow_end-149, 78, "来流", 37, MUTED, "rm")
    dr.line((arrow_end-115, 78, arrow_end-12, 78), CYAN, 5)
    dr.polygon([(arrow_end, 78), (arrow_end-25, 66), (arrow_end-25, 90)], CYAN)
    label(R, 76, inflow, 43, TITLE, "rm", True)
    label(L, 191, "流速  (m/s)", 36, bold=True)
    legend_x = L+268
    legend_w = R-legend_x-8
    grad = colormap(np.linspace(0, BINS[-1], legend_w)[None, :])
    img.paste(Image.fromarray(grad).resize((legend_w, 28)), (legend_x, 157))
    for i in range(9):
        xx = legend_x + round(i*legend_w/8)
        dr.line((xx, 185, xx, 195), MUTED, 2)
        label(xx, 218, str(i*10) + ("+" if i == 8 and stats['peak_speed_m_s']>80 else ""), 31, TITLE, "mm")

    for is_side, start, height, coord, lo, hi, title, mark, axis in [
        (False, top, top_h, z, -zlim, zlim, "水平剖面", "y = 0.36 m", "z"),
        (True, side, side_h, y, 0, ymax, "纵向中剖面", "z = 0 m", "y")
    ]:
        vec, fluid = plane(a, z, 0., 0) if is_side else plane(a, y, .36, 1)
        rect = np.clip([(x0 - x[0])/h + .5, (coord[-1]-hi)/h + .5,
                        (x1 - x[0])/h + .5, (coord[-1]-lo)/h + .5],
                       0, [len(x), len(coord)]*2)
        pic = texture(vec, fluid, is_side, tuple(rect), (W, height))
        img.paste(pic, (L, start))
        mid = start-51
        label(L, mid, "02" if is_side else "01", 39, CYAN, bold=True)
        label(L+82, mid, title, 38, bold=True)
        label(L+315, mid, mark, 34, MUTED)
        label(25, start+height/2, axis, 39, TITLE, "mm", True)
        for val in range(int(np.ceil(lo)), int(np.floor(hi))+1):
            ytick = start + (hi-val)*ppm
            label(L-28, ytick, str(val), 31, MUTED, "rm")
            dr.line((L-15, ytick, L, ytick), MUTED, 2)
        end = start + height
        for val in range(int(np.ceil(x0)), int(np.floor(x1))+1):
            u = xp(val)
            dr.line((u, end, u, end+12), MUTED, 2)
            label(u, end+35, str(val), 31, MUTED, "mm")
        label(R, end+36, "x", 37, TITLE, "rm", True)
        for d in STATIONS:
            xmark = xp(REAR_X+d)
            label(xmark, mid, f"车后 {d:g} m", 32, TITLE, "mm")
            a0, a1 = start+round((hi-1)*ppm), end if is_side else start+round((hi+1)*ppm)
            dr.line((xmark, start-22, xmark, start-2), CYAN, 3)
            for p in range(a0, a1-4, 21):
                dash = (xmark, p, xmark, min(a1, p+11))
                dr.line(dash, INK, 6)
                dr.line(dash, TITLE, 3)
            for pos in (a0, a1):
                dr.ellipse((xmark-7, pos-7, xmark+7, pos+7), TITLE, INK, 3)

    dr.line((L, bottom+80, R, bottom+80), "#37475e", 2)
    label(L, bottom+137, "尾流平均轴向速度", 41, bold=True)
    label(L, bottom+200, "取样范围为横向 ±1 m、高度 0 至 1 m", 31, MUTED)
    for i, row in enumerate(stats["wake"]):
        xx = L + 840 + i*775
        label(xx, bottom+140, f"车后 {row['distance_from_rear_m']:g} m", 33, MUTED)
        label(xx+192, bottom+140, f"{row['mean_u_m_s']:.1f} m/s", 48, CYAN, bold=True)
        label(xx, bottom+202, f"相对来流的速度亏损  {row['deficit_percent']:.1f}%", 32, TITLE)
    label(L, bottom+264, "坐标单位为米。箭头表示平面内的速度方向，虚线标出尾流取样截面，黑色区域为车体网格。", 26, MUTED)
    if "time" in m:
        label(R, bottom+264, f"t = {m['time']:.3f} s     /     h = {h*1000:g} mm", 29, MUTED, "rm")
    output.parent.mkdir(parents=True, exist_ok=True)
    img.save(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1] / "v2")
    args = parser.parse_args()
    meta, field, axes = load(args.root)
    result = checks(meta, field, axes)
    model_file=args.root / 'data/model.json'
    if model_file.exists():
        model=json.loads(model_file.read_text())
        if model.get("version")==4:
            # Cell-centre velocities on cut cells are decoded for viewing. Their
            # unweighted sum is not a conservative flux; use the MAC faces.
            result['max_unweighted_cell_plane_difference']=result.pop('max_plane_relative_error')
            result['max_face_plane_relative_error']=model['max_face_plane_relative_error']
    text = json.dumps(result, indent=2, allow_nan=False)
    print(text)
    (args.root / "data/metrics.json").write_text(text + "\n")
    plot(meta, field, axes, result, args.root / "output/sections.png")
