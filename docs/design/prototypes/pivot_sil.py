"""Design spike: declarative SIL runner. Not production code."""
import argparse, fnmatch, hashlib, importlib, json, platform, sys, time, tomllib, zlib
from collections import deque
from pathlib import Path
from types import SimpleNamespace as NS
from xml.sax.saxutils import quoteattr
import mujoco as mj, numpy as np

def stream(seed, key):  # independent of the order in which faults are declared
    return np.random.Generator(np.random.PCG64(np.random.SeedSequence([seed, zlib.crc32(key.encode())])))

def run_case(suite, test, seed, base, control):
    m = mj.MjModel.from_xml_path(str(base / suite["environment"]["model"])); d = mj.MjData(m)
    cfg = {**suite["defaults"], **test}
    s = cfg["start"]
    if "keyframe" in s: mj.mj_resetDataKeyframe(m, d, m.key(s["keyframe"]).id)
    else: d.qpos[:] = s["qpos"]
    mj.mj_forward(m, d)
    dt = m.opt.timestep; div = round(1 / (suite["controller"]["rate_hz"] * dt))
    if div < 1 or abs(div * dt * suite["controller"]["rate_hz"] - 1) > 1e-9: raise ValueError("controller rate must divide the physics rate")
    joints = [m.joint(i).name for i in range(m.njnt)]; acts = [m.actuator(i).name for i in range(m.nu)]
    faults = cfg.get("faults", []); used = set()
    def matching(kind, sig):
        for i, f in enumerate(faults):
            if f["kind"] == kind and (fnmatch.fnmatchcase(sig, f["signal"]) or fnmatch.fnmatchcase(sig, f["signal"] + "/*")):
                used.add(i); yield i, f
    rng = {}; buf = {}
    def sense(sig, value):
        for i, f in matching("noise", sig):
            value += rng.setdefault((i, sig), stream(seed, f"{f['kind']}:{sig}")).normal(0, f["std"])
        for i, f in matching("delay", sig):
            q = buf.setdefault((i, sig), deque(maxlen=round(f["by_s"] / dt) + 1)); q.append(value); value = q[0]
        return value
    rows = []; u = dict.fromkeys(acts, 0.0); target = dict(cfg["target"]); n = round(cfg["duration_s"] / dt)
    hist = hashlib.sha256()
    for k in range(n + 1):
        t = k * dt
        st = cfg.get("step")
        if st and t >= st["at_s"] - 1e-12: target[st["signal"].split("/")[1]] = st["to"]
        obs = {j: NS(q=sense(f"joint/{j}/position", float(d.qpos[i])), v=sense(f"joint/{j}/velocity", float(d.qvel[i]))) for i, j in enumerate(joints)}
        if k % div == 0: u = control(obs, target, t)
        row = {"t": t}
        for i, j in enumerate(joints):
            row |= {f"joint/{j}/position": float(d.qpos[i]), f"joint/{j}/velocity": float(d.qvel[i]), f"sensor/{j}/position": obs[j].q,
                    f"target/{j}": target[j], f"error/{j}": target[j] - float(d.qpos[i])}
        for i, a in enumerate(acts):
            lo, hi = m.actuator_ctrlrange[i]; row |= {f"actuator/{a}/command": u[a], f"actuator/{a}/applied": float(np.clip(u[a], lo, hi))}
            d.ctrl[i] = u[a]
        rows.append(row)
        d.qfrc_applied[:] = 0
        ds = cfg.get("disturbance")
        if ds and ds["at_s"] - 1e-12 <= t < ds["at_s"] + ds["for_s"] - 1e-12: d.qfrc_applied[m.jnt_dofadr[m.joint(ds["joint"]).id]] = ds["torque_nm"]
        hist.update(d.qpos.tobytes() + d.qvel.tobytes())
        if k < n: mj.mj_step(m, d)
        if any(w.number for w in d.warning) or not np.isfinite(d.qpos).all(): raise RuntimeError(f"physics became unstable at {t:.3f} s")
    if len(used) != len(faults): raise ValueError("a requested fault matched no signal")
    cols = {key: np.array([r[key] for r in rows]) for key in rows[0]}
    lim = {f"actuator/{a}/command": m.actuator_ctrlrange[i] for i, a in enumerate(acts)}
    return cols, [evaluate(c, cols, lim, dt) for c in cfg["checks"]], hist.hexdigest()

def evaluate(c, cols, lim, dt):
    if c["signal"] not in cols: raise ValueError(f"no signal named {c['signal']}")
    t = cols["t"]; x = cols[c["signal"]]; a = c.get("after_s", 0.0); w = t >= a - 1e-12; tt, xx = t[w], x[w]; k = c["check"]
    if k == "settles":
        out = np.flatnonzero(np.abs(xx) > c["band"]); limit = c["within_s"]
        value = None if len(out) and out[-1] == len(xx) - 1 else (0.0 if not len(out) else float(tt[out[-1] + 1] - a))
        where = [float(tt[out[-1]]), float(tt[-1])] if len(out) else None; unit = "s"
    elif k == "stays_within": i = int(np.argmax(np.abs(xx))); value, limit, where, unit = float(abs(xx[i])), c["limit"], [float(tt[i])] * 2, ""
    elif k == "steady_state_error": q = tt >= tt[-1] - c["window_s"]; value, limit, where, unit = float(abs(xx[q].mean())), c["limit"], [float(tt[-1] - c["window_s"]), float(tt[-1])], ""
    elif k == "rms": value, limit, where, unit = float(np.sqrt(np.mean(xx**2))), c["limit"], [a, float(tt[-1])], ""
    elif k == "saturated_for":
        lo, hi = lim[c["signal"]]; q = (xx <= lo) | (xx >= hi); value, limit, unit = float(q.sum() * dt), c["limit_s"], "s"
        z = tt[q]; where = [float(z[0]), float(z[-1])] if len(z) else None
    else: raise ValueError(f"unknown check {k}")
    return {**c, "value": value, "limit_value": limit, "margin": None if value is None else limit - value, "passed": value is not None and value <= limit, "where_s": where, "unit": unit}

def main():
    p = argparse.ArgumentParser(); p.add_argument("suite", type=Path); p.add_argument("--out", type=Path, default=Path("out")); a = p.parse_args()
    raw = a.suite.read_bytes(); suite = tomllib.loads(raw.decode()); base = a.suite.resolve().parent; sys.path.insert(0, str(base))
    mod, fn = suite["controller"]["entry"].split(":"); control = getattr(importlib.import_module(mod.removesuffix(".py")), fn)
    a.out.mkdir(parents=True, exist_ok=True); cases = []
    for ti, test in enumerate(suite["test"]):
        for seed in test.get("seeds", suite["defaults"]["seeds"]):
            t0 = time.perf_counter()
            try:
                cols, checks, h = run_case(suite, test, seed, base, control); status = "passed" if all(c["passed"] for c in checks) else "failed"
                np.savez(a.out / f"{ti}-{seed}.npz", **cols); err = None
            except Exception as e: checks, h, status, err = [], None, "error", str(e)
            cases.append(dict(test=test["name"], seed=seed, status=status, error=err, checks=checks, state_sha256=h, wall_s=round(time.perf_counter() - t0, 3)))
    result = dict(schema="pivot.sil-result/1", suite=suite["name"], suite_sha256=hashlib.sha256(raw).hexdigest(),
        model_sha256=hashlib.sha256((base / suite["environment"]["model"]).read_bytes()).hexdigest(),
        engine=dict(mujoco=mj.__version__, numpy=np.__version__, python=platform.python_version(), platform=platform.system() + "-" + platform.machine()), cases=cases)
    (a.out / "result.json").write_text(json.dumps(result, indent=1))
    bad = [c for c in cases if c["status"] != "passed"]
    with open(a.out / "junit.xml", "w", encoding="utf-8") as f:
        f.write(f'<testsuites><testsuite name={quoteattr(suite["name"])} tests="{len(cases)}" failures="{sum(c["status"]=="failed" for c in cases)}" errors="{sum(c["status"]=="error" for c in cases)}">')
        for c in cases:
            f.write(f'<testcase name={quoteattr(c["test"]+" [seed "+str(c["seed"])+"]")} time="{c["wall_s"]}">')
            if c["status"] != "passed":
                msg = c["error"] or "; ".join(f'{x["check"]} on {x["signal"]}: {x["value"]} vs {x["limit_value"]}' for x in c["checks"] if not x["passed"])
                f.write(f'<{"failure" if c["status"]=="failed" else "error"} message={quoteattr(msg)}/>')
            f.write("</testcase>")
        f.write("</testsuite></testsuites>")
    for c in cases:
        print(f'{c["status"].upper():7}{c["test"]} [seed {c["seed"]}] {c["wall_s"]} s {c["error"] or ""}')
        for x in c["checks"]: print(f'        {"ok " if x["passed"] else "BAD"} {x["check"]:20}{x["signal"]:34} {x["value"]} (limit {x["limit_value"]} {x["unit"]}) at {x["where_s"]}')
    sys.exit(1 if bad else 0)
if __name__ == "__main__": main()
