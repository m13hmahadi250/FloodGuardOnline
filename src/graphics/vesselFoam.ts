// World-space foam parcels expand away from the heading at emission. Turning the vessel
// never rotates earlier parcels. All three bands and spray share one instanced draw.
import * as T from 'three';
import { waveGLSL } from './waterAndEffects';

export class VesselFoam {
  private disposed = false;
  readonly mesh: T.InstancedMesh;
  private readonly slots = 240;
  private readonly anchor = new T.InstancedBufferAttribute(new Float32Array(this.slots*4),4);
  private readonly motion = new T.InstancedBufferAttribute(new Float32Array(this.slots*4),4);
  private readonly shape = new T.InstancedBufferAttribute(new Float32Array(this.slots*4),4);
  private readonly time = {value:0};
  private cursor = 0;
  private next = 0;
  private expires = 0;

  constructor(){
    const g=new T.PlaneGeometry(2,2,12,6);
    g.setAttribute('anchor',this.anchor);g.setAttribute('motion',this.motion);g.setAttribute('shape',this.shape);
    const m=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{t:this.time},
      vertexShader:waveGLSL+`
      attribute vec4 anchor,motion,shape;
      uniform float t;
      varying vec2 uvFoam,worldXZ;
      varying float opacity,crest,face,isWave;
      void main(){
        float age=max(0.,t-anchor.w), progress=clamp(age/max(.01,motion.w),0.,1.);
        vec2 right=vec2(cos(anchor.z),-sin(anchor.z)), aft=vec2(-right.y,right.x);
        float u=position.x, v=position.y;
        isWave=step(.01,abs(shape.z));
        float fade=1.-smoothstep(.12,1.,progress);
        // A curved cross-section rises above the ambient surface. The steeper
        // outer face and tapered ends give each diverging crest a visible silhouette.
        float arc=.38*(v*v-.35)+.06*sin(v*4.+anchor.w);
        float crossBand=u*sign(shape.z)-arc;
        float envelope=1.-smoothstep(.43,1.,abs(v));
        float ridge=exp(-crossBand*crossBand*(crossBand>0.?7.:3.));
        crest=ridge*envelope;
        face=clamp(crossBand*2.,-1.,1.);
        vec2 p=anchor.xy+age*motion.xy+right*(u+sign(shape.z)*.38*v*v)*shape.x*(1.+progress*.8)+aft*v*shape.y;
        float lift=mix(shape.w*4.*progress*(1.-progress),shape.w*crest*fade,isWave);
        gl_Position=projectionMatrix*viewMatrix*vec4(p.x,riverHeight(p,t)+.065+lift,p.y,1.);
        uvFoam=position.xy;worldXZ=p;
        opacity=motion.z*fade;
      }`,
      fragmentShader:`
      varying vec2 uvFoam,worldXZ;
      varying float opacity,crest,face,isWave;
      void main(){
        vec2 p=uvFoam;
        float bubbles=.5+.5*sin(worldXZ.x*15.+sin(worldXZ.y*11.))*cos(worldXZ.y*17.);
        float noise=.5+.25*sin(worldXZ.x*3.3+worldXZ.y*1.7)+.25*sin(worldXZ.y*5.3-worldXZ.x*2.8);
        float a;
        vec3 color;
        if(isWave>.5){
          float white=smoothstep(.74,1.,crest)*smoothstep(.42,.81,noise);
          color=mix(vec3(.17,.14,.08),vec3(.47,.40,.26),smoothstep(-.75,.65,face));
          color=mix(color,vec3(.83,.94,.88),white*(.73+.26*bubbles));
          // Feather every boundary, including the underwater face of the crest.
          float margin=1.-smoothstep(.50,1.,length(p*vec2(.98,1.)));
          float narrow=exp(-pow(abs(p.x-.15*sin(p.y*3.+noise))*3.1,2.));
          a=opacity*margin*smoothstep(.12,.84,crest)*(.18+.82*narrow)*(.38+.62*noise);
        }else{
          a=opacity*(1.-smoothstep(.12,1.,length(p)))*(.28+.59*noise+.13*bubbles);
          color=mix(vec3(.46,.39,.27),vec3(.84,.94,.88),noise);
        }
        if(a<.015)discard;
        gl_FragColor=vec4(color,a);
        #include <colorspace_fragment>
      }`});
    this.mesh=new T.InstancedMesh(g,m,this.slots);this.mesh.count=0;this.mesh.frustumCulled=false;this.mesh.renderOrder=4;this.mesh.visible=false;
  }
  private emit(x:number,z:number,h:number,t:number,vx:number,vz:number,alpha:number,life:number,w:number,l:number,lift=0,side=0){
    const i=this.cursor++%this.slots;
    this.mesh.count=Math.min(this.cursor,this.slots);
    this.anchor.setXYZW(i,x,z,h,t);this.motion.setXYZW(i,vx,vz,alpha,life);this.shape.setXYZW(i,w,l,side,lift);
    this.anchor.needsUpdate=this.motion.needsUpdate=this.shape.needsUpdate=true;
    this.expires=Math.max(this.expires,t+life);
  }
  trail(x:number,z:number,h:number,v:number,t:number,length:number,beam:number){
    if(Math.abs(v)<.4||t<this.next)return;
    this.next=t+.14;
    if(v<0)h+=Math.PI;
    const k=Math.min(1,Math.abs(v)/8),s=Math.sin(h),c=Math.cos(h);
    for(const side of [-1,1]){
      const lateral=side*(.5+2.5*k+beam*.22);
      this.emit(x-s*length*.66+c*side*beam,z-c*length*.66-s*side*beam,h+side*Math.atan2(Math.abs(lateral),Math.max(1,Math.abs(v))),t,
        c*lateral+s*.4,-s*lateral+c*.4,.22+.64*k,4.6,beam*.35+.64,1.65+k*1.7,(.06+.32*k)*Math.min(1.65,.77+beam*.14),side);
    }
    this.emit(x+s*length,z+c*length,h,t,s*.35,c*.35,.12+.7*k,4.5,beam*.46+.22,1.25+k);
  }
  splash(x:number,z:number,h:number,t:number,power:number,high:boolean){
    const count=high?12:4;
    for(let i=0;i<count;i++){
      const angle=h+(i/count-.5)*Math.PI*1.6;
      this.emit(x,z,angle,t,Math.sin(angle)*2.5,-Math.cos(angle)*2.5,.9,.4+.2*power,.2,.39,.65*power);
    }
  }
  update(t:number){this.time.value=t;this.mesh.visible=t<this.expires;}
  reset(){this.cursor=this.next=this.expires=0;this.mesh.count=0;this.mesh.visible=false;}
  dispose(){if(this.disposed)return;this.disposed=true;this.mesh.removeFromParent();this.mesh.dispose();this.mesh.geometry.dispose();(this.mesh.material as T.Material).dispose();}
}
