# Data handling

Switchyard runs a local server. Data can leave your computer through the harness, model provider, or integration you choose. Consider the entire route before sharing confidential information.

| Location | What it can contain |
| --- | --- |
| Browser or desktop webview | Display preferences, local save state, selected harnesses, and model choices |
| [Host workspace](docs/getting-started.md#return-to-your-work) | Agents, session history, files, activity records, permissions, and provider state |
| External CLI | The current request, bounded recent conversation text, model selection, and access to files permitted by the host |
| Provider or integration | Requests, attachments, messages, or audio passed to the selected service |
| Host caches | Downloaded model files, native modules, and data maintained by installed CLIs |

## What changes with a harness

A direct external turn can include up to 24 preceding user and assistant messages with a combined history limit of 48,000 characters. Switching harnesses within a conversation may share the same text with a new program. Start a fresh session to keep contexts separate.

Switchyard filters its own environment variables from child processes. The child can still use your ordinary environment, account files, project configuration, and its own login. Preview redaction cannot identify every secret.

The built-in agent uses the provider and tools you configure. External CLIs manage their own network connections, retention, usage reports, and costs. Consult the services you choose for their policies.

## Voice and optional connections

Local speech features may download models on first use. Selecting a cloud speech service can transmit audio or text to that service. The optional Edge read-aloud integration requires an operator-supplied `SWITCHYARD_EDGE_TTS_TOKEN`. This repository ships no token for it.

Connected messaging services, remote tools, and relays have their own data flows. Leave integrations disconnected unless you intend to use them.

## Removing data

Clearing browser storage does not erase host files. Deleting a local checkout does not remove the separate workspace, other devices' browser state, provider records, or an external CLI's own files. Review the [workspace locations](docs/getting-started.md#return-to-your-work) and the services you connected before resetting a workspace or transferring a computer.

The optional Google sign-in adapter requires your own installed-application OAuth client. Configure `SWITCHYARD_GOOGLE_CLIENT_ID` and, if your client uses one, `SWITCHYARD_GOOGLE_CLIENT_SECRET` in the host environment. Keep them outside the checkout. Access to Google's backend depends on the account and client. You can also use a Gemini API key through the provider settings.
