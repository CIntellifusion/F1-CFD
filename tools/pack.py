"""Lossy visual cache. Full-precision data always used for measurements."""
import numpy as np
import gzip,json,sys
from pathlib import Path
p=Path(__file__).resolve().parents[1]/('v4' if '--v4' in sys.argv else 'v3' if '--v3' in sys.argv else 'v2')/'data'
m=json.loads((p/'field.json').read_text())
if '--v3' in sys.argv or '--v4' in sys.argv:m['model']=json.loads((p/'model.json').read_text())
a=np.memmap(p/'field.bin',dtype='<f4',mode='r',shape=(m['nz'],m['ny'],m['nx'],4))
y=int(np.ceil(2.4/m['h']))
z=int(np.ceil(2.65/m['h']))
q=a[m['nz']//2:m['nz']//2+z,:y,:,:]
with open(p/'view.gz','wb') as file, gzip.GzipFile(fileobj=file, mode='wb',compresslevel=5,mtime=0) as dst:
    for i,factor in enumerate([20.,20.,20.,1.]):
        r=np.rint(q[...,i]*factor)
        if i==3: r[np.isnan(r)]=-32768
        if r.max()>32767 or r.min()<-32768: raise ValueError('range')
        r=r.astype('<i2')
        r[...,1:]-=r[...,:-1].copy()
        dst.write(r.tobytes())
# Compute the cross-sectional mean on the original grid before visual quantization.
def overlap(dim,lo,hi):
    left=m['origin'][dim]+m['h']*np.arange(m[('nx','ny','nz')[dim]])
    return np.maximum(0.,np.minimum(left+m['h'],hi)-np.maximum(left,lo))
area=overlap(2,-1.,1.)[:,None]*overlap(1,0.,1.)[None,:]
assert abs(area.sum()-2)<1.e-5
profile=np.einsum('zyx,zy->x',a[...,0],area)/area.sum()
m.update(viewNY=y,viewNZ=z,profile=np.round(profile,5).tolist(),
         metrics=json.loads((p/'metrics.json').read_text()))
x=m['origin'][0]+(np.arange(m['nx'])+.5)*m['h']
for station in m['metrics']['wake']:
    assert abs(np.interp(station['x_m'],x,profile)-station['mean_u_m_s'])<1.e-5
(p/'view.json').write_text(json.dumps(m,ensure_ascii=False,indent=2))
