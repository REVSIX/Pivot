# Security and trust

Pivot runs development tools with the user's permissions. It assumes that the computer has one trusted user and that the open project is trusted.

## What Pivot protects

| Boundary | Protection | Code |
| --- | --- | --- |
| Other websites | The service listens on 127.0.0.1 and checks the host and origin. API calls need a token, and WebSockets need it as a subprotocol. The page has a restrictive content security policy. | `server/app.ts`, `server/editor.ts` |
| Files outside the project | API paths are checked by name and again after resolving links. Links that leave the root are refused. | `inside()` in `server/workspace.ts` |
| Private files in the API | Most dotfiles are hidden from listings and file routes. | `allowedName()` |
| Code execution while browsing | Listing, status, diff, task discovery, and model preview don't run project code. Git filters, external diffs, and file monitors are off for automatic reads. | `server/git.ts`, `server/tasks.ts` |
| Untrusted model files | The model-only runner accepts a small MJCF subset without file references, with limits on size and time. | `simulator/run.py`, `server/live-simulation.ts` |
| Viam API key | Kept in memory until Pivot closes. No route returns it, and it goes to the worker over private IPC, not in arguments or the environment. It is sent only to Viam and to a `.viam.cloud` address. SDK messages are discarded, and the key is removed from robot logs. | `server/integrations/` |
| Robot motion from viewing | The Viam worker declares only reading calls and holds no Viam session, so it can't take over the session that protects a running script. | `server/integrations/viam-worker.ts` |
| Leftover processes | A Windows job object ends all children with the host. | `desktop/Pivot.cs` |

## What Pivot doesn't protect

- **Other programs or accounts on the same computer.** The token stops websites. It doesn't identify a local process. Don't run Pivot on a computer where other people have accounts, and don't forward its port to a network.
- **Code that the user runs.** Terminals, scripts, tasks, Git hooks, and a personal Neovim setup have the user's full permissions. Processes in a Pivot terminal also receive the session token.
- **A project with a live runner.** Running a model starts the project's `train.py` if that file contains `--pivot-live`.
- **Downloaded installers.** The MSI is unsigned. The published checksum finds a damaged download, but someone who could replace the installer could also replace the checksum.

## Network use

The service contacts the network for Git operations the user starts, and for the Monkeytype theme catalog when the UI loads. A Viam connection contacts `app.viam.com` and the chosen robot after the user connects. The Spotify player loads from Spotify when the user opens it. Editor and Python setup download packages when the user runs them. Tools started in a terminal follow their own rules.

## When you change a boundary

Add a test for the refusal, not only for the allowed case. `tests/workbench.test.ts` covers the host, origin, token, and path rules. `tests/projects.test.ts` covers links, stale saves, and Git filters.

Physical hardware needs an extra rule: a request that can move or flash a device must come from an explicit user action. PlatformIO upload does this with a confirmation in the UI. The server doesn't enforce it, so a future agent-facing API needs its own check.
