"""Score time-averaged fields at the ERCOFTAC 082 nodes. No curve fitting."""
import json, csv
from pathlib import Path
import numpy as np
from experiment.fetch import verified

ROOT=Path(__file__).resolve().parent
OUTPUT=ROOT/'results'
CASES=['air15','air12','air10','effective15','floor15']
STATIONS=[80,200,500]
REFERENCE=.299   # Meile et al., CFD Letters 3 (2011) fig 4a, supports removed
def require(value,message):
    if not value:raise ValueError(message)
def measurements():
    raw=ROOT/'experiment/raw'
    verified('ahmed-front-geo.dat',(raw/'ahmed-front-geo.dat').read_bytes())
    def load(n):
        name=f'xp{n:03d}-yz.dat'
        return verified(name,(raw/name).read_bytes())
    return np.concatenate([load(n)[:,:6] for n in STATIONS])
def rms(v):return float(np.sqrt(np.mean(v**2)))
def compare(a,b):
    u,v=a[:,3],b[:,3]
    d=v-u
    return dict(points=len(u),rmse_m_s=rms(d),mae_m_s=float(abs(d).mean()),
                bias_m_s=float(d.mean()),rel_L2=rms(d)/rms(u),rmse_over_Uin=rms(d)/40,
                vector_rel_L2=rms(b[:,3:6]-a[:,3:6])/rms(a[:,3:6]),
                reverse_exp=int((u<0).sum()),reverse_cfd=int((v<0).sum()),
                min_exp_m_s=float(u.min()),min_cfd_m_s=float(v.min()),
                half_window_difference_rms_m_s=rms(b[:,6]-b[:,7]))
def case(name,obs):
    path=OUTPUT/name
    m=json.loads((path/'run.json').read_text())
    h=m['h']
    x,y,z=m['nx'],m['ny'],m['nz_half']
    require(m['t_star']==12 and m['angle']==25 and m['Aref']==.112 and m['U']==40, 'wrong test conditions')
    require(abs(m['steps']*m['dt']-.3132)<1e-6 and 3*m['discard_steps']==m['steps'],'window')
    require(np.allclose(h*np.array([x,y,z]),[4.32,1.44,.96]) and abs(h*1000-int(name[-2:]))<1e-8,'grid')
    require(m['nu']==(.025 if name.startswith('effective') else 1.5e-5),'wrong viscosity')
    require(abs(m['pressure_identity_error'])<1e-7 and .90<m['body_area_voxel']/.112<1.1,'body area or force sign')
    require(m['nose_rays']>200,'nose mesh')
    f=np.genfromtxt(path/'forces.csv',names=True,delimiter=',')
    require(np.all(np.isfinite(f.view(float))) and np.array_equal(f['step'],np.arange(2,m['steps']+1,2)),'missing load samples')
    require(np.allclose(f['cd_surface'],f['cd_p']+f['cd_visc_t'],atol=5e-8),'surface load decomposition')
    require(np.allclose(f['cd_discrete'],f['cd_surface']+f['cd_visc_n']+f['cd_jump']+f['cd_adv'],atol=5e-8),'momentum balance')
    f=f[f['step']>m['discard_steps']]
    require(len(f)==m['samples'] and len(f)%2==0,'sample count')
    drag={k:float(np.mean(f[k])) for k in f.dtype.names[2:]}
    for k in ['cd_surface','cd_discrete']:
        val=drag[k]
        drag[k+'_rel_diff']=(val-REFERENCE)/REFERENCE
        drag[k+'_std']=float(np.std(f[k]))
        drag[k+'_halves']=[float(s.mean()) for s in np.split(f[k],2)]
        drag[k+'_blocks']=[float(s.mean()) for s in np.split(f[k],8)]
    p=np.loadtxt(path/'probes.csv',skiprows=1,delimiter=',')
    require(p.shape==(2520,8) and np.all(np.isfinite(p)) and np.array_equal(obs[:,:3],p[:,:3]),'experimental coordinates')
    require(np.allclose((p[:,6]+p[:,7])/2,p[:,3],atol=2e-7),'sample halves')
    # The exported field uses experiment coordinates Y=lateral, Z=up.
    for i in range(3):
        v=p[i*840:(i+1)*840].reshape(35,24,8)
        require(np.allclose(v[:,:,3:6],v[::-1,:,3:6]*[1,-1,1]),'symmetry')
    stats={}
    for station in STATIONS+['all']:
        mask=np.ones(len(p),dtype=bool) if station=='all' else (p[:,0]==station)
        stats[str(station)]=compare(obs[mask],p[mask])
        axis=mask&(p[:,1]==0)
        stats[str(station)]['centre']=compare(obs[axis],p[axis])
    res=np.genfromtxt(path/'residuals.csv',delimiter=',',names=True)
    res=res[res['step']>m['discard_steps']]
    require(res['step'][-1]==m['steps'] and np.isfinite(res.view(float)).all(),'incomplete run')
    diag={k:float(res[k].max()) for k in ['rms_div_h_over_U','max_div_h_over_U','relative_flow_error','peak_ms']}
    require(diag['rms_div_h_over_U']<1e-4 and diag['relative_flow_error']<1.e-3,'continuity')
    plane=np.loadtxt(path/'midplane.csv',delimiter=',')
    require(plane.shape==(y,x) and np.isnan(plane).any() and np.isfinite(plane[:,x//2:]).all(),'centre plane')
    # Independent check of x & height interpolation against saved centre plane.
    axis=p[p[:,1]==0]
    a=axis[:,0]/(1000*h)+x//2-.5
    b=axis[:,2]/(1000*h)-.5
    i=a.astype(int);j=b.astype(int);a-=i;b-=j
    interp=(1-b)*((1-a)*plane[j,i]+a*plane[j,i+1])+b*((1-a)*plane[j+1,i]+a*plane[j+1,i+1])
    require(np.max(abs(interp-axis[:,3]))<1e-5,'probe mapping')
    return dict(run=m,drag=drag,wake=stats,diagnostic_max=diag)
def main():
    obs=measurements()
    out={'experimental_Cd':REFERENCE,'case':'Ahmed body 25 deg, U=40 m/s, yaw 0 deg',
         'statistics':'means over 4 < t U/L <= 12. Surface Cd includes pressure + tangential viscosity only. Each LDA point has equal weight.',
         'runs':{name:case(name,obs) for name in CASES}}
    with (OUTPUT/'scores.csv').open('w',newline='') as fp:
        rows=csv.writer(fp)
        rows.writerow(['case','h_mm','nu','Cd_exp','Cd_surface','Cd_diff_pct','Cd_discrete','U_rmse_m_s','U_L2_pct','reverse_80','reverse_200','reverse_500'])
        for key,val in out['runs'].items():
            D=val['drag'];s=val['wake']
            row=[key,val['run']['h']*1000,val['run']['nu'],REFERENCE,D['cd_surface'],100*D['cd_surface_rel_diff'],D['cd_discrete'],s['all']['rmse_m_s'],s['all']['rel_L2']*100]+[s[str(k)]['reverse_cfd'] for k in STATIONS]
            print(*[f'{n:.6g}' if isinstance(n,float) else n for n in row]);rows.writerow(row)
    (OUTPUT/'summary.json').write_text(json.dumps(out,indent=2,allow_nan=False)+'\n')
if __name__=='__main__':main()
