import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Client, type Room } from "@colyseus/sdk";
import { ExpeditionSimulation } from "../shared/expeditionSimulation";
import { stepVehicle, seatPosition } from "../shared/vehiclePhysics";
import {
  vehicleLoad,
  loadFromLegacy,
  sampleGroundSurface,
  truckResponse,
  marineResponse,
  environmentCurrent,
  stepHeliInEnvironment,
  stepSling,
} from "../shared/vehicleDynamics";
import {
  environmentForMission,
  sampleEnvironment,
  sampleWave,
} from "../src/world/environment";
import { newHeli, HELI } from "../src/heliSim";
import {
  ZERO_INPUT,
  type GameInput,
  type WorldSnapshot,
} from "../shared/gameTypes";
import { roadX, worldPoint } from "../shared/expeditionMap";
import { ExpeditionMultiplayer } from "../src/network/expeditionMultiplayer";
import type { MultiplayerClient } from "../src/network/multiplayerClient";
import { startServer } from "../server/index";
import {
  PLAYER_COLORS,
  PROTOCOL_VERSION,
  ROOM_TYPE,
} from "../shared/networkTypes";

const h = 1 / 120;
const dryConfig = {
  ...environmentForMission(1),
  rainScale: 0,
  windScale: 0,
  initialWetness: 0,
};
function truckFixture(payloadTonnes = 0, wet = false) {
  const simulation = new ExpeditionSimulation(2),
    w = simulation.world;
  simulation.addPlayer("driver");
  w.environment = wet
    ? { ...environmentForMission(6), windScale: 0, initialWetness: 1 }
    : { ...dryConfig };
  w.traffic = [];
  const cargo = {
    ...w.items.boat,
    id: "test-load",
    kind: "kit",
    mass: payloadTonnes,
  };
  w.items = payloadTonnes ? { [cargo.id]: cargo } : {};
  const truck = w.vehicles.truck;
  Object.assign(truck, {
    x: roadX(2, 1000),
    z: 1000,
    heading: 0,
    speed: 0,
    lat: 0,
  });
  return w;
}
function integrate(
  w: WorldSnapshot,
  kind: string,
  seconds: number,
  controls: Partial<GameInput>,
) {
  const input = { ...ZERO_INPUT, ...controls, seq: 1 },
    v = w.vehicles[kind];
  for (let i = 0; i < Math.round(seconds / h); i++) {
    w.elapsed += h;
    stepVehicle(v, input, h, w);
  }
  return v;
}

test("mission weather is reproducible after serialization and independent of wall-clock/render quality", () => {
  for (let mission = 1; mission <= 6; mission++) {
    const config = environmentForMission(mission),
      copy = JSON.parse(JSON.stringify(config));
    for (const time of [0, 71.25, 520, 1600]) {
      const a = sampleEnvironment(config, time, 280, -360),
        b = sampleEnvironment(copy, time, 280, -360);
      assert.deepEqual(a, b);
      for (const key of [
        "rain",
        "wetness",
        "daylight",
        "cloud",
        "lightning",
      ] as const)
        assert.ok(a[key] >= 0 && a[key] <= 1, `${key} remains bounded`);
      assert.ok(a.visibility >= 220);
      assert.ok(
        Math.abs(sampleWave(a, time, 280, -360)) <= a.waveHeight + 1e-12,
      );
    }
  }
  const first = environmentForMission(6, 100),
    second = environmentForMission(6, 200);
  assert.notEqual(
    sampleEnvironment(first, 130).windX,
    sampleEnvironment(second, 130).windX,
  );
});

test("surface moisture evolves gradually and mission-time lighting can be held fixed", () => {
  const wet = {
    ...environmentForMission(6),
    initialWetness: 0.1,
    dayLengthSeconds: 0,
  };
  const first = sampleEnvironment(wet, 0, 280, -350),
    next = sampleEnvironment(wet, 1, 280, -350),
    later = sampleEnvironment(wet, 240, 280, -350);
  assert.ok(
    next.wetness > first.wetness && next.wetness - first.wetness < 0.02,
  );
  assert.ok(later.wetness > first.wetness + 0.3);
  assert.equal(later.hour, first.hour);
  const dry = { ...dryConfig, initialWetness: 0.9 };
  assert.ok(
    sampleEnvironment(dry, 240).wetness < sampleEnvironment(dry, 0).wetness,
  );
});

test("surveyed wet mud has lower traction and greater resistance than the same dry road", () => {
  const dry = sampleEnvironment(dryConfig, 0),
    wet = sampleEnvironment(
      { ...environmentForMission(6), initialWetness: 1 },
      0,
    );
  const dryRoad = sampleGroundSurface(2, 0, roadX(2, 900), 900, 0, dry),
    wetRoad = sampleGroundSurface(2, 0, roadX(2, 900), 900, 0, wet),
    mud = sampleGroundSurface(2, 0, roadX(2, 378), 378, 0, wet);
  assert.equal(dryRoad.kind, "asphalt");
  assert.ok(wetRoad.grip < dryRoad.grip);
  assert.ok(mud.grip < wetRoad.grip);
  assert.ok(mud.rollingResistance > wetRoad.rollingResistance);
  assert.ok(mud.waterDepth > 0);
  assert.ok(
    truckResponse(1800, mud, 12, 1).slip >
      truckResponse(1800, dryRoad, 12, 1).slip,
  );
});

test("loaded trucks accelerate less and wet loaded trucks require more stopping distance", () => {
  const empty = truckFixture(),
    loaded = truckFixture(3);
  const emptyMotion = integrate(empty, "truck", 2, { throttle: 1 }),
    loadedMotion = integrate(loaded, "truck", 2, { throttle: 1 });
  assert.ok(emptyMotion.speed > loadedMotion.speed * 1.25);
  assert.ok(loadedMotion.dynamics.massKg > emptyMotion.dynamics.massKg + 2900);
  const stop = (payload: number, wet: boolean) => {
    const w = truckFixture(payload, wet),
      v = w.vehicles.truck;
    v.speed = 12;
    const start = v.z;
    integrate(w, "truck", 4, { brake: true });
    assert.ok(Math.abs(v.speed) < 0.01);
    return start - v.z;
  };
  const dryEmpty = stop(0, false),
    dryLoaded = stop(3, false),
    wetLoaded = stop(3, true);
  assert.ok(dryLoaded > dryEmpty * 1.15);
  assert.ok(wetLoaded > dryLoaded * 1.12);
});

test("ferry payload counts transported truck, its cargo and crew once", () => {
  const s = new ExpeditionSimulation(2),
    w = s.world;
  s.addPlayer("driver");
  s.addPlayer("passenger");
  w.vehicles.truck.parentId = "ferry";
  const truck = vehicleLoad(w.vehicles.truck, w),
    ferry = vehicleLoad(w.vehicles.ferry, w);
  assert.equal(truck.payloadKg, 1400 + 2 * 80);
  assert.equal(ferry.payloadKg, truck.massKg);
  assert.equal(ferry.people, 0);
  const legacy = loadFromLegacy("truck", 1.4, 2);
  assert.deepEqual(
    legacy,
    truck,
    "single-player adapter and shared actor load agree",
  );
});

test("boat cargo and crew increase draft and inertia; the heavy ferry responds more slowly", () => {
  const make = (cargo: number) => {
    const s = new ExpeditionSimulation(2),
      w = s.world;
    s.addPlayer("driver");
    const c = {
      ...w.items.boat,
      id: "test-crate",
      kind: "food",
      loc: "boat" as const,
      parentId: "boat",
      mass: cargo,
    };
    w.items = cargo ? { [c.id]: c } : {};
    w.environment = { ...dryConfig };
    w.stage = 5;
    Object.assign(w.vehicles.boat, {
      active: true,
      parentId: "",
      owner: "driver",
      x: 87,
      y: 0,
      z: -175,
      heading: 0,
    });
    s.players.driver.vehicleId = "boat";
    return w;
  };
  const empty = make(0),
    loaded = make(1.2);
  const a = integrate(empty, "boat", 2, { throttle: 1 }),
    b = integrate(loaded, "boat", 2, { throttle: 1 });
  assert.ok(a.speed > b.speed * 1.15);
  assert.ok(b.dynamics.draft > a.dynamics.draft + 0.07);
  const ferry = marineResponse("ferry", loadFromLegacy("ferry", 0, 2, 6500));
  const lightFerry = marineResponse("ferry", loadFromLegacy("ferry", 0, 2));
  assert.ok(ferry.accelerationScale < lightFerry.accelerationScale);
  assert.ok(ferry.turnScale < lightFerry.turnScale);
  assert.ok(ferry.draft > lightFerry.draft);
});

test("weather-adjusted current uses the shared survey and sheltered docks remain calmer", () => {
  const config = environmentForMission(6),
    calm = sampleEnvironment(
      { ...config, windScale: 0, currentScale: 0 },
      100,
      280,
      -500,
    );
  assert.deepEqual(environmentCurrent(calm, 280, -500, { x: 0, z: 0 }), {
    x: 0,
    z: 0,
  });
  const storm = sampleEnvironment(config, 100, 280, -500);
  assert.ok(
    Math.hypot(
      ...Object.values(environmentCurrent(storm, 280, -500, { x: 0, z: 0 })),
    ) > 0.2,
  );
  const dock = sampleEnvironment(config, 100, 87, -108);
  assert.ok(dock.waveHeight < storm.waveHeight);
});

test("existing assisted helicopter model retains lift while payload reduces climb/control response", () => {
  const run = (payload: number, storm = false) => {
    const s = newHeli(350, 35, -450),
      config = storm ? environmentForMission(6) : dryConfig;
    s.rpm = 1;
    s.engine = true;
    s.onGround = false;
    for (let i = 0; i < 600; i++) {
      const time = i * h;
      stepHeliInEnvironment(
        s,
        { fwd: 0.5, yaw: 0, climb: 1 },
        h,
        0,
        time,
        sampleEnvironment(config, time, s.x, s.z),
        payload,
      );
    }
    return s;
  };
  const empty = run(80),
    full = run(400),
    storm = run(80, true);
  assert.ok(empty.y > full.y + 0.8);
  assert.ok(Math.hypot(empty.vx, empty.vz) > Math.hypot(full.vx, full.vz));
  assert.ok(Math.abs(storm.x - empty.x) > 0.1);
  for (const s of [empty, full, storm]) {
    assert.ok(
      Object.values(s).every(
        (v) => typeof v !== "number" || Number.isFinite(v),
      ),
    );
    assert.ok(Math.hypot(s.vx, s.vz) <= HELI.maxSpeed + 1e-9);
    assert.ok(s.y <= HELI.ceiling);
  }
  const hover = newHeli(350, 35, -450);
  hover.rpm = 1;
  hover.engine = true;
  hover.onGround = false;
  for (let i = 0; i < 120; i++)
    stepHeliInEnvironment(
      hover,
      { fwd: 0, yaw: 0, climb: 0 },
      h,
      0,
      i * h,
      sampleEnvironment(dryConfig, i * h, hover.x, hover.z),
      400,
    );
  assert.ok(
    Math.hypot(hover.vx, hover.vz) < 1e-10,
    "zero authoritative wind does not retain baseline rotor-model gusts",
  );
});

test("crane pendulum dissipates unforced energy and remains bounded through hoist/trolley changes", () => {
  let state = { offset: 0.6, velocity: 0 };
  const energy = (s: typeof state) =>
    0.5 * s.velocity * s.velocity + 9.81 * 4 * (1 - Math.cos(s.offset / 4));
  const initial = energy(state);
  for (let i = 0; i < 1200; i++) state = stepSling(state, h, 4, 0, 0, 0, 1400);
  assert.ok(energy(state) < initial * 0.01);
  for (let i = 0; i < 3000; i++) {
    state = stepSling(
      state,
      h,
      3 + 1.1 * Math.sin(i * 0.008),
      Math.sin(i * 0.02),
      5 * Math.sin(i * 0.01),
      8,
      350,
    );
    assert.ok(Number.isFinite(state.velocity) && Number.isFinite(state.offset));
    assert.ok(Math.abs(state.offset) <= 1.1);
    assert.ok(Math.abs(state.velocity) < 10);
  }
});

test("same environment and input sequence produce identical authoritative motion and trim", () => {
  const a = truckFixture(1.8, true),
    b = structuredClone(a);
  for (let i = 0; i < 480; i++) {
    const input = {
      ...ZERO_INPUT,
      seq: i + 1,
      throttle: i < 300 ? 0.7 : 0,
      brake: i >= 300,
      turn: i > 120 && i < 200 ? 0.12 : 0,
    };
    a.elapsed += h;
    b.elapsed += h;
    stepVehicle(a.vehicles.truck, input, h, a);
    stepVehicle(b.vehicles.truck, input, h, b);
  }
  assert.deepEqual(a.vehicles.truck, b.vehicles.truck);
  assert.ok(a.vehicles.truck.dynamics.rpm >= 700);
  assert.ok(Math.abs(a.vehicles.truck.dynamics.roll) <= 0.14);
});

test("prediction advances environmental time without changing the received authoritative snapshot", () => {
  const s = new ExpeditionSimulation(6);
  s.addPlayer("local");
  s.addPlayer("crew");
  const world = structuredClone(s.world),
    baseline = structuredClone(world),
    expected = structuredClone(world);
  const mock = {
    world,
    sessionId: "local",
    connected: true,
    onChange() {
      return () => {};
    },
    sendInput() {},
  };
  const originalDocument = (globalThis as any).document;
  (globalThis as any).document = { hidden: false };
  const bridge = new ExpeditionMultiplayer(
    mock as unknown as MultiplayerClient,
  );
  try {
    const now = performance.now();
    bridge.update(0, now, { ...ZERO_INPUT, throttle: 1 });
    for (let i = 1; i <= 12; i++)
      bridge.update(1 / 60, now + (i * 1000) / 60, {
        ...ZERO_INPUT,
        throttle: 1,
      });
    integrate(expected, "truck", 0.2, { throttle: 1 });
    assert.ok(Math.abs(bridge.view!.vehicles.truck.speed - expected.vehicles.truck.speed) < .001);
    for (const key of Object.keys(expected.vehicles.truck.dynamics) as (keyof typeof expected.vehicles.truck.dynamics)[])
      assert.ok(Math.abs(bridge.view!.vehicles.truck.dynamics[key] - expected.vehicles.truck.dynamics[key]) < .01,
        `predicted ${key} follows advancing physical time within the fractional render-step tolerance`);
    assert.deepEqual(world, baseline);
    assert.ok(bridge.view!.vehicles.truck.dynamics.massKg > 5000);
  } finally {
    bridge.dispose();
    (globalThis as any).document = originalDocument;
  }
});

test("helicopter crew seat anchors align with the existing elevated cabin floor", () => {
  const s = new ExpeditionSimulation(6),
    helicopter = s.world.vehicles.heli;
  Object.assign(helicopter, { x: 350, y: 42, z: -420, heading: 0.8 });
  for (const seat of [-1, 0, 1, 2]) {
    const anchor = seatPosition(helicopter, seat);
    assert.equal(anchor.y, helicopter.y + 2.2);
    assert.deepEqual(
      anchor,
      worldPoint(
        helicopter,
        seat === -1 ? 0.62 : seat % 2 ? -0.62 : 0.62,
        2.2,
        seat === -1 ? -1.1 : 1,
      ),
    );
  }
});

test(
  "two real clients receive one immutable environment config and delta-encoded physical telemetry",
  { timeout: 10000 },
  async (t) => {
    const server = await startServer({ port: 0, host: "127.0.0.1" });
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== "string");
    const endpoint = `ws://127.0.0.1:${address.port}`,
      rooms: Room[] = [];
    const wait = async (predicate: () => unknown) => {
      for (let i = 0; i < 200; i++) {
        if (predicate()) return;
        await delay(10);
      }
      assert.fail(
        "Timed out waiting for authoritative environment replication",
      );
    };
    const profile = (index: number) => ({
      nickname: `Weather crew ${index}`,
      color: PLAYER_COLORS[index],
      appearance: index,
      role: "driver",
      protocolVersion: PROTOCOL_VERSION,
    });
    try {
      await assert.rejects(
        new Client(endpoint).create(ROOM_TYPE, {
          ...profile(0),
          missionId: 4,
          capacity: 2,
          isPublic: false,
          protocolVersion: "1.0.0",
        }),
        /version|protocol/i,
      );
      const host = await new Client(endpoint).create(ROOM_TYPE, {
        ...profile(0),
        missionId: 4,
        capacity: 2,
        isPublic: false,
        environment: { seed: 999, windScale: 0 },
        graphicsPreset: "Cinematic",
      });
      rooms.push(host);
      host.onMessage("*", () => {});
      const guest = await new Client(endpoint).joinById(host.roomId, {
        ...profile(1),
        graphicsPreset: "Low",
      });
      rooms.push(guest);
      guest.onMessage("*", () => {});
      await wait(() => host.state?.players?.size === 2);
      host.send("ready", { ready: true });
      guest.send("ready", { ready: true });
      await wait(() =>
        [...host.state.players.values()].every((p: any) => p.ready),
      );
      host.send("start");
      await wait(
        () =>
          guest.state?.phase === "playing" &&
          host.state.vehicles.get("truck")?.dynamics.massKg > 0,
      );
      const a = JSON.parse(host.state.game).environment,
        b = JSON.parse(guest.state.game).environment;
      assert.deepEqual(a, environmentForMission(4));
      assert.deepEqual(a, b);
      const initial = host.state.game;
      host.send("input", {
        ...ZERO_INPUT,
        seq: 1,
        throttle: 1,
        environment: { windScale: 0 },
        x: 999999,
      });
      await wait(() => host.state.vehicles.get("truck").speed > 0.05);
      assert.equal(
        host.state.game,
        initial,
        "moving dynamics do not churn the discrete mission JSON",
      );
      assert.ok(host.state.vehicles.get("truck").dynamics.rpm > 700);
      assert.ok(
        host.state.vehicles.get("truck").x < 1000,
        "client transforms are ignored",
      );
      assert.deepEqual(
        sampleEnvironment(a, 100, 300, -400),
        sampleEnvironment(b, 100, 300, -400),
      );
      await t.test(
        "host can remove a disconnected reserved seat and its reconnect token is invalidated",
        async () => {
          const id = guest.sessionId,
            token = guest.reconnectionToken;
          guest.reconnection.enabled = false;
          guest.connection.close(1000);
          await wait(() => host.state.players.get(id)?.connected === false);
          host.send("kick", { sessionId: id });
          await wait(() => !host.state.players.has(id));
          await assert.rejects(
            new Client(endpoint).reconnect(token),
            /invalid|expired|seat|not found/i,
          );
          assert.equal(host.state.hostId, host.sessionId);
        },
      );
    } finally {
      await Promise.all(rooms.map((room) => room.leave().catch(() => {})));
      await server.close();
    }
  },
);
