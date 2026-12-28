# Testing and releases

## Test suites

| Command | Covers | In CI |
| --- | --- | --- |
| `npm run build` | Types for `client/`, `server/`, and TypeScript tests; the client bundle | Yes |
| `npm test` | API restrictions, file and Git operations, telemetry, serial parsing, viewer geometry, the desktop service protocol, Viam connections against a stand-in robot, and Viam's SDK against a local copy of its cloud calls | Yes |
| `npm run test:sim` | Model limits, reference capture, plain Python runs | Yes |
| `npm run test:mcap` | MCAP export and CSV conversion | Yes |
| `npm run test:native` | A real Neovim save, live MuJoCo sessions, an embedded viewer, the Python SDK and `telem` | Yes |
| `node --test tests/projects-native.test.mjs` | Two terminals and Neovim together, with unsaved buffers across file switches | No |
| `node packaging/smoke.mjs <Pivot.exe>` | The installed desktop, two windows, and restored settings | No, needs a Windows desktop |

CI runs on Windows only. The type check doesn't include `desktop/service.ts` or `.mjs` tests, and no automated test drives the UI. Exercise UI changes in a browser and describe what you did in the pull request.

### Known failure on Linux

"Run in Embedded Viewer" fails on Linux with MuJoCo 4.1.0. The viewer sends frames without joint values because `run_embedded.py` compares MuJoCo joint types in a way that returns `False` there. The same test passes in Windows CI.

### Set up the native tests

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r simulator/requirements.txt -r simulator/mcap-requirements.txt
npm run setup:editor
npm run doctor
```

On Windows, `desktop/setup-integrations.ps1` does the same setup. Add `-EditorOnly` or `-PythonOnly` for one part. Set `PIVOT_NVIM` or `PIVOT_PYTHON` to use an existing installation.

## Build the Windows app

You need Windows x64, Node.js 24.12 or newer, Git, PowerShell, .NET Framework 4.8, and the .NET 8 runtime.

```powershell
npm ci
.\packaging\build.ps1 -OutputDirectory "$PWD\dist-installer"
```

For a quick host build that uses your checkout:

```powershell
npm run build
.\packaging\build.ps1 -HostOnly -OutputDirectory "$env:TEMP\pivot-host"
& "$env:TEMP\pivot-host\Pivot.exe" --app "$PWD" --root "C:\robot-projects"
```

`build.ps1` downloads pinned copies of Node, WebView2, and WiX and checks their hashes. It copies tracked and unignored files from the runtime folders, installs production dependencies, and adds Neovim with the locked plugins. `manifest.mjs` then lists every file for the MSI. If you add a runtime folder, add it to `$runtimeDirs`. If you rename `docs/DESKTOP.md`, `docs/PROJECTS.md`, or `docs/LAZYVIM.md`, update the script, because it copies them by name.

The app installs for one user in `%LOCALAPPDATA%\Programs\Pivot`. Projects and window settings are in `%LOCALAPPDATA%\Pivot\user`. The Python environment and editor state are inside the install folder. Windows Installer leaves them in place because it only removes files that it installed.

To debug the desktop page, start the host with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9345`. That port gives full access to the session, so leave it off in normal use.

## Release

1. Set the version in `package.json`, `package-lock.json`, `desktop/Pivot.cs`, and `desktop/app.manifest`. Add notes in `docs/releases/`.
2. Run the **Windows release** workflow by hand to try the build.
3. Merge, then push a tag that matches the version, such as `v0.6.0`.
4. The workflow runs `npm test`, builds the MSI, installs the latest public version, and upgrades it. It checks that project files and settings remain and runs a MuJoCo step.
5. It creates a draft release with the MSI and checksum.
6. Run `node packaging/smoke.mjs <old Pivot.exe> <new Pivot.exe>` on a Windows desktop, then publish the draft.

The tag workflow doesn't run the simulation, MCAP, or native suites. Check that **Workbench checks** passed on the same commit before you publish.
