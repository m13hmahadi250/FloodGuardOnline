// Original river-port models. Static fittings are batched by material so decks,
// windows, ropes and rubbing strakes do not each require a separate draw call.
import * as T from 'three';
import {batchHouse} from './riverArt';
import { installMaritimeDetails } from './vehicleRealism';
import { detailedMaterial, weatheredPanel, planarHullUV } from './vehicleSurfaces';
const paint=(color:number)=>detailedMaterial(color,'paint',.72,.15);
const white=paint(0xe7e1ce),red=paint(0x923b32),glass=paint(0x24464d),rubber=paint(0x252d2b),rope=paint(0x806c4e);
function block(g:T.Group,x:number,y:number,z:number,w:number,h:number,d:number,m:T.Material){
  const mesh=new T.Mesh(new T.BoxGeometry(w,h,d),m);
  mesh.position.set(x,y,z);mesh.castShadow=true;g.add(mesh);return mesh;
}
function rod(g:T.Group,a:T.Vector3,b:T.Vector3,r:number,m:T.Material){
  const v=b.clone().sub(a),p=new T.Mesh(new T.CylinderGeometry(r,r,v.length(),7),m);
  p.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize());p.position.copy(a).lerp(b,.5);g.add(p);
}
function nameplate(g:T.Group,name:string,x:number,y:number,z:number,width:number,side:number){
  const c=document.createElement('canvas');c.width=768;c.height=128;
  const ctx=c.getContext('2d')!;ctx.fillStyle='#f3ebd6';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#17483f';
  ctx.font='bold 74px sans-serif';ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillText(name,384,65,725);
  const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;
  const sign=new T.Mesh(new T.PlaneGeometry(width,width/6),new T.MeshStandardMaterial({map:tex}));sign.position.set(x,y,z);sign.rotation.y=side*Math.PI/2;g.add(sign);
}
export function ferryDetails(ferry:T.Group,half:number){
  const g=new T.Group();ferry.add(g);
  for(const side of [-1,1]){
    for(const z of [-half*.75,0,half*.75]){
      const tyre=new T.Mesh(new T.TorusGeometry(.45,.13,8,18),rubber);tyre.position.set(side*7.02,.73,z);tyre.rotation.y=Math.PI/2;g.add(tyre);
    }
    // Lifting towers and gantry wires sit outside the vehicle ramp.
    for(const end of [-1,1]){
      const z=end*(half-.65);
      block(g,side*3.05,3.25,z,.24,4.25,.32,red);
      rod(g,new T.Vector3(side*3.05,5.28,z),new T.Vector3(side*3.05,1.27,z-end*2.3),.075,white);
      rod(g,new T.Vector3(side*3.05,5.28,z),new T.Vector3(side*2.25,1.28,end*(half+.68)),.032,rubber);
    }
  }
  // Elevated transverse pilot house leaves a clear rolling lane below its bridge.
  const bridgeZ=-half*.28, bridgeY=7.15, green=paint(0x235d83);
  for(const side of [-1,1]){
    block(g,side*6.88,1.27,0,.13,.78,2*half-3,green);
    for(let z=-half+3;z<half-2;z+=2.1)block(g,side*6.82,2.04,z,.07,1.05,.07,white);
    for(const y of [2,2.53])block(g,side*6.82,y,0,.065,.065,2*half-5,white);
    nameplate(g,'যানবাহন পারাপার',side*6.97,1.35,half*.36,4.2,side);
  }
  block(g,0,bridgeY-.2,bridgeZ,13.65,.34,4.9,green);
  block(g,0,bridgeY+1,bridgeZ,8.75,2.28,3.75,white);
  block(g,0,bridgeY+2.25,bridgeZ,9.45,.22,4.45,green);
  for(const side of [-1,1]){
    for(const dz of [-1.6,1.6]){
      block(g,side*6.24,3.97,bridgeZ+dz,.27,5.65,.3,white);
    }
    for(let i=-3;i<=3;i++)block(g,i*1.14,bridgeY+1.32,bridgeZ+side*1.89,.99,.88,.07,glass);
    for(const dz of [-1,0,1])block(g,side*4.39,bridgeY+1.32,bridgeZ+dz,.08,.85,.77,glass);
    nameplate(g,'এম এফ পদ্মা',side*4.41,bridgeY+.33,bridgeZ,3.25,side);
  }
  // Starboard companionway climbs from the vehicle deck to the pilothouse.
  for(let i=0;i<24;i++)block(g,4.18,1.28+i*.244,bridgeZ+11-i*.39,1.16,.12,.47,white);
  for(const x of [3.62,4.74])rod(g,new T.Vector3(x,2.26,bridgeZ+11),new T.Vector3(x,7.91,bridgeZ+2.03),.045,green);
  // Port-side companionway connects the bridge promenade to the observation roof.
  for(let i=0;i<12;i++)block(g,-4.97,7.12+i*.216,bridgeZ+2.12-i*.34,1.03,.12,.41,white);
  block(g,-4.86,9.46,bridgeZ-1.7,1.28,.15,.84,green);
  rod(g,new T.Vector3(-5.49,8.06,bridgeZ+2.12),new T.Vector3(-5.49,10.46,bridgeZ-1.62),.04,white);
  const mast=new T.Vector3(0,bridgeY+5.5,bridgeZ);
  rod(g,new T.Vector3(0,bridgeY+2.31,bridgeZ),mast,.065,white);
  block(g,.57,bridgeY+5.04,bridgeZ,1.1,.61,.045,green);
  const disc=new T.Mesh(new T.CircleGeometry(.19,16),red);disc.position.set(.48,bridgeY+5.04,bridgeZ+.028);g.add(disc);
  nameplate(g,'বন্যার প্রহরী',-5.06,4.62,0,4.7,-1);batchHouse(g);
  installMaritimeDetails(ferry,'ferry',half,1.16);
}
export function mooredLaunch(scene:T.Scene,x:number,z:number,name:string,stripe:number){
  const g=new T.Group();g.position.set(x,0,z);scene.add(g);const trim=paint(stripe);
  // Loft transverse hull sections into a pointed bow and a broad stern.
  const sections=[[-19,.1],[-16,2.8],[-12,4.1],[10,4.1],[15,3.7],[17.5,2.7]];
  const p:number[]=[],idx:number[]=[];
  for(const [zz,w] of sections)for(const [sx,y] of [[-1,2],[-.84,.1],[-.53,-.65],[.53,-.65],[.84,.1],[1,2]])p.push(w*sx,y,zz);
  for(let s=1;s<sections.length;s++)for(let i=0;i<6;i++){const a=(s-1)*6+i,b=(s-1)*6+(i+1)%6;idx.push(a,b,b+6,a,b+6,a+6);}
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(p,3));geo.setIndex(idx);geo.computeVertexNormals();
  const hull=weatheredPanel(0x674138,18);planarHullUV(geo,8,3);hull.side=T.DoubleSide;g.add(new T.Mesh(geo,hull));
  for(let deck=0;deck<3;deck++){
    const y=2+deck*2.25, len=29-deck*2.1;
    block(g,0,y,0,8-deck*.22,.22,len+2,white);
    block(g,0,y+1,0,6.6,1.98,len-2,white);
    for(const side of [-1,1]){
      block(g,side*3.36,y+.39,0,.11,.24,len-2,trim);
      for(let i=-5;i<=5;i++)block(g,side*3.35,y+1.23,i*(len-4)/11,.1,.85,1.45,glass);
      rod(g,new T.Vector3(side*3.76,y+.9,-len/2),new T.Vector3(side*3.76,y+.9,len/2),.045,white);
      for(let k=-4;k<=4;k++)block(g,side*3.76,y+.54,k*len/8,.07,.9,.07,white);
    }
    for(let k=-2;k<=2;k++)block(g,k*1.15,y+1.22,-(len-2)/2-.04,1,.88,.09,glass);
  }
  block(g,0,8.55,0,7.1,.22,24,trim);
  for(const side of [-1,1])nameplate(g,name,side*3.43,5.1,0,7.5,side);
  // A fixed mooring dolphin and two hawsers make the closure visible from the ferry.
  for(const end of [-1,1]){
    block(g,-7,1,end*16,.8,3.7,.8,rubber);
    rod(g,new T.Vector3(-3.6,2,end*12),new T.Vector3(-7,2.5,end*16),.09,rope);
  }
  batchHouse(g);
}
