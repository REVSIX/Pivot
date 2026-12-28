# Runtime

## Startup

```mermaid
sequenceDiagram
  participant H as Pivot.exe
  participant S as desktop/service.ts
  participant A as createWorkbench
  participant U as UI
  H->>S: Start node.exe with root and saved port
  H->>H: Put the process in a job object
  H->>S: "start"
  S->>A: Create routes and sessions
  A-->>S: Listening on 127.0.0.1
  S-->>H: "PIVOT_READY port secret"
  H->>U: Open http://127.0.0.1:port with the secret in the fragment
  U->>A: POST /api/session/exchange
  A-->>U: Workspace token
  U->>A: Load project, start editor and one terminal
```

From a checkout, `server/main.ts` calls `createWorkbench` directly. The default port is 4317, and `--root` selects the workspace. It prints a link with a launch secret that works once. `--dev` adds Vite as middleware on the same port. Saving a server file restarts the service, so open the new link it prints. The Docker image only runs a batch simulation and has no service to open.

The desktop host picks a profile slot with a mutex, copies the pendulum example on first launch, and reads the last root and port from `window.xml`. If the saved port is busy, `service.ts` asks the system for a free one. The host waits up to 20 seconds for `PIVOT_READY`.

In the UI, `boot()` in `client/src/main.ts` applies the theme, calls `connect()` in `ui.ts` to get access, and calls `loadProject`. It also requests the optional Monkeytype theme catalog, which the service downloads from GitHub.

## Shutdown

`createWorkbench` returns `close()`. It aborts a batch run, stops simulation workers, closes editor and terminal sockets, revokes all access, stops Vite, and closes the HTTP server.

The Windows host asks the page whether it can close by dispatching `beforeunload`. It then sends `stop`, waits up to 1.8 seconds, and closes the job object. Windows ends every remaining child when the job closes, which also covers a host crash. Anything that must outlive Pivot can't be started by the service.

Only the visual editor answers the close check. LazyVim buffers don't take part, so users need to save them before closing.

## The Windows host and the page

The page sends one of five strings through `window.chrome.webview.postMessage`: `minimize`, `maximize`, `close`, `drag`, and `open-folder`. The host checks the sender's origin. It cancels navigation away from the service and opens user-clicked HTTPS links in the default browser. Opening another folder restarts the service with a new root.

Every window has its own service, token, terminals, and state folder. The first window uses the profile root. Later windows use `windows\1`, `windows\2`, and so on.

The host is WinForms with WebView2 so Pivot can ship a small native program and keep the Node service. Tauri also uses WebView2 on Windows and would still need the Node PTY service or a replacement for it.

## UI state

There is no state framework. Each area has one owner:

| State | Owner | Guard against stale async work |
| --- | --- | --- |
| Project, editor, terminals, selected file | Module variables in `main.ts` | `epoch` |
| Model, playback position, live session, clip | `Instrument` | `generation`, plus `locked` during an action |
| Signals, channel choices, logs | `DebugView` | `generation` |
| Tree, Git status, tasks | `Explorer` | `revision` |
| Mode and panel sizes | `layout.ts` | None needed |

Modules update the DOM directly after a change. Most data arrives by polling: telemetry every 330 ms, a running simulation every 50 ms, and a check for external viewers every 500 ms. The simulation and telemetry polls pause while the page is hidden.

The Explorer has no file watcher. It refreshes when the window gains focus, after a change made in Pivot, and 650 ms after Enter is pressed in the editor or terminal.

## Editors and terminals

Neovim and terminals share one path. The client opens a WebSocket to `/editor` or `/terminal`. `server/editor.ts` checks the request, picks a program, and forks `server/terminal.ts`, which owns the PTY.

- **One socket equals one process.** Closing the socket ends the process. There is no reattach, so a page reload ends every session.
- **Neovim** listens on a private pipe or socket. The helper uses `nvim --remote-expr` to open files, read the active file, move buffers, and set colors. The functions are in `editor/run.lua`.
- **The bundled profile** keeps its config, data, state, and cache under `.pivot/editor`. The personal profile starts the user's own Neovim setup.
- **Scripts** run in a terminal without a shell. Python files always start through `telemetry/run_python.py`.
- **PlatformIO** allows one build, upload, or monitor at a time for each service.

The service closes a session with code 1013 when more than 2 MiB of output is waiting for the page. The process ends with it.

The visual editor doesn't use a PTY. It loads one file through `GET /api/file` with a content hash, and saves through `POST /api/file` with the same hash. The server refuses the save if the file has changed, writes a temporary file beside the original, and renames it into place. It supports UTF-8 files up to 256 KiB with consistent line endings.

## Settings and project files

| Data | Location |
| --- | --- |
| Theme, layout, last file, channel choices, editor profile | Browser `localStorage`, with keys that start with `pivot.` |
| Maximized state, root, port | `window.xml` in the desktop profile |
| Tasks | `package.json` scripts and `.pivot-tasks.json` in the project |
| Firmware settings | The project's `platformio.ini`, read through PlatformIO |
| Editor plugins and Neovim state | `.pivot/editor` beside the application code |
| Python packages for simulation | `.venv` beside the application code |

Browser storage belongs to an origin, and the origin includes the port. If the service moves to another port, the UI starts with default settings.

There is no project settings file apart from `.pivot-tasks.json`. That file has no version field, and invalid JSON is treated as no tasks.

## Environment variables

| Variable | Effect |
| --- | --- |
| `PIVOT_PYTHON`, `PIVOT_NVIM`, `PIVOT_PLATFORMIO` | Absolute path to use instead of the discovered tool |
| `PIVOT_SIM_HZ` | Snapshot rate for embedded Python viewers, 1 to 60, default 20 |
| `PIVOT_TELEMETRY_OFF=1` | Turns off SDK signals |
| `PIVOT_DESKTOP_PROFILE` | Windows profile folder |
| `PIVOT_DEMO_DIR` | Folder used as the bundled demo |

Pivot sets `PIVOT_TELEMETRY_URL`, `PIVOT_TELEMETRY_TOKEN`, `PIVOT_TELEMETRY_FOLDER`, `PIVOT_SIMULATOR_DIR`, and `PIVOT_EMBEDDED_RUN` for the processes it starts. Don't set these by hand.

## Errors and recovery

A `Fault` carries a message and status to the client. `api()` in `client/src/ui.ts` turns it into an `Error`, and `run()` or `report()` shows a toast. Unexpected server errors return "Workbench request failed." and are not logged.

| Failure | What happens |
| --- | --- |
| Service fails to start | The host shows the message and writes `startup-error.txt` in its state folder |
| Service exits later | The host shows an error. The user restarts Pivot |
| Editor session ends | The panel offers **Reconnect editor** |
| Terminal session ends | Its output stays visible with the exit reason |
| MuJoCo worker fails | The session enters an error state and the panel keeps recorded frames |
| File changed before a visual editor save | The save returns 409 and the draft stays open |
