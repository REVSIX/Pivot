# Telemetry SDK and file formats

For an introduction, start with the [telemetry guide](../guides/telemetry.md).

## Python: `ide_telem`

Available in anything Pivot runs, except WSL terminals. It has no dependencies.

### `log(name, value, *, unit="", timestamp=None)`

Queues one number and returns immediately.

| Argument | Rules |
| --- | --- |
| `name` | 1 to 96 characters. Use `/` to group related signals, as in `arm/shoulder/error`. |
| `value` | Finite numerical values, including NumPy scalars and single-element arrays. Text and booleans are not numerical samples. |
| `unit` | Up to 24 characters, such as `"rad"` |
| `timestamp` | Seconds, zero or greater. Without it, Pivot uses the time since the SDK was imported. |

Returns `True` if the sample was queued. Returns `False` if telemetry is off, the queue of 4,096 samples is full, or a sample is invalid. Invalid values with valid metadata are queued as `null` (a gap, never zero). Invalid metadata is discarded. The SDK counts invalid samples and warns on stderr once per signal, with bounded warning memory. For fail-fast validation, set `PIVOT_TELEMETRY_STRICT=1` to raise `ValueError` instead.

`log(value)` on its own also works and tries to use the variable's name. Give the name yourself in code you keep, because the guess can be wrong.

### `flush(timeout=2.5)`

Waits for queued samples to be sent. Returns `False` if time runs out. Call it at the end of a script, not inside a control loop.

### `stats()`

Returns a dictionary:

| Key | Meaning |
| --- | --- |
| `enabled` | Whether the script is connected to Pivot |
| `sent` | Samples delivered |
| `dropped` | Samples lost because the queue was full or sending failed |
| `invalid` | Invalid values or metadata, whether or not a gap was queued |
| `pending` | Samples still waiting |

Pivot accepts up to 128 distinct SDK signal names per project, until telemetry is cleared. At the limit, known signals continue to be stored; only samples with new names count as dropped. `sent` counts accepted samples. The SDK warns once per rejected name (up to 128 distinct names per process, then one suppression warning); Debug reports new rejected names for the project until Clear, with the same bounded diagnostic history.

## `telem` command

Run these in a Pivot terminal, in the project that produced the data.

| Command | Action |
| --- | --- |
| `telem list` | Show each signal's latest value |
| `telem graph torque tracking_error` | Draw recent values as text |
| `telem record run.csv --seconds 8` | Save to a file for 8 seconds |

`telem record` starts with the history Pivot already has, then adds new samples. Without `--seconds`, press **Ctrl+C** to stop. Without a filename, it creates `telemetry-<date>-<time>.csv`. It won't replace an existing file.

On Linux and macOS, use `python -m telem` in place of `telem`. [Why?](../troubleshooting.md#linux-from-source)

## File formats

### Session telemetry (CSV)

Session telemetry offers two CSV exports, both with one row per sample. **CSV for AdvantageScope** (`pivot-telemetry-advantagescope.csv`) uses three columns, LF line endings, and unquoted signal names for AdvantageScope 26.0.0:

```text
Timestamp,Key,Value
0.002,tracking_error,1
0.002,torque,8
```

**CSV with units** (`pivot-telemetry.csv`) adds a Unit column for spreadsheets and scripts. AdvantageScope reads that extra column as signals named Key, Value, and Unit:

```text
Timestamp,Key,Value,Unit
0.002,"tracking_error",1,"rad"
0.002,"torque",8,"N·m"
```

In pandas, turn it into one column per signal with:

```python
import pandas as pd

samples = pd.read_csv("pivot-telemetry.csv")
table = samples.pivot_table(index="Timestamp", columns="Key", values="Value")
```

**CSV for AdvantageScope** escapes literal `%` as `%25` and commas as `%2C` in names (e.g. `arm, left` becomes `arm%2C left`). This avoids collisions and keeps names reversible, because AdvantageScope 26 does not parse quoted CSV fields. Missing values are written as literal `null`; AdvantageScope skips these readings and may connect or hold the surrounding values. **CSV with units** still preserves exact names with standard CSV quoting and represents invalid values as empty fields; MCAP stores JSON `null`. Pivot's own plots break at invalid values.

Rows are in the order they arrived. If you ran a script twice without clearing, both runs are in the file, and this code averages samples that share a timestamp.

### Simulation capture (CSV)

One row per frame, with a position and velocity column for each hinge or slide joint, numbered from zero:

```text
Timestamp,/Sim/qpos/0,/Sim/qvel/0
```

AdvantageScope reads this format.

### `telem record` (CSV)

One row per sample, without units. For AdvantageScope 26, prefer **CSV for AdvantageScope** in the export menu, which handles its parser limitations.

```text
Timestamp,Key,Value
0.002,tracking_error,1
```

### MCAP

One topic, `/pivot/telemetry`, with JSON messages. MCAP's log time is the sample's timestamp.

```json
{"timestamp": 0.002, "key": "torque", "value": 8.0, "unit": "N·m"}
```

### Convert a simulation capture to MCAP

From a source checkout:

```sh
npm run mcap -- /path/to/arm.csv
```

With the Windows app, in PowerShell:

```powershell
& "$env:LOCALAPPDATA\Programs\Pivot\node.exe" "$env:LOCALAPPDATA\Programs\Pivot\app\scripts\mcap.mjs" "C:\logs\arm.csv"
```

This creates `arm.mcap` beside the CSV. Add `--force` to replace an existing file. It accepts only the **Simulation capture** layout, with one column per signal. For session telemetry, use the **MCAP** button.
