# Viam SDK Windows feasibility trial (#63)

**Not a shipped integration. No movement commands, no real machines.** A separate
entry point starts the real Pivot workbench on loopback with an empty temporary
workspace and loads the Viam SDK in the same Node process. It reads only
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
node --test tests/viam-trial.test.mjs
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
  Expect stale samples after two seconds and a recovered event with timestamp.
  Measure restoration to first fresh sample, not the full offline gap.
- Keep a second **read-only** client connected to the same simulated machine.
  Verify its session remains usable before/during/after the trial.
- A watchdog fails the process rather than allowing overlapping hung calls.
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

If no-go, investigate a separate Python helper on a supported platform (native
Windows Python WebRTC is not supported); revise #65/#66 before implementation.
