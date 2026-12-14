import * as T from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCar } from './car.js';
export function studio(renderer, scene) {
  scene.background = new T.Color(0x07101d);
  const studio = new RoomEnvironment();
  const env = new T.PMREMGenerator(renderer);
  scene.environment = env.fromScene(studio, 0.035).texture;
  scene.environmentIntensity = 0.48;
  studio.dispose();
  env.dispose();
  const car = createCar();
  scene.add(car);
  const lamp = (x, y, z, c, s) => {
    let sun = new T.DirectionalLight(c, s);
    sun.position.set(x, y, z);
    scene.add(sun);
    return sun;
  };
  lamp(-3, 6, 3, 0xfff5ec, 1.63);
  lamp(1.5, 2, -4, 0xabcfff, 2.26);
  lamp(3, 0.8, 2, 0xffd2bd, 0.41);
  scene.add(new T.HemisphereLight(0xd0ecff, 0x3c475b, 0.51));
  // Studio floor with antialiased metre lines, occlusion under chassis
  // and a low-intensity, defocused planar reflection.
  const target = new T.WebGLRenderTarget(864, 486, {
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  target.texture.colorSpace = T.SRGBColorSpace;
  const mirror = new T.PerspectiveCamera();
  const ground = new T.Mesh(
    new T.PlaneGeometry(200, 200),
    new T.ShaderMaterial({
      uniforms: {
        mirror: { value: target.texture },
        viewport: { value: new T.Vector2() },
        showCar: { value: 1 },
      },
      vertexShader: `
      varying vec3 world;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);world=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
      fragmentShader: `
    uniform sampler2D mirror;
    uniform vec2 viewport;
    uniform float showCar;
    varying vec3 world;
    float grid(vec2 p){
      vec2 f=abs(fract(p-.5)-.5)/max(vec2(.0001),fwidth(p));
      return 1.-smoothstep(.0,.85,min(f.x,f.y));
    }
    float spot(vec2 p,vec2 extent){
      p/=extent;return exp(-dot(p,p));
    }
    void main(){
       vec2 p=world.xz;
       float falloff=exp(-dot(p,p)*.017);
       vec3 col=mix(vec3(.027,.063,.114),vec3(.091,.152,.218),falloff);
       col+=vec3(.07,.095,.124)*(grid(p)*.71+grid(p*4.)*.19)*falloff;
       float strip=1.-smoothstep(.0,.009,abs(abs(p.y)-2.25));
       float tick=1.-smoothstep(.0,.008,abs(fract(p.x*2.+.5)-.5));
       float bar=strip+tick*step(2.25,abs(p.y))*step(abs(p.y),2.32);
       col+=vec3(.16,.22,.26)*bar*falloff;
       vec2 d=vec2(p.x-(p.x<0.?-1.73:1.83),abs(p.y)-(p.x<0.?.845:.805));
       float ao=.63*spot(p,vec2(2.71,.94))+.30*spot(p-vec2(.3,0.),vec2(1.45,.72))
              +.54*spot(d,vec2(.47,.31))+.64*spot(d,vec2(.19,.19))
              +.73*spot(p+vec2(2.52,0.),vec2(.31,.92));
       if(showCar>.1){
         vec2 uv=gl_FragCoord.xy/viewport;
         vec3 refl=textureLod(mirror,vec2(1.-uv.x,uv.y),2.6).rgb;
         col+=sqrt(max(refl,vec3(0.)))*.18*falloff;
         col*=1.-min(ao,.88);
       }
       gl_FragColor=vec4(col,1.);
    }`,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.001;
  scene.add(ground);
  const black = new T.Color(0x000000);
  const last = new T.Matrix4();
  function render(camera, refresh = false) {
    const u = ground.material.uniforms;
    u.showCar.value = car.visible ? 1 : 0;
    renderer.getDrawingBufferSize(u.viewport.value);
    camera.updateMatrixWorld();
    if (car.visible && (refresh || !last.equals(camera.matrixWorld))) {
      last.copy(camera.matrixWorld);
      mirror.copy(camera);
      const dir = camera.getWorldDirection(new T.Vector3());
      const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      up.y *= -1;
      dir.y *= -1;
      mirror.position.y *= -1;
      mirror.up.copy(up);
      mirror.lookAt(dir.add(mirror.position));
      const save = scene.background;
      scene.background = black;
      scene.children.forEach((obj) => {
        if (obj.isMesh) {
          obj.userData.was = obj.visible;
          obj.visible = false;
        }
      });
      renderer.setRenderTarget(target);
      renderer.render(scene, mirror);
      renderer.setRenderTarget(null);
      scene.children.forEach((obj) => {
        if (obj.isMesh) obj.visible = obj.userData.was;
      });
      scene.background = save;
    }
    renderer.render(scene, camera);
  }
  return { car, render };
}
