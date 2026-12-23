# Harnesses and models

A harness runs the agent loop. It decides how to call a model, use tools, and return an answer. A model selection tells that harness which model to request on its next launch.

Switchyard can run the loop itself or pass a direct text turn to a CLI. The managed route handles groups, attachments, recipes, delegated workflows and ordinary schedules. A separate opt-in worker can run approved, text-only scheduled drafts.

## Try a local demo

This [example program](../examples/demo-harness.cjs) counts the bytes it receives and reports the model flag. It discards the prompt and makes no network requests. The names `small` and `large` exercise the picker without running inference.

From a checkout with dependencies installed, stop your current server and run the following in a macOS or Linux shell. The temporary registry contains absolute paths for your Node executable and this checkout.

```sh
demo_dir="$(mktemp -d)"
node examples/demo-harness.cjs --registry > "$demo_dir/harnesses.json"
SWITCHYARD_HARNESSES_FILE="$demo_dir/harnesses.json" npm start
```

1. On a new profile choose **Set up workspace → Choose harness → Choose a local harness**. In an existing workspace open a direct chat and click the harness control below the message box.
2. Choose **Local demo**, select **small**, and finish setup. If asked, review **Enable This Computer** before granting access.
3. Send a test message and inspect the launch. The executable should be Node and the arguments should include `demo-harness.cjs --model small`.
4. Approve the launch. The reply should report the byte count and `small`. Change the model to **large** and repeat. The byte count includes the recent conversation.

Stop the demo with **Ctrl+C**. Run `npm start` without the environment variable to return to the normal registry. Select another installed harness if the browser remembers the demo.

## Included adapters

Install and authenticate each CLI on the host. The server searches absolute directories on its PATH. An **Installed** badge indicates an executable was found. Account access, available models, and CLI versions can vary.

Claude Code and Codex show a separate sign-in hint. **Local file found, sign-in unverified** means a nonempty local credential file exists. It can be expired, invalid or unused. **Sign-in unknown** also covers keychain and environment-based sign-ins. Run the CLI's own sign-in process as the same user on the controller, then choose **Check again**. This hint has no effect on worker approval or model access.

| Harness | Executable | Model source | Optional binary override |
| --- | --- | --- | --- |
| Claude Code | `claude` | Aliases or exact IDs | `SWITCHYARD_HARNESS_CLAUDE_CODE_BIN` |
| Codex | `codex` | Local model cache or suggestions | `SWITCHYARD_HARNESS_CODEX_BIN` |
| Pi | `pi` | CLI model list | `SWITCHYARD_HARNESS_PI_BIN` |
| Antigravity | `agy` | CLI model list | `SWITCHYARD_HARNESS_ANTIGRAVITY_BIN` |
| Oh My Pi | `omp` | CLI model list | `SWITCHYARD_HARNESS_OMP_BIN` |

Set an override to an absolute executable path before starting the server. Shell aliases and functions are unavailable. On Windows, use an executable directly or register the runtime with a fixed script argument.

## Change the model

Click the model control beside the harness in **Chat**. Choose a listed model, **Use exact ID** for a built-in adapter, or **CLI default** to remove the override. Use **Refresh models** after changing accounts or installing a model on the host. Codex checks `$CODEX_HOME/models_cache.json`, usually `~/.codex/models_cache.json`. A suggestion does not guarantee account access.

Selecting a direct chat route for a saved agent records the runtime and model on the controller so your other devices can pick them up. Switchyard remembers other model choices in the browser. Existing browser-only choices remain local until you select them again. A change from another window can require you to check the new route and resend. No selection grants launch permission or changes your CLI's global settings.

## Register your own program

Create a JSON array in a file controlled by the operator, outside the project an agent can edit. Use actual absolute paths for your machine.

```json
[
  {
    "id": "my-agent",
    "label": "My agent",
    "command": "/usr/bin/python3",
    "args": ["/opt/my-agent/main.py", "--quiet"],
    "format": "text",
    "models": ["fast", "precise"],
    "modelFlag": "--model"
  }
]
```

```sh
SWITCHYARD_HARNESSES_FILE="$HOME/.config/switchyard/harnesses.json" npm start
```

- Use a unique ID beginning with a lowercase letter, followed by lowercase letters, digits, or hyphens. Built-in IDs are reserved.
- The host starts the executable directly with fixed arguments. Leave credentials out of the file and arguments.
- The `text` protocol writes UTF-8 conversation text to stdin and closes it. Write a nonempty reply to stdout, diagnostics to stderr, and exit with code zero.
- The optional `models` list restricts choices. Switchyard appends the flag and selected model as separate arguments. Omit both model fields for a program that always chooses its own model.
- A turn times out after 20 minutes. Standard output and standard error share an 8 MiB limit. Replies are limited to 524,288 characters.

## Context and permissions

Each direct turn starts a new process. The current request can include up to 24 earlier user and assistant messages, within a 48,000-character history budget. Switching providers in a session can share that text across providers. Start a new session to separate contexts.

A launch begins in an approved project directory or the agent's harness directory. The working directory alone cannot restrict access to other files. The CLI can use its own credentials, run tools, and incur charges. Review [security](../SECURITY.md) before connecting an executable. After an interrupted launch, inspect any changes before retrying.

The controller stores the CLI name, requested model, any model reported by the CLI, and a bounded trace of tool names, results and timing. A result missing when the process exits is incomplete. Tool inputs and raw results stay out of this trace. A CLI can omit its model, token usage or cost. Treat those fields as unknown.

## Rehearse isolated workers offline

Run this check on a Linux staging host with Node 22, cgroup v2 and rootless Podman. Build from a trusted checkout. The build may download the base image and pinned packages. The check itself needs no provider account or API keys.

```sh
podman build -f Dockerfile.worker -t localhost/switchyard-runtime:staging .
node scripts/qa/isolated-workers.cjs podman localhost/switchyard-runtime:staging
```

For local Docker on Linux, substitute `docker` in both commands. The staging user must own the temporary IPC directory as UID 1000 inside the container. Rootless Podman maps this automatically. Use a local engine because the controller opens the Unix socket directly.

The check starts a disposable worker with the same CPU, memory and process limits as Compose. It verifies a read-only root, loopback networking, an empty private temporary directory and absence of the controller's test file, shell and Docker socket. It exercises Claude Code and Codex against a synthetic comparison supplied in the brief. A local fixture answers the provider request with a recorded-format event stream. The check requires a private draft, review across controller reload, rejection of altered and repeated occurrences, and cancellation while awaiting a response. It removes the worker and its test data on exit.

Run `node --test test/runtime-registry.test.js` for the separate timer-driven scheduler check with simulated worker transport. These rehearsals leave the deployed policy untouched. A live pilot still needs an approved assignment, a dedicated credential and a provider budget.

## Pilot an isolated scheduled draft

The standard Dokploy project includes the controller, gateway and an idle runtime worker. Only the controller mounts the original home. The worker shares a separate socket volume and does not need to be healthy for the controller or gateway to start. Worker routing defaults to off. Enable it for standalone copywriting or summarizing text included in a routine. Research requiring the web, multi-stage workflows, tools, project directories, scripts, channels and upstream data are outside this pilot. The weekly script-only scorecard retains its existing approval.

1. In staging, prepare an ordinary, local text routine with a future schedule. Leave time to configure the policy before its first fire. Do not include private data. In **Chat → Harness → Routine approvals**, expand its row to copy the job ID and fingerprint. Check the actual brief and schedule before granting permission.
2. In the controller's protected deployment environment set `SWITCHYARD_WORKER_MODE=pilot` and provide one dedicated, spending-limited project key. Set `SWITCHYARD_WORKER_OPENAI_KEY` for Codex or `SWITCHYARD_WORKER_ANTHROPIC_KEY` for Claude Code. These are billed API calls. The worker cannot use a subscription login. Never copy the controller home, account tokens or provider keys to the worker.
3. Set `SWITCHYARD_WORKER_POLICY` to a single-line JSON array. Replace the example values with the reviewed ID, fingerprint, API model ID and expiration. Supported runtime IDs are `codex` and `claude-code`. Supported kinds are `draft` and `summary`.

```json
[{"jobId":"REVIEWED_JOB_ID","fingerprint":"REVIEWED_SHA256","kind":"draft","runtime":"codex","model":"EXACT_MODEL","maxStarts":1,"expiresAt":"2030-01-01T00:00:00Z"}]
```

4. Keep Dokploy on the existing project and `./compose.yaml`. Preserve the home volume. Configure pilot settings directly in the service's protected environment. The initial provisioning helper accepts only the original four settings and refuses to overwrite extra deployment values. Check for `switchyard`, `gateway` and `runtime-worker` without printing secrets.

```sh
docker compose -f compose.yaml config --services
```

5. After deploying in staging, wait for a scheduled occurrence. **Run now** is disabled for these jobs. Open **Routine approvals** and inspect the draft. **Keep draft** records a review receipt. **Discard** removes the draft text. Neither action publishes, executes or applies anything. Pending drafts stop repeats. The scheduler receives a notice only.
6. Use `only` mode solely after every enabled model routine has a kept pilot for its current configuration. Otherwise the worker refuses model schedules. This mode affects model schedules only. Night Shift, direct chat, scripts and delegated workflows have their own controls. Leave incompatible schedules on the managed route in pilot mode. For rollback pause migrated schedules, set `SWITCHYARD_WORKER_MODE=off`, remove the worker grants and dedicated keys, and resume the schedules only after reviewing the managed route. Removing a job from the pilot policy returns it to managed routing.

### External-only cutover

The controller defaults to `SWITCHYARD_RUNTIME_MODE=mixed`. Compose starts with worker routing off and an empty policy, so it grants no unattended access. Validate a direct CLI and each scheduled pilot before opting into `SWITCHYARD_RUNTIME_MODE=external-only` on the controller. This separately blocks managed language-model runs, including groups, delegation, loops, Night Shift and auxiliary model calls. The picker and `GET /api/runtimes` show unavailable capabilities. Without an installed, authorized CLI the controller cannot run direct text turns in this mode.

External-only deployments require `SWITCHYARD_WORKER_MODE=only` and verified grants to claim scheduled model work. Missing, changed or unverified routines remain unclaimed. Independently approved script-only tasks still use the existing script path. This switch does not disable media or account-management endpoints. Review overdue jobs before returning to mixed mode, since an unclaimed occurrence may still be due.

The separate worker image has no shell, host mount, Docker socket, persistent home or external network. It runs the pinned CLI with a temporary home, disabled tools and one loopback stream. The controller reconstructs a single provider request from the approved brief and model. The worker cannot supply arbitrary provider headers, destinations or request bodies. The controller sends up to 8 KiB of brief and requests at most 2,048 output tokens. No CLI credentials travel over the shared Unix socket.

An attempt reserves 12,288 weighted tokens before dispatch, including attempts interrupted by cancellation. The rolling 24-hour start limit is the lower of the job's configured allowance and the remaining shared 24-start worker budget. The controller also checks its rolling unattended token limit. Each worker handles one request at a time with a 90-second controller timeout. Keep a separate provider spending cap. Token reservations do not enforce a dollar limit.

## Runtime API

Authenticated `GET /api/runtimes` returns available runtimes, saved assignments, worker migration status, schedule fingerprints and review metadata. Use `POST /api/runtimes/assign` with `agentId`, `createdAt`, `runtime`, `model` and the current assignment's `revision` when replacing it. A direct run can pass `assignmentRevision` to reject a stale route.

The Codex and Claude Code entries include `signIn.status` and `signIn.verified`. Status is `unavailable` for a missing executable, `unverified` for a local file marker, and otherwise `unknown`. The passive check always sets `verified` to false. It checks file metadata in the default CLI directories or the configured `CODEX_HOME` and `CLAUDE_CONFIG_DIR`. It never opens credential files, invokes the CLI, checks the keychain or contacts a provider. No paths or account details are returned.

Read one draft with `GET /api/runtimes/review?id=RUN_ID` and decide with `POST /api/runtimes/review` using `id` and `decision` (`keep` or `discard`). These routes cannot grant scheduled access. Only the deployment policy can do that.
