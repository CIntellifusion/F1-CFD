"""Check a uniform empty tunnel and the mirrored F1 field on a small grid."""

import csv
import gzip
import json
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np


def run(folder, case, steps):
    subprocess.run(["./scratch/solver", "8", str(steps), "50", str(folder), case],
                   check=True, stdout=subprocess.DEVNULL)
    field = np.fromfile(folder / "field.bin", dtype="<f4").reshape(80, 40, 176, 4)
    with (folder / "residuals.csv").open() as file:
        last = list(csv.DictReader(file))[-1]
    assert int(last["step"]) == steps
    assert float(last["relative_flow_error"]) < 1e-3
    assert float(last["rms_div_h_over_U"]) < 1e-4
    assert float(last["max_div_h_over_U"]) < 3e-3
    return field


with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp)
    empty = run(path, "empty", 10)
    assert (empty == [50, 0, 0, 0]).all()
    print("PASS uniform inflow with moving ground")

    car = run(path, "car", 300)
    assert np.isfinite(car[..., :3]).all()
    assert not np.isinf(car[..., 3]).any()
    solid = np.isnan(car[..., 3])
    assert solid.any() and (car[solid, :3] == 0).all()
    # The cross-stream component reverses sign across the symmetry plane.
    np.testing.assert_array_equal(car[:40], car[:39:-1] * [1, 1, -1, 1])
    print("PASS symmetry, solid mask and mass conservation")

    subprocess.run([sys.executable, "tools/pack.py", str(path)], check=True)
    meta = json.loads((path / "view.json").read_text())
    with gzip.open(path / "view.gz") as file:
        size = 4 * 2 * meta["nx"] * meta["viewNY"] * meta["viewNZ"]
        assert len(file.read()) == size
    assert 50 < meta["metrics"]["peak_speed_m_s"] < 100
    print("PASS viewer cache")
