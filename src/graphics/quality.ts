/** Presentation-only quality controls. None of these values enter simulation. */
export type GraphicsPreset = 'Low' | 'Medium' | 'High' | 'Ultra' | 'Cinematic' | 'Auto' | 'Custom';
export type DetailLevel = 'Low' | 'Medium' | 'High' | 'Ultra' | 'Cinematic';
export interface GraphicsOptions {
  preset: GraphicsPreset;
  pixelRatio: number;
  adaptive: boolean;
  shadows: boolean;
  shadowSize: number;
  reflections: boolean;
  textureQuality: '1k' | '4k';
  water: DetailLevel;
  vegetation: number;
  viewDistance: number;
  detail: DetailLevel;
  antialias: boolean;
  ambientOcclusion: boolean;
  weather: boolean;
  particles: number;
  postProcessing: boolean;
  bloom: boolean;
  depthOfField: boolean;
  focusDistance: number;
  cameraShake: number;
  fov: number;
  cameraMode: 'Chase' | 'Operator' | 'Overview';
  frameLimit: number;
  performance: boolean;
}
export interface GraphicsCapabilities { software: boolean; coarse: boolean; maxTextureSize: number; hdr: boolean; }
const defaults: Omit<GraphicsOptions,'preset'> = {
  pixelRatio:1.35,adaptive:true,shadows:true,shadowSize:1024,reflections:true,
  textureQuality:'4k',water:'High',vegetation:.8,viewDistance:680,detail:'High',antialias:true,
  ambientOcclusion:false,weather:true,particles:.8,postProcessing:true,bloom:true,
  depthOfField:false,focusDistance:15,cameraShake:.65,fov:54,cameraMode:'Chase',frameLimit:60,performance:false,
};
export const GRAPHICS_PRESETS: GraphicsPreset[]=['Low','Medium','High','Ultra','Cinematic','Auto','Custom'];
export function qualityPreset(preset:GraphicsPreset, capabilities?:GraphicsCapabilities):GraphicsOptions {
  const resolved=preset==='Auto'?(capabilities?.software?'Low':capabilities?.coarse?'Medium':'High'):preset;
  const o:GraphicsOptions={...defaults,preset};
  if(resolved==='Low') Object.assign(o,{pixelRatio:.85,shadows:false,shadowSize:512,reflections:false,textureQuality:'1k',water:'Low',vegetation:.35,viewDistance:420,detail:'Low',particles:.3,postProcessing:false,bloom:false,frameLimit:30});
  if(resolved==='Medium') Object.assign(o,{pixelRatio:1.1,reflections:false,textureQuality:'1k',water:'Medium',vegetation:.55,viewDistance:540,detail:'Medium',particles:.5,postProcessing:false,bloom:false});
  if(resolved==='Ultra') Object.assign(o,{pixelRatio:1.65,shadowSize:2048,water:'Ultra',vegetation:1,viewDistance:850,detail:'Ultra',particles:1,ambientOcclusion:true});
  if(resolved==='Cinematic') Object.assign(o,{pixelRatio:2,adaptive:false,shadowSize:2048,water:'Cinematic',vegetation:1,viewDistance:1000,detail:'Cinematic',particles:1,ambientOcclusion:true,frameLimit:0});
  return o;
}
const clamp=(v:unknown,min:number,max:number,fallback:number)=>typeof v==='number'&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):fallback;
export function normalizeGraphics(value:unknown, fallback:GraphicsOptions=qualityPreset('Auto')):GraphicsOptions {
  if(!value||typeof value!=='object')return {...fallback};
  const raw=value as Partial<GraphicsOptions>, o={...fallback};
  if(GRAPHICS_PRESETS.includes(raw.preset!))o.preset=raw.preset!;
  for(const k of ['adaptive','shadows','reflections','antialias','ambientOcclusion','weather','postProcessing','bloom','depthOfField','performance'] as const)if(typeof raw[k]==='boolean')o[k]=raw[k]!;
  for(const [key,min,max] of [['pixelRatio',.5,2],['vegetation',.2,1],['viewDistance',350,1200],['particles',0,1],['focusDistance',2,150],['cameraShake',0,1],['fov',40,85]] as const)o[key]=clamp(raw[key],min,max,o[key]);
  if([512,1024,2048].includes(raw.shadowSize!))o.shadowSize=raw.shadowSize!;
  if([0,30,60,90,120].includes(raw.frameLimit!))o.frameLimit=raw.frameLimit!;
  if(['Chase','Operator','Overview'].includes(raw.cameraMode!))o.cameraMode=raw.cameraMode!;
  if(raw.textureQuality==='1k'||raw.textureQuality==='4k')o.textureQuality=raw.textureQuality;
  for(const key of ['water','detail'] as const)if(['Low','Medium','High','Ultra','Cinematic'].includes(raw[key]!))o[key]=raw[key]!;
  return o;
}

/** Runtime budgets never overwrite saved preferences or enter the simulation. */
export function adaptiveGraphics(options:GraphicsOptions, tier:number, nativePixelRatio?:number):GraphicsOptions {
  const level=options.adaptive&&Number.isFinite(tier)?Math.max(0,Math.min(4,Math.floor(tier))):0;
  const result={...options};
  // Remove additional scene/post passes before making the entire image blurry.
  // A manually selected low scale remains supported; Auto does not silently
  // push an otherwise readable view below 0.75 CSS pixels per display pixel.
  const actualScale=nativePixelRatio!==undefined&&Number.isFinite(nativePixelRatio)&&nativePixelRatio>0
    ?Math.min(options.pixelRatio,nativePixelRatio):options.pixelRatio;
  const floor=Math.min(actualScale,.75);
  if(level>0)result.pixelRatio=Math.max(floor,actualScale*[1,1,.95,.85,.75][level]);
  if(level>=1){
    result.depthOfField=false;result.ambientOcclusion=false;result.bloom=false;
    result.shadowSize=Math.min(options.shadowSize,1024);
  }
  if(level>=2)result.reflections=false;
  if(level>=3){
    result.shadowSize=512;
    result.particles=options.particles*.7;
    result.vegetation=Math.max(.2,options.vegetation*.85);
  }
  if(level>=4){
    const details:DetailLevel[]=['Low','Medium','High','Ultra','Cinematic'];
    result.detail=details[Math.min(1,details.indexOf(options.detail))];
    result.water=details[Math.min(1,details.indexOf(options.water))];
    result.shadowSize=512;
    result.postProcessing=false;result.bloom=false;
    result.particles=options.particles*.5;
    result.vegetation=Math.max(.2,options.vegetation*.7);
    result.viewDistance=Math.max(350,options.viewDistance*.8);
  }
  return result;
}

/** A sustained-load controller, sampled only after an actual presentation frame.
 * It waits through startup/resume, lowers one tier per bad two-second window,
 * and needs eight healthy seconds to restore one tier. The cap is not an FPS
 * promise: adaptive targets at most 60 FPS even on a 90/120 Hz display. */
export class AdaptiveGraphicsBudget {
  tier=0;
  private seconds=0;private frames=0;private cpu=0;private gpu=0;private gpuFrames=0;
  private slowFrames=0;private busyFrames=0;
  private healthySeconds=0;private warmup=2;private stallGrace=0;
  reset(){this.tier=0;this.resetTiming();}
  resetTiming(){this.clearWindow();this.healthySeconds=0;this.warmup=2;this.stallGrace=0;}
  private clearWindow(){this.seconds=0;this.frames=0;this.cpu=0;this.gpu=0;this.gpuFrames=0;this.slowFrames=0;this.busyFrames=0;}
  sample(options:GraphicsOptions,intervalMs:number,workMs:number,gpuMs:number|null):boolean {
    if(!options.adaptive)return false;
    if(!Number.isFinite(intervalMs)||intervalMs<=0||!Number.isFinite(workMs)||workMs<0){this.resetTiming();return false;}
    if(intervalMs>1000){
      // Ignore one isolated shader/OS stall, not a persistently overloaded
      // renderer. Visibility resume resets timing separately. A second long
      // frame before two healthy seconds contributes bounded overload time.
      const repeated=this.stallGrace>0;this.stallGrace=2;
      if(!repeated)return false;
      intervalMs=1000;workMs=Math.min(workMs,1000);
    }else this.stallGrace=Math.max(0,this.stallGrace-intervalMs/1000);
    if(this.warmup>0){this.warmup-=intervalMs/1000;return false;}
    const budget=1000/Math.min(60,options.frameLimit||60);
    this.seconds+=intervalMs/1000;this.frames++;this.cpu+=workMs;
    if(intervalMs>budget*1.2)this.slowFrames++;
    if(workMs>budget*.92)this.busyFrames++;
    if(gpuMs!==null&&Number.isFinite(gpuMs)&&gpuMs>=0){this.gpu+=gpuMs;this.gpuFrames++;}
    if(this.seconds<2||(this.frames<12&&this.stallGrace===0))return false;
    const interval=this.seconds*1000/this.frames,cpu=this.cpu/this.frames;
    const gpu=this.gpuFrames?this.gpu/this.gpuFrames:null,seconds=this.seconds;
    const sustainedSlow=this.slowFrames/this.frames>=.4,sustainedWork=this.busyFrames/this.frames>=.4;
    this.clearWindow();
    // A rare network/asset/main-thread stall must not cause four successive
    // drops in image quality. Reducing resolution cannot repair those stalls.
    const overloaded=interval>budget*1.2&&sustainedSlow||cpu>budget*.92&&sustainedWork||(gpu!==null&&gpu>budget*.95);
    if(overloaded){
      this.healthySeconds=0;
      if(this.tier<4){this.tier++;return true;}
    }else if(interval<=budget*1.08&&cpu<budget*.65&&(gpu===null||gpu<budget*.7)){
      this.healthySeconds+=seconds;
      if(this.tier>0&&this.healthySeconds>=8){this.tier--;this.healthySeconds=0;return true;}
    }else this.healthySeconds=0;
    return false;
  }
}
