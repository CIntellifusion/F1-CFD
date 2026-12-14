// Original open-wheel research car. All lengths in metres, +X downstream, Y upward.
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export function createCar() {
  const car = new T.Group(), batches = new Map();
  car.name='open wheel';
  const pi=Math.PI, tau=2*pi, sin=Math.sin, cos=Math.cos;
  const vec=(...v)=>new T.Vector3(...v);
  const mat=(color,roughness=.43,metalness=.15,extra={})=>new T.MeshStandardMaterial({color,roughness,metalness,side:T.DoubleSide,...extra});
  const red=mat(0xe40512,.31,.24);
  const gloss=mat(0x14161a,.23,.44), carbon=mat(0x242730,.51,.39), black=mat(0x090c12,.59,.16);
  const tyre=mat(0x1a1a1e,.73,.04), contact=mat(0x232327,.72,.04), ring=mat(0x303035,.61,.045);
  const wheel=mat(0x363943,.34,.55), alloy=mat(0x989da3,.29,.79);
  const helmet=mat(0xe5e6e8,.32,.16);
  const glass=mat(0x153049,.11,.77), led=mat(0xff3016,.39,.1,{emissive:0xff1100,emissiveIntensity:2.0});

  // Bake static transforms and batch by material to bound draw calls.
  function add(g,m,p=[0,0,0],r=[0,0,0]){
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...r)));
    g.translate(...p);
    if(!batches.has(m)) batches.set(m,[]);
    batches.get(m).push(g);
  }
  function box(p,d,m,r){add(new T.BoxGeometry(...d),m,p,r)}
  function orb(p,d,m,r){add(new T.SphereGeometry(1,30,16).scale(...d),m,p,r)}
  function tube(points,r,m,n=8){
    const curve=new T.CatmullRomCurve3(points.map(p=>vec(...p)));
    add(new T.TubeGeometry(curve,Math.max(2,points.length*4),r,n,false),m);
  }
  function strut(p,q,r,m,r2=r){
    const a=vec(...p),b=vec(...q),axis=b.clone().sub(a);
    const g=new T.CylinderGeometry(r2,r,axis.length(),16);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(vec(0,1,0),axis.normalize()));
    add(g,m,a.lerp(b,.5).toArray());
  }
  function disk(x,y,z,r,d,m){add(new T.CylinderGeometry(r,r,d,r<.01?10:r<.08?32:64),m,[x,y,z],[pi/2,0,0])}
  function hoop(x,y,z,r,t,m){add(new T.TorusGeometry(r,t,t>.003?6:4,r<.1?36:72),m,[x,y,z])}
  function plate(points,z,d,m,b=.003){
    const s=new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)));
    const g=new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSegments:2,bevelThickness:b,bevelSize:b});
    add(g,m,[0,0,z-d/2]);
  }
  function grid(N,M,fn,m,rev=false){
    const pos=[],uv=[],idx=[];
    for(let j=0;j<=M;j++)for(let i=0;i<=N;i++){
      const u=i/N,v=j/M;
      pos.push(...fn(u,v));uv.push(u,v);
      if(i<N&&j<M){const a=j*(N+1)+i,b=a+1,c=a+N+1,d=c+1;
        if(rev)idx.push(a,b,c,b,d,c);else idx.push(a,c,b,b,c,d);}
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();add(g,m);
  }
  const spow=(x,a)=>Math.sign(x)*Math.pow(Math.abs(x),a);
  const mix=(a,b,k)=>a+(b-a)*k;
  function profile(table,x){
    let i=0;
    while(i<table.length-2&&x>table[i+1][0])i++;
    const a=table[i],b=table[i+1],pa=table[Math.max(0,i-1)],pb=table[Math.min(table.length-1,i+2)];
    const h=b[0]-a[0],t=Math.max(0,Math.min(1,(x-a[0])/h)),s=1-t;
    return a.map((v,j)=>v*s*s*(1+2*t)+b[j]*t*t*(1+2*s)+
      h*t*s*(s*(b[j]-pa[j])/(b[0]-pa[0])-t*(pb[j]-a[j])/(pb[0]-a[0])));
  }
  // x, lower edge, upper edge, outer half-width, inner edge for split bodywork
  function hull(table,m,ex=.66,sign=1,tilt=0){
    function at(x,a){
      const [,lo,hi,w,inner]=profile(table,x), c=spow(cos(a),ex),s=spow(sin(a),ex);
      const z=inner===undefined?s*w:(w+inner)/2+s*(w-inner)/2+c*tilt;
      return [x,(lo+hi)/2+c*(hi-lo)/2,z*sign];
    }
    const start=table[0][0],end=table.at(-1)[0];
    grid(84,48,(u,v)=>at(mix(start,end,u),tau*v),m,sign<0);
    for(const x of [start,end]){
      const [,lo,hi,w,inner]=profile(table,x);
      grid(1,48,(u,v)=>{
        const [,y,z]=at(x,tau*v);
        return [x,mix((lo+hi)/2,y,u),mix(inner===undefined?0:sign*(w+inner)/2,z,u)];
      },m,(x===end)===(sign>0));
    }
  }

  hull([[-2.738,.16,.19,.057],[-2.705,.14,.23,.088],[-2.4,.17,.32,.12],[-1.75,.24,.45,.16],[-1.22,.18,.53,.24],[-.7,.1,.6,.31],[-.3,.1,.61,.34],[.15,.1,.60,.36],[.52,.1,.66,.35],[1.1,.1,.51,.26],[1.7,.13,.39,.16],[2.35,.23,.39,.1]],red,.57);
  hull([[.26,.54,.96,.098],[.31,.52,1.012,.127],[.55,.46,.98,.17],[1.25,.32,.775,.10],[1.85,.27,.575,.045],[2.08,.27,.42,.025]],red,.83);
  plate([[.37,.973],[.53,.991],[1.51,.83],[1.825,.71],[1.982,.513],[1.67,.53],[.98,.62]],0,.014,red);
  orb([.26,.903,0],[.046,.103,.124],carbon);
  orb([.238,.902,0],[.039,.087,.106],black);
  strut([.194,.827,0],[.194,.977,0],.009,carbon);
  box([.423,1.015,0],[.103,.034,.232],black);
  for(let s of [-1,1])box([.42,1.015,s*.119],[.1,.036,.018],black);
  // Carbon floor, flared leading edge and rear diffuser
  const floor=[[-1.03,.082,.11,.28],[-.89,.075,.141,.73],[-.66,.075,.133,.818],[.58,.075,.115,.819],[1.31,.085,.13,.795],[1.5,.111,.161,.53],[1.87,.153,.202,.51],[2.4,.235,.276,.524]];
  hull(floor,carbon,.095);
  for(let s of [-1,1]){
    tube([[-.84,.131,s*.776],[-.63,.143,s*.814],[.2,.117,s*.814],[.94,.12,s*.81],[1.29,.138,s*.78]],.012,gloss);
    for(let k=0;k<3;k++){
      const z=.422+.116*k;
      grid(10,1,(u,v)=>[-1+.53*u,.1+(1-u)*.141*v,s*(z+.126*u)],carbon);
    }
    for(let z of [.175,.346,.503])plate([[1.44,.128],[2.4,.251],[2.4,.136],[1.47,.077]],z*s,.011,black);
    plate([[.63,.117],[1.28,.194],[1.32,.179],[1.31,.116]],s*.78,.022,gloss);

    hull([[-.585,.35,.51,.53,.235],[-.53,.278,.562,.684,.208],[-.365,.22,.59,.754,.20],[.02,.17,.57,.79,.188],[.52,.14,.47,.69,.183],[1,.14,.36,.55,.156],[1.45,.15,.28,.36,.141],[1.82,.16,.23,.24,.112]],red,.64,s,.054);
    orb([-.548,.418,s*.479],[.064,.123,.239],gloss,[0,0,-.06]);
    orb([-.584,.414,s*.493],[.036,.094,.21],black);
    tube([[-.56,.513,s*.266],[-.587,.55,s*.462],[-.56,.544,s*.654],[-.511,.49,s*.727]],.02,red);
    // Mirrors and swept stalks
    strut([-.695,.557,s*.227],[-.542,.659,s*.557],.012,carbon);
    strut([-.488,.54,s*.52],[-.54,.665,s*.583],.01,carbon);
    orb([-.541,.67,s*.571],[.051,.045,.12],red);
    orb([-.507,.67,s*.571],[.025,.032,.096],glass);
    // Wishbones, track rods, pushrods
    for(let x of [-1.73,1.83]){
      for(let tier of [0,1]){
        for(let dir of [-1,1]){
          const y0=x<0 ? .253+tier*(dir<0?.08:.14) : .257+tier*(dir>0?.071:.114);
          const root=[x+dir*(x<0?.384:.329),y0,s*.047];
          strut(root,[x+.031*dir,.246+tier*.197,s*.737],.021,carbon,.016);
        }
      }
      strut([x-.14,x<0?.378:.373,s*.049],[x+.038,.247,s*.743],.017,gloss);
      strut([x+.24,.296,s*.082],[x+.13,.332,s*.708],.013,carbon);
      const z=x<0?.68:.598;
      disk(x,.36,s*z,.165,.085,carbon);
      box([x-.102,.371,s*(z-.055)],[.134,.103,.083],black,[0,0,.27]);
      const cover=x<0?.66:.583;
      grid(24,1,(u,v)=>[x+.387*cos(.2+1.54*u),.36+.391*sin(.2+1.54*u),s*(cover+.077*v)],carbon);
      plate([[x-.026,.476],[x+.002,.738],[x+.047,.739],[x+.079,.515]],s*(cover-.008),.014,carbon);
      strut([x+.096,.387,s*(cover-.027)],[x+.378,.44,s*cover],.011,carbon);
    }
  }
  // Cockpit opening, driver, visor and structural halo
  orb([-.038,.587,0],[.448,.076,.275],gloss);
  orb([-.045,.607,0],[.41,.075,.23],black);
  orb([.062,.702,0],[.168,.175,.157],helmet);
  orb([-.001,.742,0],[.127,.075,.16],gloss);
  orb([-.017,.741,0],[.12,.058,.158],glass);
  strut([-.455,.585,0],[-.339,.817,0],.03,gloss,.024);
  tube([[.343,.624,-.246],[.212,.776,-.24],[-.056,.824,-.236],[-.277,.82,-.149],[-.346,.814,0],[-.277,.82,.149],[-.056,.824,.236],[.212,.776,.24],[.343,.624,.246]],.03,gloss,12);
  for(let s of [-1,1]){
    tube([[.343,.625,s*.246],[.213,.775,s*.24],[.137,.798,s*.241]],.034,red,10);
    tube([[.26,.638,s*.258],[.042,.643,s*.27],[-.261,.632,s*.207],[-.426,.613,s*.045]],.015,red);
  }
  strut([-.998,.569,0],[-.964,.755,0],.007,black,.003);

  // Multi-element inverted wings. Each section is a closed cambered foil.
  function wing(x0,chord,span,y0,lift,thickness,material,sweep=0,bow=0,camber=.015) {
    const section=(u,v)=>{
      const t=(1-cos(u*tau))/2, z=(2*v-1)*span, r=Math.abs(2*v-1);
      const x=x0+chord*t+sweep*r*r;
      const y=y0+lift*t+bow*r*r-camber*4*t*(1-t)+thickness*sin(tau*u)*(.67-.42*t);
      return [x,y,z];
    };
    grid(36,28,section,material);
    for (const sign of [0,1]){
      grid(18,1,(u,v)=>{const [x,y,z]=section(.5*u,sign);
        return [x,mix(y,section(1-.5*u,sign)[1],v),z]},material);
    }
  }
  wing(-2.8,.287,.932,.099,.042,.036,carbon,.089,.014,.009);
  wing(-2.607,.16,.933,.15,.044,.028,red,.074,.008,.009);
  wing(-2.505,.128,.928,.197,.036,.023,red,.051,.004,.008);
  wing(-2.407,.117,.91,.232,.044,.019,gloss,.026,-.021,.008);
  for(let s of [-1,1]){
    plate([[-2.714,.085],[-2.693,.182],[-2.604,.231],[-2.464,.287],[-2.262,.264],[-2.286,.119],[-2.335,.084]],s*.934,.014,red);
    plate([[-2.714,.083],[-2.325,.083],[-2.286,.117],[-2.615,.12]],s*.946,.038,gloss);
    plate([[-2.638,.12],[-2.573,.226],[-2.483,.268],[-2.553,.129]],s*.136,.018,gloss);
    for(let z of [.495,.794]){
      strut([-2.499,.114,z*s],[-2.391,.236,z*s],.006,alloy);
      strut([-2.435,.162,z*s],[-2.34,.241,z*s],.006,alloy);
    }
  }
  wing(2.265,.346,.601,.716,.141,.058,gloss,.012,.035,.046);
  wing(2.489,.269,.598,.81,.153,.034,red,.017,.003,.026);
  wing(2.168,.312,.504,.416,.086,.034,carbon,0,.012,.016);
  wing(2.344,.18,.507,.511,.065,.026,carbon,0,.009,.012);
  for(let s of [-1,1]){
    plate([[2.227,.332],[2.357,.334],[2.562,.441],[2.54,.582],[2.736,.635],[2.785,.719],[2.783,.949],[2.745,.98],[2.473,.972],[2.269,.844],[2.236,.766],[2.318,.629]],.59*s,.022,gloss);
    plate([[2.264,.736],[2.281,.835],[2.491,.961],[2.749,.969],[2.774,.942],[2.77,.727],[2.741,.695],[2.51,.698]],.605*s,.014,red);
    for(let i=0;i<4;i++)plate([[2.369+i*.049,.508],[2.406+i*.049,.608],[2.42+i*.049,.613],[2.383+i*.049,.499]],s*.605,.006,carbon,.001);
    plate([[1.991,.297],[2.219,.3],[2.365,.73],[2.263,.744],[2.204,.661]],.113*s,.026,carbon);
    strut([2.108,.34,s*.216],[2.232,.497,s*.497],.012,gloss);
  }
  strut([1.957,.39,0],[2.405,.43,0],.069,alloy,.073);
  strut([2.405,.43,0],[2.412,.431,0],.065,black);
  box([2.403,.249,0],[.052,.155,.103],gloss);
  for(let i=0;i<4;i++)box([2.433,.204+.028*i,0],[.013,.016,.074],led);
  for(let s of [-1,1])for(let x of [-1.73,1.83]){
    const front=x<0,z=s*(front?.845:.805), half=front?.155:.195,y=.36;
    const profile=[[-half,.212],[-half,.296],[-half+.004,.317],[-half+.009,.331],[-half+.015,.342],[-half+.023,.351],[-half+.033,.357],[-half+.047,.36],[-half+.062,.36],
      [half-.062,.36],[half-.047,.36],[half-.033,.357],[half-.023,.351],[half-.015,.342],[half-.009,.331],[half-.004,.317],[half,.296],[half,.212]];
    grid(profile.length-1,84,(u,v)=>{
      const [dz,r]=profile[Math.round(u*(profile.length-1))];return [x+r*sin(v*tau),y+r*cos(v*tau),z+dz];
    },tyre,true);
    grid(1,84,(u,v)=>[x+.361*sin(v*tau),y+.361*cos(v*tau),z+(u*2-1)*(half-.045)],contact,true);
    for(let t of [-1,1]){
      hoop(x,y,z+t*(half-.035),.357,.0013,ring);
      hoop(x,y,z+t*(half-.026),.3525,.0014,ring);
      hoop(x,y,z+t*(half-.019),.3475,.0012,ring);
    }
    const rim=s*.992;
    for (const [r,d,m] of [[.227,.0045,ring],[.24,.002,tyre],[.262,.0012,ring],[.315,.0014,ring]]){
      hoop(x,y,s,r,d,m);
    }
    disk(x,y,z,.221,half*2-.019,black);
    hoop(x,y,rim,.216,.007,wheel);
    hoop(x,y,rim,.21,.0022,alloy);
    disk(x,y,rim,.197,.008,wheel);
    hoop(x,y,rim+s*.003,.194,.006,gloss);
    disk(x,y,rim+s*.005,.144,.007,carbon);
    hoop(x,y,rim+s*.008,.15,.003,gloss);
    for(let k=0;k<18;k++){
      const a=tau*k/18;
      box([x+.173*cos(a),y+.173*sin(a),s*.998],[.031,.014,.004],gloss,[0,0,a+.47*s]);
    }
    for(let k=0;k<6;k++){
      const a=tau*k/6;
      disk(x+.085*cos(a),y+.085*sin(a),s*1.001,.0055,.004,alloy);
    }
    disk(x,y,s*1,.074,.013,gloss);
    hoop(x,y,s*1.007,.066,.004,wheel);
    hoop(x,y,s*1.008,.049,.005,alloy);
    add(new T.CylinderGeometry(.04,.04,.014,12),alloy,[x,y,s*1.009],[pi/2,0,0]);
    disk(x,y,s*1.017,.029,.006,black);
  }

  for(const [material,group] of batches){
    for(const g of group)if(!g.index)g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
    const geometry=mergeGeometries(group);
    const mesh=new T.Mesh(geometry,material);
    mesh.castShadow=mesh.receiveShadow=true;
    car.add(mesh);
    for(const g of group)g.dispose();
  }
  return car;
}
