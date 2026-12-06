import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { startServer } from "../server/index";
import { FloodRoom } from "../server/rooms/FloodRoom";
import {
  PLAYER_COLORS,
  PROTOCOL_VERSION,
  ROOM_TYPE,
} from "../shared/networkTypes";
import type { GameInput } from "../shared/gameTypes";
import { PLACES } from "../shared/expeditionMap";
import { serverConfig } from "../server/config/config";

const makeProfile = (index = 0) => ({
  nickname: `Rescuer ${index + 1}`,
  appearance: index % 4,
  color: PLAYER_COLORS[index % 4],
  role: "rescue",
  protocolVersion: PROTOCOL_VERSION,
});
const options = (count = 4, missionId = 1) => ({
  ...makeProfile(),
  capacity: count,
  missionId,
  isPublic: true,
});
const neutral: Omit<GameInput, "seq"> = {
  throttle: 0,
  turn: 0,
  brake: false,
  interact: false,
  run: false,
  climb: 0,
  strafe: 0,
};

async function until(predicate: () => unknown, label: string, timeout = 5000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (predicate()) return;
    await delay(20);
  }
  assert.fail(`Timed out: ${label}`);
}
function listen(room: Room) {
  const errors: { code: string; message: string }[] = [];
  room.onMessage("*", (type, message) => {
    if (type === "error") errors.push(message);
  });
  return errors;
}
async function leave(rooms: Room[]) {
  await Promise.all(rooms.map((room) => room.leave().catch(() => 0)));
}

test(
  "real Colyseus HTTP/WebSocket room and gameplay integration",
  { timeout: 90000 },
  async (t) => {
    const running = await startServer({ port: 0, host: "127.0.0.1" });
    t.after(async () => running.close());
    const address = running.httpServer.address();
    assert.ok(address && typeof address !== "string");
    const base = `http://127.0.0.1:${address.port}`;
    const endpoint = base.replace("http:", "ws:");

    await t.test(
      "health, origin, payload and protocol validation",
      async () => {
        const health = await fetch(`${base}/health`).then((response) =>
          response.json(),
        );
        assert.equal(health.protocolVersion, PROTOCOL_VERSION);
        const rejected = await fetch(`${base}/matchmake/create/${ROOM_TYPE}`, {
          method: "POST",
          headers: {
            Origin: "https://untrusted.invalid",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(options()),
        });
        assert.equal(rejected.status, 403);
        const oversized = await fetch(`${base}/matchmake/create/${ROOM_TYPE}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...options(), padding: "x".repeat(5000) }),
        });
        assert.equal(oversized.status, 413);
        await assert.rejects(
          new Client(endpoint).create(ROOM_TYPE, {
            ...options(),
            protocolVersion: "incompatible",
          }),
          /VERSION_MISMATCH/,
        );
        await assert.rejects(
          new Client(endpoint).create(ROOM_TYPE, {
            ...options(),
            nickname: "x",
          }),
          /INVALID_NAME/,
        );
      },
    );

    await t.test(
      "public quick match, private room codes, readiness and host settings",
      async () => {
        const privateRoom = await new Client(endpoint).create(ROOM_TYPE, {
          ...options(),
          isPublic: false,
        });
        listen(privateRoom);
        await until(() => privateRoom.state?.code, "private initial state");
        assert.match(privateRoom.roomId, /^FLOOD-[A-Z2-9]{6}$/);
        await assert.rejects(
          new Client(endpoint).join(ROOM_TYPE, makeProfile(1)),
        );
        const guest = await new Client(endpoint).joinById(
          privateRoom.roomId,
          makeProfile(1),
        );
        const guestErrors = listen(guest);
        await until(
          () => privateRoom.state.players.size === 2,
          "private code join",
        );
        guest.send("settings", { missionId: 3, capacity: 4, isPublic: true });
        await until(
          () => guestErrors.some((error) => error.code === "HOST_ONLY"),
          "host permission check",
        );
        assert.equal(privateRoom.state.missionId, 1);
        privateRoom.send("settings", {
          missionId: 2,
          capacity: 3,
          isPublic: true,
        });
        await until(
          () => guest.state.missionId === 2 && guest.state.isPublic,
          "shared lobby settings",
        );
        const matched = await new Client(endpoint).join(
          ROOM_TYPE,
          makeProfile(2),
        );
        listen(matched);
        assert.equal(matched.roomId, privateRoom.roomId);
        const hostErrors = listen(privateRoom);
        privateRoom.send("start", {});
        await until(
          () => hostErrors.some((error) => error.code === "TEAM_NOT_READY"),
          "ready gate",
        );
        await leave([privateRoom, guest, matched]);
        await until(
          () => !matchMaker.getLocalRoomById(privateRoom.roomId),
          "empty lobby cleanup",
        );
      },
    );

    for (const count of [2, 3, 4])
      await t.test(
        `${count} clients share authority, vehicle ownership, motion and restart${count === 3 ? " with simulated 150 ms round-trip delay" : ""}`,
        async () => {
          if (count === 3) running.server.simulateLatency(150);
          const host = await new Client(endpoint).create(
            ROOM_TYPE,
            options(count),
          );
          const rooms = [host];
          const errors = new Map<string, { code: string; message: string }[]>();
          errors.set(host.sessionId, listen(host));
          try {
            for (let index = 1; index < count; index++) {
              const room = await new Client(endpoint).joinById(
                host.roomId,
                makeProfile(index),
              );
              errors.set(room.sessionId, listen(room));
              rooms.push(room);
            }
            await until(
              () => rooms.every((room) => room.state?.players?.size === count),
              "all player identities",
            );
            await assert.rejects(
              new Client(endpoint).joinById(host.roomId, makeProfile(4)),
              /locked|full|available/i,
            );
            for (const room of rooms) room.send("ready", { ready: true });
            await until(
              () =>
                [...host.state.players.values()].every(
                  (player: any) => player.ready,
                ),
              "all ready",
            );
            host.send("start", {});
            await until(
              () =>
                rooms.every(
                  (room) =>
                    room.state.phase === "playing" &&
                    room.state.vehicles.size >= 4,
                ),
              "synchronized mission start",
            );
            assert.equal(JSON.parse(host.state.game).stage, 0);
            assert.equal(
              new Set(rooms.map((room) => room.state.round)).size,
              1,
            );
            // The initial convoy seats the crew in the original truck. Step out, then
            // race for its driver seat to exercise an actual ownership transfer.
            host.send("action", { type: "exit" });
            rooms[1].send("action", { type: "exit" });
            await until(
              () =>
                !host.state.vehicles.get("truck").owner &&
                !host.state.players.get(rooms[1].sessionId).vehicleId,
              "exit initial convoy seats",
            );
            // Competing drivers request the same real truck. Only one request may win.
            host.send("action", { type: "enter", vehicleId: "truck" });
            rooms[1].send("action", { type: "enter", vehicleId: "truck" });
            await until(
              () => Boolean(host.state.vehicles.get("truck").owner),
              "truck claim",
            );
            const ownerId = host.state.vehicles.get("truck").owner;
            const driver = rooms.find((room) => room.sessionId === ownerId)!;
            assert.ok(driver);
            await until(
              () =>
                rooms.every(
                  (room) => room.state.vehicles.get("truck").owner === ownerId,
                ),
              "ownership replication",
            );
            assert.equal(
              [...host.state.players.values()].filter(
                (player: any) =>
                  player.vehicleId === "truck" && player.seat === -1,
              ).length,
              1,
            );
            const start = {
              x: host.state.vehicles.get("truck").x,
              z: host.state.vehicles.get("truck").z,
            };
            for (let sequence = 1; sequence <= 14; sequence++) {
              driver.send("input", { ...neutral, seq: sequence, throttle: 1 });
              await delay(50);
            }
            await until(
              () =>
                Math.hypot(
                  host.state.vehicles.get("truck").x - start.x,
                  host.state.vehicles.get("truck").z - start.z,
                ) > 0.2,
              "authoritative driving",
            );
            driver.send("input", { ...neutral, seq: 15, brake: true });
            await delay(150);
            const serverRoom = matchMaker.getLocalRoomById(
              host.roomId,
            ) as FloodRoom;
            assert.equal(
              serverRoom.simulation!.world.vehicles.truck.owner,
              ownerId,
            );
            for (const room of rooms)
              assert.ok(
                Math.hypot(
                  room.state.vehicles.get("truck").x -
                    host.state.vehicles.get("truck").x,
                  room.state.vehicles.get("truck").z -
                    host.state.vehicles.get("truck").z,
                ) < 1,
                "clients observe same truck",
              );
            const outsider = rooms.find((room) => room !== driver)!;
            outsider.send("input", {
              ...neutral,
              seq: 500,
              throttle: Number.NaN,
              x: 1000000,
              done: true,
              sheltered: [1, 2, 3],
            });
            await until(
              () =>
                errors
                  .get(outsider.sessionId)!
                  .some((error) => error.code === "INVALID_INPUT"),
              "malformed control rejection",
            );
            assert.equal(serverRoom.simulation!.world.done, false);
            assert.equal(serverRoom.simulation!.world.S.sheltered.length, 0);
            outsider.send("action", { type: "enter", vehicleId: "heli" });
            await until(
              () =>
                errors
                  .get(outsider.sessionId)!
                  .some((error) => error.code === "ACTION_DENIED"),
              "distant vehicle denial",
            );
            const previousRound = host.state.round;
            host.send("restart", {});
            await until(
              () =>
                rooms.every(
                  (room) =>
                    room.state.round === previousRound + 1 &&
                    room.state.simTime < 2,
                ),
              "shared mission restart",
            );
            assert.ok(
              rooms.every(
                (room) =>
                  room.state.vehicles.get("truck").owner === host.sessionId,
              ),
            );
            assert.ok(
              rooms.every(
                (room) => JSON.parse(room.state.game).S.sheltered.length === 0,
              ),
            );
          } finally {
            await leave(rooms);
            if (count === 3) running.server.simulateLatency(0);
          }
          await until(
            () => !matchMaker.getLocalRoomById(host.roomId),
            "finished room disposal",
          );
        },
      );

    await t.test(
      "two clients replicate cargo delivery, duplicate-safe rescue and the same success from a server-side checkpoint fixture",
      async () => {
        const host = await new Client(endpoint).create(
          ROOM_TYPE,
          options(2, 2),
        );
        const guest = await new Client(endpoint).joinById(
          host.roomId,
          makeProfile(1),
        );
        listen(host);
        listen(guest);
        try {
          await until(
            () => host.state?.players?.size === 2,
            "rescue clients joined",
          );
          host.send("ready", { ready: true });
          guest.send("ready", { ready: true });
          await until(
            () =>
              [...host.state.players.values()].every(
                (player: any) => player.ready,
              ),
            "rescue clients ready",
          );
          host.send("start", {});
          await until(
            () => guest.state.phase === "playing",
            "rescue mission running",
          );
          const room = matchMaker.getLocalRoomById(host.roomId) as FloodRoom;
          const sim = room.simulation!;
          const world = sim.world;
          // Fixture setup is exclusively in the test process. There is deliberately
          // no teleport, checkpoint-write, cargo-write or completion network command.
          // The renderer-independent mission tests cover the preceding convoy stages.
          sim.action(host.sessionId, { type: "exit" });
          sim.action(guest.sessionId, { type: "exit" });
          world.stage = 5;
          world.S.released = true;
          world.S.boatAfloat = true;
          const fixture = sim as unknown as {
            detachVehicle(id: string): void;
            detachItem(id: string): void;
            placeOnBoat(item: (typeof world.items)[string]): boolean;
          };
          fixture.detachVehicle("boat");
          fixture.detachItem("boat");
          Object.assign(world.vehicles.boat, {
            active: true,
            parentId: "",
            x: PLACES.A.x,
            y: 0,
            z: PLACES.A.z + 4.4,
            heading: 0,
            speed: 0,
            lat: 0,
          });
          world.items.boat.loc = "gone";
          for (const item of Object.values(world.items))
            if (item.id !== "boat")
              assert.equal(fixture.placeOnBoat(item), true);
          Object.assign(sim.players[host.sessionId], {
            x: world.vehicles.boat.x,
            y: 1.16,
            z: world.vehicles.boat.z + 1,
          });
          Object.assign(sim.players[guest.sessionId], {
            x: world.vehicles.boat.x + 3,
            y: 1.16,
            z: world.vehicles.boat.z + 1,
          });
          host.send("action", { type: "enter", vehicleId: "boat" });
          await until(
            () => guest.state.vehicles.get("boat").owner === host.sessionId,
            "real boat ownership after checkpoint",
          );
          let sequence = 1;
          const hold = async (seconds: number) => {
            for (let i = 0; i < Math.ceil(seconds * 20); i++) {
              host.send("input", {
                ...neutral,
                seq: sequence++,
                brake: true,
                interact: true,
              });
              // The other client simultaneously attempts E; without ownership it
              // cannot reserve another copy of a villager or deliver cargo twice.
              guest.send("input", {
                ...neutral,
                seq: sequence++,
                brake: true,
                interact: true,
              });
              await delay(50);
            }
            host.send("input", { ...neutral, seq: sequence++, brake: true });
            guest.send("input", { ...neutral, seq: sequence++, brake: true });
            await delay(100);
          };
          await hold(2.7);
          await until(
            () => JSON.parse(guest.state.game).S.delivered.lifejackets === 2,
            "lifejackets delivered on both clients",
          );
          assert.equal(
            [...guest.state.items.values()].filter(
              (item: any) => item.kind === "lifejackets" && item.loc === "gone",
            ).length,
            2,
          );
          await hold(3.4);
          await until(
            () => JSON.parse(guest.state.game).S.aboard.length === 2,
            "shared family boarding",
          );
          await hold(0.3); // Repeated E must not duplicate the boarded family.
          assert.deepEqual(JSON.parse(guest.state.game).S.aboard, [0, 1]);
          assert.equal(new Set(JSON.parse(guest.state.game).S.aboard).size, 2);
          // Move only the authoritative fixture between landings. Clients still
          // perform normal held interaction inputs and receive real schema patches.
          Object.assign(world.vehicles.boat, {
            x: PLACES.CLINIC.x,
            z: PLACES.CLINIC.z + 4.4,
            speed: 0,
            lat: 0,
          });
          await hold(2.7);
          await until(
            () => JSON.parse(guest.state.game).S.delivered.food === 2,
            "dry food delivered",
          );
          Object.assign(world.vehicles.boat, {
            x: PLACES.SCHOOL.x - 4,
            z: PLACES.SCHOOL.z,
            speed: 0,
            lat: 0,
          });
          await hold(1.8);
          await until(
            () =>
              host.state.phase === "success" && guest.state.phase === "success",
            "shared operation success",
          );
          const hostFacts = JSON.parse(host.state.game).S;
          const guestFacts = JSON.parse(guest.state.game).S;
          assert.deepEqual(guestFacts, hostFacts);
          assert.deepEqual(guestFacts.sheltered, [0, 1]);
          assert.deepEqual(guestFacts.aboard, []);
          assert.equal(guestFacts.delivered.lifejackets, 2);
          assert.equal(guestFacts.delivered.food, 2);
          // A completed room should stop serializing/sending a timestamp-only
          // world at 20 Hz, while retaining the authoritative final result.
          const finishedTimestamp = room.state.serverTime;
          const finishedFacts = room.state.game;
          await delay(180);
          assert.equal(room.state.serverTime, finishedTimestamp);
          assert.equal(room.state.game, finishedFacts);
        } finally {
          await leave([host, guest]);
        }
        await until(
          () => !matchMaker.getLocalRoomById(host.roomId),
          "completed rescue room cleanup",
        );
      },
    );

    await t.test(
      "disconnect releases controls, migrates host and reconnects the same session",
      async () => {
        const first = new Client(endpoint);
        const host = await first.create(ROOM_TYPE, options());
        const guest = await new Client(endpoint).joinById(
          host.roomId,
          makeProfile(1),
        );
        listen(host);
        listen(guest);
        const rooms = [host, guest];
        try {
          await until(
            () => host.state?.players?.size === 2,
            "reconnect test joined",
          );
          host.send("ready", { ready: true });
          guest.send("ready", { ready: true });
          await until(
            () =>
              [...host.state.players.values()].every(
                (player: any) => player.ready,
              ),
            "reconnect test ready",
          );
          host.send("start", {});
          await until(
            () => guest.state.phase === "playing",
            "reconnect test running",
          );
          host.send("action", { type: "enter", vehicleId: "truck" });
          await until(
            () => guest.state.vehicles.get("truck").owner === host.sessionId,
            "reconnect test owner",
          );
          const sessionId = host.sessionId;
          const token = host.reconnectionToken;
          host.reconnection.enabled = false;
          host.connection.close(1000);
          await until(
            () => guest.state.players.get(sessionId)?.connected === false,
            "drop notification",
          );
          assert.equal(guest.state.hostId, guest.sessionId);
          assert.equal(guest.state.vehicles.get("truck").owner, "");
          const restored = await new Client(endpoint).reconnect(token);
          listen(restored);
          rooms.push(restored);
          await until(
            () =>
              restored.state?.phase === "playing" &&
              guest.state.players.get(sessionId)?.connected === true,
            "session restoration",
          );
          assert.equal(restored.sessionId, sessionId);
          assert.equal(restored.state.players.size, 2);
          assert.equal(restored.state.round, guest.state.round);
          assert.equal(restored.state.vehicles.get("truck").owner, sessionId);
          assert.equal(restored.state.vehicles.get("truck").throttle, 0);
          await assert.rejects(
            new Client(endpoint).reconnect(token),
            /expired|invalid|seat|already/i,
          );
          guest.send("kick", { sessionId });
          await until(
            () => guest.state.players.size === 1,
            "host kick clears reserved ownership",
          );
          assert.equal(guest.state.hostId, guest.sessionId);
        } finally {
          await leave(rooms);
        }
        await until(
          () => !matchMaker.getLocalRoomById(host.roomId),
          "reconnected room cleanup",
        );
      },
    );

    await t.test(
      "expired reconnection seats clean up an abandoned room",
      async () => {
        const originalGrace = serverConfig.reconnectionSeconds;
        serverConfig.reconnectionSeconds = 1; // Short test-only grace; production default is 30 seconds.
        const host = await new Client(endpoint).create(ROOM_TYPE, options());
        listen(host);
        const token = host.reconnectionToken;
        host.reconnection.enabled = false;
        host.connection.close(1000);
        try {
          await until(
            () => !matchMaker.getLocalRoomById(host.roomId),
            "grace expiry disposes room",
            4000,
          );
          await assert.rejects(new Client(endpoint).reconnect(token));
        } finally {
          serverConfig.reconnectionSeconds = originalGrace;
        }
      },
    );

    await t.test(
      "heartbeat replies do not prevent an inactive lobby from expiring",
      async () => {
        const host = await new Client(endpoint).create(ROOM_TYPE, options());
        const errors = listen(host);
        host.reconnection.enabled = false;
        await until(() => host.state?.players?.size === 1, "idle lobby joined");
        const room = matchMaker.getLocalRoomById(host.roomId) as FloodRoom;
        // Age the server-side lobby fixture; no client can write this timestamp.
        (room as unknown as { lastActivity: number }).lastActivity =
          Date.now() - serverConfig.lobbyMinutes * 60000 - 1000;
        let pong = false;
        host.onMessage("pong", () => {
          pong = true;
        });
        host.send("ping", { at: Date.now() });
        await until(() => pong, "heartbeat still answered");
        let closeCode = 0;
        host.onLeave((code) => {
          closeCode = code;
        });
        // Advance the public room clock to run the real scheduled idle check.
        room.clock.currentTime -= 31000;
        room.clock.tick();
        await until(
          () => closeCode !== 0,
          "inactive lobby expires despite heartbeat",
        );
        assert.equal(closeCode, 4012);
        assert.ok(errors.some((error) => error.code === "ROOM_EXPIRED"));
        await until(
          () => !matchMaker.getLocalRoomById(host.roomId),
          "expired idle lobby cleanup",
        );
      },
    );

    await t.test(
      "server shutdown reports termination and closes connected rooms",
      async () => {
        const host = await new Client(endpoint).create(ROOM_TYPE, options());
        const errors = listen(host);
        host.reconnection.enabled = false;
        await until(
          () => host.state?.players?.size === 1,
          "shutdown room joined",
        );
        let closeCode = 0;
        host.onLeave((code) => {
          closeCode = code;
        });
        await running.close();
        await until(() => closeCode !== 0, "server close reaches client");
        assert.equal(closeCode, 4014);
        assert.ok(errors.some((error) => error.code === "SERVER_RESTART"));
      },
    );
  },
);
