# Security

## Report a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/appletechie/switchyard/security/advisories/new) for this repository. Include the commit, operating system, affected component, and a minimal reproduction using synthetic data. Omit credentials, live approval codes, private prompts, and workspace archives.

Keep sensitive details out of public issues. If you exposed a real credential, revoke it through its issuer before sharing a sanitized report.

## Run Switchyard locally

- Keep the sidecar on loopback. Use an authenticated SSH tunnel for access from another computer. The [setup guide](docs/getting-started.md#view-a-remote-host-over-ssh) includes an example.
- Treat a session token, a desk confirmation code, and access to the host terminal as sensitive. Share only individually reviewed log excerpts.
- Register trusted executables and keep the registry outside agent-editable projects. Check the actual program and fixed arguments in each launch preview. Some model list requests invoke the registered CLI before an agent turn.
- An approved child process runs under the host account. Its own permissions govern file operations, network access, tool calls, and billing. Use a restricted OS account or disposable environment for untrusted projects.
- Review recent context before changing harnesses. Start a fresh session for a different trust boundary. Keep credentials out of prompts and command arguments.
- Protect local state and backups. The workspace can hold sensitive transcripts and access material. See [data handling](PRIVACY.md).

The supported development target for reports is the current `main` branch. Include the result of `git rev-parse HEAD` so a maintainer can reproduce the same code.
