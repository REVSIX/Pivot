# Simulation

Pivot simulates with [MuJoCo](https://mujoco.readthedocs.io/), a physics engine for robotics. There are two ways to run it, and the difference matters.

| | Run a model | Run a Python script |
| --- | --- | --- |
| Start with | **Run sim** | **Run file** |
| Who advances the physics | Pivot | Your script |
| Controller | None. Motors hold constant values. | Yours |
| Model support | [A small part of MJCF](#what-a-model-run-supports) | Anything MuJoCo can load |
| Step and reset | Yes | No. Your script is in charge. |
| Good for | Checking a model's shape, joints, and basic motion | Everything else |

Both need the [Python environment](../getting-started/install.md#set-up-the-python-environment). New to these ideas? Read [Simulation, replay, SIL, HIL, and real hardware](../concepts/simulation-and-testing.md).

## Run a model

1. Click **Pick model** and choose an MJCF (`.xml`) file from your project, or one of three built-in models. In the Simulation view you can also click the file in the Explorer. Pivot shows the starting pose without running any physics.
2. Press **Run sim**.

If the model has a keyframe, the run starts from the first one and uses its motor values.

### What a model run supports

Model runs accept a deliberately small set of MJCF so that any file can be checked quickly:

- One file up to 64 KiB, with no includes, meshes, or default classes
- Hinge and slide joints
- Motor, position, and velocity actuators
- Up to 12 joint coordinates, 24 actuators, and 32 bodies and sites combined
- A timestep from 0.5 to 20 ms

Pivot names the element or attribute it couldn't accept. If your model needs more, load it from a Python script instead. Those limits don't apply there.

## Run your own Python script

Open the script and press **Run file**. If it calls MuJoCo's standard `mujoco.viewer.launch_passive()`, the simulation appears inside Pivot instead of in a separate window. You don't need to change your code.

```python
mujoco.mj_forward(model, data)
with mujoco.viewer.launch_passive(model, data) as viewer:
    while viewer.is_running():
        # read sensors, compute control, write data.ctrl
        mujoco.mj_step(model, data)
        viewer.sync()
```

A few things to know:

- **Call `mj_forward` before opening the viewer.** Pivot frames the camera on the first pose it receives. Without this call that pose is empty, and the robot can end up out of view.
- **Pace your loop.** MuJoCo runs as fast as it can. Sleep between steps if you want to watch in real time, as the [tutorial](../tutorials/first-controller.md) does.
- **Pause freezes the picture, not your script.** The physics keeps running. Use **Stop** to end it.
- **Call `viewer.sync()` whenever you have a new pose.** A background heartbeat keeps the session alive even while your script trains or holds the viewer lock. If contact is lost, Pivot shows **Stale**; the script keeps running and only the latest pending frame is retained. An explicit Stop reaches the viewer when the service is reachable. If the service is unavailable or restarted with a new session token, stop the script directly in its terminal.
- **One viewer at a time.** Key callbacks and custom drawing aren't passed through.

Pivot reads the simulation 20 times per second by default. Set `PIVOT_SIM_HZ` from 1 to 60 before starting Pivot to change it. This affects only what you see, not your physics.

To use MuJoCo's full native viewer, run the script from a terminal with `python my_script.py`. A terminal script that explicitly imports `pivot_viewer.launch_passive` uses the same background sender as Run file. Its reset request starts a new recording epoch; the script remains responsible for resetting its physics when it observes `reset_requested`.

## Move around the 3D view

| Action | Mouse |
| --- | --- |
| Orbit | Drag |
| Pan | **Shift**+drag, or drag with the right button |
| Zoom | Scroll |
| Fullscreen | Double-click. **Esc** exits. |

**2D** shows the robot straight from the side. The **⋯** menu can follow a moving robot, show each body's origin, or draw the path of the model's last body or site.

Pivot draws boxes, spheres, capsules, cylinders, and ellipsoids in the colors of your theme. Meshes, textures, and model colors aren't drawn. A mesh robot appears only as the simple shapes it uses for collisions.

## Replay

Every run is recorded as it plays. Pause, then drag the timeline or use the playback buttons to go back over it. The plots follow along.

Pivot keeps the latest 2,048 frames, which is about 50 seconds for a model run at normal speed, or 100 seconds for a Python script at the default rate. Older frames are dropped. The recording is gone once you start another run or close the window, so export what you need.

## Export an image or clip

Click the download icon at the top of the Simulation panel.

- **JPEG** saves the current frame.
- **MP4** or **GIF** lets you choose a range. Drag the two handles on the timeline, press **Play clip** to check it, then press the export button in the view.

If MP4 export says H.264 is unavailable, use GIF.

To export numbers, see [Telemetry](telemetry.md#export).
