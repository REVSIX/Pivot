# Install or update Pivot

| System | How to run Pivot | Status |
| --- | --- | --- |
| Windows 10 or 11, x64 | Installer | Supported. Automated tests run here. |
| Linux | [From source](#run-from-source) | Works, with [known issues](../troubleshooting.md#linux-from-source). Not covered by automated tests. |
| macOS | [From source](#run-from-source) | Untested. |

## Install on Windows

1. Download `Pivot-…-windows-x64.msi` from the [latest release](https://github.com/REVSIX/Pivot/releases/latest).
2. Run it. Pivot installs for your user account only, so it doesn't need administrator rights. The installer is unsigned, and Windows may show a warning about an unknown publisher.
3. Open **Pivot** from the Start menu.

Pivot also needs two Windows components that most computers already have: .NET Framework 4.8 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section). WebView2 is part of Windows 11 and is present on most Windows 10 computers.

Node.js, Neovim, and the LazyVim plugins are included.

### Verify the download

Each release has a `.sha256` file beside the installer. In PowerShell, using your version's filename:

```powershell
Get-FileHash -Algorithm SHA256 .\Pivot-0.6.0-windows-x64.msi
```

The hash should match the first value in the `.sha256` file. Letter case doesn't matter.

### Add the tools you need

The sample recording plays without any of these. Add each one when you want what it enables.

| To use | Install |
| --- | --- |
| Live simulation, Python controllers, MCAP export | [Python 3.12](https://www.python.org/downloads/) (with the `py` launcher) or [uv](https://docs.astral.sh/uv/getting-started/installation/), then [set up the Python environment](#set-up-the-python-environment) |
| Source control | [Git for Windows](https://git-scm.com/download/win) |
| Text search in LazyVim | [ripgrep](https://github.com/BurntSushi/ripgrep#installation), on your `PATH` |
| Code completion and diagnostics in LazyVim | A [language server](../guides/editors.md#completion-and-diagnostics), on your `PATH` |
| Firmware builds, uploads, and the serial monitor | [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html) |

Restart Pivot after installing any of them so it picks up the new `PATH`.

### Set up the Python environment

Pivot keeps its own Python environment, separate from your system Python. Run this once in PowerShell:

```powershell
Set-Location "$env:LOCALAPPDATA\Programs\Pivot\app"
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\desktop\setup-integrations.ps1 -PythonOnly
```

It installs MuJoCo 4.1.0 and MCAP 1.7.0, and needs an internet connection. When it finishes, it prints the version of each tool it found. Restart Pivot.

To use a Python installation you already have, set the `PIVOT_PYTHON` environment variable to its full path before you start Pivot. That environment needs MuJoCo installed.

## Update

Pivot doesn't update itself.

1. Save your files and export any telemetry or clips you want to keep. Close every Pivot window.
2. Download and run the newer installer from the [latest release](https://github.com/REVSIX/Pivot/releases/latest), signed in to the same Windows account.
3. If you use live simulation or MCAP export, run the [Python setup](#set-up-the-python-environment) again to get the matching MuJoCo and MCAP versions.

Your projects, last workspace, theme, and Python environment are kept. The [release notes](../releases/README.md) list what changed.

## Uninstall

Open Windows **Settings → Apps → Installed apps** and uninstall **Pivot Robotics IDE**. Two folders stay behind because they can contain your work. Check them before deleting them yourself:

- `%LOCALAPPDATA%\Pivot\user`: settings, and any projects you kept there
- `%LOCALAPPDATA%\Programs\Pivot`: the Python environment you set up

## Run from source

Use this on Linux and macOS, or to work on Pivot itself. You need Node.js 24.12 or newer and Git.

```sh
git clone https://github.com/REVSIX/Pivot.git
cd Pivot
npm ci
npm run build
npm start
```

Open the link that Pivot prints. It works once, within 10 minutes, and gives that tab access to your workspace. Reloading the tab keeps working. For a second tab, choose **Open another window** in the command palette. If you close every tab, restart Pivot to get a new link.

Two optional steps add the rest:

**Editor.** Install [Neovim](https://neovim.io/doc/install/), then install the pinned LazyVim plugins. Releases ship with Neovim 0.12.6.

```sh
npm run setup:editor
```

**Live simulation and MCAP export.** On Linux or macOS:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r simulator/requirements.txt -r simulator/mcap-requirements.txt
```

On Windows, run `.\desktop\setup-integrations.ps1`, which does both steps.

Run `npm run doctor` to see which tools Pivot can find.

Pivot opens the `examples` folder by default. To open your own folder, or use another port:

```sh
npm start -- --root "/path/to/robots" --port 4400
```

In a browser, you can switch between folders inside that root. To work somewhere else, restart with a different `--root`. The Windows app can switch to any folder without restarting.

Next: [Your first launch](first-launch.md)
