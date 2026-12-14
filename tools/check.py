"""Small regression tests and conservation checks for an existing case."""
from pathlib import Path
import csv, json, subprocess, sys, tempfile
import numpy as np

root = Path(__file__).resolve().parents[1]

def read(p):
    m=json.loads((p/'field.json').read_text())
    arr=np.memmap(p/'field.bin', dtype='<f4', mode='r', shape=(m['nz'],m['ny'],m['nx'],4))
    return m,arr

def validate(p):
    m,a=read(p)
    assert not m['empty']
    z=m['nz']//2
    assert np.isfinite(a[...,:3]).all()
    assert np.isnan(a[...,3]).any()
    for d in range(4):
        left,right=a[:z,:,:,d],a[:z-1:-1,:,:,d]
        if d==2:
            right=-right
        assert np.array_equal(left,right,equal_nan=True)
    assert np.all(a[np.isnan(a[...,3]),:3]==0)
    # Flux error uses staggered faces, not reconstructed cell velocities.
    last=list(csv.DictReader((p/'residuals.csv').open()))[-1]
    assert int(last['step'])==m['steps']
    assert float(last['relative_flow_error'])<.001
    assert float(last['rms_div_h_over_U'])<1e-4
    assert float(last['max_div_h_over_U'])<.003
    assert m['Uin'] < float(last.get('peak_ms',last.get('peak_flux_over_h2'))) < 2*m['Uin']
    if '--v4' in sys.argv:
        model=json.loads((p/'model.json').read_text())
        assert model['cut_faces_half']>0 and model['max_face_plane_relative_error']<1e-3
        assert np.isfinite(a[...,3][~np.isnan(a[...,3])]).all()
    print('OK',p.name,'steps',m['steps'],'flux error',last['relative_flow_error'],'divergence RMS',last['rms_div_h_over_U'])

with tempfile.TemporaryDirectory() as t:
    p=Path(t)
    def run(steps,*flags):
        subprocess.run([str(root/('solver-v4' if '--v4' in sys.argv else 'solver-v3' if '--v3' in sys.argv else 'solver')),'8',str(steps),'50',str(p),*flags],
                       check=True,stdout=subprocess.DEVNULL)
    run(10,'empty')
    m,arr=read(p)
    assert m['empty'] and (arr==np.array([50,0,0,0])).all()
    del arr
    print('OK uniform empty tunnel')
    run(300)
    validate(p)
if '--smoke' not in sys.argv:
    validate(root/('v4' if '--v4' in sys.argv else 'v3' if '--v3' in sys.argv else 'v2')/'data')
