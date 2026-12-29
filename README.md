# Pivot

Pivot is a local-first workbench for robotics development. Your controller code, a MuJoCo simulation, live telemetry, terminals, and Git sit in one window and share one project folder.

<img width="1598" height="854" alt="Pivot running a controller beside its simulation and live telemetry" src="https://github.com/user-attachments/assets/24f30fac-d770-479b-95a8-ca1d27fcb160" />

[Download for Windows](https://github.com/REVSIX/Pivot/releases/latest) · [Documentation](docs/README.md) · [What works today](docs/reference/feature-status.md) · [Contribute](CONTRIBUTING.md)

## Why Pivot

Tuning one controller usually means an editor, a simulator window, a plotting script, a serial monitor, and a few terminals that know nothing about each other. Pivot puts them side by side. You change a gain, press **Run file**, and watch the robot and the signal you care about respond.

It is for people who write robot code: students, hobbyists, competition teams, and researchers. You don't need to know Vim, MuJoCo, or telemetry tools to start. The guides introduce each one when you need it.

- **Local.** Projects are ordinary folders on your disk. There is no account.
- **Your code stays yours.** Pivot runs standard Python and MuJoCo scripts. You don't port them to a framework.
- **Start small.** Replay a simulation without installing Python, then add live physics, telemetry, and hardware as you need them.

## Five-minute quickstart

You need Windows 10 or 11 (x64). On Linux or macOS, you can [run from source](docs/getting-started/install.md#run-from-source), which is less tested.

**1. Install Pivot.** Download `Pivot-…-windows-x64.msi` from the [latest release](https://github.com/REVSIX/Pivot/releases/latest), run it, and open **Pivot** from the Start menu. The installer is unsigned, so Windows may warn about an unknown publisher. [Verify the download](docs/getting-started/install.md#verify-the-download)

**2. Watch a simulation.** Pivot opens a sample pendulum project. Press **Run sim** under the 3D view. This replays a recorded run, so it works before you install anything else.

**3. Turn on live physics.** Install [Python 3.12](https://www.python.org/downloads/) or [uv](https://docs.astral.sh/uv/getting-started/installation/), then run this once in PowerShell and restart Pivot:

```powershell
Set-Location "$env:LOCALAPPDATA\Programs\Pivot\app"
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\desktop\setup-integrations.ps1 -PythonOnly
```

**4. Run a controller.** With `controller.py` open, press **Run file**. In the **Telemetry** panel, click the **Select channels** icon and tick `torque` and `position_error` to plot them.

Next, take the [guided first launch](docs/getting-started/first-launch.md), or [write your own controller](docs/tutorials/first-controller.md) and watch it move an arm.

> [!TIP]
> Never used Vim? Press **Ctrl+Shift+P**, choose **Editor profile**, and pick **Visual Editor (Prototype)** for mouse-and-keyboard editing. It handles one file at a time. [Compare the editors](docs/guides/editors.md)

## What you can do

| Goal | Guide |
| --- | --- |
| Find your way around the window | [Workspace and command palette](docs/guides/workspace.md) |
| Edit code with or without Vim | [Editors](docs/guides/editors.md) |
| Run a model, or your own MuJoCo script | [Simulation](docs/guides/simulation.md) |
| Plot, record, and export signals | [Telemetry](docs/guides/telemetry.md) |
| Flash firmware and plot serial output | [PlatformIO and serial devices](docs/guides/hardware.md) |
| Save commands you repeat | [Terminals and tasks](docs/guides/terminals-and-tasks.md) |
| Review and commit changes | [Git](docs/guides/git.md) |
| Fix something that isn't working | [Troubleshooting](docs/troubleshooting.md) |

<img width="1512" height="612" alt="A training script updating a controller while Pivot shows the simulation and its signals" src="https://github.com/user-attachments/assets/4be98be4-e257-4d53-9cf3-292ac6d4788d" />

## Examples

- [Pendulum lab](examples/pendulum): the project that opens on first launch. A two-link model, a small PD controller, and gains in a config file.
- [Passive viewer](examples/passive-viewer/pendulum.py): one standalone script that uses MuJoCo's own viewer API.
- [Pivot Pendulum PID](https://github.com/REVSIX/pivot-pendulum-pid): a separate project with pendulum, cart-pole, elevator, and bouncing-toy training experiments.

## Run from source

With Node.js 24.12 or newer and Git:

```sh
npm ci
npm run build
npm start
```

Open the link it prints, which works once. The editor and live simulation need [two more setup steps](docs/getting-started/install.md#run-from-source).

Pivot runs project code with your user account's permissions, so open folders you trust.

## Contribute

[Report a bug or propose a feature](https://github.com/REVSIX/Pivot/issues/new/choose), or read the [contributor guide](CONTRIBUTING.md). Pivot is [MIT-licensed](LICENSE). Bundled components keep their own [notices](THIRD_PARTY.md).
