import "dotenv/config";
import { pathToFileURL } from "node:url";
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import {
  defineServer,
  defineRoom,
  createRouter,
  createEndpoint,
  matchMaker,
} from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { PROTOCOL_VERSION, ROOM_TYPE } from "../shared/networkTypes";
import { FloodRoom, activeRoomCount } from "./rooms/FloodRoom";
import { originAllowed, serverConfig } from "./config/config";
import { RateLimiter } from "./services/rateLimiter";
import { normalizeClientAddress } from "./services/clientAddress";

/** Start one room process. Exported so integration tests exercise the real HTTP/WebSocket server. */
export async function startServer(
  options: { port?: number; host?: string } = {},
) {
  const httpServer = createHttpServer();
  httpServer.requestTimeout = 10000;
  httpServer.headersTimeout = 10000;
  httpServer.keepAliveTimeout = 5000;
  const httpLimits = new RateLimiter(100, 2);
  const upgradeLimits = new RateLimiter(24, 1);
  const transport = new WebSocketTransport({
    server: httpServer,
    pingInterval: 3000,
    pingMaxRetries: 2,
    maxPayload: 4096,
    perMessageDeflate: false,
    verifyClient(info, done) {
      if (!originAllowed(info.origin)) {
        done(false, 403, "Origin denied");
        return;
      }
      if (!upgradeLimits.allow(normalizeClientAddress(info.req))) {
        done(false, 429, "Connection rate exceeded");
        return;
      }
      done(true);
    },
  });
  matchMaker.controller.standardHttpStatus = true;
  matchMaker.controller.getCorsHeaders = (headers) => ({
    "Access-Control-Allow-Origin": originAllowed(headers.get("origin"))
      ? headers.get("origin") || serverConfig.allowedOrigins[0]
      : "null",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    Vary: "Origin",
  });
  const server = defineServer({
    transport,
    gracefullyShutdown: false,
    greet: false,
    publicAddress: serverConfig.publicAddress,
    rooms: { [ROOM_TYPE]: defineRoom(FloodRoom) },
    routes: createRouter({
      health: createEndpoint("/health", { method: "GET" }, async () => ({
        ok: true,
        game: "Flood Guard",
        protocolVersion: PROTOCOL_VERSION,
        rooms: activeRoomCount(),
        uptime: Math.floor(process.uptime()),
      })),
    }),
  });
  await server.listen(
    options.port ?? serverConfig.port,
    options.host ?? serverConfig.host,
  );

  // Guard the complete Colyseus HTTP handler, including matchmaking. An Express
  // middleware alone would not cover framework routes in Colyseus 0.18.
  const listeners = httpServer.listeners("request") as ((
    req: IncomingMessage,
    res: ServerResponse,
  ) => void)[];
  httpServer.removeAllListeners("request");
  httpServer.on("request", (req, res) => {
    const clientAddress = normalizeClientAddress(req);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    // Make health checks and guard responses readable by the allowed frontend.
    // Previously only responses produced by Colyseus carried CORS headers.
    if (req.headers.origin && originAllowed(req.headers.origin)) {
      res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
      res.setHeader("Vary", "Origin");
    }
    if (!originAllowed(req.headers.origin)) {
      res.writeHead(403);
      res.end("Origin denied");
      return;
    }
    if (req.url?.startsWith("/matchmake/")) {
      if (!httpLimits.allow(clientAddress)) {
        res.setHeader("Retry-After", "1");
        res.writeHead(429);
        res.end("Too many connection requests");
        return;
      }
      if (Number(req.headers["content-length"] || 0) > 4096) {
        res.writeHead(413);
        res.end("Payload too large");
        return;
      }
      let received = 0;
      req.on("data", (chunk) => {
        received += Buffer.byteLength(chunk);
        if (received > 4096) req.destroy();
      });
    }
    for (const listener of listeners) listener.call(httpServer, req, res);
  });
  let closing: Promise<void> | undefined;
  return {
    server,
    httpServer,
    async close() {
      await (closing ||= server.gracefullyShutdown(false));
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const running = await startServer();
  console.log(
    `Flood Guard co-op server listening on ${serverConfig.host}:${serverConfig.port}`,
  );
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await running.close();
    } catch (error) {
      console.error("Server shutdown error", error);
      process.exitCode = 1;
    }
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
