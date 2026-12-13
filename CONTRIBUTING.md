# Contributing to Switchyard

Start with the [setup guide](docs/getting-started.md) and [architecture map](docs/architecture.md). Use Node.js 22 with npm. Install the locked dependencies with `npm ci`. Keep development dependencies installed for the tooling and artwork generator.

## Check a change

Run these commands from the repository root.

```sh
npm test
npm run check:3d
npm run test:setup
npm run test:setup -- --3d
```

| Check | What it exercises |
| --- | --- |
| `npm test` | Node tests including CLI routing, model selection, auth, recovery, and terminal rendering |
| `npm run check:3d` | Local module resolution, model manifest, and optional GLB budgets |
| `npm run test:setup` | A disposable local sidecar and headless browser through setup, model changes, and reload |
| `npm run test:setup -- --3d` | The same flow with a WebGL canvas and software rendering in the isolated test browser |

The browser checks require Chrome or Chromium. Set `SWITCHYARD_CHROME` to an absolute browser executable path if it is not detected. The checks use a synthetic registry and temporary workspace. They do not need a paid provider account.

To inspect screenshots, set `SWITCHYARD_SCREENSHOTS` to an output directory outside the repository. For manual testing, use the [separate profile instructions](docs/getting-started.md#return-to-your-work). Never test erase or recovery changes on your regular workspace.

## Desktop development

The Tauri shell is a separate build target. It requires Rust, Cargo, the platform's Tauri 2 build dependencies, and a supported host for the bundled Node binary. `node scripts/stage-frontend-dist.mjs` checks and stages the frontend without compiling the shell. `npm run desktop:dev` prepares Node, stages the frontend, and starts Tauri. The bundle configuration currently targets Windows NSIS. Native packaging and signing require separate platform verification.

## Open a pull request

- Describe the problem and include steps to reproduce it. List the checks you ran.
- For visual changes, include before and after captures from a clean test profile.
- For harness changes, include a fixture that runs without private credentials. Cover a failure or cancellation as well as a successful reply.
- Keep workstation data, generated desktop bundles, logs, provider tokens, and private artwork out of commits. Include attribution for new third-party assets.

Use [private security reporting](SECURITY.md) for sensitive issues.
