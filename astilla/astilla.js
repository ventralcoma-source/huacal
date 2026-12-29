/* ASTILLA 0.3
   Motor de escenas sobre three.js. Nació dentro de Huacal: cada canción es un mundo que se arma, avanza y se desarma.
   Aquí no hay música, cuentas ni letras. El motor solo pide dos datos por cuadro: qué tanto va (0 a 1) y a qué velocidad corre el tiempo.
   Guía de uso en README.md, ejemplo sin reproductor en index.html. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const VERSION='0.4.0';
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, damp=(a,b,k,dt)=>lerp(a,b,1-Math.exp(-k*dt));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small=Math.min(innerWidth,innerHeight)<600, sm=THREE.MathUtils.smoothstep;

/* ───────── Escena ───────── */
let renderer, pm, gpuName='', SOFT=false, IGPU=false, composer, lensPass, bloom;
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(32,1,.5,220);
const sun=new THREE.DirectionalLight('#fff4e2',1.75);
sun.position.set(-5,10,5);
sun.castShadow=true;
sun.shadow.mapSize.set(2048,2048);
sun.shadow.radius=5;
sun.shadow.bias=-.0004;
sun.shadow.normalBias=.02;
Object.assign(sun.shadow.camera,{left:-9,right:9,top:9,bottom:-9,near:1,far:34}); scene.add(sun);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(80,80),new THREE.ShadowMaterial({opacity:.26}));
floor.rotation.x=-Math.PI/2;
floor.receiveShadow=true;
scene.add(floor);
const backdrop=new THREE.Group();
scene.add(backdrop);
const V={tall:false,dist:20,aspect:1,tv:.268,half(z){ const h=(this.dist-z)*this.tv; return[h*this.aspect,h]; }};

/* ───────── Piezas ───────── */
const mat=(color,roughness=.6,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
function add(parent,geo,m,x=0,y=0,z=0){ const o=new THREE.Mesh(geo,m); o.position.set(x,y,z); o.castShadow=o.receiveShadow=true; parent.add(o); return o; }
const hex=c=>new THREE.Color(c), mix=(a,b,k)=>hex(a).lerp(hex(b),k), hdr=(c,k)=>hex(c).multiplyScalar(k), M=new THREE.Object3D();
const put3=(mesh,i,x,y,z,sx,sy=sx,sz=sx,rx=0,ry=0,rz=0)=>{ M.position.set(x,y,z); M.rotation.set(rx,ry,rz); M.scale.set(sx,sy,sz); M.updateMatrix(); mesh.setMatrixAt(i,M.matrix); };
const inst=(g,m,n,sh=true)=>{ const o=new THREE.InstancedMesh(g,m,n); o.frustumCulled=false; o.castShadow=o.receiveShadow=sh; return o; };
const glow=(map,o={})=>new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,fog:false,side:THREE.DoubleSide,...o});
const V3=(x,y,z)=>new THREE.Vector3(x,y,z);
const rng=s=>()=>{ s=(s+0x6D2B79F5)|0; let x=Math.imul(s^s>>>15,1|s); x=x+Math.imul(x^x>>>7,61|x)^x; return((x^x>>>14)>>>0)/4294967296; };
function canvasTex(w,h,draw,srgb=true,rep){ const c=document.createElement('canvas'); c.width=w; c.height=h; draw(c.getContext('2d'),w,h); const t=new THREE.CanvasTexture(c); if(srgb) t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8; t.wrapS=t.wrapT=THREE.RepeatWrapping; if(rep) t.repeat.set(...rep); return t; }
function woodPair(seed,tone,knots=2){ // veta a lo largo de u: color y relieve salen del mismo campo
  const W=1024,H=256,r=rng(seed), ks=Array.from({length:knots},()=>[r()*W,r()*H,10+r()*16]), o=Array.from({length:6},()=>[r()*6.28,.6+r()]), f=new Float32Array(W*H);
  const lines=Float32Array.from({length:2048},()=>r()), l=x=>{ x=((x%2048)+2048)%2048; const i=x|0,k=x-i; return lines[i]*(1-k)+lines[(i+1)%2048]*k; };
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){ let v=y+5*Math.sin(x*.0061*o[0][1]+o[0][0])+2.2*Math.sin(x*.019*o[1][1]+o[1][0]+y*.02), kn=0;
    for(const[a,b,s]of ks){ const dx=(x-a)/2.6,dy=y-b,d=Math.hypot(dx,dy); v+=Math.sign(dy||1)*s*1.3*Math.exp(-d/(s*1.5)); kn=Math.max(kn,Math.exp(-d*d/(s*s*.22))); }
    f[y*W+x]=clamp(.5*l(v*.16+90)+.28*l(v*.62+400)+.22*l(v*2.3+x*.012+800)-kn*.55,0,1); }
  const A=new THREE.Color(tone[0]).convertLinearToSRGB(),B=new THREE.Color(tone[1]).convertLinearToSRGB();
  const mk=(srgb,fn)=>canvasTex(W,H,g=>{ const im=g.createImageData(W,H); for(let i=0;i<W*H;i++){ const c=fn(f[i],i); im.data.set([c[0]*255,c[1]*255,c[2]*255,255],i*4); } g.putImageData(im,0,0); },srgb);
  return{ map:mk(true,(v,i)=>{ const n=.97+.06*lines[(i*7)%2048]; return[lerp(A.r,B.r,v)*n,lerp(A.g,B.g,v)*n,lerp(A.b,B.b,v)*n]; }), bump:mk(false,v=>[v,v,v]) };
}
const grain=canvasTex(256,256,(g,w,h)=>{ const r=rng(5),im=g.createImageData(w,h); for(let i=0;i<w*h;i++){ const v=118+r()*28; im.data.set([v,v,v,255],i*4); } g.putImageData(im,0,0); },false);
const phys=o=>new THREE.MeshPhysicalMaterial(o);
const lathe=(pts,s=96)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(...p)),s);
const puck=(r,h,b=.02,s=96)=>lathe([[0,-h/2],[r-b,-h/2],[r-b*.3,-h/2+b*.3],[r,-h/2+b],[r,h/2-b],[r-b*.3,h/2-b*.3],[r-b,h/2],[0,h/2]],s);
// junta en una sola malla todo lo quieto que comparte material: menos trabajo para la tarjeta
function fuse(group,keep=[]){ group.updateMatrixWorld(true); const b=new Map(); for(const o of [...group.children]){ if(!o.isMesh||o.isInstancedMesh||o.children.length||Array.isArray(o.material)||keep.includes(o)||!o.material.visible) continue; const k=o.material.uuid+o.castShadow; (b.get(k)||b.set(k,[]).get(k)).push(o); }
  for(const l of b.values()){ if(l.length<2) continue; const gs=l.map(o=>{ o.updateMatrix(); let g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone(); for(const a of Object.keys(g.attributes)) if(!['position','normal','uv'].includes(a)) g.deleteAttribute(a); g.clearGroups(); return g.applyMatrix4(o.matrix); }); const m=new THREE.Mesh(mergeGeometries(gs),l[0].material); m.castShadow=l[0].castShadow; m.receiveShadow=true; l.forEach(o=>{ group.remove(o); }); group.add(m); } }
const h1=n=>{ const s=Math.sin(n*127.1+3)*43758.5453; return s-Math.floor(s); };
let n3=null;
function noise3(){ if(n3) return n3; const N=64,out=new Uint8Array(N*N*N*2),r=rng(77);
  const wor=c=>{ const f=Float32Array.from({length:c*c*c*3},()=>r()), s=N/c; return(x,y,z)=>{ const X=x/s,Y=y/s,Z=z/s,ix=X|0,iy=Y|0,iz=Z|0; let m=9; for(let k=-1;k<2;k++)for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){ const q=((((iz+k+c)%c)*c+(iy+j+c)%c)*c+(ix+i+c)%c)*3,dx=ix+i+f[q]-X,dy=iy+j+f[q+1]-Y,dz=iz+k+f[q+2]-Z,d=dx*dx+dy*dy+dz*dz; if(d<m)m=d; } return 1-Math.min(1,Math.sqrt(m)); }; };
  const val=c=>{ const f=Float32Array.from({length:c*c*c},()=>r()), s=N/c, e=t=>t*t*(3-2*t); return(x,y,z)=>{ const X=x/s,Y=y/s,Z=z/s,i=X|0,j=Y|0,k=Z|0,a=e(X-i),b=e(Y-j),d=e(Z-k),g=(u,v,w)=>f[(((k+w)%c)*c+(j+v)%c)*c+(i+u)%c]; return lerp(lerp(lerp(g(0,0,0),g(1,0,0),a),lerp(g(0,1,0),g(1,1,0),a),b),lerp(lerp(g(0,0,1),g(1,0,1),a),lerp(g(0,1,1),g(1,1,1),a),b),d); }; };
  const w1=wor(4),w2=wor(8),w3=wor(16),v1=val(4),v2=val(8),v3=val(16),v4=val(32); let o=0;
  for(let z=0;z<N;z++)for(let y=0;y<N;y++)for(let x=0;x<N;x++){ const b=w2(x,y,z),c=w3(x,y,z),W=w1(x,y,z)*.6+b*.28+c*.12, v=v1(x,y,z)*.5+v2(x,y,z)*.27+v3(x,y,z)*.15+v4(x,y,z)*.08; out[o++]=clamp(W*.62+v*.5-.06,0,1)*255; out[o++]=clamp(v*.7+c*.3,0,1)*255; }
  { const h=new Uint32Array(256); for(let i=0;i<out.length;i+=2) h[out[i]]++; let a=0,b=255,q=0; while((q+=h[a])<N*N*N*.015)a++; q=0; while((q+=h[b])<N*N*N*.015)b--; for(let i=0;i<out.length;i+=2) out[i]=clamp((out[i]-a)/(b-a),0,1)*255; }
  n3=new THREE.Data3DTexture(out,N,N,N); n3.format=THREE.RGFormat; n3.wrapS=n3.wrapT=n3.wrapR=THREE.RepeatWrapping; n3.minFilter=n3.magFilter=THREE.LinearFilter; n3.unpackAlignment=1; n3.needsUpdate=true; return n3; }
const petals=(n,len,wid,cup,c0,c1,droop=0)=>{ // corola con degradado del centro a la punta
  const pos=[],col=[],idx=[],a0=hex(c0),a1=hex(c1),S1=5; for(let k=0;k<n;k++){ const a=k/n*6.2832+(k%2)*.07, ca=Math.cos(a),sa=Math.sin(a), o=pos.length/3; for(let i=0;i<=S1;i++){ const t=i/S1, w=wid*Math.pow(Math.sin(Math.PI*(.1+t*.82)),.65), x=.12+t*len, y=cup*t*t-droop*t*t*t+(k%2)*.012; for(const s of[-1,0,1]){ const z=s*w, yy=y+(s?w*.28:0); pos.push(x*ca-z*sa,yy,x*sa+z*ca); const c=a0.clone().lerp(a1,Math.min(1,t*1.5)).multiplyScalar(s?1:.88); col.push(c.r,c.g,c.b); } if(i<S1){ const q=o+i*3; idx.push(q,q+1,q+3,q+1,q+4,q+3,q+1,q+2,q+4,q+2,q+5,q+4); } } }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
const campo=(x,y,z,c=1)=>{ const D=noise3().image.data, f=v=>((v%64)+64)%64, X=Math.floor(x),Y=Math.floor(y),Z=Math.floor(z),a=x-X,b=y-Y,d=z-Z,g=(i,j,k)=>D[((f(Z+k)*64+f(Y+j))*64+f(X+i))*2+c]/255; return lerp(lerp(lerp(g(0,0,0),g(1,0,0),a),lerp(g(0,1,0),g(1,1,0),a),b),lerp(lerp(g(0,0,1),g(1,0,1),a),lerp(g(0,1,1),g(1,1,1),a),b),d); };
/* Lugar que ocupa lo que está al centro (mueble, producto, logo): [x, z, medio ancho, medio fondo]. Pasto, cerros y velas lo respetan */
let zonas=[[0,0,3,3]];
const libre=(x,z,a=0,b=4)=>sm(Math.min(...zonas.map(([cx,cz,w,d])=>Math.hypot(Math.max(0,Math.abs(x-cx)-w),Math.max(0,Math.abs(z-cz)-d)))),a,b);
let suave_;
const suave=()=>suave_??=canvasTex(128,128,g=>{ const q=g.createRadialGradient(64,64,0,64,64,64); [[0,1],[.12,.5],[.3,.16],[.6,.035],[1,0]].forEach(([p,a])=>q.addColorStop(p,`rgba(255,255,255,${a})`)); g.fillStyle=q; g.fillRect(0,0,128,128); });
function motas(n,{box,at=[0,0,0],vel=[0,-1,0],size=.06,color='#fff',vaiven=.3,suma=false,seed=1,op=1,parpadeo=0}){ const r=rng(seed), p=new Float32Array(n*3), a=new Float32Array(n*2); for(let i=0;i<n*3;i++) p[i]=r(); for(let i=0;i<n*2;i++) a[i]=r();
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(p,3)); g.setAttribute('a',new THREE.BufferAttribute(a,2)); const u={t:{value:0},k:{value:0},h:{value:900},c:{value:color.isColor?color:hex(color)},s:{value:size},B:{value:V3(...box)},O:{value:V3(...at)},v:{value:V3(...vel)},w:{value:vaiven},pa:{value:parpadeo}};
  const o=new THREE.Points(g,new THREE.ShaderMaterial({uniforms:u,transparent:true,depthWrite:false,blending:suma?THREE.AdditiveBlending:THREE.NormalBlending,
    vertexShader:'attribute vec2 a; uniform vec3 B,O,v; uniform float t,h,s,w,pa; varying float f; void main(){ vec3 q=mod(position*B+v*t*(.6+.8*a.x),B)-B*.5+O; q.x+=sin(t*(.5+a.y)+a.x*40.)*w; vec4 m=modelViewMatrix*vec4(q,1.); gl_Position=projectionMatrix*m; float z=s*(.4+1.2*a.y*a.y)*projectionMatrix[1][1]*h*.5/-m.z; f=min(1.,z)*(1.-pa*(.5+.5*sin(t*(1.+a.x*3.)+a.y*60.))); gl_PointSize=max(1.,z); }',
    fragmentShader:'uniform vec3 c; uniform float k; varying float f; void main(){ float d=length(gl_PointCoord-.5); float o=smoothstep(.5,.08,d)*k*f; if(o<.004) discard; gl_FragColor=vec4(c,o); }'})); o.frustumCulled=false;
  o.vivo=(t,k)=>{ u.t.value=t; u.k.value=k*op; u.h.value=rtS.height; o.visible=k>.004; }; o.u=u; return o; }
function estrellas(back,n=1300,cols=['#ffffff','#cfdcff','#ffe2c0'],seed=7){ const r=rng(seed), P=new Float32Array(n*3), C_=new Float32Array(n*3), s=Array.from({length:n},(_,i)=>{ const m=.15+Math.pow(r(),8)*4, c=hex(cols[i%cols.length]); C_.set([c.r*m,c.g*m,c.b*m],i*3); return[r()*2-1,r()*2-1,-48-r()*8]; }), g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.BufferAttribute(P,3)); g.setAttribute('color',new THREE.BufferAttribute(C_,3));
  const m=new THREE.PointsMaterial({vertexColors:true,size:small?1.4:1.7,sizeAttenuation:false,transparent:true,depthWrite:false,fog:false}), o=new THREE.Points(g,m); o.frustumCulled=false; back.add(o); o.layout=()=>{ s.forEach(([x,y,z],i)=>{ const[w,h]=V.half(z); P.set([x*w*1.15,y*h*1.35,z],i*3); }); g.attributes.position.needsUpdate=true; }; o.op=k=>m.opacity=k; return o; }
function agua(root,{color='#05070c',rugoso=.14,ola=.05,metal=0,env=1}={}){ const u={uT:{value:0},uO:{value:ola}}, m=new THREE.MeshStandardMaterial({color,roughness:rugoso,metalness:metal,envMapIntensity:env,depthWrite:false});
  m.onBeforeCompile=s=>{ Object.assign(s.uniforms,u); s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vQ;').replace('#include <begin_vertex>','#include <begin_vertex>\nvQ=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vQ; uniform float uT,uO; vec2 ola(vec2 p){ vec2 g=vec2(0.); float a=1.,f=.55; for(int i=0;i<6;i++){ float r=float(i)*2.4+.6; vec2 d=vec2(cos(r),sin(r)); g+=d*cos(dot(p,d)*f+uT*(.7+f*.35)+r*3.)*a*f; a*=.62; f*=1.75; } return g; }')
     .replace('#include <normal_fragment_begin>','#include <normal_fragment_begin>\n{ float L=1./(1.+length(vQ-cameraPosition)*.03); vec2 g=ola(vQ.xz)*uO*L; normal=normalize((viewMatrix*vec4(normalize(vec3(-g.x,1.,-g.y)),0.)).xyz); }'); };
  const o=new THREE.Mesh(new THREE.PlaneGeometry(260,200),m); o.rotation.x=-Math.PI/2; o.position.set(0,-.012,-50); o.renderOrder=-5; root.add(o); o.u=u; root.userData.espejo={o,u,rugoso,k:1}; return o; }
function terreno(root,m,f,{w=130,d=95,nx=small?120:220,nz=small?90:160,z=-28,tono}={}){ const g=new THREE.PlaneGeometry(w,d,nx,nz); g.rotateX(-Math.PI/2); g.translate(0,0,z); const a=g.attributes.position, c=tono&&new Float32Array(a.count*3); for(let i=0;i<a.count;i++){ const x=a.getX(i),q=a.getZ(i), l=libre(x,q,.2,5), y=f(x,q)*l; a.setY(i,y-.012); if(c){ const k=tono(x,q,y,l); c.set([k.r,k.g,k.b],i*3); } } if(c) g.setAttribute('color',new THREE.BufferAttribute(c,3)); g.computeVertexNormals(); const o=new THREE.Mesh(g,m); o.receiveShadow=true; root.add(o); return o; }
const piso=(root,m,s=220)=>{ const o=new THREE.Mesh(new THREE.PlaneGeometry(s,s),m); o.rotation.x=-Math.PI/2; o.position.set(0,-.012,-s*.3); o.receiveShadow=true; root.add(o); const ru=Math.min(m.roughness??1,m.clearcoat>.3?(m.clearcoatRoughness+.12):1); if(ru<.5&&!root.userData.espejo) root.userData.espejo={o,rugoso:ru,k:sm(.5-ru,0,.3)*.75}; return o; };
const hojaG=(len,wid,curva,c0,c1,{n=9,punta=.55,nervio=.12}={})=>{ const pos=[],col=[],idx=[],a=hex(c0),b=hex(c1); for(let i=0;i<=n;i++){ const t=i/n, w=wid*Math.pow(Math.sin(Math.PI*Math.min(1,.04+t*.96)**punta),.85), an=curva*t, y=curva?Math.sin(an)/curva*len:t*len, z=curva?(1-Math.cos(an))/curva*len:0; for(const s of[-1,-.5,0,.5,1]){ pos.push(s*w,y,z+Math.abs(s)*w*nervio*3); const c=a.clone().lerp(b,t).multiplyScalar(s?1-.12*Math.abs(s):.8); col.push(c.r,c.g,c.b); } if(i<n) for(let j=0;j<4;j++){ const q=i*5+j; idx.push(q,q+1,q+5,q+1,q+6,q+5); } }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
const pintaG=(g,c)=>{ c=hex(c); const n=g.attributes.position.count, a=new Float32Array(n*3); for(let i=0;i<n;i++) a.set([c.r,c.g,c.b],i*3); g.setAttribute('color',new THREE.BufferAttribute(a,3)); g.deleteAttribute('uv'); return g; };
const OSC={ink:'#f3efe8',room:'#0b0b0e',shake:0}, CLA={ink:'#14201f',room:'#e6e7ea',shake:0};
function velas(root,L,{espejo=false,plato=true}={}){ const n=L.length, vg=lathe([[0,0],[1,0],[1,.94],[.93,1],[.8,.96],[0,.93]],28), oro=mat('#d9a441',.25,1), cu=inst(vg,phys({color:'#f3e3c4',roughness:.55,emissive:'#ff9a3c',emissiveIntensity:.14}),n), pa=inst(new THREE.CylinderGeometry(.008,.008,.09,5),mat('#1a120c',1),n,false), pl=plato&&inst(lathe([[0,0],[.95,0],[1,.05],[.9,.03],[0,.03]],28),oro,n); root.add(cu,pa); if(pl) root.add(pl);
  const u={t:{value:0},k:{value:0}}, af=new Float32Array(n*2), g=new THREE.PlaneGeometry(1,1).translate(0,.5,0); g.setAttribute('a',new THREE.InstancedBufferAttribute(af,2)); const mk=e=>inst(g,new THREE.ShaderMaterial({uniforms:{...u,e:{value:e}},side:THREE.DoubleSide,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,vertexShader:'attribute vec2 a; varying vec2 q,b; uniform float t,e; void main(){ q=uv; b=a; vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); if(e<1.) w.x+=sin(w.y*9.+t*1.6+a.x)*.05; gl_Position=projectionMatrix*viewMatrix*w; }',fragmentShader:'uniform float t,k,e; varying vec2 q,b; void main(){ vec2 p=vec2(q.x*2.-1.,q.y); float h=p.y*1.9; p.x+=sin(t*5.+b.x*9.+h*2.)*.06*h+sin(t*2.1+b.x*5.)*.05*h; float w=.2*sqrt(max(0.,h*3.2))*max(0.,1.-h)*1.25; float f=smoothstep(w,w*.25,abs(p.x))*step(h,1.)*smoothstep(0.,.05,h); vec3 c=mix(vec3(.25,.35,1.)*.5,vec3(1.,.62,.2)*3.,smoothstep(.0,.25,h)); c=mix(c,vec3(1.,.9,.62)*4.,smoothstep(w*.7,0.,abs(p.x))*smoothstep(.1,.35,h)*smoothstep(.95,.5,h)); vec2 d=vec2(p.x,(h-.45)*.75); float g=exp(-dot(d,d)*7.)*.4*smoothstep(1.,.6,abs(p.x))*smoothstep(0.,.2,q.y)*smoothstep(1.,.7,q.y); gl_FragColor=vec4((c*f+vec3(1.,.5,.16)*g)*b.y*k*e,1.); }'}),n,false), lla=mk(1), ref=espejo&&mk(.5); root.add(lla); if(ref) root.add(ref);
  return{ poner(){ L.forEach((v,i)=>{ put3(cu,i,v.X,v.y+.02,v.Z,v.R,v.h,v.R); put3(pa,i,v.X,v.y+v.h*.95+.05,v.Z,1); if(pl) put3(pl,i,v.X,v.y,v.Z,v.R*1.6,1,v.R*1.6); }); [cu,pa,pl].forEach(o=>o&&(o.instanceMatrix.needsUpdate=true)); },
    vivo(p,k,T){ u.t.value=T; u.k.value=k; let s=0; L.forEach((v,i)=>{ const q=sm(p,v.at,v.at+.03), z=v.R*3.4+.28, y=v.y+v.h*.95+.03; s+=q; af[i*2]=i*1.7; af[i*2+1]=q; put3(lla,i,v.X,y,v.Z+.02,z*q+1e-5,z*1.5*q+1e-5,1); if(ref) put3(ref,i,v.X,-y-.02,v.Z,z*q+1e-5,-z*2.1*q-1e-5,1); }); lla.instanceMatrix.needsUpdate=g.attributes.a.needsUpdate=true; if(ref) ref.instanceMatrix.needsUpdate=true; return s/n; } }; }

/* ───────── Muros con shader propio y materiales reales ───────── */
const MG=`precision highp sampler3D; uniform sampler3D n; uniform float t,k,p,s; uniform vec2 z; uniform vec3 a,b,c; varying vec2 q,w;
#define C(r,g,b) pow(vec3(r,g,b),vec3(2.2))
float h1(float x){ return fract(sin(x*127.1)*43758.5453); } float h2(vec2 x){ return fract(sin(dot(x,vec2(127.1,311.7)))*43758.5453); }
float no(vec2 x){ return texture(n,vec3(x*.125,.37)).g; }
float fb(vec2 x){ return texture(n,vec3(x*.016,.2)).g*.5+texture(n,vec3(x*.037,.6)).g*.29+texture(n,vec3(x*.083,.8)).g*.15+texture(n,vec3(x*.19,.1)).g*.06; }
float nd(vec2 x){ return texture(n,vec3(x*.0115,.31)).r*.52+texture(n,vec3(x*.029,.62+t*.0015)).r*.27+texture(n,vec3(x*.071,.85)).r*.14+texture(n,vec3(x*.17,.12+t*.003)).r*.07; }
// nube con espesor: la luz se va apagando al atravesarla
vec3 nubes(vec2 x,vec3 cielo,vec3 som,vec3 luz,float cant){ float u=.66-cant, d=nd(x), m=smoothstep(u,u+.15,d); if(m<.003) return cielo; float o=0.; for(int i=1;i<5;i++) o+=max(0.,nd(x+vec2(.42,.9)*float(i*i)*.42)-u); float l=exp(-o*5.2), bo=smoothstep(u+.2,u+.02,d); vec3 g=mix(som,luz,clamp(l*1.12+bo*.22,0.,1.15)); return mix(cielo,g,m); }
float lineas(){ return .93+.07*sin(gl_FragCoord.y*2.1); } mat2 ro(float a){ return mat2(cos(a),-sin(a),sin(a),cos(a)); }
`;
function mMuro(root,w,h,frag,{pos=[0,0,0],cols=['#fff','#fff','#fff'],s=0,alfa=true,suma=false,orden=-20,geo}={}){ const u={n:{value:noise3()},t:{value:0},k:{value:0},p:{value:0},s:{value:s},z:{value:new THREE.Vector2(w/2,h/2)},a:{value:hex(cols[0])},b:{value:hex(cols[1]||cols[0])},c:{value:hex(cols[2]||cols[0])}};
  const o=new THREE.Mesh(geo||new THREE.PlaneGeometry(w,h),new THREE.ShaderMaterial({uniforms:u,transparent:alfa,depthWrite:!alfa,side:THREE.DoubleSide,blending:suma?THREE.AdditiveBlending:THREE.NormalBlending,vertexShader:'uniform vec2 z; varying vec2 q,w; void main(){ q=uv; w=(uv-.5)*2.*z; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',fragmentShader:MG+frag}));
  o.position.set(...pos); o.renderOrder=orden; o.frustumCulled=false; root.add(o); o.u=u; o.vivo=(t,k,p=0)=>{ u.t.value=t; u.k.value=k; u.p.value=p; }; return o; }
function mTelon(back,frag,o={}){ const m=mMuro(back,1,1,frag,{pos:[0,0,-56],...o}); m.layout=()=>{ const[w,h]=V.half(-56); m.scale.set(w*2.3,h*2.4,1); m.u.z.value.set(w*1.15,h*1.2); }; m.layout(); return m; }
const mMira=o=>({ao:1,somb:17,env:'studio',envI:.2,sunDir:V3(-.4,.8,.5),sun:hex('#fff'),power:1.6,enamel:'#dddddd',wood:'#e4d6c6',bloom:.2,dof:.15,fill:.26,fog:[24,95],glare:hex('#000'),glareDir:V3(0,.2,-1),...o,sky:o.sky.map(x=>x.isColor?x:hex(x))});
const mLuz=(root,c,d=22,x=0,y=4,z=0)=>{ const l=new THREE.PointLight(c,0,d,2); l.position.set(x,y,z); root.add(l); return l; };
const mCuadros=(c1,c2,S=1.5,s=220)=>canvasTex(256,256,g=>{ g.fillStyle=c1; g.fillRect(0,0,256,256); g.fillStyle=c2; g.fillRect(0,0,128,128); g.fillRect(128,128,128,128); },true,[s/(2*S),s/(2*S)]);
const mCaja=(w,h,d,r=.05,s=3)=>new RoundedBoxGeometry(w,h,d,s,Math.min(r,w/2.01,h/2.01,d/2.01));
const mPinta=(o,cols)=>{ for(let i=0;i<o.count;i++) o.setColorAt(i,hex(cols[i%cols.length])); o.instanceColor.needsUpdate=true; return o; };
const mListo=(...l)=>l.forEach(o=>o.instanceMatrix.needsUpdate=true);
const mPaso=t=>calm?t*.15:t;
const relT={}, mRel=id=>{ if(relT[id]) return relT[id]; const c=document.createElement('canvas'); c.width=c.height=4; const g=c.getContext('2d'); g.fillStyle='#8080ff'; g.fillRect(0,0,4,4); const x=relT[id]=new THREE.Texture(c); x.wrapS=x.wrapT=THREE.RepeatWrapping; x.anisotropy=8; x.needsUpdate=true; import(`https://cdn.jsdelivr.net/npm/@pmndrs/assets@1.7.0/normals/00${String(id).padStart(2,'0')}.webp.js`).then(async m=>{ const i=new Image(); i.src=m.default; await i.decode(); x.dispose(); x.image=i; x.needsUpdate=true; }).catch(()=>{}); return x; };
function mReal(m,{n=21,e=.5,f=.7,suc=.28,loc=false,pat='',poro=0}={}){ const u={rT:{value:mRel(n)},rN:{value:noise3()},rP:{value:new THREE.Vector4(e,f,suc,poro)}}; m.onBeforeCompile=s=>{ Object.assign(s.uniforms,u); s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 rQ,rW;').replace('#include <begin_vertex>',`#include <begin_vertex>\n{ vec4 rq=vec4(transformed,1.); vec3 rn=normal; ${loc?'':'\n#ifdef USE_INSTANCING\nrq=instanceMatrix*rq; rn=mat3(instanceMatrix)*rn;\n#endif\nrq=modelMatrix*rq; rn=mat3(modelMatrix)*rn;'} rQ=rq.xyz; rW=rn; }`);
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>\nprecision highp sampler3D; varying vec3 rQ,rW; ${loc?'uniform mat3 normalMatrix;':''} uniform sampler2D rT; uniform sampler3D rN; uniform vec4 rP; vec3 rD; float rM,rA; float rh(vec2 x){ return fract(sin(dot(x,vec2(127.1,311.7)))*43758.5453); }`)
     .replace('#include <color_fragment>',`#include <color_fragment>
{ vec3 w=pow(abs(normalize(rW)),vec3(5.)); w/=w.x+w.y+w.z; vec3 q=rQ*rP.x; vec2 a=texture2D(rT,q.zy).xy*2.-1., b=texture2D(rT,q.xz).xy*2.-1., c=texture2D(rT,q.xy).xy*2.-1.; rD=vec3(0.,a.y,a.x)*w.x+vec3(b.x,0.,b.y)*w.y+vec3(c.x,c.y,0.)*w.z; rM=texture(rN,rQ*.045+.3).g*.55+texture(rN,rQ*.17).g*.3+texture(rN,rQ*.61).g*.15; rA=1.; vec3 dc=diffuseColor.rgb; ${pat} float gr=texture(rN,rQ*2.3).g; dc*=mix(1.-rP.z,1.+rP.z*.45,smoothstep(.25,.72,rM))*(1.-rP.z*.35*(1.-gr)); dc*=1.-min(.4,length(rD)*.3*rP.y); dc=mix(dc,dc*vec3(.8,.76,.7),smoothstep(.5,.2,rM)*rP.z); diffuseColor.rgb=dc*rA; }`)
     .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor*(.78+.5*rM)+rP.w*(rM-.5),.04,1.);')
     .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>\nnormal=normalize(normal+mat3(${loc?'normalMatrix':'viewMatrix'})*rD*rP.y);`); }; m.customProgramCacheKey=()=>'mR'+loc+pat; return m; }
const mM=(c,ro=.8,o={},me=0)=>mReal(mat(c,ro,me),o);
function mPasto(root,alto,cols,n,{an=16,prof=40,h=.5,z0=8,sep=.35}={}){ const r=rng(31), pos=[],nor=[],alt=[],ix=[]; for(let b=0;b<6;b++){ const a=r()*6.28,d=r()*.13,x=Math.cos(a)*d,z=Math.sin(a)*d,l=.65+r()*.6,cu=.12+r()*.34,w=.017+r()*.011,ca=Math.cos(a),sa=Math.sin(a),o=pos.length/3; for(let i=0;i<4;i++){ const t=i/3,y=t*l,q=cu*t*t,ww=w*(1-t*.92); for(const s of[-1,1]){ pos.push(x+ca*q-sa*ww*s,y,z+sa*q+ca*ww*s); nor.push(ca*.35,1,sa*.35); alt.push(t); } if(i<3) ix.push(o+i*2,o+i*2+1,o+i*2+2,o+i*2+1,o+i*2+3,o+i*2+2); } }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3)); g.setAttribute('al',new THREE.Float32BufferAttribute(alt,1)); g.setIndex(ix); const u={uT:{value:0},uK:{value:1}}, m=new THREE.MeshStandardMaterial({roughness:.75,side:THREE.DoubleSide}); m.onBeforeCompile=s=>{ Object.assign(s.uniforms,u); s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nattribute float al; varying float vA; uniform float uT,uK;').replace('#include <begin_vertex>','#include <begin_vertex>\n{ vec3 b=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz; vA=al; transformed.y*=uK; transformed.x+=(sin(uT*1.2+b.x*.33+b.z*.25)*.5+sin(uT*2.6+b.x*1.1-b.z*.5)*.2)*.22*al*al; }'); s.fragmentShader=s.fragmentShader.replace('#include <common>','#include <common>\nvarying float vA;').replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=mix(.16,1.2,smoothstep(0.,.9,vA));').replace('#include <normal_fragment_begin>','vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal; float faceDirection=1.;'); };
  const N=small?n*.55|0:n, o=inst(g,m,N,false); o.receiveShadow=true; const C_=cols.map(hex), c=new THREE.Color(); for(let i=0;i<N;i++){ let x,z,q=0; do{ const f=Math.pow(r(),1.7); z=z0-f*prof; x=(r()*2-1)*(an*.55+f*an*1.9); }while(libre(x,z,0,sep)<.99&&q++<9); const l=libre(x,z,.2,5), s=h*(.7+r()*.6)*(1+Math.max(0,-z)*.028); put3(o,i,x,alto(x,z)*l-.02,z,s*1.5,q>8?1e-4:s,s*1.5,0,r()*6.28,0); o.setColorAt(i,c.copy(C_[Math.floor(r()*C_.length)]).multiplyScalar(.7+campo(x*.5,7,z*.5)*.65)); } root.add(o); o.vivo=(t,k)=>{ u.uT.value=t; u.uK.value=k; }; return o; }
const abTubo=(g,pts,R,m,n=48,s=8,cer=false)=>add(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q=>V3(...q)),cer),n,R,s,cer),m);
const jbHaz=(root,c,W,H,pos,o={})=>mMuro(root,W,H,'void main(){ float y=1.-q.y, m=mix(.06,1.,y), x=abs(w.x)/z.x; float f=pow(smoothstep(m,0.,x),1.7)*smoothstep(1.,.1,y)*smoothstep(0.,.015,y)/(.35+y*1.4); f*=.7+.6*no(vec2(w.x*.7+s*7.,w.y*.4+t*.6)); gl_FragColor=vec4(a*f*k*p,1.); }',{pos,cols:[c],suma:true,orden:6,geo:new THREE.PlaneGeometry(W,H).translate(0,-H/2,0),...o});

/* ───────── Escultura y huesos ─────────
   Formas orgánicas a partir de una función de distancia: se redondean y se funden entre sí, y los huecos salen oscuros solos */
const dCap=(x,y,z,a,b,r0,r1=r0)=>{ const X=b[0]-a[0],Y=b[1]-a[1],Z=b[2]-a[2],u=x-a[0],v=y-a[1],w=z-a[2],h=Math.max(0,Math.min(1,(u*X+v*Y+w*Z)/(X*X+Y*Y+Z*Z))); return Math.hypot(u-X*h,v-Y*h,w-Z*h)-(r0+(r1-r0)*h); };
const dElip=(x,y,z,c,r)=>{ const u=(x-c[0])/r[0],v=(y-c[1])/r[1],w=(z-c[2])/r[2],k=Math.sqrt(u*u+v*v+w*w)||1e-6, q=Math.hypot(u/r[0],v/r[1],w/r[2])||1e-6; return k*(k-1)/q; };
const dUne=(a,b,k)=>{ const h=Math.max(k-Math.abs(a-b),0)/k; return Math.min(a,b)-h*h*k*.25; }, dResta=(a,b,k)=>-dUne(-a,b,k);
function escultura(f,a,b,c,{claro='#ffffff',hondo='#2a1c10',alc=.1}={}){ const n=[0,1,2].map(i=>Math.ceil((b[i]-a[i])/c)+1), [X,Y,Z]=n, D=new Float32Array(X*Y*Z), I=new Int32Array(X*Y*Z).fill(-1), at=(i,j,k)=>i+X*(j+Y*k), pos=[],nor=[],col=[],ix=[], C1=hex(claro), C0=hex(hondo), q=new THREE.Color();
  for(let k=0;k<Z;k++)for(let j=0;j<Y;j++)for(let i=0;i<X;i++) D[at(i,j,k)]=f(a[0]+i*c,a[1]+j*c,a[2]+k*c);
  const E=[[0,1],[0,2],[0,4],[1,3],[1,5],[2,3],[2,6],[3,7],[4,5],[4,6],[5,7],[6,7]], v=new Float32Array(8);
  for(let k=0;k<Z-1;k++)for(let j=0;j<Y-1;j++)for(let i=0;i<X-1;i++){ let m=0; for(let o=0;o<8;o++){ v[o]=D[at(i+(o&1),j+(o>>1&1),k+(o>>2&1))]; if(v[o]<0) m++; } if(!m||m===8) continue; let x=0,y=0,z=0,s=0; for(const[p,r]of E) if((v[p]<0)!==(v[r]<0)){ const t=v[p]/(v[p]-v[r]); x+=(p&1)+((r&1)-(p&1))*t; y+=(p>>1&1)+((r>>1&1)-(p>>1&1))*t; z+=(p>>2&1)+((r>>2&1)-(p>>2&1))*t; s++; }
    const px=a[0]+(i+x/s)*c,py=a[1]+(j+y/s)*c,pz=a[2]+(k+z/s)*c,e=c*.4; let nx=f(px+e,py,pz)-f(px-e,py,pz),ny=f(px,py+e,pz)-f(px,py-e,pz),nz=f(px,py,pz+e)-f(px,py,pz-e); const l=Math.hypot(nx,ny,nz)||1; nx/=l;ny/=l;nz/=l; I[at(i,j,k)]=pos.length/3; pos.push(px,py,pz); nor.push(nx,ny,nz); q.copy(C0).lerp(C1,clamp(f(px+nx*alc,py+ny*alc,pz+nz*alc)/alc,0,1)**1.4); col.push(q.r,q.g,q.b); }
  const cara=(p,r,s,t,al)=>{ if(p<0||r<0||s<0||t<0) return; al?ix.push(p,r,s,p,s,t):ix.push(p,s,r,p,t,s); };
  for(let k=1;k<Z-1;k++)for(let j=1;j<Y-1;j++)for(let i=1;i<X-1;i++){ const d=D[at(i,j,k)]<0; if(d!==D[at(i+1,j,k)]<0) cara(I[at(i,j-1,k-1)],I[at(i,j,k-1)],I[at(i,j,k)],I[at(i,j-1,k)],d); if(d!==D[at(i,j+1,k)]<0) cara(I[at(i-1,j,k-1)],I[at(i-1,j,k)],I[at(i,j,k)],I[at(i,j,k-1)],d); if(d!==D[at(i,j,k+1)]<0) cara(I[at(i-1,j-1,k)],I[at(i,j-1,k)],I[at(i,j,k)],I[at(i-1,j,k)],d); }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); g.setIndex(ix); return g; }
/* Esqueletos con articulaciones: se dice dónde van la cadera, las manos y los pies, y codos y rodillas se doblan solos.
   Un solo dibujo por tipo de hueso, sin importar cuántos haya. Miden 6.3 de alto y miran hacia +z */
const HU={}; function huesos(){ if(HU.craneo) return HU; const c=small?.034:.026, o={claro:'#ffffff',hondo:'#1a120b',alc:.09}, par=(x,f)=>f(Math.abs(x));
  HU.craneo=escultura((x,y,z)=>{ const X=Math.abs(x); let d=dElip(X,y,z,[0,.20,-.07],[.405,.42,.50]); d=dUne(d,dElip(X,y,z,[0,-.10,.22],[.27,.27,.22]),.16); d=dUne(d,dCap(X,y,z,[0,.09,.40],[.25,.075,.31],.055,.05),.07); d=dUne(d,dElip(X,y,z,[.255,-.10,.29],[.10,.06,.10]),.09); d=dUne(d,dCap(X,y,z,[.29,-.09,.24],[.385,-.03,-.06],.032),.04); d=dUne(d,dElip(X,y,z,[0,-.29,.30],[.175,.10,.15]),.08);
    d=dResta(d,dElip(X,y,z,[.158,-.015,.43],[.112,.10,.20]),.035); { const u=X-.035, v=y+.175; d=dResta(d,dElip(u*.93+v*.36,v*.93-u*.36,z,[0,0,.47],[.040,.088,.16]),.02); } d=dResta(d,dElip(X,y,z,[.50,.0,.20],[.11,.17,.19]),.1); d=dResta(d,dElip(X,y,z,[0,-.36,-.06],[.2,.15,.22]),.05);
    const a=Math.atan2(X,z-.20), t=Math.round(a/.235)*.235; if(y<-.3&&a<1.4) d=dUne(d,dElip(X,y,z,[Math.sin(t)*.165,-.405,.20+Math.cos(t)*.215],[.027,.065,.032]),.012); return d; },[-.56,-.56,-.68],[.56,.72,.58],c*.82,o);
  HU.mandibula=escultura((x,y,z)=>{ const X=Math.abs(x); let d=dCap(X,y,z,[.31,-.06,-.02],[.285,-.42,.03],.045,.05); d=dUne(d,dCap(X,y,z,[.285,-.42,.03],[.10,-.60,.38],.05,.05),.06); d=dUne(d,dElip(X,y,z,[0,-.60,.40],[.13,.062,.055]),.07); const a=Math.atan2(X,z-.20), t=(Math.floor(a/.235)+.5)*.235; if(a<1.35) d=dUne(d,dElip(X,y,z,[Math.sin(t)*.155,-.525,.20+Math.cos(t)*.20],[.025,.055,.028]),.012); return d; },[-.42,-.72,-.12],[.42,.06,.52],c*.82,o);
  HU.torax=escultura((x,y,z)=>{ const X=Math.abs(x); let d=1e3; const zc=v=>-.20-.10*Math.sin(v/1.6*3.1416); for(let i=0;i<10;i++){ const v=i*.165; if(Math.abs(y-v)<.2) d=Math.min(d,dUne(dElip(X,y,z,[0,v,zc(v)],[.075,.055,.07]),dCap(X,y,z,[0,v,zc(v)-.06],[0,v-.05,zc(v)-.17],.025,.014),.03)); } d=dUne(d,dCap(X,y,z,[0,0,zc(0)],[0,1.55,zc(1.55)],.036),.03);
    for(let i=0;i<9;i++){ const e=i/8, yy=.12+i*.128, A=.50-.20*Math.pow(e,2.6)+.02*Math.sin(e*3), B=.36-.13*Math.pow(e,2.2), zq=z+.0; if(i<2&&zq>.10-.12*i) continue; const in_=.36*(1-e*.5), Y=y-(yy-(zq+.2)*in_*1.05)-.0, m=Math.hypot(X/A,(zq+.02)/B), r=(m-1)*Math.min(A,B)*1.06; d=Math.min(d,Math.hypot(r,Y*.93)-.030-.006*(1-e)); }
    d=dUne(d,Math.max(dElip(X,y,z,[0,.88,.335],[.075,.34,.03]),-1),.035); d=dUne(d,dCap(X,y,z,[.05,1.27,.24],[.60,1.36,-.06],.033,.036),.03); d=dUne(d,Math.max(dElip(X,y,z,[.40,.98,-.36],[.15,.30,.03]),-1),.03); d=dUne(d,dElip(X,y,z,[.60,1.27,-.08],[.075,.085,.075]),.05); return d; },[-.74,-.14,-.52],[.74,1.68,.46],c,{...o,alc:.055});
  HU.pelvis=escultura((x,y,z)=>{ const X=Math.abs(x); let d=1e3; for(let i=0;i<5;i++){ const v=.10+i*.145; d=Math.min(d,dElip(X,y,z,[0,v,-.12-.02*i],[.095,.06,.085])); } d=dUne(d,dCap(X,y,z,[0,.05,-.12],[0,.74,-.2],.045),.03); let l=dElip(X,y,z,[.27,.10,-.06],[.27,.25,.19]); l=dResta(l,dElip(X,y,z,[.20,.24,.10],[.30,.27,.24]),.04); d=dUne(d,l,.04); d=dUne(d,dElip(X,y,z,[0,-.05,-.17],[.13,.20,.055]),.05); d=dUne(d,dCap(X,y,z,[.27,-.10,.0],[.0,-.24,.13],.05,.04),.05); d=dUne(d,dCap(X,y,z,[.27,-.12,-.04],[.13,-.33,-.02],.05,.045),.04); d=dUne(d,dElip(X,y,z,[.29,-.11,0],[.09,.09,.09]),.05); return d; },[-.62,-.46,-.40],[.62,.84,.34],c,o);
  const largo=(L,r,ca)=>(x,y,z)=>{ let d=dCap(x,y,z,[0,-.05,0],[0,-L+.06,0],r,r*.92); d=dUne(d,dElip(x,y,z,[0,-.02,0],[ca,ca*.95,ca]),.08); d=dUne(d,dElip(x,y,z,[ca*.5,-L+.03,0],[ca*.62,ca*.7,ca*.75]),.05); return dUne(d,dElip(x,y,z,[-ca*.5,-L+.03,0],[ca*.62,ca*.7,ca*.75]),.05); };
  HU.humero=escultura(largo(1.12,.048,.092),[-.17,-1.26,-.16],[.17,.13,.16],c,o); HU.femur=escultura(largo(1.45,.060,.115),[-.2,-1.62,-.18],[.2,.16,.18],c,o);
  HU.tibia=escultura((x,y,z)=>{ let d=dCap(x,y,z,[0,-.04,0],[0,-1.36,0],.055,.045); d=dUne(d,dElip(x,y,z,[0,-.03,0],[.13,.075,.10]),.07); d=dUne(d,dElip(x,y,z,[0,-1.37,0],[.085,.07,.08]),.05); return Math.min(d,dUne(dCap(x,y,z,[.115,-.12,-.03],[.085,-1.38,-.01],.024),dElip(x,y,z,[.09,-1.40,0],[.04,.06,.045]),.04)); },[-.2,-1.52,-.16],[.2,.12,.16],c,{...o,alc:.03});
  HU.brazo=escultura((x,y,z)=>{ let d=Math.min(dCap(x,y,z,[-.045,-.02,0],[-.05,-.96,.02],.038,.034),dCap(x,y,z,[.05,-.0,0],[.045,-.96,-.02],.034,.038)); d=dUne(d,dElip(x,y,z,[0,-.02,0],[.10,.065,.07]),.05); d=dUne(d,dElip(x,y,z,[0,-1.03,0],[.095,.07,.05]),.05); for(let i=0;i<4;i++){ const u=(i-1.5)*.052, k=1-Math.abs(i-1.3)*.07; d=Math.min(d,dUne(dCap(x,y,z,[u,-1.09,0],[u*1.35,-1.30,.015],.021,.026),dUne(dCap(x,y,z,[u*1.35,-1.31,.015],[u*1.5,-1.31-.15*k,.085],.022,.019),dCap(x,y,z,[u*1.5,-1.32-.15*k,.09],[u*1.4,-1.31-.21*k,.19],.018,.012),.012),.012)); } return Math.min(d,dUne(dCap(x,y,z,[-.08,-1.07,.01],[-.155,-1.20,.06],.022),dCap(x,y,z,[-.155,-1.21,.06],[-.15,-1.32,.14],.02,.013),.012)); },[-.24,-1.62,-.12],[.24,.12,.28],c*.8,{...o,alc:.03});
  HU.pie=escultura((x,y,z)=>{ let d=dElip(x,y,z,[0,.07,-.13],[.08,.085,.12]); d=dUne(d,dElip(x,y,z,[0,.12,.05],[.10,.07,.13]),.06); for(let i=0;i<5;i++){ const u=(i-2)*.055, L=.56-Math.abs(i-1.2)*.045; d=Math.min(d,dUne(dCap(x,y,z,[u*.8,.10,.12],[u*1.25,.045,.38],.026,.028),dCap(x,y,z,[u*1.25,.04,.39],[u*1.35,.025,L],.024,.016),.014)); } return d; },[-.24,-.04,-.30],[.24,.24,.66],c*.9,o); return HU; }
function esqueletos(root,n,m){ const h=huesos(), K=Object.fromEntries(Object.entries(h).map(([k,g])=>{ const o=inst(g.clone(),m,k==='humero'||k==='brazo'||k==='femur'||k==='tibia'||k==='pie'?n*2:n); o.count=o.instanceMatrix.count; root.add(o); return[k,o]; }));
  const B=new THREE.Matrix4(),Pm=new THREE.Matrix4(),Tm=new THREE.Matrix4(),Cm=new THREE.Matrix4(),Q=new THREE.Matrix4(),R=new THREE.Matrix4(),e=new THREE.Euler(0,0,0,'YXZ'),a=V3(),b=V3(),c=V3(),d=V3(),x=V3(),y=V3(),z=V3(),f=V3();
  const gira=(M_,p,r)=>{ e.set(r[0]||0,r[1]||0,r[2]||0); return M_.makeRotationFromEuler(e).setPosition(p[0],p[1],p[2]); };
  const hueso=(o,i,p,q,polo,s)=>{ y.copy(p).sub(q).normalize(); z.copy(polo).addScaledVector(y,-polo.dot(y)); if(z.lengthSq()<1e-6) z.set(0,0,1).addScaledVector(y,-y.z); z.normalize(); x.crossVectors(y,z); Q.makeBasis(x.multiplyScalar(s),f.copy(y).multiplyScalar(s),z.multiplyScalar(s)).setPosition(p); o.setMatrixAt(i,Q); };
  const dobla=(p,q,l1,l2,polo,s)=>{ d.copy(q).sub(p); let D=d.length(); const M1=(l1+l2)*.998; if(D>M1){ q.copy(p).addScaledVector(d,M1/D); D=M1; } d.normalize(); const u=(l1*l1-l2*l2+D*D)/(2*D), v=Math.sqrt(Math.max(0,l1*l1-u*u)); c.copy(polo).addScaledVector(d,-polo.dot(d)).normalize(); return c.multiplyScalar(v).add(p).addScaledVector(d,u); };
  const po=V3(), cod=V3();
  /* i: cuál. q: {x,y,z,ry,s, cad:[x,y,z], rc:[giros], pecho:[giros], cabeza:[giros], boca, manos:[[x,y,z],[x,y,z]], pies:[[x,y,z,giro],...]}. Todo en medidas del cuerpo, con el piso en y=0 */
  const pon=(i,q)=>{ const s=q.s||1; B.makeRotationY(q.ry||0).scale(x.set(s,s,s)).setPosition(q.x||0,q.y||0,q.z||0);
    Pm.multiplyMatrices(B,gira(R,q.cad,q.rc||[0,0,0])); K.pelvis.setMatrixAt(i,Pm); Tm.multiplyMatrices(Pm,gira(R,[0,.76,-.0],q.pecho||[0,0,0])); K.torax.setMatrixAt(i,Tm); Cm.multiplyMatrices(Tm,gira(R,[0,1.60,-.16],q.cabeza||[0,0,0])); K.craneo.setMatrixAt(i,Q.multiplyMatrices(Cm,gira(R,[0,.40,.13],[0,0,0]))); K.mandibula.setMatrixAt(i,Q.multiplyMatrices(Q,gira(R,[0,0,0],[.05+(q.boca||0)*.34,0,0])));
    for(let j=0;j<2;j++){ const l=j?1:-1; a.set(l*.62,1.24,-.08).applyMatrix4(Tm); const m_=q.manos[j]; b.set(m_[0],m_[1],m_[2]).applyMatrix4(B); po.set(l*(q.codo?.[j]?.[0]??.7),q.codo?.[j]?.[1]??-.6,q.codo?.[j]?.[2]??-.7).transformDirection(B); cod.copy(dobla(a,b,1.12*s,1.03*s,po,s)); hueso(K.humero,i*2+j,a,cod,po.clone().negate(),s); hueso(K.brazo,i*2+j,cod,b,po.clone().negate(),s);
      a.set(l*.29,-.12,0).applyMatrix4(Pm); const p=q.pies[j]; b.set(p[0],p[1]+.14,p[2]).applyMatrix4(B); po.set(l*.22+Math.sin(p[3]||0)*.6,.1,1).transformDirection(B); cod.copy(dobla(a,b,1.45*s,1.37*s,po,s)); hueso(K.femur,i*2+j,a,cod,po,s); hueso(K.tibia,i*2+j,cod,b,po,s); Q.multiplyMatrices(B,gira(R,[p[0],p[1],p[2]],[p[4]||0,p[3]||0,0])); K.pie.setMatrixAt(i*2+j,Q); }
    return Cm; };
  return{pon,K,listo(){ for(const k in K) K[k].instanceMatrix.needsUpdate=true; }}; }

/* ───────── Luz de ambiente ───────── */
const envs={};
let envNow=null;
// luces de estudio, atardecer, bosque… vienen de @pmndrs/assets
function useEnv(name){ envNow=name; if(envs[name]?.tex) return void(scene.environment=envs[name].tex); if(envs[name]) return;
  envs[name]={}; import(`https://cdn.jsdelivr.net/npm/@pmndrs/assets@1.7.0/hdri/${name}.exr.js`).then(m=>new EXRLoader().loadAsync(m.default)).then(t=>{ const d=t.image.data, half=d instanceof Uint16Array, F=THREE.DataUtils.fromHalfFloat, G=THREE.DataUtils.toHalfFloat, n=d.length/(t.image.width*t.image.height); if(n>=3) for(let i=0;i<d.length;i+=n){ const c=[0,1,2].map(k=>half?F(d[i+k]):d[i+k]), l=c[0]*.2126+c[1]*.7152+c[2]*.0722; for(let k=0;k<3;k++){ const v=Math.min(65000,Math.max(0,lerp(c[k],l,.6))); d[i+k]=half?G(v):v; } } t.needsUpdate=true; t.mapping=THREE.EquirectangularReflectionMapping; envs[name].tex=pm.fromEquirectangular(t).texture; t.dispose(); if(envNow===name) scene.environment=envs[name].tex; }).catch(()=>{}); }

/* ───────── Cielo, nubes y acabado ───────── */
// cielo según hacia dónde mira cada pixel; sin mundo es un fondo de papel de estudio
const skyU={zen:{value:hex('#8fb7ad')},hor:{value:hex('#8fb7ad')},low:{value:hex('#8fb7ad')},gl:{value:hex('#000')},gd:{value:V3(0,0,-1)},iv:{value:new THREE.Matrix4()},cp:{value:V3()},st:{value:1},sp:{value:0},n:{value:null}};
const black3=new THREE.Data3DTexture(new Uint8Array(2),1,1,1);
black3.format=THREE.RGFormat;
black3.unpackAlignment=1;
black3.needsUpdate=true;
skyU.n.value=black3;
const sky=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({uniforms:skyU,depthTest:false,depthWrite:false,vertexShader:'varying vec2 q; void main(){ q=position.xy; gl_Position=vec4(position.xy,1.,1.); }',
  fragmentShader:`precision highp sampler3D; uniform sampler3D n; varying vec2 q; uniform vec3 zen,hor,low,gl,gd,cp; uniform mat4 iv; uniform float st,sp;
  void main(){ vec4 w=iv*vec4(q,1.,1.); vec3 d=normalize(w.xyz/w.w-cp); vec3 c=mix(hor,zen,smoothstep(0.,.24,d.y)); c=mix(c,low,smoothstep(0.,-.16,d.y));
    float g=max(0.,dot(d,normalize(gd))); c+=gl*(pow(g,9.)*.22+pow(g,90.)*.55+smoothstep(.99965,.9998,g)*14.);
    vec3 paper=zen*(1.06-.3*dot(q*vec2(.62,.75)-vec2(-.12,.12),q*vec2(.62,.75)-vec2(-.12,.12))); c=mix(c,paper,st);
    if(sp>.01){ vec3 p=d*1.3; float a=texture(n,p*.35).g, b=texture(n,p*.9+a*.3).g, e=texture(n,p*2.3).r; float f=smoothstep(.42,.75,a*.6+b*.4)*(.4+e); c+=sp*f*mix(vec3(.012,.014,.026),vec3(.040,.020,.016),smoothstep(.4,.7,b)); }
    gl_FragColor=vec4(c,1.); }`}));
sky.frustumCulled=false;
sky.renderOrder=-10;
scene.add(sky);
scene.fog=new THREE.Fog('#8fb7ad',200,400);
// nubes volumétricas: se calculan a menor resolución y respetan la profundidad de la escena
const fs=(uniforms,f)=>new THREE.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,vertexShader:'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }',fragmentShader:f});
const rtO={type:THREE.HalfFloatType,depthBuffer:false}, rtS=new THREE.WebGLRenderTarget(4,4,{type:THREE.HalfFloatType,samples:4}), rtC=new THREE.WebGLRenderTarget(4,4,{...rtO,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter}), rtM=new THREE.WebGLRenderTarget(4,4,rtO);
rtS.depthTexture=new THREE.DepthTexture(4,4,THREE.UnsignedIntType);
const cU={fr:{value:0},st:{value:72},n:{value:black3},dz:{value:rtS.depthTexture},iv:skyU.iv,cp:skyU.cp,t:{value:0},mode:{value:0},k:{value:0},sd:{value:V3(0,1,0)},sc:{value:hex('#fff')},at:{value:hex('#fff')},al:{value:hex('#fff')},hz:{value:hex('#fff')},gd:skyU.gd,A:{value:new THREE.Vector4()},B:{value:new THREE.Vector4()}};
const cloudMat=fs(cU,`precision highp sampler3D; uniform sampler3D n; uniform sampler2D dz; uniform mat4 iv; uniform vec3 cp,sd,sc,at,al,hz,gd; uniform vec4 A,B; uniform float t,mode,k,fr,st; varying vec2 u;
  #define N ${small?36:72}
  float box(vec2 p,vec4 b){ vec2 d=abs(p-b.xy)-b.zw; return length(max(d,0.))+min(max(d.x,d.y),0.); }
  float hondo; float den(vec3 p,bool fino){ hondo=0.;
    vec3 w=vec3(t*(mode<.5?.55:.16),0.,t*(mode<.5?.12:.04)); float lejos=smoothstep(-7.,-34.,p.z), c, top, base;
    float W=texture(n,vec3((p.xz+w.xz*.8)*.0105,.31)).r, W2=texture(n,vec3((p.zx+w.zx)*.027,.77)).r;
    if(mode<.5){ base=-13.; top=mix(-9.,-1.,smoothstep(.3,.62,W2))+lejos*smoothstep(.38,.62,W)*8.5; float lado=smoothstep(7.,14.,abs(p.x)); top+=lado*smoothstep(.4,.62,W2)*5.*(1.-lejos)*smoothstep(4.,-5.,p.z); c=.52; }
    else { base=-7.; top=-1.9+smoothstep(.3,.65,W2)*2.3+smoothstep(-5.,-11.,p.z)*.9+lejos*smoothstep(.35,.65,W)*2.6; float f=min(box(p.xz,A),box(p.xz,B)); top=mix(-.2,top,smoothstep(.2,5.,f)); c=.58; }
    top-=(1.-k)*9.; if(p.y>top||p.y<base) return 0.; hondo=top-p.y;
    float pr=sqrt(clamp((top-p.y)/(mode<.5?6.:2.8),0.,1.))*smoothstep(base,base+2.,p.y);
    float s=texture(n,(p+w)*vec3(.041,.055,.041)).r*.72+texture(n,(p+w)*.103+.4).r*.28; float d=s-(1.-pr*c*1.55); if(d<=0.) return 0.;
    if(fino){ float e=texture(n,(p+w*1.4)*.19).r*.65+texture(n,(p+w*1.8)*.47).r*.35; d-=(1.-e)*.3*(1.-smoothstep(.0,.5,d)); }
    return clamp(d*6.,0.,1.); }
  float fase(float c,float g){ return (1.-g*g)/pow(1.+g*g-2.*g*c,1.5)*.25; }
  void main(){ if(k<.01){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
    float z=texture2D(dz,u).r; vec4 w=iv*vec4(u*2.-1.,z*2.-1.,1.); vec3 P=w.xyz/w.w-cp; float lim=min(length(P),130.); if(z>.99999) lim=130.; vec4 w2=iv*vec4(u*2.-1.,1.,1.); vec3 d=normalize(w2.xyz/w2.w-cp);
    float Y1=mode<.5?12.:5., Y0=mode<.5?-13.:-7.; float a=(Y1-cp.y)/d.y, b=(Y0-cp.y)/d.y, t0=max(min(a,b),0.), t1=min(max(a,b),lim); if(cp.y<Y1&&cp.y>Y0) t0=0.; t0=max(t0,3.); if(t1<=t0){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
    float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+fr), T=1.; vec3 L=vec3(0.); float q=pow(t1/t0,1./st), x=t0*pow(q,j), ca=dot(d,sd), ph=mix(fase(ca,.55),fase(ca,-.18),.45)*1.9+.35; float gl=pow(max(0.,dot(d,normalize(gd))),6.);
    for(int i=0;i<N;i++){ if(float(i)>=st) break; float h=x*(q-1.); vec3 p=cp+d*x; float D=den(p,true), Z=hondo;
      if(D>.004){ float od=0., s=.35; vec3 l=p; for(int m=0;m<5;m++){ l+=sd*s; od+=den(l,m<2)*s; s*=1.75; }
        float sol=exp(-od*1.9)+.22*exp(-od*.4), polvo=1.-.55*exp(-D*5.); float alt=smoothstep(-6.,mode<.5?5.:1.,p.y);
        vec3 c=sc*sol*ph*polvo+mix(al,at,alt)*(.3+.6*exp(-Z*(mode<.5?.28:.6)))*(1.1-.3*D); c+=sc*gl*.55*exp(-D*2.); float H=1.-exp(-max(0.,x-18.)*(mode<.5?.011:.014)); c=mix(c,hz,H*.8); float e=exp(-D*h*3.2); L+=T*(1.-e)*c; T*=e; if(T<.012) break; }
      x*=q; }
    gl_FragColor=vec4(L,T<.012?0.:T); }`);
cU.A.value.set(1e4,1e4,0,0); cU.B.value.set(1e4,1e4,0,0);
const mU={s:{value:rtS.texture},c:{value:rtC.texture},dz:{value:rtS.depthTexture},px:{value:new THREE.Vector2()},k:{value:0},nf:{value:new THREE.Vector2()},ao:{value:0},pj:{value:new THREE.Vector2()},ts:{value:new THREE.Vector2()},ai:{value:null},re:{value:null},pa:{value:new THREE.Vector2(1,1)},ka:{value:0}};
const mixMat=fs(mU,`uniform sampler2D ai,re; uniform vec2 pa; uniform float ka; uniform sampler2D s,c,dz; uniform vec2 px,nf; uniform float k,ao; uniform vec2 pj,ts; varying vec2 u; float lin(float z){ return nf.x*nf.y/(nf.y-z*(nf.y-nf.x)); }
  vec3 vp(vec2 q){ float z=lin(texture2D(dz,q).r); return vec3((q*2.-1.)*pj*z,-z); }
  float ocl(){ vec3 P=vp(u); if(-P.z>75.) return 1.; vec3 a1=vp(u+vec2(ts.x,0.))-P,a2=P-vp(u-vec2(ts.x,0.)),b1=vp(u+vec2(0.,ts.y))-P,b2=P-vp(u-vec2(0.,ts.y)); vec3 N=normalize(cross(abs(a1.z)<abs(a2.z)?a1:a2,abs(b1.z)<abs(b2.z)?b1:b2)); float g=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), o=0.; for(int i=0;i<14;i++){ float f=(float(i)+.5)/14., r=mix(.12,1.5,f*f), h=g+float(i)*2.39996; vec2 q=u+vec2(cos(h),sin(h))*r*.5/(pj*-P.z); vec3 v=vp(q)-P; float d=dot(v,v); o+=max(0.,dot(v,N)-.02-.0015*-P.z)/(d+.06)*smoothstep(2.6,.3,sqrt(d))*.55; } return clamp(1.-o/14.*2.6,.12,1.); }
  void main(){ vec3 a=texture2D(s,u).rgb; if(ao>.01){ float l=dot(a,vec3(.3,.6,.1)); a*=mix(1.,mix(ocl(),1.,smoothstep(1.2,3.,l)),ao); } if(any(isnan(a))||any(isinf(a))) a=vec3(0.); a=clamp(a,0.,80.); if(k>.01){ float z0=lin(texture2D(dz,u).r); vec4 A=vec4(0.); float W=0.; vec2 f=fract(u/px)-.5, b0=u-f*px; for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){ vec2 q=b0+vec2(i,j)*px; vec2 e=vec2(i,j)-f; float z=lin(texture2D(dz,q).r), w=exp(-dot(e,e)*.36)/(.003+min(abs(z-z0)/z0,1.)); A+=texture2D(c,q)*w; W+=w; } A/=W; a=a*A.a+A.rgb; }
    if(ka>.5){ float z0=lin(texture2D(dz,u).r); vec4 A=vec4(0.),R=vec4(0.); float W=0.; vec2 f=fract(u/pa)-.5, b0=u-f*pa; for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){ vec2 q=b0+vec2(i,j)*pa, e=vec2(i,j)-f; float w=exp(-dot(e,e)*.9)/(.004+min(abs(lin(texture2D(dz,q).r)-z0)/z0,1.)); A+=texture2D(ai,q)*w; R+=texture2D(re,q)*w; W+=w; } A/=W; R/=W; if(!any(isnan(R))) a=a*(1.-R.a)+R.rgb; if(!any(isnan(A))) a=a*A.a+A.rgb; }
    gl_FragColor=vec4(a,1.); }`);
const lU={tDiffuse:{value:null},dz:{value:rtS.depthTexture},nf:mU.nf,fo:{value:20},ap:{value:0},px:{value:new THREE.Vector2()},t:{value:0},oscuro:{value:0},nl:{value:30}};
const lens=fs(lU,`uniform sampler2D tDiffuse,dz; uniform vec2 nf,px; uniform float fo,ap,t,oscuro,nl; varying vec2 u; float lin(float z){ return nf.x*nf.y/(nf.y-z*(nf.y-nf.x)); }
  float coc(float z){ return clamp((max(0.,z-fo-5.)/z*2.2+max(0.,fo-6.5-z)/z*3.)*ap,0.,1.)*${small?'5.':'9.'}; }
  void main(){ float z0=lin(texture2D(dz,u).r), c0=coc(z0); vec3 a=texture2D(tDiffuse,u).rgb; float W=1.; if(ap>.01&&nl>1.){ for(int i=1;i<${small?14:30};i++){ float f=float(i)/${small?'14.':'30.'}, r=sqrt(f)*${small?'5.':'9.'}, g=float(i)*2.39996; vec2 q=u+vec2(cos(g),sin(g))*r*px; float z=lin(texture2D(dz,q).r), c=coc(z); if(z>z0) c=min(c,c0*2.); float w=smoothstep(r-1.,r+1.,c); a+=min(texture2D(tDiffuse,q).rgb,vec3(12.))*w; W+=w; } a/=W; }
    { vec2 o=(u-.5)*dot(u-.5,u-.5)*.0065; a.r=mix(a.r,texture2D(tDiffuse,u+o).r,step(W,1.5)); a.b=mix(a.b,texture2D(tDiffuse,u-o).b,step(W,1.5)); }
    vec2 v=u-.5; a*=1.-dot(v,v)*mix(.22,.5,oscuro); float g=fract(sin(dot(gl_FragCoord.xy+fract(t)*61.,vec2(12.9898,78.233)))*43758.5453)-.5; a+=a*g*.035; gl_FragColor=vec4(a,1.); }`);
// cada cuadro de nubes se mezcla con los anteriores: se va el grano y el rayado sin subir la resolución
const lineal=t=>{ t.texture.minFilter=t.texture.magFilter=THREE.LinearFilter; return t; };
let rtH=lineal(rtC.clone()), rtT=lineal(rtC.clone()), histo=false; const PV=new THREE.Matrix4(), VP=new THREE.Matrix4();
const hU={c:{value:rtC.texture},h:{value:null},dz:{value:rtS.depthTexture},iv:skyU.iv,cp:skyU.cp,pv:{value:PV},tope:{value:26},px:{value:new THREE.Vector2()},a:{value:1}};
const REPRO=`uniform sampler2D dz; uniform mat4 iv,pv; uniform vec3 cp; vec2 antes(vec2 u,float tope){ vec4 w=iv*vec4(u*2.-1.,texture2D(dz,u).r*2.-1.,1.); vec3 e=w.xyz/w.w-cp; float l=length(e); vec4 q=pv*vec4(cp+e*min(1.,tope/l),1.); return q.xy/q.w*.5+.5; }`;
const histMat=fs(hU,REPRO+`uniform sampler2D c,h; uniform vec2 px; uniform float a,tope; varying vec2 u; void main(){ vec2 ya=antes(u,tope); float al=any(lessThan(ya,vec2(0.)))||any(greaterThan(ya,vec2(1.)))?1.:a; vec4 x=texture2D(c,u), mn=x, mx=x, me=vec4(0.); for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){ vec4 q=texture2D(c,u+vec2(i,j)*px); mn=min(mn,q); mx=max(mx,q); me+=q/9.; } vec4 v=clamp(texture2D(h,ya),mn-(mx-mn)*.25-.004,mx+(mx-mn)*.25+.004); gl_FragColor=mix(v,mix(x,me,.35),al); }`);

/* ───────── Aire ─────────
   Humo que se mueve y se pinta con las luces del mundo. Toma solas las luces de punto y el sol con su sombra: por eso salen los haces entre las cosas.
   look() lo ajusta con aire (cuánto humo), bruma (el que se queda en el piso) y haz (cuánto pesa el sol). Sin eso se calcula: mundo oscuro, más humo */
const LUZ=6, rtX={type:THREE.HalfFloatType,depthBuffer:false,minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter};
const rtA=new THREE.WebGLRenderTarget(4,4,rtX), rtR=new THREE.WebGLRenderTarget(4,4,rtX); let rtAH=rtA.clone(), rtAT=rtA.clone(), rtRH=rtA.clone(), rtRT=rtA.clone(), histoA=false;
const nada=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1); nada.needsUpdate=true;
const aU={n:cU.n,dz:cU.dz,iv:skyU.iv,cp:skyU.cp,t:cU.t,fr:cU.fr,lp:{value:Array.from({length:LUZ},()=>new THREE.Vector4())},lc:{value:Array.from({length:LUZ},()=>V3())},sh:{value:nada},sM:{value:sun.shadow.matrix},sd:{value:V3(0,1,0)},sc:{value:V3()},am:{value:V3()},de:{value:0},br:{value:0},st:{value:16}};
const aireMat=fs(aU,`precision highp sampler3D; uniform sampler3D n; uniform sampler2D dz,sh; uniform mat4 iv,sM; uniform vec3 cp,sd,sc,am; uniform vec4 lp[${LUZ}]; uniform vec3 lc[${LUZ}]; uniform float t,fr,de,br,st; varying vec2 u;
  #include <packing>
  float humo(vec3 p){ vec3 q=p*.036+vec3(t*.010,-t*.014,t*.007); vec2 a=texture(n,q*.7+.13).rg-.5; vec2 b=texture(n,q*1.7+vec3(a.y,a.x,-a.y)*.5+vec3(0.,-t*.006,0.)).rg; float f=texture(n,q*3.9+vec3(b.x,-b.y,a.x)*.45).g; return smoothstep(.44,.72,b.g*.66+f*.34); }
  void main(){ if(de+br<.004){ gl_FragColor=vec4(0.,0.,0.,1.); return; }
    vec4 w=iv*vec4(u*2.-1.,texture2D(dz,u).r*2.-1.,1.); vec3 e=w.xyz/w.w-cp; float L=length(e); vec3 d=e/L; L=min(L,46.);
    float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+fr), T=1., a0=1.2; vec3 S=vec3(0.); float ca=dot(d,sd), fa=.22+.78*pow(.5+.5*ca,5.);
    for(int i=0;i<24;i++){ if(float(i)>=st) break; float q0=pow(float(i)/st,1.35), q1=pow((float(i)+1.)/st,1.35), x=a0+(L-a0)*mix(q0,q1,j), h=(L-a0)*(q1-q0); if(h<=0.) break; vec3 p=cp+d*x;
      float hu=humo(p), D=(de*(.10+1.9*hu)*smoothstep(46.,24.,x)+br*(.10+2.*hu)*exp(-max(0.,p.y+.1)*1.15))*smoothstep(2.,9.,x)*smoothstep(-1.6,-.1,p.y); vec3 c=am;
      for(int m=0;m<${LUZ};m++){ if(lp[m].w<=0.) break; vec3 v=lp[m].xyz-p; float r2=dot(v,v), g=r2/(lp[m].w*lp[m].w); g=max(0.,1.-g*g); c+=lc[m]*g*g/(r2+2.2); }
      if(sc.r+sc.g+sc.b>.001){ vec4 o=sM*vec4(p,1.); vec3 s=o.xyz/o.w; vec2 b=smoothstep(vec2(.5),vec2(.36),abs(s.xy-.5)); float ve=s.z>1.?1.:step(s.z-.002,unpackRGBAToDepth(texture2D(sh,s.xy))); c+=sc*fa*ve*b.x*b.y; }
      S+=T*c*D*h; T*=exp(-D*h*.35); }
    S/=1.+dot(S,vec3(.25,.6,.15))*1.5; gl_FragColor=vec4(S,T); }`);

/* ───────── Reflejos ─────────
   El agua y los pisos lisos reflejan lo que de verdad hay enfrente. Se busca sobre la misma imagen, así que no se dibuja la escena dos veces */
const eU={s:{value:rtS.texture},dz:cU.dz,iv:skyU.iv,vp:{value:VP},cp:skyU.cp,nf:mU.nf,fr:cU.fr,px:{value:new THREE.Vector2()},y0:{value:0},k:{value:0},ol:{value:0},uT:{value:0},ru:{value:0},fg:{value:new THREE.Vector2(80,160)}};
const espejoMat=fs(eU,`uniform sampler2D s,dz; uniform mat4 iv,vp; uniform vec3 cp; uniform vec2 nf,px,fg; uniform float fr,y0,k,ol,uT,ru; varying vec2 u;
  float lin(float z){ return nf.x*nf.y/(nf.y-z*(nf.y-nf.x)); } vec3 wp(vec2 q){ vec4 w=iv*vec4(q*2.-1.,texture2D(dz,q).r*2.-1.,1.); return w.xyz/w.w; }
  vec2 ola(vec2 p){ vec2 g=vec2(0.); float a=1.,f=.55; for(int i=0;i<6;i++){ float r=float(i)*2.4+.6; vec2 d=vec2(cos(r),sin(r)); g+=d*cos(dot(p,d)*f+uT*(.7+f*.35)+r*3.)*a*f; a*=.62; f*=1.75; } return g; }
  void main(){ gl_FragColor=vec4(0.); if(k<.01) return; vec4 w=iv*vec4(u*2.-1.,1.,1.); vec3 d=normalize(w.xyz/w.w-cp); if(d.y>-.004) return; float L=(y0-cp.y)/d.y; if(length(wp(u)-cp)<L*(1.-.012)-.05) return; vec3 P=cp+d*L;
    float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+fr), j2=fract(j*7.31+.37); vec2 g=(ol>0.?ola(P.xz)*ol/(1.+L*.03):vec2(0.))+(vec2(j,j2)-.5)*ru*vec2(.35,.9)*.5; vec3 N=normalize(vec3(-g.x,1.,-g.y)), R=reflect(d,N); R.y=max(R.y,.02); R=normalize(R);
    float t=.12+j*.12, z=0., hit=0.; vec2 q=u; vec3 p; float ta=0.; for(int i=0;i<34;i++){ p=P+R*t; vec4 c=vp*vec4(p,1.); if(c.w<nf.x) break; vec2 q_=c.xy/c.w*.5+.5; if(q_.x<0.||q_.x>1.||q_.y>1.||q_.y<0.) break; q=q_; z=lin(texture2D(dz,q).r); float df=c.w-z; if(df>0.&&df<.5+(t-ta)*1.6){ float lo=ta,hi=t; for(int m=0;m<5;m++){ float me=(lo+hi)*.5; c=vp*vec4(P+R*me,1.); q=c.xy/c.w*.5+.5; if(c.w>lin(texture2D(dz,q).r)) hi=me; else lo=me; } hit=1.; break; } ta=t; t*=1.21; if(t>150.) break; }
    float F=.10+.90*pow(1.-max(0.,dot(-d,N)),5.); vec2 b=smoothstep(vec2(0.),vec2(.10,.06),min(q,1.-q)); float o=clamp(F*k*1.25,0.,1.)*b.x*b.y*(hit>.5?1.:.8)*(1.-smoothstep(fg.x,mix(fg.x,fg.y,.6),L))*smoothstep(190.,120.,L); gl_FragColor=vec4(min(texture2D(s,q).rgb,vec3(14.))*o,o); }`);

/* ───────── Barrido ───────── cuando la cámara corre, lo que pasa se estira. Con la cámara quieta no se calcula */
const rtB=new THREE.WebGLRenderTarget(4,4,rtX), bU={s:{value:rtM.texture},dz:cU.dz,iv:skyU.iv,cp:skyU.cp,pv:hU.pv,f:{value:.5},as:{value:1}};
const barreMat=fs(bU,REPRO+`uniform sampler2D s; uniform float f,as; varying vec2 u; void main(){ vec2 d=(u-antes(u,90.))*f; float l=length(d*vec2(as,1.)); d*=min(1.,.075/max(l,1e-5)); float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec3 a=vec3(0.); for(int i=0;i<11;i++) a+=min(texture2D(s,u+d*((float(i)+j)/11.-.5)).rgb,vec3(30.)); gl_FragColor=vec4(a/11.,1.); }`);

/* ───────── Lentes ───────── 1 ojo de pez, 2 vigilancia, 3 consola vieja. Van al final, sobre la imagen terminada */
const zU={tDiffuse:{value:null},m:{value:0},t:{value:0},as:{value:1},g:{value:0},al:{value:900}};
const lenteMat=fs(zU,`uniform sampler2D tDiffuse; uniform float m,t,as,g,al; varying vec2 u; float h(vec2 x){ return fract(sin(dot(x,vec2(127.1,311.7)))*43758.5453); }
  float by(vec2 p){ p=mod(floor(p),4.); float a=mod(p.x,2.)+mod(p.y,2.)*2., b=floor(p.x*.5)+floor(p.y*.5)*2.; vec4 k=vec4(0.,2.,3.,1.); return (k[int(a)]*4.+k[int(b)]+.5)/16.-.5; }
  void main(){ vec3 c; if(m<1.5){ vec2 p=(u-.5)*2.; p.x*=mix(1.,as,.22); float r=length(p), A=1.12+.03*g; vec2 q=p/max(r,1e-4)*tan(min(r,1.)*A)/tan(A); q.x/=mix(1.,as,.22); float e=.006*r*r; c=vec3(texture2D(tDiffuse,.5+q*.5*(1.+e)).r,texture2D(tDiffuse,.5+q*.5).g,texture2D(tDiffuse,.5+q*.5*(1.-e)).b); c*=smoothstep(1.,.90,r)*(1.-.35*r*r); }
    else if(m<2.5){ vec2 p=u-.5; p*=1.+dot(p,p)*.16; float n=420.; vec2 q=.5+p*.97; q.x+=(h(vec2(floor(q.y*n),floor(t*24.)))-.5)*.0016+smoothstep(.02,0.,abs(fract(q.y-t*.13)-.5))*.006; vec3 a=texture2D(tDiffuse,(floor(q*vec2(n*as,n))+.5)/vec2(n*as,n)).rgb; float l=dot(a,vec3(.35,.55,.1)); l=smoothstep(.02,.80,pow(l,.82)); l+=(h(gl_FragCoord.xy+fract(t)*91.)-.5)*.13; l*=.86+.14*sin(u.y*n*3.1416); c=vec3(.90,1.,.95)*l*(1.-dot(p,p)*1.1); }
    else { float n=clamp(al/3.4,190.,300.); vec2 G=vec2(floor(n*as),n), q=(floor(u*G)+.5)/G; c=texture2D(tDiffuse,q).rgb; float l=dot(c,vec3(.3,.6,.1)); c=mix(vec3(l),c,1.22); c=floor(c*17.+by(u*G)*.95+.5)/17.; c*=.95+.05*sin(u.y*n*6.2832); }
    gl_FragColor=vec4(c,1.); }`); let lentePass;
const fsq=new FullScreenQuad();

/* ───────── Calidad ─────────
   En automático empieza según la tarjeta y baja sola si no alcanza. Si bajar no acelera, el problema no era ese: regresa y ya no toca nada */
const LEVELS={alta:{ratio:small?1.5:1.6,samples:4,lens:small?14:30,bloom:true,cloud:small?.36:.5,aire:small?.34:.5,pasos:small?10:18,barre:true,steps:small?36:72,grass:1,shadow:2048,skip:1},
  media:{ratio:1.25,samples:4,lens:0,bloom:true,cloud:.36,aire:.34,pasos:10,barre:true,steps:40,grass:.5,shadow:1536,skip:1}, ligera:{ratio:1,samples:4,lens:0,bloom:false,cloud:.2,aire:0,pasos:0,barre:false,steps:22,grass:.22,shadow:1024,skip:2}};
const ORDER=['alta','media','ligera'];
let level=null, Qx=LEVELS.alta, cloudRes=.5, grassMesh=null, cut=1, frameN=0, trial=null, lock=false;
// un mundo con mucho pasto lo registra aquí para que la calidad decida cuántas hojas se dibujan
const ponCesped=m=>{ grassMesh=m; };
// zonas que las nubes rodean: Vector4(x, z, medio ancho, medio fondo)
const claros=[cU.A.value,cU.B.value];
function setQuality(name,scale=1){ level=name; Qx=LEVELS[name]; cut=scale; cloudRes=Qx.cloud; renderer.setPixelRatio(Math.min(devicePixelRatio,Qx.ratio)*scale); if(rtS.samples!==Qx.samples){ rtS.dispose(); rtS.samples=Qx.samples; }
  bloom.enabled=Qx.bloom; cU.st.value=Qx.steps; lU.nl.value=Qx.lens; if(sun.shadow.mapSize.x!==Qx.shadow){ sun.shadow.mapSize.set(Qx.shadow,Qx.shadow); sun.shadow.map?.dispose(); sun.shadow.map=null; } if(grassMesh) grassMesh.count=Math.floor(grassMesh.userData.n*Qx.grass); }
const autoLevel=()=>SOFT?['ligera',.6]:small||IGPU?['media',1]:['alta',1];
function sizeBuffers(w,h){ const r=renderer.getPixelRatio(), W=Math.max(4,Math.round(w*r)),H=Math.max(4,Math.round(h*r)); rtS.setSize(W,H); rtM.setSize(W,H); const cs=cloudRes/Math.max(1,r*.8); { const cw=Math.ceil(W*cs), ch=Math.ceil(H*cs); if(rtC.width!==cw||rtC.height!==ch) histo=false; for(const q of[rtC,rtH,rtT]) q.setSize(cw,ch); hU.px.value.set(1/cw,1/ch); } { const e=(Qx.aire||.05)/Math.max(1,r*.8), aw=Math.ceil(W*e), ah=Math.ceil(H*e); if(rtA.width!==aw||rtA.height!==ah) histoA=false; for(const q of[rtA,rtAH,rtAT,rtR,rtRH,rtRT]) q.setSize(aw,ah); mU.pa.value.set(1/aw,1/ah); eU.px.value.set(1/W,1/H); rtB.setSize(...(Qx.barre?[W,H]:[4,4])); bU.as.value=zU.as.value=W/H; zU.al.value=H; } mU.px.value.set(1/rtC.width,1/rtC.height); lU.px.value.set(r/W*1.1,r/H*1.1); composer.setPixelRatio(r); composer.setSize(w,h); }
let auto=true, slow=16, nextCut=0;
function calidad(modo){ trial=null; lock=false; auto=modo==='auto'; setQuality(...(auto?autoLevel():[modo,1])); slow=16; nextCut=performance.now()+2500; }
// una vez por cuadro. Devuelve true si cambió de nivel: ahí hay que volver a medir
function vigila(now,raw){ let ya=false; const pon_=(...a)=>{ setQuality(...a); ya=true; };
  if(auto&&document.hasFocus()&&!document.hidden){ slow=damp(slow,Math.min(raw,400),1.6,Math.min(raw,400)/1000);
    if(now>nextCut){ const k=ORDER.indexOf(level); nextCut=now+500;
      if(trial){ if(slow>trial.before*.85){ pon_(trial.from); lock=true; } trial=null; nextCut=now+3000; }
      else if(slow>34&&!lock){ if(k<2){ trial={from:level,before:slow}; pon_(ORDER[k+1]); } else if(SOFT&&cut>.45) pon_('ligera',Math.max(.45,cut-.2)); nextCut=now+3000; } } }
  else { if(trial){ if(auto) pon_(trial.from); trial=null; } slow=16; nextCut=now+2000; }
  return ya; }

/* ───────── Encender ───────── */
function inicia({canvas,zonas:z}={}){ if(z) zonas=z;
  renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,innerWidth<600?1.6:1.75)); renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap; renderer.toneMapping=THREE.NeutralToneMapping; // conserva los colores
  pm=new THREE.PMREMGenerator(renderer); scene.environment=pm.fromScene(new RoomEnvironment(),.04).texture; scene.environmentIntensity=.55;
  { const g=renderer.getContext(); try{ const e=g.getExtension('WEBGL_debug_renderer_info'); gpuName=String(g.getParameter(e?e.UNMASKED_RENDERER_WEBGL:g.RENDERER)); }catch{} }
  SOFT=/swiftshader|basic render|llvmpipe|software/i.test(gpuName); IGPU=/intel|uhd|iris|radeon(\(tm\))? (vega \d+ )?graphics|mali|adreno|powervr/i.test(gpuName)&&!/arc/i.test(gpuName);
  if(SOFT) Object.assign(LEVELS.ligera,{ratio:.8,samples:0});
  composer=new EffectComposer(renderer); lensPass=new ShaderPass(lens,'nada'); bloom=new UnrealBloomPass(new THREE.Vector2(4,4),.2,.55,1.05); composer.addPass(lensPass); composer.addPass(bloom); composer.addPass(new OutputPass()); lentePass=new ShaderPass(lenteMat,'tDiffuse'); lentePass.uniforms=zU; lentePass.enabled=false; composer.addPass(lentePass); lU.tDiffuse.value=rtM.texture; }

/* ───────── Mundos ─────────
   Un mundo es una función (root, back) que pone sus cosas y devuelve { look(p), layout(), update(p,k,t,dt), ink, room, pitch, cloud, float, shake } */
const MUNDOS={}, registra=(a,f)=>Object.assign(MUNDOS,typeof a==='string'?{[a]:f}:a);
const live={}; let worldKey=null, wt=0, wp=0, shake=0; const keyDir=V3(-.5,.95,.5).normalize(), tmp=V3();
// color del fondo cuando no hay mundo
const fondo=new THREE.Color('#8fb7ad');
const STUDIO={env:'studio',envI:.2,sunDir:V3(-.5,.95,.5),sun:hex('#fff0dc'),power:2.5,bloom:.06,dof:0};
const mundo=()=>worldKey?live[worldKey].w:null;
function pon(key){ worldKey=key||null;
  if(key&&!live[key]){ const root=new THREE.Group(), back=new THREE.Group(); scene.add(root); backdrop.add(back); live[key]={root,back,k:0,w:MUNDOS[key](root,back)}; live[key].uso=performance.now(); soltar(); live[key].w.layout(); if(n3) cU.n.value=skyU.n.value=n3; }
  const w=mundo(); useEnv(w?w.look(0).env:'studio'); return w; }
// guarda en memoria los últimos mundos y suelta los demás, para que la tarjeta no se llene
function soltar(){ const v=Object.keys(live).filter(q=>q!==worldKey&&live[q].k===0).sort((a,b)=>live[a].uso-live[b].uso); while(v.length>2){ const q=v.shift(), o=live[q]; for(const g of[o.root,o.back]) g.traverse(m=>{ m.geometry?.dispose(); if(m.isInstancedMesh) m.dispose(); m.customDepthMaterial?.dispose(); for(const a of [].concat(m.material||[])){ for(const x of Object.values(a)) if(x?.isTexture&&x!==grain) x.dispose(); a.dispose(); } if(m===grassMesh) grassMesh=null; }); scene.remove(o.root); backdrop.remove(o.back); delete live[q]; } }
const LU=(c)=>c.r*.21+c.g*.72+c.b*.07, vL=V3();
/* Pasa al aire las luces del mundo que suena y decide qué piso refleja */
function aireDe(dt,w,L){ const o=w&&live[worldKey], k=o?sm(o.k,0,1):0, cl=w?Math.max(LU(L.sky[1]),LU(L.sky[0])*.8,LU(L.sky[2])*.6):1, au=lerp(1,.05,sm(cl,.012,.20));
  aU.de.value=damp(aU.de.value,w?(L.aire??au)*.0135*k:0,3,dt); aU.br.value=damp(aU.br.value,w?(L.bruma??au*.8)*.022*k:0,3,dt); const h=(L.haz??(cl>.2?.5:1))*sun.intensity*.36; aU.sc.value.set(sun.color.r*h,sun.color.g*h,sun.color.b*h); aU.sd.value.copy(keyDir); const c=scene.fog.color, q=.30; aU.am.value.set(c.r*q,c.g*q,c.b*q);
  if(!o) { aU.lp.value.forEach(v=>v.w=0); eU.k.value=damp(eU.k.value,0,6,dt); return; }
  o.luces??=(()=>{ const l=[]; for(const g of[o.root,o.back]) g.traverse(m=>m.isPointLight&&l.push(m)); return l; })();
  const v=o.luces.filter(l=>l.visible&&l.intensity>.05).map(l=>(l.getWorldPosition(vL),{l,p:vL.clone(),q:l.intensity*LU(l.color)/(30+vL.distanceToSquared(camera.position)*.25)})).sort((a,b)=>b.q-a.q);
  for(let i=0;i<LUZ;i++){ const x=v[i], P=aU.lp.value[i]; if(!x){ P.w=0; continue; } P.set(x.p.x,x.p.y,x.p.z,x.l.distance||40); const f=Math.min(x.l.intensity,220)*.42; aU.lc.value[i].set(x.l.color.r*f,x.l.color.g*f,x.l.color.b*f); }
  const e=o.root.userData.espejo, ke=!e||e.o.visible===false?0:(L.espejo??e.k); eU.k.value=damp(eU.k.value,ke*k,4,dt); if(e){ eU.y0.value=e.o.getWorldPosition(vL).y; eU.ol.value=e.u?e.u.uO.value:0; eU.uT.value=e.u?e.u.uT.value:0; eU.ru.value=e.rugoso; } }
/* Avanza todo un cuadro. avance: de 0 a 1, qué tanto va. vel: a qué velocidad corre el tiempo del mundo.
   Devuelve la mirada actual (L), el mundo (w), el factor de mezcla (f) y el tiempo (t), por si hay que teñir algo más */
function paso(dt,{avance=0,vel=1}={}){ dt=Math.max(0,dt);
  wt+=dt*(calm?.15:vel); wp=damp(wp,avance,5,dt);
  shake=0; let ck=0; for(const key in live){ const o=live[key], on=key===worldKey; o.k=calm?+on:clamp(o.k+(on?dt/1.8:-dt/.6),0,1); o.root.visible=o.back.visible=o.k>0; if(o.k>0){ if(on) o.p=wp; const k=sm(o.k,0,1); o.w.update(o.p??0,k,wt,dt); if(on) shake=o.w.shake||0; if(o.w.cloud!=null&&(on||!ck)){ ck=k; cU.mode.value=o.w.cloud; } } }
  cU.k.value=ck; cU.t.value=wt;
  const w=mundo(), L=w?w.look(wp):STUDIO, f=1-Math.exp(-3.2*dt), s=L.sky||[fondo,fondo,fondo];
  skyU.zen.value.lerp(s[0],f); skyU.hor.value.lerp(s[1],f); skyU.low.value.lerp(s[2],f); skyU.gl.value.lerp(L.glare||hex('#000'),f); if(L.glareDir) skyU.gd.value.copy(L.glareDir); skyU.st.value=damp(skyU.st.value,w?0:1,4,dt); skyU.sp.value=damp(skyU.sp.value,L.space||0,4,dt);
  if(L.cSun){ cU.sc.value.copy(L.cSun); cU.at.value.copy(L.cTop); cU.al.value.copy(L.cLow); cU.hz.value.copy(L.sky[1]); cU.sd.value.copy(L.sunDir).normalize(); }
  scene.fog.color.copy(skyU.hor.value); const[n,m]=L.fog||[80,160]; scene.fog.near=damp(scene.fog.near,V.dist+n,4,dt); scene.fog.far=damp(scene.fog.far,V.dist+m,4,dt);
  keyDir.lerp(tmp.copy(L.sunDir).normalize(),f).normalize(); sun.position.copy(keyDir).multiplyScalar(sun.userData.d||15); sun.color.lerp(L.sun,f); sun.intensity=damp(sun.intensity,L.power,3,dt); scene.environmentIntensity=damp(scene.environmentIntensity,L.envI,3,dt);
  bloom.strength=damp(bloom.strength,L.bloom,3,dt); mU.ao.value=damp(mU.ao.value,Qx.steps<30?0:L.ao||0,3,dt); { const e=L.somb||9; if(sun.shadow.camera.right!==e){ Object.assign(sun.shadow.camera,{left:-e,right:e,top:e,bottom:-e,far:e>9?62:34}); sun.shadow.camera.updateProjectionMatrix(); } sun.userData.d=e>9?30:15; } lU.ap.value=damp(lU.ap.value,L.dof,3,dt); lU.oscuro.value=damp(lU.oscuro.value,L.space||0,3,dt);
  aireDe(dt,w,L); floor.material.opacity=damp(floor.material.opacity,w?0:.3,6,dt); floor.visible=floor.material.opacity>.005;
  return{L,w,f,t:wt}; }

/* ───────── Cámara ─────────
   encuadra() pone el encuadre de siempre. Encima va la cámara de cine: viaja entre tomas y cambia con el golpe, con corte o con latigazo.
   Una toma va de `a` a `b`: [giro, altura, distancia, a los lados, arriba, lente, al fondo]. Giro y altura son grados que se suman al encuadre; distancia y lente lo multiplican.
   s: segundos que dura. foco: cuánto se desenfoca el fondo. lente: 1 ojo de pez, 2 vigilancia, 3 consola vieja. fija: entra con corte. suave: no pierde de vista lo del centro.
   Un mundo puede traer sus propias tomas, o `giro` (de 0 a 1) para que la cámara no se abra tanto y no enseñe las orillas */
let spread=null; const cam=new THREE.Vector2(), FOV=camera.fov, G=Math.PI/180;
const TOMAS=[
  {a:[-2,0,1,0,0,1],b:[2,-1.5,.80,0,.35,1],s:7,suave:1},
  {a:[-19,-1,.90,0,.2,1],b:[-6,0,.78,0,.3,1],s:7,suave:1},
  {a:[9,-9,.80,0,1,1.12],b:[-5,-7,.70,0,1.05,1.12],s:6},
  {a:[27,6,.50,-2.5,-.1,1],b:[8,2,.42,-2.6,.05,1],s:6,foco:.55},
  {a:[18,2,.94,0,.1,1],b:[5,-1,.78,0,.4,1],s:7,suave:1},
  {a:[-5,11,1.04,0,-.2,1],b:[4,0,.80,0,.5,1],s:7,suave:1},
  {a:[-6,-6,.84,0,1.9,1.16],b:[6,-7,.72,0,2.1,1.16],s:7},
  {a:[-24,3,.60,2.2,.5,1],b:[-9,0,.52,2.4,.6,1],s:6,foco:.4}];
/* Tomas movidas: solo entran cuando la canción es rápida. ladeo: cuánto se ladea la cámara, en grados, de a hacia b */
const LOCAS=[
  {a:[-17,-10,.64,0,.6,1.3],b:[15,-9,.5,0,.9,1.3],s:5,ladeo:[-8,7]},
  {a:[0,17,.95,0,-.2,1],b:[-3,-4,.52,0,.6,1.1],s:5,ladeo:[5,0]},
  {a:[-3,-2,1.02,0,.2,.82],b:[3,-2,.5,0,.5,1.68],s:4.5},
  {a:[25,-2,.52,1.6,.4,1],b:[-22,1,.54,-1.6,.5,1],s:5.5,ladeo:[6,-6]},
  {a:[-8,-9,.46,-2.4,0,1.35],b:[-25,-7,.36,-2.4,.2,1.35],s:4,foco:.3,ladeo:[9,3]},
  {a:[8,8,.38,-2.4,.1,1],b:[-16,14,.31,-2.5,0,1],s:4,foco:.5,ladeo:[-5,6]}];
const C={loco:0,quiere:0,vaiven:0,on:false,suave:false,k:0,i:-1,t:0,tr:1,de:null,to:null,n:0,orden:[],mundo:null,P:null,foco:0,lente:0,q:1}, qF=new THREE.Quaternion(), vF=V3(), tF=V3();
const corta=()=>{ histo=histoA=false; nuevo=true; }; let nuevo=true;
/* on: la cámara viaja sola. suave: solo tomas que no pierden de vista lo del centro (por ejemplo, un video que debe verse) */
// loco: de 0 a 1. Entre más alto, tomas más cortas, más cortes, latigazos y ladeos
function cine(on,{suave=false,loco=0}={}){ on=!!on&&!calm; C.quiere=clamp(loco,0,1)*(suave?.55:1); if(suave!==C.suave){ C.suave=suave; C.orden=[]; if(suave&&C.to&&!C.to.suave) C.t=1e3; } if(on===C.on) return; C.on=on; if(on&&C.k<.05){ C.i=-1; C.orden=[]; C.to=null; } }
const enCine=()=>C.k;
function tomasDe(){ const w=mundo(), l=[...(w?.tomas||TOMAS)]; return C.suave?l.filter(x=>x.suave).concat(l.some(x=>x.suave)?[]:TOMAS.filter(x=>x.suave)):l; }
function otraToma(){ if(!C.orden.length){ const l=tomasDe(); if(C.loco>.3&&!C.suave) l.push(...LOCAS); C.orden=l.map((x,i)=>[i?Math.random():C.to?1:-1,x]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]); if(C.orden[0]===C.to&&C.orden.length>1) C.orden.push(C.orden.shift()); }
  const x=C.orden.shift(), fija=x.fija||x.lente||C.to?.lente||(C.loco>.3?Math.random()<.25+.4*C.loco:C.n%3===1); C.n++; if(C.to){ if(fija){ C.tr=1; corta(); } else { C.de=C.P; C.tr=0; } } C.to=x; C.t=0; C.espejo=!mundo()?.tomas&&!x.a[3]&&C.n%2?-1:1; }
const ida=u=>u<.5?8*u*u*u*u:1-Math.pow(-2*u+2,4)/2;
function mide(w,h){ renderer.setSize(w,h,false); sizeBuffers(w,h); camera.aspect=w/h; camera.updateProjectionMatrix(); }
// dir: desde dónde se ve. tgt: a qué punto. dist: qué tan lejos. Entre dos encuadres la cámara viaja sola
function encuadra({dir,tgt=V3(0,.8,0),dist=16,tall=camera.aspect<.95}){ dir=dir.clone().normalize();
  if(spread&&!calm&&spread.tall===tall) spread.goal=dir; else spread={dir:dir.clone(),goal:dir}; Object.assign(spread,{tgt,dist,tall});
  Object.assign(V,{tall,dist,aspect:camera.aspect,tv:Math.tan(FOV*Math.PI/360)}); M.position.copy(dir).multiplyScalar(dist).add(tgt); M.up.set(0,1,0);
  backdrop.position.copy(tgt); backdrop.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(M.position,tgt,M.up)); for(const k in live) live[k].w.layout(); }
const desde=(az,el,v)=>v.set(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el));
// x, y: de -1 a 1, para asomarse con el puntero
function camara(dt,now,x=0,y=0){ if(!spread) return; dt=Math.max(0,dt); spread.dir.lerp(spread.goal,1-Math.exp(-2.5*dt)).normalize(); if(!calm){ cam.x=damp(cam.x,x,3,dt); cam.y=damp(cam.y,y,3,dt); }
  const tg=spread.tgt, az0=Math.atan2(spread.dir.x,spread.dir.z), el0=Math.asin(spread.dir.y), B=[az0,el0,spread.dist,tg.x,tg.y,tg.z,1,0], on=C.on&&!!worldKey; let P=B;
  C.loco=damp(C.loco,C.quiere,1.5,dt); const lo=C.loco, du=lerp(1.12,.36,lo), ho=lerp(2.6,.9,lo); C.k=clamp(C.k+(on?dt/2.2:-dt/.9),0,1); if(C.k>0){ if(C.mundo!==worldKey){ C.mundo=worldKey; C.orden=[]; C.q=1; }
    if(!C.to) otraToma(); if(on){ C.t+=dt; const s=C.to.s*du; if(C.t>s&&(pulso.n!==C.pn&&pulso.n%(lo>.6?2:4)===0||C.t>s+ho)) otraToma(); } C.pn=pulso.n;
    const T=C.to, u=clamp(C.t/((T.s||6)*du+ho),0,1), gi=(mundo()?.giro??1)*(spread.tall?.45:1), v=T.a.map((q,i)=>lerp(q,T.b[i],u)); let S=[az0+v[0]*C.espejo*gi*G,Math.max(3.4*G,el0+(v[1]-(spread.tall?10:0))*G),spread.dist*(spread.tall?lerp(1,v[2],.45):v[2]),tg.x+(spread.tall?0:v[3]),tg.y+v[4]+(spread.tall?.8:0),tg.z+(spread.tall?0:v[6]||0),v[5],T.ladeo&&!C.suave?lerp(T.ladeo[0],T.ladeo[1],u)*C.espejo*sm(lo,.2,.8):0];
    if(C.tr<1){ C.tr=Math.min(1,C.tr+dt/lerp(.62,.3,lo)); const q=ida(C.tr); S=S.map((z,i)=>lerp(C.de[i],z,q)); } const k=C.k*C.k*(3-2*C.k); P=B.map((z,i)=>lerp(z,S[i],k)); C.P=S; C.foco=damp(C.foco,(T.foco||0)*k,5,dt); C.lente=on&&C.k>.98?T.lente||0:0; }
  else { C.foco=damp(C.foco,0,5,dt); C.lente=0; }
  let [az,el,di,tx,ty,tz,fo,ld]=P; const T=now*.001, lk=C.loco*C.k; C.vaiven=damp(C.vaiven,(pulso.n%2?1:-1)*lk,9,dt); if(!calm&&worldKey){ const a=lerp(.35,1,C.k)*G*.42*(1+1.4*lk); az+=C.vaiven*1.3*G; az+=(Math.sin(T*.43)+.5*Math.sin(T*1.07+1.3))*a; el+=(Math.sin(T*.51+2.)+.4*Math.sin(T*1.31))*a*.5; di*=1-pulso.g*(lerp(.003,.014,C.k)+.045*lk); }
  camera.position.copy(desde(az,el,vF)).multiplyScalar(di).add(tF.set(tx,ty,tz)); const lib=1-C.k*.6; camera.position.x+=cam.x*1.6*lib; camera.position.y=Math.max(.35,camera.position.y-cam.y*lib); camera.lookAt(tF);
  if(C.k>0&&!calm) camera.rotateZ((Math.sin(T*.37)*.5+Math.sin(T*.83+.6)*.25+ld+(C.suave?0:C.vaiven*1.5))*C.k*G); const fv=2*Math.atan(Math.tan(FOV*G/2)*fo)/G; if(Math.abs(camera.fov-fv)>1e-4){ camera.fov=fv; camera.updateProjectionMatrix(); } C.di=di;
  // el telón sigue a la cámara y solo se queda un poco atrás: hay profundidad y nunca se le ven las orillas
  if(C.k>0||C.gira){ C.gira=C.k>0; const az1=Math.atan2(spread.goal.x,spread.goal.z), el1=Math.asin(spread.goal.y), da=az-az1, de=el-el1, r=(q,m)=>q-m*G*Math.tanh(q/(m*2*G)); backdrop.position.copy(tg).lerp(tF,.92); { const q=Math.max(1,fo)*lerp(1,1.05,C.k); backdrop.scale.set(q,q,1); } desde(az1+r(da,3.5),el1+r(de,.9),M.position); backdrop.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(M.position,vF.set(0,0,0),M.up)); }
  if(shake){ camera.position.x+=Math.sin(now*.05)*shake; camera.position.y+=Math.sin(now*.063)*shake; } }

/* ───────── Pulso ─────────
   g: fuerza del golpe, de 0 a 1, y cae sola. n: cuántos van. Los mundos lo leen; quien lo llena puede ser un tempo, un micrófono o lo que sea */
const pulso={g:0,n:0}; let marcaK=null;
const golpe=(f=1)=>{ pulso.g=Math.max(pulso.g,f); pulso.n++; };
function marca(dt,seg,bpm=96){ pulso.g*=Math.exp(-dt*7.5); const k=Math.floor(seg*bpm/60); if(k!==marcaK){ if(marcaK!==null) golpe(k%4===0?1:.72); marcaK=k; } }

/* ───────── Dibujar ───────── */
// si un cuadro falla se avisa una vez y se sigue con el próximo: un error no debe dejar la pantalla vacía
const fallas=new Set(), alCuadro=f=>renderer.setAnimationLoop(t=>{ try{ f(t); }catch(e){ if(!fallas.has(e.message)){ fallas.add(e.message); console.error(e); } } }); let antesD=0;
const pinta_=(m,a)=>{ renderer.setRenderTarget(a); fsq.material=m; fsq.render(renderer); };
const junta=(c,h,t,px,a,tope)=>{ hU.c.value=c.texture; hU.h.value=h.texture; hU.px.value.set(1/c.width,1/c.height); hU.a.value=a; hU.tope.value=tope; pinta_(histMat,t); };
const mvE=V3(); // qué tanto se movió la imagen desde el cuadro pasado
function corrio(){ let m=0; for(const[x,y,z]of[[0,.8,0],[-6,2,-8],[6,0,4],[0,6,-30]]){ mvE.set(x,y,z).applyMatrix4(VP); const a=mvE.x,b=mvE.y; mvE.set(x,y,z).applyMatrix4(PV); m=Math.max(m,Math.hypot(a-mvE.x,b-mvE.y)); } return m; }
function dibuja(now){ frameN++; const dt=clamp((now-antesD)/1000,.004,.1); antesD=now; sun.shadow.autoUpdate=false; sun.shadow.needsUpdate=frameN%(Qx.skip*(SOFT?2:1))===0; camera.updateMatrixWorld(); VP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse); if(nuevo){ PV.copy(VP); nuevo=false; } skyU.iv.value.copy(VP).invert(); skyU.cp.value.copy(camera.position); mU.nf.value.set(camera.near,camera.far); mU.pj.value.set(1/camera.projectionMatrix.elements[0],1/camera.projectionMatrix.elements[5]); mU.ts.value.set(1/rtS.width,1/rtS.height); lU.fo.value=C.k>0?C.di||V.dist:V.dist; lU.t.value=zU.t.value=now*.001; zU.g.value=pulso.g; const ap=lU.ap.value; lU.ap.value=ap+C.foco;
  renderer.setRenderTarget(rtS); renderer.render(scene,camera); cU.fr.value=(cU.fr.value+.61803)%1;
  if(cU.k.value>.01&&(frameN%Qx.skip===0||C.k>0||Math.abs(cU.k.value-mU.k.value)>.02)){ pinta_(cloudMat,rtC); junta(rtC,rtH,rtT,0,histo?.14:1,26); histo=true; [rtH,rtT]=[rtT,rtH]; mU.c.value=rtH.texture; } if(cU.k.value<=.01) histo=false; mU.k.value=cU.k.value;
  const ka=Qx.aire>0&&(aU.de.value+aU.br.value>.002||eU.k.value>.01); if(ka){ aU.st.value=Qx.pasos; aU.sh.value=sun.shadow.map?.texture||nada; pinta_(aireMat,rtA); junta(rtA,rtAH,rtAT,0,histoA?.10:1,16); [rtAH,rtAT]=[rtAT,rtAH]; eU.fg.value.set(scene.fog.near,scene.fog.far); pinta_(espejoMat,rtR); junta(rtR,rtRH,rtRT,0,histoA?.22:1,200); [rtRH,rtRT]=[rtRT,rtRH]; mU.ai.value=rtAH.texture; mU.re.value=rtRH.texture; } histoA=ka; mU.ka.value=+ka;
  pinta_(mixMat,rtM); const mv=Qx.barre&&!calm?corrio():0; lU.tDiffuse.value=rtM.texture; if(mv>.0025){ bU.f.value=clamp(.55*(1/60)/dt,.12,1); pinta_(barreMat,rtB); lU.tDiffuse.value=rtB.texture; } PV.copy(VP);
  zU.m.value=C.lente; lentePass.enabled=C.lente>0; renderer.setRenderTarget(null); composer.render(); lU.ap.value=ap; }

export { VERSION, THREE,
  // ciclo
  inicia, registra, MUNDOS, pon, mundo, paso, dibuja, alCuadro, mide, encuadra, camara, cine, enCine, corta, TOMAS, C as cineEstado, calidad, vigila, pulso, golpe, marca, useEnv as ambiente,
  // escena
  renderer, scene, camera, sun as sol, V as vista, fondo, worldKey as clave, skyU as cieloU, rtS as imagen, Qx as nivel, SOFT as sinTarjeta, gpuName as tarjeta, calm as calma, small as chico, ponCesped, claros,
  // cuentas
  clamp, lerp, damp, sm as suaviza, rng as azar, h1, campo, noise3 as ruido3, V3, hex, mix, hdr, M,
  // piezas
  add as pieza, mat, phys as fisico, mM as material, mReal as real, inst as copias, put3 as coloca, mListo as listo, mPinta as pinta, pintaG as colorea, fuse as funde,
  lathe as torno, puck as tapa, mCaja as caja, abTubo as tubo, petals as petalos, hojaG as hoja, canvasTex as lienzo, woodPair as madera, grain as grano, mCuadros as cuadros, glow as brillo, suave,
  // paisaje
  mMira as mira, OSC as OSCURO, CLA as CLARO, MG as GLSL, mMuro as muro, mTelon as telon, mLuz as luz, jbHaz as haz, escultura, esqueletos, dCap, dElip, dUne, dResta, piso, agua, terreno, mPasto as pasto, motas, estrellas, velas, libre, mPaso as tiempo };
