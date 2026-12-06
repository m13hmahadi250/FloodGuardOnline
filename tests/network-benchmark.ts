/** Measures actual inbound WebSocket message payloads with four SDK clients.
 * Run: node --import tsx tests/network-benchmark.ts
 * This is a local networking/simulation measurement, not a browser FPS test. */
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { startServer } from "../server/index";
import { FloodRoom } from "../server/rooms/FloodRoom";
import {
  PROTOCOL_VERSION,
  ROOM_TYPE,
  PLAYER_COLORS,
} from "../shared/networkTypes";

const running = await startServer({ port: 0, host: "127.0.0.1" });
const address = running.httpServer.address();
if (!address || typeof address === "string")
  throw new Error("No server address");
const endpoint = `ws://127.0.0.1:${address.port}`;
const profile = (i: number) => ({
  nickname: `Benchmark ${i + 1}`,
  appearance: i,
  color: PLAYER_COLORS[i],
  role: "rescue",
  protocolVersion: PROTOCOL_VERSION,
});
const rooms: Room[] = [];
const bytes: number[] = [0, 0, 0, 0];
const frames: number[] = [0, 0, 0, 0];
const ticks: number[] = [];
const until = async (fn: () => unknown) => {
  const limit = Date.now() + 5000;
  while (!fn()) {
    if (Date.now() > limit) throw new Error("Benchmark state timeout");
    await delay(10);
  }
};

try {
  const host = await new Client(endpoint).create(ROOM_TYPE, {
    ...profile(0),
    missionId: 2,
    capacity: 4,
    isPublic: false,
  });
  rooms.push(host);
  host.onMessage("*", () => {});
  for (let i = 1; i < 4; i++) {
    const room = await new Client(endpoint).joinById(host.roomId, profile(i));
    room.onMessage("*", () => {});
    rooms.push(room);
  }
  await until(() => host.state?.players?.size === 4);
  rooms.forEach((room) => room.send("ready", { ready: true }));
  await until(() =>
    [...host.state.players.values()].every((player: any) => player.ready),
  );
  host.send("start", {});
  await until(() => rooms.every((room) => room.state.phase === "playing"));
  const serverRoom = matchMaker.getLocalRoomById(host.roomId) as FloodRoom;
  const sim = serverRoom.simulation!;
  const originalTick = sim.tick.bind(sim);
  sim.tick = (dt) => {
    const start = performance.now();
    originalTick(dt);
    ticks.push(performance.now() - start);
  };
  for (let i = 0; i < rooms.length; i++) {
    const transport = rooms[i].connection.transport as unknown as {
      ws: WebSocket;
    };
    transport.ws.addEventListener("message", (event) => {
      bytes[i] +=
        typeof event.data === "string"
          ? Buffer.byteLength(event.data)
          : event.data.byteLength;
      frames[i]++;
    });
  }
  await delay(200); // Exclude initial schema/reflection/state synchronization.
  const measure = async (label: string, drive: boolean) => {
    bytes.fill(0);
    frames.fill(0);
    ticks.length = 0;
    const start = performance.now(),
      simulationStart = sim.world.elapsed;
    const gameJson = serverRoom.state.game;
    let gameChanges = 0;
    const track = () => {
      if (serverRoom.state.game !== gameJson) gameChanges++;
    };
    let sequence = 1;
    for (let sample = 0; sample < 60; sample++) {
      host.send("input", {
        seq: drive ? 1000 + sequence++ : sequence++,
        throttle: drive ? 1 : 0,
        turn: 0,
        brake: !drive,
        interact: false,
        run: false,
        climb: 0,
        strafe: 0,
      });
      await delay(50);
      track();
    }
    const seconds = (performance.now() - start) / 1000;
    const ordered = [...ticks].sort((a, b) => a - b);
    return {
      scenario: label,
      clients: rooms.length,
      wallSeconds: +seconds.toFixed(3),
      simulationSeconds: +(sim.world.elapsed - simulationStart).toFixed(3),
      incomingBytesPerSecondPerClient: bytes.map((value) =>
        Math.round(value / seconds),
      ),
      incomingMessagesPerSecondPerClient: frames.map(
        (value) => +(value / seconds).toFixed(2),
      ),
      simulationTicks: ticks.length,
      simulationTickMs: {
        p50: +ordered[Math.floor(ordered.length * 0.5)].toFixed(4),
        p95: +ordered[Math.floor(ordered.length * 0.95)].toFixed(4),
        max: +Math.max(...ordered).toFixed(4),
      },
      samplesWithChangedDiscreteGameJSON: gameChanges,
    };
  };
  const idle = await measure(
    "Mission 2: four crew seated, truck stationary",
    false,
  );
  const driving = await measure(
    "Mission 2: authoritative truck acceleration, four crew",
    true,
  );
  console.log(
    JSON.stringify(
      {
        measuredAt: new Date().toISOString(),
        runtime: process.version,
        measurement:
          "WebSocket message payload bytes only; excludes TCP/TLS framing and initial full state. Server and four SDK clients run in one local process. No GPU/FPS inference.",
        idle,
        driving,
      },
      null,
      2,
    ),
  );
} finally {
  await Promise.all(rooms.map((room) => room.leave().catch(() => 0)));
  await running.close();
}
