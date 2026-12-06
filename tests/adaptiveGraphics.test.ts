import test from 'node:test';
import assert from 'node:assert/strict';
import {FramePacer} from '../src/graphics/presentationRenderer';
import {AdaptiveGraphicsBudget,adaptiveGraphics,qualityPreset} from '../src/graphics/quality';

test('frame pacing retains a 60 FPS average on 120 and 144 Hz displays without losing elapsed time',()=>{
  for(const hz of [60,120,144]){
    const pacer=new FramePacer();let accepted=0,last=0,elapsed=0;
    for(let i=0;i<hz*10;i++){
      const now=i*1000/hz;
      if(pacer.ready(now,60)){accepted++;elapsed+=now-last;last=now;}
    }
    assert.ok(Math.abs(accepted-600)<=1,`${hz} Hz: ${accepted} frames`);
    assert.equal(elapsed,last,'the simulation accumulates time across skipped callbacks');
  }
});

test('pacing handles low/unlimited caps, hitches, reset and runtime cap changes',()=>{
  const pacer=new FramePacer();let accepted=0;
  for(let i=0;i<120;i++)if(pacer.ready(i*1000/120,30))accepted++;
  assert.equal(accepted,30);
  assert.equal(pacer.ready(5000,30),true);
  assert.equal(pacer.ready(5001,30),false,'a hitch does not schedule catch-up draws');
  assert.equal(pacer.ready(5001,60),true,'a new cap takes effect immediately');
  assert.equal(pacer.ready(5002,0),true);assert.equal(pacer.ready(5003,0),true);
  assert.equal(pacer.ready(NaN,60),false);
  pacer.reset();assert.equal(pacer.ready(5003,30),true);
});

test('adaptive quality responds to sustained load and restores only after sustained headroom',()=>{
  const options=qualityPreset('Ultra'),budget=new AdaptiveGraphicsBudget();
  for(let i=0;i<125;i++)budget.sample(options,40,28,32);
  assert.equal(budget.tier,1);
  for(let i=0;i<170;i++)budget.sample(options,40,28,32);
  assert.equal(budget.tier,4,'runtime reductions stop at their bounded lowest budget');
  for(let i=0;i<240;i++)budget.sample(options,1000/60,4,5);
  assert.equal(budget.tier,4,'four seconds of headroom cannot cause quality oscillation');
  for(let i=0;i<500;i++)budget.sample(options,1000/60,4,5);
  assert.ok(budget.tier<4&&budget.tier>0,'recovery returns one tier at a time');
  for(let i=0;i<2400;i++)budget.sample(options,1000/60,4,5);
  assert.equal(budget.tier,0);
});

test('adaptive measurements honor a 30 FPS cap and ignore pauses, invalid samples and short stalls',()=>{
  const options=qualityPreset('Low'),budget=new AdaptiveGraphicsBudget();
  for(let i=0;i<480;i++)budget.sample(options,1000/30,9,null);
  assert.equal(budget.tier,0,'an intentional cap is not classified as bad performance');
  budget.sample(options,300,20,null);
  for(let i=0;i<120;i++)budget.sample(options,1000/30,9,null);
  assert.equal(budget.tier,0,'one missed frame is not sustained load');
  budget.sample(options,60000,1,null);budget.sample(options,NaN,1,null);
  for(let i=0;i<50;i++)budget.sample(options,40,40,null);
  assert.equal(budget.tier,0,'resume warmup excludes the suspended interval');
  options.adaptive=false;
  for(let i=0;i<600;i++)budget.sample(options,100,100,100);
  assert.equal(budget.tier,0);
});

test('persistent multi-second frames lower quality while one isolated stall does not',()=>{
  const options=qualityPreset('Ultra'),budget=new AdaptiveGraphicsBudget();
  for(let i=0;i<600;i++)budget.sample(options,1000/60,4,5);
  budget.sample(options,5000,4800,4900);
  for(let i=0;i<600;i++)budget.sample(options,1000/60,4,5);
  assert.equal(budget.tier,0,'one isolated long stall is excluded');
  for(let i=0;i<20;i++)budget.sample(options,1200,1100,1150);
  assert.equal(budget.tier,4,'repeated actual slow frames must not keep resetting warmup');
  budget.reset();
  for(let i=0;i<20;i++){
    budget.sample(options,1200,1100,null);
    budget.sample(options,1000/60,4,null);
  }
  assert.equal(budget.tier,4,'an occasional quick callback does not mask sustained long frames');
});

test('adaptive effects remain presentation-only and the requested graphics settings restore exactly',()=>{
  const options={...qualityPreset('Cinematic'),adaptive:true,depthOfField:true},before=structuredClone(options);
  const reduced=adaptiveGraphics(options,4);
  assert.deepEqual(options,before);
  assert.equal(reduced.reflections,false);assert.equal(reduced.ambientOcclusion,false);
  assert.equal(reduced.depthOfField,false);assert.equal(reduced.postProcessing,false);
  assert.equal(reduced.detail,'Medium');assert.equal(reduced.water,'Medium');
  assert.equal(reduced.cameraMode,options.cameraMode);assert.equal(reduced.frameLimit,options.frameLimit);
  assert.equal(reduced.weather,options.weather,'authoritative weather remains outside quality adaptation');
  assert.deepEqual(adaptiveGraphics(options,0),options);
  assert.deepEqual(adaptiveGraphics({...options,adaptive:false},4),{...options,adaptive:false});
  assert.equal(adaptiveGraphics({...options,pixelRatio:.5},4).pixelRatio,.5);
  assert.deepEqual(adaptiveGraphics(options,NaN),options);
  assert.deepEqual(Object.keys(reduced).sort(),Object.keys(options).sort());
});

test('isolated network/asset hitches do not progressively blur otherwise healthy frames',()=>{
  const options=qualityPreset('High'),budget=new AdaptiveGraphicsBudget();
  for(let second=0;second<40;second++){
    // A burst stalls one callback, but the renderer itself remains cheap.
    for(let i=0;i<35;i++)budget.sample(options,1000/60,5,null);
    budget.sample(options,400,300,null);
  }
  assert.equal(budget.tier,0,'an expensive isolated callback is not sustained graphics overload');
  for(let i=0;i<400;i++)budget.sample(options,40,27,null);
  assert.equal(budget.tier,4,'sustained slow rendering still lowers the bounded graphics budget');
});

test('adaptation removes costly extra passes before resolution and preserves a readable automatic floor',()=>{
  const options={...qualityPreset('Ultra'),depthOfField:true};
  const first=adaptiveGraphics(options,1),second=adaptiveGraphics(options,2);
  assert.equal(first.pixelRatio,options.pixelRatio);
  assert.equal(first.detail,options.detail);assert.equal(first.water,options.water);
  assert.equal(first.ambientOcclusion,false);assert.equal(first.depthOfField,false);assert.equal(first.bloom,false);
  assert.equal(second.reflections,false);
  assert.equal(second.textureQuality,options.textureQuality);
  assert.equal(adaptiveGraphics(qualityPreset('Low'),4).pixelRatio,.75);
  assert.equal(adaptiveGraphics({...options,pixelRatio:.5},4).pixelRatio,.5,'explicit manual scale is respected');
});

test('resolution adaptation lowers the actual display scale rather than an unused HiDPI preset ceiling',()=>{
  const high=qualityPreset('High');
  assert.equal(high.pixelRatio,1.35);
  assert.deepEqual(adaptiveGraphics(high,0,1),high,'saved settings stay unchanged');
  assert.equal(adaptiveGraphics(high,1,1).pixelRatio,1,'first tier keeps native detail');
  assert.equal(adaptiveGraphics(high,2,1).pixelRatio,.95);
  assert.equal(adaptiveGraphics(high,4,1).pixelRatio,.75);
  assert.equal(adaptiveGraphics(high,4,2).pixelRatio,1.0125000000000002);
  assert.deepEqual(adaptiveGraphics(high,4,NaN),adaptiveGraphics(high,4));
});
