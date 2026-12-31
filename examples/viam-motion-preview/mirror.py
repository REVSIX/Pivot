"""Experimental read-only Viam arm mirror. Run inside Pivot via Run file."""
import asyncio
import json
import math
import os
import re
import time
import xml.etree.ElementTree as ET
from getpass import getpass

MAX_MODEL_BYTES = 256 * 1024
MAX_FRAMES = 64
MAX_JOINTS = 16
PERIOD = 0.2
NAME = re.compile(r"[A-Za-z0-9_.-]{1,64}\Z")


def vector(obj, default=(0, 0, 0)):
    if obj is None:
        obj = {}
    if not isinstance(obj, dict):
        raise ValueError("Expected vector object")
    result = tuple(float(obj.get(k, default[i])) for i, k in enumerate("xyz"))
    if not all(math.isfinite(v) for v in result):
        raise ValueError("Nonfinite vector")
    return result


def unit(v):
    length = math.hypot(*v)
    if not length or not math.isfinite(length):
        raise ValueError("Invalid axis")
    return tuple(x / length for x in v)


def qmul(a, b):
    w, x, y, z = a
    v, i, j, k = b
    return (w*v-x*i-y*j-z*k, w*i+x*v+y*k-z*j,
            w*j-x*k+y*v+z*i, w*k+x*j-y*i+z*v)


def axis_quat(axis, theta):
    s = math.sin(theta / 2)
    return (math.cos(theta / 2), *(x*s for x in axis))


def orientation(obj):
    if not obj:
        return (1, 0, 0, 0)
    # Viam orientation vectors encode the direction of the local Z axis
    # and a roll about it, not an axis-angle rotation.
    if obj.get("type") not in ("ov_degrees", "ov_radians"):
        raise ValueError("Unsupported link orientation")
    value = obj.get("value", {})
    x, y, z = unit(vector(value, (0, 0, 1)))
    theta = float(value.get("th", 0))
    if not math.isfinite(theta):
        raise ValueError("Invalid orientation")
    if obj["type"] == "ov_degrees":
        theta = math.radians(theta)
    longitude = math.atan2(y, x)
    latitude = math.atan2(math.hypot(x, y), z)
    if 1 - abs(z) <= 0.0001:
        theta += -longitude if z > 0 else longitude
    return qmul(qmul(axis_quat((0, 0, 1), longitude),
                     axis_quat((0, 1, 0), latitude)),
                axis_quat((0, 0, 1), theta))


def fmt(values):
    return " ".join(format(v, ".15g") for v in values)


def build_mjcf(raw):
    """Build a bounded serial-chain model from Viam SVA JSON in memory.

    Geometry is deliberately schematic; only the kinematic link transforms
    and revolute axes are derived from the robot model. Never loads assets.
    """
    if len(raw) > MAX_MODEL_BYTES:
        raise ValueError("Kinematic model too large")
    source = json.loads(raw)
    links, joints = source.get("links"), source.get("joints")
    if not isinstance(links, list) or not isinstance(joints, list):
        raise ValueError("Only Viam serial SVA JSON models are supported")
    if not 1 <= len(joints) <= MAX_JOINTS or len(links) + len(joints) > MAX_FRAMES:
        raise ValueError("Kinematic frame limit")
    children, names = {}, set()
    for kind, entries in (("link", links), ("joint", joints)):
        for item in entries:
            name, parent = item.get("id"), item.get("parent")
            if not isinstance(name, str) or not NAME.fullmatch(name) or name == "world":
                raise ValueError("Invalid frame name")
            if not isinstance(parent, str) or not NAME.fullmatch(parent):
                raise ValueError("Invalid parent")
            if name in names or parent in children:
                raise ValueError("Only one serial chain is supported")
            names.add(name)
            children[parent] = (kind, item)
    root = ET.Element("mujoco", model="viam_kinematic_mirror")
    ET.SubElement(root, "compiler", angle="radian")
    ET.SubElement(root, "option", gravity="0 0 0")
    world = ET.SubElement(root, "worldbody")
    ET.SubElement(world, "geom", name="base_visual", type="cylinder",
                  size="0.065 0.025", pos="0 0 0.025", rgba=".28 .34 .4 1",
                  contype="0", conaffinity="0")
    parent_body = world
    current = "world"
    seen, order = set(), []
    while current in children:
        kind, item = children[current]
        name = item["id"]
        if name in seen:
            raise ValueError("Kinematic cycle")
        seen.add(name)
        if kind == "joint":
            if item.get("type") != "revolute":
                raise ValueError("Only revolute joints supported")
            if item.get("translation") or item.get("orientation"):
                raise ValueError("Unsupported joint transform")
            axis = unit(vector(item.get("axis")))
            body = ET.SubElement(parent_body, "body", name="frame_" + name)
            ET.SubElement(body, "joint", name=name, type="hinge", axis=fmt(axis), limited="false")
            ET.SubElement(body, "geom", type="sphere", size=".032", mass=".05",
                          rgba=".25 .64 .72 1", contype="0", conaffinity="0")
            order.append(name)
        else:
            offset = tuple(v / 1000 for v in vector(item.get("translation")))
            length = math.hypot(*offset)
            if length > 2:
                raise ValueError("Link offset exceeds preview limit")
            if length > 1e-6:
                ET.SubElement(parent_body, "geom", type="capsule", size=".022",
                              fromto=fmt((0, 0, 0, *offset)), rgba=".75 .78 .82 1",
                              contype="0", conaffinity="0")
            body = ET.SubElement(parent_body, "body", name="frame_" + name,
                                 pos=fmt(offset), quat=fmt(orientation(item.get("orientation"))))
        parent_body = body
        current = name
    if seen != names or len(order) != len(joints):
        raise ValueError("Disconnected kinematic model")
    ET.SubElement(parent_body, "site", name="tool_point", type="sphere", size=".018",
                  rgba="1 .65 .15 1")
    return ET.tostring(root, encoding="unicode"), tuple(order)


def apply_sample(mj, model, data, order, values, elapsed):
    """A complete fresh vector updates the pose atomically. No mj_step or controls."""
    values = tuple(float(v) for v in values)
    if len(values) != len(order) or not all(math.isfinite(v) for v in values):
        raise ValueError("Invalid reported joint vector")
    if not math.isfinite(elapsed) or elapsed < data.time:
        raise ValueError("Invalid sample time")
    addresses = [int(model.joint(n).qposadr[0]) for n in order]
    for index, angle in zip(addresses, values):
        data.qpos[index] = math.radians(angle)
    data.time = elapsed
    mj.mj_forward(model, data)


async def main():
    # This checkpoint is intentionally simulation-only. Never use real hardware.
    if input("Confirm simulated arm (SIMULATED): ") != "SIMULATED":
        print("Aborted.")
        return
    host = input("Simulated machine address: ").strip()
    name = input("Arm component [arm-1]: ").strip() or "arm-1"
    if not host or not NAME.fullmatch(name):
        raise ValueError("Invalid machine or arm")
    import mujoco as mj
    import mujoco.viewer
    from viam.robot.client import RobotClient
    from viam.components.arm import Arm

    key_id = os.environ.get("VIAM_API_KEY_ID") or getpass("API key ID: ")
    key = os.environ.get("VIAM_API_KEY") or getpass("API key: ")
    options = RobotClient.Options.with_api_key(api_key_id=key_id, api_key=key)
    robot = await RobotClient.at_address(host, options)
    try:
        arm = Arm.from_robot(robot, name)
        raw = (await arm.get_kinematics(timeout=5))[1]
        xml, order = build_mjcf(raw)
        model = mj.MjModel.from_xml_string(xml)
        data = mj.MjData(model)
        # Use first measured pose before opening viewer. Start with arm stationary.
        values = (await arm.get_joint_positions(timeout=2)).values
        apply_sample(mj, model, data, order, values, 0)
        expected = await arm.get_end_position(timeout=2)
        actual = data.site("tool_point").xpos * 1000
        difference = math.dist(actual, (expected.x, expected.y, expected.z))
        if not math.isfinite(difference) or difference > 2:
            raise ValueError("Kinematic mismatch; keep the arm stationary at startup")
        print(f"SIMULATED | READ-ONLY | {len(order)} joints | startup FK error {difference:.3f} mm")
        print("Schematic geometry. No physics or movement commands. Close/Stop to end mirror.")
        start = time.monotonic()
        with mujoco.viewer.launch_passive(model, data) as viewer:
            while viewer.is_running():
                try:
                    sample = await asyncio.wait_for(arm.get_joint_positions(timeout=1.5), timeout=2)
                    apply_sample(mj, model, data, order, sample.values, time.monotonic() - start)
                except (Exception, asyncio.TimeoutError):
                    print("STALE / read failed. Ending mirror; last frame is historical.")
                    return
                viewer.sync()
                await asyncio.sleep(PERIOD)
    finally:
        await robot.close()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except Exception as exc:
        # Do not expose RPC details, headers, credentials or raw model contents.
        print(f"Mirror failed: {type(exc).__name__}. Check simulated connection/model.")
        raise SystemExit(1)
