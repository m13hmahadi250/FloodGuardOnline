import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ExpeditionSimulation } from "../shared/expeditionSimulation";
import { ZERO_INPUT, type GameInput } from "../shared/gameTypes";
import {
  DOCK,
  HP,
  PLACES,
  SHIP,
  GHAT_X,
  ROAD_STYLES,
  roadX,
  worldPoint,
  clamp,
} from "../shared/expeditionMap";
import { wrapPi } from "../src/geometry2d";
import { riverRoute } from "../src/world/atlasRiver";
import { seatPosition } from "../shared/vehiclePhysics";

const sequence = new WeakMap<ExpeditionSimulation, number>();
function input(
  s: ExpeditionSimulation,
  id: string,
  seconds: number,
  k: Partial<GameInput> = {},
) {
  for (let t = 0; t < seconds - 1e-8; t += 1 / 30) {
    const seq = (sequence.get(s) || 0) + 1;
    sequence.set(s, seq);
    s.setInput(id, { ...ZERO_INPUT, ...k, seq });
    s.tick(1 / 30);
  }
}
function settle(s: ExpeditionSimulation, id = "a") {
  input(s, id, 0.1, { brake: true });
}
function hold(s: ExpeditionSimulation, id = "a", seconds = 1.4) {
  settle(s, id);
  input(s, id, seconds, { interact: true, brake: true });
  settle(s, id);
}
function fixtureVehicle(
  s: ExpeditionSimulation,
  id: string,
  x: number,
  z: number,
  heading = 0,
) {
  Object.assign(s.world.vehicles[id], {
    x,
    z,
    heading,
    speed: 0,
    lat: 0,
    yawV: 0,
    engineLever: 0,
    throttleWater: 0,
  });
}
function fixturePlayer(
  s: ExpeditionSimulation,
  id: string,
  x: number,
  z: number,
  y = 1.16,
) {
  const p = s.players[id];
  if (p.vehicleId) s.action(id, { type: "exit" });
  Object.assign(p, { x, y, z, vehicleId: "", seat: -2, supportId: "" });
}

/** Tests may place the authoritative server at a checkpoint to isolate an
 * interaction. No production message accepts these positions or stage changes. */
function reachCrane(s: ExpeditionSimulation) {
  const w = s.world;
  s.addPlayer("a");
  s.addPlayer("b");
  for (const d of s.level.depots) {
    fixtureVehicle(
      s,
      "truck",
      roadX(w.missionId, d.z) + ROAD_STYLES[w.missionId - 1].half - 2.5,
      d.z,
    );
    hold(s);
  }
  assert.equal(w.stage, 1);
  for (const d of s.level.inspections) {
    fixtureVehicle(
      s,
      "truck",
      roadX(w.missionId, d.z) + ROAD_STYLES[w.missionId - 1].half - 2.5,
      d.z,
    );
    hold(s);
  }
  fixtureVehicle(s, "truck", GHAT_X + 0.45, s.survey.ferryZ + s.survey.parkRel);
  hold(s);
  assert.equal(w.stage, 2);
  const helm = worldPoint(
    w.vehicles.ferry,
    -2.12,
    1.16,
    -s.survey.half - 1.05 + 5.9,
  );
  fixturePlayer(s, "a", helm.x, helm.z);
  assert.equal(s.action("a", { type: "enter", vehicleId: "ferry" }).ok, true);
  for (const g of s.survey.gates) {
    fixtureVehicle(s, "ferry", g.x, g.z, -Math.PI / 2);
    settle(s);
  }
  assert.equal(w.channelGate, s.level.gates);
  fixtureVehicle(s, "ferry", DOCK.ferryX, DOCK.ferryZ, DOCK.heading);
  hold(s);
  assert.equal(w.stage, 3);
  fixturePlayer(s, "a", w.vehicles.truck.x, w.vehicles.truck.z);
  assert.equal(s.action("a", { type: "enter", vehicleId: "truck" }).ok, true);
  if (w.missionId === 6) {
    fixtureVehicle(s, "truck", HP.pad.x, HP.pad.z);
    hold(s, "a", 1.6);
    assert.equal(w.dockPhase, 2);
  }
  fixtureVehicle(s, "truck", 87, -83);
  hold(s);
  assert.equal(w.stage, 4);
  fixturePlayer(s, "a", w.items.boat.x - 3, w.items.boat.z);
  hold(s, "a", 1.7);
  assert.equal(w.S.released, true);
  fixturePlayer(s, "a", DOCK.console.x, DOCK.console.z);
  assert.equal(s.action("a", { type: "enter", vehicleId: "crane" }).ok, true);
  settle(s);
}

/** Physical controls only: trolley and hoist are never assigned directly. */
function moveCrane(s: ExpeditionSimulation, z: number, y: number) {
  for (let i = 0; i < 2400; i++) {
    const c = s.world.crane,
      dz = z - c.tz,
      dy = y - c.hy;
    if (
      Math.abs(dz) < 0.035 &&
      Math.abs(dy) < 0.035 &&
      Math.abs(c.vz) < 0.07 &&
      Math.abs(c.vy) < 0.07
    ) {
      settle(s);
      return;
    }
    input(s, "a", 1 / 30, {
      turn: clamp(dz * 1.2 - c.vz * 0.6, -1, 1),
      throttle: clamp(dy * 1.5 - c.vy * 0.7, -1, 1),
    });
  }
  assert.fail(
    "Crane could not reach " + JSON.stringify({ z, y, crane: s.world.crane }),
  );
}
function finishCrane(s: ExpeditionSimulation) {
  const w = s.world;
  for (const id of ["boat", "cargo-bundle"]) {
    const it = w.items[id];
    assert.ok(it, "Expected " + id);
    moveCrane(s, it.z, it.y + it.height + 0.25);
    hold(s, "a", 1.05);
    assert.equal(w.crane.liftId, id, "Hook should attach " + id);
    moveCrane(s, w.crane.tz, 8.9);
    const z =
      w.missionId === 5
        ? SHIP.z + (id === "boat" ? SHIP.cradleZ : SHIP.slotZ[1])
        : -108;
    moveCrane(s, z, 8.9);
    const support =
      w.missionId === 5 ? SHIP.deckY + 0.1 : id === "boat" ? 0.14 : 0.55;
    moveCrane(s, z, support + it.sling * 0.65);
    hold(s, "a", 1.05);
    assert.equal(w.crane.liftId, "", "Load must be released on support");
  }
  input(s, "a", 1.6, {});
  assert.equal(w.stage, 5);
  assert.equal(
    Object.keys(w.items).filter((k) => k === "cargo-bundle").length,
    0,
  );
}

test("four players have distinct initial seats, ownership is exclusive, remote actions are rejected", () => {
  const s = new ExpeditionSimulation(1);
  for (const id of ["a", "b", "c", "d"]) s.addPlayer(id);
  assert.deepEqual(
    Object.values(s.players).map((p) => p.seat),
    [-1, 0, 1, 2],
  );
  assert.equal(s.world.vehicles.truck.owner, "a");
  assert.equal(s.action("b", { type: "enter", vehicleId: "truck" }).ok, false);
  s.action("b", { type: "exit" });
  assert.equal(s.action("b", { type: "enter", vehicleId: "ferry" }).ok, false);
  const stage = s.world.stage;
  hold(s, "a", 5);
  assert.equal(s.world.stage, stage);
  assert.deepEqual(s.world.depots, [false]);
});

test("actual inputs drive the original curved road and load the first mission depot", () => {
  const s = new ExpeditionSimulation(1);
  s.addPlayer("a");
  s.addPlayer("b");
  const v = s.world.vehicles.truck,
    goalZ = s.level.depots[0].z;
  const start = { x: v.x, z: v.z };
  let loaded = false;
  for (let i = 0; i < 6000; i++) {
    const remaining = v.z - goalZ,
      offset = -6.5 * (1 - clamp((remaining - 10) / 65, 0, 1)),
      tx = roadX(1, Math.max(goalZ, v.z - 12)) + offset,
      tz = Math.max(goalZ, v.z - 12),
      desired = Math.atan2(v.x - tx, v.z - tz),
      error = wrapPi(desired - v.heading),
      distance = Math.hypot(v.x - (roadX(1, goalZ) - 6.5), v.z - goalZ);
    if (distance < 4.5) {
      input(s, "a", 1 / 30, { brake: true, interact: true });
    } else
      input(s, "a", 1 / 30, {
        throttle: (remaining < 22 ? 4 : 8) / 27,
        turn: clamp(error * 2.8, -1, 1),
      });
    if (s.world.stage === 1) {
      loaded = true;
      break;
    }
  }
  assert.equal(
    loaded,
    true,
    JSON.stringify({ vehicle: v, target: s.players.a.target }),
  );
  assert.ok(Math.hypot(v.x - start.x, v.z - start.z) > 190);
  assert.equal(s.world.items.kit0.loc, "truck");
  assert.equal(s.players.b.vehicleId, "truck");
  assert.ok(Math.hypot(s.players.b.x - v.x, s.players.b.z - v.z) < 5);
});

for (let mission = 1; mission <= 6; mission++)
  test(
    "mission " +
      mission +
      ": original logistics validations and two physical crane lifts",
    () => {
      const s = new ExpeditionSimulation(mission);
      reachCrane(s);
      finishCrane(s);
      assert.equal(s.world.S.boatAfloat, mission !== 5);
      assert.equal(s.world.S.boatOnShip, mission === 5);
      if (mission === 2)
        assert.deepEqual(s.world.S.onBoat, { lifejackets: 2, food: 2 });
      if (mission === 3) assert.equal(s.world.S.stretcherAboard, true);
      if (mission === 6)
        assert.equal(
          Object.values(s.world.items).find((i) => i.kind === "medkit")!.loc,
          "gone",
        );
    },
  );

test("boat embarkation is reachable by walking to the apron edge; ship uses its stern boarding point", () => {
  for (const mission of [1, 5]) {
    const s = new ExpeditionSimulation(mission);
    reachCrane(s);
    finishCrane(s);
    const p = s.players.a;
    // Existing crane exit is on the apron. Walk, with server collision, towards
    // the landing; this catches a center-distance test making boarding impossible.
    for (let i = 0; i < 1200 && !p.vehicleId; i++) {
      const vehicle = mission === 5 ? "ship" : "boat";
      if (s.action("a", { type: "enter", vehicleId: vehicle }).ok) break;
      const tx = 87,
        tz = -99.7,
        heading = Math.atan2(p.x - tx, p.z - tz);
      input(s, "a", 1 / 30, { heading, throttle: 1 });
    }
    assert.equal(
      p.vehicleId,
      mission === 5 ? "ship" : "boat",
      JSON.stringify(p),
    );
  }
});

test("stale inputs and disconnect stop the driver; another player takes ownership", () => {
  const s = new ExpeditionSimulation(1);
  s.addPlayer("a");
  s.addPlayer("b");
  input(s, "a", 1, { throttle: 1 });
  assert.ok(s.world.vehicles.truck.speed > 0);
  for (let i = 0; i < 60; i++) s.tick(1 / 30);
  assert.equal(s.world.vehicles.truck.speed, 0);
  s.disconnectPlayer("a");
  assert.equal(s.world.vehicles.truck.owner, "");
  assert.equal(s.players.a.connected, false);
  assert.equal(s.action("b", { type: "exit" }).ok, true);
  assert.equal(s.action("b", { type: "enter", vehicleId: "truck" }).ok, true);
  assert.equal(s.world.vehicles.truck.owner, "b");
});

test("rescue completion is server-validated, held interaction is cancelled out of range and NPCs cannot duplicate", () => {
  const s = new ExpeditionSimulation(1);
  reachCrane(s);
  finishCrane(s);
  fixturePlayer(s, "a", 87, -99);
  assert.equal(s.action("a", { type: "enter", vehicleId: "boat" }).ok, true);
  fixtureVehicle(s, "boat", PLACES.A.x, PLACES.A.z);
  input(s, "a", 1, { interact: true, brake: true });
  assert.deepEqual(s.world.S.aboard, []);
  fixtureVehicle(s, "boat", PLACES.A.x + 25, PLACES.A.z);
  input(s, "a", 2.5, { interact: true, brake: true });
  assert.deepEqual(s.world.S.aboard, []);
  fixtureVehicle(s, "boat", PLACES.A.x, PLACES.A.z);
  hold(s, "a", 3.2);
  assert.deepEqual(s.world.S.aboard, [0, 1]);
  assert.equal(s.world.done, false);
  hold(s, "a", 4);
  assert.equal(new Set(s.world.S.aboard).size, 2);
  fixtureVehicle(s, "boat", PLACES.SCHOOL.x, PLACES.SCHOOL.z);
  hold(s, "a", 1.6);
  assert.deepEqual(s.world.S.sheltered, [0, 1]);
  assert.equal(s.world.success, true);
  assert.equal(s.world.stage, 6);
});

test("mission deadline and invalid/non-finite inputs cannot be bypassed", () => {
  const s = new ExpeditionSimulation(3);
  s.addPlayer("a");
  const start = { ...s.world.vehicles.truck };
  s.setInput("a", { ...ZERO_INPUT, seq: 1, throttle: NaN });
  s.tick(1 / 30);
  assert.equal(s.world.vehicles.truck.x, start.x);
  assert.equal(s.world.vehicles.truck.z, start.z);
  s.world.elapsed = s.level.seconds - 0.02;
  s.tick(0.05);
  assert.equal(s.world.done, true);
  assert.equal(s.world.success, false);
  assert.match(s.world.failure, /deadline/);
});

function boatStop(
  s: ExpeditionSimulation,
  pos: { x: number; z: number },
  seconds: number,
) {
  fixtureVehicle(s, "boat", pos.x, pos.z);
  hold(s, "a", seconds);
}
for (const mission of [2, 3, 4, 5, 6])
  test(
    "mission " +
      mission +
      ": complete all original rescue, cargo and specialist objectives",
    () => {
      const s = new ExpeditionSimulation(mission);
      reachCrane(s);
      finishCrane(s);
      const w = s.world;
      if (mission === 5) {
        fixturePlayer(s, "a", 87, -99);
        assert.equal(
          s.action("a", { type: "enter", vehicleId: "ship" }).ok,
          true,
        );
        // A checkpoint fixture avoids sailing the full 2 km outer channel in this
        // objective test; anchoring and launching still require server-held actions.
        fixtureVehicle(s, "ship", SHIP.anchor.x, SHIP.anchor.z);
        hold(s, "a", 2.4);
        assert.equal(w.shipPhase, 1);
        hold(s, "a", 4.2);
        assert.equal(w.shipPhase, 2);
        assert.equal(s.players.a.vehicleId, "boat");
        assert.equal(w.S.delivered.generator, 1);
        assert.equal(w.S.delivered.fuel, 1);
      } else if (mission === 6) {
        fixturePlayer(s, "a", HP.pad.x - 4, HP.pad.z);
        assert.equal(
          s.action("a", { type: "enter", vehicleId: "heli" }).ok,
          true,
        );
        hold(s, "a", 1.8);
        assert.equal(w.heliPhase, 2);
        input(s, "a", 8.4, {});
        assert.ok(w.vehicles.heli.heli!.rpm >= 0.9);
        input(s, "a", 7, { climb: 1 });
        assert.equal(w.heliPhase, 4);
        assert.ok(w.vehicles.heli.y > HP.pad.top + 12);
        const h = w.vehicles.heli.heli!;
        Object.assign(h, {
          x: HP.roof.x,
          y: HP.roof.top + 15,
          z: HP.roof.z,
          vx: 0,
          vy: 0,
          vz: 0,
          onGround: false,
        });
        input(s, "a", 12, {});
        assert.equal(
          w.heliPhase,
          5,
          JSON.stringify({
            phase: w.heliPhase,
            hover: w.hoverT,
            winch: w.winchT,
            heli: h,
          }),
        );
        assert.deepEqual(w.S.aboard, [2]);
        Object.assign(h, {
          x: HP.clinic.x,
          y: HP.clinic.top,
          z: HP.clinic.z,
          vx: 0,
          vy: 0,
          vz: 0,
          onGround: true,
        });
        settle(s);
        input(s, "a", 2.2, { interact: true, climb: -1 });
        settle(s);
        assert.equal(w.heliPhase, 6);
        assert.ok(w.S.sheltered.includes(2));
        assert.equal(s.players.a.vehicleId, "");
        fixturePlayer(s, "a", 87, -99);
        assert.equal(
          s.action("a", { type: "enter", vehicleId: "boat" }).ok,
          true,
        );
      } else {
        fixturePlayer(s, "a", 87, -99);
        assert.equal(
          s.action("a", { type: "enter", vehicleId: "boat" }).ok,
          true,
        );
      }
      if (mission === 2) {
        boatStop(s, PLACES.A, 2.6);
        assert.equal(w.S.delivered.lifejackets, 2);
        boatStop(s, PLACES.A, 3.2);
        assert.deepEqual(w.S.aboard, [0, 1]);
        boatStop(s, PLACES.CLINIC, 2.6);
        assert.equal(w.S.delivered.food, 2);
        boatStop(s, PLACES.SCHOOL, 1.6);
      }
      if (mission === 3) {
        boatStop(s, PLACES.A, 4.2);
        assert.deepEqual(w.S.aboard, [2]);
        boatStop(s, PLACES.CLINIC, 3.2);
        assert.equal(w.S.stretcherAboard, false);
      }
      if (mission === 4 || mission === 6) {
        boatStop(s, PLACES.A, 3.2);
        boatStop(s, PLACES.B, 3.2);
        boatStop(s, PLACES.CHAR, 3.2);
        assert.equal(w.S.aboard.length, 4);
        boatStop(s, PLACES.SCHOOL, 1.6);
      }
      if (mission === 5) {
        boatStop(s, PLACES.CHAR, 2.6);
        assert.equal(w.S.delivered.sacks, 1);
        boatStop(s, PLACES.B, 3.2);
        assert.deepEqual(w.S.aboard, [3, 4]);
        boatStop(s, PLACES.SCHOOL, 1.6);
      }
      assert.equal(
        w.success,
        true,
        JSON.stringify({
          stage: w.stage,
          S: w.S,
          objective: w.objective,
          target: s.players.a.target,
          fail: w.failure,
        }),
      );
      assert.equal(w.done, true);
      assert.equal(w.stage, 6);
      assert.equal(new Set(w.S.sheltered).size, w.S.sheltered.length);
    },
  );

test("passenger takes over a disconnected boat driver without disembarking into water", () => {
  const s = new ExpeditionSimulation(1);
  reachCrane(s);
  finishCrane(s);
  fixturePlayer(s, "a", 87, -99);
  assert.equal(s.action("a", { type: "enter", vehicleId: "boat" }).ok, true);
  fixturePlayer(s, "b", 87, -99);
  assert.equal(
    s.action("b", { type: "passenger", vehicleId: "boat" }).ok,
    true,
  );
  fixtureVehicle(s, "boat", 87, -175);
  s.disconnectPlayer("a");
  assert.equal(s.world.vehicles.boat.owner, "");
  hold(s, "b", 0.8);
  assert.equal(s.world.vehicles.boat.owner, "b");
  assert.equal(s.players.b.seat, -1);
  assert.ok(!s.world.S.seat.includes("crew:b"));
});

function navigateBoat(
  s: ExpeditionSimulation,
  destination: { x: number; z: number },
) {
  const v = s.world.vehicles.boat,
    ship = s.world.vehicles.ship;
  // The chart's river centerline passes beneath the newly anchored cargo ship.
  // Leave along its port side and round the stern before joining that centerline.
  const left = ship && worldPoint(ship, -10, 0, 25),
    right = ship && worldPoint(ship, 10, 0, 25);
  const path =
    ship && s.world.shipPhase === 2
      ? [
          [v.x, v.z],
          [left!.x, left!.z],
          [right!.x, right!.z],
          ...riverRoute([right!.x, right!.z], [destination.x, destination.z]),
        ]
      : riverRoute([v.x, v.z], [destination.x, destination.z]);
  let index = 1;
  for (let i = 0; i < 18000; i++) {
    const d = Math.hypot(v.x - destination.x, v.z - destination.z);
    if (d < 5 && Math.abs(v.speed) < 0.5) {
      settle(s);
      return;
    }
    while (
      index < path.length - 1 &&
      Math.hypot(v.x - path[index][0], v.z - path[index][1]) <
        (ship && index <= 2 ? 3 : 10)
    )
      index++;
    const [x, z] = path[index],
      error = wrapPi(Math.atan2(v.x - x, v.z - z) - v.heading),
      desired =
        d < 16 ? clamp((d - 2.8) * 0.7, 0, 5) : Math.abs(error) > 0.7 ? 4 : 8;
    input(s, "a", 1 / 30, {
      turn: clamp(error * 1.9 - v.yawV * 0.7, -1, 1),
      throttle:
        v.speed < desired - 0.15 ? 0.55 : v.speed > desired + 0.3 ? -0.15 : 0,
      brake: d < 4.6,
    });
  }
  assert.fail(
    "Could not navigate original river: " +
      JSON.stringify({
        mission: s.world.missionId,
        vehicle: v,
        destination,
        index,
        path,
        elapsed: s.world.elapsed,
      }),
  );
}
for (let mission = 1; mission <= 6; mission++)
  test(
    "mission " +
      mission +
      ": input-only rescue-boat navigation through the original river survey",
    () => {
      const s = new ExpeditionSimulation(mission);
      reachCrane(s);
      finishCrane(s);
      const w = s.world;
      if (mission === 5) {
        fixturePlayer(s, "a", 87, -99);
        assert.equal(
          s.action("a", { type: "enter", vehicleId: "ship" }).ok,
          true,
        );
        fixtureVehicle(s, "ship", SHIP.anchor.x, SHIP.anchor.z);
        hold(s, "a", 2.4);
        hold(s, "a", 4.2);
      } else {
        fixturePlayer(s, "a", 87, -99);
        assert.equal(
          s.action("a", { type: "enter", vehicleId: "boat" }).ok,
          true,
        );
      }
      const destination = mission === 5 ? PLACES.CHAR : PLACES.A;
      const initial = { x: w.vehicles.boat.x, z: w.vehicles.boat.z };
      navigateBoat(s, destination);
      assert.ok(
        Math.hypot(
          w.vehicles.boat.x - initial.x,
          w.vehicles.boat.z - initial.z,
        ) > 200,
      );
      assert.ok(
        Math.hypot(
          w.vehicles.boat.x - destination.x,
          w.vehicles.boat.z - destination.z,
        ) < 5.8,
      );
      assert.equal(w.done, false);
    },
  );

test("input-only ferry boarding, full original river crossing, all buoy gates and east-berth mooring", () => {
  const s = new ExpeditionSimulation(1);
  s.addPlayer("a");
  s.addPlayer("b");
  const w = s.world,
    d = s.level.depots[0];
  fixtureVehicle(s, "truck", roadX(1, d.z) + 6.5, d.z);
  hold(s);
  fixtureVehicle(s, "truck", GHAT_X + 0.45, s.survey.ferryZ + s.survey.parkRel);
  hold(s);
  assert.equal(w.stage, 2);
  for (let i = 0; i < 600 && s.players.a.vehicleId !== "ferry"; i++) {
    const p = s.players.a,
      helm = worldPoint(
        w.vehicles.ferry,
        -2.12,
        1.16,
        -s.survey.half - 1.05 + 5.9,
      ),
      d = Math.hypot(p.x - helm.x, p.z - helm.z);
    input(s, "a", 1 / 30, {
      heading: Math.atan2(p.x - helm.x, p.z - helm.z),
      throttle: d > 1 ? 1 : 0,
      interact: d < 1.8,
    });
  }
  assert.equal(s.players.a.vehicleId, "ferry");
  settle(s);
  for (let i = 0; i < 18000 && w.stage === 2; i++) {
    const v = w.vehicles.ferry,
      g = s.survey.gates[w.channelGate] || { x: DOCK.ferryX, z: DOCK.ferryZ },
      d = Math.hypot(v.x - g.x, v.z - g.z),
      final = w.channelGate >= s.level.gates,
      error = wrapPi(Math.atan2(v.x - g.x, v.z - g.z) - v.heading),
      desired = final && d < 35 ? clamp((d - 3.3) * 0.22, 0, 3) : 6;
    input(s, "a", 1 / 30, {
      turn: clamp(error * 1.6 - v.yawV * 0.8, -1, 1),
      throttle: v.speed < desired - 0.15 ? 1 : -1,
      brake: v.speed > desired + 0.25 || (final && d < 4.4),
      interact: final && d < 4.4,
    });
  }
  assert.equal(
    w.stage,
    3,
    JSON.stringify({
      ferry: w.vehicles.ferry,
      target: s.players.a.target,
      gate: w.channelGate,
    }),
  );
  assert.equal(w.channelGate, s.level.gates);
  assert.equal(w.vehicles.ferry.heading, DOCK.heading);
  assert.equal(w.vehicles.truck.parentId, "ferry");
});

test("an authenticated returning helicopter pilot can regain safely frozen airborne controls", () => {
  const s = new ExpeditionSimulation(6);
  reachCrane(s);
  finishCrane(s);
  fixturePlayer(s, "a", HP.pad.x - 4, HP.pad.z);
  assert.equal(s.action("a", { type: "enter", vehicleId: "heli" }).ok, true);
  hold(s, "a", 1.8);
  input(s, "a", 8.4, {});
  input(s, "a", 7, { climb: 1 });
  const heli = s.world.vehicles.heli;
  assert.ok(!heli.heli!.onGround);
  s.disconnectPlayer("a");
  assert.equal(heli.owner, "");
  const height = heli.y;
  input(s, "b", 2, {});
  assert.equal(heli.y, height);
  s.reconnectPlayer("a");
  assert.equal(heli.owner, "a");
  assert.equal(s.players.a.vehicleId, "heli");
  input(s, "a", 1, { climb: 1 });
  assert.ok(heli.y > height);
});

test("stage-three passenger boards the stationary world-space truck before its driver without taking control", () => {
  const s = new ExpeditionSimulation(1);
  s.addPlayer("a");
  s.addPlayer("b");
  const w = s.world,
    d = s.level.depots[0];
  fixtureVehicle(s, "truck", roadX(1, d.z) + 6.5, d.z);
  hold(s);
  fixtureVehicle(s, "truck", GHAT_X + 0.45, s.survey.ferryZ + s.survey.parkRel);
  hold(s);
  const helm = worldPoint(
    w.vehicles.ferry,
    -2.12,
    1.16,
    -s.survey.half - 1.05 + 5.9,
  );
  fixturePlayer(s, "a", helm.x, helm.z);
  assert.equal(s.action("a", { type: "enter", vehicleId: "ferry" }).ok, true);
  for (const g of s.survey.gates) {
    fixtureVehicle(s, "ferry", g.x, g.z, -Math.PI / 2);
    settle(s);
  }
  fixtureVehicle(s, "ferry", DOCK.ferryX, DOCK.ferryZ, DOCK.heading);
  hold(s);
  assert.equal(w.stage, 3);
  const truck = w.vehicles.truck,
    position = { x: truck.x, y: truck.y, z: truck.z, heading: truck.heading };
  assert.equal(truck.parentId, "ferry");
  fixturePlayer(s, "b", truck.x, truck.z);
  assert.equal(
    s.action("b", { type: "passenger", vehicleId: "truck" }).ok,
    true,
  );
  assert.equal(truck.parentId, "");
  assert.equal(truck.owner, "");
  assert.equal(s.players.b.seat, 0);
  assert.equal(w.dockPhase, 1);
  input(s, "b", 1, { throttle: 1, turn: 1 });
  assert.deepEqual(
    { x: truck.x, y: truck.y, z: truck.z, heading: truck.heading },
    position,
  );
  assert.equal(truck.speed, 0);
  const passenger = seatPosition(truck, 0),
    driver = seatPosition(truck, -1);
  assert.ok(
    Math.abs(
      Math.hypot(passenger.x - driver.x, passenger.z - driver.z) - 1.04,
    ) < 1e-6,
  );
  assert.deepEqual(
    { x: s.players.b.x, y: s.players.b.y, z: s.players.b.z },
    passenger,
  );
  fixturePlayer(s, "a", truck.x, truck.z);
  assert.equal(s.action("a", { type: "enter", vehicleId: "truck" }).ok, true);
  assert.equal(truck.owner, "a");
  assert.equal(s.players.b.vehicleId, "truck");
  input(s, "a", 0.8, { throttle: 1 });
  assert.ok(Math.hypot(truck.x - position.x, truck.z - position.z) > 0.1);
  assert.equal(truck.parentId, "");
});

test("network crew seats use the rescue launch mesh anchors at any vessel heading", () => {
  const s = new ExpeditionSimulation(1),
    boat = s.world.vehicles.boat;
  Object.assign(boat, { x: 137, y: 0.3, z: -275, heading: -1.2 });
  // Read the original mesh definitions as the independent source of truth so
  // later model changes cannot silently leave network avatars on the wrong seat.
  const original = readFileSync(
    new URL("../src/graphics/proceduralAssets.ts", import.meta.url),
    "utf8",
  );
  const seats = original.split("const seatAnchors = [")[1].split("];")[0];
  const expected = [...seats.matchAll(/new THREE\.Vector3\(([^)]+)\)/g)].map(
    (m) => m[1].split(",").map(Number),
  );
  assert.equal(expected.length, 4);
  for (let i = 0; i < 4; i++)
    assert.deepEqual(
      seatPosition(boat, i),
      worldPoint(boat, expected[i][0], expected[i][1], expected[i][2]),
    );
  const driver = original
    .match(/driver\.position\.set\(([^)]+)\)/)![1]
    .split(",")
    .map(Number);
  assert.deepEqual(
    seatPosition(boat, -1),
    worldPoint(boat, driver[0], driver[1], driver[2]),
  );
});
