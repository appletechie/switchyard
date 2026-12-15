# Switchyard

**Switchyard 2.0 Alpha 1 · Run an AI team from a live operations room.**

Switchyard is a local-first business operations game. Staff five departments, assign research, inspect what your agents actually did and decide what earns progress. Start a 14-day arbitrage paper trial, keep hypothetical results separate and reconcile real figures against a private ledger.

[Get started](docs/getting-started.md) · [Connect a harness](docs/harnesses.md) · [Deploy on Dokploy](docs/dokploy.md) · [How it works](docs/architecture.md) · [Contribute](CONTRIBUTING.md)

![Operations with a three-person team, active research, a blocked specialist and the activity timeline](.github/media/operations.png)

*The screenshot uses simulated activity and a test harness. A [new workspace](.github/media/workspace.png) starts idle. You can [try one locally](docs/harnesses.md#try-a-local-demo) without a model account.*

## Take a shift

1. In **Operations**, select an agent or workstation. Review the current action, runtime, next scheduled check and any decisions waiting on you. **View limits** explains holds and usage.
2. In **Team**, assign a department. In **Missions**, reserve a research desk and prepare a brief. You decide when to send it and which findings satisfy the objective.
3. In **Finance**, start a $0 paper trial. Add individual listings or import a JSON batch. Only reviewed, complete candidates enter the shortlist. Any model usage can still cost money.

Read the [operator guide](docs/operations.md) for evidence, progress, reporting and migration details.

## Run it locally

Use **Node.js 22** with npm and a modern browser. Run these commands on the machine where your agents will work.

```sh
git clone https://github.com/appletechie/switchyard.git
cd switchyard
npm ci
npm start
```

Open **[127.0.0.1:8787](http://127.0.0.1:8787/)** and keep the terminal open. Select **Set up workspace**, name your first agent, then choose a harness and model. For a real task, install and sign in to the CLI on this machine or connect a provider through Switchyard.

> [!IMPORTANT]
> A local harness runs as a program on your computer. Review its command, working directory, and conversation preview before approving a launch. Its own settings govern tool use and billing. See [security](SECURITY.md) and [data handling](PRIVACY.md).

## Choose who runs each task

| Route | Good for |
| --- | --- |
| Claude Code, Codex, Pi, Antigravity, Oh My Pi | Direct text conversations using your existing CLI setup |
| [Custom CLI](docs/harnesses.md#register-your-own-program) | Connecting a program that reads stdin and writes a reply to stdout |
| [Isolated Claude Code or Codex worker](docs/harnesses.md#pilot-an-isolated-scheduled-draft) | Explicitly approved scheduled drafts and summaries with operator review |
| Built-in Switchyard agent | Group chat, file attachments, recurring work, and delegated tasks with a configured provider |

In **Chat**, the harness and model have separate controls. Change either before your next message. A new harness can receive recent messages in the same session. Open a new session to keep projects or providers separate.

Choose **Top** for an overview, **Follow** to track an agent, or the [2D view](http://127.0.0.1:8787/?renderer=2d) for a lighter workspace. Existing sessions are available in **Chat**. The built-in route remains available during migration. [External-only mode](docs/harnesses.md#external-only-cutover) disables unsupported model workloads.

## Project guide

- [First session and troubleshooting](docs/getting-started.md) covers launch, approvals, local storage, and remote access over SSH.
- [Harness and model guide](docs/harnesses.md) covers discovery, model overrides, and an executable demo.
- [Architecture](docs/architecture.md) maps a request from the chat window to a local process.
- [Repository audit](docs/repository-audit.md) documents the subsystem boundaries, remaining UI dependencies and migration checks.
- [Contributing](CONTRIBUTING.md) explains the Node tests, browser checks, and desktop build prerequisites.

The browser app runs from source. The repository also includes the terminal client and Tauri desktop code. No hosted Switchyard account is required for the local CLI route. Individual providers may require an account or charge for usage.

## Credits and license

Switchyard is an independent project by [appletechie](https://github.com/appletechie), derived from MIT-licensed code by Andrew Sims. This distribution uses its own branding, procedural 3D scenes, and [generated 2D assets](scripts/generate-art.mjs). It excludes the upstream station artwork and original sprite packs.

See the [MIT license](LICENSE) and [third-party notices](NOTICE.md) for attribution and component licenses.
