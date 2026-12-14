"""Paired validation using the original score definition. No fitted parameters."""
import csv
import json
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = HERE/'results'
sys.path.insert(0,str(ROOT))
import analyze as original
from v3.holdout.fetch import aligned
from analyze import compare, measurements, require, STATIONS

CONFIGS = [
    ('air10',25,10,0.299),
    ('air12',25,12,0.299),
    ('air15',25,15,0.299),
    ('check35',35,15,0.279)
]

def folders(code):
    if code=='check35':
        return (OUT/'old35',OUT/'new35')
    return (ROOT/'results'/code, OUT/code)

def load_data():
    angle25=measurements()
    angle35=aligned()[:,:6]
    require(np.array_equal(angle35[:,:3],angle25[:,:3]),'unmatched station coordinates')
    return {25:angle25,35:angle35}

def score(path,ref,angle,h,cd,version):
    meta=json.loads((path/'run.json').read_text())
    require((meta['angle'],meta['h'],meta['nu'],meta['U'],meta['Aref'],meta['C'],meta['t_star'])==
            (angle,h*.001,1.5e-5,40,.112,.3,12),'configuration mismatch')
    require(abs(meta['pressure_identity_error'])<1.e-7 and meta['nose_rays']>200,'invalid car forces')
    require(meta.get('wall_law')==('Werner-Wengle' if version=='V3' else None),'wrong wall model')
    require(abs(meta['steps']*meta['dt']-.3132)<1.e-6 and meta['steps']==3*meta['discard_steps'],'time mismatch')
    v=np.loadtxt(path/'probes.csv',delimiter=',',skiprows=1)
    require(v.shape==(2520,8) and np.isfinite(v).all() and np.array_equal(v[:,:3],ref[:,:3]),'invalid probes')
    require(np.allclose(v[:,3],v[:,6:].mean(axis=1),atol=2e-7),'two-window reconstruction')
    f=np.genfromtxt(path/'forces.csv',names=True,delimiter=',')
    require(np.all(np.isfinite(f.view(float))) and np.array_equal(f['step'],np.arange(2,meta['steps']+1,2)),'load record')
    require(np.allclose(f['cd_surface'],f['cd_p']+f['cd_visc_t'],atol=5e-8),'pressure + shear')
    require(np.allclose(f['cd_discrete'],f['cd_surface']+f['cd_visc_n']+f['cd_jump']+f['cd_adv'],atol=5e-8),'momentum decomposition')
    if version=='V3':require(not f['cd_jump'].any(),'jump dissipation still in body load')
    a=f[f['step']>meta['discard_steps']]
    require(len(a)==meta['samples'] and len(a)%8==0,'incomplete time series')
    drag={k:float(a[k].mean()) for k in f.dtype.names[2:]}
    drag['relative_bias']=(drag['cd_surface']-cd)/cd
    drag['std']=float(a['cd_surface'].std())
    drag['halves']=[float(vec.mean()) for vec in np.split(a['cd_surface'],2)]
    drag['blocks']=[float(vec.mean()) for vec in np.split(a['cd_surface'],8)]
    wake={}
    for station in ['all']+STATIONS:
        take=np.ones(len(v),dtype=bool) if station=='all' else v[:,0]==station
        wake[str(station)]=compare(ref[take],v[take])
        centre=take&(v[:,1]==0)
        wake[str(station)]['centre']=compare(ref[centre],v[centre])
    checks=np.genfromtxt(path/'residuals.csv',names=True,delimiter=',')
    checks=checks[checks['step']>meta['discard_steps']]
    require(checks['step'][-1]==meta['steps'] and np.isfinite(checks.view(float)).all(),'invalid continuity record')
    diag={k:float(checks[k].max()) for k in checks.dtype.names[2:]}
    require(diag['rms_div_h_over_U']<1.e-4 and diag['relative_flow_error']<.001,'continuity failed')
    # Re-run the old 25-degree scorer unchanged, including centre-plane geometry checks.
    if angle==25:
        before=original.OUTPUT
        try:
            original.OUTPUT=path.parent
            old=original.case(path.name,ref)
        finally:original.OUTPUT=before
        require(old['wake']==wake and old['drag']['cd_surface']==drag['cd_surface'],'score drift')
    return dict(run=meta,drag=drag,wake=wake,diagnostic_max=diag)

def pairs():
    obs=load_data()
    result={}
    for code,angle,h,cd in CONFIGS:
        pair={'angle':angle,'mm':h,'reference_Cd':cd}
        for version,path in zip(('V2','V3'),folders(code)):
            pair[version]=score(path,obs[angle],angle,h,cd,version)
        old,new=pair['V2'],pair['V3']
        for name,val in old['run'].items():
            if name not in ('pressure_identity_error','wall_seconds'):
                require(new['run'][name]==val,'mismatched '+name)
        pair['drag_error_reduction']=1-abs(new['drag']['relative_bias']/old['drag']['relative_bias'])
        pair['wake_rmse_reduction']=1-new['wake']['all']['rmse_m_s']/old['wake']['all']['rmse_m_s']
        result[code]=pair
    return result

def main():
    tests=pairs()
    (OUT/'paired.json').write_text(json.dumps(tests,indent=2,allow_nan=False)+'\n')
    with (OUT/'scores.csv').open('w',newline='') as fd:
        wr=csv.writer(fd)
        wr.writerow(['angle_deg','h_mm','case','Cd_exp','Cd_surface','Cd_bias_pct','Cd_pressure','Cd_shear','Cd_discrete',
                     'U_rmse_m_s','U_rel_L2_pct','U_mae_m_s','U_mean_bias_m_s','RMSE_80','RMSE_200','RMSE_500',
                     'reverse_80','reverse_200','reverse_500','flux_imbalance_max','div_RMS_max'])
        for c,p in tests.items():
            for key in ('V2','V3'):
                d=p[key]['drag'];w=p[key]['wake'];s=w['all'];diag=p[key]['diagnostic_max']
                row=[p['angle'],p['mm'],key,p['reference_Cd'],d['cd_surface'],100*d['relative_bias'],d['cd_p'],
                     d['cd_visc_t'],d['cd_discrete'],s['rmse_m_s'],s['rel_L2']*100,s['mae_m_s'],s['bias_m_s']]
                row+=[w[str(x)][k] for k in ('rmse_m_s','reverse_cfd') for x in STATIONS]
                row += [diag['relative_flow_error'],diag['rms_div_h_over_U']]
                wr.writerow(row)
                print('%s %s Cd %.5f (%+.1f%%), RMSE %.3f m/s, rel L2 %.2f%%' %
                      (c,key,row[4],row[5],row[9],row[10]))
if __name__=='__main__':main()
