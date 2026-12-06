// Original low-poly wildlife. Ground animals sample the bank once; only heads and wings animate.
import * as T from 'three';
import {riverLand} from '../world/atlasRiver';
export function addCharLife(scene:T.Scene){
  const sphere=new T.SphereGeometry(1,10,7), pole=new T.CylinderGeometry(1,1,1,7);
  const heads:T.Group[]=[],ducks:T.Group[]=[],birds:T.Group[]=[];
  const materials=new Map<number,T.MeshStandardMaterial>();
  function part(parent:T.Object3D,color:number,x:number,y:number,z:number,w:number,h:number,d:number,geo:T.BufferGeometry=sphere){
    if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:.84}));
    const mesh=new T.Mesh(geo,materials.get(color));mesh.scale.set(w,h,d);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
  }
  const grazers:T.Group[]=[];
  for(let i=0;i<5;i++){
    const g=new T.Group(), goat=i%2===1, c=goat?0xd2bc96:0x794932;
    const x=-151+i*3,z=-385-i*2;g.position.set(x,riverLand(x,z),z);scene.add(g);grazers.push(g);
    g.scale.setScalar(goat?.59:1);g.rotation.y=i*1.8;
    part(g,c,0,1.05,0,.46,.49,.95);
    for(const a of [-1,1])for(const b of [-1,1])part(g,c,a*.29,.44,b*.57,.085,.88,.085,pole);
    const head=new T.Group();head.position.set(0,1.2,.67);g.add(head);heads.push(head);
    part(head,c,0,0,.36,.24,.29,.39);
    for(const a of [-1,1]){part(head,c,a*.23,.12,.3,.17,.07,.10);part(head,0xcbbba2,a*.15,.28,.32,.05,.19,.05,pole);}
  }
  for(let i=0;i<5;i++){
    const d=new T.Group();scene.add(d);ducks.push(d);
    part(d,0xcabe9c,0,0,0,.19,.15,.33);part(d,0x414c37,0,.18,.22,.115,.12,.12);part(d,0xcb883d,0,.16,.36,.08,.035,.1);
  }
  for(let i=0;i<4;i++){
    const b=new T.Group();scene.add(b);birds.push(b);part(b,0xf3e5d3,0,0,0,.12,.11,.36);
    for(const side of [-1,1])part(b,0xe3dfce,side*.42,0,0,.5,.05,.19);
  }
  const raft=new T.Group();scene.add(raft);
  for(let i=0;i<9;i++){const log=part(raft,0xab8752,i*.23-.92,0,0,.13,4.6,.13,pole);log.rotation.x=Math.PI/2;}
  for(const z of [-1.6,1.6])part(raft,0x584433,0,.15,z,.05,2.2,.05,pole).rotation.z=Math.PI/2;
  part(raft,0xdca12d,0,.65,0,.09,1.25,.09,pole);
  return {raft,update(t:number,x:number,z:number,low:boolean){
    const near=Math.hypot(x+146,z+365)<(low?110:200);
    const sky=Math.hypot(x-370,z+345)<(low?135:240);
    grazers.forEach(g=>g.visible=near);ducks.forEach(g=>g.visible=near);birds.forEach(g=>g.visible=sky);
    if(near)heads.forEach((h,i)=>h.rotation.x=.55+.33*Math.sin(t*.68+i));
    if(near)ducks.forEach((d,i)=>d.position.set(-137+i*.7+Math.sin(t*.15+i),.13+.04*Math.sin(t+i),-345+Math.cos(t*.15+i)*1.5));
    if(sky)birds.forEach((b,i)=>{const a=t*.18+i;b.position.set(370+Math.sin(a)*12,10+i*.6,-345+Math.cos(a)*12);b.rotation.y=a+Math.PI/2;b.children.slice(1).forEach((w,j)=>w.rotation.z=(j?1:-1)*Math.sin(t*5+i)*.4);});
    raft.position.set(37+Math.sin(t*.12)*11,.16+.06*Math.sin(t),-245);raft.rotation.y=.55;
  }};
}
export function landingSign(scene:T.Scene,x:number,z:number,label:string){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=104;
  const c=canvas.getContext('2d')!;c.fillStyle='#23483d';c.fillRect(0,0,512,104);
  c.strokeStyle='#d4b982';c.lineWidth=5;c.strokeRect(5,5,502,94);
  c.fillStyle='#fff3d6';c.textAlign='center';c.font='bold 44px sans-serif';c.fillText(label,256,68,475);
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
  const sign=new T.Mesh(new T.PlaneGeometry(5.5,1.12),new T.MeshBasicMaterial({map:texture,side:T.DoubleSide}));
  sign.position.set(x,2.85,z);scene.add(sign);
  for(const side of [-1,1]){const post=new T.Mesh(new T.CylinderGeometry(.07,.1,3.4,7),new T.MeshStandardMaterial({color:0x8a7048}));post.position.set(x+side*2.42,1.15,z);scene.add(post);}
}
