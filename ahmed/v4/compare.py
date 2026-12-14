"""Paired V3–V4 test for surface drag and laboratory velocities. No calibration."""
from pathlib import Path
import csv, json, sys
import numpy as np
HERE=Path(__file__).resolve().parent
ROOT=HERE.parent
OUT=HERE/'results'
PLOTS=HERE/'plots'
sys.path.insert(0,str(ROOT))
from analyze import compare, require, STATIONS
from v3.compare import CONFIGS, load_data, folders as v3_folders
from v4 import wake_audit, profile

def folders(key):return v3_folders(key)[1],OUT/key

def record(folder,ref,cd):
    meta=json.loads((folder/'run.json').read_text())
    require(meta['U']==40 and meta['nu']==.000015 and meta['C']==.30 and
            meta['wall_law']=='Werner-Wengle' and meta['Aref']==.112, 'physics changed')
    require(abs(meta['pressure_identity_error'])<1.e-7,'pressure integral')
    require(meta['steps']==3*meta['discard_steps'] and meta['t_star']==12 and
            abs(meta['dt']*meta['steps']-.3132)<1.e-6,'time window')
    def data(file):
        a=np.genfromtxt(folder/file,names=True,delimiter=',')
        require(np.isfinite(a.view(float)).all(),'non-finite values in '+file)
        return a
    force=data('forces.csv')
    require(np.array_equal(force['step'],np.arange(2,meta['steps']+1,2)),'missing force samples')
    require(np.allclose(force['t_star'],12*force['step']/meta['steps'],atol=1.e-7,rtol=0),'force time')
    require(np.allclose(force['cd_surface'],force['cd_p']+force['cd_visc_t'],atol=2.e-8,rtol=0),'force decomposition')
    f=force[force['step']>meta['discard_steps']]
    require(len(f)==meta['samples']==meta['steps']//3 and len(f)%8==0,'sample count')
    d={k:float(f[k].mean()) for k in ('cd_p','cd_visc_t','cd_stands','cd_surface')}
    d.update(relative_bias=(d['cd_surface']-cd)/cd,halves=[float(b.mean()) for b in np.split(f['cd_surface'],2)],
             blocks=[float(b.mean()) for b in np.split(f['cd_surface'],8)])
    c=data('residuals.csv')
    require(c['step'][-1]==meta['steps'],'missing final step')
    c=c[c['step']>meta['discard_steps']]
    diag={k:float(c[k].max()) for k in ('rms_div_h_over_U','max_div_h_over_U','relative_flow_error')}
    require(diag['relative_flow_error']<1.e-3 and diag['rms_div_h_over_U']<1.e-4,'continuity')
    q=np.loadtxt(folder/'probes.csv',delimiter=',',skiprows=1)
    require(q.shape==(2520,8) and np.array_equal(q[:,:3],ref[:,:3]),'probe alignment')
    require(np.allclose(q[:,3],q[:,6:].mean(axis=1),rtol=0,atol=2.e-7),'half-window reconstruction')
    a=q.reshape(3,35,24,8)
    require(np.allclose(a[:,:,:,3:6],a[:,::-1,:,3:6]*[1,-1,1]),'mirror symmetry')
    # Check saved midplane independently at all downstream centre probes.
    plane=np.loadtxt(folder/'midplane.csv',delimiter=',')
    require(plane.shape==(meta['ny'],meta['nx']) and np.isnan(plane).any(),'invalid centre plane')
    centre=q[q[:,1]==0]
    x=centre[:,0]/(meta['h']*1000)+meta['nx']/2-.5
    z=centre[:,2]/(meta['h']*1000)-.5
    i=x.astype(int);j=z.astype(int);x-=i;z-=j
    r=(1-z)*((1-x)*plane[j,i]+x*plane[j,i+1])+z*((1-x)*plane[j+1,i]+x*plane[j+1,i+1])
    require(np.allclose(r,centre[:,3],rtol=0,atol=3.e-6),'independent midplane interpolation')
    wake=wake_audit.score(ref,q[:,:6])
    for key in ['all']+STATIONS:
        take=(q[:,0]==key) if key!='all' else np.ones(len(q),bool)
        s=compare(ref[take],q[take])
        for k in ('rmse_m_s','rel_L2','vector_rel_L2','reverse_cfd','reverse_exp'):
            require(abs(s[k]-wake[str(key)][k])<1.e-10,'score drift: '+k)
        wake[str(key)]['half_window_difference_rms_m_s']=s['half_window_difference_rms_m_s']
    return dict(run=meta,drag=d,wake=wake,diagnostic_max=diag)

def pairs(configs=CONFIGS):
    refs=load_data()
    frozen=json.loads((ROOT/'v3/results/paired.json').read_text())
    results={}
    for name,angle,h,cd in configs:
        old,new=(record(path,refs[angle],cd) for path in folders(name))
        for k in ('h','nx','ny','nz_half','U','nu','angle','Aref','dt','C','steps','updates','discard_steps','samples','t_star','wall_law'):
            require(old['run'][k]==new['run'][k],name+' mismatch: '+k)
        m=new['run']
        require(m['angle']==angle and m['h']==h*.001 and m['cut_faces']>0 and m['subsamples']==8,'wrong grid or angle')
        require(abs(m['body_area_projected']-.112)<.002,'body area')
        archive=frozen[name]['V3']
        require(archive['drag']['cd_surface']==old['drag']['cd_surface'] and
                archive['wake']['all']['rmse_m_s']==old['wake']['all']['rmse_m_s'],'stale V3 baseline')
        result=dict(angle=angle,mm=h,reference_Cd=cd,V3=old,V4=new,
                    drag_error_reduction=1-abs(new['drag']['relative_bias']/old['drag']['relative_bias']),
                    wake_rmse_reduction=1-new['wake']['all']['rmse_m_s']/old['wake']['all']['rmse_m_s'])
        if angle==25:
            a=profile.audit(*folders(name),['V3','V4'])[0]
            result['longitudinal']={k:a[k] for k in ('all','regions','z363')}
        results[name]=result
    return results

def main():
    results=pairs()
    (OUT/'paired.json').write_text(json.dumps(results,indent=2,allow_nan=False,ensure_ascii=False)+'\n')
    with (OUT/'scores.csv').open('w',newline='') as fd:
        wr=csv.writer(fd)
        wr.writerow(['angle_deg','h_mm','version','Cd_exp','Cd_surface','Cd_bias_pct','Cd_pressure','Cd_shear','Cd_supports_separate',
            'U_rmse_m_s','U_rel_L2_pct','vector_rel_L2_pct','U_mae_m_s','RMSE_80','RMSE_200','RMSE_500','reverse_80','reverse_200','reverse_500',
            'RMSE_200_core','RMSE_200_outer','reverse_FP','reverse_FN','flux_error_max','div_RMS_max','Cd_first','Cd_second'])
        for k,p in results.items():
            for version in ('V3','V4'):
                r=p[version];d=r['drag'];w=r['wake'];a=w['all'];q=r['diagnostic_max']
                row=[p['angle'],p['mm'],version,p['reference_Cd'],d['cd_surface'],100*d['relative_bias'],d['cd_p'],d['cd_visc_t'],d['cd_stands'],
                    a['rmse_m_s'],a['rel_L2']*100,a['vector_rel_L2']*100,a['mae_m_s']]
                row+=[w[str(x)][s] for s in ('rmse_m_s','reverse_cfd') for x in STATIONS]
                row.extend([w['200']['core']['rmse_m_s'],w['200']['outer']['rmse_m_s'],a['FP'],a['FN'],q['relative_flow_error'],q['rms_div_h_over_U'],*d['halves']])
                wr.writerow(row)
                print(k,version,'Cᴅ %.6f (%+.2f%%)   U RMSE %.4f m/s   rel L² %.2f%%'%(row[4],row[5],row[9],row[10]))
    PLOTS.mkdir(exist_ok=True)
    for tag,module in (('profile10',profile),('audit10',wake_audit)):
        info,*args=module.audit(*folders('air10'),['V3','V4'])
        module.render(info,*args,PLOTS/(tag+'.png'))
        (PLOTS/(tag+'.json')).write_text(json.dumps(info,indent=2,allow_nan=False,ensure_ascii=False)+'\n')
if __name__=='__main__':main()
