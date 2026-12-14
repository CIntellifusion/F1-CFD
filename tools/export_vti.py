#!/usr/bin/env python3
"""Export one field.bin to compressed VTK ImageData using only NumPy and stdlib.

The point coordinates coincide with the cell centers, so ParaView's Stream
Tracer can use U_m_s directly. Solid=1 marks a car voxel (p_Pa is NaN there).
"""
import argparse
import json
from pathlib import Path
import zlib

import numpy as np


def encode(array, block_size=32768):
    """VTK zlib header followed by independently compressed binary blocks."""
    raw = memoryview(np.ascontiguousarray(array)).cast("B")
    chunks = [zlib.compress(raw[i:i+block_size], level=3)
              for i in range(0, len(raw), block_size)]
    # A zero remainder indicates that all blocks are full.
    header = np.array([len(chunks), block_size, len(raw) % block_size,
                       *(len(chunk) for chunk in chunks)], dtype="<u4")
    return header.tobytes() + b"".join(chunks)


def export(root, destination):
    meta = json.loads((root / "data/field.json").read_text())
    nx, ny, nz = (meta[d] for d in ("nx", "ny", "nz"))
    snapshot = np.memmap(root / "data/field.bin", mode="r", dtype="<f4")
    a = snapshot.reshape(nz, ny, nx, 4)  # VTK also uses x-fastest order.
    h = meta["h"]
    origin = " ".join(f"{lo + .5*h:.12g}" for lo in meta["origin"])
    extent = f"0 {nx-1} 0 {ny-1} 0 {nz-1}"
    arrays = [("U_m_s", "Float32", 3, a[..., :3]),
              ("p_Pa", "Float32", 1, a[..., 3]),
              ("Solid", "UInt8", 1, np.isnan(a[..., 3]).astype("u1"))]
    offset = 0
    tags, blocks = [], []
    for name, dtype, components, arr in arrays:
        tags.append(f'        <DataArray Name="{name}" type="{dtype}" '
                    f'NumberOfComponents="{components}" format="appended" offset="{offset}"/>')
        blocks.append(encode(arr))
        offset += len(blocks[-1])

    xml = f'''<?xml version="1.0"?>
<VTKFile type="ImageData" version="1.0" byte_order="LittleEndian"
         header_type="UInt32" compressor="vtkZLibDataCompressor">
  <ImageData WholeExtent="{extent}" Origin="{origin}" Spacing="{h} {h} {h}">
    <Piece Extent="{extent}">
      <PointData Vectors="U_m_s" Scalars="p_Pa">
{chr(10).join(tags)}
      </PointData>
      <CellData/>
    </Piece>
  </ImageData>
  <AppendedData encoding="raw">
_'''
    destination.parent.mkdir(parents=True, exist_ok=True)
    with destination.open("wb") as f:
        f.write(xml.encode("ascii"))
        f.writelines(blocks)
        f.write(b"\n  </AppendedData>\n</VTKFile>\n")
    print(f"{destination}  ({nx} x {ny} x {nz}, {destination.stat().st_size/1e6:.2f} MB)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1] / "v2")
    parser.add_argument("-o", "--output", type=Path, help="default: ROOT/output/field.vti")
    args = parser.parse_args()
    export(args.root, args.output or args.root / "output/field.vti")
