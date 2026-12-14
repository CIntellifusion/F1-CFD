#!/usr/bin/env python3
"""Restore and verify local ERCOFTAC Case 082 measurements (25-degree case).

Only missing files are fetched. See README.md for provenance, axis conventions
and exact mappings. Run with --check for offline verification.
"""
import argparse
import hashlib
import io
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen
import numpy as np

ROOT = Path(__file__).resolve().parent
OFFICIAL = 'http://cfd.mace.manchester.ac.uk/ercoftac/lib/exe/fetch.php?media=cdata:case082:'
MIRROR = ('https://raw.githubusercontent.com/yalcinkayaefe0/ahmed-body-cfd/'
          'ad8d92ef223d9284567f7887bff44e2b78bdec87/data/ercoftac/')
# Local names, original filenames, tabular shape and checksums of primary data.
FILES = {
    'ahmed-front-geo.dat': ('ahmed-front-geo.dat', (20000, 3), '0a392b20eb362d5115fa8a1302e81be6b5d65697f27182ce0495f2aa36aa133e'),
    'xp080-yz.dat': ('ahmed-25-xp080-yz.dat', (840, 18), '390e8b0dd1f93416eb1f5f4d481c79932a0dca49aa7f3925815ddb6271162a6b'),
    'xp200-yz.dat': ('ahmed-25-xp200-yz.dat', (840, 18), 'fc345a0a254c907fd4bfd7aa26dce1138d1d4ad1353d22e42265d72bfce9a202'),
    'xp500-yz.dat': ('ahmed-25-xp500-yz.dat', (840, 18), 'a10c83ab62d9956f96abcb7878fe5433e385191074b7606a774af90c222c0184'),
    'inlet-y000.dat': ('inlet-y000.dat', (31, 18), '7abfa61234847151d8f446327017f231dd169833d75513c06354b9d3d01bbcde'),
    'inlet-y200.dat': ('inlet-y200.dat', (31, 18), '4ad81c4f6a2e772bfac40e9bb2331e8d2ad7e88a00d0719f71550fee8210a233'),
    'inlet-y400.dat': ('inlet-y400.dat', (31, 18), '01669bc423cc769aee0554027afbdd9b35ae4d0c37eabe5a3c35e257dddf0103'),
    'press.dat': ('ahmed-25-press.dat', (433, 4), '3debdf04655318dca319f98c216a4e38c239bef9581cba814276c90cdb712fbb'),
    'y000-whole.dat': ('ahmed-25-y000-whole.dat', (738, 18), '46a29dd22ecc6ecb5b42f71ea4c31efdc8a27043f9ce97617e06d16dbd91096e'),
}

def verified(name, buf):
    _, shape, sha = FILES[name]
    if hashlib.sha256(buf).hexdigest() != sha:
        raise ValueError(f'{name}: SHA-256 differs from the original Case 082 file')
    vals = np.loadtxt(io.BytesIO(buf))
    if vals.shape != shape or not np.isfinite(vals).all():
        raise ValueError(f'{name}: invalid columns, rows or non-finite data')
    if name.startswith('xp'):
        # For the three wake planes all 35 x 24 experimental nodes are unique.
        x, lateral, height = vals[:, :3].T
        if not (np.all(x == int(name[2:5])) and len(np.unique(lateral)) == 35
                and len(np.unique(height)) == 24 and np.sum(lateral == 0) == 24
                and np.unique(vals[:, 1:3], axis=0).shape[0] == 840):
            raise ValueError(f'{name}: inconsistent station or measurement grid')
    return vals

def fetch(name):
    original = FILES[name][0]
    urls = [OFFICIAL + original]
    if name.startswith(('xp', 'y000')):
        urls.append(MIRROR + original)
    failures = []
    for url in urls:
        try:
            with urlopen(url, timeout=25) as response:
                buf = response.read(1024 * 1024)
            verified(name, buf)
            print('Downloaded and verified', url)
            return buf
        except (URLError, OSError, ValueError) as exc:
            failures.append(f'{url}: {exc}')
    raise RuntimeError('\n'.join(failures))

def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--check', action='store_true', help='offline, fail on missing files')
    args.add_argument('--all', action='store_true', help='include inlet, pressure and whole centre plane')
    opts = args.parse_args()
    folder = ROOT / 'raw'
    if not opts.check:
        folder.mkdir(exist_ok=True)
    for name in FILES:
        if not opts.all and not name.startswith(('xp', 'ahmed-front')):
            continue
        file = folder / name
        if not file.exists() and not opts.check:
            buf = fetch(name)
            with file.open('xb') as dst:
                dst.write(buf)
        arr = verified(name, file.read_bytes())
        print(f'OK {name:23} {arr.shape[0]:5} rows x {arr.shape[1]} columns')

if __name__ == '__main__':
    main()
