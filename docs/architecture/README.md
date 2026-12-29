# Pivot architecture

This guide describes the code as of Pivot 0.6.0. For setup, conventions, and a map from changes to files, read [AGENTS.md](../../AGENTS.md) first.

| Page | Read it when you are working on |
| --- | --- |
| [Runtime](runtime.md) | Startup, shutdown, the Windows host, UI state, editors, terminals, saved settings, errors |
| [Simulation and telemetry](simulation-and-telemetry.md) | MuJoCo runs, the viewer, signals, plots, export, serial devices |
| [API reference](api.md) | HTTP routes, WebSocket messages, limits, access for scripts and agents |
| [Workflows](workflows.md) | How one user action travels through the code |
| [Integrations](integrations.md) | Adding a robotics tool, the Viam connection |
| [Security and trust](security.md) | What Pivot protects against and what it doesn't |
| [Testing and releases](testing-and-release.md) | Test suites, the MSI, the release workflow |

## The system in one picture

```mermaid
flowchart TB
  host["Windows host<br/>desktop/Pivot.cs, WebView2"]
  ui["Browser UI<br/>client/src"]
  service["Node service on 127.0.0.1<br/>server/app.ts"]
  host -->|"stdin and stdout"| service
  host -->|"loads"| ui
  ui <-->|"HTTP and polling"| service
  ui <-->|"WebSocket: one per editor or terminal"| service
  service --> pty["PTY helper per session<br/>server/terminal.ts"]
  pty --> nvim["Neovim"]
  pty --> shell["Shell, script, or PlatformIO"]
  service --> mujoco["MuJoCo worker<br/>simulator/run.py"]
  service --> git["Git"]
  service --> viam["Viam worker<br/>server/integrations/viam-worker.ts"]
  shell -->|"signals and viewer frames over HTTP"| service
```

Three choices shape the rest of the code:

- **One local service, one browser UI.** The same service runs from a checkout and inside the Windows app. The host only manages the window and the service's lifetime.
- **Real tools as child processes.** Pivot starts the user's Neovim, Git, PlatformIO, and Python instead of reimplementing them.
- **Physics belongs to MuJoCo in Python.** The browser draws sampled frames. It never steps a model.

## Directories

| Path | Responsibility |
| --- | --- |
| `client/` | UI in plain TypeScript and DOM, bundled by Vite. `index.html` holds the static layout. |
| `server/` | Express routes, WebSocket sessions, and process management. |
| `shared/` | Values used by both sides: themes, built-in models, PlatformIO types. |
| `simulator/` | The bounded MuJoCo worker, batch export, and MCAP writer. |
| `telemetry/` | Python SDK (`ide_telem.py`), viewer adapters, and the `telem` command. `bin/` goes on the terminal's PATH. |
| `editor/` | LazyVim profile, its lockfile, and the Lua functions Pivot calls. |
| `desktop/` | The C# host, the service entry point it starts, and Windows integration setup. |
| `packaging/` | MSI build, manifest, and installed-app checks. |
| `scripts/` | Tool discovery (`runtime.mjs`), editor setup, `doctor`, converters. |
| `examples/` | Bundled projects and models. The API also uses them as built-in models. |
| `tests/` | Node and Python tests. |

Ignored local folders matter too. `.venv/` is Pivot's Python environment. `.pivot/` holds the installed editor profile and portable tools.

## Module boundaries

`server/app.ts` creates everything and owns shutdown. Each feature adds a router or a session handler:

| Module | Owns | Used by |
| --- | --- | --- |
| `workspace.ts` | Path checks, `Fault`, directory listings | Every server module |
| `project-api.ts` | File changes and a one-change-at-a-time lock per project | Explorer, visual editor, Git sidebar |
| `git.ts`, `tasks.ts` | Git commands; discovery of runnable tasks | `project-api.ts`, `editor.ts` |
| `editor.ts` | WebSocket checks, launch choices, session messages | Editor and terminal panels |
| `terminal.ts` | One PTY and its Neovim control channel | Forked by `editor.ts` |
| `live-simulation.ts` | The active model session, previews, and the external viewer session | Simulation panel, Python adapters |
| `telemetry.ts` | Signal history per project, export, terminal environment | Debug panel, SDK, `telem` |
| `integrations/` | The integration registry; the Viam connection and its worker process | Viam dialog, Debug panel |
| `platformio.ts`, `serial-telemetry.ts` | PlatformIO commands; parsing numbers from serial text | `editor.ts`, PlatformIO dialog |

On the client, `main.ts` owns the current project, the editor, and terminals. `instrument.ts` owns the simulation view and playback. `debug.ts` owns plots and channel selection.

Some boundaries are looser than they look. Server files import the `Capture`, `Frame`, and `Project` types from `client/src/model.ts`. `workspace.ts` and `git.ts` import each other.

## Today's code and the target architecture

The project is heading toward one system with two ways to use it, for people and for agents:

```mermaid
flowchart TB
  viam["Viam"] --> registry
  wpilib["WPILib"] --> registry
  mj["MuJoCo"] --> registry
  ros["ROS 2"] --> registry
  registry["Integration registry<br/>Discovery, commands, lifecycle"] --> services
  services["Execution and telemetry services<br/>Run, deploy, record, compare"]
  services --> pivotui["Pivot UI<br/>Human workflows"]
  services --> api["API and MCP<br/>Agent workflows"]
```

| Target layer | In 0.6.0 | Gap |
| --- | --- | --- |
| Integrations | MuJoCo and PlatformIO are built in. Viam is read-only. | WPILib and ROS 2 have no code yet. |
| Integration registry | A small one in `server/integrations/`, with status and read-only operations. Viam is its only entry. | No shared contract for detection, setup checks, or confirmations. MuJoCo and PlatformIO don't use it. |
| Run | Works through four separate paths: terminal scripts, model sessions, external viewers, and PlatformIO. | No shared run object or run ID. The client chooses the path. |
| Deploy | PlatformIO upload. | No general deployment service. |
| Record | An in-memory history per project, with CSV and MCAP export. | Repeated runs share one series. Nothing is saved automatically. |
| Compare | None. | Needs recorded runs with identity, units, and a known clock. |
| Pivot UI | Uses the service for files, processes, and data. | Some workflow rules exist only in `main.ts` and `instrument.ts`. |
| API and MCP | An internal HTTP API and the `telem` command. | No versioned API and no MCP server. |

The parts that already fit are the single local service, the shared telemetry route, and process ownership on the server. The next step toward the diagram is a server-side run service that the UI, API, and future integrations all call. MuJoCo and PlatformIO can then prove the registry contract before a third integration depends on it.
