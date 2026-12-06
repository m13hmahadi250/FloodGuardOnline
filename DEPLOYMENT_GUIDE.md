# Flood Guard 1.2.1 — production deployment guide

The shortest complete VS Code → GitHub → Render → Vercel instructions are in [README.md](README.md). This guide explains deployment behavior, configurable values and verification. Nothing in this release uploads to GitHub or changes your current website.

## Updating 1.2.0 to 1.2.1

Deploy the backend and frontend together between games. The new server-authoritative input acknowledgement timestamp requires protocol 1.2.1 on both ends. Because `autoDeployTrigger` is off, explicitly use Render **Manual Deploy → Deploy latest commit**, check `/health` for `1.2.1`, then deploy the same commit on Vercel. No endpoint change is needed if your backend hostname is unchanged. See [Bangla update instructions](UPDATE_BANGLA.md).

## Topology

The Vercel frontend serves the website and bundled assets. A persistent Node.js 24 service runs Colyseus rooms and the authoritative simulation. The public browser connection uses **WSS**, through managed TLS at the backend host. Rooms do not depend on a player's computer, LAN or router. A single public backend supports friends on different networks and in different countries.

This project deploys a static Vercel frontend and a separate persistent multiplayer process: the simulation continuously ticks and rooms reside in memory with process affinity. The supplied Render Docker Blueprint is the minimal supported configuration. Other public persistent Docker/Node hosts can run the same server if they forward WebSocket upgrades, provide TLS and keep one process per service.

| Component | Build | Runtime |
| --- | --- | --- |
| Frontend | `npm ci` then `npm run build` | Vercel/static `dist/` |
| Backend | `npm ci` then `npm run server:build` | `node server-dist/index.mjs` |
| Container | Supplied `Dockerfile` | Non-root Node 24, `/health` |
| Optional regions | Same release separately deployed in each region | One independent process/service per region |

## Environment variables

Frontend values are public, embedded by Vite during build, and require a rebuild when changed. Backend values are read at process start. No production domain is hardcoded in runtime code.

| Variable | Used by | Required / meaning |
| --- | --- | --- |
| `VITE_MULTIPLAYER_URL` | Frontend | Actual public `wss://` or `https://` backend; optional for a single-player deployment, needed for automatic online co-op unless a regional directory is provided |
| `VITE_MULTIPLAYER_SERVERS` | Frontend | Optional JSON array of up to 8 unique `{id,name,url}` regions; replaces the single-endpoint lobby selection |
| `VITE_PUBLIC_APP_URL` | Frontend | Optional canonical HTTPS invitation URL; omit to follow the current website automatically |
| `NODE_ENV` | Backend | `production` on hosting |
| `HOST` | Backend | `0.0.0.0` for managed/container hosting |
| `PORT` | Backend | Hosting-assigned port; supplied Render config uses `10000` |
| `ALLOWED_ORIGINS` | Backend | Required exact HTTPS website origins, comma separated, no wildcard/path/trailing slash |
| `TRUST_PROXY_HOPS` | Backend | `1` for supplied Render ingress; `0` for direct hosting; configure only for a known trusted proxy topology |
| `RECONNECT_SECONDS` | Backend | `30` by default, range 1–120; same-session reconnect reservation |
| `MAX_ROOMS` | Backend | Supplied Render Free cap `1`; this is admission control, not measured capacity |
| `LOBBY_IDLE_MINUTES` | Backend | Supplied Render value `15`; disposes abandoned lobbies |
| `PUBLIC_ADDRESS` | Backend | Leave unset for this deployment; optional advertised public hostname/port only, without scheme or path |

Use `.env.production.example` and `.env.backend.example` as references for hosting dashboards. `.env.example` is local development configuration. Do not commit actual credentials or secret environment files; never put secrets in `VITE_` variables.

A production Vercel build warns when public backend configuration is missing and continues the single-player build. A supplied invalid or insecure backend URL/directory still fails with an actionable message. Leave the backend variables unset (do not enter placeholders) until a real backend exists. A public static website without configuration does not silently use itself or localhost as a backend. HTTPS pages reject insecure `ws://` URLs. Local source builds still work for development.

## Current domain and future changes

Current website: `https://floodguardonline.vercel.app`. The Blueprint already sets the exact backend origin:

```dotenv
ALLOWED_ORIGINS=https://floodguardonline.vercel.app
```

If the website changes again, update `render.yaml` and synchronize the Blueprint; update the Vercel domain settings normally. Keep `VITE_MULTIPLAYER_URL` unchanged if the backend stays at the same host. With `VITE_PUBLIC_APP_URL` omitted, new invitation links automatically follow whichever deployed website is open. If it is configured, update its value to the new website and redeploy the frontend. Update every optional regional backend's allowlist. Remove the retired origin after migration and provide a redirect if old invitation URLs must continue working. No source-code edit is needed.

For a Vercel Preview, set the backend URL in the Preview environment and explicitly authorize that preview's exact HTTPS origin. Arbitrary previews are not trusted automatically.

## Render and persistent-host details

`render.yaml` now uses one `free` Docker web service in Singapore, `/health`, automatic redeploy off, and `MAX_ROOMS=1`. It preconfigures `ALLOWED_ORIGINS=https://floodguardonline.vercel.app`. Confirm Free ($0 compute), avoid paid resources and do not add a payment method for this hobby setup. Free service limits include idle spin-down after 15 minutes, roughly minute-long wake-up, possible restarts, and shared hours/bandwidth/build quotas. Open `/health` and wait for JSON before creating a room. Performance on the 0.1 CPU/512 MB instance has not been verified. See [Render Free limits](https://render.com/docs/free).

After deploying, copy the actual assigned HTTPS backend hostname. Open `/health` and confirm `ok`, game `Flood Guard`, protocol `1.2.1`. Enter that hostname with `wss://` in Vercel, without `/health`, then build the frontend. Match client/backend versions. Use manual backend deployment between play sessions because restarting the process ends current rooms.

For another provider, configure these environment variables, the Dockerfile, public HTTPS and WebSocket upgrade forwarding. The provider must keep the service running independently of a user's terminal. The backend listens privately on HTTP/WS; managed ingress terminates TLS. Do not expose an insecure URL to the HTTPS website.

`compose.yaml` is also provided:

```sh
docker compose --env-file .env up --build -d
```

Compose's published port is HTTP/WS; public use still needs a TLS reverse proxy. A positive proxy-hop count is safe only when direct public access to the private Node port is blocked and the ingress appends the real client address. See [server/DEPLOYMENT_NOTES.md](server/DEPLOYMENT_NOTES.md) for details. Docker image execution and cloud provisioning are distinct from the verified compiled Node server and are not claimed tested here.

## Regional selection

A regional directory is optional. Deploy separate identical services, then supply actual secure endpoints in `VITE_MULTIPLAYER_SERVERS`. The lobby probes `/health` with bounded HTTP round trips and chooses the lowest measured healthy region in Auto mode. This is a selection hint, not a latency guarantee. In-game ping uses its own heartbeat.

A room stays on its host region. Invitations include that region identifier; never move an active room just because a joining player is nearer another server. Joining a room code searches configured regions unless a link explicitly pins one. Auto quick matching can also search the directory. Regions have independent room registries and usage quotas or bills; the supplied free setup uses one region only; no replicated global registry, live migration or cross-region failover is implemented. Server-side shared authority and client prediction/interpolation help hide jitter but cannot remove geographic latency.

## Session security and lifetime

The server validates protocol, origins, input ranges/sequences, action proximity, seat ownership, cargo/NPC capacity and mission progression. Browser HTTP and WS upgrade limits use a common normalized trusted client address. Room messages have bounded size and rate; team chat and markers have bounded histories/lifetimes. A task/chat button cannot grant authoritative gameplay progress. Guest nicknames/room codes are not an account-authentication service; reconnect tokens must remain private.

New sessions join in the lobby. Started rooms admit reserved reconnections only. Disconnected controls are neutralized and ownership released; host moderation moves to a connected teammate. Mission tasks adapt to available crew; an absent assignee is not a permanent progression lock. The entire mission clock pauses when all crew are temporarily disconnected.

**One process/instance per backend service** is supported. A process restart ends rooms; no durable mission database, cross-process reconnect or room-aware horizontal scaling is supplied. Increase resources on one instance only after observing actual CPU, memory, tick timing and room demand. `MAX_ROOMS` is not a benchmark guarantee.

## Live deployment acceptance check

Use independent devices on two different internet connections after deployment:

1. Check HTTPS `/health`; open the website and ensure single player loads.
2. Create/join a private room. Compare mission, fleet, appearance and roster. Ready all players and start.
3. Observe teammate movement and vehicle entry/exit. Exchange exclusive controls safely, check passenger position, and compare minimap/expanded map locations.
4. Send chat, quick commands and a shared marker. Claim/accept/release a task and confirm the other player sees changes.
5. Complete a valid cargo/NPC interaction. Shared mission facts and task progress should match; duplicate attempts must not duplicate cargo or rescued villagers.
6. Briefly interrupt one player's network and restore it within 30 seconds. Check same-session restoration, stopped controls and continued teammate progress. Test host departure.
7. Repeat with intended 3–4 crew, different graphics settings and actual devices. Review browser/server errors. Measure real performance before raising room limits or graphics defaults.

Local simulated network tests are detailed in [docs/FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md). They do not verify public certificates, DNS, provider account settings, cross-country routing or consumer GPU performance.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Vercel build asks for backend | Use the 1.2.0 deployment hotfix. Omit both backend variables for single-player; for online co-op, deploy the backend, set a real public `VITE_MULTIPLAYER_URL` or regional directory and redeploy. Remove any invalid placeholder values. |
| Health works but browser join fails | Confirm exact origin allowlist, including scheme/host; plain health probes do not carry browser Origin |
| HTTP 429 or rejected upgrades | Review retry behavior, trusted proxy settings and admission limits |
| Region unavailable | Check its health, matching protocol, origin permissions and actual assigned hostname |
| Room missing | Share invitation with region, or verify the code; process restarts erase rooms |
| Protocol mismatch | Deploy frontend/backend from this same release between games |
| New teammate cannot enter started mission | Return to lobby; only existing reserved sessions reconnect during a mission |
| Website still calls old backend | Change build environment and redeploy; verify directory entries and selected region |
| Low frame rate | Use Auto/Low, reduce resolution/effects, enable supported hardware acceleration and inspect measured frame timing |

Official references: [Vercel Vite](https://vercel.com/docs/frameworks/frontend/vite), [Vercel Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [Vercel WebSocket lifecycle](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections), [Render Blueprint](https://render.com/docs/blueprint-spec), [Render WebSockets](https://render.com/docs/websocket), [Render Free limits](https://render.com/docs/free).
