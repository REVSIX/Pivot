# Design proposals

**Nothing in this folder ships in Pivot.** These files support the [roadmap](../roadmap.md) and the issues that link to them. They describe Pivot 0.5.0 and proposals made on December 24, 2026. For what works today, see [feature status](../reference/feature-status.md).

When a feature ships, its documentation moves to the guides and its files here are removed.

## Contracts

| File | Defines |
| --- | --- |
| [telemetry.ts](contracts/telemetry.ts) | Runs, signals, samples, clocks, events, and comparisons |
| [integrations.ts](contracts/integrations.ts) | Integrations, operations, checks, viewers, targets, and approvals |
| [sil.schema.json](contracts/sil.schema.json) | The `.sil.toml` test file |
| [so101-experiment.md](contracts/so101-experiment.md) | The first calibration experiment, its limits, and its acceptance rule |
| [so101-shoulder-lift.exp.toml](contracts/so101-shoulder-lift.exp.toml) | The same experiment as a file, for one joint |

If two documents disagree about telemetry, `telemetry.ts` is right.

## Prototypes

These scripts show that an approach works. They aren't production code.

- [pivot_sil.py](prototypes/pivot_sil.py) runs a test file against a controller. The [pendulum suite](prototypes/pendulum/pendulum.sil.toml) expects the files in `examples/pendulum/`. From the repository root on Linux or macOS:

  ```sh
  mkdir -p /tmp/sil && cp -r examples/pendulum/. docs/design/prototypes/pendulum/. /tmp/sil
  PYTHONPATH=telemetry .venv/bin/python docs/design/prototypes/pivot_sil.py /tmp/sil/pendulum.sil.toml --out /tmp/sil/out
  ```

  The example controller fails 13 of 14 cases. That is expected: the limits are stricter than its gains can meet.

- [calib.py](prototypes/calib.py) recovers known motor settings from a simulated SO101. It needs SciPy and `so101/arm.xml`, which is the [SO101 model](https://github.com/TheRobotStudio/SO-ARM100) with its meshes removed.

## Mockups

The names, numbers, and robots in the mockups are invented, except where noted. The colors and layout follow Pivot 0.5.0.

| Area | Mockups |
| --- | --- |
| Integrations | [Manager](mockups/integration-manager.png) |
| FRC | [Checks and commands](mockups/frc-panel.png), [deployment](mockups/frc-deploy.png), [AdvantageScope Lite in Pivot](mockups/frc-advantagescope-trial.png). The last one is a screenshot of a working trial with stand-in data. |
| Viam | [Setup](mockups/viam-setup.png), [robot selector](mockups/viam-robot-selector.png), [live view](mockups/viam-live-view.png), [Debug](mockups/viam-debug.png), [installing on a robot](mockups/viam-deploy.png) |
| Tests and comparison | [Results](mockups/test-results.png), [editing a test](mockups/edit-test.png), [comparing runs](mockups/compare-runs.png) |
| Calibration | [Recording](mockups/record-hardware-run.png), [validation](mockups/validate-calibration.png). The arm data comes from a simulation. |
| Agents | [Approving a physical action](mockups/agent-approval.png) |
| Worlds | [Builder](mockups/world-builder.png), [Onshape import](mockups/onshape-import.png) |
| Remote | [Teleoperation](mockups/remote-teleop.png) |
