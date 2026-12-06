import * as T from 'three';
import {sampleWaterHeight} from './waterAndEffects';
import {surveyCurrent,exposure} from '../world/waterZones';
// Build helpers only when the examiner enables the overlay.
export function vivaOverlay(scene:T.Scene,nav:HTMLElement){
  const button=document.createElement('button');button.textContent='CG demo';nav.append(button);
  const meter=document.createElement('output');meter.className='viva-meter';meter.hidden=true;nav.parentElement!.append(meter);
  let group:T.Group|undefined,arrow:T.ArrowHelper,ring:T.Mesh;
  let last=performance.now(),mean=0;
  button.onclick=()=>{
    if(!group){
      group=new T.Group();scene.add(group);
      const sphere=new T.SphereGeometry(.19,8,6),mat=new T.MeshBasicMaterial({color:0xffde63,depthTest:false});
      for(let i=0;i<4;i++)group.add(new T.Mesh(sphere,mat));
      arrow=new T.ArrowHelper(new T.Vector3(1,0,0),new T.Vector3(),4,0x44ead2);group.add(arrow);
      ring=new T.Mesh(new T.RingGeometry(.98,1,40),new T.MeshBasicMaterial({color:0x98d3e8,side:T.DoubleSide,depthTest:false}));ring.rotation.x=-Math.PI/2;group.add(ring);
    }
    meter.hidden=!meter.hidden;group.visible=!meter.hidden;button.setAttribute('aria-pressed',String(group.visible));
    last=performance.now();mean=0;
  };
  return (boat:T.Object3D,x:number,z:number,h:number,t:number,n:number,radius:number)=>{
    if(!group?.visible)return;
    const now=performance.now(),ms=now-last;last=now;mean=mean?mean*.88+ms*.12:ms;
    const current=surveyCurrent(x,z,{x:0,z:0}),speed=Math.hypot(current.x,current.z);
    arrow.position.set(x,1,z);arrow.setDirection(new T.Vector3(current.x,0,current.z).normalize());arrow.setLength(3+speed*3);
    ring.scale.setScalar(radius);ring.position.set(x,.4,z);
    [[0,-2.2],[0,2.2],[-1.05,0],[1.05,0]].forEach(([a,b],i)=>{
      const px=x+a*Math.cos(h)+b*Math.sin(h),pz=z-a*Math.sin(h)+b*Math.cos(h);
      group!.children[i].position.set(px,sampleWaterHeight(px,pz,t),pz);
    });
    meter.textContent=`CG · ${(1000/Math.max(1,mean)).toFixed(1)} fps · ${mean.toFixed(1)} ms\nWave ×${exposure(x,z).toFixed(2)} · current (${current.x.toFixed(2)}, ${current.z.toFixed(2)}) m/s\nPitch ${T.MathUtils.radToDeg(boat.rotation.x).toFixed(1)}° · roll ${T.MathUtils.radToDeg(boat.rotation.z).toFixed(1)}° · passengers ${n}\nGold: hull samples · cyan: current · ring: obstacle contact radius`;
  };
}
