"""Create the self-contained, paired velocity/force comparison in Chinese."""
import base64, json
import numpy as np
from compare import HERE, OUT, ROOT, pairs, load_data, folders

def columns(a):
    order=np.lexsort((a[:,2],a[:,1],a[:,0]))
    return a[order,3].reshape(3,35,24).round(6).tolist()

def build():
    observations=load_data()
    runs=pairs()
    if runs != json.loads((OUT/'paired.json').read_text()):
        raise ValueError('Scores have changed. Regenerate them first.')
    payload=dict(runs=runs,lateral=np.unique(observations[25][:,1]).tolist(),
                 heights=np.unique(observations[25][:,2]).tolist(),
                 obs={k:columns(v) for k,v in observations.items()})
    for code,p in runs.items():
        for version,folder in zip(('V3','V4'),folders(code)):
            a=np.loadtxt(folder/'probes.csv',delimiter=',',skiprows=1)
            p[version]['v']=columns(a)
            f=np.genfromtxt(folder/'forces.csv',delimiter=',',names=True)
            p[version]['force']=np.column_stack([f['t_star'],f['cd_surface']])[f['t_star']>4].round(7).tolist()
    css=(HERE/'report.css').read_text()
    template=(HERE/'template.html').read_text()
    png=lambda k:base64.b64encode((HERE/'plots'/(k+'10.png')).read_bytes()).decode('ascii')
    (HERE/'Ahmed-V4.html').write_text(template.replace('/*CSS*/',css).replace('PROFILE_PNG',png('profile')).replace('AUDIT_PNG',png('audit'))
                .replace('/*DATA*/',json.dumps(payload,allow_nan=False,separators=(',',':'))))
if __name__=='__main__':build()
