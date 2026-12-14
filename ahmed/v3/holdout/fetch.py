#!/usr/bin/env python3
"""Fetch and verify the 35-degree LDA holdout measurements, ERCOFTAC 082.

The on-disk files preserve the original *descending* y station order.
aligned() returns a new array sorted by increasing (x, y, z) for comparison
with the 25-degree benchmark probe coordinates.
"""
import argparse
import hashlib
import io
from pathlib import Path
from urllib.request import urlopen
import numpy as np

ROOT = Path(__file__).resolve().parent
URL = 'http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:ahmed-35-'
FILES = {
    'xp080-yz.dat': 'b24d357572c49103aedddcd222c9240f4645bdfd1033f344f8b0729d7e487df0',
    'xp200-yz.dat': '9c88c48e5c5ed704708aef5d08e4f8a1392a93c0bb14f0832e046bcc584f7152',
    'xp500-yz.dat': '5a822c6bf8dcc91cf995edfd848506a15f4eecd0896123d24e8e94711c5bc594',
}


def verified(name, buf):
    """Check provenance and coordinates. Return the 840 x 18 raw source array."""
    if hashlib.sha256(buf).hexdigest() != FILES[name]:
        raise ValueError(f'{name}: invalid SHA-256 for the 35 degree measurement.')
    data = np.loadtxt(io.BytesIO(buf))
    if data.shape != (840, 18) or not np.isfinite(data).all():
        raise ValueError(f'{name}: invalid dimensions or missing values.')
    y = np.r_[400, 350, np.arange(300, -301, -20), -350, -400]
    z = np.r_[28, np.arange(38, 439, 20), 488, 538]
    station = int(name[2:5])
    if (not np.all(data[:, 0] == station)
            or not np.array_equal(data[:, 1], np.repeat(y, len(z)))
            or not np.array_equal(data[:, 2], np.tile(z, len(y)))):
        raise ValueError(f'{name}: inconsistent sampling grid.')
    return data


def aligned():
    """Return 2,520 rows in ascending x, then y, then z (25-degree case order)."""
    blocks = [verified(name, (ROOT / 'raw' / name).read_bytes()) for name in FILES]
    obs = np.concatenate(blocks)
    return obs[np.lexsort((obs[:, 2], obs[:, 1], obs[:, 0]))]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='offline integrity check only')
    opts = parser.parse_args()
    folder = ROOT / 'raw'
    if not opts.check:
        folder.mkdir(exist_ok=True)
    for name in FILES:
        file = folder / name
        if not opts.check and not file.exists():
            with urlopen(URL + name, timeout=40) as response:
                buf = response.read(512 * 1024)
            verified(name, buf)
            with file.open('xb') as dst:
                dst.write(buf)
        data = verified(name, file.read_bytes())
        count = int(np.count_nonzero(data[:, 3] < 0))
        print(f'OK {name}  {len(data)} sites, {count} negative mean U')


if __name__ == '__main__':
    main()
