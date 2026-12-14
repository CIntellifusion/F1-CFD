import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {makeRibbons,loadField,sample,stops,press,magnitude} from './field.js';
import {makeSections} from './sections.js';
import {studio} from './studio.js';
const $=id=>document.getElementById(id);
const m=window.META, wake=m.metrics.wake;
const fixed=x=>x.toFixed(1), lerp=T.MathUtils.lerp;
const query=new URLSearchParams(location.search);
const film=query.has('film'), capture=query.has('capture');
const deg=Math.PI/180;
const s=x=>T.MathUtils.smoothstep(x,0,1);
function legend(field){
  const scale=field?press:stops, unit=.5*m.rho*m.Uin*m.Uin;
  $('units').textContent=field?'相对静压   /   Pa':'流速   /   m/s';
  $('ramp').style.background='linear-gradient(to right,'+scale.map(([v,c])=>'#'+c.toString(16).padStart(6,'0')+' '+(field?50*(v+1):v*1.25)+'%').join(',')+')';
  $('ticks').innerHTML=(field?[-1,-.5,0,.5,1].map(e=>Math.round(e*unit)):[0,20,40,60,m.metrics.peak_speed_m_s>80?'80+':80]).map(x=>'<span>'+x+'</span>').join('');
}
function caption(tag,title,desc){
  $('chapter').textContent=tag;$('title').textContent=title;$('desc').textContent=desc;
}
async function init(){
  const canvas=$('screen');
  if(film)document.body.classList.add('film');
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false,preserveDrawingBuffer:capture});
  renderer.setPixelRatio(capture?1:Math.min(window.devicePixelRatio,1.75));
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.93;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(29,innerWidth/innerHeight,.04,150);
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=false;controls.maxPolarAngle=1.563; controls.minDistance=2.4;controls.maxDistance=40;
  const {car,render}=studio(renderer,scene);
  await loadField();
  const ribbons=makeRibbons(), line=ribbons.uniforms, sections=makeSections();
  scene.add(ribbons.mesh,sections.mesh);
  let mode=0,field=0,paused=false,clock=0,rate=1,dirty=true;
  const prefs=[76,.36,0,1], limits=[[5,100,1],[.04,1.4,.01],[-1.5,1.5,.01],[.1,5,.01]];
  const rates=[.02,.05,.1,.25,1];
  function cameraAt(az,el,r,x=0,y=.4,z=0,offset=0){
    const a=az*deg,e=el*deg;
    controls.target.set(x,y,z);
    camera.position.set(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)).multiplyScalar(r).add(controls.target);
    camera.lookAt(controls.target);
    const up=new T.Vector3(0,1,0).applyQuaternion(camera.quaternion);
    const dy=(offset+(film?0:.048))*r*.517;
    camera.position.addScaledVector(up,-dy);controls.target.addScaledVector(up,-dy);
    camera.lookAt(controls.target);
    if(!film)controls.update();
    dirty=true;
  }
  function home(){
    const k=Math.max(1,1.69/camera.aspect);
    if(mode===0)cameraAt(-33,18,8.29*k,-.13,.43,0,.005);
    if(mode===1)cameraAt(0,89.98,13.95*k,1.14,prefs[1],0,.013);
    if(mode===2)cameraAt(0,2,13.27*k,1.14,1.12,prefs[2],.012);
    if(mode===3)cameraAt(-39,15,(11.2+prefs[3]*.86)*k,.78+prefs[3]*.46,.78,0,-.006);
  }
  function resize(){
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
    renderer.setSize(innerWidth,innerHeight,false);
    line.height.value=renderer.domElement.height;
    if(!film)home();
    dirty=true;
  }
  addEventListener('resize',resize);resize();
  const names=['三维绕流','水平剖面','纵向剖面','尾流截面'];
  const tags=['01    /    STREAMLINES','02    /    PLAN VIEW','03    /    LONGITUDINAL','05    /    WAKE SURVEY'];
  const labels=['流线密度','离地高度','横向位置','距车尾'];
  function setMode(){
    document.querySelectorAll('[data-mode]').forEach(el=>el.classList.toggle('chosen',+el.dataset.mode===mode));
    document.querySelectorAll('[data-field]').forEach(el=>el.classList.toggle('chosen',+el.dataset.field===field));
    $('variables').style.display=mode?'flex':'none';
    let slider=$('range'),p=prefs[mode];
    [slider.min,slider.max,slider.step]=limits[mode];slider.value=p;
    $('variable').textContent=labels[mode];$('value').textContent=mode?p.toFixed(2)+' m':p+'%';
    legend(mode?field:0);$('probe').style.display='none';
    const note=['拖动旋转视角，滚轮缩放。亮点沿计算得到的流线运动。',
      '箭头表示平面内的流向。指向截面可读取流速和静压。','横向位置为 0 时通过车身中线。箭头表示平面内的流向。',
      '虚线框标出宽 2 m、高 1 m 的尾流取样区。'][mode];
    if(mode===3){
      const i=(2.8+p-m.origin[0])/m.h-.5,k=Math.floor(i);
      const mean=lerp(m.profile[k],m.profile[k+1],i-k);
      caption(tags[mode],'车后 '+p.toFixed(2)+' m',
        '虚线框内平均轴向速度 '+fixed(mean)+' m/s，较来流降低 '+fixed(100*(1-mean/m.Uin))+'%。');
    }else caption(tags[mode],names[mode],note);
    car.visible=mode===0||mode===3;
    ribbons.mesh.visible=mode===0||mode===3;
    line.density.value=mode===0?prefs[0]/100:.28;
    line.intensity.value=mode===0?1:.5;
    sections.draw(mode,p,field,mode===3?.94:1);
    dirty=true;
  }
  const setRate=()=>$('rate').textContent=rates[rate]+'×';
  $('rate').onclick=()=>{rate=(rate+1)%rates.length;setRate()};setRate();
  $('play').onclick=()=>{
    paused=!paused;
    $('play').setAttribute('aria-label',paused?'继续':'暂停');
    $('glyph').setAttribute('d',paused?'M5 2l12 8-12 8z':'M5 3h3v14H5zm7 0h3v14h-3z');
  };
  $('home').onclick=home;
  $('info').onclick=()=>$('card').showModal();$('close').onclick=()=>$('card').close();
  $('km').textContent=Math.round(3.6*m.Uin);
  $('subread').textContent=m.Uin.toFixed(1)+' m/s   ·   0° YAW   ·   V'+(m.model?.version||2);
  if(m.model?.version===3)$('assumptions').textContent='简化车体、固定轮胎、移动地面、对称半域。采用 Werner–Wengle 壁面律和空气分子黏度。体内保留数值耗散。时均风洞验证仍有明显偏差，仅用于定性观察。';
  if(m.model?.version===4)$('assumptions').textContent='固定轮胎、移动地面和左右对称半域。用每个网格面的通流面积表示车体边界，采用 Werner–Wengle 壁面律。粒子沿末帧速度场运动。Ahmed 车体的风洞验证无法直接给出 F1 实车误差。';
  $('facts').innerHTML='来流 '+m.Uin+' m/s　偏航角 0°　空气密度 '+m.rho.toFixed(3)+' kg/m³<br>全域网格 '+[m.nx,m.ny,m.nz].join(' × ')+'　间距 '+(1000*m.h).toFixed(1)+' mm<br>二阶动量离散与多重网格压力校正　流场时刻 '+m.time.toFixed(3)+' s<br>车后 1 m 和 3 m 的平均轴向速度分别为 '+fixed(wake[0].mean_u_m_s)+' 和 '+fixed(wake[1].mean_u_m_s)+' m/s';
  for(const el of document.querySelectorAll('[data-mode]'))el.onclick=()=>{
    mode=+el.dataset.mode;setMode();home();
  };
  for(const el of document.querySelectorAll('[data-field]'))el.onclick=()=>{field=+el.dataset.field;setMode()};
  $('range').oninput=e=>{prefs[mode]=+e.target.value;setMode()};
  const ray=new T.Raycaster();
  controls.addEventListener('change',()=>{dirty=true;$('probe').style.display='none'});
  canvas.onpointerleave=()=>{$('probe').style.display='none'};
  canvas.onpointermove=e=>{
    if(!mode||e.buttons)return canvas.onpointerleave();
    ray.setFromCamera({x:2*e.clientX/innerWidth-1,y:1-2*e.clientY/innerHeight},camera);
    const hit=ray.intersectObject(sections.mesh)[0];
    if(!hit)return canvas.onpointerleave();
    const {x,y,z}=hit.point,v=[];
    const tag=$('probe');tag.style.display='block';
    const ok=sample(x,y,z,v,true);
    tag.textContent=ok?magnitude(v).toFixed(1)+' m/s   '+Math.round(v[3])+' Pa\n'+[x,y,z].map(v=>v.toFixed(2)).join('  ')+' m':'固体区域';
    tag.style.left=Math.max(4,Math.min(innerWidth-tag.offsetWidth-8,e.clientX+15))+'px';
    tag.style.top=Math.max(4,e.clientY-tag.offsetHeight-8)+'px';
  };
  addEventListener('keydown',e=>{
    if($('card').open)return;
    if(e.code==='Space'&&e.target.id!=='close'){e.preventDefault();$('play').click()}
    if(e.code==='KeyR')home();
  });
  let lastShot=-1;
  function filmAt(t){
    // The camera follows six views of one solved field; time along each
    // streamline is slowed to 5 percent of the CFD travel time.
    let shot=t<6?0:t<11?1:t<15?2:t<20?5:t<26?3:4;
    let u;
    if(shot!==lastShot){
      document.body.classList.toggle('plan',shot===1||shot===2);
      lastShot=shot;
      const text=[
        ['01    /    STREAMLINES    ·    0.05×','整车绕流','气流在前翼和前轮处分开，沿车身两侧和上方加速。'],
        ['02    /    VELOCITY','车轮与尾流','离地 0.36 m 处，车轮后方形成低速区。箭头表示平面内的流向。'],
        ['03    /    PRESSURE','前轮迎风面','前轮前方的气流减速，局部静压升高。'],
        ['05    /    WAKE SURVEY','尾流恢复',''],
        ['06    /    FLOW FIELD    ·    0.05×','三维流场','本次计算的峰值流速为 '+fixed(m.metrics.peak_speed_m_s)+' m/s。'],
        ['04    /    REAR WING    ·    0.05×','尾翼与扩散器','车尾上方的气流向上偏转，蓝紫色表示低速尾流。']
      ][shot];
      caption(...text);legend(shot===2?1:0);
    }
    car.visible=shot!==1&&shot!==2;
    ribbons.mesh.visible=car.visible;
    sections.mesh.visible=false;
    line.clock.value=sections.clock.value=t*.05;line.density.value=.8;line.intensity.value=1;line.scale.value=1;
    if(shot===0){
      u=t/6;
      cameraAt(-42+41*s(u*.94),18-7*s(u),9.18-1.1*s(u),-.24+.44*u,.41,0,.029);
    }else if(shot===1){
      u=(t-6)/5;
      sections.draw(1,.36,0,1);
      cameraAt(-1.7+1.7*s(u),78+11.95*s(u),14.55-.88*s(u),.88+.26*s(u),.36,0,.018);
    }else if(shot===2){
      u=(t-11)/4;
      sections.draw(1,.36,1,1);
      cameraAt(0,89.95,13.67-1.23*s(u),1.14-.68*s(u),.36,0,.009);
    }else if(shot===5){
      u=(t-15)/5;
      line.density.value=.89;line.scale.value=1.24;
      cameraAt(22+44*s(u),19+10*s(u),5.5+1.4*s(u),1.64+.81*s(u),.54,0,.002);
    }else if(shot===3){
      u=(t-20)/6;
      const f=s((u-.22)/.52),d=1+2*f;
      line.density.value=.36;line.intensity.value=.62;
      cameraAt(-40+6*s(u),15-3*s(u),11.45+1.56*f,1.02+f*.9,.8,0,.025);
      sections.draw(3,d,0,.97);
      $('title').textContent='车尾后方 '+d.toFixed(1)+' m';
      $('desc').textContent='取样区平均轴向速度从 '+fixed(wake[0].mean_u_m_s)+' m/s（车后 1 m）升至 '+fixed(wake[1].mean_u_m_s)+' m/s（车后 3 m）。';
    }else{
      u=(t-26)/4;
      cameraAt(50-55*s(u),21-7*s(u),9.82-1.2*s(u),.38,.44,0,.019);
    }
    const cuts=[6,11,15,20,26];
    const a=Math.min(...cuts.map(c=>Math.abs(t-c)));
    $('shade').style.opacity='1';
    document.body.style.opacity=String(.07+.93*s(a/.19));
    render(camera);
  }
  function paint(){
    line.clock.value=sections.clock.value=clock;
    render(camera,dirty);dirty=false;
  }
  setMode();home();if(film)filmAt(0);else paint();
  window.renderAt=t=>{if(film)filmAt(t);else{clock=t*.05;paint()}};
  window.sceneReady=true;$('load').remove();
  if(capture)return;
  let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const dt=Math.min(.08,(now-last)*.001);last=now;
    if(!paused)clock+=dt*rates[rate];
    if(dirty||!paused)paint();
  });
}
init().catch(e=>{console.error(e);$('load').textContent='无法载入，请使用支持 WebGL 2 的新版浏览器。 '+e.message;});
