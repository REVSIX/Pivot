# Feature status

This page covers Pivot 0.6.0.

- **Stable**: part of the normal workflow and meant for everyday use.
- **New**: finished, but first released in 0.5.0 or 0.6.0 and less proven.
- **Experimental**: works, with known gaps. It may change or lose data.
- **Not built**: doesn't exist yet.

Pivot hasn't reached 1.0, so even stable features can change between releases.

## Available now

| Feature | Status | Platform | Extra setup |
| --- | --- | --- | --- |
| Workspace, command palette, Explorer | Stable | All | None |
| LazyVim editor | Stable | All | None on Windows. Neovim and a setup command [from source](../getting-started/install.md#run-from-source). |
| Personal Neovim profile | Stable | All | Your own Neovim configuration |
| Completion and diagnostics in LazyVim | Stable | All | A [language server](../guides/editors.md#completion-and-diagnostics) |
| [Visual editor](../guides/editors.md#visual-editor) | **Experimental** | All | None |
| Terminals and project tasks | Stable | All | None |
| WSL terminals | Stable | Windows | A WSL distribution |
| Git | Stable | All | Git |
| Sample recording and replay | Stable | All | None |
| Model runs | Stable, for a [subset of MJCF](../guides/simulation.md#what-a-model-run-supports) | All | Python environment |
| Python scripts in the 3D view | Stable on Windows. [Known issue on Linux](../troubleshooting.md#linux-from-source). | All | Python environment |
| Image and clip export | Stable | All | MP4 needs H.264 support |
| Telemetry plots, SDK, CSV export | Stable | All | None |
| MCAP export | Stable | All | Python environment |
| PlatformIO build, upload, monitor | **New** | All | PlatformIO Core and a board |
| Live serial plots | **New** | All | PlatformIO Core and a device |
| [Viam robots](../guides/viam.md): live joints and logs, read-only | **New** | All | A Viam machine and API key |
| Several windows at once | **New** | Windows app | None |
| [`train.py` simulation worker](configuration.md#custom-simulation-worker) | **Experimental** | All | Python environment |

"All" means Windows, Linux, and macOS from source. Automated tests run only on Windows, Linux has known issues, and macOS is untested.

## APIs and integrations

| Interface | Status |
| --- | --- |
| Python telemetry SDK (`ide_telem`) and `telem` command | [Available](telemetry-sdk.md) |
| AdvantageScope and Foxglove | By [exporting files](../guides/telemetry.md#export). There's no live connection. |
| Local HTTP API | Internal. Pivot's own window uses it, it needs access that only a window you launched receives, and it can change without notice. |
| MCP server for coding agents | Not built |
| Plugins or extensions | Not built |

Coding agents that run in a terminal work in Pivot as they do in any other terminal. They can't control Pivot's simulation or read its plots, apart from what `telem` prints.

## Not built yet

These ideas have been discussed. None of them exists in Pivot today. The [roadmap](../roadmap.md) proposes an order and target dates, which can change.

- WPILib, ROS 2, Gazebo, and Onshape integrations
- Moving, stopping, or installing code on a Viam robot, and saving a Viam key
- AdvantageScope inside the Simulation view
- A test runner for software-in-the-loop scenarios
- Hardware-in-the-loop testing and simulation calibration
- Opening saved recordings, separating runs, and comparing a real run with a simulated one
- An MCP server for agents
- Remote development and teleoperation
- A visual world builder and CAD import
- Automatic updates

### Where the design is heading

The intended direction is one shared set of services behind both the interface and any agent tools. **This diagram shows a goal, not the current architecture.** Of the integrations shown, MuJoCo and a read-only Viam view exist today. Only Viam uses the registry.

```mermaid
flowchart TB
    V[Viam] --> R
    W[WPILib] --> R
    M[MuJoCo] --> R
    O[ROS 2] --> R
    R["Integration registry<br/>Discovery · commands · lifecycle"] --> S
    S["Execution and telemetry services<br/>Run · deploy · record · compare"] --> U["Pivot UI<br/>Human workflows"]
    S --> A["API / MCP<br/>Agent workflows"]
```

To suggest something or follow progress, use [GitHub issues](https://github.com/REVSIX/Pivot/issues).
