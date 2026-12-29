# Experimental Viam kinematic mirror (checkpoint 1)

A **simulation-only, read-only** schematic arm mirror inside Pivot's existing
embedded MuJoCo viewer. The example requests the arm's SVA JSON model and
measured joint positions using the Viam Python SDK. It builds simple joint
spheres and link capsules, writes measured angles to MuJoCo qpos, and calls
mj_forward. There are no actuators, physics steps, or robot movement commands.
The arm's visual meshes, gripper actuation, planner targets, and aligned log
replay/export are not implemented here.

## Run

Use a project-local Python environment with MuJoCo 4.1.0 and viam-sdk 0.86.1
installed. In the demo's PowerShell terminal:

```powershell
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
```

Python 3.12 is recommended. Open mirror.py in Pivot and press **Run file**.
Confirm the machine is simulated, use its remote address and arm component
name, and supply a scoped key via the environment or hidden prompts. Do not
store credentials in project files. Keep the simulated arm stationary while the
mirror checks its first tool position against Viam (2 mm maximum difference).
Open the Viam read-only Debug connection separately for fresh/stale status and
logs. The standard viewer may label this an embedded simulation; it is a
kinematic mirror, not a physics simulation. Do not use the example with real
hardware.

Move the fake arm with a separate controller or Viam's control interface. Only
one read is in flight. The mirror ends on a failed/invalid sample instead of
continuing to present the old pose as fresh. Stop the script from its terminal
if the SDK hangs. The embedded viewer records displayed frames as usual; these
are not yet synchronized with Viam's device-run plots or cloud logs.

## Tests

```powershell
python -m unittest -v test_mirror
```

The tests use synthetic five- and six-joint chains, not a real robot or remote
service. The xArm6 reference geometry is independently obtained at runtime
from Viam; the example does not bundle the RDK model.

This example is the first checkpoint for #135. Native source selection,
read-only device-run history, synchronized logs and exports remain follow-up
work after the shared telemetry foundation.
