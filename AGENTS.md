# Working on Pivot

Pivot is a local-first robotics IDE. A browser UI talks to a Node service on loopback. The service starts Neovim, terminals, MuJoCo workers, Git, and PlatformIO as child processes. On Windows, a small C# host wraps the UI in WebView2.

Read this file first. Open the [architecture guide](docs/architecture/README.md) when you need the details of one area.

## Set up and check your work

Use Node.js 24.12 or newer. The service runs TypeScript directly through Node's type stripping, so there is no server build step.

```sh
npm ci
npm run build        # type check, then bundle the client into dist/
npm test             # unit and API tests, no Python or Neovim needed
npm run dev          # service and Vite with reload; open the one-time link it prints
```

| If you changed | Also run | Needs |
| --- | --- | --- |
| `simulator/`, `telemetry/*.py` | `npm run test:sim` and `npm run test:native` | `.venv` with both `simulator/*requirements.txt` files; `test:native` also needs Neovim |
| MCAP or CSV export | `npm run test:mcap` | `.venv` |
| `server/editor.ts`, `server/terminal.ts`, `editor/` | `npm run test:native` and `node --test tests/projects-native.test.mjs` | Neovim, `npm run setup:editor`, `.venv` |
| `client/src/` | `npm run build`, then exercise the workflow in a browser | Nothing automated covers the DOM |
| `desktop/`, `packaging/` | The Windows steps in [testing and releases](docs/architecture/testing-and-release.md) | Windows x64 |

`npm run doctor` prints which tools Pivot can find.

## Where to make a change

| Change | Start here |
| --- | --- |
| API route, or who may call it | `ROUTES` in `server/access.ts`; an unlisted route is refused |
| Command palette entry or shortcut | `palette()` and the `keydown` listener in `client/src/main.ts` |
| Toolbar, panel, or static markup | `client/index.html`, then `client/src/layout.ts` |
| Explorer, Git sidebar, task list | `client/src/explorer.ts`; server side in `server/project-api.ts`, `server/git.ts`, `server/tasks.ts` |
| Terminal or Neovim session | `client/src/editor.ts` → `server/editor.ts` → `server/terminal.ts` |
| Visual editor | `client/src/visual-editor.ts`; saves go through `saveText` in `server/project-api.ts` |
| Simulation playback or controls | `client/src/instrument.ts`; drawing in `client/src/viewer.ts` |
| Model-only physics | `server/live-simulation.ts` and `simulator/run.py` |
| Python scripts with a MuJoCo viewer | `telemetry/run_python.py`, `run_embedded.py`, `pivot_viewer.py` |
| Telemetry storage and export | `server/telemetry.ts`; Python SDK in `telemetry/ide_telem.py` |
| Telemetry plots | `client/src/debug.ts`, `plot.ts`; serial cards in `serial-dashboard.ts` |
| PlatformIO and serial | `server/platformio.ts`, `server/serial-telemetry.ts`, `client/src/platformio.ts` |
| Viam robots | `server/integrations/viam.ts` → `viam-connection.ts` → `viam-worker.ts`; `client/src/viam.ts` |
| Another robotics tool | `server/integrations/index.ts` and [integrations](docs/architecture/integrations.md) |
| Themes | `shared/theme.ts`, `client/src/appearance.ts`, `server/nvim-theme.ts` |
| Tool discovery and environment variables | `scripts/runtime.mjs` |
| Windows window, startup, shutdown | `desktop/Pivot.cs`, `desktop/service.ts` |

## Rules that keep Pivot safe

- **Resolve every project path with `inside()`** from `server/workspace.ts`. It rejects traversal, links that leave the root, and private names. Never join a request value to a path yourself.
- **Throw `Fault(message, status)` for expected failures.** Its message reaches the user. Any other error becomes a generic 500.
- **Start programs with an argument array and `shell: false`.** Only a terminal session may run a command string, and only after the user starts it.
- **Every child process needs an owner.** Decide who stops it on cancel, project switch, and shutdown, then wire it into the `close()` returned by `createWorkbench`.
- **Bound everything that grows:** request bodies, buffers, frames, channels, process time.
- **Reading a project must not run its code.** Status, diff, task discovery, and model preview are passive.
- **After an `await` in the client, check that the project or run is still current.** `main.ts` compares `epoch`; `Instrument` and `DebugView` compare `generation`.
- **Keep the service on 127.0.0.1** and keep the host, origin, and scope checks in `server/app.ts`.
- **Give a child process only `access.producer()`**, never a workspace token, and revoke it when the process ends. Never log a token or launch secret.

## Conventions

- Server and client code use erasable TypeScript only: no enums, namespaces, or parameter properties in files that Node loads directly. Import with the `.ts` extension and use `import type` for types.
- Put code or types used on both sides in `shared/`.
- Build DOM with `node()` and `button()` from `client/src/ui.ts`. Set text through `textContent`. `innerHTML` is only for Pivot's own icons.
- Pin exact dependency versions. Record new bundled dependencies in `THIRD_PARTY.md`.
- There is no formatter. Match the file you are editing, and don't reformat lines you aren't changing.
- Test through the real entry point with temporary folders, real Git repositories, and port 0. See `tests/projects.test.ts`.

## Things that look wrong but are deliberate

- `server/terminal.ts` is a separate process for each session, so closing a terminal releases its native handles.
- `desktop/service.ts` waits for `start` on stdin. The host needs to put it in a Windows job object first.
- `server/workspace.ts` hides most dotfiles and build folders from the API. That list is an allowlist, so a new tool's config folder needs an entry.
- `server/integrations/viam-worker.ts` is a separate process because Viam's SDK can ignore its own timeout when the network drops. It must only read.
- `passiveGit` turns off clean filters, because Git would otherwise run configured programs during a status refresh.
- The MSI contains `client/src` because server files import types from it.

## Before you open a pull request

Keep one concern per pull request. Follow the [pull request template](.github/pull_request_template.md), list the commands you ran, and add a screenshot for visible changes. Don't call something shipped in the docs until it works from its normal entry point.
