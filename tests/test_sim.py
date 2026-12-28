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


class TelemetrySDKTest(unittest.TestCase):
    def setUp(self):
        import contextlib
        import io
        import queue
        sys.path.insert(0, str(ROOT / "telemetry"))
        import ide_telem
        self.ide = ide_telem
        self.stderr = io.StringIO()
        self.pending = queue.Queue()
        # No network or sender thread: examine exactly what log queues.
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(contextlib.redirect_stderr(self.stderr))
        for name, value in {
            "_enabled": True, "_thread": object(), "_pending": self.pending,
            "_invalid": 0, "_warned": set(), "_dropped": 0,
        }.items():
            stack.enter_context(mock.patch.object(ide_telem, name, value, create=True))
        stack.enter_context(mock.patch.dict(os.environ, {"PIVOT_TELEMETRY_STRICT": "0"}))

    def test_bad_values_do_not_crash_and_queue_null_markers(self):
        for value in (float("nan"), float("inf"), None, "text", "12", True):
            self.assertFalse(self.ide.log("tracking_error", value, timestamp=1))
        self.assertEqual(self.ide.stats()["invalid"], 6)
        self.assertEqual(self.stderr.getvalue().count("tracking_error"), 1)
        for _ in range(6):
            self.assertEqual(self.pending.get_nowait(),
                             {"name": "tracking_error", "value": None, "t": 1.0, "unit": ""})

    def test_bad_metadata_is_not_sent(self):
        for name, timestamp in (("x", -1), ("x", float("nan")), ("x" * 97, 0),
                                ("   ", 0), ("x\n", 0)):
            self.assertFalse(self.ide.log(name, 7, timestamp=timestamp))
        self.assertEqual(self.ide.stats()["invalid"], 5)
        self.assertTrue(self.pending.empty())

    def test_numpy_scalars_and_single_element_arrays(self):
        import numpy as np
        for value in (np.float64(1.5), np.array(1.5), np.array([1.5])):
            self.assertTrue(self.ide.log("sensor", value))
            self.assertEqual(self.pending.get_nowait()["value"], 1.5)
        for value in (np.array([1, 2]), np.bool_(True)):
            self.assertFalse(self.ide.log("sensor", value))
            self.assertIsNone(self.pending.get_nowait()["value"])

    def test_explicit_none_and_inferred_name(self):
        self.assertFalse(self.ide.log("explicit", None))
        self.assertEqual(self.pending.get_nowait()["name"], "explicit")
        amount = 5.25
        self.assertTrue(self.ide.log(amount))
        self.assertEqual(self.pending.get_nowait()["name"], "amount")

    def test_strict_mode_and_disabled_telemetry(self):
        with mock.patch.dict(os.environ, {"PIVOT_TELEMETRY_STRICT": "1"}):
            with self.assertRaises(ValueError):
                self.ide.log("x", float("nan"))
            self.assertTrue(self.pending.empty())
            with mock.patch.object(self.ide, "_enabled", False):
                self.assertFalse(self.ide.log("x", None))
        self.assertEqual(self.ide.stats()["invalid"], 1)

    def test_terminal_graph_displays_invalid_values(self):
        import contextlib
        import io
        import telem
        data = {"samples": [{"name": "x", "value": v} for v in (1.0, None, 3.0)]}
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            telem.graph(data, ["x"])
            telem.graph({"samples": [{"name": "x", "value": None}]}, ["x"])
        self.assertIn("?", output.getvalue())
        self.assertIn("no finite samples", output.getvalue())
        self.assertEqual(telem.format_value(None), "invalid")

    def test_sender_counts_accepted_samples_and_warns_once_per_rejected_name(self):
        import queue
        accepted = {"name": "known"}
        rejected = {"name": "extra"}
        another = {"name": "another"}
        pending = mock.Mock()
        pending.get.side_effect = [accepted, rejected, rejected, queue.Empty,
                                   accepted, rejected, another, queue.Empty, StopIteration]
        replies = [{"count": 1, "rejected": ["extra"]},
                   {"count": 1, "rejected": ["extra", "another"]}]
        with mock.patch.object(self.ide, "_pending", pending), \
             mock.patch.object(self.ide, "_sent", 0), \
             mock.patch.object(self.ide, "_rejected_warned", set(), create=True), \
             mock.patch.object(self.ide, "_rejected_overflow", False, create=True), \
             mock.patch.object(self.ide, "request", side_effect=replies):
            with self.assertRaises(StopIteration):
                self.ide._sender()
            self.assertEqual(self.ide._sent, 2)
            self.assertEqual(self.ide._dropped, 4)
        self.assertEqual(pending.task_done.call_count, 6)
        self.assertEqual(self.stderr.getvalue().count("extra"), 1)
        self.assertEqual(self.stderr.getvalue().count("another"), 1)
        self.assertIn("128", self.stderr.getvalue())

    def test_rejection_warning_history_is_bounded(self):
        self.ide._warn_rejected([f"extra/{i}" for i in range(256)])
        self.ide._warn_rejected(["extra/0", "new"])
        self.assertEqual(len(self.ide._rejected_warned), 128)
        self.assertEqual(self.stderr.getvalue().count("further rejected names suppressed"), 1)
        self.assertEqual(self.stderr.getvalue().count("'extra/0'"), 1)
