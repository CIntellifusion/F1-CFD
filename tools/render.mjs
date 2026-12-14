import {chromium} from 'playwright';
import {writeFile,mkdir,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const version=process.argv.includes('--v4')?'v4':process.argv.includes('--v3')?'v3':'v2';
const preview=process.argv.includes('--preview');
const vp={width:1920,height:1080};
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let executablePath=process.env.CHROME_PATH;
if(!executablePath)try{await access(chrome);executablePath=chrome}catch{}
const browser=await chromium.launch({executablePath,headless:true,args:[...(process.platform==='darwin'?['--use-angle=metal']:[]),'--enable-webgl','--ignore-gpu-blocklist','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
const errors=[];
const log=s=>{errors.push(s);console.error(s)};
const page=await browser.newPage({viewport:vp,deviceScaleFactor:1});
page.on('pageerror',e=>log(e.stack));
page.on('console',m=>{if(m.type()==='error')log(m.text());if(m.type()==='warning')console.warn(m.text().substring(0,350))});
page.on('crash',()=>log('crash'));
const url=pathToFileURL(resolve(version+'/output/F1-Wind-Tunnel.html')).href;
const go=async(arg)=>{
  await page.goto(url+arg);
  await page.waitForFunction(()=>window.sceneReady||document.getElementById('load')?.textContent.includes('无法'),null,{timeout:20000});
  if(!await page.evaluate(()=>window.sceneReady)||errors.length)throw Error('Browser failure '+errors);
};
const snap=async(t,path)=>{await page.evaluate(t=>window.renderAt(t),t);await page.screenshot({path})};
try{
  await mkdir('scratch',{recursive:true});await go('?capture&film');
  console.log(await page.evaluate(()=>{const gl=document.getElementById('screen').getContext('webgl2');return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)}));
  if(preview){
    for(const t of [0,2.4,5.45,6.7,10.5,14.6,15.5,17.4,19.6,21,25.2,27,29.8]){
      await snap(t,'scratch/frame-'+t+'.jpg');
      console.log('frame',t);
    }
    await page.setViewportSize({width:1440,height:900});await go('');
    await page.screenshot({path:'scratch/ui.png'});
    await page.locator('#play').click();
    await page.locator('button[data-mode="1"]').click();
    await page.mouse.move(510,405);
    await page.waitForTimeout(250);
    await page.screenshot({path:'scratch/top.jpg'});
    await page.locator('button[data-field="1"]').click();
    await page.locator('button[data-mode="2"]').click();
    await page.mouse.move(470,390);
    await page.waitForTimeout(250);
    await page.screenshot({path:'scratch/side.jpg'});
    await page.locator('button[data-mode="3"]').click();
    await page.locator('button[data-field="0"]').click();
    const expectWake=async value=>{
      const t=await page.locator('#desc').innerText();
      if(!t.includes(value))throw Error(t);
    };
    const stats=await page.evaluate(()=>window.META.metrics.wake.map(w=>w.mean_u_m_s.toFixed(1)));
    await expectWake(stats[0]);
    await page.locator('#range').fill('3');
    await expectWake(stats[1]);
    if(await page.locator('#variables .chosen').textContent()!=='流速')throw Error('Wrong field selection');
    if(!(await page.locator('#units').textContent()).includes('m/s'))throw Error('Wrong units');
    await page.waitForTimeout(250);
    await page.screenshot({path:'scratch/back.jpg'});
    await page.locator('button[data-mode="0"]').click();
    await page.setViewportSize({width:390,height:844});
    await page.mouse.move(12,26);await page.waitForTimeout(100);
    await page.screenshot({path:'scratch/mobile.jpg'});
  }else{
    await snap(1.55,version+'/output/cover.png');
    const fps=30,count=fps*30;
    const ff=spawn('ffmpeg',['-hide_banner','-loglevel','warning','-y','-f','image2pipe','-framerate',String(fps),'-vcodec','mjpeg','-i','pipe:0','-vf','scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-crf','16','-preset','medium','-threads','5','-pix_fmt','yuv420p','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-movflags','+faststart',version+'/output/F1-Wind-Tunnel.mp4'],{stdio:['pipe','inherit','inherit']});
    const finished=once(ff,'exit');
    const cdp=await page.context().newCDPSession(page);
    const now=Date.now();
    for(let i=0;i<count;i++){
      await page.evaluate(t=>window.renderAt(t),i/fps);
      const {data}=await cdp.send('Page.captureScreenshot',{format:'jpeg',quality:97,optimizeForSpeed:true});
      if(!ff.stdin.write(Buffer.from(data,'base64')))await once(ff.stdin,'drain');
      if(i%60===0)console.log('Frame',i,count,(Date.now()-now)/1000);
    }
    ff.stdin.end();if((await finished)[0]!==0)throw Error('Encoder failed');
  }
  if(errors.length)throw Error(errors);
}finally{await browser.close();}
