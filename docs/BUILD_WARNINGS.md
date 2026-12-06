# Vercel/npm build warnings

This maintenance change addresses the npm warnings reported on 6 December 2026. The warnings alone do not identify the cause of low FPS, vehicle jitter, teleporting or slow multiplayer updates. Client rendering and multiplayer timing require separate diagnosis.

## Install-script approvals

The locked dependencies include these install-time scripts:

| Dependency | Script | Project policy |
| --- | --- | --- |
| `esbuild@0.28.2` | `postinstall: node install.js` | Approved for this exact version |
| `msgpackr-extract@3.0.7` | `install: node-gyp-build-optional-packages` | Approved for this exact version |

`package.json` now records these two approvals in `allowScripts`. They apply to frontend and backend installations. No dependency version, integrity hash or package resolution was changed. The lockfile does not need regeneration for this policy-only change.

Keep the committed `package-lock.json` and use `npm ci`. Do not disable all dependency scripts, approve every package indiscriminately, delete the lockfile or upgrade npm just to hide the warning. If a future dependency update changes an approved version, review its install script and update the approval deliberately.

To inspect outstanding approvals with a current npm 11 release:

```bash
npm install-scripts ls
```

## Unsupported `cache-dir` environment setting

npm interprets `npm_config_cache_dir` and `NPM_CONFIG_CACHE_DIR` as the unsupported configuration option `cache-dir`. Its supported cache-directory setting is `cache` (`npm_config_cache` / `NPM_CONFIG_CACHE`). The provided game source did not contain a `cache-dir` setting; the deployment log alone cannot establish which external build setting introduced it.

The committed `vercel.json` removes only those two obsolete variables when launching the two Vercel build commands:

```bash
env -u npm_config_cache_dir -u NPM_CONFIG_CACHE_DIR npm ci --no-audit --no-fund
env -u npm_config_cache_dir -u NPM_CONFIG_CACHE_DIR npm run build
```

All other environment variables, including the valid npm cache setting and `VITE_MULTIPLAYER_URL`, remain available. Warning output stays enabled. These commands use Vercel's Linux environment; they are not commands to paste into Windows PowerShell. Normal local commands remain `npm ci` and `npm run build`.

Vercel should use the committed configuration. If an existing project-level command override causes the build log to show different commands, align that override with `vercel.json` or remove the override. A warning emitted by Vercel's own tooling before it runs the project commands is outside this project's control.

## Verification and limits

Verified with Node 24.22.3 and npm 11.19.1:

- npm's approval command, using a temporary copy of the actual manifest and lockfile, generated the exact version-pinned keys committed here.
- Setting the obsolete cache variable reproduced the reported warning; removing only that variable before running npm eliminated that warning.
- `npm install-scripts ls` was checked against the installed project dependencies after applying the approvals. See the release verification report for the final build and gameplay results.

This does not constitute a Vercel cloud deployment or a measurement of the user's device or Render instance. It makes no claim that silencing installation warnings improves gameplay performance.

## Official documentation

- npm install-script approvals: <https://docs.npmjs.com/cli/v11/commands/npm-install-scripts/>
- npm environment configuration and supported `cache` option: <https://docs.npmjs.com/cli/v11/using-npm/config/>
- Vercel package-manager selection and custom install commands: <https://vercel.com/docs/package-managers>

Documentation checked 6 December 2026. This project keeps the Node 24 engine requirement and existing dependency lockfile.
