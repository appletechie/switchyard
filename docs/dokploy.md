# Switchyard on Dokploy

Run one personal workspace on the Dokploy host. This setup uses a Docker Compose project, a private Tailscale IPv4 address, and a separate browser password. The API client targets the machine running Dokploy. It does not provision a public domain, a TLS certificate, or a remote Docker server.

## Before you deploy

- Verify the server is connected to Tailscale, MagicDNS resolves its hostname on your client, and TCP 8787 is available on the server's Tailscale address. Limit access to trusted devices in your tailnet policy.
- Use Node.js 22.19 or newer and Docker or Podman on the computer preparing the configuration. The Dokploy host needs Docker Compose and space for the image, build cache, and persistent home volume.
- Obtain a [Dokploy API key](https://docs.dokploy.com/docs/api) with access to projects, environments, and Compose services. Keep the key outside the checkout.

## Prepare the runtime file

Create this file **once** and back it up securely. Use your host's Tailscale IP and its MagicDNS name. The example uses placeholders. Choose a unique password in a password manager. The following commands prompt for it without writing it to shell history.

```bash
umask 077
mkdir -p "$HOME/.config/switchyard"
file="$HOME/.config/switchyard/dokploy.env"
(
  set -euo pipefail
  set -C
  read -rsp 'Switchyard password: ' password
  echo
  test -n "$password"
  hash=$(printf '%s\n' "$password" | docker run --rm -i caddy:2-alpine caddy hash-password --algorithm bcrypt | base64 | tr -d '\n')
  test -n "$hash"
  printf '%s\n' \
    'SWITCHYARD_BIND_IP=100.100.1.2' \
    'SWITCHYARD_SITE=my-server:8787' \
    "SWITCHYARD_HASH_B64=$hash" \
    "SWITCHYARD_CONNECTOR_ENCRYPTION_KEY=$(openssl rand -hex 32)" > "$file"
)
```

The gateway receives the password hash. The app receives a separate encryption key. Preserve the key across redeployments and restores. Changing it can lock you out of stored credentials. The API helper forwards only these four settings.

## Deploy from the repository root

Set the Dokploy origin to its actual Tailscale IPv4 address with port 3000, or use its trusted HTTPS origin. The API client rejects HTTP origins outside loopback and the Tailscale IPv4 range.

```bash
export DOKPLOY_URL=http://100.100.1.2:3000
read -rsp 'Dokploy API key: ' DOKPLOY_API_KEY
echo
DOKPLOY_API_KEY="$DOKPLOY_API_KEY" node scripts/deploy-dokploy.mjs "$HOME/.config/switchyard/dokploy.env"
unset DOKPLOY_API_KEY
```

The script finds or creates a **Switchyard** project, selects its **production** environment, and configures the **switchyard** service to build this repository's main branch. Check **Deployments** in Dokploy for the build result. Automatic Git deployments are off. Run the command again when you want to deploy a reviewed revision.

Visit the configured address, for example `http://my-server:8787/`. Use **operator** and the password you created. The browser must use the exact configured host and port. Other hostnames and foreign origins are rejected. Traffic uses HTTP inside Tailscale's encrypted tunnel. Browser features requiring an HTTPS origin, including microphone access on many browsers, may be unavailable.

## Operating the workspace

- **Sign-in.** This is a single-operator installation. The browser login protects the whole workspace. Claude Code, Codex, and Pi are installed inside the container. Each needs its own authentication there. A CLI installed on your laptop is separate. The built-in provider route also works.
- **Approvals.** The headless service writes short-lived confirmation codes to the Switchyard container log. Restrict Dokploy log access and keep those logs private.
- **Storage.** The Compose `home` volume contains `/home/node`, including project data, CLI sign-ins, model caches, and settings. Back it up consistently together with the runtime configuration. Keep these backups private. Avoid deleting the volume when rebuilding.
- **Networking.** The Node process stays on loopback inside the container network. Caddy shares that network namespace and publishes the authenticated endpoint through the specified private host IP. Keep the two processes on the same numeric user ID for Switchyard's local peer check. Keep Traefik exposure disabled.
- **Limits.** No host home directory, Docker socket, or local user credentials are mounted. The container disables automatic browser downloads. The VPS has its own workspace and starts empty. Use the in-app backup and restore flow if you intend to move an existing workspace.

For a local smoke test use `127.0.0.1` and `127.0.0.1:8787` in the private runtime file, then run `docker compose --env-file "$HOME/.config/switchyard/dokploy.env" up -d --build`. Stop it with the same Compose command ending in `down`. Leave off the volume removal option to preserve data.

## Resource limits and upgrades

The project contains three containers. The application and Caddy keep their original identities. An isolated worker has a separate 768 MiB, one CPU and 80 process limit, a private temporary filesystem, no external network and one socket volume. Routing is off until a deployment operator [sets a specific pilot policy](harnesses.md#pilot-an-isolated-scheduled-draft). A stopped worker leaves ordinary access available. Do not use the four-field bootstrap script to replace an extended environment.

The [Compose file](../compose.yaml) makes the application filesystem read-only and keeps the named `home` volume writable. The controller and all its local harnesses share a budget of two CPUs, 2 GiB of RAM and 256 tasks. The 256 MiB temporary filesystem at `/tmp` uses part of the memory budget. These limits do not cap persistent disk usage or image builds. Monitor available storage and check memory usage during parallel runs, downloads and local voice processing.

### Rehearse an upgrade

Before changing either deployment, run `node scripts/qa/upgrade-workspace.cjs /path/to/trusted-previous-checkout` with both checkouts installed. The script boots the previous server, upgrades, rolls back and upgrades again using one disposable synthetic workspace. It checks a paused schedule, roster, sample history, runtime assignment and paper trial. A successful local check still requires a separate staging rehearsal.

1. Record the working Git revision, Compose project, actual `home` volume name and four runtime settings. Keep private settings outside Git. Pause active work and take a consistent [named-volume backup](https://docs.dokploy.com/docs/core/volume-backups). Restore it into an isolated volume without starting any jobs to verify recovery.
2. Create a separate Dokploy Compose service in staging with a unique project name, fresh volume and throwaway credentials. Use a test branch that changes only the published host port, for example to `18787`. Match `SWITCHYARD_SITE` to that port and keep the private IP binding. Leave Caddy on container port 8080. The repository's deployment helper targets production, so configure staging separately.
3. Check anonymous requests return 401, foreign origins return 403 and the operator can sign in. Verify the harness list, live events, a test workspace write and a controlled task using a test account. Check the container's effective CPU, memory and process limits. Rehearse returning to the previous revision on the staging port and verify the workspace survives.
4. Deploy the reviewed revision to the existing production service on `main` during a brief maintenance window. Preserve both service names, the volume mapping, Caddy network namespace and UID, private address, password hash and connector key. Check sign-in, live events and workspace data again.

If checks fail, revert the change in Git and redeploy the previous configuration on the same service and volume. Recreate Caddy and the controller together if an in-place update fails or Caddy loses its upstream. [Compose down](https://docs.docker.com/reference/cli/docker/compose/down/) preserves named volumes by default. Keep volume removal options out of production operations. Restore a backup only if data recovery is required.

### Isolation boundary

Local harnesses still share the app's user, network and home, including CLI sign-ins. Treat them as one trust boundary. Binding the browser port to Tailscale controls incoming access. It does not filter outbound connections. Even an [internal Docker bridge](https://docs.docker.com/engine/network/port-publishing/#gateway-modes) may expose services on the host.

For untrusted tasks, use separate workers with private workspaces, scoped credentials, individual resource and storage limits, and restricted outbound access. Keep the Docker socket, controller home and connector key out of those workers. Every execution path, including shell, terminal and background jobs, needs the same isolation. If a worker stops, its tasks should stop with it.

## Research and scheduled reviews

The runtime ships with [sandboxed Chromium](../deploy/README.md). Keep the Compose file and the seccomp profile together. A working health endpoint only confirms the controller responds. Test a public page and a search in staging too. External sites can still decline requests. A refused search is recorded as a tool failure.

A loop can report a missing input by starting a line with `BLOCKED:`. This pauses it for review. An empty digest with an unresolved lookup, navigation or file write failure also pauses. After correcting the cause, resume the loop from the Loops window. A completed check with zero findings still counts toward convergence.

Include `[operations-review]` in a local routine prompt without unattended grants to receive a 24-hour summary. The authenticated `GET /api/operations/review` endpoint provides the same counters. The sample covers up to 500 retained runs, including background work. It counts tool failures, search results, unavailable pages, repeated workshop file names, tokens and elapsed run time. File names and message text stay out of the summary. A repeated file can indicate an intentional revision. A retrieved page alone establishes no factual claim. Provider costs are unknown for unmetered runs.

For a local review, missing inputs and outputs older than seven days appear as gaps. Ordinary routine chains still require a successful result from each dependency. The review excludes old text, shares the input allowance between reports, and marks truncated sections. A browser tool can reach an error response or a verification page, so the review counts those separately from tool transport errors.
