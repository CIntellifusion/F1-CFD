#!/usr/bin/env python3
"""Export the two aligned horizontal velocity slices used by the page.

Run `python3 site/slices.py` after both F1 simulations, or supply --root DIR
where DIR contains v3/data and v4/data. The public source snapshot keeps
these PNGs and a provenance manifest in place of the large raw fields.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re

import numpy as np
from PIL import Image

SITE = Path(__file__).resolve().parent
PROJECT = SITE.parent
X, Z, Y = (-4.38, 6.66), (-2.14, 2.14), 0.36
SIZE = (1656, 642)  # 150 px/m on both axes
SOLID = "07111d"


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def color_stops():
    js = (PROJECT / "web/field.js").read_text(encoding="utf-8")
    ramp = re.search(r"export const stops\s*=\s*\[(.*?)\];", js, re.S)[1]
    pairs = re.findall(r"\[\s*([0-9.]+)\s*,\s*0x([a-fA-F0-9]{6})\s*\]", ramp)
    values = [float(v) for v, _ in pairs]
    if values != [0, 15, 30, 45, 50, 60, 70, 80]:
        raise ValueError("Review page legend after changing the WebGL speed ramp")
    return values, [c for _, c in pairs]


def sample_plan(data, meta):
    """Same plan view as web/sections.js. Sample before RGB conversion."""
    nx, ny, nz = [meta[k] for k in ("nx", "ny", "nz")]
    raw = np.memmap(data, dtype="<f4", mode="r").reshape(nz, ny, nx, 4)

    def axis(lo, hi, count, dim):
        # Pixel centers and cell centers both sit half a pitch from the edge.
        coord = lo + (np.arange(count) + 0.5) * ((hi - lo) / count)
        q = (coord - meta["origin"][dim]) / meta["h"] - 0.5
        if q.min() < 0 or q.max() >= (nx, ny, nz)[dim] - 1:
            raise ValueError("Requested section outside the stored cell centers")
        return q

    x = axis(*X, SIZE[0], 0)[None, :]
    y = axis(Y, Y, 1, 1)[0]
    z = axis(*Z, SIZE[1], 2)[:, None]
    i, j, k = (np.floor(q).astype(int) for q in (x, y, z))
    f, g, s = x - i, y - j, z - k
    # A NaN in pressure marks a solid cell. Its velocity is not a fluid datum.
    nearest = raw[k + (s > .5), j + (g > .5), i + (f > .5), 3]
    fluid = np.isfinite(nearest)
    weights = np.zeros_like(nearest, dtype=np.float64)
    velocity = np.zeros((*nearest.shape, 3), dtype=np.float64)
    for dz, wz in enumerate((1 - s, s)):
        for dy, wy in enumerate((1 - g, g)):
            for dx, wx in enumerate((1 - f, f)):
                cells = raw[k + dz, j + dy, i + dx]
                w = wx * wy * wz * np.isfinite(cells[..., 3])
                velocity += w[..., None] * cells[..., :3]
                weights += w
    if not np.all(weights[fluid] > 0):
        raise ValueError("Fluid pixel has no supporting samples")
    speed = np.linalg.norm(velocity, axis=2) / np.where(fluid, weights, 1)
    if not np.isfinite(speed[fluid]).all():
        raise ValueError("Nonfinite fluid velocity")
    return speed, fluid


def export(root):
    out = SITE / "slices"
    out.mkdir(exist_ok=True)
    values, colors = color_stops()
    rgb = np.array([list(bytes.fromhex(hex_color)) for hex_color in colors])
    provenance = {
        "pixel_dimensions": SIZE,
        "x_left_to_right_m": X, "z_top_to_bottom_m": Z, "y_m": Y,
        "sampling": "Magnitude of trilinear velocity at pixel centers. "
                    "Renormalize weights over fluid neighbors and mask by nearest cell.",
        "speed_m_s_srgb": list(zip(values, colors)), "solid_srgb": SOLID,
        "inputs": {},
    }
    for version in ("v3", "v4"):
        folder = root / version / "data"
        data = folder / "field.bin"
        meta = json.loads((folder / "field.json").read_text())
        if json.loads((folder / "model.json").read_text())["version"] != int(version[1:]):
            raise ValueError(f"Unexpected model in {folder}")
        grid = {key: meta[key] for key in
                ("nx", "ny", "nz", "origin", "h", "time", "Uin", "nuEff", "steps", "dt")}
        if meta["empty"] or provenance.setdefault("common_conditions", grid) != grid:
            raise ValueError("The inputs must be matched F1 cases")
        speed, fluid = sample_plan(data, meta)
        channels = [np.interp(speed, values, channel) for channel in rgb.T]
        pixels = np.floor(np.stack(channels, axis=2) + .5).astype(np.uint8)
        pixels[~fluid] = list(bytes.fromhex(SOLID))
        image = out / f"{version}.png"
        Image.fromarray(pixels).save(image, optimize=True)
        provenance["inputs"][version] = {
            "field_bin_sha256": digest(data), "png_sha256": digest(image),
            "solid_pixels": int((~fluid).sum()), "speed_max_m_s": float(speed[fluid].max()),
        }
        print(image, SIZE)
    (out / "provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=PROJECT)
    export(parser.parse_args().root)
