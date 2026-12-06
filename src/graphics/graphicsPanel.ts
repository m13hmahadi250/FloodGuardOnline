import {GRAPHICS_PRESETS,normalizeGraphics,qualityPreset,type GraphicsOptions,type GraphicsPreset,type GraphicsCapabilities} from './quality';
import type {RenderMeasurement} from './presentationRenderer';
function read(key:string){try{return localStorage.getItem(key);}catch{return null;}}
function write(key:string,value:string){try{localStorage.setItem(key,value);}catch{}}
export class GraphicsPanel {
  readonly element:HTMLElement;
  options:GraphicsOptions;
  private status:HTMLElement;
  private capabilityStatus='';
  private controls=new Map<keyof GraphicsOptions,HTMLInputElement|HTMLSelectElement>();
  constructor(host:HTMLElement,initial:GraphicsPreset,private capabilities:GraphicsCapabilities,private change:(options:GraphicsOptions)=>void,mix:(channel:string,value:number)=>void,reducedMotion=false){
    const legacy=read('floodguard.display.preset') as GraphicsPreset|null;
    const initialPreset=legacy&&GRAPHICS_PRESETS.includes(legacy)?legacy:initial;
    this.options=qualityPreset(initialPreset,capabilities);
    try{const saved=JSON.parse(read('floodguard.graphics.v2')||'null');if(saved)this.options=normalizeGraphics(saved,this.options);
    else if(initialPreset==='Custom'){
      const off=read('floodguard.display.reflect')==='off'&&read('floodguard.display.shadows')==='off';
      this.options={...qualityPreset(off?'Low':'High',capabilities),preset:'Custom',pixelRatio:Number(read('floodguard.display.ratio')||1),shadows:read('floodguard.display.shadows')!=='off',reflections:read('floodguard.display.reflect')!=='off'};
    }}catch{}
    this.options=normalizeGraphics(this.options,qualityPreset(initialPreset,capabilities));
    if(read('floodguard.display.adaptive')==='off')this.options.adaptive=false;
    if(reducedMotion)this.options.cameraShake=0;
    const panel=this.element=document.createElement('section');panel.className='fleet-display realism-settings';panel.hidden=true;
    panel.setAttribute('aria-label','Display and immersion settings');
    panel.innerHTML='<header><small>FLOOD GUARD · FIELD EQUIPMENT</small><strong>Display & immersion</strong><p>Choose visual detail for this device. Your crew shares the same simulation.</p></header>';
    const select=(key:keyof GraphicsOptions,label:string,choices:readonly (string|number)[])=>{
      const row=document.createElement('label'),span=document.createElement('span'),input=document.createElement('select');span.textContent=label;input.name=key;input.setAttribute('aria-label',label);
      for(const value of choices)input.add(new Option(String(value)==='0'?'Unlimited':String(value),String(value)));
      row.append(span,input);panel.append(row);this.controls.set(key,input);
    };
    const range=(key:keyof GraphicsOptions,label:string,min:number,max:number,step:number)=>{
      const row=document.createElement('label'),span=document.createElement('span'),input=document.createElement('input'),output=document.createElement('output');
      span.textContent=label;input.type='range';input.name=key;input.min=String(min);input.max=String(max);input.step=String(step);input.setAttribute('aria-label',label);
      input.oninput=()=>output.value=input.value;row.append(span,input,output);panel.append(row);this.controls.set(key,input);
    };
    const checkbox=(key:keyof GraphicsOptions,label:string)=>{
      const row=document.createElement('label'),input=document.createElement('input'),span=document.createElement('span');input.type='checkbox';input.name=key;span.textContent=label;row.className='settings-toggle';row.append(input,span);panel.append(row);this.controls.set(key,input);
    };
    select('preset','Quality preset',GRAPHICS_PRESETS);
    range('pixelRatio','Render scale',.5,2,.05);checkbox('adaptive','Adaptive resolution and effects');
    this.controls.get('adaptive')!.title='Temporarily reduces optional effects and detail under sustained load, then restores your chosen settings when performance recovers.';
    select('textureQuality','Road texture detail',['1k','4k']);
    checkbox('shadows','Dynamic shadows');select('shadowSize','Shadow resolution',[512,1024,2048]);
    checkbox('reflections','River reflections');select('water','Water detail',['Low','Medium','High','Ultra','Cinematic']);
    select('detail','Object detail',['Low','Medium','High','Ultra','Cinematic']);
    range('vegetation','Vegetation density',.2,1,.05);range('viewDistance','View distance · metres',350,1200,50);
    checkbox('weather','Rain and splash effects');range('particles','Particle density',0,1,.1);
    checkbox('postProcessing','Filmic post-processing');checkbox('antialias','Post-process edge AA');
    checkbox('ambientOcclusion','Contact occlusion · advanced');checkbox('bloom','Bright-light bloom');
    checkbox('depthOfField','Cinematic depth of field');range('focusDistance','Focus distance · metres',2,150,1);
    select('cameraMode','Camera view',['Chase','Operator','Overview']);
    range('fov','Field of view',40,85,1);range('cameraShake','Camera motion',0,1,.05);
    select('frameLimit','Render frame limit',[30,60,90,120,0]);checkbox('performance','Performance instruments');
    const soundTitle=document.createElement('h3');soundTitle.textContent='Audio mix';panel.append(soundTitle);
    for(const channel of ['vehicle','environment','effects','music','interface']){
      const row=document.createElement('label'),span=document.createElement('span'),input=document.createElement('input');
      span.textContent=channel[0].toUpperCase()+channel.slice(1);input.type='range';input.min='0';input.max='1';input.step='.05';input.value=read('floodguard.display.mix-'+channel)??'1';input.setAttribute('aria-label',span.textContent+' volume');
      input.oninput=()=>{write('floodguard.display.mix-'+channel,input.value);mix(channel,Number(input.value));};input.onchange=e=>e.stopPropagation();row.append(span,input);panel.append(row);
    }
    this.status=document.createElement('p');this.status.className='graphics-capability';
    this.capabilityStatus=capabilities.software?'Software graphics detected · Auto chooses Low.':capabilities.hdr?'WebGL2 · HDR effects available':'WebGL2 · direct-render fallback active';
    this.status.textContent=this.capabilityStatus;panel.append(this.status);
    const done=document.createElement('button');done.type='button';done.textContent='Done';done.onclick=()=>this.toggle(false);panel.append(done);host.append(panel);
    panel.onchange=event=>{
      const input=event.target as HTMLInputElement|HTMLSelectElement,key=input.name as keyof GraphicsOptions;
      if(!this.controls.has(key))return;
      if(key==='preset'){
        const preset=input.value as GraphicsPreset;
        this.options=preset==='Custom'?{...this.options,preset}:qualityPreset(preset,capabilities);
      }else{
        const value=input instanceof HTMLInputElement&&input.type==='checkbox'?input.checked:typeof this.options[key]==='number'?Number(input.value):input.value;
        this.options=normalizeGraphics({...this.options,[key]:value,preset:key==='performance'?this.options.preset:'Custom'},this.options);
        if(['ambientOcclusion','bloom','depthOfField'].includes(key)&&value===true)this.options.postProcessing=true;
      }
      this.persist();this.refresh();change({...this.options});
    };
    panel.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape')this.toggle(false);};this.refresh();
  }
  private persist(){
    write('floodguard.graphics.v2',JSON.stringify(this.options));
    write('floodguard.display.preset',this.options.preset);write('floodguard.display.ratio',String(this.options.pixelRatio));
    write('floodguard.display.reflect',this.options.reflections?'on':'off');write('floodguard.display.shadows',this.options.shadows?'on':'off');write('floodguard.display.adaptive',this.options.adaptive?'on':'off');
  }
  private refresh(){for(const [key,control] of this.controls){if(control instanceof HTMLInputElement&&control.type==='checkbox')control.checked=Boolean(this.options[key]);else control.value=String(this.options[key]);const output=control.parentElement?.querySelector('output');if(output)output.value=String(this.options[key]);}}
  toggle(show=this.element.hidden){this.element.hidden=!show;if(show)this.controls.get('preset')?.focus();}
  setRuntimeQuality(tier:number,ratio:number){this.status.textContent=this.capabilityStatus+(tier>0?` · Adaptive quality active · ${ratio.toFixed(2)}× render scale`:'');}
  dispose(){this.element.remove();}
}

export function formatPerformance(m:RenderMeasurement){
  return `${m.fps.toFixed(1)} FPS · p95 ${m.p95FrameMs.toFixed(1)} ms\n${m.drawCalls} draws · ${(m.triangles/1000).toFixed(0)}k triangles\nCPU render ${m.renderCpuMs.toFixed(1)} ms${m.gpuMs===null?'':` · GPU ${m.gpuMs.toFixed(1)} ms`}\n${m.textures} textures · ${m.geometries} geometries · ${m.pixelRatio.toFixed(2)}×`;
}
