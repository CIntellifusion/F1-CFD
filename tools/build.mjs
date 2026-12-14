import {build} from 'esbuild';
import fs from 'node:fs';
const version=process.argv.includes('--v4')?'v4':process.argv.includes('--v3')?'v3':'v2';
const read=f=>fs.readFileSync(f,'utf8');
const code=await build({entryPoints:['web/main.js'],bundle:true,write:false,minify:true,format:'iife',target:'es2021'});
const meta=read(version+'/data/view.json'), raw=fs.readFileSync(version+'/data/view.gz').toString('base64');
const html=read('web/index.html')
    .replace('/*--STYLE--*/',()=>read('web/style.css'))
    .replace('/*--META--*/',()=>meta)
    .replace('/*--RAW--*/',()=>raw)
    .replace('/*--JS--*/',()=>code.outputFiles[0].text.replaceAll('</script','<\\/script'))
    .replace('<!--LICENSE-->',()=>'<!-- '+read('node_modules/three/LICENSE')+' -->');
fs.mkdirSync(version+'/output',{recursive:true});
fs.writeFileSync(version+'/output/F1-Wind-Tunnel.html',html);
console.log('Viewer', (Buffer.byteLength(html)/1e6).toFixed(2)+' MB');
