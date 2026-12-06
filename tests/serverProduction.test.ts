import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { readServerConfig, serverConfig } from "../server/config/config";
import { resolveClientAddress, normalizeClientAddress } from "../server/services/clientAddress";
import { RateLimiter } from "../server/services/rateLimiter";
import { startServer } from "../server/index";
import { ROOM_TYPE, PROTOCOL_VERSION, PLAYER_COLORS } from "../shared/networkTypes";
import { createAuthContext } from "@colyseus/core";
import type { IncomingMessage } from "node:http";

test("production configuration requires exact secure origins and valid proxy bounds", () => {
  const base = { NODE_ENV: "production", ALLOWED_ORIGINS: "https://floodguardbd.vercel.app" };
  const config = readServerConfig({ ...base, TRUST_PROXY_HOPS: "1", PORT: "10000" });
  assert.deepEqual(config.allowedOrigins, ["https://floodguardbd.vercel.app"]);
  assert.equal(config.trustProxyHops, 1);
  assert.equal(config.port, 10000);
  for (const origin of ["", "   ", " , ", "*", "https://*.example.com", "https://example.com/", "https://example.com/path", "http://example.com", "https://example.com?x=1"])
    assert.throws(() => readServerConfig({ ...base, ALLOWED_ORIGINS: origin }));
  assert.doesNotThrow(() => readServerConfig({ ...base, ALLOWED_ORIGINS: "http://127.0.0.1:3000" }));
  assert.throws(() => readServerConfig({ ...base, TRUST_PROXY_HOPS: "-1" }));
  assert.throws(() => readServerConfig({ ...base, TRUST_PROXY_HOPS: "9" }));
  assert.throws(() => readServerConfig({ ...base, PUBLIC_ADDRESS: "wss://example.com" }));
  assert.equal(readServerConfig({ ...base, PUBLIC_ADDRESS: "example.com:443" }).publicAddress, "example.com:443");
});

test("proxy resolution ignores spoofed headers unless exact ingress hops are trusted", () => {
  assert.equal(resolveClientAddress("::ffff:127.0.0.1", "198.51.100.77", 0), "127.0.0.1");
  assert.equal(resolveClientAddress("10.0.0.4", "192.0.2.123, 203.0.113.9", 1), "203.0.113.9");
  assert.equal(resolveClientAddress("10.0.0.4", ["192.0.2.123, 203.0.113.9", "10.0.0.3"], 2), "203.0.113.9");
  assert.equal(resolveClientAddress("10.0.0.4", "not-an-ip", 1), "10.0.0.4");
  assert.equal(resolveClientAddress("10.0.0.4", "203.0.113.9", 2), "10.0.0.4");
  assert.equal(resolveClientAddress("10.0.0.4", "x".repeat(2049), 1), "10.0.0.4");
  assert.equal(resolveClientAddress("::1", "2001:db8::a", 1), "2001:db8::a");
});

test("Colyseus auth and HTTP/WS limits receive the same canonical address", () => {
  const previous = serverConfig.trustProxyHops;
  try {
    serverConfig.trustProxyHops = 1;
    const request = {
      socket: { remoteAddress: "10.0.0.4" },
      headers: { "x-forwarded-for": "192.0.2.5, 203.0.113.9", "x-real-ip": "192.0.2.6", "x-client-ip": "192.0.2.7" },
    } as unknown as IncomingMessage;
    assert.equal(normalizeClientAddress(request), "203.0.113.9");
    assert.equal(createAuthContext({ headers: request.headers as Record<string, string> }).ip, "203.0.113.9");
    // Calling twice must not consume another hop from the already normalized header.
    assert.equal(normalizeClientAddress(request), "203.0.113.9");
    const limit = new RateLimiter(1, 1);
    assert.equal(limit.allow(normalizeClientAddress(request), 1000), true);
    assert.equal(limit.allow(normalizeClientAddress(request), 1000), false);
    assert.equal(limit.allow(resolveClientAddress("10.0.0.4", "203.0.113.10", 1), 1000), true);
  } finally { serverConfig.trustProxyHops = previous; }
});

test("a backwards clock correction cannot refill an exhausted abuse bucket", () => {
  const limit = new RateLimiter(1, 1);
  assert.equal(limit.allow("player", 1000), true);
  assert.equal(limit.allow("player", 0), false);
  assert.equal(limit.allow("player", 1000), false);
  assert.equal(limit.allow("player", 2000), true);
});

test("allowed production frontend receives health/error CORS; foreign HTTP and WebSockets are rejected", async (t) => {
  const previous = serverConfig.allowedOrigins;
  serverConfig.allowedOrigins = ["https://floodguardbd.vercel.app"];
  const running = await startServer({ port: 0, host: "127.0.0.1" });
  t.after(async () => { await running.close(); serverConfig.allowedOrigins = previous; });
  const address = running.httpServer.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const headers = { Origin: serverConfig.allowedOrigins[0], "Content-Type": "application/json" };
  const health = await fetch(`${base}/health`, { headers });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("access-control-allow-origin"), headers.Origin);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal((await health.json()).protocolVersion, PROTOCOL_VERSION);
  assert.equal((await fetch(`${base}/health`)).status, 200, "originless hosting health probe");
  const oversized = await fetch(`${base}/matchmake/create/${ROOM_TYPE}`, { method: "POST", headers, body: JSON.stringify({ padding: "x".repeat(5000) }) });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.headers.get("access-control-allow-origin"), headers.Origin);
  const foreign = await fetch(`${base}/health`, { headers: { Origin: "https://untrusted.invalid" } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);
  const preflight = await fetch(`${base}/matchmake/create/${ROOM_TYPE}`, { method: "OPTIONS", headers: { ...headers, "Access-Control-Request-Method": "POST" } });
  assert.ok(preflight.ok);
  assert.equal(preflight.headers.get("access-control-allow-origin"), headers.Origin);
  // Use the ws transport package's own locked dependency without adding a runtime dependency.
  const require = createRequire(import.meta.url);
  const transportRequire = createRequire(require.resolve("@colyseus/ws-transport"));
  const WebSocket = transportRequire("ws");
  const socket = new WebSocket(base.replace("http:", "ws:") + "/room/session", { origin: "https://untrusted.invalid" });
  const [error] = await once(socket, "error");
  assert.match(error.message, /403/);
  socket.terminate();
  // The same allowed origin can still use real matchmaking after the guard cases.
  const created = await fetch(`${base}/matchmake/create/${ROOM_TYPE}`, {
    method: "POST", headers,
    body: JSON.stringify({ nickname: "Production probe", role: "rescue", appearance: 0, color: PLAYER_COLORS[0], protocolVersion: PROTOCOL_VERSION, missionId: 1, capacity: 2, isPublic: false }),
  });
  assert.equal(created.status, 200);
  const reservation = await created.json();
  assert.match(reservation.roomId, /^FLOOD-/);
});
