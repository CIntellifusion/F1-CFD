"""Build the static project page from the checked-in results."""
from pathlib import Path
from base64 import b64encode
from hashlib import sha256
from shutil import copyfile
import math
import csv
import json
import subprocess
import sys

SITE = Path(__file__).resolve().parent
ROOT = SITE.parent
OUT = ROOT / "docs"
V4 = ROOT / "ahmed/v4/results"
V3 = ROOT / "ahmed/v3/results"
COLUMNS = ("Cd_exp", "Cd_surface", "Cd_bias_pct", "U_rmse_m_s", "U_rel_L2_pct",
           "RMSE_80", "RMSE_200", "RMSE_500")
CASES = [(25, 10), (25, 12), (25, 15), (35, 15)]


def read(p):
    return json.loads(p.read_text(encoding="utf8"))


def benchmark():
    # The V3 column is common to two independently saved comparison runs.
    rows = {}
    for version, folder, key in [(3, V3, "case"), (4, V4, "version")]:
        with (folder / "scores.csv").open(newline="", encoding="utf8") as fh:
            for row in csv.DictReader(fh):
                pair = int(row["angle_deg"]), int(row["h_mm"])
                if pair not in CASES or row[key] not in (f"V{version-1}", f"V{version}"):
                    raise ValueError("Unexpected benchmark run")
                k = (*pair, row[key])
                data = {c: float(row[c]) for c in COLUMNS}
                if k in rows and any(not math.isclose(data[c], rows[k][c], rel_tol=1e-12) for c in COLUMNS):
                    raise ValueError(f"Cannot match V3 archives for {pair}")
                if not math.isclose(data["U_rmse_m_s"]**2,
                                    sum(data[f"RMSE_{s}"]**2 for s in (80,200,500))/3,
                                    rel_tol=1e-11):
                    raise ValueError("Inconsistent per-plane RMSE")
                rows[k] = data
    payload = []
    with (OUT / "benchmark.csv").open("w", newline="", encoding="utf8") as f:
        out = csv.writer(f)
        out.writerow(("angle_deg", "h_mm", "version", *COLUMNS))
        for a, h in CASES:
            result = []
            for v in ("V2", "V3", "V4"):
                row = rows[(a,h,v)]
                out.writerow((a,h,v,*row.values()))
                result.append(row)
            if len({r["Cd_exp"] for r in result}) != 1:
                raise ValueError("Mismatched experimental Cd")
            payload.append(result)
    return payload


def main():
    OUT.mkdir(exist_ok=True)
    (OUT / "fonts").mkdir(exist_ok=True)
    subprocess.run([sys.executable,"tests/snapshot.py"],check=True,cwd=ROOT)
    for name in ["mark.svg","app.js","style.css","fonts/OFL.txt",
                 "fonts/archivo-latin-standard-normal.woff2","fonts/archivo-latin-standard-italic.woff2"]:
        copyfile(SITE/name, OUT/name)
    copyfile(V4/"timing.json", OUT/"timing.json")
    copyfile(SITE/"media/tour.mp4", OUT/"tour.mp4")
    copyfile(ROOT/"v4/output/sections.png", OUT/"sections.png")
    for name in ("poster.jpg", "poster-small.jpg"):
        if (SITE/"media"/name).exists() or "--preview" not in sys.argv:
            copyfile(SITE/"media"/name, OUT/name)
    provenance = read(SITE/"slices/provenance.json")
    for v in ("v3","v4"):
        p = SITE/f"slices/{v}.png"
        if sha256(p.read_bytes()).hexdigest() != provenance["inputs"][v]["png_sha256"]:
            raise ValueError("Slice does not match provenance")
        copyfile(p, OUT/p.name)
    scores = benchmark()
    results = dict(scores=scores, time=read(V4/"timing.json"),
                   wake=[read(ROOT/f"v{v}/data/metrics.json")["wake"] for v in (3,4)])
    data = json.dumps(results,allow_nan=False,separators=(",",":"))
    meta = json.dumps(read(ROOT/"v4/data/view.json"), allow_nan=False,separators=(",",":"))
    (OUT/"results.js").write_text(f"window.RESULTS={data};window.META={meta};\n")
    field = b64encode((ROOT/"v4/data/view.gz").read_bytes()).decode("ascii")
    (OUT/"field.js").write_text("document.getElementById('data').textContent='"+field+"';\n")
    subprocess.run(["node","site/bundle.mjs"],cwd=ROOT,check=True)
    html = (SITE/"index.html").read_text()
    summary = "<p>25° · 10 mm　/　实测 Cᴅ 0.299</p><p>" + "　·　".join(
        f"V{i}　Cᴅ {r['Cd_surface']:.5f}　RMSE {r['U_rmse_m_s']:.2f} m/s"
        for i,r in enumerate(scores[0],2)) + "</p>"
    (OUT/"index.html").write_text(html.replace("<!--INITIAL-->",summary))
    credits = (ROOT/"THIRD_PARTY.md").read_text() + "\n" + (SITE/"fonts/OFL.txt").read_text()
    (OUT/"credits.txt").write_text(credits)
    print("Built",OUT/"index.html")


if __name__ == "__main__":
    main()
