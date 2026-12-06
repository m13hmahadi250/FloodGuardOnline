import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { TeamCoordinator } from "../server/services/teamCoordinator";
import { teamChat, teamCommand, teamMarker, teamTask } from "../server/validation/messages";
import { ExpeditionSimulation } from "../shared/expeditionSimulation";
import { TEAM_COMMANDS, TEAM_LIMITS, readCoordination } from "../shared/coordination";
import { PLAYER_COLORS, PROTOCOL_VERSION, ROOM_TYPE, type LobbyPlayer } from "../shared/networkTypes";
import { PLACES, ROAD_STYLES, roadX } from "../shared/expeditionMap";
import { ZERO_INPUT } from "../shared/gameTypes";
import { startServer } from "../server/index";
import { FloodRoom } from "../server/rooms/FloodRoom";

const profile = (i: number) => ({ nickname: `Crew ${i + 1}`, appearance: i, color: PLAYER_COLORS[i], role: ["driver", "rescue", "crane", "ferry"][i] as LobbyPlayer["role"], protocolVersion: PROTOCOL_VERSION });
function fixture(count = 4, mission = 2) {
  const sim = new ExpeditionSimulation(mission);
  const crew = Array.from({ length: count }, (_, i) => { const p = sim.addPlayer(`p${i}`); return { ...profile(i), id: p.id, connected: true, x: p.x, z: p.z }; });
  sim.world.round = 1;
  const coordinator = new TeamCoordinator();
  coordinator.sync(sim.world, crew);
  return { sim, crew, coordinator };
}

for (const count of [2, 3, 4]) test(`${count}-crew planner distributes real work without adding mandatory player or role gates`, () => {
  const { sim, crew, coordinator } = fixture(count);
  assert.equal(coordinator.state.crewSize, count);
  const assignments = coordinator.state.tasks.filter(t => t.status === "assigned");
  assert.equal(new Set(assignments.map(t => t.assignedTo)).size, count);
  assert.ok(assignments.every(t => t.assignedTo && crew.some(p => p.id === t.assignedTo)));
  assert.ok(assignments.some(t => t.kind === "transport"));
  assert.ok(assignments.some(t => t.kind === "supply"));
  assert.deepEqual(sim.world.depots, [false, false], "task assignment cannot collect cargo");
  const ids = coordinator.state.tasks.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(coordinator.state.tasks.filter(t => t.kind === "navigation" || t.kind === "spotting").every(t => t.optional));
});

test("task acceptance, host assignment, role changes and disconnect reassignment preserve authority", () => {
  const { sim, crew, coordinator } = fixture();
  const task = coordinator.state.tasks.find(t => t.id === "depot:0")!;
  assert.throws(() => coordinator.taskRequest("p1", "p0", { action: "assign", taskId: task.id, playerId: "p2" }), /Only the host/);
  coordinator.taskRequest("p0", "p0", { action: "assign", taskId: task.id, playerId: "p2" });
  coordinator.taskRequest("p2", "p0", { action: "accept", taskId: task.id });
  assert.equal(task.status, "accepted");
  assert.throws(() => coordinator.taskRequest("p2", "p0", { action: "complete", taskId: task.id }), /not verified/);
  assert.equal(sim.world.depots[0], false);
  crew[2].role = "pilot";
  coordinator.sync(sim.world, crew);
  assert.equal(coordinator.state.tasks.find(t => t.id === task.id)!.assignedTo, "p2", "an accepted job survives a preference change");
  crew[2].connected = false; sim.disconnectPlayer("p2");
  coordinator.sync(sim.world, crew);
  assert.ok(coordinator.state.tasks.filter(t => t.status !== "complete").every(t => t.assignedTo !== "p2"));
  assert.equal(coordinator.state.crewSize, 3);
  sim.world.depots[0] = true; // Server-only evidence fixture; no network message sets it.
  coordinator.sync(sim.world, crew);
  assert.equal(coordinator.state.tasks.find(t => t.id === task.id)!.status, "complete");
  for (const p of crew.slice(1)) { p.connected = false; sim.disconnectPlayer(p.id); }
  coordinator.sync(sim.world, crew);
  assert.equal(coordinator.state.crewSize, 1);
  sim.setInput("p0", { ...ZERO_INPUT, seq: 1, throttle: 1 });
  const start = sim.world.elapsed; sim.tick(1 / 30);
  assert.ok(sim.world.elapsed > start, "one remaining crew member continues the existing mission");
});

test("optional reports verify real position and never alter rescue, cargo or success", () => {
  const { sim, crew, coordinator } = fixture(2);
  const task = coordinator.state.tasks.find(t => t.id === "support:0:route")!;
  coordinator.taskRequest("p0", "p0", { action: "assign", taskId: task.id, playerId: "p1" });
  coordinator.taskRequest("p1", "p0", { action: "accept", taskId: task.id });
  const before = JSON.stringify(sim.world.S);
  assert.throws(() => coordinator.command("p1", { key: "complete", taskId: task.id }), /already verified/);
  assert.throws(() => coordinator.taskRequest("p1", "p0", { action: "complete", taskId: task.id }), /not verified/);
  Object.assign(sim.players.p1, { x: task.target.x, z: task.target.z });
  coordinator.taskRequest("p1", "p0", { action: "complete", taskId: task.id });
  assert.equal(task.status, "complete");
  assert.equal(coordinator.command("p1", { key: "complete", taskId: task.id }).key, "complete");
  assert.equal(JSON.stringify(sim.world.S), before);
  assert.equal(sim.world.done, false);
  coordinator.sync(sim.world, crew);
  sim.world.done = true; sim.world.success = true; sim.world.S.sheltered = [0, 1]; sim.world.S.delivered = { food: 2 };
  coordinator.sync(sim.world, crew);
  assert.equal(coordinator.state.summary?.rescued, 2);
  assert.equal(coordinator.state.summary?.delivered, 2);
  assert.equal(coordinator.state.summary?.optionalTasks, 1);
  coordinator.reset(2);
  assert.equal(coordinator.state.tasks.length, 0);
  assert.equal(coordinator.state.summary, null);
});

test("19 preset commands and bounded plain text/marker/task validation reject forged payloads", () => {
  assert.equal(Object.keys(TEAM_COMMANDS).length, 19);
  for (const key of Object.keys(TEAM_COMMANDS)) assert.equal(teamCommand({ key }).key, key);
  for (const value of [{ key: "__proto__" }, { key: "unknown" }, { key: "help", targetPlayerId: "<script>" }]) assert.throws(() => teamCommand(value));
  assert.equal(teamChat({ text: "  দল প্রস্তুত <b>ready</b>\u202e  " }), "দল প্রস্তুত bready/b");
  assert.throws(() => teamChat({ text: "x".repeat(161) }));
  assert.throws(() => teamChat({ text: "\u0000\u202e" }));
  assert.throws(() => teamMarker({ kind: "danger", x: Infinity, z: 0 }));
  assert.throws(() => teamMarker({ kind: "danger", x: 999999, z: 0 }));
  assert.throws(() => teamTask({ action: "award", taskId: "depot:0" }));
  const value = teamMarker({ kind: "pickup", x: 12.345, z: -34.567, expiresAt: Infinity, playerId: "forged" });
  assert.deepEqual(value, { kind: "pickup", x: 12.3, z: -34.6 });
});

test("shared chat history, ping expiry, per-player caps and disconnect cleanup stay bounded", () => {
  const { sim, crew, coordinator } = fixture(4), now = Date.now();
  for (let i = 0; i < 40; i++) coordinator.chat("p0", `Message ${i}`, now + i);
  assert.equal(coordinator.state.messages.length, TEAM_LIMITS.messages);
  for (let i = 0; i < 10; i++) coordinator.marker("p0", { kind: "waypoint", x: i, z: 0 }, now + i);
  coordinator.marker("p1", { kind: "help", x: 2, z: 0 }, now);
  assert.equal(coordinator.state.markers.filter(m => m.playerId === "p0").length, 2);
  assert.equal(coordinator.state.markers.length, 3);
  assert.throws(() => coordinator.command("p0", { key: "help", targetPlayerId: "missing" }), /Reconnect/);
  crew[0].connected = false; sim.disconnectPlayer("p0"); coordinator.sync(sim.world, crew, now + 100);
  assert.ok(coordinator.state.markers.every(m => m.playerId !== "p0"));
  coordinator.sync(sim.world, crew, now + TEAM_LIMITS.markerLifetimeMs + 100);
  assert.equal(coordinator.state.markers.length, 0);
  const text = coordinator.sync(sim.world, crew, now + TEAM_LIMITS.markerLifetimeMs + 110);
  assert.ok(readCoordination(text));
});

function driveInputs(sim: ExpeditionSimulation, ids: string[], seconds: number, holding: string[]) {
  for (let i = 1; i <= Math.ceil(seconds * 30); i++) {
    for (const id of ids) sim.setInput(id, { ...ZERO_INPUT, seq: sim.players[id].ack + 1, brake: true, interact: holding.includes(id) });
    sim.tick(1 / 30);
  }
}
test("a passenger loads actual depot supplies while the driver retains controls", () => {
  const { sim } = fixture(2, 1), truck = sim.world.vehicles.truck, depot = sim.level.depots[0];
  Object.assign(truck, { x: roadX(1, depot.z) + ROAD_STYLES[0].half - 2.5, z: depot.z, speed: 0, lat: 0 });
  driveInputs(sim, ["p0", "p1"], 1.6, ["p1"]);
  assert.equal(sim.world.depots[0], true);
  assert.equal(sim.world.stage, 1);
  assert.equal(truck.owner, "p0");
  const count = Object.values(sim.world.items).filter(i => i.depot === 0 && i.loc === "truck").length;
  assert.equal(count, 1);
  driveInputs(sim, ["p0", "p1"], 2, ["p0", "p1"]);
  assert.equal(Object.values(sim.world.items).filter(i => i.depot === 0 && i.loc === "truck").length, count);
});

function boatFixture(count: number) {
  const { sim } = fixture(count, 1), w = sim.world;
  for (const id of Object.keys(sim.players)) sim.action(id, { type: "exit" });
  w.stage = 5; w.S.released = true; w.S.boatAfloat = true;
  const internal = sim as unknown as { detachVehicle(id: string): void; detachItem(id: string): void };
  internal.detachVehicle("boat"); internal.detachItem("boat");
  Object.assign(w.vehicles.boat, { x: PLACES.A.x, y: 0, z: PLACES.A.z + 4.4, heading: 0, speed: 0, lat: 0, active: true, parentId: "" });
  w.items.boat.loc = "gone";
  for (const [index, p] of Object.values(sim.players).entries()) {
    Object.assign(p, { x: w.vehicles.boat.x + 2, y: 1.16, z: w.vehicles.boat.z });
    assert.equal(sim.action(p.id, { type: index ? "passenger" : "enter", vehicleId: "boat" }).ok, true);
  }
  return sim;
}
test("passenger rescue and shelter handover use real capacity, shared NPC facts and exclusive helm", () => {
  const sim = boatFixture(2), w = sim.world;
  driveInputs(sim, ["p0", "p1"], 3.5, ["p1"]);
  assert.deepEqual(w.S.aboard, [0, 1]);
  assert.equal(w.vehicles.boat.owner, "p0");
  driveInputs(sim, ["p0", "p1"], .2, []);
  Object.assign(w.vehicles.boat, { x: PLACES.SCHOOL.x - 4, z: PLACES.SCHOOL.z, speed: 0, lat: 0 });
  driveInputs(sim, ["p0", "p1"], 1.8, ["p1"]);
  assert.deepEqual(w.S.sheltered, [0, 1]);
  assert.equal(w.success, true);
});
test("four-player rescue requires actual free NPC places; a bank crew member then assists without duplication", () => {
  const sim = boatFixture(4), ids = Object.keys(sim.players), w = sim.world;
  driveInputs(sim, ids, 3.5, ["p1", "p2"]);
  assert.equal(w.S.aboard.length, 0, "three crew passenger seats leave only one NPC place");
  assert.equal(sim.action("p3", { type: "exit" }).ok, true);
  Object.assign(sim.players.p3, { x: PLACES.A.x, y: 1.16, z: PLACES.A.z + .4 });
  driveInputs(sim, ids, .2, []);
  driveInputs(sim, ids, 3.5, ["p1", "p2", "p3"]);
  assert.deepEqual(w.S.aboard, [0, 1]);
  assert.equal(new Set(w.S.aboard).size, 2);
  assert.equal(w.vehicles.boat.owner, "p0");
});

async function until(fn: () => unknown, label: string) { const end = Date.now() + 6000; while (!fn()) { if (Date.now() > end) assert.fail(label); await delay(20); } }
test("real 2/3/4-client rooms replicate plans, task authority, bounded chat and disconnect reassignment", { timeout: 40000 }, async t => {
  const running = await startServer({ port: 0, host: "127.0.0.1" });
  t.after(() => running.close());
  const address = running.httpServer.address(); assert.ok(address && typeof address !== "string");
  const endpoint = `ws://127.0.0.1:${address.port}`;
  for (const count of [2, 3, 4]) await t.test(`${count} connected crew`, async () => {
    const rooms: Room[] = [], errors: string[] = [];
    try {
      const host = await new Client(endpoint).create(ROOM_TYPE, { ...profile(0), missionId: 2, capacity: count, isPublic: false }); rooms.push(host);
      host.onMessage("*", (type, payload) => { if (type === "error") errors.push(payload.code); });
      for (let i = 1; i < count; i++) { const room = await new Client(endpoint).joinById(host.roomId, profile(i)); rooms.push(room); room.onMessage("*", (type, payload) => { if (type === "error") errors.push(payload.code); }); }
      await until(() => rooms.every(r => r.state?.players?.size === count), "joined");
      rooms.forEach(r => r.send("ready", { ready: true }));
      await until(() => [...host.state.players.values()].every((p: any) => p.ready), "ready"); host.send("start", {});
      await until(() => rooms.every(r => readCoordination(r.state?.coordination)?.crewSize === count && readCoordination(r.state?.coordination)!.tasks.length > 0), "shared planner");
      const first = readCoordination(host.state.coordination)!;
      assert.equal(new Set(first.tasks.filter(t => t.assignedTo).map(t => t.assignedTo)).size, count);
      const task = first.tasks.find(t => !t.optional && t.status !== "complete")!;
      rooms[1].send("teamTask", { action: "assign", taskId: task.id, playerId: host.sessionId });
      await until(() => errors.includes("HOST_ONLY"), "host task permission");
      host.send("teamTask", { action: "assign", taskId: task.id, playerId: rooms[1].sessionId });
      await until(() => readCoordination(rooms[1].state.coordination)?.tasks.find(t => t.id === task.id)?.assignedTo === rooms[1].sessionId, "assignment replicates");
      rooms[1].send("teamTask", { action: "accept", taskId: task.id });
      rooms[1].send("teamTask", { action: "complete", taskId: task.id, done: true, sheltered: [0, 1] });
      await until(() => errors.includes("TASK_NOT_COMPLETE"), "forged progress rejected");
      const serverRoom = matchMaker.getLocalRoomById(host.roomId) as FloodRoom;
      assert.equal(serverRoom.simulation!.world.done, false); assert.deepEqual(serverRoom.simulation!.world.S.sheltered, []);
      host.send("teamChat", { text: "Shared supply check" });
      await until(() => rooms.every(r => readCoordination(r.state.coordination)?.messages.some(m => m.text === "Shared supply check")), "chat shared");
      host.send("teamCommand", { key: "supplies", targetPlayerId: rooms[1].sessionId, taskId: task.id });
      await until(() => rooms.every(r => readCoordination(r.state.coordination)?.messages.some(m => m.key === "supplies" && m.targetPlayerId === rooms[1].sessionId)), "targeted command");
      rooms[1].send("teamMarker", { kind: "help", x: 10, z: 20 });
      await until(() => rooms.every(r => readCoordination(r.state.coordination)?.markers.length === 1), "marker shared");
      host.send("teamChat", { text: "one more" }); host.send("teamChat", { text: "over budget" });
      await until(() => errors.includes("RATE_LIMIT"), "chat rate bound");
      const dropped = rooms.at(-1)!, token = dropped.reconnectionToken, droppedId = dropped.sessionId;
      dropped.reconnection.enabled = false; dropped.connection.close(1000);
      await until(() => readCoordination(host.state.coordination)?.crewSize === count - 1, "disconnect planner");
      assert.ok(readCoordination(host.state.coordination)!.tasks.filter(t => t.status !== "complete").every(t => t.assignedTo !== droppedId));
      const restored = await new Client(endpoint).reconnect(token); restored.onMessage("*", () => {}); rooms.push(restored);
      await until(() => readCoordination(restored.state?.coordination)?.crewSize === count, "reconnected plan");
      assert.equal(restored.sessionId, droppedId);
    } finally { await Promise.all(rooms.map(r => r.leave().catch(() => {}))); }
  });
});
