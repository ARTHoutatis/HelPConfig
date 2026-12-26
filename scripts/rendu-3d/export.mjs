// Copie la géométrie des scènes 3D du site vers scripts/rendu-3d/travail (le site doit tourner en local).
import fs from 'fs';
import { chromium } from 'playwright';
const SORTIE = process.env.HC_RENDU || new URL('./travail', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
fs.mkdirSync(SORTIE, { recursive: true });
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await b.newPage();await p.goto('http://127.0.0.1:5173/news.html');
const names=process.argv.slice(2);
for(const n of names){
const r=await p.evaluate(async n=>{
 localStorage.setItem('helpconfig-3d-rendu','detaille');
 const q=await import('/figures/quality.js');q.startLevel();
 const e=await import('/figures/engine.js');const m=await import('/figures/scenes/'+n+'.js');
 const meta=m.default.meta||Object.values(m.default)[0];const built=meta.build();
 const spec=typeof meta.layers==='function'?meta.layers(null):meta.layers;
 const out=e.bakeFigure(built,spec);const res=[];
 const enc=a=>{const u=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
 for(const [id,g] of (out.layerGroups instanceof Map?out.layerGroups:Object.entries(out.layerGroups))){
  const grp=g.group||g;grp.traverse(o=>{if(!o.isMesh)return;const ge=o.geometry.index?o.geometry.toNonIndexed():o.geometry;const P=ge.attributes.position,N=ge.attributes.normal,C=ge.attributes.color,U=ge.attributes.uv;
   const f=(at,k)=>{const a=new Float32Array(at.count*k);for(let i=0;i<at.count;i++){a[i*k]=at.getX(i);a[i*k+1]=at.getY(i);if(k>2)a[i*k+2]=at.getZ(i)}return enc(a)};
   o.updateWorldMatrix(true,false);
   let tex=null;const im=o.material.map&&o.material.map.image;if(im&&im.toDataURL)tex=im.toDataURL('image/png');
   res.push({layer:id,part:o.userData.part||null,mat:o.material.name||'',transparent:o.material.transparent,ro:o.renderOrder,rough:o.material.roughness,metal:o.material.metalness,n:P.count,matrix:o.matrixWorld.elements.slice(),p:f(P,3),nn:N&&f(N,3),c:C&&f(C,3),u:U&&f(U,2),tex})})}
 return {res,sp:out.spinners.map(s=>{const o={};for(const k in s){const v=s[k];if(typeof v==='number'||typeof v==='string')o[k]=v;else if(v&&v.isVector3)o[k]=v.toArray();else o[k]=typeof v}return o})};
},n);
fs.writeFileSync(SORTIE+'/'+n+'.json',JSON.stringify(r.res));
console.log(n,r.res.length,r.res.reduce((a,x)=>a+x.n/3,0),JSON.stringify(r.sp).slice(0,600));console.log(r.res.map(x=>x.layer+':'+x.mat+':'+x.ro+(x.tex?'T':'')).join(' ').slice(0,1500));}
await b.close();
