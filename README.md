# Flood Guard — Online Co-op Final Production Source

**Release 1.2.0 — Vercel deployment hotfix · Multiplayer protocol 1.2.0 · Node.js 24.x**

**Build fix:** Vercel can now build and serve the game before a multiplayer backend is configured. Single-player does not require the backend. Set a real secure backend endpoint later to enable automatic online co-op connections. Invalid or insecure configured endpoints still fail validation. See [hotfix verification](docs/VERCEL_BUILD_HOTFIX.md).

This project continues the completed Flood Guard game: all six original single-player missions, the original vehicles, world and assets remain included. Online play uses a **server-authoritative 2–4-player rescue expedition**, with shared missions, exclusive vehicle controls, passengers, NPC/cargo interactions, flexible crew tasks, team chat/commands, live team map and reconnection.

The final ZIP includes frontend, backend, shared simulation, assets, dependency lockfile, tests and deployment configuration. **No GitHub upload or live cloud deployment was performed.** Read [Final verification](docs/FINAL_VERIFICATION.md) for actual executed checks and remaining limits. This is a configurable source release; hosting must be set up once before friends can play over the internet.

## Deployment in three steps

1. Extract the project, open its folder in VS Code, and upload the extracted source to your GitHub repository yourself.
2. Create the persistent backend using the supplied **Render Blueprint**. Set its allowed website origins and copy its real public URL.
3. Connect your repository to your existing **Vercel** project and deploy. You may do this before step 2 for single-player. Once the backend is deployed, set its real URL and redeploy to enable online co-op from different internet connections.

Players do **not** need the same Wi-Fi/LAN, a local server, port forwarding, a VPN, or a separate game installation after production services are deployed.

| Component | Hosting | Configuration |
| --- | --- | --- |
| Website and assets | Existing Vercel project | `vercel.json` |
| Persistent multiplayer simulation | One Render Docker web service per optional region | `render.yaml`, `Dockerfile` |
| Website → backend | Actual public WSS endpoint | `VITE_MULTIPLAYER_URL` |
| Browser origins accepted by backend | Exact current website origin(s) | `ALLOWED_ORIGINS` |
| Invitation website | Current page by default; optional canonical URL | `VITE_PUBLIC_APP_URL` |
| Optional regional directory | Separately deployed compatible servers | `VITE_MULTIPLAYER_SERVERS` |

**There are no hardcoded production website or server hosts in application code.** The current website is `https://floodguardbd.vercel.app`; the planned website is `https://floodguardonline.vercel.app`. Both are examples for your hosting settings, not fixed runtime destinations.

## 1. Extract and open in VS Code

1. Extract the complete release ZIP (`FloodGuard_Online_Coop_Final_Production_Fixed.zip` for this hotfix). If updating an existing Git checkout, copy the extracted project contents over its working folder without deleting `.git` or local environment files. Review the changes, commit and push normally; do not initialize Git again.
2. Open the extracted folder containing `package.json` in VS Code.
3. Install **Node.js 24** with npm. For an optional local development check, open Terminal → New Terminal:

```sh
npm ci
npm run dev:coop
```

4. Open `http://localhost:3000/` for single player, or `http://localhost:3000/#multiplayer` for local co-op testing. Use independent browser sessions for multiple players. `START-COOP.bat` also starts local development on Windows.

Local development is optional for production deployment. Your friends will use the deployed website and backend, not your computer. `.env.example` is for development; `.env.production.example` and `.env.backend.example` document hosted configuration. Do not upload a real `.env` file.

## 2. Upload to GitHub yourself

1. In VS Code, choose **Source Control → Initialize Repository** if necessary.
2. Review, stage and commit the extracted source. `.gitignore` excludes dependencies, build output, caches, real environment files and credentials while retaining example environment files.
3. Select **Publish Branch / Publish to GitHub**, sign in and select the repository visibility.

Upload the extracted project, not only the ZIP. Keep `package.json`, `render.yaml`, `Dockerfile` and `vercel.json` at the chosen project root. No script in this project pushes to GitHub automatically.

## 3. Deploy the multiplayer backend

1. Open [Render](https://dashboard.render.com), choose **New → Blueprint**, connect your repository and select its branch.
2. Review the service from `render.yaml`: Docker, Singapore region, **one instance**, `/health`, and an always-on **billable** `0.5c-512mb` plan. Review the provider's current price before creation. A sleeping/free service introduces cold starts and is not the recommended production configuration.
3. When Render asks for **`ALLOWED_ORIGINS`**, enter your actual HTTPS website origin without a trailing slash. For your current and future websites during migration:

```dotenv
ALLOWED_ORIGINS=https://floodguardbd.vercel.app,https://floodguardonline.vercel.app
```

4. Create the service and wait until it is Live. Copy the **actual assigned public HTTPS URL**, including any service-name suffix.
5. Open `https://YOUR-ACTUAL-BACKEND-HOST/health`. Expect `"ok": true`, `"game": "Flood Guard"` and `"protocolVersion": "1.2.0"`.
6. Use that same real hostname with `wss://` in Vercel. Do not append `/health`. Render provides public TLS; the Node process uses HTTP/WS privately.

| Backend setting | Supplied value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` / `PORT` | `0.0.0.0` / `10000` |
| `ALLOWED_ORIGINS` | You supply exact HTTPS website origins |
| `TRUST_PROXY_HOPS` | `1` for supplied Render ingress; `0` for direct hosting |
| `RECONNECT_SECONDS` | `30` |
| `MAX_ROOMS` | `12` admission cap; not a measured capacity guarantee |
| `LOBBY_IDLE_MINUTES` | `15` |
| Instances / automatic redeploy | `1` / off |

Use **Manual Deploy → Deploy latest commit** between play sessions when updating the backend. A backend restart ends its in-memory rooms. Deploy compatible frontend and backend versions together. Leave `PUBLIC_ADDRESS` unset for this topology. Manual Docker Web Service and other persistent-host instructions are in [Backend deployment notes](server/DEPLOYMENT_NOTES.md).

## 4. Deploy the frontend to Vercel

1. Open the existing Vercel project that owns your current game website. Under **Settings → Git**, connect the repository you uploaded.
2. Root Directory: folder containing `package.json`. Framework: **Vite**. Node.js: **24.x**. `vercel.json` supplies install/build commands and output `dist`.
3. To enable online co-op, in **Settings → Environment Variables → Production**, add the following only after the backend is deployed. If you are deploying single-player first, omit both `VITE_MULTIPLAYER_URL` and `VITE_MULTIPLAYER_SERVERS`:

```dotenv
VITE_MULTIPLAYER_URL=wss://YOUR-ACTUAL-BACKEND-HOST
```

4. Replace that example with the real backend hostname. The frontend's own website URL, localhost and insecure `ws://` are unsuitable production endpoints. This public Vite variable is not a secret.
5. Deploy/redeploy. Frontend environment variables are embedded during build, so changing them requires redeployment. Missing backend configuration now produces only an informational warning; any supplied malformed or insecure endpoint still fails validation. Remove any placeholder value rather than entering a fake endpoint.
6. Open the deployed website. Single-player is independent of backend setup. Choose **Online co-op** after deploying the backend and configuring its real URL. No further source-code modification is required.

For Preview deployments, configure the same frontend variables for Preview and add the preview's exact HTTPS origin to backend `ALLOWED_ORIGINS`. Wildcard origins are intentionally rejected.

## 5. Move to the new website domain

1. In Vercel, configure/rename the project or domain to serve `floodguardonline.vercel.app` using Vercel's normal domain settings.
2. Add `https://floodguardonline.vercel.app` to backend **`ALLOWED_ORIGINS`** and restart/deploy the backend between sessions. Retain the old origin during the transition if it remains active.
3. Keep `VITE_MULTIPLAYER_URL` unchanged unless the backend also moves. If using regions, update each region's origin allowlist.
4. **Leave `VITE_PUBLIC_APP_URL` unset** to make new invitation links automatically follow the website currently open. If you deliberately use a canonical invitation URL, change that variable to `https://floodguardonline.vercel.app` and redeploy the frontend.
5. Verify the new domain with two devices, then remove the old allowed origin when it is retired. Old links require an appropriate Vercel redirect or the old domain to remain available.

Only hosting settings/environment variables change. Room codes, matchmaking, maps, secure connections and new invitations do not depend on either domain being hardcoded.

## 6. Play with friends on different networks

1. Everyone opens the deployed website. The host chooses **Create Room**, nickname, mission, shared vehicle variants, capacity and private/public visibility.
2. The host shares **Copy invite** or the room code. Friends may use different Wi-Fi, Ethernet, mobile networks, cities or countries.
3. Each friend joins, chooses a preferred role/appearance and presses Ready. Roles are preferences; players can exchange duties and vehicles safely.
4. The host starts. Use **Team map**, **Team tasks** and **Team commands** for live tracking, objective work, quick communication and text chat. Claim/accept tasks, place shared waypoints and coordinate parallel work. Valid physical interactions determine task completion; a chat or task button cannot grant cargo or rescue progress.
5. Short disconnects reserve the same session for 30 seconds. Controls are neutralized, shared work continues and tasks adapt to available crew. Reconnect using the same tab/session. A server restart cannot restore an in-memory mission.

Two players can complete supported co-op missions; three or four can divide more duties. The original single-player expedition route remains separate. Graphics settings are local and never change shared authoritative mission physics.

## 7. Optional multiple server regions

A single public backend already supports worldwide connections. For several regions, deploy this same backend separately in each chosen region, with one instance per service and the same exact frontend allowlist. Each service incurs its own hosting cost.

Set **`VITE_MULTIPLAYER_SERVERS`** in Vercel to a JSON array and redeploy. Use actual public addresses:

```json
[{"id":"asia","name":"Asia","url":"wss://asia.example.com"},{"id":"europe","name":"Europe","url":"wss://europe.example.com"}]
```

The lobby offers **Auto / measured latency** and explicit regions. Auto measures bounded HTTP health round trips; in-game ping is measured separately. New rooms stay on the selected region. Invitation links include the host's region. Joining by room code searches the configured directory if no invitation pins a region; automatic quick matching also tries the directory. Regions do not transfer running rooms or share a global room database. Cross-country latency remains subject to distance, routing and network conditions.

## 8. Verify production

On two separate networks, check HTTPS `/health`, create/join the same room, compare selected fleet and shared objectives, drive and swap controls, do a cargo/NPC interaction, send a team command/chat/marker, and briefly disconnect/reconnect one player. Repeat with your intended 3–4 players. Confirm browser consoles have no repeated asset/connection errors. Use Auto or lower graphics on constrained devices.

This final real internet test must run after your services exist. Local tests and simulated delays cannot verify your public DNS/TLS, account configuration, network routes or device performance. Rooms are in memory; one backend process per region is required. No automatic cross-process migration, durable mission recovery or voice service is included.

## Development and verification commands

| Command | Purpose |
| --- | --- |
| `npm run dev:coop` | Local frontend + backend |
| `npm run check` | Both typechecks, production builds and Node tests |
| `npm run build` | Frontend in `dist/` |
| `npm run server:build` / `npm run server:start` | Compile / run persistent backend |
| `npm run test:browser:production` | Build and run production browser tests |

Browser tests require `npx playwright install chromium` first; optional engines use `npx playwright install firefox webkit`. Use `PLAYWRIGHT_BROWSER=firefox` or `webkit` (PowerShell: `$env:PLAYWRIGHT_BROWSER="firefox"`). Browser runtimes are test tools and are excluded from the ZIP. Modern WebGL2 is required for 3D; main menus do not need a WebGL context.

See [Final verification](docs/FINAL_VERIFICATION.md), [Deployment guide](DEPLOYMENT_GUIDE.md), [Multiplayer architecture](MULTIPLAYER_ARCHITECTURE.md), [Known issues](KNOWN_ISSUES.md) and [Asset credits](ASSET_CREDITS.md). Official platform references: [Vercel Vite](https://vercel.com/docs/frameworks/frontend/vite), [Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [Render Blueprint](https://render.com/docs/blueprint-spec), [Render WebSockets](https://render.com/docs/websocket). Vercel supports WebSockets; a persistent backend is selected for this game's continuously ticking in-memory simulation and room affinity.
