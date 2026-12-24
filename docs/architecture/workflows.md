# Workflows through the code

Follow one of these when you need to find where a behavior lives.

## Open and edit a project

1. **Open project folder** calls `browse()` in `main.ts`, which lists folders through `GET /api/project`.
2. Choosing one calls `switchProject`. It asks for confirmation if an editor or terminal is running.
3. `loadProject` raises `epoch`, closes old sessions, and creates an `Explorer`. The Explorer loads Git status, tasks, and one `/api/tree` request for each open folder.
4. `startEditor` opens the last file. For LazyVim, `launch()` in `client/src/editor.ts` connects to `/editor`, and the server starts Neovim in a PTY.
5. Clicking another file sends `open` on the same socket. The PTY helper runs `hide edit` in the existing Neovim, so its other buffers stay open.
6. `:w` writes the file directly from Neovim. The Explorer notices at its next refresh.

With the visual editor, step 4 loads the file through `/api/file`, and **Ctrl+S** saves with a revision check.

## Run a MuJoCo model

1. Selecting a model calls `Instrument.model`, which requests a preview. The worker compiles the file and returns one frame.
2. **Run model** calls `act('play')`. With no session, it first posts to `/api/sim/open`.
3. `resolveModel` checks the path, extension, and size. A `NativeModel` starts `simulator/run.py --live` and sends the XML.
4. `inspect_xml` checks the model against the allowed elements before MuJoCo compiles it.
5. The `play` action starts the server timer. Each tick asks the worker for a batch of steps.
6. The client polls every 50 ms, adds the new frames, and paints the scene and Debug panel.
7. **Stop** pauses the session and keeps its frames for replay. Closing the project ends the worker.

## Log and plot a controller signal

1. The user runs `controller.py` in a Pivot terminal. The terminal already has the SDK on `PYTHONPATH` and the service address in its environment.
2. `ide_telem.log("torque", value, unit="N·m", timestamp=data.time)` queues a sample.
3. The sender thread posts a batch to `/api/telemetry`. The server checks every sample before adding any of them.
4. `DebugView.poll` requests samples after its last cursor and adds them to its history.
5. With no simulation loaded, new signals appear at once. Otherwise the user picks them in **Select debug channels**.
6. **Export** reads the retained samples from the server, not from the page.

## Connect to a physical device

1. **PlatformIO** requests `/api/platformio`. The server runs `pio project config` and `pio device list`.
2. **Open serial monitor** starts a terminal session with `pio=monitor`. `platformioLaunch` checks the environment, port, and baud rate again before building the command.
3. The terminal shows raw output. `SerialLines` reads the same text and adds signals to telemetry.
4. The UI switches to **Debug → Serial**.
5. For an upload, the client asks for confirmation, disconnects the monitor to free the port, and starts `pio=upload`.

## Run a project task

1. The Explorer lists tasks from `/api/tasks`. The server reads npm script names, `.pivot-tasks.json`, Docker files, and GitHub CLI availability. Nothing runs.
2. Choosing a task shows its command and asks for confirmation.
3. The client opens a terminal with `task=<id>`. The server looks up the command again by ID.
4. When the shell is ready, the server types the command into it. The shell stays open after the task ends.
