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
  private ao:GTAOPass;
  private bloom:UnrealBloomPass;
  private focus:BokehPass;
  private fxaa:FXAAPass;
  private width=1;private height=1;private ratio=1;
  private disposed=false;
  constructor(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.PerspectiveCamera,private options:GraphicsOptions){
    this.composer=new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene,camera));
    this.ao=new HalfResolutionAO(scene,camera,1,1);this.ao.blendIntensity=.45;
    this.ao.updateGtaoMaterial({radius:.7,thickness:.6,distanceFallOff:1.1,samples:8});
    this.ao.updatePdMaterial({radius:4,rings:2,samples:8});
    this.composer.addPass(this.ao);
    this.bloom=new UnrealBloomPass(new T.Vector2(1,1),.17,.42,1.35);
    this.composer.addPass(this.bloom);
    this.focus=new BokehPass(scene,camera,{focus:15,aperture:.000035,maxblur:.003});
    this.composer.addPass(this.focus);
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
    this.options=options;this.ao.enabled=options.ambientOcclusion;
    this.bloom.enabled=options.bloom;this.focus.enabled=options.depthOfField;
    (this.focus.uniforms as Record<string,{value:unknown}>).focus.value=options.focusDistance;
    this.fxaa.enabled=options.antialias;
  }
  resize(width:number,height:number,ratio:number){
    const changedRatio=this.ratio!==ratio,changedSize=this.width!==width||this.height!==height;
    this.width=width;this.height=height;this.ratio=ratio;
    if(changedRatio)this.composer.setPixelRatio(ratio);
    if(changedSize)this.composer.setSize(width,height);
  }
  render(dt:number){this.composer.render(dt);}
  dispose(){if(this.disposed)return;this.disposed=true;for(const pass of this.composer.passes)pass.dispose();this.bloom.materialHighPassFilter.dispose();this.ao.gtaoMaterial.dispose();this.ao.blendMaterial.dispose();this.composer.dispose();}
}
