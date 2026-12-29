# Viam SDK Windows feasibility trial (#63)

**Not a shipped integration. No movement commands, no real machines.** A separate
entry point starts the real Pivot workbench on loopback with an empty temporary
workspace. The parent supervises a separate Node SDK process (private IPC); the
worker reads only
`getJointPositions` for a user-confirmed simulated arm. It does not change Debug
or the normal app startup, credential storage or APIs.

## 1. Set up on Windows

Use a test machine with the simulated SO101 module on Linux/WSL (or a simulated
xArm 6). Do not connect any real actuators. In Viam's CONNECT tab, obtain the host,
key ID and API key for **that simulated machine only**. Use a minimally scoped
test key; revoke it after the test. Never paste it into a shell command, file,
chat, screenshot, issue or report. The interactive prompt hides all input and
does not assign credentials to environment variables or files. Simulation status
is an operator assertion, not automatically verified.

From the trial branch root with Node 24:

```powershell
npm ci
npm run build
npm test
node --test tests/viam-trial.test.mjs tests/viam-diagnostics.test.mjs tests/viam-supervisor.test.mjs
npm install --prefix scripts/viam-trial --ignore-scripts --no-audit --no-fund
npm ls --prefix scripts/viam-trial --all
node scripts/viam-trial/run.mjs --probe
```

The probe imports the actual native binding and creates a local WebRTC offer;
it never contacts a robot. Expect `sdk-loaded` and `native-offer-created`.
Keep the locally generated trial package-lock.json for the MSI; report the
resolved versions and share the credential-free lockfile for review. A lock
could not be generated in the offline development sandbox. Do not add these
dependencies to the normal Pivot lockfile. If the probe fails, report the
failure; do not silently switch versions or enable build scripts.

## 2. Source trial

In a normal interactive PowerShell terminal (not piped or redirected):

```powershell
node scripts/viam-trial/run.mjs
```

Confirm SIMULATED at the hidden prompt, then supply the simulated machine host,
arm component name, key ID and secret. The machine must be online. Joint values
are reported in SDK order and units (degrees for rotational joints, mm for
translational joints). No fixed joint count. Age is measured since the last
successful reception, not the age of the underlying sensor measurement.

- Let it run for 30 minutes without interruption: approximately 3,600 successful
  samples at 2 Hz. Record start/end/peak RSS, heap and minute memory records.
- In a separate 3-minute run (`node scripts/viam-trial/run.mjs --seconds 180`),
  wait for fresh samples, disconnect networking for 60 seconds, then restore it.
  Note the UTC instant of restoration (e.g. `[DateTime]::UtcNow.ToString('o')`).
  Expect stale samples, a `worker-retired` event for a stuck RPC, a subsequent
  `worker-ready` and a `recovered` event with timestamp. The workbench parent
  must stay running; do not restart or re-enter credentials.
  Measure restoration to first fresh sample, not the full offline gap.
- Keep a second **read-only** client connected to the same simulated machine.
  Verify its session remains usable before/during/after the trial.
- The parent watchdog retires only the SDK child rather than allowing
  overlapping hung calls. It waits for confirmed exit before retrying. A fresh
  connection receives the same credentials only over private IPC (in memory).
  Raw worker stdout/stderr is discarded. The parent preserves elapsed time,
  last sample age and summary across restarts. Worker RSS first/last/peak is
  reported separately from parent RSS; worker starts/restarts are counted.
  A successful exit alone does not establish the 2 Hz, recovery or memory criteria.

Output is structured, numeric/fixed-label data; SDK console messages and errors
are deliberately suppressed. Do not share native diagnostic output if it contains
credentials. Ctrl+C ends a trial; report interrupted runs separately.

## 3. Installed runtime trial

Build baseline and trial MSIs in separate directories; this trial MSI is not for
public release and has the same application version as the baseline. **Use a
disposable Windows VM or separate test installation**, not your stable install.

```powershell
.\packaging\build.ps1 -OutputDirectory "$PWD\dist-baseline" -UseExistingFrontend
.\packaging\build.ps1 -OutputDirectory "$PWD\dist-viam-trial" -UseExistingFrontend -ViamTrial
Get-ChildItem dist-baseline,dist-viam-trial -Filter *.msi | Select-Object Name,Length
```

The flag restores the isolated dependency lock in the staged payload and runs
the native probe using the packaged Node executable. Install the trial MSI in
the disposable environment. Then:

```powershell
$install = Join-Path $env:LOCALAPPDATA 'Programs\Pivot'
& "$install\node.exe" "$install\app\scripts\viam-trial\run.mjs" --probe
& "$install\node.exe" "$install\app\scripts\viam-trial\run.mjs"
```

Repeat the 30-minute source trial and reconnect run. Do not install the trial
on top of the normal Pivot installation.

## Result template (post on #63; no credentials or machine address)

- Source/installed OS, Node version and resolved package versions:
- Source and installed sample count, elapsed time, failed reads, joint count:
- Start/end/peak RSS, minute trend, heap:
- UTC restored / first fresh, recovery time:
- Stale age and second read-only client behavior:
- Baseline/trial MSI byte sizes and difference:
- Resolved dependency and native/transitive license review:
- Unhandled error, watchdog or cleanup failure:
- GO / NO-GO (no unhandled errors, steady memory, 2 Hz and recovery within 15 s;
  any missing test means pending, not GO).

## Design decision (2026-12-25)

The original in-process Node trial on Windows (Node 24.18.0, SDK 0.81.1) read
3,487 six-joint samples from a simulated xArm 6 over 30 minutes, with zero
failures, a 1.341 s maximum gap and steady RSS (101,044,224 B start,
78,589,952 B end, 104,374,272 B peak). On Wi-Fi loss, an RPC ignored both its
timeout and abort signal; the 3 s trial watchdog exited the process. Restarting
with Wi-Fi restored read all six joints immediately. This was an intentional
watchdog exit, not a proven native crash.

**Decision: supervise the Node SDK in a dedicated process**, approved by the
maintainer. Local IPC adds serialization and another Node runtime, but the
network and robot communication dominate the read latency at 2 Hz. The
incremental overhead is not benchmarked yet. Isolation prevents a stalled SDK
from terminating Pivot's service; one outstanding read and one worker are
allowed, and the supervisor retires a stuck worker before creating another.
The service owns freshness, telemetry history and reconnection state; viewing
remains read-only. This supersedes the proposed immediate Python-helper
fallback for this trial, not the recovery or MSI acceptance criteria.

The direct in-process path failed the outage test. The isolated worker remains
pending until it passes recovery within 15 seconds, installed-runtime endurance,
memory and second-client independence. If it fails, revisit the Python helper
on a supported platform; native Windows Python WebRTC is unsupported. Update
#65/#66 design after the GO/NO-GO result, not before.
