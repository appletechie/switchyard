# Switchyard repository audit

The starting point was revision `b56a7c6` with 2,470 tracked files. Over half were artwork. The browser entry referenced 284 scripts and 54 stylesheets, while the Node host alone spanned 35,354 lines. File count is a poor proxy for the cost of owning a subsystem. The priorities are to keep operational decisions on the host, share pure contracts and remove duplicate presentation code only after its callers move.

## Dependency map

```mermaid
flowchart TD
  Operator --> HQ[Operations, team and inspector]
  HQ -->|read status, review actions| API[Authenticated sidecar routes]
  API -->|snapshot and events| HQ
  HQ -->|roster and selection| Scene[Workshop or 2D floor]
  Scene -->|inspect| HQ
  Chat[Chat and terminal] --> API
  Desktop[Tauri desktop] --> API
  API --> Runtimes[Registry and execution adapters]
  API --> Scheduling[Schedules, loops and Night Shift]
  Scheduling --> Admission[Permission, budget and concurrency checks]
  Admission --> Runtimes
  Runtimes --> Execution[Built-in tools, approved local CLI or configured worker]
  Execution --> State[Runs, source receipts and artifacts]
  State --> Operations[Report and outcome projections]
  Operations --> API
  API --> Contracts[Shared contracts]
  HQ --> Contracts
  Chat --> Contracts
  API -. remaining legacy imports .-> Legacy[Browser modules]
  Chat -. VM loader and app wrappers .-> Legacy
```

The diagram shows product dependencies. The machine inventory counts static module references, including compatibility shims. A runtime such as a CLI may own its own tool calls after launch. The UI must indicate which controls the selected adapter can enforce. A successful run can yield a blocked research report, a workshop patch can be kept without installation, and an unpriced run has unknown cost.

## Where to extract shared logic next

At `b56a7c6` the scanner found 159 distinct server, CLI and shared imports of browser modules. The first extraction removed 85 of those pairs by moving six pure modules into `shared/`. The largest reductions came from run outcomes (47), turn kinds (26) and pipeline decisions (8). The same comparison found no new reverse imports.

Of the 74 remaining pairs at that point, 10 targeted `usertext.js`, six targeted `memtruth.js`, six targeted `fork.js` and five targeted `steering-message.js`. Check those modules for browser state and side effects before moving them. Use the same fixtures for the sidecar, terminal and browser, then move the consumers and remove each shim only after verifying old saves and packaged builds. Count each source and destination together so swapping one dependency for another remains visible.

## Disposition register

Every path in the inventory maps to the first matching rule in [the scanner](../scripts/repo-audit.mjs). The register describes the intended boundary and the next safe change. A removal candidate remains in use until its replacement passes the listed checks.

| Area | Disposition | Boundary and next check |
| --- | --- | --- |
| release | Keep | Root package, lockfile, Git settings and CI. Test clean installs under Node 22 and refuse new reverse imports. |
| docs | Keep | User guides, public media, notices, license and disclosure policy. Refresh screenshots with fixture data and preserve attribution. |
| deploy | Isolate | Dockerfiles, Compose, proxy, seccomp and harness install locks. Compare service limits and mounts in staging. Keep production data out of fixtures. |
| tests | Expand | Node suites, process helpers, demo harness and browser scenarios. Exercise fresh setup, existing saves, cancellation, reconnect and blocked outcomes. |
| tooling | Keep | Packaging, art generation, local validation, deployment scripts and audit. Distinguish offline validation from release operations. |
| contracts | Extract here | Events, schema, specialty and clock contracts plus autonomy, run outcomes and turn kinds. Keep pure modules consumable from both Node and browser clients. |
| terminal | Refactor | CLI and terminal UI. Replace direct browser loads and parsing of app functions with shared prompt and onboarding APIs after parity tests. |
| desktop | Isolate | Tauri lifecycle, webview recovery, credentials, native icons, installer and update verifier. Verify the staged shared files and signed native builds separately. |
| relay | Isolate | Optional remote service and mobile client. Keep its transport and login boundary explicit. Include its font dependency before removing legacy assets. |
| web-shell | Consolidate | Browser entry, HQ, setup, command palette and harness picker. Preserve deep links, older sessions, shortcuts and access to emergency controls. |
| presentation | Consolidate | CSS and visual themes. Prefer Inter for prose and a code face for identifiers. Retire overlapping CRT and glass rules one surface at a time after responsive and focus checks. |
| artwork | Keep selectively | Fonts, brand, sprite sheets, furniture, sound and model manifests. Check 2D, CLI, relay and desktop references before pruning a file. |
| vendor | Isolate | Pinned offline renderer modules. Check local import resolution, asset integrity and license notices on updates. |
| scene | Keep | Three.js camera, geometry, skins, picking, overlays and prototype. Make a station open the same inspector as its list entry. Test draw budgets and reduced motion. |
| floor | Refactor | World, layout, sprites, editor, 2D backdrop and utility scripts. Extract snapshot and event reconciliation before lazy loading the renderer. Preserve saved coordinates. |
| windows | Consolidate | Legacy panels, recipes, plugin kit and work hub. Move duplicate entry points behind one navigation model. Keep old commands routed until parity. |
| client | Refactor | Chat, channel state, prompts, agent stores, save handling, approvals and optional UI features. Share projections and loading states across clients. |
| host | Split | Sidecar entry, server wiring and route handlers. Extract cohesive read models first. Preserve origin checks, API authentication, cancellation and in-flight state. |
| runtimes | Keep modular | Providers, ACP, CLI harnesses, registry, execution profiles and worker transport. Contract-test model selection, unavailable tools, denial, stop and failure per adapter. |
| operations | Expand | Status projection, reports, business records, runs, quest and delivery evidence. Keep outcome distinct from execution. Validate completion against receipts and operator decisions. |
| scheduling | Refactor | Routing, triggers, routines, Night Shift, workshop, oversight, loops and admission limits. Expose each active constraint, its owner and eligible time without altering permissions. |
| safety | Keep | Capability and network controls, auth, ownership, spending, consent, halt and execution policy. Test denial and replay before changing a route. |
| state | Preserve | Persistence, workspace ownership, checkpoints, memory, turns, transcripts and recovery. Back up before migrations and verify round trips with old saves. |
| tools | Isolate | Built-ins, skills, MCP, connectors, browser controls, app and plugin templates. Require explicit grants and preserve source provenance through summaries. |
| integrations | Optional | Channel adapters, remote sessions, maps, media, Spotify and voice. Load on demand and exercise disabled and missing-service paths. |
| services | Split by use | Remaining host helpers including billing, model accounting, discovery and diagnostics. Move individual services with focused tests as their entry points stabilize. |

## Reproduce and review

Run from a Git checkout with Node 22. All commands below inspect local files only.

```sh
node scripts/repo-audit.mjs
node scripts/repo-audit.mjs --json
node scripts/repo-audit.mjs --check --base HEAD
```

The default comparison is the current checkout against `HEAD`. Supply the pre-change SHA to inspect a committed series. CI compares pull requests to the base commit and main pushes to the previous tip. The check fails on unassigned files, missing register entries or new server, CLI, shared or relay imports of browser modules. Removing an existing edge cannot offset an added edge. For a new subsystem, add its path rule and register row together.

JSON includes per-path inventory, cross-area edge counts, the full list of browser imports and changes from the comparison revision. The local scan includes untracked, nonignored files to catch new code before commit. Inspect the list before sharing it. Symlink targets are never read from the working tree.

The import scan covers literal JavaScript module references, common path joins and the existing CLI loader wrappers. It does not evaluate generated code, resolve arbitrary expressions, infer browser globals or measure runtime traffic. Static serving of UI assets, native packaging, nested executable permissions, deployment health and live agent output require separate checks. Passing this gate alone does not establish that a component is unused or safe to delete.
