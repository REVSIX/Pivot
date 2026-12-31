# Configuration

Pivot has no main settings file. Choices you make in the window are saved automatically. Everything else is set by a few project files and environment variables.

## Project files

| File | Used for |
| --- | --- |
| `.pivot-tasks.json` | [Your named commands](#pivot-tasksjson) |
| `package.json` | Its scripts appear as tasks |
| `platformio.ini` | [PlatformIO](../guides/hardware.md) environments |
| `Dockerfile`, `compose.yaml` | Docker tasks, when Docker is installed. `compose.yml`, `docker-compose.yml`, and `docker-compose.yaml` also work. |
| `.venv/` | The Python that **Run file** uses for this project |
| `.gitignore` | Also hides files from the Explorer |

### .pivot-tasks.json

One object named `tasks`, with a label and a command for each entry:

```json
{
  "tasks": {
    "Run controller": "python controller.py"
  }
}
```

Labels can be up to 80 characters and commands up to 2,048, on one line. The file can be up to 256 KiB. **Pivot skips invalid entries without an error message**, so if a task is missing, check the JSON first.

## Environment variables you can set

Set these before you start Pivot. Changing one in a Pivot terminal doesn't affect the app.

| Variable | Purpose | Default |
| --- | --- | --- |
| `PIVOT_PYTHON` | Full path of the Python to use | Pivot's own environment, then `python` and `python3` on `PATH` (Python 3.10 or newer) |
| `PIVOT_NVIM` | Full path of Neovim | The bundled copy, then `nvim` on `PATH` |
| `VIAM_API_KEY_ID`, `VIAM_API_KEY` | [Viam key](../guides/viam.md#skip-pasting-the-key). Set both | You paste the key |
| `PIVOT_PLATFORMIO` | Full path of `pio` | PlatformIO's own folder, then `PATH` |
| `PIVOT_SIM_HZ` | How often the 3D view reads a Python simulation, from 1 to 60 per second | 20 |
| `PIVOT_TELEMETRY_OFF` | Set to `1` to turn off the telemetry SDK. The 3D view still works. | Off |
| `PIVOT_DESKTOP_PROFILE` | Folder for the Windows app's settings | `%LOCALAPPDATA%\Pivot\user` |
| `PIVOT_DEMO_DIR` | Full path of the folder to treat as the sample project. Used by the Windows app. | The included sample |

To set one permanently on Windows, use PowerShell, then restart Pivot:

```powershell
[Environment]::SetEnvironmentVariable("PIVOT_SIM_HZ", "40", "User")
```

## Environment variables Pivot sets

Programs started in Pivot can read these. Only `PIVOT_PYTHON` is meant for everyday use.

| Variable | Contents |
| --- | --- |
| `PIVOT_PYTHON` | The Python Pivot is using |
| `PIVOT_TELEMETRY_URL`, `PIVOT_TELEMETRY_TOKEN`, `PIVOT_TELEMETRY_FOLDER` | How the SDK reaches Pivot |
| `PIVOT_SIMULATOR_DIR` | Pivot's simulation code |

`PIVOT_TELEMETRY_TOKEN` lets one program send and read its project's telemetry and show its viewer. It can't open files or terminals. Pivot creates one for each terminal and ends it when the terminal closes. Don't put it in logs.

## Command-line options

| Command | Options |
| --- | --- |
| `Pivot.exe` | `--root <folder>` opens a folder. `--profile <folder>` uses a different settings folder. |
| `npm start --` | `--root <folder>` sets the workspace. `--port <number>` changes the port from 4317. |

## Where things are stored on Windows

| Location | Contents |
| --- | --- |
| `%LOCALAPPDATA%\Programs\Pivot` | The app, and its Python environment in `app\.venv` |
| `%LOCALAPPDATA%\Pivot\user` | Settings for the first window, and the sample project in `projects\pendulum` |
| `%LOCALAPPDATA%\Pivot\user\windows\1`, `2`, … | Settings for additional windows |

When you run from source, your browser stores the settings. They belong to that address, so using another port starts with fresh settings.

## Network use

Pivot's service accepts connections only from your own computer. Pivot itself connects to the internet for:

- the Monkeytype theme list, from GitHub, when it starts
- Git actions you run
- the Spotify player, if you open it

PlatformIO, Python, and other tools you run make their own connections.

## Limits

| Item | Limit |
| --- | --- |
| Terminals per window | 4, including running files |
| Files in the visual editor | 256 KiB, UTF-8 |
| [Model runs](../guides/simulation.md#what-a-model-run-supports) | 64 KiB, 120 XML elements, 12 joint coordinates, 24 actuators, 32 bodies and sites |
| Simulation recording | 2,048 frames |
| Telemetry history | 8,192 samples, shared by all signals. Plots of logged signals use the latest 4,096. |
| Logged signals | 128 per project |
| Serial signals | 512 per project |
| Idle model run | Closes after 2 minutes without contact from the window |

## Custom simulation worker

**Experimental.** If a project has a `train.py` at its top level containing the text `--pivot-live`, a model run starts that script instead of Pivot's own simulator. Previewing a model never runs it.

> [!WARNING]
> This means **Run sim** can run project code. If a model run behaves unexpectedly, look for a `train.py`.

For new projects, use [`launch_passive`](../guides/simulation.md#run-your-own-python-script) instead. It's simpler and works outside Pivot. The protocol below may change.

Pivot starts `train.py --pivot-live` with `PIVOT_MODEL_PATH` set to the selected model, then exchanges one line of JSON at a time over standard input and output:

| Pivot sends | The script replies with |
| --- | --- |
| `{}` | Model details plus a `frames` list holding the first frame |
| `{"count": 2, "stride": 12}` | A list of `count` frames, each `stride` physics steps apart |
| `{"reset": true}` | A list holding the reset frame |

Build the replies with `metadata` and `sample` from `run.py` in `PIVOT_SIMULATOR_DIR`. Send your own messages to standard error, because anything else on standard output breaks the exchange. The first reply can take up to 5 minutes, and later ones up to 15 seconds. [`train_cartpole_updated.py`](https://github.com/REVSIX/pivot-pendulum-pid/blob/main/train_cartpole_updated.py) is a complete example.
