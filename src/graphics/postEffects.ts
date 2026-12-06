import * as T from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {GTAOPass} from 'three/addons/postprocessing/GTAOPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {BokehPass} from 'three/addons/postprocessing/BokehPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {FXAAPass} from 'three/addons/postprocessing/FXAAPass.js';
import type {GraphicsOptions} from './quality';

class HalfResolutionAO extends GTAOPass {
  override setSize(width:number,height:number){super.setSize(Math.max(1,Math.floor(width*.5)),Math.max(1,Math.floor(height*.5)));}
}

/** Lazy optional WebGL2 passes. Lighting remains linear until OutputPass. */
export class PostEffects {
  private composer:EffectComposer;
  private ao?:GTAOPass;
  private bloom?:UnrealBloomPass;
  private focus?:BokehPass;
  private fxaa:FXAAPass;
  private width=1;private height=1;private ratio=1;
  private disposed=false;
  constructor(renderer:T.WebGLRenderer,private scene:T.Scene,private camera:T.PerspectiveCamera,private options:GraphicsOptions){
    this.composer=new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene,camera));
    const grade=new ShaderPass({
      uniforms:{tDiffuse:{value:null}},
      vertexShader:'varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:`uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){vec4 src=texture2D(tDiffuse,vUv);vec3 c=max(src.rgb,vec3(0.));
      float lum=dot(c,vec3(.2126,.7152,.0722));
      c=mix(vec3(lum),c,.97);c*=mix(vec3(.98,1.005,1.018),vec3(1.025,1.01,.985),clamp(lum,0.,1.));
      float edge=dot(vUv-.5,vUv-.5);c*=1.-.12*edge;
      gl_FragColor=vec4(c,src.a);}`,
    });
    this.composer.addPass(grade);this.composer.addPass(new OutputPass());
    this.fxaa=new FXAAPass();this.composer.addPass(this.fxaa);this.configure(options);
  }
  configure(options:GraphicsOptions){
    if(this.disposed)return;
    this.options=options;
    // Disabled effects used to allocate and resize their full HDR/depth
    // buffers anyway. Keep only enabled passes, so adaptive reductions also
    // return their memory to the GPU instead of merely skipping a draw.
    if(!options.ambientOcclusion&&this.ao){this.removeAO();}
    if(!options.bloom&&this.bloom){this.removeBloom();}
    if(!options.depthOfField&&this.focus){this.composer.removePass(this.focus);this.focus.dispose();this.focus=undefined;}
    if(options.ambientOcclusion&&!this.ao){
      this.ao=new HalfResolutionAO(this.scene,this.camera,1,1);this.ao.blendIntensity=.45;
      this.ao.updateGtaoMaterial({radius:.7,thickness:.6,distanceFallOff:1.1,samples:8});
      this.ao.updatePdMaterial({radius:4,rings:2,samples:8});
      this.composer.insertPass(this.ao,1);
    }
    if(options.bloom&&!this.bloom){
      this.bloom=new UnrealBloomPass(new T.Vector2(1,1),.17,.42,1.35);
      this.composer.insertPass(this.bloom,1+Number(!!this.ao));
    }
    if(options.depthOfField&&!this.focus){
      this.focus=new BokehPass(this.scene,this.camera,{focus:options.focusDistance,aperture:.000035,maxblur:.003});
      this.composer.insertPass(this.focus,1+Number(!!this.ao)+Number(!!this.bloom));
    }
    if(this.focus)(this.focus.uniforms as Record<string,{value:unknown}>).focus.value=options.focusDistance;
    this.fxaa.enabled=options.antialias;
  }
  private removeAO(){
    if(!this.ao)return;this.composer.removePass(this.ao);this.ao.dispose();
    // These two owned materials are not released by GTAOPass in the pinned
    // Three.js version; keep their lifetime paired with the optional pass.
    this.ao.gtaoMaterial.dispose();this.ao.blendMaterial.dispose();this.ao=undefined;
  }
  private removeBloom(){
    if(!this.bloom)return;this.composer.removePass(this.bloom);this.bloom.dispose();
    this.bloom.materialHighPassFilter.dispose();this.bloom=undefined;
  }
  resize(width:number,height:number,ratio:number){
    const changedRatio=this.ratio!==ratio,changedSize=this.width!==width||this.height!==height;
    this.width=width;this.height=height;this.ratio=ratio;
    if(changedRatio)this.composer.setPixelRatio(ratio);
    if(changedSize)this.composer.setSize(width,height);
  }
  render(dt:number){this.composer.render(dt);}
  dispose(){
    if(this.disposed)return;this.disposed=true;this.removeAO();this.removeBloom();
    for(const pass of this.composer.passes)pass.dispose();this.focus=undefined;this.composer.dispose();
  }
}
