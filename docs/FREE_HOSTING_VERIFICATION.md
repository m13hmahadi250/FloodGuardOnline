# Free-hosting configuration verification — 1.2.0

The input was the full `FloodGuard_Online_Coop_Final_Production_Fixed.zip` (Vercel hotfix, 374 files). This revision changes deployment configuration and documentation only. It does not change the game, multiplayer protocol, dependencies, rendering, physics, assets or previous hotfix.

Executed checks:

- All 373 entries of the input SHA-256 manifest matched the input archive.
- Parsed the Render YAML with PyYAML and checked one Free Docker web service, Singapore, one instance, `/health`, automatic deployments off, existing Dockerfile, one room and the current exact allowed origin. All Blueprint environment values matched the hosted backend example.
- Imported the actual `server/config/config.ts` on Node 22.16.0 with experimental native TypeScript stripping, using the Blueprint's environment values. Production configuration, port, room cap, reconnect, proxy and lobby limits passed; the new website origin was accepted, the retired origin and an unrelated origin rejected.
- Executed the actual Vercel deployment validator: missing backend configuration is allowed; a secure public backend plus the new domain is accepted; insecure and localhost backend URLs are rejected.
- All prior files remain present; all code, dependencies and assets are byte-identical to the recovered hotfix.

Official hosting references: https://render.com/docs/blueprint-spec, https://render.com/docs/free, https://vercel.com/docs/plans/hobby. The Free service can sleep, restart, or be suspended at quota limits. Four-player performance on 0.1 CPU/512 MB remains unmeasured. The single-room cap is a conservative configuration, not a capacity benchmark. No npm install, fresh complete build, live Render/Vercel deployment, actual online gameplay test, account or billing changes were performed for this configuration-only revision. Previous reports remain historical records.
