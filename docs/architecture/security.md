# Security and trust

Pivot runs development tools with the user's permissions. It assumes that the open project is trusted. Access to the service itself is limited: only a window that the user launched controls the workspace.

## What Pivot protects

| Boundary | Protection | Code |
| --- | --- | --- |
| Other websites | The service listens on 127.0.0.1 and checks the host and origin. The page has a restrictive content security policy. | `server/app.ts`, `server/editor.ts` |
| Other local clients | Every API route and WebSocket needs a credential with the right scope. Anonymous requests get only the static page. | `server/access.ts`, `server/app.ts`, `server/editor.ts` |
| Files outside the project | API paths are checked by name and again after resolving links. Links that leave the root are refused. | `inside()` in `server/workspace.ts` |
| Private files in the API | Most dotfiles are hidden from listings and file routes. | `allowedName()` |
| Code execution while browsing | Listing, status, diff, task discovery, and model preview don't run project code. Git filters, external diffs, and file monitors are off for automatic reads. | `server/git.ts`, `server/tasks.ts` |
| Untrusted model files | The model-only runner accepts a small MJCF subset without file references, with limits on size and time. | `simulator/run.py`, `server/live-simulation.ts` |
| Viam API key | Pasted, or read once from `VIAM_API_KEY_ID` and `VIAM_API_KEY`. Kept in memory until Pivot closes. Programs that Pivot starts inherit those variables, as they do from any other launcher. No route returns it, and it goes to the worker over private IPC, never in arguments. It is sent only to Viam and to a `.viam.cloud` address. SDK messages are discarded, and the key is removed from robot logs. | `server/integrations/` |
| Robot motion from viewing | The Viam worker declares only reading calls and holds no Viam session, so it can't take over the session that protects a running script. | `server/integrations/viam-worker.ts` |
| Leftover processes | A Windows job object ends all children with the host. | `desktop/Pivot.cs` |

## Access to the service

| Credential | Who gets it | What it allows | When it ends |
| --- | --- | --- | --- |
| Launch secret | The Windows host over its private pipe, or the terminal that ran `npm start` or `npm run dev` | One exchange for workspace access | After one use, or 10 minutes |
| `workspace` | The page that exchanged a launch secret | Files, Git, tasks, terminals, editors, runs, and reading telemetry | When the service stops |
| `telemetry` | Each program that Pivot starts in a terminal, editor, or `train.py` worker | Sending and reading its own project's telemetry, and showing its own viewer frames | When that program or its terminal ends |

- The service keeps SHA-256 digests in memory and never writes a credential to disk or a log. Restarting it invalidates everything.
- `ROUTES` in `server/access.ts` lists every route with its allowed scopes. The check runs before any handler, compares the exact method and path, and refuses a route that isn't listed.
- The launch secret travels in the URL fragment, which browsers don't send to servers. The page removes it from the address before the exchange.
- The page keeps its access in `sessionStorage`, so a reload or a tab that the browser restores keeps working. A new tab doesn't inherit it. **Open another window** in the command palette creates a new one-time link.
- A viewer belongs to the program that registered it. Another program can't send its frames, close it, or replace it while it is live. A run that the user starts from Pivot may take over the view.

A future agent needs its own scope in `Scope` and its own entries in `ROUTES`. Don't give it `workspace`.

## What Pivot doesn't protect

- **Programs that run as the same user.** Scopes limit what the service does for a program. They aren't an operating system sandbox, and a program with the user's permissions can still read that user's files and processes.
- **A duplicated tab.** Browsers copy `sessionStorage` when the user duplicates a tab, so the copy has the same access.
- **A forwarded port.** Traffic isn't encrypted. Don't expose the service to a network.
- **Code that the user runs.** Terminals, scripts, tasks, Git hooks, and a personal Neovim setup have the user's full permissions.
- **A project with a live runner.** Running a model starts the project's `train.py` if that file contains `--pivot-live`.
- **Downloaded installers.** The MSI is unsigned. The published checksum finds a damaged download, but someone who could replace the installer could also replace the checksum.

## Network use

The service contacts the network for Git operations the user starts, and for the Monkeytype theme catalog when the UI loads. A Viam connection contacts `app.viam.com` and the chosen robot after the user connects. The Spotify player loads from Spotify when the user opens it. Editor and Python setup download packages when the user runs them. Tools started in a terminal follow their own rules.

## When you change a boundary

Add a test for the refusal, not only for the allowed case. `tests/workbench.test.ts` covers the host, origin, launch, scope, and path rules. `tests/projects.test.ts` covers links, stale saves, and Git filters.

Physical hardware needs an extra rule: a request that can move or flash a device must come from an explicit user action. PlatformIO upload does this with a confirmation in the UI. The server doesn't enforce it, so a future agent-facing API needs its own check.
