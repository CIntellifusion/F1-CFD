"""Pack the mirrored wind-tunnel snapshot for the browser. Requires NumPy."""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np


def stats(field, meta):
    """Use the original float32 field, before display quantization."""
    h = meta["h"]
    shape = (meta["nx"], meta["ny"], meta["nz"])
    x, y, z = [lo + (np.arange(n) + 0.5) * h for lo, n in zip(meta["origin"], shape)]

    def overlap(coord, lo, hi):
        return np.maximum(0, np.minimum(hi, coord + h / 2) - np.maximum(lo, coord - h / 2))

    # Weight the edge cells by their overlap with the 2 m x 1 m wake window.
    area = overlap(z, -1, 1)[:, None] * overlap(y, 0, 1)[None, :]
    if abs(area.sum() - 2) > 1e-5:
        raise ValueError("Incomplete wake window")
    u = field[..., 0]
    profile = np.einsum("zyx,zy->x", u, area) / area.sum()
    meta["profile"] = np.round(profile, 5).tolist()
    wake = []
    for distance in (1.0, 3.0):
        station = 2.8 + distance
        i = np.searchsorted(x, station)
        alpha = (station - x[i - 1]) / (x[i] - x[i - 1])
        plane = (1 - alpha) * u[..., i - 1] + alpha * u[..., i]
        mean = float((plane * area).sum() / area.sum())
        wake.append(dict(distance_from_rear_m=distance, x_m=station,
                         mean_u_m_s=mean, deficit_percent=100 * (1 - mean / meta["Uin"])))

    # These are cell-centred estimates. The exact face-flux check is in residuals.csv.
    flux = u.sum(axis=(0, 1), dtype=np.float64) * h ** 2
    if flux[0] <= 0:
        raise ValueError("Non-positive inlet flux")
    speed2 = np.einsum("...i,...i->...", field[..., :3], field[..., :3])
    k, j, i = np.unravel_index(speed2.argmax(), speed2.shape)
    solid = int(np.isnan(field[..., 3]).sum())
    return dict(fluid_cells=speed2.size - solid, solid_cells=solid,
                peak_speed_m_s=float(np.sqrt(speed2[k, j, i])),
                peak_speed_xyz_m=[x[i], y[j], z[k]],
                inlet_cell_flux_m3_s=flux[0], outlet_cell_flux_m3_s=flux[-1],
                inlet_outlet_relative_error=abs(flux[-1] - flux[0]) / flux[0],
                max_plane_relative_error=float(np.abs(flux - flux[0]).max() / flux[0]),
                wake_window_m={"y": [0, 1], "z": [-1, 1]}, wake=wake)


def pack(folder):
    meta = json.loads((folder / "field.json").read_text())
    meta["model"] = json.loads((folder / "model.json").read_text())
    field = np.memmap(folder / "field.bin", dtype="<f4", mode="r").reshape(
        meta["nz"], meta["ny"], meta["nx"], 4)
    if not np.isfinite(field[..., :3]).all() or np.isinf(field[..., 3]).any():
        raise ValueError("Invalid velocity or pressure")

    # Send only half of the symmetric near-car field. Delta coding is along x.
    cy = int(np.ceil(2.4 / meta["h"]))
    cz = int(np.ceil(2.65 / meta["h"]))
    mid = meta["nz"] // 2
    view = field[mid:mid + cz, :cy]
    meta.update(viewNY=cy, viewNZ=cz)
    meta["metrics"] = stats(field, meta)
    with (folder / "view.gz").open("wb") as file, gzip.GzipFile(
            fileobj=file, mode="wb", compresslevel=5, mtime=0) as out:
        for i, scale in enumerate((20.0, 20.0, 20.0, 1.0)):
            values = np.rint(view[..., i] * scale)
            if np.nanmin(values) <= -32768 or np.nanmax(values) > 32767:
                raise ValueError("Value outside the viewer's int16 range")
            values[np.isnan(values)] = -32768  # solid pressure sentinel
            encoded = values.astype("<i2")
            encoded[..., 1:] -= encoded[..., :-1].copy()
            out.write(encoded.tobytes())
    (folder / "view.json").write_text(json.dumps(meta, indent=2, allow_nan=False))
    print(f"Viewer input: {folder}/view.json and {folder}/view.gz")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path, default=Path("scratch/run"))
    pack(parser.parse_args().folder)
