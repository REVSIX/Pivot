# Your first launch

This tour uses the sample pendulum project and takes about 15 minutes. You'll replay a simulation, run a live one, run a controller, and export its data.

The first time it starts, Pivot copies the sample to `%LOCALAPPDATA%\Pivot\user\projects\pendulum`. It's yours to edit.

## 1. Look around

![The Pivot window with ten numbered areas](../media/workspace.png)

1. **Project.** Click the name to open another folder.
2. **Views.** Code, Debug, Simulation, or Split, which shows everything.
3. **Run file** and **Stop.**
4. **Explorer.** Your project's files. The icons at the far left switch to file search, source control, and tasks.
5. **Editor.**
6. **Terminal.** An ordinary shell, opened in your project folder. On Windows it's PowerShell.
7. **Simulation.** The robot, with its joints and actuators listed on the right.
8. **Playback controls** for the simulation.
9. **Telemetry.** Signals plotted over time.
10. **Command palette.** Every action in Pivot, searchable.

If you remember one shortcut, make it **Ctrl+Shift+P**. It opens the command palette from anywhere, including the editor.

## 2. Choose an editor

Pivot opens with **LazyVim**, a Neovim setup. It's powerful, and it's confusing if you have never used Vim. For example, typing doesn't insert text until you press **i**.

If that isn't for you today, press **Ctrl+Shift+P**, type `editor profile`, press **Enter**, and choose **Visual Editor (Prototype)**. It works like most text editors: click, type, and press **Ctrl+S** to save.

The visual editor is an early prototype. It opens one file at a time and has no language-server features. You can switch back whenever you like. [More about editors](../guides/editors.md)

## 3. Replay a recording

Press **Run sim** below the 3D view. The pendulum swings, and a marker moves across the plots.

This is a recording that ships with Pivot. Nothing is being simulated, which is why it works without Python. Drag the timeline to move through it. Drag in the 3D view to orbit, scroll to zoom, and hold **Shift** while dragging to pan.

## 4. Run live physics

Do the [Python setup](install.md#set-up-the-python-environment) first if you haven't.

1. Click **Pick model** and choose `pendulum.xml`. Pivot loads a preview of its starting pose.
2. Press **Run sim**.

Now MuJoCo is computing the motion as you watch. The label in the corner of the view changes from **Reference capture** to **MuJoCo 4.1.0**. You can pause, step forward, change the speed, or reset.

No controller is running here. The motors hold the constant values stored in the model file. This is good for checking that a model is built correctly.

## 5. Run a controller

1. Click `controller.py` in the Explorer.
2. Press **Run file**.

A new terminal tab shows the program's output. This script runs its own simulation, applies a PD controller at every step, and logs three signals.

**The 3D view won't follow this script.** `controller.py` doesn't open a MuJoCo viewer, so there's nothing for Pivot to display. The [first controller tutorial](../tutorials/first-controller.md) shows a script that does move the 3D view.

To see what the controller did, click the **Select channels** icon at the top of the Telemetry panel and tick `torque`, `position_error`, and `elbow_velocity`. Untick the joint signals to make more room.

## 6. Change something

Open `config/control.toml` and change `derivative` from `0.6` to `0.1`. Save with **Ctrl+S** in the visual editor, or **Esc** then `:w` and **Enter** in LazyVim.

Click **Clear** in the Telemetry panel, so the old run doesn't mix with the new one. Open `controller.py` and press **Run file** again. With less damping, the pendulum takes longer to settle.

## 7. Export the data

Click the download icon in the Telemetry panel and choose **Session telemetry** to save a CSV. The **MCAP** button beside it saves the same data for tools such as Foxglove.

Pivot holds telemetry in memory only. Export what you want to keep before you close the window. [Which format should I use?](../guides/telemetry.md#export)

## Next

- [Write your first controller](../tutorials/first-controller.md) and watch it move
- [Open or create your own project](projects.md)
- Something didn't work? See [Troubleshooting](../troubleshooting.md)
