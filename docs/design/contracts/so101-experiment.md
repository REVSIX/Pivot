# SO101 calibration experiment, version 1

**Status:** proposal. No physical arm has been moved. The numeric limits are engineering proposals to review at the bench, not values from a safety standard. Example file: [so101-shoulder-lift.exp.toml](so101-shoulder-lift.exp.toml).

## Question

For one SO101 follower arm at fixed servo settings, do a few physically meaningful parameters make MuJoCo predict unseen motions better than (a) the published model and (b) a plain delay plus offset?

If (b) is as good, stop there and use the delay and offset.

## Scope

Joints: `shoulder_pan`, `shoulder_lift`, `elbow_flex`, `wrist_flex`, one at a time. Do shoulder lift first. Excluded: wrist roll and gripper (little gravity load, different mechanics), contact, backlash, armature and link masses.

Fitted for each joint: position offset, stiffness (`kp`), damping, friction loss, delay. Fixed from data sheets or measurement: torque limit, link masses, payload mass.

## Equipment

- SO101 follower, clamped to the table, with its own supply in reach of the operator so it can be switched off
- Kitchen scale and a 50 g payload that fixes rigidly in the gripper
- Clear area at least the arm's full reach in every direction, and nobody inside it
- One program owns the serial port. Stop Viam, LeRobot and any monitor first

## Before each session

1. Read and store the arm fingerprint: servo variant, firmware, supply voltage, P, I, D, acceleration, torque limit, homing file hash.
2. Set integral gain I to 0. With I on, static sag no longer measures stiffness.
3. Compare the fingerprint with the experiment file. Stop if they differ.
4. Rehearse the whole command file in MuJoCo with the payload. Check joint margin, tip speed, table clearance and gravity load.
5. Show the operator the rehearsal, the full list of runs, the total time, and the limits. One check starts the session, and Pivot doesn't ask again between runs. The session ends after an abort or a Stop, and before any run that needs a different payload, because someone has to reach into the arm's space. Continuing needs a new check.
6. Bench-test the abort at a low pose: pull the USB cable, press Stop, and confirm what the arm really does. We assume there is no watchdog in the servo until this test shows otherwise.

## Limits

| Limit | Value | Reason |
| --- | --- | --- |
| Joint margin | 10° inside each limit | avoids stops |
| Amplitude | first pass ±5°, then up to ±20° | finds mistakes while small |
| Joint speed | 36°/s | slow for this arm, still shows friction and delay |
| Tip speed | 250 mm/s | proposed cap for supervised testing |
| Hold | 5 s | elbow gravity load is about 80% of the rated continuous torque without payload and about 96% with it |
| Rest between runs | 60 s, and below 40 °C | keeps friction and gain comparable |

## Abort

Abort when: tracking error is over 10° for 0.2 s; temperature reaches 55 °C; current is over 1 A for 0.5 s; voltage leaves 11.4 to 12.6 V; any servo status flag is set; 3 reads are missed; state is older than 100 ms; the operator presses Stop; or Pivot's window closes or stops answering.

Sequence: hold the last position, lower slowly to the rest pose, then torque off. Torque off while raised lets the arm fall. If communication is lost, software cannot do this, so the operator supports the arm and cuts power.

## Runs

All training runs use pose [0, -70, 50, -60, 0]° (pan, lift, elbow, wrist flex, wrist roll). Log at 100 Hz: goal, position, velocity, load, voltage, temperature, current, status, plus request and reply times for each read.

| # | Run | Length | Repeats | What it separates |
| --- | --- | --- | --- | --- |
| 1 | Rest, no motion | 30 s | 1 | sensor noise, timing |
| 2 | Holds up and down | 11 s | 3 | offset, stiffness (sag), friction (up/down difference) |
| 3 | Slow reversals | 12 s | 3 | friction, damping |
| 4 | Mixed sweep | 12 s | 3 | delay, damping |
| 5 | Holds, 50 g payload | 11 s | 3 | stiffness from a known load |
| 6 | Slow reversals, 50 g payload | 12 s | 3 | friction against load |

Validation, never shown to the fit, at pose [15, -65, 45, -45, 0]°: a different mixed sweep and a chirp, 3 repeats each. Once single joints pass, add a slow two-joint reach.

## Analysis

1. Align clocks from request/reply times. Do not shift the data to make the match look better: delay is a fitted parameter.
2. Fit by nonlinear least squares on whole simulated trajectories, from at least two starting points. Different answers mean the data does not determine the parameters.
3. Refit with each training run left out. Report that spread as the uncertainty, not the solver's confidence interval.
4. Flag any parameter that sits on a bound, or a pair correlated above 0.95.
5. Fit without the payload runs and compare. A large change in `kp` points to wrong link masses.

## Accept, reject or fall back

Accept only if all are true:

- validation RMS beats both the published model and delay plus offset by more than the scatter between repeats
- no validation run gets worse
- starts agree, and no parameter is on a bound
- the arm fingerprint did not change

Otherwise keep the published model, or use the delay and offset if only that wins. An accepted result is a proposed change to the **simulation model**. The person reads the difference and approves it. Nothing is written to the arm.

## Result record

Fitted values with leave-one-run-out ranges, both baselines, per-run errors, residual plots, fingerprint, file hashes, software versions, run ids, and a list of what was not tested.

The result is valid for this arm, voltage, gains and temperature range. Any change makes it stale.
