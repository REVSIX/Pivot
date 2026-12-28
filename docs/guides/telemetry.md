# Telemetry

Telemetry is a set of numbers recorded over time: a joint angle, a motor command, an error, a battery voltage. Plotting them is usually the fastest way to see why a robot misbehaves.

## Where signals come from

| Source | Appears as | Setup |
| --- | --- | --- |
| Simulation | `shoulder / position` | None |
| Python scripts with a viewer | `MuJoCo/joint/shoulder/position` | None. Up to 48 per model. |
| Your code | The name you give it, such as `tracking_error` | [One line of Python](#log-your-own-signals) |
| A Viam robot | `Viam/arm/waist/position` | [Connect to it](viam.md) |
| A serial device | `Serial/…`, in the **Serial** tab | [PlatformIO](hardware.md) |

## View signals

Click the **Select channels** icon in the Telemetry panel and tick what you want to plot. Pivot remembers your choice for each project.

When a simulation is loaded, only its joint signals are plotted at first. **Signals you log yourself stay hidden until you tick them.** While a [Viam robot](viam.md) is connected, only its joints are plotted at first.

- **Telemetry** plots each signal. Click a joint plot to move the simulation to that moment.
- **Variables** lists every signal's current value.
- **Logs** shows what Pivot has been doing.
- **Serial** shows [device readings](hardware.md).

**Clear** deletes the collected signals. Use it between runs. Pivot doesn't separate one run from the next, so two runs in a row are drawn on the same plot.

## Log your own signals

```python
import ide_telem

ide_telem.log("tracking_error", error, unit="rad", timestamp=data.time)
```

Call `ide_telem.flush()` before your script ends to make sure the last values are sent.

- **Pass `timestamp=data.time` in a simulation**, so signals line up with simulated time. Without it, Pivot uses real time since the script started.
- **Log at 20 to 100 samples per second**, not on every physics step. Pivot keeps the latest 8,192 samples across all signals, so logging too fast pushes out your history.
- `log` never waits for Pivot, so it won't slow a control loop. If it falls behind, it drops samples. `ide_telem.stats()` tells you how many.
- **NaN and infinity become gaps** in the plot and don't stop your script.

Pivot makes `ide_telem` available to anything started with **Run file**, a task, or a Pivot terminal. Outside Pivot, the import fails. To let a script run anywhere, make it optional:

```python
try:
    import ide_telem
except ModuleNotFoundError:
    ide_telem = None
```

[Full SDK reference](../reference/telemetry-sdk.md)

## Export

Telemetry lives in memory. **It isn't saved to disk until you export it.**

| You want to | Use | Where |
| --- | --- | --- |
| Open data in a spreadsheet, pandas, or MATLAB | **CSV with units** | Download icon in the Telemetry panel |
| Open data in [Foxglove](https://docs.foxglove.dev/docs/connecting-to-data/local-data) | **MCAP** | **MCAP** button. Needs the Python environment. |
| Open logged signals in AdvantageScope | **CSV for AdvantageScope** | Download icon in the Telemetry panel |
| Open joint motion in AdvantageScope | **Simulation capture** (CSV) | Download icon in the Telemetry panel |

> [!NOTE]
> Use **CSV for AdvantageScope** for AdvantageScope 26. Its importer requires LF line endings and does not interpret quoted fields. Commas and literal percent signs in signal names are reversibly escaped; missing values are written as `null` and skipped on import. Use **CSV with units** when exact names and empty missing-value fields are needed.

In Foxglove, all signals are in one topic. To plot one, filter by name: `/pivot/telemetry{key=="torque"}.value`.

**Simulation capture** holds only joint positions and velocities. The telemetry CSV exports and **MCAP** hold your logged signals, automatic MuJoCo signals from Python scripts, and serial readings.

Pivot can't open a CSV or MCAP file again, or compare two runs. Both are [on the wish list](../reference/feature-status.md#not-built-yet).
