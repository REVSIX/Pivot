# Troubleshooting

Find the message or symptom, then try the steps in order. Restart Pivot after installing a tool or changing an environment variable.

## Installing and starting

**Windows warns about an unknown publisher.** The installer is unsigned. [Check its hash](getting-started/install.md#verify-the-download) before running it.

**The window stays blank or says "Pivot could not start".** Install the [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section). If that doesn't help, open `%LOCALAPPDATA%\Pivot\user\startup-error.txt` for the cause. For a second or later window, look in `%LOCALAPPDATA%\Pivot\user\windows\1`, `2`, and so on.

**My theme and editor choice were reset.** Settings belong to the network port Pivot uses. If another program had taken that port, Pivot chose a new one and started with fresh settings. Your projects aren't affected. Set your theme and editor again.

**"Pivot needs a new link."** Each link that `npm start` prints opens one window, once, within 10 minutes. If Pivot is open in another tab, choose **Open another window** in its command palette. Otherwise restart Pivot in its terminal and open the new link. In the Windows app, close Pivot and open it again.

**"Pivot is showing another simulation."** A script started from a terminal can't replace a playing model or another live viewer. Stop that one, then run the script again.

**"Run npm run build first."** You're running from source. Run `npm run build`, then `npm start`.

## Python and simulation

**"Configure the Pivot Python environment first."** Run the [Python setup](getting-started/install.md#set-up-the-python-environment) and restart Pivot.

**"Configure Python or create a .venv in the project root."** The same fix. **Run file** couldn't find any Python.

**Setup says "Install CPython 3.12 or uv, then rerun this command."** Run `py -3.12 --version`. If that fails, install [Python 3.12](https://www.python.org/downloads/) with the `py` launcher, or [uv](https://docs.astral.sh/uv/getting-started/installation/).

**"No module named 'mujoco'" when I run a file.** Your project has a `.venv`, and **Run file** uses it. [Install MuJoCo there](getting-started/projects.md#install-python-packages), or remove the `.venv` to use Pivot's environment.

**The editor underlines `import mujoco`, but the script runs.** The language server is checking a different Python. [Point Pyright at the right one](guides/editors.md#completion-and-diagnostics).

**Run sim plays the same recording every time.** You're watching the sample recording. Click **Pick model**, choose `pendulum.xml`, and press **Run sim** again.

**My script runs, but the 3D view doesn't move.** The script must call `mujoco.viewer.launch_passive()` and then `viewer.sync()` in its loop, and you must start it with **Run file**. The sample `controller.py` does neither, so it only produces plots.

**The 3D view runs, but I can't see the robot.** Scroll to zoom out, or click **Reset camera**. If it's still missing, call `mujoco.mj_forward(model, data)` before `launch_passive`. [Why](guides/simulation.md#run-your-own-python-script)

**My script ends early without an error.** If it goes more than 30 seconds without calling `viewer.sync()`, Pivot closes the viewer and `is_running()` returns `False`. Call `sync()` more often, or run long training from a terminal.

**A second window with a simulation opened.** You ran the script from a terminal or a task. Use **Run file** to see it inside Pivot.

**"Unsupported MJCF element" or "Unsupported MJCF attributes".** Model runs accept [part of MJCF](guides/simulation.md#what-a-model-run-supports). Load the model from a Python script instead.

**"MuJoCo reported an unstable model."** The physics blew up. Try a smaller timestep, and check for very small masses or very high gains.

**"Save the current buffer (:w) and run again."** Press **Esc**, type `:w`, press **Enter**, then **Run file**.

## Telemetry

**My logged signal isn't plotted.** Click **Select channels** and tick it. Logged signals start hidden when a simulation is loaded.

**My signal isn't in the list.** Print `ide_telem.stats()` at the end of the script.

- `enabled` is `False`: the script wasn't started by Pivot, or `PIVOT_TELEMETRY_OFF` is set.
- `dropped` is high: you're logging too fast, or using more than 128 names.
- Everything looks fine: call `ide_telem.flush()` before the script ends.

**The plot has lines that jump backward.** Two runs are drawn together. Click **Clear** before each run.

**The start of my run is missing.** History is limited to 8,192 samples across all signals. Log less often, or run `telem record` during the run.

**"Install simulator/mcap-requirements.txt in the Pivot Python environment."** Run the [Python setup](getting-started/install.md#set-up-the-python-environment) again.

**AdvantageScope shows signals named Key, Value, and Unit.** That file is a **CSV with units** export. Export again with **CSV for AdvantageScope** instead.

**"Expected Timestamp followed by unique, named numeric signal columns."** The MCAP converter reads only **Simulation capture** files. Use the **MCAP** button for session telemetry.

## Editor

**Typing does nothing, or does strange things.** You're in LazyVim's Normal mode. Press **i** to type. If you'd rather not learn Vim, [switch editors](guides/editors.md).

**"The file changed on disk."** Another program edited it. Copy your changes, click **Reload**, and apply them again.

**"This file has mixed or legacy line endings."** The visual editor can't save this file safely. Open it in LazyVim.

**"E325: ATTENTION" when I open a file.** Neovim found a recovery copy from a session that closed with unsaved changes. Press **r** to recover it, check the text, and save. If the file is also open in another Pivot window, press **q** instead.

**Completion doesn't work.** In LazyVim, type `:LspInfo`. If no server is listed, [install one](guides/editors.md#completion-and-diagnostics). The visual editor doesn't support language servers.

**"Run npm run setup:editor to install the Pivot LazyVim profile."** You're running from source and haven't [set up the editor](getting-started/install.md#run-from-source).

## Git

**The panel says "No Git repository".** Check that `git --version` works in a new terminal, and that the project is a Git repository. To start one, run `git init`.

**I can see changes but not commit them.** You've opened a subfolder. Open the repository's top folder.

**Push, pull, or clone fails for a private repository.** Pivot can't show a password prompt. Run the same command once in a terminal, or use [GitHub sign-in](guides/git.md#sign-in-to-github).

## PlatformIO and serial

**"Install PlatformIO Core or configure PIVOT_PLATFORMIO."** Install [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html), or set `PIVOT_PLATFORMIO` to the full path of `pio.exe`.

**My board isn't listed.** Click **Refresh devices**. If it's still missing, try a cable that carries data, since some only charge, and check whether your board needs a USB driver.

**The port is busy or access is denied.** Close other serial monitors, including the Arduino IDE's.

**The monitor connects, but no signals appear.** Open **PlatformIO → Terminal output**.

- Unreadable characters: the baud rate is wrong.
- Readable text: change it to [a format Pivot recognizes](guides/hardware.md#print-something-pivot-can-read).
- Nothing: check that the firmware is printing.

## Linux from source

Pivot 0.6.0 has two known issues on Linux:

- **`telem: Permission denied`.** Use `python -m telem list` and so on, or run `chmod +x telemetry/bin/telem` once in your Pivot checkout.
- **Joint readings are missing when a Python script drives the 3D view.** The robot moves, but the Joints list is empty and **Simulation capture** exports only timestamps. Use the `MuJoCo/joint/…` channels and a **CSV** or **MCAP** export of **Session telemetry** instead.

## Still stuck?

[Open an issue](https://github.com/REVSIX/Pivot/issues/new/choose) with your Pivot and Windows versions, the steps that cause the problem, and the exact message. From a source checkout, include the output of `npm run doctor`. Remove any private paths or tokens first.
