import test from "node:test";
import assert from "node:assert/strict";
import {
  SnapshotBuffer,
  interpolatePose,
} from "../src/network/networkInterpolation";
import { ExpeditionMultiplayer } from "../src/network/expeditionMultiplayer";
import { ExpeditionSimulation } from "../shared/expeditionSimulation";
import {
  ZERO_INPUT,
  type WorldSnapshot,
  type GameInput,
} from "../shared/gameTypes";
import type { MultiplayerClient } from "../src/network/multiplayerClient";
import { setTimeout as delay } from "node:timers/promises";

test("remote interpolation crosses the angle seam by the short path", () => {
  const a = { x: 0, y: 0, z: 0, heading: Math.PI - 0.02 },
    b = { x: 10, y: 2, z: -6, heading: -Math.PI + 0.02 };
  const halfway = interpolatePose(a, b, 0.5);
  assert.equal(halfway.x, 5);
  assert.equal(halfway.y, 1);
  assert.equal(halfway.z, -3);
  assert.ok(Math.abs(halfway.heading - Math.PI) < 1e-10);
  const teleport = interpolatePose(a, { ...b, x: 100 }, 0.1);
  assert.equal(teleport.x, 100);
});

test("snapshot buffer brackets delayed packets, bounds memory and reports a stale stream", () => {
  const buffer = new SnapshotBuffer<number>(100, 4);
  buffer.push(1, 100);
  buffer.push(2, 150);
  buffer.push(3, 200);
  assert.deepEqual(buffer.sample(275), {
    a: 2,
    b: 3,
    alpha: 0.5,
    stale: false,
  });
  buffer.push(4, 210);
  buffer.push(5, 209);
  buffer.push(6, 250);
  const value = buffer.sample(900)!;
  assert.equal(value.b, 6);
  assert.equal(value.alpha, 1);
  assert.equal(value.stale, true);
  buffer.clear();
  assert.equal(buffer.sample(1000), undefined);
});

test("local input predicts motion immediately while authority retains all mission facts", () => {
  const simulation = new ExpeditionSimulation(1);
  simulation.addPlayer("local");
  simulation.addPlayer("teammate");
  let world: WorldSnapshot = structuredClone(simulation.getSnapshot());
  const listeners = new Set<() => void>(),
    sent: any[] = [];
  const mock = {
    get world() {
      return world;
    },
    sessionId: "local",
    connected: true,
    onChange(callback: () => void) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    sendInput(input: unknown) {
      sent.push(input);
    },
  };
  const originalDocument = (globalThis as any).document;
  (globalThis as any).document = { hidden: false };
  try {
    const bridge = new ExpeditionMultiplayer(
      mock as unknown as MultiplayerClient,
    );
    const start = world.vehicles.truck.z,
      facts = structuredClone(world.S);
    const now = performance.now();
    for (let i = 0; i < 12; i++)
      bridge.update(1 / 60, now + (i * 1000) / 60, {
        ...ZERO_INPUT,
        throttle: 1,
      });
    assert.ok(
      bridge.view!.vehicles.truck.z < start - 0.01,
      "owned truck responds before the first returned server packet",
    );
    assert.equal(
      world.vehicles.truck.z,
      start,
      "authoritative snapshot is immutable",
    );
    assert.deepEqual(world.S, facts);
    assert.equal(bridge.view!.stage, 0);
    assert.ok(
      sent.length >= 4 && sent.length <= 7,
      "input traffic is bounded near30Hz",
    );
    const lastSequence = sent.at(-1).seq;
    world = structuredClone(world);
    world.elapsed = 0.2;
    world.revision++;
    world.players.local.ack = lastSequence;
    world.vehicles.truck.z = start - 50;
    for (const listener of listeners) listener();
    bridge.update(1 / 60, performance.now(), ZERO_INPUT);
    assert.ok(
      Math.abs(bridge.view!.vehicles.truck.z - (start - 50)) < 0.1,
      "large authoritative corrections snap instead of replaying an old path",
    );
    bridge.dispose();
    assert.equal(listeners.size, 0);
  } finally {
    (globalThis as any).document = originalDocument;
  }
});

test("smoothed foot motion preserves current animation and authoritative interaction progress", () => {
  const simulation = new ExpeditionSimulation(1);
  simulation.addPlayer("local");
  simulation.addPlayer("teammate");
  simulation.action("local", { type: "exit" });
  let world = structuredClone(simulation.world);
  const listeners = new Set<() => void>();
  const mock = {
    get world() {
      return world;
    },
    sessionId: "local",
    connected: true,
    onChange(callback: () => void) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    sendInput() {},
  };
  const originalDocument = (globalThis as any).document;
  (globalThis as any).document = { hidden: false };
  try {
    const bridge = new ExpeditionMultiplayer(
        mock as unknown as MultiplayerClient,
      ),
      now = performance.now();
    bridge.update(1 / 60, now, ZERO_INPUT);
    bridge.update(1 / 60, now + 17, { ...ZERO_INPUT, throttle: 1 });
    // A newly sampled control applies from its timestamp, never retroactively
    // across the previous render interval (which may have been a long stall).
    bridge.update(1 / 60, now + 34, { ...ZERO_INPUT, throttle: 1 });
    assert.equal(bridge.view!.players.local.animation, "walk");
    world = structuredClone(world);
    world.elapsed = 0.2;
    world.revision++;
    world.players.local.hold = 0.6;
    world.players.local.interaction = "enter:truck";
    for (const callback of listeners) callback();
    bridge.update(1 / 60, now + 51, ZERO_INPUT);
    bridge.update(1 / 60, now + 68, ZERO_INPUT);
    assert.equal(bridge.view!.players.local.animation, "idle");
    assert.equal(bridge.view!.players.local.hold, 0.6);
    assert.equal(bridge.view!.players.local.interaction, "enter:truck");
    bridge.dispose();
  } finally {
    (globalThis as any).document = originalDocument;
  }
});

test("held controls and releases are transmitted between slow rendering frames", async () => {
  const simulation = new ExpeditionSimulation(1);
  simulation.addPlayer("local");
  simulation.addPlayer("teammate");
  const sent: GameInput[] = [],
    world = structuredClone(simulation.world);
  let interact = true;
  const mock = {
    world,
    sessionId: "local",
    connected: true,
    onChange() {
      return () => {};
    },
    sendInput(input: GameInput) {
      sent.push({ ...input });
    },
  };
  const originalDocument = (globalThis as any).document;
  (globalThis as any).document = { hidden: false };
  const bridge = new ExpeditionMultiplayer(
    mock as unknown as MultiplayerClient,
    () => ({ ...ZERO_INPUT, interact }),
  );
  try {
    // Deliberately make no render/update calls while holding and releasing E.
    await delay(280);
    assert.ok(
      sent.length >= 5 && sent.length <= 10,
      "input refresh is independent of requestAnimationFrame",
    );
    assert.ok(sent.every((i) => i.interact));
    interact = false;
    await delay(80);
    assert.equal(
      sent.at(-1)!.interact,
      false,
      "release is read from live controls without a rendered frame",
    );
    (globalThis as any).document.hidden = true;
    const before = sent.length;
    await delay(80);
    assert.equal(sent.length, before, "hidden tabs do not continue driving");
  } finally {
    bridge.dispose();
    (globalThis as any).document = originalDocument;
  }
});


test('adaptive snapshot timing absorbs jitter without moving the presentation cursor backwards', () => {
  const buffer = new SnapshotBuffer<number>(100, 12, { adaptive: true, expectedIntervalMs: 50 });
  let arrival = 0, previous = -Infinity;
  for (let i = 0; i < 60; i++) {
    arrival += i % 2 ? 20 : 80;
    buffer.push(i * 50, arrival, i * 50);
    const sample = buffer.sample(arrival)!;
    const value = sample.a + (sample.b - sample.a) * sample.alpha;
    assert.ok(value >= previous, 'changing interpolation delay must never rewind motion');
    previous = value;
  }
  const jitterDelay = buffer.delayMs;
  assert.ok(jitterDelay > 120 && jitterDelay <= 240);
  assert.ok(buffer.statistics.jitterMs > 20);
  assert.ok(buffer.statistics.bufferedFrames <= 12);
  for (let i = 60; i < 180; i++) {
    arrival += 50; buffer.push(i * 50, arrival, i * 50); buffer.sample(arrival);
  }
  assert.ok(buffer.delayMs < jitterDelay && buffer.delayMs >= 70, 'healthy updates gradually restore responsiveness');
  assert.equal(buffer.sample(arrival + 1000)!.stale, true);
  buffer.clear();assert.equal(buffer.delayMs,100);assert.equal(buffer.statistics.jitterMs,0);
});

test('interpolation applies current connection, ownership and cargo facts immediately', () => {
  const simulation = new ExpeditionSimulation(1);simulation.addPlayer('local');simulation.addPlayer('teammate');
  let world = structuredClone(simulation.world);
  const listeners = new Set<() => void>();
  const mock = { get world(){return world;},sessionId:'local',connected:true,
    onChange(fn:()=>void){listeners.add(fn);return()=>listeners.delete(fn);},sendInput(){} };
  const documentBefore = (globalThis as any).document;(globalThis as any).document={hidden:false};
  const bridge = new ExpeditionMultiplayer(mock as unknown as MultiplayerClient);
  try {
    bridge.update(1/60,performance.now(),ZERO_INPUT);
    world=structuredClone(world);world.elapsed+=.05;world.revision++;
    world.players.teammate.connected=false;world.vehicles.ferry.active=false;world.vehicles.ferry.owner='new-owner';
    const item = Object.values(world.items).find(item=>item.id!=='boat')!;item.loc='gone';item.parentId='';
    for(const fn of listeners)fn();
    const view=bridge.update(1/60,performance.now()+16,ZERO_INPUT)!;
    assert.equal(view.players.teammate.connected,false);assert.equal(view.vehicles.ferry.active,false);
    assert.equal(view.vehicles.ferry.owner,'new-owner');assert.equal(view.items[item.id].loc,'gone');
    assert.deepEqual(view.S,world.S);
  } finally {bridge.dispose();(globalThis as any).document=documentBefore;}
});

test('reconciliation bounds input replay under a long acknowledgement stall', () => {
  const simulation=new ExpeditionSimulation(1);simulation.addPlayer('local');simulation.addPlayer('teammate');
  let world=structuredClone(simulation.world);const listeners=new Set<()=>void>();
  const mock={get world(){return world;},sessionId:'local',connected:true,onChange(fn:()=>void){listeners.add(fn);return()=>listeners.delete(fn);},sendInput(){}};
  const documentBefore=(globalThis as any).document;(globalThis as any).document={hidden:false};
  const bridge=new ExpeditionMultiplayer(mock as unknown as MultiplayerClient);
  try {
    const now=performance.now();for(let i=0;i<50;i++)bridge.update(.04,now+i*40,{...ZERO_INPUT,throttle:1});
    world=structuredClone(world);world.elapsed=.05;world.revision++;for(const fn of listeners)fn();
    assert.ok(bridge.diagnostics.replaySeconds<=.500001);assert.ok(bridge.diagnostics.unacknowledgedInputs<=90);
    const view=bridge.update(.016,performance.now(),ZERO_INPUT)!;
    assert.ok(Number.isFinite(view.vehicles.truck.z));assert.deepEqual(view.S,world.S);
  } finally {bridge.dispose();(globalThis as any).document=documentBefore;}
});


test('a sustained latency increase refills adaptive history without rewinding or unbounded delay', () => {
  const buffer=new SnapshotBuffer<number>(100,40,{adaptive:true});let previous=-Infinity;
  for(let i=0;i<120;i++){
    const arrival=i*50+(i<30?25:180);buffer.push(i*50,arrival,i*50);
    const sampled=buffer.sample(arrival)!;const value=sampled.a+(sampled.b-sampled.a)*sampled.alpha;
    assert.ok(value>=previous);previous=value;assert.equal(sampled.stale,false);
    assert.ok(buffer.delayMs>=70&&buffer.delayMs<=240);
    if(i===40)assert.ok(buffer.delayMs>150,'arrival delay shift must increase the presentation budget');
  }
  assert.ok(buffer.statistics.bufferedFrames>=2);
});
