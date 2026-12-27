/* ASTILLA 0.2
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

const VERSION='0.2.0';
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
  const o=new THREE.Mesh(new THREE.PlaneGeometry(260,200),m); o.rotation.x=-Math.PI/2; o.position.set(0,-.012,-50); o.renderOrder=-5; root.add(o); o.u=u; return o; }
function terreno(root,m,f,{w=130,d=95,nx=small?120:220,nz=small?90:160,z=-28,tono}={}){ const g=new THREE.PlaneGeometry(w,d,nx,nz); g.rotateX(-Math.PI/2); g.translate(0,0,z); const a=g.attributes.position, c=tono&&new Float32Array(a.count*3); for(let i=0;i<a.count;i++){ const x=a.getX(i),q=a.getZ(i), l=libre(x,q,.2,5), y=f(x,q)*l; a.setY(i,y-.012); if(c){ const k=tono(x,q,y,l); c.set([k.r,k.g,k.b],i*3); } } if(c) g.setAttribute('color',new THREE.BufferAttribute(c,3)); g.computeVertexNormals(); const o=new THREE.Mesh(g,m); o.receiveShadow=true; root.add(o); return o; }
const piso=(root,m,s=220)=>{ const o=new THREE.Mesh(new THREE.PlaneGeometry(s,s),m); o.rotation.x=-Math.PI/2; o.position.set(0,-.012,-s*.3); o.receiveShadow=true; root.add(o); return o; };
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
const mU={s:{value:rtS.texture},c:{value:rtC.texture},dz:{value:rtS.depthTexture},px:{value:new THREE.Vector2()},k:{value:0},nf:{value:new THREE.Vector2()},ao:{value:0},pj:{value:new THREE.Vector2()},ts:{value:new THREE.Vector2()}};
const mixMat=fs(mU,`uniform sampler2D s,c,dz; uniform vec2 px,nf; uniform float k,ao; uniform vec2 pj,ts; varying vec2 u; float lin(float z){ return nf.x*nf.y/(nf.y-z*(nf.y-nf.x)); }
  vec3 vp(vec2 q){ float z=lin(texture2D(dz,q).r); return vec3((q*2.-1.)*pj*z,-z); }
  float ocl(){ vec3 P=vp(u); if(-P.z>75.) return 1.; vec3 a1=vp(u+vec2(ts.x,0.))-P,a2=P-vp(u-vec2(ts.x,0.)),b1=vp(u+vec2(0.,ts.y))-P,b2=P-vp(u-vec2(0.,ts.y)); vec3 N=normalize(cross(abs(a1.z)<abs(a2.z)?a1:a2,abs(b1.z)<abs(b2.z)?b1:b2)); float g=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), o=0.; for(int i=0;i<14;i++){ float f=(float(i)+.5)/14., r=mix(.12,1.5,f*f), h=g+float(i)*2.39996; vec2 q=u+vec2(cos(h),sin(h))*r*.5/(pj*-P.z); vec3 v=vp(q)-P; float d=dot(v,v); o+=max(0.,dot(v,N)-.02-.0015*-P.z)/(d+.06)*smoothstep(2.6,.3,sqrt(d))*.55; } return clamp(1.-o/14.*2.6,.12,1.); }
  void main(){ vec3 a=texture2D(s,u).rgb; if(ao>.01){ float l=dot(a,vec3(.3,.6,.1)); a*=mix(1.,mix(ocl(),1.,smoothstep(1.2,3.,l)),ao); } if(any(isnan(a))||any(isinf(a))) a=vec3(0.); a=clamp(a,0.,80.); if(k>.01){ float z0=lin(texture2D(dz,u).r); vec4 A=vec4(0.); float W=0.; vec2 f=fract(u/px)-.5, b0=u-f*px; for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){ vec2 q=b0+vec2(i,j)*px; vec2 e=vec2(i,j)-f; float z=lin(texture2D(dz,q).r), w=exp(-dot(e,e)*.36)/(.003+min(abs(z-z0)/z0,1.)); A+=texture2D(c,q)*w; W+=w; } A/=W; a=a*A.a+A.rgb; } gl_FragColor=vec4(a,1.); }`);
const lU={tDiffuse:{value:null},dz:{value:rtS.depthTexture},nf:mU.nf,fo:{value:20},ap:{value:0},px:{value:new THREE.Vector2()},t:{value:0},oscuro:{value:0},nl:{value:30}};
const lens=fs(lU,`uniform sampler2D tDiffuse,dz; uniform vec2 nf,px; uniform float fo,ap,t,oscuro,nl; varying vec2 u; float lin(float z){ return nf.x*nf.y/(nf.y-z*(nf.y-nf.x)); }
  float coc(float z){ return clamp((max(0.,z-fo-5.)/z*2.2+max(0.,fo-6.5-z)/z*3.)*ap,0.,1.)*${small?'5.':'9.'}; }
  void main(){ float z0=lin(texture2D(dz,u).r), c0=coc(z0); vec3 a=texture2D(tDiffuse,u).rgb; float W=1.; if(ap>.01&&nl>1.){ for(int i=1;i<${small?14:30};i++){ float f=float(i)/${small?'14.':'30.'}, r=sqrt(f)*${small?'5.':'9.'}, g=float(i)*2.39996; vec2 q=u+vec2(cos(g),sin(g))*r*px; float z=lin(texture2D(dz,q).r), c=coc(z); if(z>z0) c=min(c,c0*2.); float w=smoothstep(r-1.,r+1.,c); a+=min(texture2D(tDiffuse,q).rgb,vec3(12.))*w; W+=w; } a/=W; }
    vec2 v=u-.5; a*=1.-dot(v,v)*mix(.22,.5,oscuro); float g=fract(sin(dot(gl_FragCoord.xy+fract(t)*61.,vec2(12.9898,78.233)))*43758.5453)-.5; a+=a*g*.035; gl_FragColor=vec4(a,1.); }`);
// cada cuadro de nubes se mezcla con los anteriores: se va el grano y el rayado sin subir la resolución
let rtH=rtC.clone(), rtT=rtC.clone(), histo=false; const hU={c:{value:rtC.texture},h:{value:null},px:{value:new THREE.Vector2()},a:{value:1}};
const histMat=fs(hU,`uniform sampler2D c,h; uniform vec2 px; uniform float a; varying vec2 u; void main(){ vec4 x=texture2D(c,u), mn=x, mx=x, me=vec4(0.); for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){ vec4 q=texture2D(c,u+vec2(i,j)*px); mn=min(mn,q); mx=max(mx,q); me+=q/9.; } vec4 v=clamp(texture2D(h,u),mn-(mx-mn)*.25-.004,mx+(mx-mn)*.25+.004); gl_FragColor=mix(v,mix(x,me,.35),a); }`);
const fsq=new FullScreenQuad();

/* ───────── Calidad ─────────
   En automático empieza según la tarjeta y baja sola si no alcanza. Si bajar no acelera, el problema no era ese: regresa y ya no toca nada */
const LEVELS={alta:{ratio:small?1.5:1.6,samples:4,lens:small?14:30,bloom:true,cloud:small?.36:.5,steps:small?36:72,grass:1,shadow:2048,skip:1},
  media:{ratio:1.25,samples:4,lens:0,bloom:true,cloud:.36,steps:40,grass:.5,shadow:1536,skip:1}, ligera:{ratio:1,samples:4,lens:0,bloom:false,cloud:.2,steps:22,grass:.22,shadow:1024,skip:2}};
const ORDER=['alta','media','ligera'];
let level=null, Qx=LEVELS.alta, cloudRes=.5, grassMesh=null, cut=1, frameN=0, trial=null, lock=false;
// un mundo con mucho pasto lo registra aquí para que la calidad decida cuántas hojas se dibujan
const ponCesped=m=>{ grassMesh=m; };
// zonas que las nubes rodean: Vector4(x, z, medio ancho, medio fondo)
const claros=[cU.A.value,cU.B.value];
function setQuality(name,scale=1){ level=name; Qx=LEVELS[name]; cut=scale; cloudRes=Qx.cloud; renderer.setPixelRatio(Math.min(devicePixelRatio,Qx.ratio)*scale); if(rtS.samples!==Qx.samples){ rtS.dispose(); rtS.samples=Qx.samples; }
  bloom.enabled=Qx.bloom; cU.st.value=Qx.steps; lU.nl.value=Qx.lens; if(sun.shadow.mapSize.x!==Qx.shadow){ sun.shadow.mapSize.set(Qx.shadow,Qx.shadow); sun.shadow.map?.dispose(); sun.shadow.map=null; } if(grassMesh) grassMesh.count=Math.floor(grassMesh.userData.n*Qx.grass); }
const autoLevel=()=>SOFT?['ligera',.6]:small||IGPU?['media',1]:['alta',1];
function sizeBuffers(w,h){ const r=renderer.getPixelRatio(), W=Math.max(4,Math.round(w*r)),H=Math.max(4,Math.round(h*r)); rtS.setSize(W,H); rtM.setSize(W,H); const cs=cloudRes/Math.max(1,r*.8); { const cw=Math.ceil(W*cs), ch=Math.ceil(H*cs); if(rtC.width!==cw||rtC.height!==ch) histo=false; for(const q of[rtC,rtH,rtT]) q.setSize(cw,ch); hU.px.value.set(1/cw,1/ch); } mU.px.value.set(1/rtC.width,1/rtC.height); lU.px.value.set(r/W*1.1,r/H*1.1); composer.setPixelRatio(r); composer.setSize(w,h); }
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
  composer=new EffectComposer(renderer); lensPass=new ShaderPass(lens,'nada'); bloom=new UnrealBloomPass(new THREE.Vector2(4,4),.2,.55,1.05); composer.addPass(lensPass); composer.addPass(bloom); composer.addPass(new OutputPass()); lU.tDiffuse.value=rtM.texture; }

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
/* Avanza todo un cuadro. avance: de 0 a 1, qué tanto va. vel: a qué velocidad corre el tiempo del mundo.
   Devuelve la mirada actual (L), el mundo (w), el factor de mezcla (f) y el tiempo (t), por si hay que teñir algo más */
function paso(dt,{avance=0,vel=1}={}){
  wt+=dt*(calm?.15:vel); wp=damp(wp,avance,5,dt);
  shake=0; let ck=0; for(const key in live){ const o=live[key], on=key===worldKey; o.k=calm?+on:clamp(o.k+(on?dt/1.8:-dt/.6),0,1); o.root.visible=o.back.visible=o.k>0; if(o.k>0){ if(on) o.p=wp; const k=sm(o.k,0,1); o.w.update(o.p??0,k,wt,dt); if(on) shake=o.w.shake||0; if(o.w.cloud!=null&&(on||!ck)){ ck=k; cU.mode.value=o.w.cloud; } } }
  cU.k.value=ck; cU.t.value=wt;
  const w=mundo(), L=w?w.look(wp):STUDIO, f=1-Math.exp(-3.2*dt), s=L.sky||[fondo,fondo,fondo];
  skyU.zen.value.lerp(s[0],f); skyU.hor.value.lerp(s[1],f); skyU.low.value.lerp(s[2],f); skyU.gl.value.lerp(L.glare||hex('#000'),f); if(L.glareDir) skyU.gd.value.copy(L.glareDir); skyU.st.value=damp(skyU.st.value,w?0:1,4,dt); skyU.sp.value=damp(skyU.sp.value,L.space||0,4,dt);
  if(L.cSun){ cU.sc.value.copy(L.cSun); cU.at.value.copy(L.cTop); cU.al.value.copy(L.cLow); cU.hz.value.copy(L.sky[1]); cU.sd.value.copy(L.sunDir).normalize(); }
  scene.fog.color.copy(skyU.hor.value); const[n,m]=L.fog||[80,160]; scene.fog.near=damp(scene.fog.near,V.dist+n,4,dt); scene.fog.far=damp(scene.fog.far,V.dist+m,4,dt);
  keyDir.lerp(tmp.copy(L.sunDir).normalize(),f).normalize(); sun.position.copy(keyDir).multiplyScalar(sun.userData.d||15); sun.color.lerp(L.sun,f); sun.intensity=damp(sun.intensity,L.power,3,dt); scene.environmentIntensity=damp(scene.environmentIntensity,L.envI,3,dt);
  bloom.strength=damp(bloom.strength,L.bloom,3,dt); mU.ao.value=damp(mU.ao.value,Qx.steps<30?0:L.ao||0,3,dt); { const e=L.somb||9; if(sun.shadow.camera.right!==e){ Object.assign(sun.shadow.camera,{left:-e,right:e,top:e,bottom:-e,far:e>9?62:34}); sun.shadow.camera.updateProjectionMatrix(); } sun.userData.d=e>9?30:15; } lU.ap.value=damp(lU.ap.value,L.dof,3,dt); lU.oscuro.value=damp(lU.oscuro.value,L.space||0,3,dt);
  floor.material.opacity=damp(floor.material.opacity,w?0:.3,6,dt); floor.visible=floor.material.opacity>.005;
  return{L,w,f,t:wt}; }

/* ───────── Cámara ───────── */
let spread=null; const cam=new THREE.Vector2();
function mide(w,h){ renderer.setSize(w,h,false); sizeBuffers(w,h); camera.aspect=w/h; camera.updateProjectionMatrix(); }
// dir: desde dónde se ve. tgt: a qué punto. dist: qué tan lejos. Entre dos encuadres la cámara viaja sola
function encuadra({dir,tgt=V3(0,.8,0),dist=16,tall=camera.aspect<.95}){ dir=dir.clone().normalize();
  if(spread&&!calm&&spread.tall===tall) spread.goal=dir; else spread={dir:dir.clone(),goal:dir}; Object.assign(spread,{tgt,dist,tall});
  Object.assign(V,{tall,dist,aspect:camera.aspect,tv:Math.tan(camera.fov*Math.PI/360)}); M.position.copy(dir).multiplyScalar(dist).add(tgt); M.up.set(0,1,0);
  backdrop.position.copy(tgt); backdrop.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(M.position,tgt,M.up)); for(const k in live) live[k].w.layout(); }
// x, y: de -1 a 1, para asomarse con el puntero
function camara(dt,now,x=0,y=0){ if(!spread) return; spread.dir.lerp(spread.goal,1-Math.exp(-2.5*dt)).normalize(); if(!calm){ cam.x=damp(cam.x,x,3,dt); cam.y=damp(cam.y,y,3,dt); }
  camera.position.copy(spread.dir).multiplyScalar(spread.dist).add(spread.tgt); camera.position.x+=cam.x*1.6; camera.position.y-=cam.y*1.0; camera.lookAt(spread.tgt);
  if(shake){ camera.position.x+=Math.sin(now*.05)*shake; camera.position.y+=Math.sin(now*.063)*shake; } }

/* ───────── Pulso ─────────
   g: fuerza del golpe, de 0 a 1, y cae sola. n: cuántos van. Los mundos lo leen; quien lo llena puede ser un tempo, un micrófono o lo que sea */
const pulso={g:0,n:0}; let marcaK=null;
const golpe=(f=1)=>{ pulso.g=Math.max(pulso.g,f); pulso.n++; };
function marca(dt,seg,bpm=96){ pulso.g*=Math.exp(-dt*7.5); const k=Math.floor(seg*bpm/60); if(k!==marcaK){ if(marcaK!==null) golpe(k%4===0?1:.72); marcaK=k; } }

/* ───────── Dibujar ───────── */
const alCuadro=f=>renderer.setAnimationLoop(f);
function dibuja(now){ frameN++; sun.shadow.autoUpdate=false; sun.shadow.needsUpdate=frameN%(Qx.skip*(SOFT?2:1))===0; camera.updateMatrixWorld(); skyU.iv.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).invert(); skyU.cp.value.copy(camera.position); mU.nf.value.set(camera.near,camera.far); mU.pj.value.set(1/camera.projectionMatrix.elements[0],1/camera.projectionMatrix.elements[5]); mU.ts.value.set(1/rtS.width,1/rtS.height); lU.fo.value=V.dist; lU.t.value=now*.001;
  renderer.setRenderTarget(rtS); renderer.render(scene,camera); cU.fr.value=(cU.fr.value+.61803)%1; if(cU.k.value>.01&&(frameN%Qx.skip===0||Math.abs(cU.k.value-mU.k.value)>.02)){ renderer.setRenderTarget(rtC); fsq.material=cloudMat; fsq.render(renderer); hU.h.value=rtH.texture; hU.a.value=histo?.14:1; histo=true; renderer.setRenderTarget(rtT); fsq.material=histMat; fsq.render(renderer); [rtH,rtT]=[rtT,rtH]; mU.c.value=rtH.texture; } if(cU.k.value<=.01) histo=false; mU.k.value=cU.k.value; renderer.setRenderTarget(rtM); fsq.material=mixMat; fsq.render(renderer); renderer.setRenderTarget(null); composer.render(); }

export { VERSION, THREE,
  // ciclo
  inicia, registra, MUNDOS, pon, mundo, paso, dibuja, alCuadro, mide, encuadra, camara, calidad, vigila, pulso, golpe, marca, useEnv as ambiente,
  // escena
  renderer, scene, camera, sun as sol, V as vista, fondo, worldKey as clave, skyU as cieloU, rtS as imagen, Qx as nivel, SOFT as sinTarjeta, gpuName as tarjeta, calm as calma, small as chico, ponCesped, claros,
  // cuentas
  clamp, lerp, damp, sm as suaviza, rng as azar, h1, campo, noise3 as ruido3, V3, hex, mix, hdr, M,
  // piezas
  add as pieza, mat, phys as fisico, mM as material, mReal as real, inst as copias, put3 as coloca, mListo as listo, mPinta as pinta, pintaG as colorea, fuse as funde,
  lathe as torno, puck as tapa, mCaja as caja, abTubo as tubo, petals as petalos, hojaG as hoja, canvasTex as lienzo, woodPair as madera, grain as grano, mCuadros as cuadros, glow as brillo, suave,
  // paisaje
  mMira as mira, OSC as OSCURO, CLA as CLARO, MG as GLSL, mMuro as muro, mTelon as telon, mLuz as luz, jbHaz as haz, piso, agua, terreno, mPasto as pasto, motas, estrellas, velas, libre, mPaso as tiempo };
