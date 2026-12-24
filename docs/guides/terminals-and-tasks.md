# Terminals and tasks

There are three ways to run something. Use **Run file** for the script you're editing, a **task** for a command you repeat, and a **terminal** for everything else.

## Run file

**Run file** runs the file open in the editor. Save first: Pivot refuses to run a file with unsaved changes.

| File type | Runs with |
| --- | --- |
| `.py` | The project's `.venv`, then [Pivot's Python](../getting-started/install.md#set-up-the-python-environment), then `python3` on your `PATH` |
| `.js`, `.mjs` | Node.js |
| `.ps1` | PowerShell |
| `.sh` | Bash |

Programs start in the project folder. Only one file runs at a time.

If a Python script opens a MuJoCo viewer, the 3D view [follows it](simulation.md#run-your-own-python-script).

To pass arguments, run **Run in Embedded Viewer with arguments** from the command palette. Enter them as a JSON list, such as `["--seconds", "10", "--seed", "42"]`.

In the Simulation view, this button says **Run model** unless a Python file is selected.

**Stop** sends **Ctrl+C** to the running program and pauses the simulation. What you recorded stays available for replay.

## Terminals

Click **+** in the Terminal panel. You can have up to four open at once. Terminals open in the project folder and run PowerShell on Windows, or Bash on Linux and macOS. Your shell profile isn't loaded, so your aliases and custom prompt won't be there.

Copy with **Ctrl+Shift+C** and paste with **Ctrl+Shift+V**, or right-click.

Inside a Pivot terminal, these are ready to use:

- `python` is Pivot's Python environment, once you've set it up.
- `ide_telem` can be imported by any Python script.
- `telem` [lists, plots, and records signals](../reference/telemetry-sdk.md#telem-command).

### WSL

If you have a Linux distribution installed, **New WSL terminal** in the command palette opens it in your project folder. WSL terminals use the distribution's own Python and packages, and don't have Pivot's telemetry tools.

## Project tasks

Tasks are commands with names. Find them in the command palette under **Task ·**, behind the triangle icon at the left edge, or at the bottom of the Explorer. Pivot shows the full command and asks before running it.

Put your own in `.pivot-tasks.json` at the top of the project:

```json
{
  "tasks": {
    "Run controller": "python controller.py",
    "Record 8 seconds": "telem record --seconds 8"
  }
}
```

Write each command as you'd type it in the project's terminal. A command must fit on one line.

Pivot also finds tasks on its own:

- Scripts in `package.json`
- `docker build` and `docker compose up`, when the project has those files and Docker is installed
- GitHub sign-in, when the GitHub CLI is installed

Finding a task never runs it.
