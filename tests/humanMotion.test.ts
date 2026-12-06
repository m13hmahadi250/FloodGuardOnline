import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceGait, type GaitState } from '../src/graphics/humanMotion';

test('distance-driven human gait keeps its cadence and blend across render rates',()=>{
  const run=(frames:number):GaitState=>{
    let gait:GaitState={phase:0,blend:0,run:0};
    for(let i=0;i<frames;i++)gait=advanceGait(gait,4.2,1/frames,4.2/frames);
    return gait;
  };
  const a=run(30),b=run(144);
  assert.ok(Math.abs(a.phase-b.phase)<1e-10,'the same travelled distance produces the same stride phase');
  assert.ok(Math.abs(a.blend-b.blend)<1e-10,'exponential acceleration blending is frame-rate independent');
  assert.ok(Math.abs(a.run-b.run)<1e-10,'walk/run crossfade has the same elapsed-time response');
});

test('human gait decelerates without resetting the current foot cycle',()=>{
  const moving:GaitState={phase:2.3,blend:1,run:.8};
  const stopping=advanceGait(moving,0,1/60);
  assert.equal(stopping.phase,moving.phase);
  assert.ok(stopping.blend>0&&stopping.blend<1);
  let idle=stopping;
  for(let i=0;i<120;i++)idle=advanceGait(idle,0,1/60);
  assert.ok(idle.blend<1e-8);
  assert.ok(idle.run<1e-6);
});

test('stalls and malformed motion samples cannot explode character animation',()=>{
  const initial:GaitState={phase:0,blend:0,run:0};
  const stalled=advanceGait(initial,100,8,100);
  assert.ok(stalled.phase<=1.2*2.4+1e-12);
  assert.ok(stalled.blend>=0&&stalled.blend<=1);
  assert.ok(stalled.run>=0&&stalled.run<=1);
  const invalid=advanceGait(initial,Number.NaN,Number.POSITIVE_INFINITY,Number.NaN);
  assert.deepEqual(invalid,initial);
});
