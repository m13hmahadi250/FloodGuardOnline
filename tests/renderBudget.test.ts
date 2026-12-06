import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ReflectionBudget } from '../src/graphics/reflectionBudget';
import { PostEffects } from '../src/graphics/postEffects';
import { qualityPreset } from '../src/graphics/quality';

test('fast driving and normal turning keep full-world mirror renders within their real-time budget',()=>{
  for(const hz of [30,60,120,144]){
    const budget=new ReflectionBudget(),eye=new T.Vector3(),rotation=new T.Quaternion();let draws=0;
    for(let i=0;i<hz*10;i++){
      const seconds=i/hz;eye.set(seconds*24,5,seconds*3);
      rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP,seconds*.4);
      if(budget.ready(seconds*1000,eye,rotation,20))draws++;
    }
    assert.ok(Math.abs(draws-200)<=1,`${hz} Hz: ${draws} reflections in ten seconds`);
  }
});

test('reflection budget refreshes camera cuts and never bursts catch-up renders after a stall',()=>{
  const budget=new ReflectionBudget(),eye=new T.Vector3(),rotation=new T.Quaternion();
  assert.equal(budget.ready(0,eye,rotation,20),true);
  assert.equal(budget.ready(1,eye,rotation,20),false);
  eye.x=8;assert.equal(budget.ready(2,eye,rotation,20),true);
  rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP,.7);
  assert.equal(budget.ready(3,eye,rotation,20),true);
  assert.equal(budget.ready(6000,eye,rotation,20),true);
  assert.equal(budget.ready(6001,eye,rotation,20),false);
  budget.reset();assert.equal(budget.ready(6002,eye,rotation,20),true);
});

test('disabled post effects allocate no optional pass and release their targets when switched off',()=>{
  // Three.js pass construction/resource lifetime can be verified without a
  // fake GPU benchmark. No render call is made through this renderer stub.
  const renderer={getPixelRatio:()=>1,getSize:(size:T.Vector2)=>size.set(640,360)} as unknown as T.WebGLRenderer;
  const options={...qualityPreset('High'),ambientOcclusion:false,bloom:false,depthOfField:false};
  const effects=new PostEffects(renderer,new T.Scene(),new T.PerspectiveCamera(),options);
  const passes=()=>Reflect.get(effects,'composer').passes as {dispose:()=>void}[];
  assert.equal(passes().some(p=>p instanceof GTAOPass||p instanceof UnrealBloomPass||p instanceof BokehPass),false);
  effects.configure({...options,ambientOcclusion:true,bloom:true,depthOfField:true});
  const ao=passes().find(p=>p instanceof GTAOPass) as GTAOPass;
  const bloom=passes().find(p=>p instanceof UnrealBloomPass) as UnrealBloomPass;
  const focus=passes().find(p=>p instanceof BokehPass) as BokehPass;
  assert.ok(ao&&bloom&&focus);
  const freed={ao:0,bloom:0,focus:0};
  ao.gtaoRenderTarget.addEventListener('dispose',()=>freed.ao++);
  bloom.renderTargetBright.addEventListener('dispose',()=>freed.bloom++);
  Reflect.get(focus,'_renderTargetDepth').addEventListener('dispose',()=>freed.focus++);
  effects.configure(options);
  assert.equal(passes().some(p=>p instanceof GTAOPass||p instanceof UnrealBloomPass||p instanceof BokehPass),false);
  assert.deepEqual(freed,{ao:1,bloom:1,focus:1});
  effects.configure(options);effects.dispose();effects.dispose();
  assert.deepEqual(freed,{ao:1,bloom:1,focus:1},'removed resources are released exactly once');
});
