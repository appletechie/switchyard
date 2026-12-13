# Harnesses and models

A harness runs the agent loop. It decides how to call a model, use tools, and return an answer. A model selection tells that harness which model to request on its next launch.

Switchyard can run the loop itself or pass a direct text turn to a CLI. Use the built-in route for groups, attachments, recipes, automated schedules, and delegated workflows.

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

Switchyard remembers a route per agent and a model choice per harness in this browser. It leaves your CLI's global settings alone. If a launch fails, you can inspect the error and choose a different route. Switchyard does not silently send the request to another provider.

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
- A turn times out after 20 minutes. Output is limited to 8 MiB and replies to 524,288 characters.

## Context and permissions

Each direct turn starts a new process. The current request can include up to 24 earlier user and assistant messages, within a 48,000-character history budget. Switching providers in a session can share that text across providers. Start a new session to separate contexts.

A launch begins in an approved project directory or the agent's harness directory. The working directory alone cannot restrict access to other files. The CLI can use its own credentials, run tools, and incur charges. Review [security](../SECURITY.md) before connecting an executable. After an interrupted launch, inspect any changes before retrying.
