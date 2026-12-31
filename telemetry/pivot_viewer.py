"""Stream the caller's own MuJoCo model and data to Pivot off the control thread."""
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
import urllib.parse
from threading import Condition, RLock, Thread

sys.path.insert(0, os.environ["PIVOT_SIMULATOR_DIR"])
from run import metadata, sample
import mujoco as mj
import numpy as np
import ide_telem


MAX_CHANNELS = 48


def channels(model):
    def components(prefix, array, start, count, unit=""):
        for i in range(count):
            name = prefix if count == 1 else f"{prefix}[{i}]"
            yield name, array, start + i, unit

    for i in range(model.njnt):
        name = model.joint(i).name or f"joint{i}"
        q = int(model.jnt_qposadr[i])
        v = int(model.jnt_dofadr[i])
        nq = int(model.jnt_qposadr[i + 1]) if i + 1 < model.njnt else model.nq
        nv = int(model.jnt_dofadr[i + 1]) if i + 1 < model.njnt else model.nv
        kind = model.jnt_type[i]
        unit = "rad" if kind == mj.mjtJoint.mjJNT_HINGE else "m" if kind == mj.mjtJoint.mjJNT_SLIDE else ""
        yield from components(f"MuJoCo/joint/{name}/position", "qpos", q, nq - q, unit)
        yield from components(f"MuJoCo/joint/{name}/velocity", "qvel", v, nv - v, f"{unit}/s" if unit else "")
    for i in range(model.nu):
        name = model.actuator(i).name or f"actuator{i}"
        yield f"MuJoCo/actuator/{name}/control", "ctrl", i, ""
        yield f"MuJoCo/actuator/{name}/force", "actuator_force", i, ""
    for i in range(model.nsensor):
        name = model.sensor(i).name or f"sensor{i}"
        yield from components(f"MuJoCo/sensor/{name}", "sensordata",
                              int(model.sensor_adr[i]), int(model.sensor_dim[i]))


class PivotViewer:
    def __init__(self, model, data, model_path, run=None, period=.025):
        self.model, self.data = model, data
        self.base = os.environ["PIVOT_TELEMETRY_URL"].rstrip("/")
        self.token = os.environ["PIVOT_TELEMETRY_TOKEN"]
        self.folder = os.environ.get("PIVOT_TELEMETRY_FOLDER", ".")
        self.model_path = model_path
        self.run, self.period = run, period
        self.id = None
        self.running = True
        self.paused = False
        self.reset_requested = False
        self.last = 0.0
        self.cam, self.opt, self.pert = mj.MjvCamera(), mj.MjvOption(), mj.MjvPerturb()
        mj.mjv_defaultCamera(self.cam)
        mj.mjv_defaultOption(self.opt)
        self._lock = RLock()
        self._ready = Condition()
        self._pending = None
        self._closing = False
        self._epoch = 0
        self._sampled_time = float(data.time)
        self._posed = None
        self._scalar_joints = [
            i for i in range(model.njnt)
            if model.jnt_type[i] in (mj.mjtJoint.mjJNT_HINGE, mj.mjtJoint.mjJNT_SLIDE)
        ]
        self._channels = list(channels(model))[:MAX_CHANNELS] if run and ide_telem.stats()["enabled"] else []
        script = sys.argv[0]
        self._registration = {"folder": self.folder, "pid": os.getpid(),
            "model": os.path.basename(self.model_path),
            "script": os.path.basename(script) if os.path.isfile(script) else None,
            "capture": self.capture()}
        if run:
            self._registration["run"] = run
        self._worker = Thread(target=self._send, name="pivot-viewer", daemon=True)
        self._worker.start()

    def request(self, route, payload):
        addr = urllib.parse.urlsplit(self.base)
        if addr.scheme != "http" or addr.hostname != "127.0.0.1" or addr.username or addr.password or addr.path:
            raise ValueError("Run the MuJoCo viewer in a Pivot project terminal.")
        req = urllib.request.Request(self.base + "/api/" + route,
            data=json.dumps(payload, allow_nan=False).encode(), method="POST",
            headers={"Content-Type": "application/json", "X-Pivot-Token": self.token})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=.35) as res:
            return json.load(res)

    def _pose_data(self):
        # MuJoCo leaves every pose at zero until the script calls mj_forward or mj_step.
        # Compute it on a copy then, because the script may depend on its own values.
        if self.data.xquat[1:].any() or self.data.site_xmat.any():
            self._posed = None
            return self.data
        if self._posed is None:
            self._posed = mj.MjData(self.model)
        state = np.empty(mj.mj_stateSize(self.model, mj.mjtState.mjSTATE_INTEGRATION))
        mj.mj_getState(self.model, self.data, state, mj.mjtState.mjSTATE_INTEGRATION)
        mj.mj_setState(self.model, self._posed, state, mj.mjtState.mjSTATE_INTEGRATION)
        mj.mj_forward(self.model, self._posed)
        return self._posed

    def _frame(self):
        frame = sample(self.model, self._pose_data())
        frame["q"] = [frame["q"][self.model.jnt_qposadr[i]] for i in self._scalar_joints]
        frame["v"] = [frame["v"][self.model.jnt_dofadr[i]] for i in self._scalar_joints]
        return frame

    def capture(self):
        meta = metadata(self.model, os.path.basename(self.model_path), mj)
        meta["joints"] = [meta["joints"][i] for i in self._scalar_joints]
        return {**meta, "frames": [self._frame()]}

    def __enter__(self):
        return self

    def lock(self):
        return self._lock

    def _publish(self):
        # Only the caller samples physics. The sender never needs the viewer lock.
        with self._lock:
            epoch = self._epoch
            frame = self._frame()
            self._sampled_time = float(self.data.time)
            samples = [(name, float(getattr(self.data, array)[i]), unit)
                       for name, array, i, unit in self._channels]
        with self._ready:
            if epoch == self._epoch:
                self._pending = (epoch, frame, samples)
                self._ready.notify()

    def sync(self, state_only=False):
        now = time.monotonic()
        if self.running and now - self.last >= self.period:
            self.last = now
            self._publish()

    def _send(self):
        delay, disconnected = .1, False
        try:
            while True:
                with self._ready:
                    self._ready.wait_for(lambda: self._pending is not None or self._closing, timeout=.2)
                    packet, self._pending = self._pending, None
                    if self._closing and packet is None and self.id is not None:
                        break
                try:
                    if self.id is None:
                        self.id = self.request("sim/external", self._registration)["id"]
                    # On recovery, check control first even if the pending frame is invalid.
                    # A malformed pose must not prevent an explicit Stop from reaching us.
                    sent_packet = packet is not None and not disconnected
                    if sent_packet:
                        epoch, frame, samples = packet
                        control = self.request("sim/external/frame", {"id": self.id, "epoch": epoch, "frame": frame})
                    else:
                        control = self.request("sim/external/heartbeat", {"id": self.id, "epoch": self._epoch})
                    self.paused = control["paused"]
                    with self._ready:
                        if control["epoch"] != self._epoch:
                            self._epoch = control["epoch"]
                            self.reset_requested = True
                            self._pending = None
                        elif not sent_packet and packet is not None and self._pending is None:
                            self._pending = packet
                    if control["stop"]:
                        self.running = False
                        break
                    if disconnected:
                        print("Pivot viewer reconnected.", file=sys.stderr)
                    disconnected, delay = False, .1
                    if sent_packet and not self.paused and epoch == self._epoch and frame["t"] >= 0:
                        for name, value, unit in samples:
                            if math.isfinite(value) and all(ord(char) >= 32 for char in name[:96]):
                                ide_telem.log(name[:96], value, unit=unit, timestamp=frame["t"])
                except (OSError, ValueError, KeyError) as error:
                    if self.id is None and isinstance(error, urllib.error.HTTPError) and error.code == 409:
                        # Don't wait for the view: taking it later would end what the user is watching.
                        print("Pivot is showing another simulation; script continues without a view.", file=sys.stderr)
                        break
                    if not disconnected:
                        print("Pivot viewer disconnected; script continues.", file=sys.stderr)
                    disconnected = True
                    with self._ready:
                        if self._closing:
                            break
                        # Keep only the newest frame, even while waiting to retry.
                        if self._pending is None and packet is not None:
                            self._pending = packet
                        self._ready.wait_for(lambda: self._closing, timeout=delay)
                    delay = min(.4, delay * 2)
        finally:
            if self.id is not None:
                try:
                    self.request("sim/external/close", {"id": self.id})
                except (OSError, ValueError):
                    pass

    def is_running(self):
        return self.running

    def __exit__(self, *_):
        self.close()

    def close(self):
        if self._closing:
            return
        if self.running and float(self.data.time) != self._sampled_time:
            self._publish()
        self.running = False
        with self._ready:
            self._closing = True
            self._ready.notify()
        self._worker.join(timeout=1.5)


def launch_passive(model, data, model_path):
    return PivotViewer(model, data, model_path)
