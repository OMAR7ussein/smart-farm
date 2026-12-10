import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {CSS2DRenderer, CSS2DObject} from 'three/addons/renderers/CSS2DRenderer.js';
{
const host = document.getElementById('c3'), labHost = document.getElementById('lab');
const LAYERS = [
  ['base','Base & frame',true],['deck','Deck, grass, paths',true],['plots','Plot trays & beds',true],['plants','Plants',true],
  ['landscape','Fence, trees, lamps',true],['water','Tank, pump, valves',true],['hoses','Water hoses',true],['electronics','Control box & sensors',true],
  ['lid','Acrylic lid',true],['wires','Visible cable ends',true],['void','Under-deck cables',false],['holes','Cable holes',true],
  ['labels','Name tags',true],['dims','Dimensions',true]];
const vis = Object.fromEntries(LAYERS.map(l=>[l[0],l[2]]));
document.getElementById('layers').innerHTML = LAYERS.map(([k,t,on])=>`<label><input type="checkbox" id="ly-${k}" ${on?'checked':''}>${t}</label>`).join('');

const scene = new THREE.Scene();
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.shadowMap.enabled = true;
host.appendChild(renderer.domElement);
const lab = new CSS2DRenderer(); labHost.appendChild(lab.domElement);
const camera = new THREE.PerspectiveCamera(38,1,5,20000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI*0.98;
scene.add(new THREE.HemisphereLight(0xffffff,0x8a8f99,1.15));
const sun = new THREE.DirectionalLight(0xffffff,1.6); sun.position.set(-900,1600,900); sun.castShadow = true;
sun.shadow.mapSize.set(2048,2048); Object.assign(sun.shadow.camera,{left:-1000,right:1000,top:1000,bottom:-1000,near:100,far:4000});
scene.add(sun);
const stageCol = ()=> getComputedStyle(document.querySelector('.stage')).backgroundColor;
const setBg = ()=> renderer.setClearColor(new THREE.Color(stageCol()));
setBg(); new MutationObserver(setBg).observe(document.documentElement,{attributes:true});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',setBg);

const P = (x,y,z)=> new THREE.Vector3(x-500, z, -(y-500));
const groups = {}; LAYERS.forEach(([k])=>{groups[k]=new THREE.Group(); scene.add(groups[k]);});
const pickables = [], byId = {};
const matCache = {};
function mat(col, op=1){ const k=col+op; if(!matCache[k]) matCache[k]=new THREE.MeshStandardMaterial({color:col,roughness:.78,metalness:.05,transparent:op<1,opacity:op,depthWrite:op>=.5}); return matCache[k]; }

function addMesh(o, mesh, layer){ mesh.castShadow = o.opacity===undefined||o.opacity>=.5; mesh.receiveShadow = true; mesh.userData.o = o; (groups[layer]||groups.base).add(mesh); pickables.push(mesh); (byId[o.id] ||= []).push(mesh); }

function rectHoleShape(o, holes){
  const s = new THREE.Shape(); s.moveTo(o.x0,o.y0); s.lineTo(o.x1,o.y0); s.lineTo(o.x1,o.y1); s.lineTo(o.x0,o.y1); s.closePath();
  holes.forEach(h=>{const p=new THREE.Path(); p.moveTo(h[0],h[1]); p.lineTo(h[0],h[3]); p.lineTo(h[2],h[3]); p.lineTo(h[2],h[1]); p.closePath(); s.holes.push(p);});
  const g = new THREE.ExtrudeGeometry(s,{depth:o.z1-o.z0,bevelEnabled:false});
  g.rotateX(-Math.PI/2); g.translate(-500, o.z0, 500); return g;
}

function size(o){
  if(o.kind==='box') return [o.x1-o.x0,o.y1-o.y0,o.z1-o.z0];
  if(o.kind==='cyl') return o.axis==='x'?[o.h,2*o.r,2*o.r]:[2*o.r,2*o.r,o.h];
  if(o.kind==='sph') return [2*o.r,2*o.r,2*o.r*o.sy];
  return null;
}

function build(S){
  const O = S.objects, G = S.G;
  const trays = O.filter(o=>o.id.startsWith('tray')).map(o=>[o.x0-2,o.y0-2,o.x1+2,o.y1+2]);
  const vec = new THREE.Vector3(0,1,0);
  for(const o of O){
    const layer = o.layer;
    if(o.kind==='box'){
      let g;
      if(o.id.startsWith('tray')){ const m=mat(o.color,.55), t=2, w=o.x1-o.x0, d=o.y1-o.y0, hh=o.z1-o.z0;
        for(const [a,b,c,e,f,z] of [[o.x0,o.y0,o.z0,o.x1,o.y0+t,o.z1],[o.x0,o.y1-t,o.z0,o.x1,o.y1,o.z1],[o.x0,o.y0,o.z0,o.x0+t,o.y1,o.z1],[o.x1-t,o.y0,o.z0,o.x1,o.y1,o.z1],[o.x0,o.y0,o.z0,o.x1,o.y1,o.z0+t]]){
          const gg=new THREE.BoxGeometry(e-a,z-c,f-b); const cc=P((a+e)/2,(b+f)/2,(c+z)/2); gg.translate(cc.x,cc.y,cc.z); addMesh(o,new THREE.Mesh(gg,m),layer); }
        continue; }
      if(o.id==='deck'||o.id==='grass') g = rectHoleShape(o, trays);
      else { g = new THREE.BoxGeometry(o.x1-o.x0, o.z1-o.z0, o.y1-o.y0); const c=P((o.x0+o.x1)/2,(o.y0+o.y1)/2,(o.z0+o.z1)/2); g.translate(c.x,c.y,c.z); }
      addMesh(o, new THREE.Mesh(g, mat(o.color,o.opacity??1)), layer);
    } else if(o.kind==='cyl'){
      const h = layer==='holes'? o.h+4 : o.h;
      const g = new THREE.CylinderGeometry(o.r2,o.r,h,o.seg||24);
      if(o.axis==='x'){ g.rotateZ(Math.PI/2); const c=P(o.cx,o.cy,o.z0); g.translate(c.x,c.y,c.z); }
      else { const c=P(o.cx,o.cy,o.z0+h/2); g.translate(c.x,c.y,c.z); }
      addMesh(o, new THREE.Mesh(g, mat(o.color,o.opacity??1)), layer);
    } else if(o.kind==='sph'){
      const g = new THREE.SphereGeometry(o.r,20,14); g.scale(1,o.sy||1,1); const c=P(o.cx,o.cy,o.cz); g.translate(c.x,c.y,c.z);
      addMesh(o, new THREE.Mesh(g, mat(o.color)), layer);
    } else if(o.kind==='tube'){
      if(o.layer==='hoses'){
        // flexible hose: rounded bends, glossy translucent silicone
        const pts=o.pts.map(p=>P(...p)), RAD=40, path=new THREE.CurvePath();
        let cur=pts[0].clone();
        for(let i=1;i<pts.length;i++){
          const p=pts[i], nx=pts[i+1];
          if(!nx){ if(cur.distanceTo(p)>0.01) path.add(new THREE.LineCurve3(cur.clone(),p.clone())); break; }
          const d1=p.clone().sub(pts[i-1]), d2=nx.clone().sub(p), l1=d1.length(), l2=d2.length();
          if(l1<0.01||l2<0.01) continue;
          const r=Math.min(RAD,l1/2,l2/2);
          const a=p.clone().sub(d1.normalize().multiplyScalar(r)), b=p.clone().add(d2.normalize().multiplyScalar(r));
          if(cur.distanceTo(a)>0.01) path.add(new THREE.LineCurve3(cur.clone(),a));
          path.add(new THREE.QuadraticBezierCurve3(a,p.clone(),b)); cur=b;
        }
        if(path.curves.length){
          // gentle slack: small sideways S-wiggle on the horizontal runs so it reads as soft tubing
          const N=Math.max(60,Math.round(path.getLength()/3)), sp=path.getSpacedPoints(N), tot=path.getLength();
          let seed=0; for(const ch of o.id) seed=(seed*31+ch.charCodeAt(0))%997;
          const up=new THREE.Vector3(0,1,0), wp=sp.map((p,i)=>{
            const t=sp[Math.min(N,i+1)].clone().sub(sp[Math.max(0,i-1)]); if(t.length()<1e-6) return p;
            t.normalize(); const side=new THREE.Vector3().crossVectors(t,up); const k=side.length(); if(k<.5) return p;
            side.divideScalar(k); const s=i/N*tot, env=Math.min(1,s/40,(tot-s)/40)*Math.min(1,k*k);
            const off=env*(2.4*Math.sin(s/38+seed)+1.2*Math.sin(s/17+seed*1.7));
            return p.clone().add(side.multiplyScalar(off));});
          const g=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wp,false,'centripetal'),N*2,o.r,14,false);
          const hm=new THREE.MeshPhysicalMaterial({color:0xcfe9f6,roughness:.18,metalness:0,transparent:true,opacity:.82,clearcoat:.6,clearcoatRoughness:.2,depthWrite:false});
          addMesh(o,new THREE.Mesh(g,hm),layer);
        }
      } else {
      const m = mat(o.color);
      for(let i=0;i<o.pts.length-1;i++){
        const a=P(...o.pts[i]), b=P(...o.pts[i+1]), d=b.clone().sub(a), L=d.length(); if(L<0.01) continue;
        const g = new THREE.CylinderGeometry(o.r,o.r,L,12); const q = new THREE.Quaternion().setFromUnitVectors(vec,d.clone().normalize());
        g.applyQuaternion(q); const c=a.clone().add(b).multiplyScalar(.5); g.translate(c.x,c.y,c.z);
        addMesh(o,new THREE.Mesh(g,m),layer);
        if(i>0){ const s=new THREE.SphereGeometry(o.r,10,8); s.translate(a.x,a.y,a.z); addMesh(o,new THREE.Mesh(s,m),layer); }
      }
      }
    } else if(o.kind==='plant'){
      const m = mat(o.color);
      for(let k=0;k<3;k++){ const g=new THREE.ConeGeometry(4,o.h*(0.75+0.12*k),5); g.rotateZ((k-1)*0.35); const c=P(o.cx+(k-1)*2,o.cy,o.z0+o.h*0.4); g.translate(c.x,c.y,c.z); addMesh(o,new THREE.Mesh(g,m),layer); }
    } else if(o.kind==='posts'){
      const g = new THREE.CylinderGeometry(o.r,o.r,o.h,8); const im = new THREE.InstancedMesh(g, mat(o.color), o.pts.length);
      const M = new THREE.Matrix4(); o.pts.forEach((p,i)=>{const c=P(p[0],p[1],o.z0+o.h/2); M.makeTranslation(c.x,c.y,c.z); im.setMatrixAt(i,M);});
      addMesh(o, im, layer);
    }
  }
  // name tags
  const tags = [['Control box','cbox_lid'],['Tank (space)','tank'],['Pump R385','pump'],['Flow meter','flow'],['Raspberry Pi 4','pi'],['Relays','relay1'],
    ...[1,2,3,4,5,6].map(n=>[`Plot ${n}`,`bed${n}_f`]),...[1,2,3,4,5,6].map(n=>[`V${n}`,`valvecoil${n}`])];
  for(const [t,id] of tags){ const o=O.find(x=>x.id===id); if(!o) continue; const el=document.createElement('div'); el.className='tag'; el.textContent=t;
    const L=new CSS2DObject(el); const top = id.startsWith('bed')? o.z1+40 : o.z1+14; L.position.copy(P((o.x0+o.x1)/2,(o.y0+o.y1)/2,top)); groups.labels.add(L); }
  // dimensions
  const dm = new THREE.LineBasicMaterial({color:0xc1121f});
  for(const d of S.dims){
    const a=P(...d.p1), b=P(...d.p2); const pts=[a,b]; const dir=b.clone().sub(a).normalize();
    const perp = Math.abs(dir.y)>0.9? new THREE.Vector3(1,0,0) : new THREE.Vector3(0,1,0);
    for(const e of [a,b]) pts.push(e.clone().addScaledVector(perp,-8), e.clone().addScaledVector(perp,8));
    const g=new THREE.BufferGeometry().setFromPoints([a,b,pts[2],pts[3],pts[4],pts[5]]);
    g.setIndex([0,1,2,3,4,5]); groups.dims.add(new THREE.LineSegments(g,dm));
    const el=document.createElement('div'); el.className='dim'; el.textContent=d.text; const L=new CSS2DObject(el); L.position.copy(a.clone().add(b).multiplyScalar(.5)); groups.dims.add(L);
  }
  // register (merge repeats)
  const rows = new Map();
  for(const o of O){ const key=o.name.replace(/ \d+( |$)/,' #$1').replace(/(S|V|H-S|H-V)\d/,'$1#'); if(!rows.has(o.name)) rows.set(o.name,{o,n:0}); rows.get(o.name).n++; }
  regRows = [...rows.values()];
  renderReg('');
  applyVis();
  view('iso');
}

let regRows=[];
const fmt = v=> (Math.round(v)/10).toString();
function dimTxt(o){ const s=size(o); if(s) return s.map(fmt).join(' × ');
  if(o.kind==='tube'){ let L=0; for(let i=0;i<o.pts.length-1;i++){L+=Math.hypot(...o.pts[i].map((v,k)=>v-o.pts[i+1][k]));} return `Ø${fmt(2*o.r)}, length ≈ ${fmt(L)}`; }
  if(o.kind==='plant') return `h ${fmt(o.h)}`; if(o.kind==='posts') return `Ø${fmt(2*o.r)} × ${fmt(o.h)}, ${o.pts.length} pcs`; return ''; }
function renderReg(q){
  q=q.trim().toLowerCase();
  document.getElementById('reg').innerHTML = regRows.filter(r=>!q||(r.o.name+' '+(r.o.ar||'')).toLowerCase().includes(q)).slice(0,400)
    .map(r=>`<tr data-id="${r.o.id}"><td>${r.o.name}${r.n>1?` <span style="color:var(--mute)">×${r.n}</span>`:''}</td><td>${dimTxt(r.o)}</td></tr>`).join('');
}
document.getElementById('q').addEventListener('input',e=>renderReg(e.target.value));
document.getElementById('reg').addEventListener('click',e=>{const tr=e.target.closest('tr'); if(tr) select(tr.dataset.id,true);});

// selection
let selected=[];
const hiMat = new THREE.MeshStandardMaterial({color:0x2f8cff,emissive:0x0b4f8a,emissiveIntensity:.6});
function select(id, frame){
  for(const m of selected){ m.material=m.userData.orig; } selected=[];
  const ms = byId[id]; if(!ms) return;
  for(const m of ms){ m.userData.orig=m.material; m.material=hiMat; selected.push(m); }
  const o = ms[0].userData.o; showInfo(o);
  if(!vis[o.layer]){ document.getElementById('ly-'+o.layer).checked=true; vis[o.layer]=true; applyVis(); }
  if(frame){ const b=new THREE.Box3(); ms.forEach(m=>b.expandByObject(m)); const c=b.getCenter(new THREE.Vector3()); const r=Math.max(120,b.getSize(new THREE.Vector3()).length());
    const dir=camera.position.clone().sub(controls.target).normalize(); controls.target.copy(c); camera.position.copy(c.clone().addScaledVector(dir,r*2.2)); }
}
function showInfo(o){
  const G=90, s=size(o), scaled=['landscape','plots','deck','plants'].includes(o.layer);
  let pos='', z='';
  if(o.kind==='box'){ pos=`X ${fmt(o.x0)} → ${fmt(o.x1)}, Y ${fmt(o.y0)} → ${fmt(o.y1)}`; z=`${fmt(o.z0-G)} → ${fmt(o.z1-G)} (floor: ${fmt(o.z0)} → ${fmt(o.z1)})`; }
  else if(o.kind==='cyl'||o.kind==='sph'){ pos=`centre X ${fmt(o.cx)}, Y ${fmt(o.cy)}`; const zz=o.kind==='sph'?o.cz:o.z0; z=`${fmt(zz-G)} (floor: ${fmt(zz)})`; }
  else if(o.kind==='tube'){ pos=`from X ${fmt(o.pts[0][0])}, Y ${fmt(o.pts[0][1])} to X ${fmt(o.pts.at(-1)[0])}, Y ${fmt(o.pts.at(-1)[1])}`; }
  else if(o.kind==='plant'){ pos=`X ${fmt(o.cx)}, Y ${fmt(o.cy)}`; }
  const real = scaled && s ? `${s.map(v=>(v*0.05).toFixed(v*0.05<10?1:0)).join(' × ')} m` : '';
  document.getElementById('info').innerHTML = `<div class="nm">${o.name}</div><div class="ar">${o.ar||''}</div><dl>
    <dt>Size (cm)</dt><dd>${dimTxt(o)}${s?' <span style="color:var(--mute)">(W × D × H)</span>':''}</dd>
    ${pos?`<dt>Position</dt><dd>${pos}</dd>`:''}${z?`<dt>Height vs deck</dt><dd>${z}</dd>`:''}
    ${real?`<dt>At 1:50</dt><dd>${real}</dd>`:''}</dl>${o.note?`<div class="note">${o.note}</div>`:''}
    <div class="note" style="color:var(--mute)">X from the deck's left edge, Y from its front (name-plate) edge, heights from the deck top.</div>`;
}
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let down=null;
renderer.domElement.addEventListener('pointerdown',e=>down=[e.clientX,e.clientY]);
renderer.domElement.addEventListener('pointerup',e=>{
  if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5) return;
  const r=renderer.domElement.getBoundingClientRect(); mouse.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);
  ray.setFromCamera(mouse,camera);
  const hit = ray.intersectObjects(pickables.filter(m=>vis[m.parent===groups.base?'base':Object.keys(groups).find(k=>groups[k]===m.parent)]),false)
    .find(h=>!['deck','grass','base'].includes(h.object.userData.o.id) || true);
  if(hit) select(hit.object.userData.o.id,false);
});

function applyVis(){ for(const k in groups){ groups[k].visible = vis[k]; groups[k].traverse(o=>{ if(o.isCSS2DObject) o.visible = vis[k]; }); } }
document.getElementById('layers').addEventListener('change',e=>{const k=e.target.id.slice(3); vis[k]=e.target.checked; applyVis();});

function setLayers(on){ for(const [k,v] of Object.entries(on)){ vis[k]=v; const cb=document.getElementById('ly-'+k); if(cb) cb.checked=v; } applyVis(); }
function view(v){
  document.querySelectorAll('.views button').forEach(b=>b.setAttribute('aria-pressed',b.id==='v-'+v));
  controls.target.set(0,60,0);
  if(v==='iso'){ camera.position.set(-890,960,1190); setLayers({deck:true,void:false,plots:true,plants:true,hoses:true,landscape:true,lid:true,dims:true}); }
  if(v==='top'){ camera.position.set(0,2000,1); setLayers({deck:true,void:false,hoses:true,landscape:true}); }
  if(v==='front'){ camera.position.set(0,350,1350); controls.target.set(0,110,-60); }
  if(v==='under'){ camera.position.set(-250,1700,800); setLayers({deck:false,void:true,holes:true,plants:false,plots:false,hoses:false,landscape:false,lid:false,dims:false}); }
}
['iso','top','front','under'].forEach(v=>document.getElementById('v-'+v).addEventListener('click',()=>view(v)));

function resize(){ const w=host.clientWidth,h=host.clientHeight; renderer.setSize(w,h); lab.setSize(w,h); camera.aspect=w/h; camera.updateProjectionMatrix(); }
const ro = new ResizeObserver(resize); ro.observe(host); resize();
(function loop(){ controls.update(); renderer.render(scene,camera); lab.render(scene,camera); requestAnimationFrame(loop); })();

Promise.resolve(window.__SCENE__).then(build).catch(err=>{ const d=document.createElement('div'); d.className='err'; d.textContent='Could not load the model data: '+err.message; document.querySelector('.stage').appendChild(d); });
}
