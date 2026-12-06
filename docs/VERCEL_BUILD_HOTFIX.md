# Vercel build hotfix — release 1.2.0

The reported Vercel build reached `vite build` after installing dependencies but stopped inside `validateDeploymentEnvironment` because neither `VITE_MULTIPLAYER_URL` nor `VITE_MULTIPLAYER_SERVERS` was configured. The npm warnings in that log were not the build-stopping error.

## Corrected behavior

- A missing or blank backend configuration now emits an informational warning and allows the Vite build to continue on Vercel. This makes a single-player-first deployment possible.
- Supplied endpoints still undergo the existing secure public URL, credential, placeholder, private host, and regional-directory validation. A configured invitation URL is checked even when no backend is configured.
- The online lobby preserves the missing-backend guidance and opens the server settings by default if no address is configured. It does not invent a server or silently use the static website as its multiplayer backend.
- To enable online co-op, deploy the supplied persistent backend, set its exact allowed frontend origin(s), set `VITE_MULTIPLAYER_URL` or `VITE_MULTIPLAYER_SERVERS` in Vercel, and redeploy. Do not enter a fake backend hostname to suppress a warning.

## Checks actually executed for this hotfix

- All 5 existing/updated `tests/serverAddress.test.ts` cases passed, including missing/blank Vercel environment values, valid WSS/HTTPS endpoints, invalid and insecure endpoints, regional configuration, and invitation handling. Ran on Node 22.16.0 with native experimental type stripping and a temporary extensionless-import resolver outside the release archive.
- TypeScript transpilation/syntax checks passed for the modified lobby, multiplayer client and regression test. These are not a full project typecheck or bundled build.
- The recovered original release matched all 372 entries in its existing SHA-256 manifest. No original files were removed; the hotfix changes only the deployment validator, two lobby/connection-guidance source files, one regression test, and relevant documentation/example configuration. All original assets, dependency manifests/lockfile, backend, physics and graphics files are preserved. The release manifest is refreshed for this archive.
- Full dependency installation and a fresh Vite build could not be run here: the environment cannot resolve `registry.npmjs.org`, and an offline `npm ci` failed with `ENOTCACHED`. No live Vercel deployment, multiplayer hosting, browser gameplay or full build result is claimed for this hotfix. Earlier verification reports remain historical records for the original 1.2.0 release, not new test runs.

No GitHub upload or remote deployment was performed. After copying the hotfix over the existing Git working folder, commit and push normally, then check the new Vercel build log. The missing-variable warning is expected until a public backend is configured.
