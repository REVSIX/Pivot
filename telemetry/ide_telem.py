"""Opt-in numerical telemetry client for Pivot. No dependencies beyond Python."""
import atexit
import json
import math
import os
import queue
import sys
import threading
import time
import urllib.parse
import urllib.request

_url = os.getenv("PIVOT_TELEMETRY_URL", "")
_token = os.getenv("PIVOT_TELEMETRY_TOKEN", "")
_folder = os.getenv("PIVOT_TELEMETRY_FOLDER", ".")
_enabled = bool(_url and _token) and os.getenv("PIVOT_TELEMETRY_OFF") != "1"
_origin = time.monotonic()
_pending = queue.Queue(4096)
_lock = threading.Lock()
_thread = None
_dropped = 0
_sent = 0
_invalid = 0
_warned = set()
_rejected_warned = set()
_rejected_overflow = False
_MISSING = object()

def request(method, suffix="", payload=None):
    addr = urllib.parse.urlsplit(_url)
    if addr.scheme != "http" or addr.hostname != "127.0.0.1" or addr.username or addr.password or addr.path not in ("","/"):
        raise ValueError("Run telem in a Pivot project terminal.")
    req = urllib.request.Request(_url.rstrip("/") + "/api/telemetry" + suffix, method=method,
            headers={"Content-Type":"application/json","X-Pivot-Token":_token},
            data=None if payload is None else json.dumps(payload, allow_nan=False).encode())
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=2) as response:
        return json.load(response)

def _sender():
    global _dropped, _sent
    while True:
        items = [_pending.get()]
        end = time.monotonic()+0.035
        while len(items)<128:
            try: items.append(_pending.get(timeout=max(0,end-time.monotonic())))
            except queue.Empty: break
        try:
            result = request("POST", payload={"folder":_folder,"samples":items})
            count = result.get("count") if isinstance(result, dict) else None
            if type(count) is not int or not 0 <= count <= len(items):
                raise ValueError("Invalid telemetry acknowledgement.")
            _sent += count
            _dropped += len(items) - count
            rejected = result.get("rejected", [])
            if isinstance(rejected, list):
                _warn_rejected(rejected)
        except (OSError, ValueError):
            _dropped += len(items)
        finally:
            for _ in items: _pending.task_done()

def _warn_rejected(names):
    global _rejected_overflow
    for name in names:
        if not _label(name, 96, True) or name in _rejected_warned:
            continue
        if len(_rejected_warned) >= 128:
            if _rejected_overflow:
                continue
            _rejected_overflow = True
            message = "Pivot telemetry: 128 signal limit reached; further rejected names suppressed."
        else:
            _rejected_warned.add(name)
            message = f"Pivot telemetry: 128 signal limit reached; rejected {name!r}."
        try:
            print(message, file=sys.stderr)
        except Exception:
            pass

def _number(value):
    # NumPy is optional; single-element arrays and scalars can be unboxed.
    if type(value).__module__.split(".")[0] == "numpy":
        if value.size != 1:
            raise ValueError("Expected one numerical value.")
        value = value.item()
    if isinstance(value, (bool, str, bytes, bytearray)):
        raise ValueError("Expected a numerical value.")
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("Expected a finite value.")
    return result

def _label(value, limit, required=False):
    return (isinstance(value, str) and len(value) <= limit
            and (not required or bool(value.strip()))
            and not any(ord(c) < 32 for c in value))

def _bad_sample(name, reason):
    global _invalid
    with _lock:
        _invalid += 1
        # Bound warning memory, even for dynamically generated signal names.
        key = name if _label(name, 96, True) else None
        if len(_warned) >= 4096 and key not in _warned:
            key = None
        if key not in _warned:
            _warned.add(key)
            try:
                print(f"Pivot telemetry: invalid sample for {key or 'unknown signal'} ({reason}).",
                      file=sys.stderr)
            except Exception:
                pass
    if os.getenv("PIVOT_TELEMETRY_STRICT") == "1":
        raise ValueError(reason)

def log(name_or_value, value=_MISSING, *, name=None, unit="", timestamp=None):
    """Queue a sample without interrupting the controller; invalid values become gaps."""
    global _thread, _dropped
    if not _enabled: return False
    if value is _MISSING:
        value = name_or_value
        if name is None:
            candidates = [k for k,v in sys._getframe(1).f_locals.items() if v is value and not k.startswith("_")]
            name = candidates[0] if len(candidates)==1 else "value"
    else:
        name = name_or_value
    try:
        if not _label(name, 96, True) or not _label(unit, 24):
            raise ValueError("Invalid metadata.")
        t = time.monotonic() - _origin if timestamp is None else _number(timestamp)
        if t < 0:
            raise ValueError("Invalid timestamp.")
    except Exception:
        _bad_sample(name, "invalid metadata or timestamp")
        return False
    valid = True
    try:
        val = _number(value)
    except Exception:
        _bad_sample(name, "expected a finite numerical value")
        val = None
        valid = False
    try:
        if _thread is None:
            with _lock:
                if _thread is None:
                    thread = threading.Thread(target=_sender,name="pivot-telemetry",daemon=True)
                    thread.start()
                    _thread = thread
        _pending.put_nowait({"name":name,"value":val,"t":t,"unit":unit})
    except Exception:
        _dropped += 1
        return False
    return valid

def flush(timeout=2.5):
    """Wait for queued samples outside the control loop. Returns False on timeout."""
    until = time.monotonic() + timeout
    while _pending.unfinished_tasks:
        if time.monotonic()>=until: return False
        time.sleep(.005)
    return True

def stats():
    return {"enabled":_enabled,"sent":_sent,"dropped":_dropped,"invalid":_invalid,"pending":_pending.unfinished_tasks}

atexit.register(flush)
