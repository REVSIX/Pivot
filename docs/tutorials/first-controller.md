# Write your first controller

You'll build a one-joint robot arm, write a controller that holds it at an angle, watch it in the 3D view, and use a plot to find out why it misses its target.

You need the [Python environment](../getting-started/install.md#set-up-the-python-environment). No control theory is assumed. It takes about 20 minutes.

## 1. Create the project

Make an empty folder named `first-controller` and [open it in Pivot](../getting-started/projects.md#open-an-existing-project).

## 2. Describe the robot

Right-click the folder name in the Explorer, choose **New File**, and name it `arm.xml`. Paste this in and save:

```xml
<mujoco model="one-joint arm">
  <compiler angle="radian"/>
  <option timestep="0.002" gravity="0 0 -9.81"/>
  <worldbody>
    <geom type="plane" size="2 2 0.1"/>
    <body name="arm" pos="0 0 0.8">
      <joint name="shoulder" type="hinge" axis="0 1 0" damping="0.05"/>
      <geom type="capsule" fromto="0 0 0 0 0 -0.5" size="0.03" mass="0.4"/>
      <geom type="sphere" pos="0 0 -0.5" size="0.06" mass="0.3"/>
      <site name="tip" pos="0 0 -0.5"/>
    </body>
  </worldbody>
  <actuator>
    <motor name="shoulder motor" joint="shoulder" ctrlrange="-8 8" ctrllimited="true"/>
  </actuator>
</mujoco>
```

This is MJCF, MuJoCo's model format. It describes a rod with a weight on the end, hanging from a hinge 0.8 m above the floor. A motor at the hinge can apply up to 8 N·m in either direction.

Press **Ctrl+3** for the Simulation view and click `arm.xml` in the Explorer. You should see the arm hanging straight down. If you see an error instead, compare your file with the text above.

## 3. Write the controller

Create `hold_angle.py`:

```python
"""Hold the arm at a target angle with a PD controller."""
import time
from pathlib import Path

import mujoco
import mujoco.viewer
import ide_telem

TARGET = 1.0   # rad
KP = 20.0      # N·m per rad
KD = 2.0       # N·m per rad/s

model = mujoco.MjModel.from_xml_path(str(Path(__file__).with_name("arm.xml")))
data = mujoco.MjData(model)
mujoco.mj_forward(model, data)   # compute the starting pose before the viewer opens
low, high = model.actuator_ctrlrange[0]

with mujoco.viewer.launch_passive(model, data) as viewer:
    start = time.monotonic()
    step = 0
    while viewer.is_running() and data.time < 10:
        error = TARGET - data.qpos[0]
        torque = min(high, max(low, KP * error - KD * data.qvel[0]))
        data.ctrl[0] = torque
        mujoco.mj_step(model, data)
        viewer.sync()

        if step % 10 == 0:   # 50 samples per simulated second
            ide_telem.log("tracking_error", error, unit="rad", timestamp=data.time)
            ide_telem.log("torque", torque, unit="N·m", timestamp=data.time)
        step += 1
        time.sleep(max(0, start + data.time - time.monotonic()))

ide_telem.flush()
print(f"Final error: {TARGET - data.qpos[0]:.3f} rad")
```

Each pass through the loop does what a real controller does: measure the angle, work out a torque, and apply it.

- `KP` pushes harder the further the arm is from the target, like a spring.
- `KD` pushes against motion, like a shock absorber. It stops the arm from overshooting and swinging.
- `launch_passive` and `viewer.sync()` are standard MuJoCo. Pivot shows them in its 3D view instead of opening another window.
- `ide_telem.log` sends a value to the Telemetry panel.

## 4. Run it

Save the file, press **Ctrl+4** for the Split view, and press **Run file**. The arm swings up and holds its position. Scroll in the 3D view to zoom out if it's too close.

Click the **Select channels** icon in the Telemetry panel and tick `tracking_error` and `torque`.

![The arm held at an angle, with position, tracking error, and torque plotted](../media/first-controller.png)

## 5. Read the plot

The terminal prints `Final error: 0.096 rad`. The arm stopped about 5.5 degrees short of its target, and it will never get closer.

The plots show why. Holding the arm up against gravity takes a steady torque of about 1.93 N·m. This controller only produces torque when there is an error, so the arm sags until the error is large enough: 20 × 0.096 ≈ 1.93.

Try two fixes. Click **Clear** in the Telemetry panel before each run so the plots don't mix.

1. **Raise the gain.** Set `KP = 40.0`. The error halves to about 0.050 rad, but the arm now swings past its target on the way.
2. **Cancel gravity.** Set `KP` back to `20.0` and change the torque line to:

   ```python
   torque = min(high, max(low, KP * error - KD * data.qvel[0] + data.qfrc_bias[0]))
   ```

   `data.qfrc_bias` is the torque MuJoCo calculates is needed to counter gravity and motion effects. The final error drops to 0.000 rad.

The second fix works perfectly here because the controller knows the exact model. On a real arm the masses are never quite right, so some error would remain. [How simulation relates to real hardware](../concepts/simulation-and-testing.md)

## 6. Keep the results

Click the download icon in the Telemetry panel and choose **Session telemetry** for a CSV file. To save a video, use the download icon at the top of the Simulation panel. [Exporting clips](../guides/simulation.md#export-an-image-or-clip)

## Next

- Give the run a name in [`.pivot-tasks.json`](../guides/terminals-and-tasks.md#project-tasks)
- Learn the difference between [model runs and Python runs](../guides/simulation.md)
- Browse the [Pivot Pendulum PID](https://github.com/REVSIX/pivot-pendulum-pid) training examples
