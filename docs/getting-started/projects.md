# Open or create a project

A Pivot project is a folder. There's no project file to create and nothing to import.

> [!IMPORTANT]
> Code you run from a project has the same access to your computer as you do. Open folders you trust.

## Open an existing project

Click the project name in the title bar, or run **Open project folder** from the command palette. Then choose **Browse computer…** and pick the folder.

Changing folders closes that window's editor, terminals, and simulation, so save first. Pivot doesn't warn you about unsaved changes in LazyVim. Pivot reopens your last folder next time.

If you're running from source in a browser, you can only choose folders inside the [root you started Pivot with](install.md#run-from-source).

To download a project from GitHub, run **Clone Git repository** from the command palette. The copy goes inside the current project folder, and Pivot opens it.

## Create a project

Pivot has no project templates yet.

1. Create an empty folder anywhere on your computer and open it in Pivot.
2. Right-click the folder name at the top of the Explorer and choose **New File**.

A typical simulation project looks like this:

```text
my-robot/
├── arm.xml              the MuJoCo model
├── controller.py        the script you run
├── .pivot-tasks.json    optional: commands you repeat
└── .venv/               optional: this project's Python packages
```

The [first controller tutorial](../tutorials/first-controller.md) builds one from scratch.

To use source control, run `git init` in a Pivot terminal. The Source Control panel picks it up when the Explorer refreshes.

## Install Python packages

There are two places packages can go.

**Pivot's own environment** already has MuJoCo. It's the quickest option for small projects and experiments. In a Pivot terminal:

```powershell
& $env:PIVOT_PYTHON -m pip install scipy
```

**A project environment** keeps each project's versions separate. Create it at the top of the project folder and name it `.venv`:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install mujoco scipy
```

**Run file** uses `.venv` when it exists, so that environment needs MuJoCo if your script uses it. You don't need to install `ide_telem`. Pivot provides it.

> [!NOTE]
> Terminals and project tasks don't switch to `.venv` on their own. There, `python` means Pivot's environment. Use `.\.venv\Scripts\python.exe` to run a command with the project's packages.

On Linux and macOS the paths are `"$PIVOT_PYTHON"` and `.venv/bin/python`.

## Save the commands you repeat

Add a `.pivot-tasks.json` file to give commands a name:

```json
{
  "tasks": {
    "Run controller": "python controller.py",
    "Run tests": "python -m unittest discover -v"
  }
}
```

They appear in the command palette as **Task · Run controller**, and behind the triangle icon at the left edge. [More about tasks](../guides/terminals-and-tasks.md#project-tasks)
