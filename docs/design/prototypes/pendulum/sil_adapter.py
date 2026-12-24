"""Expose the unmodified controller.py to the test runner."""
from controller import torque

def control(obs, target, t):
    return {
        "shoulder drive": torque(obs["shoulder"].q, obs["shoulder"].v, target["shoulder"]),
        "elbow drive": torque(obs["elbow"].q, obs["elbow"].v, target["elbow"]),
    }
