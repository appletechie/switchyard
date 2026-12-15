# How Switchyard works

The browser and desktop shell share a frontend. A Node process, called the sidecar, serves the local UI and API, owns workspace state, and launches configured tools. The browser build starts directly from the checked-in files.

## Operations and research

The [subsystem register](repository-audit.md) maps platform boundaries and legacy dependencies. The [operations service](../sidecar/operations-status.js) joins live runs, journals, approvals, schedules and per-run evidence. The [headquarters UI](../frontend/app/headquarters.js) refreshes that projection on events, after reconnect and on a timer. It supplies the same activity to the 3D renderer. Scene animations never write mission status.

[Business state](../sidecar/business.js) uses serialized, revision-checked actions. [Paper trials](../sidecar/business-trial.js) and [private ledger reads](../sidecar/business-finance.js) use separate calculations. Scheduled [worker policy](../sidecar/runtime-workers.js) is enforced by the controller, independently of staffing, operator reviews and game credits.

## A direct chat turn

```mermaid
flowchart LR
    A[Chat] --> B[Local sidecar]
    B --> C{Selected harness}
    C -->|Built-in| D[Switchyard agent loop]
    D --> E[Model provider]
    C -->|External| F[Review launch]
    F -->|Approved| G[CLI process]
    F -->|Denied| H[Stop]
    G --> I[Reply and activity]
    E --> D
    D --> I
    I --> A
```

1. [The picker](../frontend/app/harness-picker.js) reads the host's harness catalog. The [runtime registry](../sidecar/runtime-registry.js) owns per-agent selections and revisions. The browser caches selections and can import earlier preferences. [Model discovery](../sidecar/harness-models.js) uses aliases, a local cache, or a CLI listing command.
2. [The local API](../sidecar/index.js) receives the request. [Request authentication](../sidecar/apiauth.js) checks local origins and session credentials. A harness choice identifies a server-side registration.
3. For an external turn, [the adapter](../sidecar/external-harness.js) prepares bounded conversation text and the command preview. After approval, it launches the registered executable with an argument array, sends input through stdin, and decodes text or structured events.
4. The frontend receives updates through the local API and event stream. Chat presents the answer while the room reflects the agent's activity. Denying a launch leaves the CLI stopped.

## Source map

| Area | Start here |
| --- | --- |
| Browser entry and application state | [frontend/index.html](../frontend/index.html), [frontend/app](../frontend/app/) |
| 3D scene, camera, props, and overlays | [frontend/renderer3d](../frontend/renderer3d/), [local Three.js modules](../frontend/vendor/three/) |
| 2D view and terminal graphics | [frontend/js/assets.js](../frontend/js/assets.js), [sprite generator](../scripts/generate-art.mjs) |
| Tools, providers, local credentials, skills | [sidecar](../sidecar/) |
| Shared definitions | [shared](../shared/) |
| Terminal interface | [bin/switchyard.js](../bin/switchyard.js) |
| Native shell and sidecar lifecycle | [src-tauri](../src-tauri/) |
| Optional relay implementation | [relay](../relay/) |
| Process fixtures and browser tests | [test](../test/), [scripts/qa](../scripts/qa/) |

## Rendering

The 3D renderer builds the room and agents procedurally. The vendored Three.js modules let the scene load without a script CDN. External model files are optional. An empty GLB manifest is expected for this distribution.

Append `?renderer=3d` or `?renderer=2d` to the local URL to compare views. The 2D and terminal clients use checked-in robot poses and furniture tiles. Run `node scripts/generate-art.mjs` from the repository root with Node 22.12 or newer to regenerate them after editing the drawing code.

## Development boundaries

Keep executable registration and validation on the host. Use synthetic inputs and an isolated workspace when changing routing, approval, or recovery code. Extend the [adapter tests](../test/external-harness.test.js) for protocol changes and the [browser test](../scripts/qa/switchyard-setup.mjs) when changing first-run behavior.

See [Contributing](../CONTRIBUTING.md) for the commands and [Privacy](../PRIVACY.md) for data flow.
