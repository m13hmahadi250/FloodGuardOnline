import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Client, type Room } from "@colyseus/sdk";
import { ExpeditionSimulation } from "../shared/expeditionSimulation";
import { stepPlayer, stepVehicle, surveyFor } from "../shared/vehiclePhysics";
import {
  ZERO_INPUT,
  type GameInput,
  type WorldSnapshot,
} from "../shared/gameTypes";
import {
  roadX,
  worldPoint,
  localPoint,
  riverLand,
} from "../shared/expeditionMap";
import { deckFloor } from "../src/world/ferryDeck";
import { environmentForMission } from "../src/world/environment";
import { ExpeditionMultiplayer } from "../src/network/expeditionMultiplayer";
import type { MultiplayerClient } from "../src/network/multiplayerClient";
import { gameInput, settings } from "../server/validation/messages";
import { startServer } from "../server/index";
import {
  PLAYER_COLORS,
  PROTOCOL_VERSION,
  ROOM_TYPE,
} from "../shared/networkTypes";

const h = 1 / 120;
const quiet = {
  ...environmentForMission(1),
  windScale: 0,
  rainScale: 0,
  currentScale: 0,
  initialWetness: 0,
};
function fleetFixture(truck: number, boat: number) {
  const s = new ExpeditionSimulation(2, { truck, boat });
  const w = s.world;
  w.environment = { ...quiet };
  w.items = {};
  w.traffic = [];
  Object.assign(w.vehicles.truck, { x: roadX(2, 1000), z: 1000, heading: 0 });
  Object.assign(w.vehicles.boat, {
    x: 0,
    y: 0,
    z: -200,
    heading: 0,
    parentId: "",
    active: true,
  });
  return w;
}
function drive(
  w: WorldSnapshot,
  kind: "truck" | "boat",
  seconds: number,
  extra: Partial<GameInput> = {},
) {
  const input = { ...ZERO_INPUT, seq: 1, throttle: 1, ...extra };
  for (let i = 0; i < Math.round(seconds / h); i++) {
    w.elapsed += h;
    stepVehicle(w.vehicles[kind], input, h, w);
  }
  return w.vehicles[kind];
}
/** Authoritative test setup only. Production input has no position/stage fields. */
function footFixture(x = 0, relativeZ = 5, y = 1.16) {
  const s = new ExpeditionSimulation(1);
  const p = s.addPlayer("walker");
  s.action(p.id, { type: "exit" });
  s.world.stage = 2;
  s.world.traffic = [];
  Object.assign(s.world.vehicles.truck, { x: 10000, z: 10000 });
  Object.assign(s.world.vehicles.ferry, { x: 0, z: 0, y: 0, heading: 0 });
  Object.assign(p, worldPoint(s.world.vehicles.ferry, x, y, relativeZ));
  p.supportId = "ferry";
  return { s, p, w: s.world };
}
function walk(
  w: WorldSnapshot,
  seconds: number,
  extra: Partial<GameInput> = {},
) {
  const p = w.players.walker;
  const samples: { y: number; offset: number; base: number }[] = [];
  for (let i = 0; i < Math.round(seconds / h); i++) {
    stepPlayer(p, { ...ZERO_INPUT, seq: i + 1, ...extra }, h, w);
    samples.push({ y: p.y, offset: p.jumpOffset, base: p.y - p.jumpOffset });
  }
  return samples;
}

test("all three original fleet variants retain distinct authoritative acceleration, steering and draft", () => {
  const trucks = [0, 1, 2].map((variant) =>
    drive(fleetFixture(variant, 0), "truck", 1.5),
  );
  assert.ok(
    trucks[1].speed > trucks[0].speed && trucks[0].speed > trucks[2].speed,
  );
  const steering = [0, 1, 2].map((variant) => {
    const w = fleetFixture(variant, 0);
    w.vehicles.truck.speed = 5;
    return Math.abs(
      drive(w, "truck", 0.25, { throttle: 0, turn: 0.4 }).heading,
    );
  });
  assert.ok(steering[0] > steering[1] && steering[1] > steering[2]);
  const boats = [0, 1, 2].map((variant) =>
    drive(fleetFixture(0, variant), "boat", 2),
  );
  assert.ok(boats[2].speed > boats[0].speed && boats[0].speed > boats[1].speed);
  assert.deepEqual(
    boats.map((v) => v.dynamics.draft),
    [0.36, 0.52, 0.24],
  );
  assert.deepEqual(new ExpeditionSimulation(1).world.fleet, {
    truck: 0,
    boat: 0,
  });
  assert.throws(() => new ExpeditionSimulation(1, { boat: 3 }), /fleet/);
});

test("the original shallow-water survey grounds the ambulance while the empty RIB clears it", () => {
  const shallow = surveyFor(2).shoals[0],
    edge = (shallow.r * 1.15) / Math.sqrt(2);
  const vessels = [1, 2].map((variant) => {
    const w = fleetFixture(0, variant);
    Object.assign(w.vehicles.boat, {
      x: shallow.x + edge,
      z: shallow.z + edge,
      speed: 4,
    });
    return drive(w, "boat", 0.2, { throttle: 0 });
  });
  assert.equal(vessels[0].grounded, true);
  assert.equal(vessels[1].grounded, false);
  assert.ok(vessels[0].speed < vessels[1].speed);
});

test("canopy ambulance keeps its original stretcher bay without consuming crew seats", () => {
  for (const boat of [0, 1, 2]) {
    const s = new ExpeditionSimulation(3, { boat });
    const stretcher = Object.values(s.world.items).find(
      (item) => item.kind === "stretcher",
    )!;
    assert.ok(stretcher);
    s.world.S.seat = ["crew:a", "crew:b", "crew:c", null];
    // Isolate the authoritative cargo-loading operation; this helper is private
    // and is never available through the multiplayer protocol.
    const loaded = (
      s as unknown as { placeOnBoat(item: typeof stretcher): boolean }
    ).placeOnBoat(stretcher);
    assert.equal(loaded, boat === 1);
    assert.deepEqual(s.world.S.seat, ["crew:a", "crew:b", "crew:c", null]);
    assert.equal(s.world.S.stretcherAboard, boat === 1);
  }
});

test("foot jump follows the original impulse/gravity, lands, and cannot repeat while held", () => {
  const { w, p } = footFixture();
  const samples = walk(w, 2, { jump: true });
  const apex = Math.max(...samples.map((sample) => sample.offset));
  assert.ok(apex > 1.14 && apex < 1.18, `apex ${apex}`);
  assert.equal(p.y, 1.16);
  assert.equal(p.jumpOffset, 0);
  assert.equal(p.verticalVelocity, 0);
  assert.equal(p.jumpHeld, true);
  assert.ok(
    samples.slice(125).every((sample) => sample.offset === 0),
    "held key does not launch again after landing",
  );
  walk(w, h, { jump: false });
  walk(w, 0.1, { jump: true });
  assert.ok(p.jumpOffset > 0.3);
  assert.equal(p.animation, "jump");
});

test("jump keeps its supporting stair level and respects the ferry wheelhouse roof", () => {
  const half = surveyFor(1).half;
  const z = 11.3 - half * 0.28;
  const stair = footFixture(4.18, z, deckFloor(4.18, z, half, 1.16)!);
  const climbing = walk(stair.w, 2, { jump: true, throttle: 1, heading: 0 });
  assert.equal(stair.p.supportId, "ferry");
  assert.equal(stair.p.jumpOffset, 0);
  assert.ok(stair.p.y > 4.8 && stair.p.y < 5.3, `stair height ${stair.p.y}`);
  for (let i = 1; i < climbing.length; i++)
    assert.ok(
      Math.abs(climbing[i].base - climbing[i - 1].base) < 0.03,
      "jumping cannot skip a deck level",
    );
  const upper = footFixture(4.55, 0.5 - half * 0.28, 7.12);
  const roof = walk(upper.w, 1.3, { jump: true });
  assert.ok(Math.max(...roof.map((sample) => sample.y + 1.72)) <= 9.48 + 1e-10);
  assert.equal(upper.p.y, 7.12);
  assert.equal(upper.p.jumpOffset, 0);
});

test("safety brake, invalid jump input, unsupported water and seated controls do not launch a player", () => {
  const grounded = footFixture();
  walk(grounded.w, 0.2, { brake: true });
  assert.equal(grounded.p.jumpOffset, 0);
  assert.equal(gameInput({ ...ZERO_INPUT, jump: undefined }).jump, false);
  assert.throws(() => gameInput({ ...ZERO_INPUT, jump: 3 }), /jump/);
  grounded.s.setInput("walker", {
    ...ZERO_INPUT,
    seq: 99,
    jump: "yes",
  } as unknown as GameInput);
  grounded.s.tick(1 / 30);
  assert.equal(grounded.p.ack, 0);
  assert.equal(grounded.p.jumpOffset, 0);
  const water = footFixture();
  assert.ok(riverLand(0, -200) < 0.9);
  Object.assign(water.p, { x: 0, z: -200, y: 1.16, supportId: "" });
  walk(water.w, 0.2, { jump: true });
  assert.equal(water.p.jumpOffset, 0);
  const seated = new ExpeditionSimulation(1),
    p = seated.addPlayer("seated");
  const before = { x: p.x, y: p.y, z: p.z };
  stepPlayer(p, { ...ZERO_INPUT, jump: true }, h, seated.world);
  assert.deepEqual({ x: p.x, y: p.y, z: p.z }, before);
  assert.equal(p.jumpOffset, 0);
});

test("a jumping crew member must land before boarding and reconnects grounded on a moved ferry", () => {
  const { s, w, p } = footFixture();
  const truck = w.vehicles.truck;
  Object.assign(truck, { x: p.x + 2, z: p.z, y: 1.16 });
  w.stage = 0;
  walk(w, 0.1, { jump: true });
  assert.equal(s.action(p.id, { type: "enter", vehicleId: "truck" }).ok, false);
  const local = localPoint(w.vehicles.ferry, p.x, p.y - p.jumpOffset, p.z);
  s.disconnectPlayer(p.id);
  assert.equal(p.jumpOffset, 0);
  assert.equal(p.verticalVelocity, 0);
  Object.assign(w.vehicles.ferry, { x: 180, z: -220, heading: 1.2 });
  s.reconnectPlayer(p.id);
  assert.deepEqual(
    { x: p.x, y: p.y, z: p.z },
    worldPoint(w.vehicles.ferry, local.x, local.y, local.z),
  );
  assert.equal(p.supportId, "ferry");
  assert.equal(p.jumpHeld, false);
  w.stage = 2;
  walk(w, 0.15, { brake: true });
  assert.equal(p.jumpOffset, 0);
  assert.equal(p.y, w.vehicles.ferry.y + 1.16);
});

test("client replay predicts the selected fleet and foot jump without mutating authoritative snapshots", () => {
  const cases = [
    new ExpeditionSimulation(1, { truck: 2, boat: 1 }),
    footFixture().s,
  ];
  const originalDocument = (globalThis as any).document;
  (globalThis as any).document = { hidden: false };
  try {
    for (const [index, simulation] of cases.entries()) {
      if (index === 0) simulation.addPlayer("walker");
      const world = structuredClone(simulation.world),
        original = structuredClone(world),
        expected = structuredClone(world);
      const mock = {
        world,
        sessionId: "walker",
        connected: true,
        onChange: () => () => {},
        sendInput: () => {},
      };
      const bridge = new ExpeditionMultiplayer(
        mock as unknown as MultiplayerClient,
      );
      try {
        const raw = {
          ...ZERO_INPUT,
          throttle: index === 0 ? 1 : 0,
          jump: index === 1,
        };
        const now = performance.now();
        for (let i = 0; i < 12; i++)
          bridge.update(1 / 60, now + (i * 1000) / 60, raw);
        for (let i = 0; i < 24; i++) {
          expected.elapsed += h;
          if (index === 0)
            stepVehicle(expected.vehicles.truck, raw, h, expected);
          else stepPlayer(expected.players.walker, raw, h, expected);
        }
        if (index === 0)
          assert.equal(
            bridge.view!.vehicles.truck.speed,
            expected.vehicles.truck.speed,
          );
        else {
          assert.equal(
            bridge.view!.players.walker.jumpOffset,
            expected.players.walker.jumpOffset,
          );
          assert.ok(bridge.view!.players.walker.jumpOffset > 0.7);
        }
        assert.deepEqual(world, original);
      } finally {
        bridge.dispose();
      }
    }
  } finally {
    (globalThis as any).document = originalDocument;
  }
});

test("fleet settings validate bounds and preserve unrelated authoritative values in partial patches", () => {
  const current = {
    missionId: 4,
    capacity: 3,
    isPublic: false,
    truckVariant: 2,
    boatVariant: 1,
  };
  assert.deepEqual(settings({ boatVariant: 2 }, current), {
    ...current,
    boatVariant: 2,
  });
  for (const value of [-1, 3, 0.5, null, "1", Infinity])
    assert.throws(() => settings({ truckVariant: value }, current));
  assert.throws(() => settings({ truckVariant: 1 }), /public|private/);
});

test(
  "two real clients share fleet, host-only lobby changes, jump/landing and restart",
  { timeout: 15000 },
  async (t) => {
    const server = await startServer({ port: 0, host: "127.0.0.1" });
    const address = server.httpServer.address();
    assert.ok(address && typeof address !== "string");
    const endpoint = `ws://127.0.0.1:${address.port}`,
      rooms: Room[] = [];
    const wait = async (predicate: () => unknown, label: string) => {
      for (let i = 0; i < 250; i++) {
        if (predicate()) return;
        await delay(10);
      }
      assert.fail(`Timed out waiting for ${label}`);
    };
    const profile = (index: number) => ({
      nickname: `Fleet crew ${index}`,
      color: PLAYER_COLORS[index],
      appearance: index,
      role: "rescue",
      protocolVersion: PROTOCOL_VERSION,
    });
    try {
      const host = await new Client(endpoint).create(ROOM_TYPE, {
        ...profile(0),
        capacity: 2,
        missionId: 1,
        isPublic: false,
        truckVariant: 2,
        boatVariant: 1,
      });
      rooms.push(host);
      const hostErrors: string[] = [],
        guestErrors: string[] = [];
      host.onMessage("*", (type, message) => {
        if (type === "error") hostErrors.push(message.code);
      });
      const guest = await new Client(endpoint).joinById(
        host.roomId,
        profile(1),
      );
      rooms.push(guest);
      guest.onMessage("*", (type, message) => {
        if (type === "error") guestErrors.push(message.code);
      });
      await wait(
        () => guest.state?.truckVariant === 2 && guest.state.boatVariant === 1,
        "created fleet",
      );
      guest.send("settings", { boatVariant: 0 });
      await wait(
        () => guestErrors.includes("HOST_ONLY"),
        "guest settings denial",
      );
      host.send("settings", { boatVariant: 3 });
      await wait(
        () => hostErrors.includes("INVALID_MESSAGE"),
        "invalid variant denial",
      );
      for (const room of rooms) room.send("ready", { ready: true });
      await wait(
        () => [...host.state.players.values()].every((p: any) => p.ready),
        "readiness",
      );
      host.send("settings", { truckVariant: 1 });
      host.send("settings", { boatVariant: 2 });
      await wait(
        () =>
          guest.state.truckVariant === 1 &&
          guest.state.boatVariant === 2 &&
          [...guest.state.players.values()].every((p: any) => !p.ready),
        "partial settings and readiness reset",
      );
      assert.equal(guest.state.missionId, 1);
      assert.equal(guest.state.capacity, 2);
      assert.equal(guest.state.isPublic, false);
      for (const room of rooms) room.send("ready", { ready: true });
      await wait(
        () => [...host.state.players.values()].every((p: any) => p.ready),
        "ready after fleet change",
      );
      host.send("start");
      await wait(
        () => rooms.every((room) => room.state?.phase === "playing"),
        "mission start",
      );
      for (const room of rooms)
        assert.deepEqual(JSON.parse(room.state.game).fleet, {
          truck: 1,
          boat: 2,
        });
      host.send("settings", { boatVariant: 0 });
      await wait(
        () => hostErrors.includes("LOBBY_ONLY"),
        "in-mission fleet denial",
      );
      host.send("action", { type: "exit" });
      await wait(
        () =>
          rooms.every(
            (room) => room.state.players.get(host.sessionId).vehicleId === "",
          ),
        "driver disembarks",
      );
      host.send("input", {
        ...ZERO_INPUT,
        seq: 1,
        jump: true,
        jumpOffset: 999,
        verticalVelocity: 999,
        fleet: { truck: 0, boat: 0 },
      });
      await wait(
        () =>
          rooms.every(
            (room) => room.state.players.get(host.sessionId).jumpOffset > 0.15,
          ),
        "shared jump",
      );
      for (const room of rooms) {
        const p = room.state.players.get(host.sessionId);
        assert.equal(p.animation, "jump");
        assert.ok(p.jumpOffset < 1.18);
        assert.ok(p.verticalVelocity < 4.8);
        assert.deepEqual(JSON.parse(room.state.game).fleet, {
          truck: 1,
          boat: 2,
        });
      }
      host.send("input", { ...ZERO_INPUT, seq: 2 });
      await wait(
        () =>
          rooms.every(
            (room) => room.state.players.get(host.sessionId).jumpOffset === 0,
          ),
        "shared landing",
      );
      host.send("restart");
      await wait(
        () => rooms.every((room) => room.state.round === 2),
        "restart",
      );
      for (const room of rooms) {
        assert.deepEqual(JSON.parse(room.state.game).fleet, {
          truck: 1,
          boat: 2,
        });
        assert.equal(room.state.players.get(host.sessionId).jumpOffset, 0);
        assert.equal(room.state.players.get(host.sessionId).jumpHeld, false);
      }
    } finally {
      await Promise.all(rooms.map((room) => room.leave().catch(() => {})));
      await server.close();
    }
  },
);
