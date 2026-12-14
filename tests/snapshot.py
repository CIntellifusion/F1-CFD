"""Offline consistency checks for the release, without re-scoring laboratory data."""
import csv
import gzip
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BENCHMARK = ROOT / "ahmed" / "v4" / "results"
BASELINE = ROOT / "ahmed" / "v3" / "results"
BASELINE_ID = "55eb67df5e57b242a10ec6ba164aeba086acd8e3fba0c40b4ffa3183c55a4df9"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check_baseline():
    manifest = BASELINE / "manifest.sha256"
    require(hashlib.sha256(manifest.read_bytes()).hexdigest() == BASELINE_ID, "Unknown baseline")
    lines = manifest.read_text(encoding="utf-8").splitlines()
    for line in lines:
        digest, name = line.split(None, 1)
        require(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == digest, name)
    print(f"PASS baseline integrity ({len(lines)} files)")


def check_scores():
    pairs = read(BENCHMARK / "paired.json")
    baseline = read(BASELINE / "paired.json")
    require(set(pairs) == {"air10", "air12", "air15", "check35"}, "Case list changed")
    with (BENCHMARK / "scores.csv").open(newline="", encoding="utf-8") as f:
        scores = list(csv.DictReader(f))
    require(len(scores) == 8, "Expected four pairs")
    for name, pair in pairs.items():
        angle, mesh, ref = pair["angle"], pair["mm"], pair["reference_Cd"]
        require(pair["V3"]["drag"]["cd_surface"] == baseline[name]["V3"]["drag"]["cd_surface"],
                f"{name} V3 drag changed")
        require(pair["V3"]["wake"]["all"]["rmse_m_s"] == baseline[name]["V3"]["wake"]["all"]["rmse_m_s"],
                f"{name} V3 RMSE changed")
        for version in ("V3", "V4"):
            run = pair[version]
            wake = run["wake"]
            row, = [s for s in scores if (int(s["angle_deg"]), int(s["h_mm"]), s["version"]) ==
                    (angle, mesh, version)]
            expected = {"Cd_exp": ref, "Cd_surface": run["drag"]["cd_surface"],
                        "Cd_bias_pct": 100 * (run["drag"]["cd_surface"] - ref) / ref,
                        "U_rmse_m_s": wake["all"]["rmse_m_s"], "U_rel_L2_pct": 100 * wake["all"]["rel_L2"]}
            mse = 0.
            for plane in ("80", "200", "500"):
                require(wake[plane]["points"] == 840, f"{name} {plane} mm point count")
                expected["RMSE_" + plane] = wake[plane]["rmse_m_s"]
                mse += wake[plane]["rmse_m_s"] ** 2 / 3
            require(wake["all"]["points"] == 2520 and math.isclose(mse, expected["U_rmse_m_s"] ** 2),
                    f"{name} pooled RMSE")
            for key, value in expected.items():
                require(math.isclose(float(row[key]), value, rel_tol=1e-12), f"{name} {version} {key}")
    print("PASS V3/V4 scores, station counts and pooled RMSE (4 cases)")


def check_f1():
    keys = ("nx", "ny", "nz", "origin", "h", "time", "Uin", "nuEff", "steps", "dt")
    reference = read(ROOT / "v3/data/field.json")
    for version in (3, 4):
        folder = ROOT / f"v{version}" / "data"
        view = read(folder / "view.json")
        require(not view["empty"] and all(view[key] == reference[key] for key in keys),
                "V3 and V4 must use matching F1 inputs")
        require(view["model"] == read(folder / "model.json"), "Wrong model")
        require(view["metrics"] == read(folder / "metrics.json"), "Stale F1 statistics")
        for k, value in read(folder / "field.json").items():
            require(view[k] == value, f"V{version} view metadata {k}")
        require(view["model"]["version"] == version and len(view["profile"]) == view["nx"],
                "Wrong field version or profile length")
        for window in view["metrics"]["wake"]:
            position = (window["x_m"] - view["origin"][0]) / view["h"] - 0.5
            i = math.floor(position)
            t = position - i
            u = (1 - t) * view["profile"][i] + t * view["profile"][i + 1]
            require(abs(u - window["mean_u_m_s"]) < 1e-5, f"V{version} wake profile")
    # Only the V4 cache ships in this codebase. Decoding also verifies gzip CRC.
    with gzip.open(ROOT / "v4/data/view.gz", "rb") as f:
        expected_size = 4 * 2 * view["viewNY"] * view["viewNZ"] * view["nx"]
        require(len(f.read(expected_size + 1)) == expected_size, "Wrong cache size")
    print("PASS F1 field metadata, wake statistics and V4 visualization cache")


if __name__ == "__main__":
    check_baseline()
    check_scores()
    check_f1()
