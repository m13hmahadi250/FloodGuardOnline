// A single recycled line batch renders the same rainfall/wind sampled by the
// authoritative mission. The optional legacy call retains the original front.
import {windEast} from '../world/monsoon';
import type {EnvironmentSample} from '../world/environment';
import * as T from 'three';
export class RainFront {
  private readonly drops:T.LineSegments<T.BufferGeometry,T.LineBasicMaterial>;
  private readonly vertices=new Float32Array(720*6);
  private readonly colors=new Float32Array(720*6);
  private count=420;
  private enabled=true;
  private density=1;
  constructor(scene:T.Scene){
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.BufferAttribute(this.vertices,3).setUsage(T.DynamicDrawUsage));
    for(let i=0;i<720;i++){
      const light=.48+(i%7)*.052;
      this.colors.set([light*.63,light*.72,light*.76,light*.94,light,light],i*6);
    }
    geometry.setAttribute('color',new T.BufferAttribute(this.colors,3));
    this.drops=new T.LineSegments(geometry,new T.LineBasicMaterial({color:0xd2dce0,vertexColors:true,transparent:true,depthWrite:false,fog:true}));
    this.drops.name='Wind-driven monsoon rain';
    this.drops.frustumCulled=false;this.drops.visible=false;scene.add(this.drops);
  }
  setQuality(quality:string){
    this.count=({Low:96,Medium:240,High:420,Ultra:600,Cinematic:720} as Record<string,number>)[quality]??420;
  }
  setEffects(enabled:boolean,density=1){this.enabled=enabled;this.density=T.MathUtils.clamp(density,0,1);if(!enabled)this.drops.visible=false;}
  update(camera:T.Camera,t:number,x:number,low:boolean,weather?:EnvironmentSample){
    const centre=280+Math.sin(t*.014)*80;
    const amount=weather?.rain??(1-T.MathUtils.smoothstep(Math.abs(x-centre),12,95));
    this.drops.visible=this.enabled&&this.density>0&&amount>.02;
    if(!this.drops.visible)return 0;
    const count=Math.ceil((low?96:this.count)*(.3+.7*amount)*this.density);
    const slant=(weather?.windX??windEast(t,camera.position.x,camera.position.z,amount))*.095;
    const slantZ=(weather?.windZ??.4)*.095;
    this.drops.position.copy(camera.position);this.drops.material.opacity=.18+amount*.46;
    for(let i=0;i<count;i++){
      const speed=12+(i%5)*1.1;
      const n=i*6,y=15-((t*speed+i*7.382)%28),length=.34+(i%5)*.09;
      const dx=(i*9.713%42)-21+y*slant,dz=(i*6.371%42)-21+y*slantZ;
      this.vertices[n]=dx;this.vertices[n+1]=y;this.vertices[n+2]=dz;
      this.vertices[n+3]=dx-length*slant;this.vertices[n+4]=y-length;this.vertices[n+5]=dz-length*slantZ;
    }
    this.drops.geometry.setDrawRange(0,count*2);
    const position=this.drops.geometry.getAttribute('position') as T.BufferAttribute;
    position.clearUpdateRanges();position.addUpdateRange(0,count*6);position.needsUpdate=true;
    return amount;
  }
  dispose(){this.drops.removeFromParent();this.drops.geometry.dispose();this.drops.material.dispose();}
}
