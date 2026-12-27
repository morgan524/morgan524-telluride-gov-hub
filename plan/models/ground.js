// Keeps the camera above ground in all four 3D models (Morgan, 2026-12-26).
// Builds a 1 m height map from the model's own ground surfaces, then lifts the camera and the point it turns around whenever either would drop below it.
const GROUND=/^(Site|Existing_terrain|Planted_slope|11_Pacific|Town_\|_(Site|Hillside|At-grade))/;
export function keepAboveGround(root,cam,ctl,clear=1){
 const tris=[];let x0=1/0,x1=-1/0,z0=1/0,z1=-1/0;
 root.traverse(o=>{if(!o.isMesh)return;let p=o,hit=false;while(p){if(GROUND.test(p.name||''))hit=true;p=p.parent}if(!hit)return;
  const a=o.geometry.attributes.position,ix=o.geometry.index,n=ix?ix.count:a.count,v=o.position.clone(),q=[];
  for(let i=0;i<n;i++){v.fromBufferAttribute(a,ix?ix.getX(i):i).applyMatrix4(o.matrixWorld);q.push(v.x,v.y,v.z);
   if(q.length===9){const [ax,ay,az,bx,by,bz,cx,cy,cz]=q,nx=(by-ay)*(cz-az)-(bz-az)*(cy-ay),ny=(bz-az)*(cx-ax)-(bx-ax)*(cz-az),nz=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax),l=Math.hypot(nx,ny,nz);
    if(l>.6&&Math.abs(ny)>.5*l){tris.push(q.slice());x0=Math.min(x0,ax,bx,cx);x1=Math.max(x1,ax,bx,cx);z0=Math.min(z0,az,bz,cz);z1=Math.max(z1,az,bz,cz)}q.length=0}}});
 if(!tris.length)return()=>{};
 const W=Math.ceil(x1-x0)+1,H=Math.ceil(z1-z0)+1,g=new Float32Array(W*H).fill(-1e9);
 for(const [ax,ay,az,bx,by,bz,cx,cy,cz] of tris){const d=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(!d)continue;
  for(let j=Math.max(0,Math.ceil(Math.min(az,bz,cz)-z0));j<=Math.min(H-1,Math.max(az,bz,cz)-z0);j++)for(let i=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-x0));i<=Math.min(W-1,Math.max(ax,bx,cx)-x0);i++){
   const X=i+x0,Z=j+z0,u=((bz-cz)*(X-cx)+(cx-bx)*(Z-cz))/d,w=((cz-az)*(X-cx)+(ax-cx)*(Z-cz))/d;if(u<-1e-6||w<-1e-6||u+w>1.000001)continue;
   const y=u*ay+w*by+(1-u-w)*cy,k=j*W+i;if(y>g[k])g[k]=y}}
 // spots with no ground surface (under buildings, off the edge) take the height of the nearest ground
 let q=[];for(let k=0;k<g.length;k++)if(g[k]>-1e8)q.push(k);
 for(let h=0;h<q.length;h++){const k=q[h],i=k%W;for(const m of [i?k-1:-1,i<W-1?k+1:-1,k-W,k+W])if(m>=0&&m<g.length&&g[m]<-1e8){g[m]=g[k];q.push(m)}}
 const at=(x,z)=>{const fx=Math.min(W-1.001,Math.max(0,x-x0)),fz=Math.min(H-1.001,Math.max(0,z-z0)),i=fx|0,j=fz|0,u=fx-i,w=fz-j,k=j*W+i;return (g[k]*(1-u)+g[k+1]*u)*(1-w)+(g[k+W]*(1-u)+g[k+W+1]*u)*w};
 const guard=()=>{const t=ctl.target,c=cam.position,a=at(t.x,t.z),b=at(c.x,c.z)+clear;let m=false;if(t.y<a){t.y=a;m=true}if(c.y<b){c.y=b;m=true}if(m)cam.lookAt(t);return m};
 guard.at=at;return guard}
