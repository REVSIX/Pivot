# Commands and shortcuts

## Shortcuts

| Shortcut | Action | Works in |
| --- | --- | --- |
| **Ctrl+Shift+P** | Open or close the command palette | Everywhere |
| **Ctrl+1** to **Ctrl+4** | Code, Debug, Simulation, Split | Everywhere |
| **Esc** | Close a dialog, or leave fullscreen | Dialogs, fullscreen |
| **Ctrl+S** | Save | Visual editor |
| **Ctrl+Shift+C**, **Ctrl+Shift+V** | Copy, paste | Terminal |
| **Ctrl+C** | Interrupt the running program | Terminal |
| **Ctrl+Enter** | Commit | Commit message box |
| **Shift+F10** or the Menu key | Open the file menu | Explorer |
| Arrow keys | Resize panels | A panel border that has focus |

Shortcuts can't be changed yet. For editor keys, see [LazyVim](../guides/editors.md#lazyvim) or the [visual editor](../guides/editors.md#visual-editor).

## Command palette

These are the names to search for. Some commands appear only when they apply: branch commands need a Git repository, for example.

**Workspace**

| Command | Action |
| --- | --- |
| Workspace • code, debug, simulation, split | Change view |
| Toggle explorer | Show or hide the sidebar |
| Toggle integrated terminal | Show or hide the terminal |
| Restore default layout | Reset panel sizes |
| Open project folder | Change project |

**Files and editor**

| Command | Action |
| --- | --- |
| Find file in project | Search by filename |
| New File · Create file | Create a file in the selected folder |
| New Folder · New Directory | Create a folder in the selected folder |
| File operations | Rename, move, delete, or reveal the selected item |
| Focus LazyVim fullscreen | Maximize the editor, whichever profile is active |
| Editor profile | Change editor |

**Run**

| Command | Action |
| --- | --- |
| Run current file | Same as the **Run file** button |
| Run in Embedded Viewer | Run the current Python file |
| Run in Embedded Viewer with arguments | The same, with a JSON list of arguments |
| Stop simulation and send Ctrl+C to terminal | Same as the **Stop** button |
| Task · *name* | Run a [project task](../guides/terminals-and-tasks.md#project-tasks) |
| Viam · Connect to a robot, Viam · Disconnect robot | Same as the **Viam** button |
| New terminal, New WSL terminal | Open a shell |
| Open existing terminal, Close terminal | Switch to or close a shell |

**Simulation**

| Command | Action |
| --- | --- |
| Select MJCF model | Choose and preview a model |
| Run simulation from MJCF model | Start a model run |
| Pause, Step, Reset simulation | Control a model run |

**Telemetry and hardware**

| Command | Action |
| --- | --- |
| Select debug channels | Choose what to plot |
| Export CSV | Choose simulation capture or session telemetry |
| Export telemetry as MCAP | Save an MCAP file |
| PlatformIO · Build, upload and monitor | Open the PlatformIO dialog |
| Serial Monitor | Open the same dialog, ready to connect |
| View serial telemetry | Go to **Debug → Serial** |

**Git**

| Command | Action |
| --- | --- |
| Show source control sidebar | Review and commit changes |
| Git branches and remote operations | Branch and sync menu |
| Create branch, Switch to *name* | Work with branches |
| fetch remote, pull remote, push remote | Sync |
| Clone Git repository | Download a repository and open it |
| Refresh explorer and Git status | Read the folder again |
| GitHub · sign in, GitHub · account status | Use the GitHub CLI |

**Appearance and extras**

| Command | Action |
| --- | --- |
| Themes, Create custom palette | Change colors |
| Panel translucency (%), Workspace background | Change the background |
| Fidgetbox | Pomodoro, typing drill, Snake |
| Spotify player | Open or close the player |
