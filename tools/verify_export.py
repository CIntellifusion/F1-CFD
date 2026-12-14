"""Check VTI metadata, offsets, zlib blocks, and all samples using stdlib + NumPy."""
from pathlib import Path
import xml.etree.ElementTree as ET
import struct, zlib, json
import numpy as np
import sys
root=Path(__file__).resolve().parents[1]/('v4' if '--v4' in sys.argv else 'v3' if '--v3' in sys.argv else 'v2')
m=json.loads((root/'data/field.json').read_text())
raw=np.memmap(root/'data/field.bin',dtype='<f4',mode='r').reshape(-1,4)
with (root/'output/field.vti').open('rb') as f:
    prefix=f.read(16384)
    payload=prefix.index(b'\n_')+2
    xml=ET.fromstring(prefix[:payload-1]+b'</AppendedData></VTKFile>')
    grid=xml.find('ImageData')
    assert xml.attrib['compressor']=='vtkZLibDataCompressor'
    bounds=list(map(int,grid.attrib['WholeExtent'].split()))
    assert bounds==[0,m['nx']-1,0,m['ny']-1,0,m['nz']-1]
    assert np.allclose(list(map(float,grid.attrib['Origin'].split())),np.array(m['origin'])+m['h']/2)
    assert np.allclose(list(map(float,grid.attrib['Spacing'].split())),m['h'])
    arrays=grid.findall('Piece/PointData/DataArray')
    assert [a.attrib['Name'] for a in arrays]==['U_m_s','p_Pa','Solid']
    expected=[raw[:,:3],raw[:,3],np.isnan(raw[:,3]).astype('uint8')]
    for elem,a in zip(arrays,expected):
        f.seek(payload+int(elem.attrib['offset']))
        n,chunk,last=struct.unpack('<III', f.read(12))
        sizes=struct.unpack('<'+'I'*n,f.read(n*4))
        buf=memoryview(np.ascontiguousarray(a)).cast('B')
        assert (n-1)*chunk+(last or chunk)==len(buf)
        for i,size in enumerate(sizes):
            block=zlib.decompress(f.read(size))
            assert block==buf[i*chunk:(i+1)*chunk]
        print('Matched all bytes',elem.attrib['Name'],a.shape)
