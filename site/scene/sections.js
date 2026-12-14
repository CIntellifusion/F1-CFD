import * as T from 'three';
import { sample, magnitude, color, stops, press, cp } from './field.js';
export function makeSections() {
  const map = new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat);
  map.magFilter = map.minFilter = T.LinearFilter;
  const vector = new T.DataTexture(new Uint8Array(4), 1, 1, T.RGBAFormat);
  vector.magFilter = vector.minFilter = T.NearestFilter;
  const uniforms = {
    vector: { value: vector },
    clock: { value: 0 },
    photo: { value: map },
    fade: { value: 1 },
    type: { value: 1 },
    dims: { value: new T.Vector2(1, 1) },
  };
  const shader = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    side: T.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    vertexShader: `varying vec2 coord;
    void main(){
      coord=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader: `
    uniform sampler2D photo,vector; uniform float clock; uniform float fade,type; uniform vec2 dims;
    varying vec2 coord;
    float seg(vec2 p,vec2 a,vec2 b){
      vec2 d=b-a;
      return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));
    }
    void main(){
      vec4 c=texture2D(photo,coord);
      vec2 d=(.5-abs(coord-.5))*dims;
      float edge=min(d.x,d.y);
      float t=.022;
      float f=smoothstep(0.,t,edge);
      vec3 rgb=c.rgb;
      if(type<2.5){
        // Projected vector glyphs. A glint travels in the arrow direction.
        float pitch=.265;
        vec2 local=(coord-.5)*dims/pitch;
        vec2 cell=floor(local+.5);
        vec2 center=.5+cell*pitch/dims;
        vec3 encoded=texture2D(vector,center).xyz;
        vec2 vel=(encoded.xy*255.-128.)*.6;
        float speed=length(vel);
        if(encoded.z>.5&&speed>.8&&c.a>.5){
          vec2 along=vel/speed,rel=local-cell;
          vec2 p=vec2(dot(rel,along),dot(rel,vec2(-along.y,along.x)));
          float L=.125+.135*min(1.,speed/55.);
          float line=seg(p,vec2(-L,0.),vec2(L,0.));
          float tip=seg(vec2(p.x,abs(p.y)),vec2(L,0.),vec2(L-.11,.078));
          float dist=min(line,tip),aa=min(.065,fwidth(local.x)*.86);
          float mask=1.-smoothstep(.009,.02+aa,dist);
          float glint=smoothstep(.62,1.,cos(6.2832*(local.x*.22+abs(cell.y)*.087-clock*speed*.72)));
          vec3 ink=dot(rgb,vec3(.299,.587,.114))>.56?vec3(.02,.09,.18):vec3(.91,.99,1.);
          rgb=mix(rgb,ink,mask*(.52+.29*glint));
        }
      }
      if(type>2.5){
        vec2 p=abs((coord-.5)*dims+vec2(0.,dims.y*.5-.5))-vec2(1.,.5);
        float dist=abs(max(p.x,p.y));
        float l=1.-smoothstep(.006,.013,dist);
        float unit=fract((coord.x*dims.x+coord.y*dims.y)/.14);
        rgb=mix(rgb,vec3(.95,1.,1.),l*step(.32,unit));
      }
      float rim=1.-smoothstep(.003,.018,edge);
      gl_FragColor=vec4(mix(rgb,vec3(.8,.93,1.),rim*.48),fade*f);
    }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(), shader);
  mesh.renderOrder = 2;
  mesh.visible = false;
  const h = window.META.h;
  let prev = '',
    area;
  const pixel = new Float32Array(4);
  function draw(mode, value, field = 0, opacity = 1) {
    if (!mode || opacity <= 0.001) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    uniforms.fade.value = opacity;
    const key = [mode, value.toFixed(3), field].join(':');
    if (prev === key) return;
    prev = key;
    const sx = mode === 3 ? 4.02 : 11.04,
      sy = mode === 1 ? 4.28 : 2.24,
      cx = 1.14;
    if (mode === 1) {
      mesh.position.set(cx, value, 0);
      mesh.rotation.set(-Math.PI / 2, 0, 0);
    }
    if (mode === 2) {
      mesh.position.set(cx, sy / 2, value);
      mesh.rotation.set(0, 0, 0);
    }
    if (mode === 3) {
      mesh.position.set(value + 2.8, sy / 2, 0);
      mesh.rotation.set(0, -Math.PI / 2, 0);
    }
    mesh.scale.set(sx, sy, 1);
    uniforms.dims.value.set(sx, sy);
    uniforms.type.value = mode;
    const w = Math.ceil(sx / h),
      r = Math.ceil(sy / h);
    if (map.image.width !== w || map.image.height !== r) {
      vector.dispose();
      vector.image = { data: new Uint8Array(w * r * 4), width: w, height: r };
      map.dispose();
      map.image = { data: new Uint8Array(w * r * 4), width: w, height: r };
    }
    const bytes = map.image.data,
      vel = vector.image.data;
    for (let j = 0; j < r; j++)
      for (let i = 0; i < w; i++) {
        const u = ((i + 0.5) / w - 0.5) * sx,
          v = ((j + 0.5) / r) * sy;
        const x = mode === 3 ? 2.8 + value : cx + u,
          y = mode === 1 ? value : v,
          z = mode === 3 ? u : mode === 1 ? sy / 2 - v : value;
        let at = (j * w + i) * 4;
        if (sample(x, y, z, pixel, field)) {
          vel[at] = Math.round(128 + pixel[0] / 0.6);
          vel[at + 1] = Math.round(128 + (mode === 1 ? -pixel[2] : pixel[1]) / 0.6);
          vel[at + 2] = 255;
          const rgb = field ? color(cp(pixel[3]), press) : color(magnitude(pixel), stops);
          for (let d = 0; d < 3; d++) bytes[at + d] = Math.round(rgb[d] * 255);
        } else {
          vel[at + 2] = 0;
          bytes[at] = 7;
          bytes[at + 1] = 17;
          bytes[at + 2] = 29;
        }
        bytes[at + 3] = 255;
      }
    map.needsUpdate = true;
    vector.needsUpdate = true;
  }
  return { mesh, draw, clock: uniforms.clock };
}
