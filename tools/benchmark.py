"""Compare the same F1 solve with serial and parallel z-slice loops."""
from hashlib import sha256
import json
import os
from pathlib import Path
import platform
from statistics import median
import subprocess
from time import perf_counter


def measure():
    path = Path("scratch/bench")
    samples = {"serial": [], "parallel": []}
    order = ["serial", "parallel", "parallel", "serial", "serial", "parallel"]
    args = ["12", "240", "50", str(path), "car", ".30"]
    executables = {"serial": "./scratch/serial", "parallel": "./scratch/solver"}
    digests = set()
    for mode in order:
        start = perf_counter()
        subprocess.run([executables[mode], *args], check=True, stdout=subprocess.DEVNULL)
        elapsed = perf_counter() - start
        samples[mode].append(round(elapsed, 6))
        print(f"{mode}: {elapsed:.3f} s", flush=True)
        # File hashing and metadata validation are outside the timed interval.
        meta = json.loads((path / "field.json").read_text())
        raw = (path / "field.bin").read_bytes()
        grid = [meta[k] for k in ("nx", "ny", "nz")]
        if grid != [264, 60, 120] or len(raw) != 264 * 60 * 120 * 16:
            raise ValueError("Unexpected F1 benchmark grid")
        digests.add(sha256(raw).hexdigest())
    if len(digests) != 1:
        raise ValueError("Serial and parallel fields differ")

    serial, parallel = median(samples["serial"]), median(samples["parallel"])
    mac = platform.system() == "Darwin"
    cpu = (subprocess.check_output(["sysctl", "-n", "machdep.cpu.brand_string"], text=True).strip()
           if mac else platform.processor() or platform.machine())
    return dict(
        cpu=cpu, logical_cpus=os.cpu_count(), backend="GCD" if mac else "OpenMP",
        grid=grid, steps=meta["steps"], updates=meta["updates"], time_s=round(meta["time"], 7),
        commands={k: " ".join([v, *args]) for k, v in executables.items()},
        scope="Process wall time including initialization and output, excluding compilation and packing",
        order=order, serial_s=samples["serial"], parallel_s=samples["parallel"],
        serial_median_s=serial, parallel_median_s=parallel,
        speedup=round(serial/parallel, 5), reduction_pct=round(100*(1-parallel/serial), 4),
        field_sha256=digests.pop(),
    )


if __name__ == "__main__":
    data = measure()
    out = Path("scratch/timing.json")
    out.write_text(json.dumps(data, indent=2) + "\n")
    print(f"{data['speedup']:.2f}× median speedup, identical fields. Results in {out}")
