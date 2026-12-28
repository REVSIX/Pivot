# API reference

This API is internal to Pivot 0.6.0. It has no version and can change in any release. There is no MCP server yet.

## Access

`POST /api/session/exchange` trades a one-time launch secret, sent as `{"launch": "…"}` with the page's origin, for `{"token": "…"}`. It is the only route that works without a credential. Every other route needs a token in the `X-Pivot-Token` header, and requests must use the exact `127.0.0.1:port` host.

A token has one scope. `workspace` belongs to a Pivot window. `telemetry` belongs to one program that Pivot started, and works only for that program's project. Routes in the table need `workspace` unless they say otherwise. A missing, ended, or wrong credential returns 403. See [security and trust](security.md) for how each is created and ended.

Paths use `/` and are relative. `folder` is relative to the workspace root, and `path` or `file` is relative to `folder`. Errors return `{"error": "message"}`.

## HTTP routes

| Route | Purpose | Effect |
| --- | --- | --- |
| `GET /api/session` | The folder to open first | Read |
| `POST /api/session/launch` | A new launch secret for another window | Changes memory |
| `GET /api/project?folder` | Project summary | Read |
| `GET /api/tree?folder&path` | One directory, up to 2,048 entries | Read |
| `GET /api/file?folder&path` | UTF-8 text up to 256 KiB, with its revision hash | Read |
| `POST /api/file` | `action`: `create`, `mkdir`, `save`, `rename`, `delete`, `reveal` | Changes files |
| `GET /api/git?folder`, `GET /api/diff?folder&path&staged&full` | Status and patches | Read |
| `POST /api/git` | `action`: `stage`, `unstage`, `commit`, `checkout`, `branch`, `fetch`, `pull`, `push` | Changes the repository; may run hooks or use the network |
| `POST /api/clone` | Clone into a new folder | Changes files, uses the network |
| `GET /api/tasks?folder` | Available tasks | Read |
| `GET /api/platformio?folder` | Environments and devices | Runs PlatformIO queries |
| `GET /api/telemetry?folder&after` | Samples after a cursor, latest value per signal, bounded `rejected` names, `rejectedOverflow`, and `signalLimit`. Either scope | Read |
| `POST /api/telemetry` | Add 1 to 128 samples; returns `{ cursor, count, rejected }` with accepted sample count and distinct rejected names. `telemetry` only | Changes memory |
| `POST /api/telemetry/clear` | Drop a project's samples | Changes memory |
| `GET /api/telemetry/export/csv`, `/csv-advantagescope`, or `/mcap` | Download retained samples | Read |
| `POST /api/sim/preview` | Compile a model and return its first pose | Starts a short worker |
| `POST /api/sim/open` | Open the live model session | Starts a worker, or a project's `train.py` that contains `--pivot-live` |
| `GET /api/sim/:id?after` | New frames and state | Read |
| `POST /api/sim/:id/action` | `play`, `pause`, `step`, `reset`, `speed`, `stop`, `close` | Controls the run. `stop` applies only to external viewers |
| `GET /api/sim/active?folder&run` | Find an external viewer session | Read |
| `POST /api/sim/external`, `/external/frame`, `/external/heartbeat`, `/external/close` | Used by the Python viewer adapters. `telemetry` only. Returns 409 while another model or viewer is live | Changes memory |
| `GET /api/integrations` | Name and state of each integration | Read |
| `GET /api/integrations/viam?after` | Connection, components, and robot log lines after a cursor | Read. Keeps the connection open: it ends after two minutes without this request |
| `POST /api/integrations/viam/run` | `{ operation, input }` with `machines`, `connect`, `disconnect`, or `forget` | Reads from the robot, uses the network |
| `POST /api/run` | Older eight-second batch run | Starts a worker |
| `GET /api/themes/monkeytype` | Theme catalog | Uses the network |

Request bodies are limited to 2 MB. Only one file or Git change runs at a time in a project. A second one returns 409.

## WebSocket sessions

Connect to `/editor` or `/terminal` with the subprotocol `pivot.<token>`, using a `workspace` token, and the page's origin. Query parameters choose what to start:

| Endpoint | Parameters |
| --- | --- |
| `/editor` | `folder`, `file`, `profile=user` |
| `/terminal` | `folder`, and one of: `task=<id>`, `runFile=<path>` with optional `args` and `embedded`, `shell=wsl`, or `pio=build\|upload\|monitor` with `environment`, `port`, `baud` |

Text messages from the server are terminal output. Binary messages are control data: the word `ready`, or JSON with `notice` or `runResult`.

Client messages are JSON up to 32 KiB:

| `type` | Sessions | Fields |
| --- | --- | --- |
| `input` | All | `data` |
| `resize` | All | `cols`, `rows` |
| `ack` | All | `count`: number of UTF-16 code units processed from text output |
| `open`, `run-file`, `moved`, `theme` | Editor | `file`; none; `from`, `to`; `theme` or `palette` |
| `task` | Terminal | `id` |
| `stop-monitor` | Serial monitor | None |

A service accepts 12 sessions. Close codes: 1000 for a clean exit, 1011 for a failure, 1008 at the session limit, and 1003 for invalid JSON. Output is flow-controlled: acknowledge text only after processing it (xterm uses the `write` callback). The service and PTY helper pause at 512 Ki code units and resume at 128 Ki. The 2 Mi hard buffer limit protects against a broken client or producer: the display detaches with a notice and output may be discarded, but the program is not killed; Ctrl+C and explicit terminal close remain available.

## Use from scripts and agents

Inside a Pivot terminal, Python code can import `ide_telem`, and the `telem` command reads signals:

```sh
telem list
telem graph torque position_error
telem record run.csv --seconds 8
```

These read the project of the terminal they run in. Starting runs, comparing recordings, and deploying aren't available as stable commands. An agent in a Pivot terminal can still run project scripts and tests in the usual way.
