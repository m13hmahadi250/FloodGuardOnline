# Multiplayer setup and playing guide

This guide runs the actual Flood Guard 1.2 expedition with a shared Colyseus server. The production instructions in README.md let friends play from different networks and countries. This supplemental guide also covers optional local/LAN development testing. Frontend and backend must both use protocol version `1.2.0`.

For implementation boundaries, read [MULTIPLAYER_ARCHITECTURE.md](MULTIPLAYER_ARCHITECTURE.md). For current verified results and remaining gaps, read [docs/FINAL_VERIFICATION.md](docs/FINAL_VERIFICATION.md) and [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

## 1. Requirements

On the computer running the servers:

- Node.js **24**, with npm, available from [nodejs.org](https://nodejs.org/en/download).
- The complete extracted project, including `public/assets`, `shared`, `server`, `package.json` and `package-lock.json`.
- A terminal opened in the project root, the folder containing `package.json`.
- Internet access for the initial npm installation. Runtime graphics and sound assets are included locally.

Each player needs a current browser with WebGL support. Enable hardware acceleration for normal gameplay. A keyboard and mouse provide the complete desktop control set. The original controller and touch interfaces remain available, with online action buttons in the co-op HUD.

The dedicated multiplayer server is required for online mode. A static frontend alone can serve single player and display the multiplayer menu, but cannot host a cooperative mission.

## 2. Install and start locally

Run:

```sh
npm ci
npm run dev:coop
```

`npm ci` installs the exact versions in the lockfile. `dev:coop` starts Vite on port **3000** and the Colyseus server on port **2567**. Both processes remain attached to the terminal.

Open:

```text
http://localhost:3000/#multiplayer
```

You can instead open `http://localhost:3000` and select **Online co-op** from the original title menu.

Check the backend independently at:

```text
http://localhost:2567/health
```

It should return JSON containing `ok: true` and the protocol version. A successful health response confirms server availability; it does not by itself verify a game session.

### Windows

Double-click `START-COOP.bat` after extracting the ZIP. It checks for Node/npm, installs dependencies if needed, opens the lobby URL and runs `dev:coop:open`. Keep its window open while playing. If the browser opens before the servers finish starting, refresh once the terminal shows that they are running.

`START-GAME.bat` starts the built frontend for single player. It does not start Colyseus. To use online mode from that frontend, also run `npm run server:dev` or a built/deployed game server.

### Separate terminals

These commands are equivalent to `dev:coop` when run in two terminals from the same project root:

```sh
# Terminal 1
npm run dev
```

```sh
# Terminal 2
npm run server:dev
```

Do not start a second copy of the backend on the same port. If Vite selects a different port because 3000 is occupied, either stop the conflicting process or add the actual frontend origin to `ALLOWED_ORIGINS`.

## 3. Configure `.env`

The project runs on the default local addresses without an `.env` file. Use `.env.example` when choosing explicit addresses or testing from another computer.

Create your local file using one of these commands, or copy it in your file manager:

```sh
# macOS/Linux
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

The relevant variables are:

| Variable               | Meaning                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `VITE_MULTIPLAYER_URL` | Public HTTP(S)/WS(S) address the browser uses to reach Colyseus. Vite reads this for development and embeds it at build time. |
| `HOST`                 | Backend listening interface. Use `0.0.0.0` to accept connections from other computers.                                        |
| `PORT`                 | Backend port, default `2567`.                                                                                                 |
| `ALLOWED_ORIGINS`      | Comma-separated exact frontend origins permitted to connect, including scheme and port. No trailing slash or route.           |
| `NODE_ENV`             | `development` locally; `production` for the deployed server. Production requires explicit `ALLOWED_ORIGINS`.                  |
| `RECONNECT_SECONDS`    | Reconnection grace period, default `30`.                                                                                      |
| `MAX_ROOMS`            | Maximum simultaneous rooms in this server process, default `100`.                                                             |
| `LOBBY_IDLE_MINUTES`   | Time before an inactive lobby expires, default `30`.                                                                          |
| `PUBLIC_ADDRESS`       | Optional public server host/port advertised by Colyseus. Do not include `http://` or `ws://`. See the deployment guide.       |

Examples of valid origins:

```text
http://localhost:3000
http://192.168.1.20:3000
https://floodguard.example.com
```

An origin is **not** a full room link. Do not write `http://192.168.1.20:3000/#multiplayer` in `ALLOWED_ORIGINS`.

After editing environment variables, stop and restart the frontend and backend. After changing `VITE_MULTIPLAYER_URL` for a production frontend, rebuild and publish that frontend again.

## 4. Two players on one computer

Use two independent browser sessions—for example, a normal window and a private window—or open the lobby URL in a fresh tab for each player. Avoid duplicating an already connected tab: browsers can copy its session-storage reconnection token into the duplicate.

### Player 1

1. Enter a nickname with 2–24 characters.
2. Choose an appearance, player color and preferred role.
3. Select **Create room**.
4. Choose a mission, truck, rescue boat, capacity and private/public visibility.
5. Select **Create private room** or **Create public room**.
6. Copy the displayed `FLOOD-XXXXXX` code or invitation link.

### Player 2

1. Open the lobby in the independent browser session.
2. Enter a different nickname and choose an appearance/role.
3. Select **Join room**, enter the exact room code and join.
4. Confirm both names appear in the roster.

Both players select **Mark ready**. The host selects **Start expedition** after the button becomes available. The room requires at least two connected players; every roster member must be connected and ready when starting.

The host's mission and fleet selections are authoritative. Changing the mission, truck, rescue boat, capacity or visibility clears readiness so that the crew confirms the new operation. Guests see the same fleet selections. The game opens the selected original expedition for everyone, and a shared restart retains the selected fleet.

### Original fleet choices

| Truck                  | Original handling                                        |
| ---------------------- | -------------------------------------------------------- |
| Riverline flatbed      | Balanced acceleration and steering; default choice.      |
| Rapid-response carrier | Faster acceleration and higher original top speed.       |
| Six-wheel heavy haul   | Slower acceleration with its original steering response. |

| Rescue boat           | Original handling and layout                          |
| --------------------- | ----------------------------------------------------- |
| Open rescue launch    | Balanced speed, turning and draft; default choice.    |
| Canopy ambulance      | Slower, deeper draft and a dedicated stretcher bay.   |
| Inflatable patrol RIB | Faster response, tighter turning and shallower draft. |

Cargo and people affect the shared load response. Wet roads, river currents and wind are synchronized with mission time. These are the original selectable vehicles with their existing models and coefficient tables; the fleet cannot be changed after the expedition begins.

## 5. Two to four computers on one LAN

Only one computer needs to run the frontend and backend. The others can use its hosted frontend in their browsers.

### A. Find the server computer’s address

For example, the server computer might have the private IPv4 address `192.168.1.20`. On Windows, `ipconfig` displays the IPv4 address for the active Wi-Fi/Ethernet connection. Use that network address, not `127.0.0.1` and not an inactive adapter’s address.

The address below is an example. Replace it everywhere with the actual address of the server computer.

### B. Set the server computer’s `.env`

```dotenv
VITE_MULTIPLAYER_URL=ws://192.168.1.20:2567
HOST=0.0.0.0
PORT=2567
NODE_ENV=development
ALLOWED_ORIGINS=http://192.168.1.20:3000,http://localhost:3000,http://127.0.0.1:3000
RECONNECT_SECONDS=30
MAX_ROOMS=100
LOBBY_IDLE_MINUTES=30
```

Do not leave `VITE_MULTIPLAYER_URL=ws://localhost:2567` for this setup. On the friend’s browser, that would point at the friend’s own computer instead of the shared server.

### C. Restart and allow incoming connections

Run:

```sh
npm run dev:coop
```

Both servers bind to interfaces accessible from the LAN. If the operating system prompts about Node network access, permit access on the trusted private network. If necessary, allow inbound TCP ports **3000** and **2567** in the server computer’s firewall.

All computers must be able to communicate over the network. Some guest Wi-Fi networks isolate devices from each other; use the main network or another network where device-to-device traffic is allowed.

### D. Open the same frontend URL on every computer

```text
http://192.168.1.20:3000/#multiplayer
```

Create one room, then have the other players join its code. The capacity can be set to 2, 3 or 4. Every client must use the same backend and compatible project version.

A useful diagnostic from the second computer is:

```text
http://192.168.1.20:2567/health
```

If this cannot load, first resolve the address, process or firewall problem. The room code cannot solve a connection to the wrong server.

### E. If each computer serves its own frontend

Point every frontend at the same `VITE_MULTIPLAYER_URL`. Add **each frontend’s exact origin** to the backend’s `ALLOWED_ORIGINS`.

For example:

```dotenv
ALLOWED_ORIGINS=http://192.168.1.20:3000,http://192.168.1.35:3000,http://localhost:3000
```

Do not run independent backends and expect a room on one backend to appear on the other. Room codes are resolved by the server to which the browser is connected.

## 6. Friends on different internet connections

Private LAN addresses such as `192.168.1.20` are not public internet destinations. For remote friends, deploy the frontend and the dedicated Node server using [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

A typical configuration is:

```dotenv
# Used when building the frontend
VITE_MULTIPLAYER_URL=wss://your-floodguard-server.example.com
```

```dotenv
# Used by the dedicated production server
NODE_ENV=production
HOST=0.0.0.0
PORT=2567
ALLOWED_ORIGINS=https://your-floodguard-frontend.example.com
```

TLS is terminated by the hosting platform or reverse proxy. The public WebSocket endpoint must remain connected to the long-running server process. A frontend loaded over HTTPS must use HTTPS/WSS; browsers reject insecure WS connections from secure pages.

No deployment has been performed by this ZIP. A host account, reachable server and public URLs are still needed for internet play. The included Docker/Compose configuration runs the dedicated server; it does not publish the frontend by itself.

### Server address override in the lobby

Before joining a room, expand **Server connection** in the multiplayer screen and enter the common server address. This is useful for testing a server without rebuilding the frontend. The address preference is retained only in that browser tab’s session storage.

Invitation links carry the room code, not a private server credential or reconnection token. If you use a manual server override, tell your friend which server address to use as well.

## 7. Co-op controls and role changes

The lobby roles are preferences for communication. They do not reserve vehicles or restrict your abilities. Vehicle control ownership is assigned by the server when a player claims an accessible operator position.

| Task                                                   | Control                                            |
| ------------------------------------------------------ | -------------------------------------------------- |
| Drive an available nearby vehicle or take its controls | **V**, or **V · Drive** in the online HUD          |
| Board as a passenger                                   | **G**, or **G · Ride**                             |
| Leave the current vehicle                              | **F**, or **F · Exit**, when exit conditions allow |
| Perform the displayed contextual action                | **Hold E**, or hold the online **Interact** button |
| Walk/drive/steer                                       | **W/S** and **A/D**, or arrow keys                 |
| Run on foot                                            | **Shift**                                          |
| Jump on foot                                           | **Space**, release before jumping again            |
| Brake a vehicle                                        | **Space**                                          |
| Move a crane trolley / hoist                           | **A/D** and **W/S**                                |
| Helicopter climb / descend                             | **Space / Shift**                                  |
| Helicopter side movement                               | **Z / C**                                          |
| Open local pause menu                                  | **P**                                              |
| Read current control guidance                          | **H**, or the original **Controls** button         |

On a standard gamepad, **X** takes nearby controls or exits your current vehicle, **D-pad Up** boards as a passenger, **A** is the held interaction and **B** jumps on foot. Crane hoist/trolley use the left stick. Helicopter yaw uses **LB/RB**, sideways flight uses left-stick X, and **RT/LT** climb/descend. Physical device validation is described in `KNOWN_ISSUES.md`.

Jumping requires a supported walking surface and respects ferry stairs and roof clearance. Land before boarding a vehicle. The server synchronizes the jump with the rest of the crew; holding Space does not repeatedly launch the player after landing. Space keeps its existing braking/climb meaning while operating vehicles.

A rescue/cargo action must remain valid while its hold meter fills. Stop the vehicle, align with the target and check the displayed reason if the interaction is blocked. Passenger seats and rescued villagers are separate authoritative records; joining the crew does not count as rescuing an NPC.

To exchange duties, the current operator exits safely, then another player approaches the operator position and presses **V**. Where an unattended vehicle permits it, a current passenger can take its free controls. Boats, ferries, cranes, the ship and helicopter become usable at their corresponding mission stages.

### Suggested two-player workflow

One player drives the convoy while the other rides and monitors the objective. At the crossing and unloading stages, share the ferry and crane duties. After the launch is afloat, one operates the rescue craft while the other rides, watches the approach and coordinates the next destination. Both can exchange roles as needed. The first mission teaches the original collection → ferry → crane → rescue → shelter sequence.

### Pausing and mission restart

The pause menu is local. The shared timer and other players continue, and your controls are neutral while paused. The host can restart the expedition through the team restart control; this resets the mission for everyone. Restart requires at least two connected players.

Mission success/failure is decided by the server and displayed to the team. Single-player checkpoints are not used as multiplayer authority and do not restore a terminated online room.

## 8. Disconnecting and reconnecting

The default grace period is 30 seconds. If the network briefly drops, keep the game open while the client reconnects. The server rejects stale input, releases the disconnected operator’s vehicle control and retains the shared mission.

Reloading the same tab can restore its reserved session using the cached reconnection token. The token is not placed in an invite link. Opening a new unrelated browser session creates a new player rather than restoring another player’s identity.

If the reservation expires, the player cannot join an already-running expedition as a fresh session. The crew must create a new lobby to add that player again. If the server process stops or restarts, its in-memory rooms end; browser reconnection cannot recreate them.

Use **Leave room** or the game’s menu navigation for an intentional departure. The host indicator transfers to a remaining player when appropriate; the dedicated server remains the simulation authority.

The host may remove a disconnected reserved player as well as a connected player. Removing the reserved seat invalidates that player's reconnect token immediately. A walking player reconnecting on a ferry returns grounded at the same local support point on the ferry's current pose; an unattended airborne pilot uses the existing safe seat-restoration path.

## 9. Common problems

| Symptom                                                   | What to check                                                                                                               |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| The menu opens, but Create/Join cannot connect            | Start the dedicated server and check `/health`. A frontend-only process is insufficient.                                    |
| It works on the host computer but not a friend’s computer | Replace `localhost` with the host’s real LAN address; verify `HOST=0.0.0.0`, firewall ports and network isolation.          |
| A connection is rejected despite `/health` working        | Add the browser’s exact frontend origin to `ALLOWED_ORIGINS`, then restart the server. Check both scheme and port.          |
| The page is HTTPS and the server is `ws://`               | Use an HTTPS/WSS server endpoint with TLS.                                                                                  |
| A room code is unavailable                                | Confirm the code and server address. The room may have ended, expired or already started.                                   |
| A room is full or Start is disabled                       | Respect its configured capacity; wait for at least two connected players and every ready check.                             |
| A color change is rejected                                | That color belongs to a teammate. Choose another available color.                                                           |
| A vehicle cannot be entered                               | Approach its interaction point, check the mission stage and ensure another operator has not claimed it.                     |
| An NPC does not board                                     | Hold E continuously while stopped/aligned, with the necessary equipment and free rescue seats. Read the contextual message. |
| A disconnect does not recover                             | The 30-second reservation may have expired or the dedicated server may have restarted. Create a new crew when needed.       |
| Changes to a deployed server URL have no effect           | `VITE_MULTIPLAYER_URL` is built into the frontend. Rebuild and redeploy after changing it.                                  |
| The Windows single-player launcher shows an old build     | Run `npm run build`; the launcher only builds automatically when `dist/index.html` is absent.                               |
| Graphics fail or the expedition cannot start              | Check WebGL/hardware acceleration and browser console errors. Keep the local assets directory intact.                       |

## 10. Verify your installation

From the project root:

```sh
npm run typecheck
npm run build:all
npm test
```

To run the browser suite:

```sh
npx playwright install chromium
npm run test:browser
```

The browser suite starts its own Vite/backend processes using `playwright.config.ts`. Close conflicting processes or use the configured reuse behavior deliberately. The network tests run against real HTTP/WebSocket connections; the gameplay tests inspect the authoritative simulation. Read the test report for which paths were exercised and which scenarios use explicit checkpoint fixtures.

For a human co-op check, verify both browsers see the same mission, roster and vehicle occupancy; drive a vehicle and watch it from the other client; change operator safely; complete a valid shared interaction; then test a temporary disconnect. These checks complement the automated tests and are useful before inviting friends to a newly deployed server.

## Team coordination in release 1.2

The co-op HUD provides **Team commands**, **Team map** and the live **Tasks** summary. Opening a team panel releases gameplay controls; typing and map navigation do not drive a vehicle, while the authoritative mission continues for the crew. Escape or the Close button returns to the expedition.

In Team tasks, accept an assignment, volunteer for open work, release a responsibility or ask the host to assign it. Locate opens the real surveyed destination on the expanded map. Verify / report asks the server to check actual task conditions; it cannot manufacture a rescue, cargo item or victory. Task requirements adapt to the available crew and an absent assignee cannot permanently lock a mission. Two players can complete the supported mission rules. Additional crew can take parallel loading, scouting, navigation and rescue responsibilities without permanent role restrictions.

At a safely stopped truck, supported passenger/nearby crew can load real depot supplies. At a safely stopped launch, passengers or crew at the landing can perform supported NPC/cargo boarding or handover. All actions retain actual proximity and capacity checks. For a full four-person crew, free passenger places before boarding villagers. Choose the relevant accepted supply/rescue task when several interactions are available.

Quick commands include truck/boat/ferry/crane/helicopter requests, help, follow, regroup, danger, supplies, shelter and completion. Choose the whole crew or a teammate and optional task context. An Objective completed command requires a server-verified completed task. Team chat retains 24 short room messages, up to 160 characters each. A sent draft clears only after server confirmation; if the network fails it remains available to retry.

The map shows authoritative teammates, roles, colors, heading, vehicles/operators, distances, supplies/cargo, real NPC pickup or handover sites, shelters, mission targets and shared markers. Drag to pan, use zoom/Overview/Follow me, choose a contact, or Locate a task. Routes are surveyed road/channel suggestions or explicitly labelled bearings, not obstacle-clearance guarantees. Pick a marker type and Place marker, then select the map location. Markers are server-confirmed, expire after 30 seconds and are limited to two per player. Layer controls reduce clutter.

Optional server regions and domain migration require hosting configuration only; see the README. A running room stays on its original server region. Share its invitation link so distant friends join that same room.
