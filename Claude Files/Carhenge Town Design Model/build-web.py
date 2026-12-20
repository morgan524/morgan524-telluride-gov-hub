#!/usr/bin/env python3
"""Build the two web viewers in plan/models/ from color.html (Town) and concept-color.html (Livable Telluride)."""
import os,re
HERE=os.path.dirname(os.path.abspath(__file__));OUT=os.path.join(HERE,'..','..','plan','models');os.makedirs(OUT,exist_ok=True)

SHELL='''<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>__TITLE__</title>
<style>
html,body{margin:0;height:100%;overflow:hidden;font:16px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1d2a33;background:#d9e8f2}
#c{position:fixed;left:0;top:0;width:56%;height:100%;display:block;touch-action:none}
#head{position:fixed;top:8px;left:8px;right:calc(44% + 8px);display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;justify-content:space-between;pointer-events:none}
#head>div{background:rgba(255,255,255,.93);border:1px solid #c9d3da;border-radius:8px;padding:7px 11px;font-size:15.5px;max-width:560px;pointer-events:auto}
#head b{display:block;font-size:16.5px}
#bar{position:fixed;left:8px;right:calc(44% + 8px);bottom:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:rgba(255,255,255,.93);border:1px solid #c9d3da;border-radius:8px;padding:7px 9px}
#bar span{font-size:15.5px;color:#4a5a66;margin-left:auto}
button{font:inherit;font-size:15.5px;padding:6px 10px;border:1px solid #9fb0bb;border-radius:6px;background:#fff;color:#1d2a33;cursor:pointer}
button.on{background:#1f5f3a;color:#fff;border-color:#1f5f3a}
#old{display:none!important}
#side{position:fixed;right:0;top:0;width:44%;height:100%;box-sizing:border-box;background:#fff;border-left:1px solid #c9d3da;overflow:auto;padding:11px 13px;font-size:15.5px}#side h2{font-size:17px;margin:0 0 2px}#side h3{font-size:15.5px;margin:12px 0 5px;color:#4a5a66;text-transform:uppercase;letter-spacing:.04em}#side p{margin:0 0 8px}#side img{display:block;width:100%;height:auto;border:1px solid #c9d3da;border-radius:6px}#side .note{color:#4a5a66;margin-top:7px}#side [hidden]{display:none}#side .key img{width:auto;max-width:100%;max-height:205px;margin:0 auto}#side.all .key img{width:100%;max-height:none}#head i{display:none}
#head i{font-style:normal}@media(max-width:1000px){#bar span{display:none}}
@media(max-width:700px){#head i{display:none}#c{width:100%;height:50%}#head{right:8px}#bar{right:8px;bottom:calc(50% + 8px);flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch}#bar button{flex:0 0 auto;white-space:nowrap}#side{top:50%;width:100%;height:50%;border-left:0;border-top:1px solid #c9d3da}}
#hint{background:#fff;border:1px solid #c9d3da;border-radius:8px;padding:6px 10px;font-size:15.5px;font-weight:600;color:#1f3a4d;box-shadow:0 1px 5px rgba(0,0,0,.12)}#hint .t{display:none}@media(pointer:coarse){#hint .m{display:none}#hint .t{display:inline}}
#exit{pointer-events:auto;background:#1f3a4d;color:#fff;text-decoration:none;border-radius:8px;padding:7px 12px;font-size:15.5px;font-weight:700;box-shadow:0 1px 5px rgba(0,0,0,.2);white-space:nowrap}#exit:hover{filter:brightness(1.2)}#head{justify-content:flex-start}
@media(min-width:701px){#side{display:flex;flex-direction:column}#side::before,#side::after{content:'';flex:1 0 0}#side>*{flex:0 0 auto}}
#load{position:fixed;left:0;top:0;width:56%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;pointer-events:none;z-index:5;font:700 18px/1.2 Inter,-apple-system,Arial,sans-serif;color:#183747}#load i{width:54px;height:54px;border-radius:50%;border:6px solid #c9d3da;border-top-color:#1f4d3a;animation:ldspin .9s linear infinite}@keyframes ldspin{to{transform:rotate(360deg)}}#load[hidden]{display:none}@media(max-width:700px){#load{width:100%;height:50%}}
</style>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.160.0/examples/jsm/"}}</script>
</head><body>
<canvas id="c"></canvas>
<div id="load" role="status" aria-live="polite"><i></i><span>Loading</span></div>
<script>(function(){var t=setInterval(function(){var s=document.getElementById("side-t");if(window.__rendered||(s&&/could not/.test(s.textContent))){document.getElementById("load").hidden=true;clearInterval(t)}},150)})()</script>
<div id="head"><a id="exit" href="../carhenge.html#gallery-3d" onclick="window.close()">← Exit 3D view</a><div><b>__HEAD__</b><i>__SUB__</i></div><div id="hint"><span class="m">Click and drag with the mouse to turn around</span><span class="t">Drag with a finger to turn around</span></div></div>
<div id="bar"></div>
<div id="side"><h2 id="side-t"></h2><p id="side-s"></p><a id="side-a" target="_blank" rel="noopener" hidden><img id="side-i" alt=""></a><p class="note" id="side-n" hidden>__SHOTNOTE__</p><h3>Where the views are taken from</h3><a class="key" href="__KEY__" target="_blank" rel="noopener"><img src="__KEY__" alt="Plan showing the six numbered camera positions"></a></div>
<div id="old"><div id="views"></div><table><tbody id="tb"></tbody></table><div id="info"></div>
<input type="checkbox" id="t_limit"><input type="checkbox" id="t_floors" checked><input type="checkbox" id="t_scale" checked><input type="checkbox" id="t_grid"><input type="checkbox" id="t_labels"><input type="checkbox" id="t_revc"></div>
'''

TAIL='''
// ===== web viewer: view buttons, camera markers, render pop-ups; draws only when something changes
{const bar=document.getElementById('bar');const E=(x,y,h=5.5)=>[x,gz(x,y)+h,-y];const LIST=__VIEWS__;
 cam.near=2;cam.far=4000;cam.updateProjectionMatrix();ctl.enabled=true;ctl.minDistance=12;ctl.maxDistance=1500;ctl.zoomSpeed=1.2;
 const $=id=>document.getElementById(id);let curH=0,curV=40;const lens=()=>{cam.fov=curH?Math.min(84,2*Math.atan(Math.tan(curH*Math.PI/360)/cam.aspect)*180/Math.PI):curV;cam.updateProjectionMatrix()};
 const fit=()=>{const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);cam.aspect=w/h;lens();window.__dirty=true};addEventListener('resize',fit);fit();
 const pins=[];
 LIST.forEach((v,i)=>{const m=v[4];if(!m||m.o)return;const cv=document.createElement('canvas');cv.width=cv.height=128;const g=cv.getContext('2d');
  g.fillStyle='#1f5f9a';g.beginPath();g.arc(64,64,56,0,7);g.fill();g.lineWidth=8;g.strokeStyle='#fff';g.stroke();g.fillStyle='#fff';g.font='bold 76px Helvetica,Arial';g.textAlign='center';g.textBaseline='middle';g.fillText(m.n,64,69);
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),depthTest:false,sizeAttenuation:false}));sp.scale.set(.05,.05,1);sp.position.set(v[1][0],v[1][1]+10,v[1][2]);sp.renderOrder=21;sp.userData.i=i;
  const d=new THREE.Vector3(v[2][0]-v[1][0],0,v[2][2]-v[1][2]).normalize(),am=new THREE.MeshBasicMaterial({color:0x1f5f9a,depthTest:false,transparent:true,opacity:.95});
  const a=new THREE.Group(),sh=new THREE.Mesh(new THREE.CylinderGeometry(1,1,20,8),am),hd=new THREE.Mesh(new THREE.ConeGeometry(3.2,8,12),am);sh.position.y=14;hd.position.y=28;sh.renderOrder=hd.renderOrder=20;a.add(sh,hd);
  a.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d);a.position.copy(sp.position);const grp=new THREE.Group();grp.add(sp,a);scene.add(grp);pins.push(grp)});
 const light=()=>{const low=cam.position.y<70;scene.children.filter(o=>o.isHemisphereLight).forEach(l=>{l.intensity=low?1.6:1.25})};
 const show=v=>{const [label,p,t,fov,m]=v;curV=fov;curH=(m&&m.h)||0;lens();cam.position.set(...p);ctl.target.set(...t);ctl.update();light();
  [...bar.querySelectorAll('button[data-v]')].forEach(b=>b.classList.toggle('on',b.dataset.v===label));$('side-t').textContent=m?(m.o?m.t:'View '+m.n+' · '+m.t):'Choose a numbered view';$('side-s').textContent=m?m.d.charAt(0).toUpperCase()+m.d.slice(1)+'. '+m.w:'Pick a numbered button, or tap a marker in the model, to stand at that spot and see the render made from the same place.';
  $('side-a').hidden=$('side-n').hidden=!(m&&m.img);if(m&&!m.img)$('side-s').textContent+=' A full render of this view has not been made yet.';if(m&&m.img){$('side-a').href=m.img;$('side-i').src=m.img;$('side-i').alt='__RENDERALT__: '+m.t}document.getElementById('side').scrollTop=0;document.getElementById('side').classList.toggle('all',!m);window.__dirty=true};
 for(const v of LIST){const b=document.createElement('button');b.textContent=v[0];b.dataset.v=v[0];b.onclick=()=>show(v);bar.appendChild(b)}
 if(pins.length){const rc=new THREE.Raycaster();let d0=null;canvas.addEventListener('pointerdown',e=>{d0=[e.clientX,e.clientY]});
  canvas.addEventListener('pointerup',e=>{if(!d0||Math.hypot(e.clientX-d0[0],e.clientY-d0[1])>5)return;const r=canvas.getBoundingClientRect();rc.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),cam);
   const h=rc.intersectObjects(pins.filter(g=>g.visible).map(g=>g.children[0]))[0];if(h)show(LIST[h.object.userData.i])})}
 const lb=document.createElement('button');lb.textContent='Labels';lb.onclick=()=>{G.labels.visible=!G.labels.visible;lb.classList.toggle('on',G.labels.visible);window.__dirty=true};bar.appendChild(lb);
 const tip=document.createElement('span');tip.textContent=(pins.length?'Tap a numbered marker to stand there · ':'')+(matchMedia('(pointer:coarse)').matches?'drag to turn · pinch to zoom':'drag to turn · scroll to zoom · right-drag to move');bar.appendChild(tip);
 ctl.addEventListener('change',()=>{window.__dirty=true});
 show(LIST[0]);
 let n=0;(function loop(){requestAnimationFrame(loop);if(window.__dirty||n<10){window.__dirty=false;const up=cam.position.y>55;pins.forEach(g=>{g.visible=up});renderer.render(scene,cam);if(++n===10)window.__rendered=true}})();
 window.__ready=true;window.__show=i=>show(LIST[i]);window.__list=LIST}
</script></body></html>
'''

LT_DETAIL=r'''
 // ===== basic architectural detail for the Livable Telluride concept (schematic: bays about 12 ft, floors 10 ft)
 {const {B,frame,pt,rect,P,X}=globalThis.__LT;const mk=(c,r=.85)=>new THREE.MeshStandardMaterial({color:c,roughness:r,side:THREE.DoubleSide});
  const K={glass:[mk(0x27343d,.35),[]],trim:[mk(0x1f2326),[]],door:[mk(0x9a6a3a),[]],stone:[mk(0xb7ab97,1),[]],rail:[mk(0x2a2d30,.6),[]],wood:[mk(0xa9783f),[]],dark:[mk(0x3d3a37),[]],plant:[mk(0x6f9a4f,1),[]],bench:[mk(0x7a6a58),[]]};
  const D=new THREE.Object3D();
  // box in a building frame: centre (a along, b across), centre height z, sizes (along, up, across)
  const put=(k,f,a,b,z,sa,sz,sb)=>{const p=pt(f,a,b);D.position.set(p[0],z,-p[1]);D.rotation.set(0,Math.atan2(f.u[1],f.u[0]),0);D.scale.set(sa,sz,sb);D.updateMatrix();K[k][1].push(D.matrix.clone())};
  const win=(f,a,b,z,w,h,along)=>{const s=along?[w,h,.3]:[.3,h,w],t=along?[w+.7,h+.7,.2]:[.2,h+.7,w+.7];put('trim',f,a,b,z,...t);put('glass',f,a,b,z,...s);
   put('trim',f,a,b,z,...(along?[.18,h,.36]:[.36,h,.18]))};
  const face=(f,z0,floors,doors)=>{ // windows (and doors) on all four faces of rectangle f, floors of 10 ft from z0
   for(const [along,len,fix] of [[true,f.L,-.14],[true,f.L,f.W+.14],[false,f.W,-.14],[false,f.W,f.L+.14]]){const n=Math.max(1,Math.round(len/12));
    for(let i=0;i<n;i++){const c=(i+.5)*len/n;for(let fl=0;fl<floors;fl++){const z=z0+fl*10;
     const dr=doors&&along&&i%2===0;const wc=dr?c-2.4:c;
     if(along)win(f,wc,fix,z+5.2,dr?4.2:5.2,5,true);else win(f,fix,c,z+5.2,5.2,5,false);
     if(dr){put('trim',f,c+2.9,fix,z+3.65,3.7,7.5,.2);put('door',f,c+2.9,fix,z+3.5,3.1,7,.3)}}}}};
  const rails=(f,z,k,gaps)=>{ // railing around rectangle f at deck height z
   const per=rect(f,-.5,-.5),g={o:per[0],u:f.u,v:f.v,L:f.L-1,W:f.W-1};
   for(const [along,len,fix] of [[true,g.L,0],[true,g.L,g.W],[false,g.W,0],[false,g.W,g.L]]){const n=Math.round((len+1)/12);
    for(let i=0;i<n;i++){if(gaps&&along&&i%4===2)continue;const c=(i+.5)*len/n,s=len/n;
     for(const [h,t] of [[3.5,.28],[2.6,.1],[1.7,.1],[.8,.1]]){if(along)put(k,g,c,fix,z+h,s,t,t===.28?.3:.1);else put(k,g,fix,c,z+h,t===.28?.3:.1,t,s)}}}};
  for(const [name,b] of Object.entries(B)){const fw=frame(b.w),fp=frame(b.p),ft=frame(b.t);
   face(fw,P,2,true);face(ft,P+20,1,false);
   // stone: wainscot all round, full ground floor at the ends
   put('stone',fw,fw.L/2,-.1,P+1.6,fw.L+.5,3.2,.25);put('stone',fw,fw.L/2,fw.W+.1,P+1.6,fw.L+.5,3.2,.25);
   put('stone',fw,-.1,fw.W/2,P+5,.25,10,fw.W+.5);put('stone',fw,fw.L+.1,fw.W/2,P+5,.25,10,fw.W+.5);
   // dark board band between the second floor and the roof, and a floor line at the porch deck
   put('dark',fw,fw.L/2,fw.W/2,P+19.4,fw.L+.3,1.2,fw.W+.3);put('dark',ft,ft.L/2,ft.W/2,P+29.5,ft.L+.3,1,ft.W+.3);
   rails(fp,P+10,'rail',false);rails(fp,P,'wood',true)}
  // solid projecting gabled bays, from the Dec. 20, 2026 elevations (A-301R, A-304WR, A-203R, A-204R, A-311R):
  // long sides of West, Middle and East: two-story bays 28 ft wide near each end of the centred third floor
  // (West: two-story bays on the wings plus three-story bays at the third-floor ends); ends: two 14 ft bays;
  // South A, B and C: two three-story bays, 26 ft wide, on the courtyard side. Bays reach the porch edge.
  {const roofM=mk(0x4b5663,.9),wallM=mk(0x8f5846,.9);
   // G: frame with u across the bay and v along its depth; ac centre, hw half width, d0..d1 depth, front = d0 or d1
   const gable=(G,ac,hw,d0,d1,front,eave,rise,floors)=>{const u=G.u,ang=Math.atan2(-u[0],u[1]),c0=pt(G,ac,0),uc=c0[0]*u[0]+c0[1]*u[1],f0=front===d0;
    const q=[pt(G,ac-hw,d0),pt(G,ac+hw,d0),pt(G,ac+hw,d1),pt(G,ac-hw,d1)];
    scene.add(solid(q,ang,P,v=>eave+rise*(1-Math.abs(v-uc)/hw),[uc],wallM));
    const pos=[],t=(a,d,z)=>{const p=pt(G,a,d);pos.push(p[0],z,-p[1])},y0=d0-(f0?1.6:0),y1=d1+(f0?0:1.6);
    for(const sg of [-1,1]){const ae=ac+sg*(hw+1.6),zr=eave+rise+.5,ze=zr-(hw+1.6)*rise/hw;t(ae,y0,ze);t(ac,y0,zr);t(ac,y1,zr);t(ae,y0,ze);t(ac,y1,zr);t(ae,y1,ze)}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();const r=new THREE.Mesh(g,roofM);r.castShadow=true;scene.add(r);
    const gf={o:pt(G,ac-hw,front),u:G.u,v:G.v,L:2*hw,W:1},o=f0?-.16:.16,wc=hw>10?[hw*.55,hw*1.45]:[hw*.55,hw*1.45],ww=hw>10?5.4:3.6;
    for(let fl=0;fl<floors;fl++)for(const c of wc)win(gf,c,o,P+fl*10+5.6,ww,5.2,true);
    put('stone',gf,hw,o*.9,P+1.6,2*hw+.3,3.2,.25)};
   for(const [nm,b] of Object.entries(B)){const fw=frame(b.w),fp=frame(b.p),S=nm.startsWith('South');
    const bmin=(fp.o[0]-fw.o[0])*fw.v[0]+(fp.o[1]-fw.o[1])*fw.v[1],bmax=bmin+fp.W;
    const amin=(fp.o[0]-fw.o[0])*fw.u[0]+(fp.o[1]-fw.o[1])*fw.u[1],amax=amin+fp.L;
    const ta=b.t.map(X).map(p=>(p[0]-fw.o[0])*fw.u[0]+(p[1]-fw.o[1])*fw.u[1]),t0=Math.min(...ta),t1=Math.max(...ta);
    if(S){for(const fr of [.228,.772])gable(fw,fw.L*fr,13,fw.W/2,bmax,bmax,P+30,7.4,3);continue}
    const W=nm==='West',two=W?[29.4,fw.L-29.4]:[t0+9,t1-9],three=W?[t0+16.3,t1-16.3]:[];
    for(const side of [0,1]){const d0=side?fw.W/2:bmin,d1=side?bmax:fw.W/2,fr=side?d1:d0;
     for(const ac of two)gable(fw,ac,14,d0,d1,fr,P+20,6.4,2);
     for(const ac of three)gable(fw,ac,14,d0,d1,fr,P+30,7.2,3)}
    // end bays: across the 60 ft width, running back into the wing roof
    const E0={o:fw.o,u:fw.v,v:fw.u},E1={o:pt(fw,fw.L,0),u:fw.v,v:[-fw.u[0],-fw.u[1]]},e1=-(amax-fw.L);
    for(const ac of [fw.W*.25,fw.W*.75]){gable(E0,ac,7,amin,amin+26,amin,P+20,4.6,2);gable(E1,ac,7,e1,e1+26,e1,P+20,4.6,2)}}
   // stair and elevator links between the South buildings
   for(const [x0,x1] of [[165.5,181],[326.5,341.5]]){const m=prism([[x0,10],[x1,10],[x1,26],[x0,26]],P,P+30,mk(0x3d3a37));m.castShadow=m.receiveShadow=true;scene.add(m)}
   // Chair 7: pedestrian ramp up 7 ft to the plaza, and the lower garage walk-out beside it
   {const pos=[],t=(x,y,z)=>pos.push(x,z,-y),x0=-36,x1=-3,y0=75,y1=101,za=gz(x0,88),zb=P;for(const [a,b,c] of [[[x0,y0,za],[x1,y0,zb],[x1,y1,zb]],[[x0,y0,za],[x1,y1,zb],[x0,y1,za]],[[x0,y0,za],[x1,y0,za-1],[x1,y0,zb]],[[x0,y1,za],[x1,y1,zb],[x1,y1,za-1]]]){t(...a);t(...b);t(...c)}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();const m=new THREE.Mesh(g,mk(0xc9a57f));m.castShadow=m.receiveShadow=true;scene.add(m);
    const dr=new THREE.Mesh(new THREE.BoxGeometry(.6,8,10),mk(0x1f2326));dr.position.set(3.2,P-12+4.2,-67);dr.rotation.y=-.13;scene.add(dr)}}
  // plaza: planters with aspens, benches
  const trunk=new THREE.MeshStandardMaterial({color:0xe6e2d6,roughness:1}),leaf=new THREE.MeshStandardMaterial({color:0x86b356,roughness:1});
  const SP=[[121,54,165,70],[181,54,240,70],[268,54,325,70]],gm=mk(0x8fb26a,1);for(const r of SP){const m=prism([[r[0],r[1]],[r[2],r[1]],[r[2],r[3]],[r[0],r[3]]],P,P+1.5,gm);m.receiveShadow=true;scene.add(m);
   for(let x=r[0]+8;x<r[2]-4;x+=15){const h=18+(x%5),tr=new THREE.Mesh(new THREE.CylinderGeometry(.35,.45,h*.6,6),trunk),cr=new THREE.Mesh(new THREE.SphereGeometry(1,9,7),leaf);tr.position.set(x,P+1.5+h*.3,-62);cr.scale.set(3.3,h*.34,3.3);cr.position.set(x,P+1.5+h*.68,-62);tr.castShadow=cr.castShadow=true;scene.add(tr,cr)}}
  for(const r of [[443.5,641.5,482.5,752.5],[587.5,673,620.5,775],[595,844,643,964],[625,955,685,1039],[452,765,495,842],[476,460,508,545],[610,452,635,548]]){
   const a=X([r[0],r[1]]),c=X([r[2],r[3]]),n=Math.max(1,Math.round(Math.abs(c[1]-a[1])/16));
   for(let i=0;i<n;i++){const x=(a[0]+c[0])/2,y=a[1]+(c[1]-a[1])*(i+.5)/n,h=17+(i*7%5);
    const tr=new THREE.Mesh(new THREE.CylinderGeometry(.35,.45,h*.6,6),trunk);tr.position.set(x,P+1.5+h*.3,-y);tr.castShadow=true;
    const cr=new THREE.Mesh(new THREE.SphereGeometry(1,9,7),leaf);cr.scale.set(3.3,h*.34,3.3);cr.position.set(x,P+1.5+h*.68,-y);cr.castShadow=true;scene.add(tr,cr)}
   const bf={o:a,u:[0,1],v:[1,0]};put('bench',bf,(c[1]-a[1])/2,-2.2,P+.85,6,.35,1.6);put('bench',bf,(c[1]-a[1])/2,-2.2,P+.4,5,.8,.5)}
  const box=new THREE.BoxGeometry(1,1,1);
  for(const [k,[mat,list]] of Object.entries(K)){if(!list.length)continue;const im=new THREE.InstancedMesh(box,mat,list.length);list.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=k!=='glass';im.receiveShadow=true;scene.add(im)}
  // people in everyday colours, 6 ft
  G.scale.clear();const J=[0xc0392b,0x2f6f9f,0xe0a030,0x3f7a4a,0x6b4f8a,0xd9d4c8];let pi=0;
  const who=(x,y,z)=>{const g=new THREE.Group(),c=J[pi++%J.length];const lg=new THREE.Mesh(new THREE.CylinderGeometry(.5,.45,2.8,8),mk(0x30343a));lg.position.y=1.4;
   const bd=new THREE.Mesh(new THREE.CylinderGeometry(.75,.6,2.4,8),mk(c));bd.position.y=4;const h=new THREE.Mesh(new THREE.SphereGeometry(.48,9,7),mk(0xd9b08c));h.position.y=5.55;g.add(lg,bd,h);g.position.set(x,z,-y);g.traverse(o=>o.castShadow=true);G.scale.add(g)};
  [[100,120],[104,123],[108,200],[112,203],[150,100],[155,103],[240,104],[97,250],[200,96],[300,95],[75,170],[118,150],[205,175],[210,178],[229,152],[233,155],[248,205],[120,255],[150,93],[190,94],[250,78],[254,80],[330,75],[400,62],[404,64],[22,88],[26,90]].forEach(p=>who(p[0],p[1],P));
  [[108,348],[60,345],[380,60],[385,63],[104,372]].forEach(p=>who(p[0],p[1],gz(p[0],p[1])));
 }
'''


def lt_plan(s):
    def rep(a,b):
        assert s.count(a)==1,(a[:60],s.count(a));return s.replace(a,b)
    s=rep(" const POD=[[256,160],[1148.8,160],[1148.8,460],[1286.5,985],[1039,1054],[388,1054],[388,1258],[113.2,1225]].map(X);"," const POD=[[9.5,0],[502.6,0],[514.8,47.8],[310.5,101],X([1286.5,985]),X([1039,1054]),X([388,1054]),X([388,1258]),X([113.2,1225])];")
    s=rep(" const PARK=[[1148.8,160],[1726,160],[1765,302.5],[1148.8,460]].map(X);"," const PARK=[[100,10],[101,10],[101,11]];")
    s=rep("  South:{w:[[280,223],[1123,223],[1123,403],[280,403]],p:[[262,205],[1141,205],[1141,421],[262,421]],t:[[343,223],[1060,223],[1060,403],[343,403]],r:40,full:true}};","  'South A':{w:[[286.9,188.2],[724.0,188.2],[724.0,297.1],[286.9,297.1]],p:[[277.9,184.0],[733.0,184.0],[733.0,319.0],[277.9,319.0]],t:[[316.9,188.2],[694.0,188.2],[694.0,297.1],[316.9,297.1]],r:40,full:true},\n  'South B':{w:[[770.5,188.2],[1207.0,188.2],[1207.0,297.1],[770.5,297.1]],p:[[761.5,184.0],[1216.0,184.0],[1216.0,319.0],[761.5,319.0]],t:[[800.5,188.2],[1177.0,188.2],[1177.0,297.1],[800.5,297.1]],r:40,full:true},\n  'South C':{w:[[1252.0,188.2],[1690.3,188.2],[1690.3,297.1],[1252.0,297.1]],p:[[1243.0,184.0],[1699.3,184.0],[1699.3,319.0],[1243.0,319.0]],t:[[1282.0,188.2],[1660.3,188.2],[1660.3,297.1],[1282.0,297.1]],r:40,full:true}};")
    s=rep("top=x<300?Math.max(z,P+3.5):Math.max(z,LOW+3.5)","top=Math.max(z,P+3.5)")
    s=rep("z=Math.max(gz(a[0]+8,a[1]),LOW+1.5)+2","z=Math.max(gz(a[0]+8,a[1])+2,P+3.5)")
    s=rep("for(let x=10;x<499;x+=10)","for(let x=10;x<503;x+=10)")
    s=rep("[Math.min(x+10,499),-1.5],[Math.min(x+10,499),0]","[Math.min(x+10,503),-1.5],[Math.min(x+10,503),0]")
    s=rep("const a=[499.1+12.2*k/5,46.9*k/5],b=[499.1+12.2*(k+1)/5,46.9*(k+1)/5]","const a=[502.6+12.2*k/5,47.8*k/5],b=[502.6+12.2*(k+1)/5,47.8*(k+1)/5]")
    s=rep("add(hip(fp,1.5,1.5,P+20,P+30,roofM));","add(hip(fp,1.5,1.5,P+20,P+(b.full?30:28),roofM));")
    return s

def build(src,dst,title,head,sub,views,detail=None,shotnote='',key='',alt=''):
    s=open(os.path.join(HERE,src),encoding='utf-8').read()
    i=s.index('<script type="module">');s=SHELL.replace('__SHOTNOTE__',shotnote).replace('__KEY__',key).replace('__TITLE__',title).replace('__HEAD__',head).replace('__SUB__',sub)+s[i:]
    def rep(a,b,n=1):
        nonlocal s
        assert s.count(a)==n,(src,a[:60],s.count(a));s=s.replace(a,b)
    rep("const QS=new URLSearchParams(location.search);","const QS=new URLSearchParams(location.search);if(!QS.get('render'))QS.set('render','color');")
    rep("  if(o.isSprite)o.visible=false;\n","  if(o.isSprite){}\n")
    rep("renderer.setPixelRatio(1);size();","renderer.setPixelRatio(Math.min(devicePixelRatio,2));if(innerWidth<700)sun.shadow.mapSize.set(2048,2048);size();")
    if detail:
        s=lt_plan(s)
        rep(" vd.innerHTML='';for(const k of Object.keys(VIEWS))"," globalThis.__LT={B,frame,pt,rect,P,X};\n vd.innerHTML='';for(const k of Object.keys(VIEWS))")
        rep(" scene.background=new THREE.Color(0xd9e8f2);",detail+" scene.background=new THREE.Color(0xd9e8f2);")
    # drop the old start-up and loop; the web tail replaces them
    j=s.index("go(QS.get('view')||'Aerial from north');");s=s[:j]+TAIL.replace('__VIEWS__',views).replace('__RENDERALT__',alt)
    open(os.path.join(OUT,dst),'w',encoding='utf-8').write(s);print(dst,len(s))

NOTE=' Schematic model for comparing size and layout, not an architect’s or Town drawing. Drawn to scale in feet; people are 6 ft.'
# The live Livable Telluride viewer is now hand-written around the Dec. 20, 2026 GLB (plan/models/carhenge-livable-telluride.html).
# This schematic build is kept for reference and writes to a different file so it cannot overwrite it.
build('concept-color.html','carhenge-livable-telluride-schematic.html','Carhenge 3D model · Livable Telluride concept','Livable Telluride concept','Six buildings (West, Middle, East and South A, B and C) on a plaza over parking, from the Dec. 19, 2026 landscape plan, sheet L-101.'+NOTE,
 "[['Overview',[215,430,-650],[205,0,-205],40,{o:1,h:47,t:'Overview / whole site from the north',d:'looking south across the San Miguel River',w:'Pick a numbered button, or tap a marker in the model, to stand at that spot and see the render made from the same place.',img:'../assets/carhenge-aerial.jpg'}],"
 "['1 · North arrival',[106.6,gz(107,340)+7.5,-326.2],[105,12,-200],46,{h:74,n:1,t:'North arrival / Tomboy Bridge',d:'looking south into the site',w:'The raised pedestrian arrival leads to the main promenade, separate from the lower vehicle access.',img:'../assets/carhenge-north-arrival.jpg'}],"
 "['2 · Main promenade',[104,11.5,-215],[100,15,-30],46,{h:74,n:2,t:'Main promenade / interior approach',d:'looking south along the promenade',w:'The main pedestrian spine between West and Middle, toward the South buildings.',img:'../assets/carhenge-promenade.jpg'}],"
 "['3 · Garden walk',[256,23,-270],[222,9,-130],46,{h:84,n:3,t:'Middle-East / garden walk',d:'looking south between buildings',w:'The narrower planted walk between the facing porches of Middle and East.',img:'../assets/carhenge-walkway.jpg'}],"
 "['4 · South courtyard',[224,11.5,-122],[254,16,-46],46,{h:84,n:4,t:'South buildings / courtyard frontage',d:'looking south toward South B',w:'The landscaped courtyard opening onto the southern row of buildings, seen from the plaza.',img:'../assets/carhenge-gables.jpg'}],"
 "['5 · Chair 7 connection',E(-38,88),[60,13,-86],46,{h:72,n:5,t:'Chair 7 / pedestrian connection',d:'looking east from the western approach',w:'The approach spans the lower parking access and the upper public walk, framed by the housing.',img:'../assets/carhenge-chair-real.jpg'}],"
 "['6 · Chair 7 from above',[-70,40,-98],[100,2,-42],46,{h:52,n:6,t:'Chair 7 / elevated approach view',d:'looking east across the grade transition',w:'An elevated view showing the separate access levels and the three-story building frontage.',img:'../assets/carhenge-east-end.jpg'}]]",LT_DETAIL,'Livable Telluride concept render. Approximate and illustrative; the dimensional drawings govern. Not a surveyed camera match.','../assets/carhenge-render-locations.jpg','Livable Telluride render')
build('color.html','carhenge-town-schematic.html','Carhenge 3D model · Town design','Town Design (3D model by Livable Telluride)','Nine buildings, from the footprints and elevation heights in the Town’s Dec. 16, 2026 HARC filing. Roofs simplified.'+NOTE,
 "[['Overview',[-330,370,-690],[205,0,-180],40],"
 "['1 · D2 court',[162.7,17.5,-204.2],[294,20,-165.3],46,{h:70,n:1,t:'D2 interior residential court',d:'looking east',w:'Near the D1/D2 junction, facing along the enclosed court of D2.',img:'../assets/town-lt-render-1.jpg'}],"
 "['2 · E3/E4 passage',E(385.4,90.5),[363.6,30,-5.2],46,{h:70,n:2,t:'E3 / E4 hillside passage',d:'looking south, uphill',w:'From the northern access walkway into the gap between E3 and E4.',img:'../assets/town-lt-render-2.jpg'}],"
 "['3 · D1/D2 corridor',E(183.4,266.9),[147,10,-144.2],46,{h:70,n:3,t:'D1 / D2 central green corridor',d:'looking south',w:'From the north entrance of the passage between D1 and D2.',img:'../assets/town-lt-render-3.jpg'}],"
 "['4 · E2 court',[211,5.5,-55.5],[60,8,-61],46,{h:72,n:4,t:'E2 interior residential court',d:'looking west-southwest',w:'From the east end of E2 toward the E1 residential court.',img:'../assets/town-lt-render-4.jpg'}],"
 "['5 · E2/E3 gap',E(246.5,4),[256,14,-130],46,{h:70,n:5,t:'E2 / E3 hillside access gap',d:'looking north',w:'From the narrow southern approach between E2 and E3.',img:'../assets/town-lt-render-5.jpg'}],"
 "['6 · Access drive',[54.9,5.5,-305],[269.7,11,-241.4],46,{h:66,n:6,t:'B / C and D1 / D2 access drive',d:'looking east',w:'From the western end of the shared lane between the riverfront and central buildings.',img:'../assets/town-lt-render-6.jpg'}]]",None,'Livable Telluride render: an independent illustration of the Town’s Dec. 16, 2026 design, based on the applicant’s elevations. Not a Town render and not a surveyed camera match.','../assets/town-lt-render-locations.jpg','Livable Telluride render of the Town design')
