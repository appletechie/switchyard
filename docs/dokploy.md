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
