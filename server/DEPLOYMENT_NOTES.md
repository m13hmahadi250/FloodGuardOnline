# Multiplayer backend deployment

The supported topology is **one persistent Node.js 24 process**, behind the hosting provider's HTTPS/WSS ingress. Each room holds one authoritative in-memory expedition. The frontend can use any configured HTTPS domain. The root README contains the shorter end-to-end GitHub → Render → Vercel walkthrough.

## Recommended: the supplied Render Blueprint

1. Extract the final project. Upload its contents to your own GitHub repository through VS Code, with `package.json`, `Dockerfile`, `render.yaml` and `vercel.json` at the repository root.
2. Sign in to [Render](https://dashboard.render.com), choose **New → Blueprint**, connect that repository and select its branch. Render reads the root `render.yaml`.
3. Review the service creation screen. The Blueprint selects `plan: free`, Singapore region and **one** instance. Verify Free ($0 compute) and use a free workspace without a payment method; do not approve paid resources. No service, account or payment has been created by supplying this project.
4. Verify the preconfigured `ALLOWED_ORIGINS=https://floodguardonline.vercel.app`, without a trailing slash. If the domain changes, update the Blueprint with the exact new origin. Create the Blueprint. Wait for the `floodguard-multiplayer` service to show **Live**. Docker performs `npm ci`, compiles the server, and starts the compiled entry point as an unprivileged user. Render forwards both HTTP and WebSockets through its HTTPS endpoint.
5. Copy the **actual public URL shown by Render**. It can include an automatically chosen suffix; do not assume the example hostname is yours. Open `https://YOUR-ACTUAL-SERVICE.onrender.com/health`. Expect JSON with `ok: true` and protocol `1.2.1`.
6. In your existing Vercel project, set the production environment variable `VITE_MULTIPLAYER_URL=wss://YOUR-ACTUAL-SERVICE.onrender.com` and deploy/redeploy the frontend. Use only the hostname here, with no `/health` suffix. The bundled build validation permits a missing endpoint for single-player-first deployment, but rejects supplied invalid or insecure production addresses.
7. Open your deployed website and choose Online co-op on two devices, create a room, join its room code, mark both players Ready, and start. Add a third/fourth player to exercise your intended room size. The deployment checklist below is the final check of **your** real hosting, TLS, mobile/Wi-Fi and latency.

### Settings already included

| Setting | Supplied value | Purpose |
| --- | --- | --- |
| Runtime | Docker / Node 24 | Runs the compiled persistent server |
| Instances | `1` | Keeps matchmaking and room authority in the same process |
| Region | `singapore` | Initial choice for the project's Bangladesh audience |
| Host / port | `0.0.0.0` / `10000` | Render ingress reaches the HTTP/WebSocket server |
| Health path | `/health` | Hosting readiness/liveness |
| `NODE_ENV` | `production` | Enforces explicit secure frontend origins |
| `ALLOWED_ORIGINS` | `https://floodguardonline.vercel.app` | Exact browser origin; configurable |
| `TRUST_PROXY_HOPS` | `1` | Reads the final ingress-added address, not a caller-supplied first address |
| `MAX_ROOMS` | `1` | One room for 2–4 players; **not** a measured capacity guarantee |
| `RECONNECT_SECONDS` | `30` | Holds a disconnected player's seat briefly |
| `LOBBY_IDLE_MINUTES` | `15` | Disposes abandoned lobbies |
| Auto deploy | Off | Deploy backend updates manually between play sessions |

Use **Manual Deploy → Deploy latest commit** after future backend changes. Keep the app client and backend protocol compatible. If you add a second public frontend domain, append its exact `https://...` origin to `ALLOWED_ORIGINS`, comma separated, and redeploy the backend. Preview URLs are intentionally not authorized automatically.

This release deliberately uses Render Free for hobby use. After 15 idle minutes the service may sleep; open `/health` and wait for JSON before playing. Cold starts and discretionary restarts can interrupt sessions. The free 0.1 CPU/512 MB plan has not been load-tested for four players. Runtime compute, bandwidth and provider availability remain hosting requirements, not properties that a ZIP can guarantee. See [Render Free limits](https://render.com/docs/free).

## HTTPS/WSS and reverse-proxy behavior

Render manages public TLS. The Node process speaks ordinary HTTP/WebSocket on its private service port; browsers connect to the public **`wss://`** URL. Do not expose an unencrypted backend URL in the HTTPS frontend. No certificate files or private credentials are required in this repository.

The backend validates browser Origins for matchmaking and the WebSocket upgrade, bounds request/message payloads, checks protocol versions, applies bounded rate limits, and validates every gameplay action. A host is a lobby moderator; they cannot submit authoritative coordinates, mission completion or arbitrary cargo changes. Originless native clients and hosting health probes remain supported. An Origin allowlist is not account authentication or an anti-cheat identity service; private rooms are protected by random room codes and reconnection tokens.

By default, a directly hosted server uses `TRUST_PROXY_HOPS=0` and ignores forwarded client-IP headers. The Render configuration selects `1` and resolves the forwarded chain from the trusted end. **Only enable a positive count when direct public access to the Node service port is blocked and your ingress appends the actual connecting address.** If you add your own CDN or reverse proxy, adjust the count to that topology and verify the final rate-limit address. The same normalized address reaches the HTTP, WebSocket-upgrade and Colyseus-auth limits; untrusted `X-Real-IP`/`X-Client-IP` headers cannot override it. Render ingress behavior has been checked against documentation; this specific account's live proxy path has not been exercised here.

`PUBLIC_ADDRESS` can remain unset for the supplied single-instance deployment. If you deliberately configure it, use only the real public hostname and optional port, without a scheme or path. Never place `ws://`, `wss://`, a local port or a guessed hostname in this setting.

## Docker / another persistent host

The root Dockerfile builds with the lockfile and copies only server-importable source into build layers. Its runtime stage installs production dependencies, uses the non-root `node` user and checks `/health`. `compose.yaml` is supplied for a local or private server:

```sh
docker compose --env-file .env up --build -d
```

Set at least `ALLOWED_ORIGINS=https://your-game.example.com` in that local environment file. The Compose port is HTTP/WS; a public deployment additionally needs a TLS reverse proxy or a hosting provider's managed HTTPS endpoint. Docker/Compose startup has not been verified in the execution environment; the identical compiled Node entry point and local real-client networking are tested separately.

## Optional regions and website migration

The README documents `VITE_MULTIPLAYER_SERVERS` and `VITE_PUBLIC_APP_URL`. Each optional region is a separate copy of this service with one instance and an identical frontend allowlist. The client measures region health latency before joining; a running room remains on its original region. Invitation links pin that region, and room-code joining can search the configured directory. There is no cross-region room migration or replicated global registry.

Changing the website only requires updating `ALLOWED_ORIGINS` on every backend and, if explicitly configured, `VITE_PUBLIC_APP_URL` in the frontend build environment. With that optional variable unset, invitations use the current page origin automatically. Keep both domains allowed during migration; remove the old origin after retiring it. A backend domain change additionally requires updating the frontend backend URL/directory and rebuilding.

## What the final live check must establish

- `/health` responds over HTTPS, and the browser's lobby health check can read it from the allowed origin.
- Both browsers connect using WSS, join the same room and receive the same selected mission/fleet.
- Driving, switching exclusive controls and releasing controls on connection loss stay synchronized.
- Reconnect inside 30 seconds restores the reserved identity; reconnect after expiry returns a clear room-expired result.
- NPC rescue and cargo deliveries agree for all teammates, and a shared restart resets everyone to the same round.
- Measure CPU/RAM/tick time under your intended concurrent rooms before increasing `MAX_ROOMS` or changing plans.

The shipped tests automate local instances of critical rules and real HTTP/WebSocket clients. They cannot verify internet routes, public certificates, your provider account, mobile carrier networks, or regional latency before you deploy.

## Room lifetime and scaling limits

A temporary network interruption reserves a player's seat for 30 seconds. Controls stop and ownership is released. The entire mission timer pauses if all crew are temporarily disconnected. A host departure elects another connected host; it does not stop the room's simulation.

A process restart/redeploy ends all its rooms. Graceful shutdown notifies connected clients; no durable mission checkpoint, cross-process reconnect, multi-instance routing or shared Redis presence is included. Keep **one instance**, do not enable horizontal autoscaling, and schedule backend updates between sessions. Increasing the CPU/RAM of that one instance is simpler than adding replicas.

Vercel supports WebSockets, but its documented function lifetime and instance routing are a poor fit for this existing in-memory room implementation. A persistent backend is selected to preserve room lifetime and affinity without rebuilding the game around distributed authority.

## Official sources consulted

- [Render Blueprint reference](https://render.com/docs/blueprint-spec)
- [Render WebSockets, TLS URLs and instance lifetime](https://render.com/docs/websocket)
- [Render web services and port binding](https://render.com/docs/web-services)
- [Render health checks](https://render.com/docs/health-checks)
- [Render Free service limits](https://render.com/docs/free)
- [Render proxy/client-IP guidance](https://render.com/articles/how-render-handles-ddos-attacks)
- [Vercel WebSocket duration and instance behavior](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections)

No GitHub upload or cloud deployment was performed for this final ZIP.
