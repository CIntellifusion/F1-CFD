"""Matched, serial 25° runs. Wall times include process creation, initialization and I/O."""
import json, resource, statistics, subprocess, tempfile, time
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
def cpu():
    r=resource.getrusage(resource.RUSAGE_CHILDREN)
    return r.ru_utime+r.ru_stime
def measure(name,directory):
    exe=(ROOT/'v3' if name=='V3' else HERE)/'benchmark'
    args=['15','.000015',str(directory),'25','.30','6']
    t0,c0=time.perf_counter(),cpu()
    subprocess.run([str(exe)]+args,cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
    wall,c=time.perf_counter()-t0,cpu()-c0
    m=json.loads((directory/'run.json').read_text())
    assert (m['steps'],m['updates'],m['samples'],m['h'],m['angle'],m['nu'])==(1392,1452,232,0.015,25,1.5e-5)
    assert ('cut_faces' in m)==(name=='V4')
    return dict(version=name,elapsed_s=wall,cpu_s=c,internal_s=m['wall_seconds'])
def main():
    with tempfile.TemporaryDirectory() as tmp:
        runs=[]
        for i,name in enumerate(['V3','V4','V4','V3']):
            r=measure(name,Path(tmp)/str(i))
            runs.append(r)
            print(r,flush=True)
    out=dict(angle=25,h_mm=15,t_star=6,updates=1452,runs=runs)
    for k in ('elapsed_s','cpu_s','internal_s'):
        m={v:statistics.mean(r[k] for r in runs if r['version']==v) for v in ('V3','V4')}
        out[k]={**m,'relative_change':m['V4']/m['V3']-1}
    (HERE/'results/timing.json').write_text(json.dumps(out,indent=2)+'\n')
    print(out['elapsed_s'])
if __name__=='__main__':main()
