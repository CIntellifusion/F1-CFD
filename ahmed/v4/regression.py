"""Predefined scoring: overall signed-U RMSE and absolute Cd bias versus V3.
Report every local regression too, even when both global criteria pass.
"""
import hashlib, json
from compare import HERE,ROOT,OUT,pairs,require,STATIONS

def main():
    for entry in (ROOT/'v3/results/manifest.sha256').read_text().splitlines():
        digest,name=entry.split(None,1)
        if name.startswith(('src/','ahmed/src/', 'ahmed/v3/results/', 'ahmed/v3/benchmark.cpp','ahmed/analyze.py')):
            require(hashlib.sha256((ROOT.parent/name).read_bytes()).hexdigest()==digest,'V3 baseline changed '+name)
    p=pairs()
    require(p==json.loads((OUT/'paired.json').read_text()),'rebuild scores first')
    failures=[]; local=[]
    for key,pair in p.items():
        for k in ('drag_error_reduction','wake_rmse_reduction'):
            if pair[k]<=0:failures.append(key+' '+k)
        for x in STATIONS:
            a,b=(pair[v]['wake'][str(x)] for v in ('V3','V4'))
            for region in ('core','outer','full'):
                old,new=(t if region=='full' else t[region] for t in (a,b))
                if new['rmse_m_s']>=old['rmse_m_s']:local.append(f"{key} {x} mm {region} RMSE {old['rmse_m_s']:.3f} -> {new['rmse_m_s']:.3f}")
            if b['FP']+b['FN']>a['FP']+a['FN']:local.append(f"{key} {x} mm incorrect U signs {a['FP']+a['FN']} -> {b['FP']+b['FN']}")
    print('Local regressions (always disclosed):',*local,sep='\n')
    report=dict(global_failures=failures,local_regressions=local)
    (OUT/'regression.json').write_text(json.dumps(report,indent=2)+'\n')
    require(not failures,'No overall improvement: '+', '.join(failures))
    print('PASS V3 baseline, matching and overall Cd and U criteria for all 4 cases')
if __name__=='__main__':main()
