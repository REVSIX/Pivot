from pathlib import Path
import json
import os
import subprocess
import tempfile
import unittest
from unittest import mock
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "simulator"))
from run import Simulation, inspect_xml, simulate


class SimulationTest(unittest.TestCase):
    def test_python_file_runner_does_not_require_mujoco(self):
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / "plain script.py"
            script.write_text(
                "import sys\n"
                "assert 'mujoco' not in sys.modules\n"
                "assert sys.argv[1:] == ['two words']\n"
                "print('plain Python ran')\n",
                encoding="utf-8",
            )
            result = subprocess.run(
                [sys.executable, "-I", "-S", str(ROOT / "telemetry/run_python.py"),
                 str(script), "two words"],
                cwd=folder, env={**os.environ, "PIVOT_EMBEDDED_RUN": "plain-test"},
                capture_output=True, text=True, check=True,
            )
            self.assertEqual(result.stdout.strip(), "plain Python ran")

    def test_reference_capture(self):
        result = simulate((ROOT / "examples/pendulum/pendulum.xml").read_bytes())
        recorded = json.loads(
            (ROOT / "client/public/pendulum.capture.json").read_text()
        )
        self.assertEqual(result["engine"], recorded["engine"])
        self.assertEqual(result["nodes"], recorded["nodes"])
        self.assertEqual(len(result["frames"]), len(recorded["frames"]))
        for frame, reference in zip(result["frames"], recorded["frames"]):
            self.assertEqual(frame["t"], reference["t"])
            for actual, expected in zip(
                frame["q"] + frame["v"], reference["q"] + reference["v"]
            ):
                self.assertAlmostEqual(actual, expected, places=4)
        self.assertNotEqual(result["frames"][0]["q"], result["frames"][10]["q"])

    def test_unsupported_inputs(self):
        for part in [
            '<include file="outside.xml"/>',
            "<extension/>",
            '<replicate count="99999"/>',
            '<asset><mesh name="external" file="outside.stl"/></asset>',
            '<size memory="10G"/>',
            '<compiler assetdir="/"/>',
            '<option timestep="1e-12"/>',
            '<option iterations="99999999"/>',
            '<joint type="free"/>',
            "<!DOCTYPE x>",
            '<geom file="mesh.stl"/>',
        ]:
            with self.subTest(part=part), self.assertRaises(ValueError):
                inspect_xml(f"<mujoco>{part}</mujoco>".encode())

    def test_file_free_project_model(self):
        simulation = Simulation(b"""
        <mujoco model="project">
          <!-- A documented project model with renderer settings. -->
          <visual><global offwidth="1280" offheight="720"/></visual>
          <asset><material name="blue" rgba="0 0 1 1" shininess=".5"/></asset>
          <worldbody>
            <light pos="0 0 5" directional="true"/>
            <body name="mass">
              <joint type="slide" frictionloss=".1"/>
              <geom type="sphere" size=".1" mass="1" material="blue"/>
            </body>
          </worldbody>
        </mujoco>
        """)
        simulation.step(1)
        self.assertGreater(simulation.sample()["t"], 0)

    def test_pendulum_controller_logs_error_and_command_before_step(self):
        sys.path.insert(0, str(ROOT / "telemetry"))
        sys.path.insert(0, str(ROOT / "examples/pendulum"))
        import controller
        import ide_telem
        import mujoco
        import numpy as np

        model = mujoco.MjModel.from_xml_path(str(ROOT / "examples/pendulum/pendulum.xml"))
        # Read the release keyframe from the model rather than copying its numbers.
        start_q = model.key_qpos[0][0]
        start_dq = model.key_qvel[0][0]
        target = 0.3

        samples = []
        ranges = []
        real_torque = controller.torque

        def capture(name, value, *, unit="", timestamp=None):
            samples.append((name, value, timestamp))
            return True

        def spy_torque(q, dq, target=0.0, *ctrlrange):
            ranges.append(ctrlrange)
            return real_torque(q, dq, target, *ctrlrange)

        with mock.patch.object(controller, "gains", {**controller.gains, "target_rad": target}), \
                mock.patch.object(controller, "torque", spy_torque), \
                mock.patch.object(ide_telem, "log", capture), \
                mock.patch.object(ide_telem, "flush", return_value=True), \
                mock.patch.object(controller.time, "sleep"):
            controller.main()
        first = {}
        for name, value, timestamp in samples:
            first.setdefault(name, (value, timestamp))
        self.assertAlmostEqual(first["position_error"][0], target - start_q, places=6,
                               msg="position_error should be target - position")
        self.assertEqual(first["position_error"][1], 0.0,
                         msg="the first sample should be logged before the first step")
        self.assertEqual(first["torque"][1], 0.0,
                         msg="torque should be logged in the same sample as the state")
        # The first logged torque is the command applied to data.ctrl[0] at that step.
        self.assertAlmostEqual(first["torque"][0],
                               controller.KP * (target - start_q) - controller.KD * start_dq,
                               places=9, msg="torque should equal the command applied to ctrl")
        # Each joint gets its own motor limit, so the elbow is clamped to 4 N·m.
        np.testing.assert_allclose(ranges[0][0], model.actuator_ctrlrange[0])
        np.testing.assert_allclose(ranges[1][0], model.actuator_ctrlrange[1])
        self.assertEqual(real_torque(0.0, 0.0, 10.0, tuple(model.actuator_ctrlrange[1])), 4.0,
                         msg="the elbow command should be clamped to its 4 N·m limit")
        # Callers that omit ctrlrange keep the old ±6 N·m clamp.
        self.assertEqual(real_torque(0.0, 0.0, 10.0), 6.0,
                         msg="torque without ctrlrange should keep the ±6 N·m clamp")
