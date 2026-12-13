# Switchyard

**One workspace. Every harness.**

Switchyard is a local control center for coding agents. Give one agent Codex and another Claude Code, pick a model for each, and follow their work in a shared 3D room. Bring your own command-line tools or use the built-in agent for tasks that need scheduling, attachments, or team coordination.

[Get started](docs/getting-started.md) · [Connect a harness](docs/harnesses.md) · [Deploy on Dokploy](docs/dokploy.md) · [How it works](docs/architecture.md) · [Contribute](CONTRIBUTING.md)

![Switchyard workspace with an agent in the 3D room, a session list, and separate harness and model controls in Chat](.github/media/workspace.png)

*The screenshot shows a fresh workspace with a test harness. You can [try one locally](docs/harnesses.md#try-a-local-demo) without a model account.*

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
| Built-in Switchyard agent | Group chat, file attachments, recurring work, and delegated tasks with a configured provider |

In **Chat**, the harness and model have separate controls. Change either before your next message. A new harness can receive recent messages in the same session. Open a new session to keep projects or providers separate.

Use **Missions** to jump to an agent, session, or pending review. Choose **Top** for an overview, **Follow** to track one agent, or the [2D view](http://127.0.0.1:8787/?renderer=2d) for a lighter workspace.

## Project guide

- [First session and troubleshooting](docs/getting-started.md) covers launch, approvals, local storage, and remote access over SSH.
- [Harness and model guide](docs/harnesses.md) covers discovery, model overrides, and an executable demo.
- [Architecture](docs/architecture.md) maps a request from the chat window to a local process.
- [Contributing](CONTRIBUTING.md) explains the Node tests, browser checks, and desktop build prerequisites.

The browser app runs from source. The repository also includes the terminal client and Tauri desktop code. No hosted Switchyard account is required for the local CLI route. Individual providers may require an account or charge for usage.

## Credits and license

Switchyard is an independent project by [appletechie](https://github.com/appletechie), derived from MIT-licensed code by Andrew Sims. This distribution uses its own branding, procedural 3D scenes, and [generated 2D assets](scripts/generate-art.mjs). It excludes the upstream station artwork and original sprite packs.

See the [MIT license](LICENSE) and [third-party notices](NOTICE.md) for attribution and component licenses.
