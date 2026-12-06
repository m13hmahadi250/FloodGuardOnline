import type * as T from 'three';
import type {PostEffects} from './postEffects';
import type {GraphicsOptions,GraphicsCapabilities} from './quality';

export interface RenderMeasurement {frames:number;seconds:number;fps:number;medianFrameMs:number;p95FrameMs:number;renderCpuMs:number;gpuMs:number|null;drawCalls:number;triangles:number;geometries:number;textures:number;pixelRatio:number;renderer:string;postProcessing:boolean;}

/** Keep the deadline's phase instead of rounding every frame down to the next
 * display refresh. Late frames advance once; they never produce catch-up draws. */
export class FramePacer {
  private next:number|null=null;
  private limit=-1;
  reset(){this.next=null;this.limit=-1;}
  ready(now:number,limit:number):boolean {
    if(!Number.isFinite(now))return false;
    if(!Number.isFinite(limit)||limit<=0){this.next=null;this.limit=0;return true;}
    const interval=1000/limit;
    if(this.next===null||this.limit!==limit){this.limit=limit;this.next=now+interval;return true;}
    if(now+.5<this.next)return false;
    this.next+=(Math.max(0,Math.floor((now-this.next+.5)/interval))+1)*interval;
    return true;
  }
}

export class PresentationRenderer {
  readonly capabilities:GraphicsCapabilities;
  readonly rendererName:string;
  private effects?:PostEffects;private requested=false;private disposed=false;private contextLost=false;
  private width=1;private height=1;private ratio=1;private options?:GraphicsOptions;
  private frames:{ms:number;cpu:number}[]=[];
  private calls=0;private triangles=0;private lastRender:number|null=null;
  private gpuMs:number|null=null;private gl:WebGL2RenderingContext;private ext:any;
  private freshGpuSample=false;
  private pending:WebGLQuery[]=[];private active?:WebGLQuery;private queryFrame=0;
  private readonly pacer=new FramePacer();
  private readonly previousAutoReset:boolean;

  constructor(private renderer:T.WebGLRenderer,private scene:T.Scene,private camera:T.PerspectiveCamera){
    this.gl=renderer.getContext() as WebGL2RenderingContext;
    const ext=this.gl.getExtension('WEBGL_debug_renderer_info');
    this.rendererName=String(this.gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:this.gl.RENDERER));
    this.capabilities={software:/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(this.rendererName),coarse:matchMedia('(pointer: coarse)').matches,maxTextureSize:renderer.capabilities.maxTextureSize,hdr:!!this.gl.getExtension('EXT_color_buffer_float')};
    this.ext=this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.previousAutoReset=renderer.info.autoReset;renderer.info.autoReset=false;
    renderer.domElement.addEventListener('webglcontextlost',this.onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored',this.onContextRestored);
  }
  private onContextLost=(event:Event)=>{
    event.preventDefault();this.contextLost=true;
    // Query handles belong to the lost context and cannot be reused after restore.
    this.pending=[];this.active=undefined;this.gpuMs=null;this.resetTiming();
  };
  private onContextRestored=()=>{
    if(this.disposed)return;
    this.contextLost=false;this.gl=this.renderer.getContext() as WebGL2RenderingContext;
    this.ext=this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.effects?.dispose();this.effects=undefined;this.resetTiming();
    if(this.options)this.configure(this.options);
  };
  configure(options:GraphicsOptions){
    if(this.disposed)return;
    this.options={...options};
    if(!options.postProcessing||!this.capabilities.hdr){this.effects?.dispose();this.effects=undefined;return;}
    if(this.effects){this.effects.configure(options);return;}
    if(this.requested||this.contextLost)return;this.requested=true;
    void import('./postEffects').then(({PostEffects})=>{
      this.requested=false;if(this.disposed||this.contextLost||!this.options?.postProcessing)return;
      this.effects=new PostEffects(this.renderer,this.scene,this.camera,this.options);this.effects.resize(this.width,this.height,this.ratio);
    }).catch(error=>{this.requested=false;console.warn('Optional graphics passes unavailable; direct rendering remains active.',error);});
  }
  resize(w:number,h:number,ratio:number){this.width=w;this.height=h;this.ratio=ratio;this.effects?.resize(w,h,ratio);}
  /** Reserve a frame before expensive scene/DOM work. Render that frame with force=true. */
  shouldRender(now:number,limit=this.options?.frameLimit??0):boolean {
    return !this.disposed&&!this.contextLost&&this.pacer.ready(now,limit);
  }
  private beginGpuSample(){
    this.freshGpuSample=false;
    const tick=this.queryFrame++;
    // Asynchronous sampling avoids a GPU timer/readback on every submitted frame.
    if(!this.ext||(tick%12!==0&&(!this.pending.length||tick%3!==0)))return;
    if(this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)){
      for(const q of this.pending)this.gl.deleteQuery(q);
      this.pending=[];this.gpuMs=null;return;
    }
    const q=this.pending[0];
    if(q&&this.gl.getQueryParameter(q,this.gl.QUERY_RESULT_AVAILABLE)){
      this.gpuMs=this.gl.getQueryParameter(q,this.gl.QUERY_RESULT)/1e6;
      this.freshGpuSample=true;
      this.gl.deleteQuery(q);this.pending.shift();
    }
    if(tick%12===0&&this.pending.length<3){
      const query=this.gl.createQuery();
      if(query){this.active=query;this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT,query);}
    }
  }
  render(dt:number,now=performance.now(),force=false):boolean {
    if(this.disposed||this.contextLost||(!force&&!this.shouldRender(now))||this.gl.isContextLost())return false;
    this.beginGpuSample();
    this.renderer.info.reset();const start=performance.now();
    try{
      if(this.effects)this.effects.render(dt);else this.renderer.render(this.scene,this.camera);
    }finally{
      if(this.active){
        if(!this.gl.isContextLost()){this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.pending.push(this.active);}
        this.active=undefined;
      }
    }
    const end=performance.now();
    if(this.lastRender!==null)this.frames.push({ms:Math.max(0,now-this.lastRender),cpu:end-start});
    if(this.frames.length>240)this.frames.shift();this.lastRender=now;
    this.recordDraws();return true;
  }
  /** Include an optional reverse-camera pass in the frame's renderer counters. */
  recordDraws(){this.calls=this.renderer.info.render.calls;this.triangles=this.renderer.info.render.triangles;}
  // A query result is one observation, not twelve repeated observations.
  // In particular an expensive startup shader query must not keep lowering
  // quality while the following, already smooth frames await another query.
  get latestGpuMs(){return this.freshGpuSample?this.gpuMs:null;}
  measure():RenderMeasurement{
    const sorted=this.frames.map(v=>v.ms).sort((a,b)=>a-b),n=sorted.length;
    const seconds=this.frames.reduce((a,v)=>a+v.ms,0)/1000;
    return {frames:n,seconds,fps:seconds?n/seconds:0,medianFrameMs:n?sorted[Math.floor(n*.5)]:0,p95FrameMs:n?sorted[Math.min(n-1,Math.floor(n*.95))]:0,renderCpuMs:n?this.frames.reduce((a,v)=>a+v.cpu,0)/n:0,gpuMs:this.gpuMs,drawCalls:this.calls,triangles:this.triangles,geometries:this.renderer.info.memory.geometries,textures:this.renderer.info.memory.textures,pixelRatio:this.ratio,renderer:this.rendererName,postProcessing:!!this.effects};
  }
  resetMeasurements(){this.frames=[];this.lastRender=null;}
  resetTiming(){this.resetMeasurements();this.pacer.reset();this.queryFrame=0;this.gpuMs=null;this.freshGpuSample=false;}
  dispose(){
    if(this.disposed)return;this.disposed=true;
    this.renderer.domElement.removeEventListener('webglcontextlost',this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored',this.onContextRestored);
    this.effects?.dispose();this.effects=undefined;
    if(!this.gl.isContextLost()){
      if(this.active){this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);this.gl.deleteQuery(this.active);}
      for(const q of this.pending)this.gl.deleteQuery(q);
    }
    this.active=undefined;this.pending=[];this.frames=[];
    this.renderer.info.autoReset=this.previousAutoReset;
  }
}
