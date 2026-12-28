# Simulation and telemetry

## Two ways to simulate

| | Model-only run | Embedded Python run |
| --- | --- | --- |
| Started by | **Run simulation from MJCF model** | **Run file** on a Python script |
| Who steps physics | Pivot's worker, `simulator/run.py` | The user's script |
| Controller | None | The user's code |
| Session on the server | `LiveSession` | The `external` record |
| Pause | Stops physics | Stops the display and recording. The script keeps running |
| Step and reset | Yes | No |
| Model limits | A small MJCF subset | Whatever the script can load. Pivot draws primitive shapes only |

Both produce the same `Capture`: model details plus frames of time, joint state, body poses, and actuator values. `client/src/viewer.ts` draws frames on a 2D canvas.

### Model-only runs

`POST /api/sim/open` starts a worker that reads one JSON request per line and replies with one line. `LiveSession` keeps a single active model. While playing, a timer requests batches at about 40 frames per simulated second. The client polls with a cursor and receives only new frames.

- `simulator/run.py` accepts files up to 64 KiB, 120 XML elements, 12 joint coordinates, and 24 actuators. The allowed elements are in `FIELDS`. `<default>`, `<include>`, meshes, and free joints are rejected.
- The server and client each keep the latest 2,048 frames, about 51 seconds at normal speed.
- A session closes after two minutes without a request. The client doesn't poll while the page is hidden.
- `POST /api/sim/preview` uses a separate worker, reads the initial pose, and never runs project code.

If the model's project has a `train.py` that contains `--pivot-live`, opening a run starts that script in place of the built-in worker. The script must speak the same line protocol on stdout and has up to five minutes to load.

`POST /api/run` is an older batch route that simulates eight seconds. The UI no longer calls it.

### Embedded Python runs

`telemetry/run_python.py` runs the script and replaces `mujoco.viewer.launch_passive` when the script imports it. `EmbeddedViewer.sync()` copies a frame and up to 48 signals under a lock, then a background thread sends them. The script's control loop doesn't wait for HTTP.

Scripts started directly from a terminal can import `pivot_viewer.launch_passive`. That version sends frames on the calling thread.

There is one external session per service. A new viewer replaces it. The server marks a session as stopped after 30 seconds without a frame, or 5 seconds for a viewer started from a terminal. A stopped viewer returns `False` from `is_running()`.

## Telemetry

```mermaid
flowchart LR
  sdk["ide_telem.log"] -->|"batches over HTTP"| store
  embedded["Embedded viewer signals"] --> sdk
  serial["Serial monitor text"] --> parser["serial-telemetry.ts"] --> store
  store["Series per project<br/>server/telemetry.ts"]
  store -->|"poll with cursor"| debug["Debug panel"]
  store --> export["CSV or MCAP"]
  store --> cli["telem command"]
  capture["Simulation frames"] --> debug
```

A point has a sequence number, name, time, value, unit, and an optional `serial` source.

| Limit | Value |
| --- | --- |
| Samples kept per project, shared by all signals | 8,192 |
| Projects kept in memory | 8 |
| SDK signal names per project | 128 |
| Rejected SDK names retained for diagnostics per project | 128 |
| Serial signal names per project | 512 |
| Samples per request | 128 |
| Samples kept by the Debug panel | 4,096 SDK and 8,192 serial |

`ide_telem.log` puts a sample in a 4,096-item queue and returns. A daemon thread sends batches. When the queue is full or a request fails, the SDK counts the samples as dropped. At the SDK signal limit, accepted samples keep their sequence order and only new-name samples are dropped. The POST response includes the accepted count and distinct rejected names in that batch. Debug tracks bounded rejection diagnostics independently of sample cursors, including batches with no accepted samples. `ide_telem.stats()` reports the counts.

### Clocks and runs

Pivot stores the time it receives and doesn't convert between clocks:

- SDK samples use the `timestamp` argument, or seconds since the SDK was imported.
- Embedded signals use MuJoCo time.
- Serial signals use arrival time, counted from the first reading.

There is no run ID. Running a controller twice adds both runs to the same series, with time starting over. Use **Clear** between runs that you want to export separately.

Simulation frames are a separate path. The Debug panel shows them next to SDK signals, but they aren't in the telemetry store. CSV export asks which one you want.

### Export

`GET /api/telemetry/export/csv` writes `Timestamp,Key,Value,Unit`. `GET /api/telemetry/export/csv-advantagescope` writes three columns with LF line endings, reversible percent escapes for commas and percent signs in keys, and literal `null` for missing values, for AdvantageScope 26. MCAP export sends the samples to `simulator/telemetry_mcap.py`, which writes every signal to one JSON topic, `/pivot/telemetry`. `scripts/csv_to_mcap.py` converts a numeric CSV table and checks the result by reading it back.

## Hardware

PlatformIO is the only hardware integration. `server/platformio.ts` asks PlatformIO Core for the computed project configuration and the serial devices, then builds the command for a build, upload, or monitor. The session runs in a normal terminal.

While a monitor is open, `server/editor.ts` also passes its output to `SerialLines`. Complete lines that contain labeled numbers or a JSON object become `Serial/` signals. Pivot reads what the firmware prints. It has no device protocol, debugger, or motion control of its own.
