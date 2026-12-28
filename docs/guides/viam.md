# Viam robots

Watch a robot that runs [Viam](https://www.viam.com/): its joint positions, gripper opening, and logs, next to your code.

New in Pivot 0.6.0. **Pivot only reads.** It has no command that moves the robot, stops it, or changes its configuration.

> [!CAUTION]
> Something else can still move the robot while you watch it. Closing Pivot doesn't stop a motion. Pivot has no stop button for Viam robots yet, so keep your usual way to cut power.

## Connect

1. In the [Viam app](https://app.viam.com), open your machine and make sure it is online.
2. On its **Connect** tab, find an API key ID and API key.
3. In Pivot, click **Viam** in the toolbar and paste both.
4. Choose the robot. If your key covers only one machine and Pivot can't list it, also enter the machine address, which ends in `.viam.cloud`.
5. Say whether the robot is real or simulated, then click **Connect read-only**.

Pivot remembers your real or simulated answer for each robot. It **doesn't save the key**, so you paste it again after restarting Pivot, unless you set it as described next.

### Skip pasting the key

Pivot uses the same environment variables as Viam's own examples. On Windows:

1. Open the Start menu, type `environment variables`, and choose **Edit environment variables for your account**.
2. Under **User variables**, click **New** and add `VIAM_API_KEY_ID` with your key ID.
3. Add `VIAM_API_KEY` with your key, then click **OK**.
4. Close every Pivot window and open Pivot again. **Viam** in the toolbar now goes straight to your robots.

Windows stores these variables as plain text in your account. Every program you start can read them, including Pivot's terminals and the scripts you run there. Use a key that covers only the robots you need, and delete it in the Viam app if it leaks. Don't put the key in a project file: Pivot doesn't read one, and it could end up in Git.

**Use another key** switches to a pasted key until Pivot restarts.

A key can usually do more than Pivot does with it. Treat it like a password. For viewing, the least powerful key that works is best, though [some roles can't read logs](https://docs.viam.com/organization/rbac/).

## What you see

A strip at the top of the Debug panel shows the robot's name, **Real robot** or **Simulated robot**, and the reading rate.

- **Telemetry** plots every arm joint, plus the opening of grippers that report it. Pivot asks for new values up to ten times per second, and less often if the robot answers slowly.
- **Logs** shows the robot's log lines with Pivot's own. Type `error` in the filter to see only errors.

Joint names come from the arm's kinematic model. An arm without one shows `joint_1`, `joint_2`, and so on. Values keep Viam's units: degrees for rotating joints and millimetres for sliding ones.

While a robot is connected, a simulation's joints aren't plotted at first. Tick them under **Select channels**. Robot time counts from the first reading and has nothing to do with simulated time.

Pivot keeps the latest 8,192 readings, which is about two minutes for a six-joint arm. [Export them](telemetry.md#export) as CSV or MCAP to keep them.

## When the connection drops

After two seconds without a reading, the plots turn grey and the strip shows the age of the last one. Pivot keeps retrying and leaves a gap in the plot, so old and new values are never joined.

| You see | Do this |
| --- | --- |
| Viam refused this key | Check that the key still exists and covers this robot, then paste it again or correct the environment variables and restart Pivot |
| The robot is offline or its address is wrong | Check the machine in the Viam app |
| Connected · no arm or gripper found | Check the robot's configuration. Other component types aren't shown yet. |
| Robot logs aren't available with this key | Use a key whose role can read logs |

The connection ends when you click **Disconnect**, change project, or close Pivot. It also ends two minutes after the last Pivot window goes away.

## Not available yet

3D view of the arm, camera images, moving or stopping the robot, and installing code on it. See the [roadmap](../roadmap.md).
