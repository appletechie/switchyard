# Your first session

![Switchyard welcome screen for a new workspace](../.github/media/welcome.png)

## Choose the host

Run Switchyard where you want CLI commands to execute. If you use a laptop to view an app running on another computer, install your harnesses on that other computer. The setup screen lists the executables it detects there.

Use Node.js 22 and npm. Some dependencies include native modules. If your platform needs to build those modules locally, install Python 3, a C++ compiler, and your platform's build tools.

```sh
git clone https://github.com/appletechie/switchyard.git
cd switchyard
node --version
npm ci
npm start
```

Leave this terminal open. It runs the local server and may show short-lived confirmation codes. Visit [http://127.0.0.1:8787/](http://127.0.0.1:8787/). If you only want to explore, use the [local demo harness](harnesses.md#try-a-local-demo).

## Create your first agent

1. Click **Set up workspace** and name your agent. You can change its appearance later.
2. Click **Choose harness**. Select **Choose a local harness** to reuse a CLI login, or choose a provider for the built-in agent.
3. For a local harness, choose the program and a model. **CLI default** uses that program's configuration. Verify the selection and click **Open workspace**.
4. On the Operations floor, choose your agent and open **Chat**. Look below the composer for the harness and model controls. If prompted to **Enable This Computer**, review the access change and complete the confirmation on the host. This setting stays in effect until you change the agent's execution profile.
5. Start with a small request such as *Describe the top-level folders in this project. Do not change files.* Check the proposed launch and the recent text it would send. Select **Approve once** to allow that launch or **Deny** to cancel it.

An approval covers the child process. A CLI can use its own tools and permissions throughout that run. See [how routing works](harnesses.md).

## Set a Night Shift limit

Under **Settings → Autonomy → Pace**, choose how many Night Shift jobs the workspace can start per day. Standard allows 3, Extended allows 12, and Max allows 24. Raising the limit keeps the jobs already counted today. The counter resets at midnight on the host clock.

Night Shift checks for work about every 45 minutes while you are away. Increasing the limit can use more tokens. It leaves approvals, the emergency stop, and scheduled routines unchanged.

## Return to your work

Stop the server with **Ctrl+C**. From the same checkout, run `npm start` again and open the same browser address. The host stores your workspace, progress and saved harness assignments. This browser retains view preferences. Your existing layout stays available. Use **Use workshop** on Operations to change the backdrop or open **Settings** to choose another.

| Platform | Default workspace on a new install |
| --- | --- |
| Linux | `$XDG_DATA_HOME/Switchyard/workspaces` or `~/.local/share/Switchyard/workspaces` |
| macOS | `~/Library/Application Support/ai.switchyard.harness/workspaces` |
| Windows | `%LOCALAPPDATA%\Switchyard\workspaces` |

To try a separate profile on macOS or Linux, use a new empty directory and a different browser profile. Keep the data directory outside the source checkout. Never run two servers against the same workspace directory.

```sh
SWITCHYARD_WORKSPACES="$HOME/.switchyard-trial/workspaces" SWITCHYARD_PORT=8788 npm start
```

Visit [127.0.0.1:8788](http://127.0.0.1:8788/). Switching back to the regular launch command returns to the default workspace.

## View a remote host over SSH

Keep the server bound to loopback. With Switchyard running on the remote host, open a terminal **on the computer running your browser**. Replace `USER@HOST` with an SSH destination you can already sign in to.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8787:127.0.0.1:8787 USER@HOST
```

Keep the tunnel open and visit [127.0.0.1:8787](http://127.0.0.1:8787/) locally. For an SSH public-key error, check that the command ran on the client and that a normal `ssh USER@HOST` login works first. Do not post private keys or confirmation codes in issues.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Browser cannot connect | Check the host terminal for startup errors. Run `curl http://127.0.0.1:8787/api/health` on that host. A running server answers `ok`. |
| Port already in use | Reuse the running instance or stop it first. For a second profile see the isolated launch above. |
| Harness missing | Verify the program runs in the server's shell. Restart the server after changing PATH or setting a [binary override](harnesses.md#included-adapters). |
| A model is missing | Use **Refresh models**, check the CLI account, or enter an exact model ID on a supported adapter. Custom adapters declare their models in the registry. |
| 3D view stays blank | Try [the 2D renderer](http://127.0.0.1:8787/?renderer=2d). Check WebGL support and hardware acceleration in your browser. |
| Native module fails to load | Check `node --version`, select Node 22, stop the server, then run `npm ci` again on this machine. |
