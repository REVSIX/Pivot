# Roadmap

**Updated December 28, 2026.** This covers the releases after 0.5.0. Dates are targets. Issues with open questions are labelled [`awaiting feedback`](https://github.com/REVSIX/Pivot/labels/awaiting%20feedback) until the maintainer answers them. For what works today, see [feature status](reference/feature-status.md).

## At a glance

| Release | You will be able to | Target |
| --- | --- | --- |
| [0.5.1 Protect your work](#051-protect-your-work) | Trust Pivot with unsaved files, long runs, and your data | With 0.6.0, and patches after it |
| [0.6.0 Live Viam robots](#060-live-viam-robots) | Connect to a Viam robot and plot its joints | December 28 |
| [0.6.1 Shared runs and robot installation](#061-shared-runs-and-robot-installation) | Keep runs apart, and install your code on a Viam robot | January 3 |
| [0.7.0 FRC in simulation](#070-frc-in-simulation) | Simulate a WPILib project with live AdvantageScope | January 9 |
| [0.7.1 Viam in 3D](#071-viam-in-3d) | See the arm move in 3D, and run a script against it | January 14 |
| [0.8.0 Tests and comparison](#080-tests-and-comparison) | Test a controller, compare runs, and let an agent simulate | After 0.7.1 |
| [0.9.0 A dependable editor](#090-a-dependable-editor) | Finish a project without Vim, and hear about updates | |
| [0.10.0 Match a real robot](#0100-match-a-real-robot) | Fit a simulation to a real SO101 or xArm6 | |
| [0.11.0 Build worlds](#0110-build-worlds) | Build scenes and import CAD | |
| [0.12.0 Remote robots and ROS 2](#0120-remote-robots-and-ros-2) | Work on a Linux robot from Windows | |
| [1.0.0 Ready to rely on](#100-ready-to-rely-on) | Update safely and keep every file readable | |

Dates assume that at least two people or agents work at the same time, and that the early trials pass. Later releases have no date, because their size depends on trials that haven't run.

## What to do first

1. **Ship 0.6.0** with read-only Viam data and a small registry.
2. **Format the code once** ([code formatting #43](https://github.com/REVSIX/Pivot/issues/43)), right after the release and before the next large change.
3. **Then run two tracks at the same time:**
   - **Shared services:** [Separate runs #47](https://github.com/REVSIX/Pivot/issues/47), then [run service #48](https://github.com/REVSIX/Pivot/issues/48), with the rest of the [integration registry #50](https://github.com/REVSIX/Pivot/issues/50) beside them, by about January 3. FRC needs all three.
   - **Robot installation:** [Stop trial #70](https://github.com/REVSIX/Pivot/issues/70), which needs a person beside the arm, then [Viam installation #100](https://github.com/REVSIX/Pivot/issues/100). It joins the first track at the end, because the confirmation comes from [run service #48](https://github.com/REVSIX/Pivot/issues/48).
4. **Before January 1,** run the AdvantageScope and robot simulation trial on Windows ([FRC trial #55](https://github.com/REVSIX/Pivot/issues/55)), and open up project files ([project file rules #49](https://github.com/REVSIX/Pivot/issues/49)).
5. **January 1 to 9, the FRC sprint.** The day-by-day plan is in [FRC #46](https://github.com/REVSIX/Pivot/issues/46).
6. **Fix the remaining bugs alongside,** [Unsaved LazyVim check #25](https://github.com/REVSIX/Pivot/issues/25) and [limited client access #27](https://github.com/REVSIX/Pivot/issues/27) first.

If the FRC sprint is at risk, postpone [syntax colors #61](https://github.com/REVSIX/Pivot/issues/61), then [NetworkTables #58](https://github.com/REVSIX/Pivot/issues/58), and pause Viam work. The season's start can't move.

## Dependencies

```mermaid
flowchart LR
  B["Bug fixes"] --> F1["Separate runs"] --> F2["Run service"]
  F5["Integration registry"] --> V["Live Viam data"] --> I["Viam installation"]
  F2 --> I
  F2 --> R["FRC"]
  F5 --> R
  B3["Limited access"] --> K["Saved keys"]
  B3 --> A2
  F2 --> M["Larger models<br/>and meshes"]
  F1 --> T2["Saved runs"] --> T3["Tests and comparison"]
  F5 --> PL["Plugin system"]
  F5 --> A2["Agent access"] --> A3["Approvals"]
  T3 --> C["Calibration<br/>SO101 and xArm6"]
  A3 --> C
  M --> C
  M --> W["World builder"]
  B1["Unsaved work check"] --> E["Dependable editor"] --> P["1.0"]
  U["Settings and data<br/>outside the app"] --> P
  F5 --> N["Remote and ROS 2"]
```

**Critical path to January 9:** [Separate runs #47](https://github.com/REVSIX/Pivot/issues/47) → [run service #48](https://github.com/REVSIX/Pivot/issues/48) → [robot commands #57](https://github.com/REVSIX/Pivot/issues/57) → [AdvantageScope view #59](https://github.com/REVSIX/Pivot/issues/59). A day lost here moves FRC.

**Independent work:** bug fixes, the visual editor, updates, documentation, plots ([plots #79](https://github.com/REVSIX/Pivot/issues/79)), ROS 2 bags ([ROS 2 recordings #107](https://github.com/REVSIX/Pivot/issues/107), once runs are saved), and the bench trial for the arm ([arm bench trial #94](https://github.com/REVSIX/Pivot/issues/94)).

## Why this order

The order follows the maintainer's priorities, with these choices:

- **Viam comes first, and FRC follows on January 9,** when its season starts. Both use the same services.
- **Viam ships in three steps:** live data, then installing code on the robot, then saved keys and the 3D view. Installing changes the robot's setup and may start motion, so it needs a working connection, logs, and a tested Stop first.
- **The editor release comes before calibration.** FRC brings students who don't know Vim. Calibration also has to wait for trials on a real arm.
- **Limited agent access comes early, in 0.8.0.** Agents can read results and run simulations. They can't change devices or move hardware until approvals exist, in 0.10.0.

A first-party registry comes before the integrations, not after them. Wiring WPILib and Viam by hand would be faster for one of them, but would put rules in the interface that agents would then need again. A [configurable plugin system](#080-tests-and-comparison) for any other service follows once the registry has merged.

---

## 0.5.1 Protect your work

[Milestone](https://github.com/REVSIX/Pivot/milestone/1) · target December 30

**0.6.0 now ships first.** Fixes that are already on `main` ship with it. The rest of this milestone follows as patches.

**Theme and why it matters.** An audit found faults that lose edits, stop programs, or show wrong data. New integrations would build on them.

**User-facing outcomes**
- Pivot asks before it discards LazyVim edits.
- Long programs and viewer scripts survive a busy window.
- Telemetry never stops a controller, and exports open correctly in AdvantageScope.
- The user guide works offline.

**Architectural dependencies.** None.

**MVP scope.** All 16 fixes in the milestone, tests on Linux and in a browser ([Linux tests #41](https://github.com/REVSIX/Pivot/issues/41), [browser tests #42](https://github.com/REVSIX/Pivot/issues/42)), one formatting pass ([code formatting #43](https://github.com/REVSIX/Pivot/issues/43)), and startup without network requests ([offline themes #44](https://github.com/REVSIX/Pivot/issues/44)). Must ship: [unsaved LazyVim check #25](https://github.com/REVSIX/Pivot/issues/25), [terminal flow control #26](https://github.com/REVSIX/Pivot/issues/26), [limited client access #27](https://github.com/REVSIX/Pivot/issues/27), [safe telemetry logging #29](https://github.com/REVSIX/Pivot/issues/29), [viewer contact #30](https://github.com/REVSIX/Pivot/issues/30). The rest can move to a later patch.

**Deferred.** New features, and splitting large client files.

**Exit criteria**
- Every must-ship fix has a test that fails without it.
- All suites pass on Windows and Linux on the release commit.
- No code change is still open that conflicts with the formatting commit.

**Example project.** `examples/pendulum/`, with its three teaching mistakes corrected ([example controller #39](https://github.com/REVSIX/Pivot/issues/39)).

**Testing.** Add the Linux job and four browser tests. Upgrade from 0.5.0 with a changed project and settings.

**Documentation.** Remove each fixed known issue from troubleshooting and feature status.

**Risks and open questions.** Limited access ([limited client access #27](https://github.com/REVSIX/Pivot/issues/27)) touches startup, reload, and every client. Give it to someone who can test the installed Windows app.

## 0.6.0 Live Viam robots

[Milestone](https://github.com/REVSIX/Pivot/milestone/2) · target December 28 · tracking issue [Viam #62](https://github.com/REVSIX/Pivot/issues/62)

**This is the proposed scope for tonight.** It is smaller than the first plan, so that the release can ship on time.

**Theme and why it matters.** This is Pivot's first live view of a robot. It also adds the registry that every later integration uses.

**User-facing outcomes**
- Paste a key, choose a robot, and see its joints and logs in Debug.
- See whether the robot is real or simulated, and how old the data is.
- Get the bug fixes merged since 0.5.0.

**Architectural dependencies.** None beyond the fixes on `main`. The registry accepts read-only operations until [run service #48](https://github.com/REVSIX/Pivot/issues/48) exists.

**MVP scope.** [Viam setup #65](https://github.com/REVSIX/Pivot/issues/65), [live Viam signals #66](https://github.com/REVSIX/Pivot/issues/66), and the first part of the [integration registry #50](https://github.com/REVSIX/Pivot/issues/50): list, status, and read-only operations, with Viam as the only entry. The user pastes the key each time, and Pivot keeps it in memory.

**Deferred to [0.6.1](#061-shared-runs-and-robot-installation).** [Separate runs #47](https://github.com/REVSIX/Pivot/issues/47), [run service #48](https://github.com/REVSIX/Pivot/issues/48), the rest of the registry (project detection, setup checks, and `pivot.json`), stopping the robot, and installing code on it.

**Deferred to [0.7.1](#071-viam-in-3d).** The robot's pose in 3D, camera images, running scripts, and saved keys, which wait for [limited client access #27](https://github.com/REVSIX/Pivot/issues/27).

**Deferred further.** Motion planning screens and video. **Viam has no way to simply copy a script to a robot,** and no documented way to embed its 3D view, so Pivot draws the arm itself.

**Exit criteria**
- A new user reaches a connected simulated SO101 in under five minutes.
- A lost network shows stale data within 2 seconds and recovers without user action.
- The key is never written to disk, and never appears in a response, log, or export.
- Viewing sends no movement command.
- A crash in the Viam worker doesn't stop Pivot.

**Example project.** `examples/viam-so101/`, with Viam's public SO101 module and its simulated arm.

**Testing.** A fake robot that delays, fails, and reconnects. A manual run on a simulated arm.

**Documentation.** A guide for Viam.

**Risks and open questions**
- The [Viam SDK trial #63](https://github.com/REVSIX/Pivot/issues/63) read a simulated xArm6 for 30 minutes on Windows without a failure. A network loss crashed the direct version, so the SDK runs in a separate worker process. Timing of the recovery, the installed app, and a real robot are still to be checked.
- Runs aren't separate yet, so live robot data can't be saved or compared.

## 0.6.1 Shared runs and robot installation

[Milestone](https://github.com/REVSIX/Pivot/milestone/11) · target January 3 · tracking issues [shared runs and integrations #45](https://github.com/REVSIX/Pivot/issues/45) and [Viam #62](https://github.com/REVSIX/Pivot/issues/62)

**Theme and why it matters.** Separate runs and one run service are what FRC, tests, and agents build on. Installing code completes the "Deploy" step for Viam: code that keeps running after Pivot closes.

**User-facing outcomes**
- Running a script twice gives two runs, not one tangled line.
- Two simulations can run at the same time.
- Stop a connected Viam robot from Pivot.
- See the exact change to the robot's configuration, confirm once, and install a Viam module.
- Watch whether it is healthy, and restore the earlier configuration.

**Architectural dependencies.** [Viam setup #65](https://github.com/REVSIX/Pivot/issues/65), [live Viam signals #66](https://github.com/REVSIX/Pivot/issues/66), and the first part of the registry from 0.6.0.

**MVP scope.** [Separate runs #47](https://github.com/REVSIX/Pivot/issues/47), [run service #48](https://github.com/REVSIX/Pivot/issues/48), and the rest of the [integration registry #50](https://github.com/REVSIX/Pivot/issues/50) must ship by January 3. [Stop trial #70](https://github.com/REVSIX/Pivot/issues/70) and [Viam installation #100](https://github.com/REVSIX/Pivot/issues/100) ship with them if they are ready.

**Deferred.** Several robots at once, scheduled updates, and proposals from agents ([approvals #95](https://github.com/REVSIX/Pivot/issues/95)).

**Exit criteria**
- An integration that crashes affects only itself, checked by one contract test for all of them.
- An SDK copy from Pivot 0.5.0 still works, and a device request without confirmation is refused by the service.
- Installing and restoring leaves a test machine's configuration identical to the start.
- A change by someone else in between isn't overwritten.
- A lost connection shows as unknown, and nothing retries.
- Installing on a real arm is available only for arms on which Stop passed 20 of 20 tries.

**Example project.** `examples/viam-so101/`, as a small Viam module.

**Testing.** A fake Viam command line and API for every step, a simulated machine, and a person beside the arm for the Stop trial.

**Documentation.** Runs in the telemetry guide, an architecture page on adding an integration, and installing, restoring, and safety in the Viam guide.

**Risks and open questions**
- It isn't clear that Stop interrupts a real SO101, and the xArm6 hasn't been tried. If the trial fails, installation stays limited to simulated robots.
- Viam's own rollback is manual, so the restore is Pivot's to get right.
- **December 31 is too early for installation,** because it needs [run service #48](https://github.com/REVSIX/Pivot/issues/48) and a trial on a real arm. If it isn't ready by January 3, release the shared runs without it. It then becomes the first item in 0.7.1, so that FRC keeps its date.

## 0.7.0 FRC in simulation

[Milestone](https://github.com/REVSIX/Pivot/milestone/3) · target January 9 · tracking issue [FRC #46](https://github.com/REVSIX/Pivot/issues/46)

**Theme and why it matters.** The 2027 season starts on January 9 with a new robot controller and new build tools. Many teams will probably begin in simulation, which suits Pivot.

**User-facing outcomes**
- Pivot recognizes a WPILib project and names what is missing.
- **Simulate** starts the robot program and shows AdvantageScope in the Simulation tab.
- Chosen NetworkTables signals plot in Debug.

**Architectural dependencies.** [Separate runs #47](https://github.com/REVSIX/Pivot/issues/47), [run service #48](https://github.com/REVSIX/Pivot/issues/48), and [integration registry #50](https://github.com/REVSIX/Pivot/issues/50) from 0.6.1. [Project file rules #49](https://github.com/REVSIX/Pivot/issues/49), [integration manager #52](https://github.com/REVSIX/Pivot/issues/52), and [embedded viewers #53](https://github.com/REVSIX/Pivot/issues/53) are part of this release.

**MVP scope.** Java projects for 2027, and 2026 for build, test, and simulation. [WPILib detection #56](https://github.com/REVSIX/Pivot/issues/56), [robot commands #57](https://github.com/REVSIX/Pivot/issues/57), [NetworkTables #58](https://github.com/REVSIX/Pivot/issues/58), [AdvantageScope view #59](https://github.com/REVSIX/Pivot/issues/59), [robot deployment #60](https://github.com/REVSIX/Pivot/issues/60), and syntax colors in the visual editor ([syntax colors #61](https://github.com/REVSIX/Pivot/issues/61)).

**Deferred.** Python and C++ robot projects, log file import, and 2026 deployment.

**Exit criteria**
- On a clean Windows computer with WPILib installed, a new user goes from opening `examples/frc-timed/` to a moving value in AdvantageScope in under five minutes.
- After 20 starts and stops, no robot process remains.

**Example project.** `examples/frc-timed/`.

**Testing.** Sample projects for both seasons, a test NetworkTables server, and one real Gradle build each week.

**Documentation.** A new guide for FRC.

**Risks and open questions**
- WPILib 2027 was still in beta when checked on December 23. AdvantageScope's 2027 version was a beta that is set to expire at the start of the season. Check both again before release, and plan a quick update.
- AdvantageScope Lite worked in Pivot on Linux only. [FRC trial #55](https://github.com/REVSIX/Pivot/issues/55) decides whether it works in the Windows app. If not, open it in the browser.
- **The window is January 1 to 9.** It fits if [separate runs #47](https://github.com/REVSIX/Pivot/issues/47), [run service #48](https://github.com/REVSIX/Pivot/issues/48), and [integration registry #50](https://github.com/REVSIX/Pivot/issues/50) are merged by about January 3.
- Is a SystemCore controller available for a deployment test? If not, deployment ships marked as not tested on a robot.

## 0.7.1 Viam in 3D

[Milestone](https://github.com/REVSIX/Pivot/milestone/10) · target January 14 · tracking issues [Viam #62](https://github.com/REVSIX/Pivot/issues/62) and [world building #101](https://github.com/REVSIX/Pivot/issues/101)

**Theme and why it matters.** The first Viam release shows numbers. This one shows the arm, and lets the user run code against it. It is separate so that it doesn't hold back FRC.

**User-facing outcomes**
- See the arm's reported pose in 3D, marked as real or simulated, with its age.
- Open published robot models with meshes, such as the SO101.
- Run a Viam script from this computer, with a visible Stop button.
- See camera images from the robot.
- Save a Viam key in the system keychain.

**Architectural dependencies.** [Viam setup #65](https://github.com/REVSIX/Pivot/issues/65) and [live Viam signals #66](https://github.com/REVSIX/Pivot/issues/66) from 0.6.0, [Stop trial #70](https://github.com/REVSIX/Pivot/issues/70) from 0.6.1, and [embedded viewers #53](https://github.com/REVSIX/Pivot/issues/53) from 0.7.0. Saved keys need [limited client access #27](https://github.com/REVSIX/Pivot/issues/27).

**MVP scope.** [Larger models #71](https://github.com/REVSIX/Pivot/issues/71), [meshes #72](https://github.com/REVSIX/Pivot/issues/72), and [Viam 3D pose #67](https://github.com/REVSIX/Pivot/issues/67). Then [keychain #64](https://github.com/REVSIX/Pivot/issues/64), [Viam scripts #69](https://github.com/REVSIX/Pivot/issues/69), and [Viam cameras #68](https://github.com/REVSIX/Pivot/issues/68).

**Deferred.** Editing scenes.

**Exit criteria**
- The drawn pose of a simulated SO101 is within 2 mm of the position that Viam reports.
- A lost connection greys the arm within 2 seconds.
- Scripts run on a real arm only if Stop passed its trial in 0.6.1.

**Example project.** `examples/viam-so101/`, with a script.

**Testing.** Stored poses for the arm, and models that must be refused.

**Documentation.** Scripts and the 3D view in the Viam guide, and the new model limits.

**Risks and open questions**
- three.js as a dependency is still an open decision.
- Drawing about 348,000 triangles may be too slow on a school laptop. [Meshes #72](https://github.com/REVSIX/Pivot/issues/72) measures it first.

## 0.8.0 Tests and comparison

[Milestone](https://github.com/REVSIX/Pivot/milestone/4) · tracking issues [tests and comparison #73](https://github.com/REVSIX/Pivot/issues/73) and [agents #74](https://github.com/REVSIX/Pivot/issues/74)

**Theme and why it matters.** Most student teams tune by eye. A readable test file gives them, and their coding agents, a fair answer to "is it better now?"

**User-facing outcomes**
- Runs are saved, survive a crash, and go to a folder that you choose. The default is `.pivot/runs/`.
- Create a settling test in a form, and see where and why it failed.
- Compare two runs with an overlay, a residual, and numbers.
- Claude Code or Codex can run a simulation and read the result.
- Add your own service as a plugin, with its own settings form.

**Architectural dependencies.** [Separate runs #47](https://github.com/REVSIX/Pivot/issues/47), [run service #48](https://github.com/REVSIX/Pivot/issues/48), and [integration registry #50](https://github.com/REVSIX/Pivot/issues/50). Agent access also needs [limited client access #27](https://github.com/REVSIX/Pivot/issues/27).

**MVP scope.** [Saved runs #75](https://github.com/REVSIX/Pivot/issues/75), [test runner #76](https://github.com/REVSIX/Pivot/issues/76), [test screen #77](https://github.com/REVSIX/Pivot/issues/77), [run comparison #78](https://github.com/REVSIX/Pivot/issues/78), [plots #79](https://github.com/REVSIX/Pivot/issues/79), [custom workers #80](https://github.com/REVSIX/Pivot/issues/80), and [agent access #81](https://github.com/REVSIX/Pivot/issues/81). The [plugin system #127](https://github.com/REVSIX/Pivot/issues/127) builds on the registry and can be done independently, after [PlatformIO move #51](https://github.com/REVSIX/Pivot/issues/51) has tested the contract. [Run code cleanup #54](https://github.com/REVSIX/Pivot/issues/54) can go anywhere.

**Deferred.** Controllers in C++ ([C++ controllers #99](https://github.com/REVSIX/Pivot/issues/99)), tests in Gazebo, a built-in chat, a plugin marketplace, and any agent action on hardware.

**Exit criteria**
- The pendulum suite gives the same pass or fail for each case on Windows and Linux, and the same recorded states twice on one computer.
- The interface, command line, CI, and agent report the same numbers.
- Killing Pivot during a run loses about one second at most.
- Two people who have never written a test make one without opening the file.
- Someone outside the project builds a working plugin from the template in under an hour.

**Example project.** `examples/pendulum/pendulum.sil.toml`. **Its present controller fails 13 of 14 cases, on purpose.** Fixing it is the tutorial.

**Testing.** Signals with known answers for every check, kill tests for recordings, and refusal tests for agents.

**Documentation.** Guides for testing, comparing, agents, and plugins. References for the test file, agent tools, and plugin manifest.

**Risks and open questions**
- Repeatable results on Windows aren't proven. The first step of [test runner #76](https://github.com/REVSIX/Pivot/issues/76) checks this.
- Removing lag or offset can make a poor match look excellent. The raw error always comes first.

## 0.9.0 A dependable editor

[Milestone](https://github.com/REVSIX/Pivot/milestone/5) · tracking issues [visual editor #82](https://github.com/REVSIX/Pivot/issues/82) and [updates #83](https://github.com/REVSIX/Pivot/issues/83)

**Theme and why it matters.** Most students don't know Vim, and the visual editor can still lose a draft. Users also have to discover each new version by themselves.

**User-facing outcomes**
- Unsaved drafts come back after a crash.
- Tabs, undo for each file, project search, and a view for conflicts.
- Errors and completion for Python and C++.
- Settings survive, and Pivot says when an update exists.

**Architectural dependencies.** [Unsaved LazyVim check #25](https://github.com/REVSIX/Pivot/issues/25), [limited client access #27](https://github.com/REVSIX/Pivot/issues/27), and [project file rules #49](https://github.com/REVSIX/Pivot/issues/49). It doesn't depend on tests or Viam, so a separate person can start early.

**MVP scope.** [Draft protection #84](https://github.com/REVSIX/Pivot/issues/84), [tabs and conflicts #85](https://github.com/REVSIX/Pivot/issues/85), [lasting settings #88](https://github.com/REVSIX/Pivot/issues/88), [data outside the app #89](https://github.com/REVSIX/Pivot/issues/89), and [update notice #90](https://github.com/REVSIX/Pivot/issues/90). Then [project search #86](https://github.com/REVSIX/Pivot/issues/86), [language help #87](https://github.com/REVSIX/Pivot/issues/87), [pinned dependencies #91](https://github.com/REVSIX/Pivot/issues/91), and [faster Explorer #92](https://github.com/REVSIX/Pivot/issues/92).

**Deferred.** Changing the default editor ([default editor #114](https://github.com/REVSIX/Pivot/issues/114)), one-click updates ([one-click update #117](https://github.com/REVSIX/Pivot/issues/117)), and both editors changing one file at the same time.

**Exit criteria**
- 500 automated crashes lose at most the last second of typing.
- A user finishes the first-controller tutorial without LazyVim.
- An upgrade from 0.8.0 keeps settings, drafts, swap files, and Python packages.

**Example project.** `examples/pendulum/` for Python and a PlatformIO project for C++.

**Testing.** Crash tests, outside edits, line endings, a fake language server, and an extended upgrade test.

**Documentation.** The editor guide, storage locations, and network use.

**Risks and open questions.** Language servers need restart handling that CodeMirror's client doesn't provide. If C++ fails its trial, ship Python alone.

## 0.10.0 Match a real robot

[Milestone](https://github.com/REVSIX/Pivot/milestone/6) · tracking issue [calibration #93](https://github.com/REVSIX/Pivot/issues/93)

**Theme and why it matters.** This connects the two halves of Pivot: record a real arm, repeat the motion in simulation, and say honestly how well they agree.

**User-facing outcomes**
- Record a rehearsed motion on an SO101 or an xArm6, with one check before each run.
- Get proposed model values, tested on motions that the fit never saw.
- Approve single actions that an agent proposes.
- Test a controller on a real microcontroller against a simulated pendulum.

**Architectural dependencies.** [Saved runs #75](https://github.com/REVSIX/Pivot/issues/75), [run comparison #78](https://github.com/REVSIX/Pivot/issues/78), [larger models #71](https://github.com/REVSIX/Pivot/issues/71), and [agent access #81](https://github.com/REVSIX/Pivot/issues/81).

**MVP scope.** [Arm bench trial #94](https://github.com/REVSIX/Pivot/issues/94), [approvals #95](https://github.com/REVSIX/Pivot/issues/95), [supervised recording #96](https://github.com/REVSIX/Pivot/issues/96), and [fitting and validation #97](https://github.com/REVSIX/Pivot/issues/97), for one joint at a time. The xArm6 follows with [xArm6 trial #128](https://github.com/REVSIX/Pivot/issues/128) and [xArm6 recording #129](https://github.com/REVSIX/Pivot/issues/129).

**Independent in this release.** [Microcontroller test #98](https://github.com/REVSIX/Pivot/issues/98), [C++ controllers #99](https://github.com/REVSIX/Pivot/issues/99), and [xArm6 trial #128](https://github.com/REVSIX/Pivot/issues/128).

**Deferred.** The gripper, contact, several joints together, learned models, Bayesian optimization, and writing anything to the arm.

**Exit criteria**
- Every abort rule passes on a simulated arm before anyone uses a real one.
- No run starts without its check, and only the listed motions run. An abort, a Stop, or a changed payload needs a new check.
- The fit beats a simple delay-and-offset model on unseen motions, or the report says that it didn't.

**Example project.** An SO101 shoulder lift, from the [experiment specification](design/contracts/so101-experiment.md).

**Testing.** A simulated arm with hidden values in CI, a fault for every abort rule, and supervised bench sessions.

**Documentation.** A calibration guide that starts with bench safety.

**Risks and open questions**
- **Every calibration result so far comes from a simulated arm.** Friction, backlash, and flexing on a real one may limit the gain. "Delay and offset are enough" is an acceptable result.
- What does the arm do when USB is unplugged? [arm bench trial #94](https://github.com/REVSIX/Pivot/issues/94) finds out at a safe pose.
- What does the xArm6 do when its network is lost? UFACTORY's pages that we read don't say. [XArm6 trial #128](https://github.com/REVSIX/Pivot/issues/128) finds out.
- Which servo variant and supply voltage does the SO101 have, and which firmware does the xArm6 have?

## 0.11.0 Build worlds

[Milestone](https://github.com/REVSIX/Pivot/milestone/7) · tracking issue [world building #101](https://github.com/REVSIX/Pivot/issues/101)

**Theme and why it matters.** Users need a table, a cube, and their own parts around the robot, without learning XML first.

**User-facing outcomes**
- Place, move, and resize objects, then run the scene.
- Import STL and OBJ files with the right units and an honest collision shape.
- Import an Onshape assembly and see which joints and masses are missing.

**Architectural dependencies.** [Larger models #71](https://github.com/REVSIX/Pivot/issues/71) and [meshes #72](https://github.com/REVSIX/Pivot/issues/72). Onshape also needs [keychain #64](https://github.com/REVSIX/Pivot/issues/64) and [integration manager #52](https://github.com/REVSIX/Pivot/issues/52).

**MVP scope.** [Scene edits #102](https://github.com/REVSIX/Pivot/issues/102), [world builder #103](https://github.com/REVSIX/Pivot/issues/103), and [mesh import #104](https://github.com/REVSIX/Pivot/issues/104). [Onshape import #105](https://github.com/REVSIX/Pivot/issues/105) follows if its trial passes.

**Deferred.** A Pivot scene format, making joints by hand, automatic splitting of shapes, GLB, OpenUSD, and following CAD changes.

**Exit criteria**
- A new user builds a scene with a table and a cube in under three minutes.
- Moving one box changes one line in Git, and comments stay.
- The scene runs the same in MuJoCo's own viewer.

**Example project.** `examples/so101-table/`: the arm, a table, and a cube.

**Testing.** Hundreds of random edits and their reverse, meshes with known faults, and recorded Onshape answers.

**Documentation.** A guide to worlds, a short tutorial, and an Onshape guide.

**Risks and open questions.** Onshape allows 2,500 API calls per user each year on Free and Standard plans. The quality of its robot export is unknown until the trial.

## 0.12.0 Remote robots and ROS 2

[Milestone](https://github.com/REVSIX/Pivot/milestone/8) · tracking issue [remote and ROS 2 #106](https://github.com/REVSIX/Pivot/issues/106)

**Theme and why it matters.** ROS 2 and Gazebo run best on Linux, and Pivot's app runs on Windows. One secure connection makes both possible.

**User-facing outcomes**
- Open ROS 2 recordings without installing ROS.
- Edit, run, and view on a Linux computer or WSL.
- Start Gazebo and plot its signals.
- Drive a simulated arm with every safety rule active.

**Architectural dependencies.** [Integration registry #50](https://github.com/REVSIX/Pivot/issues/50) and [limited client access #27](https://github.com/REVSIX/Pivot/issues/27) for remote work, [saved runs #75](https://github.com/REVSIX/Pivot/issues/75) for recordings, [meshes #72](https://github.com/REVSIX/Pivot/issues/72) for the arm view, and [supervised recording #96](https://github.com/REVSIX/Pivot/issues/96) for a real arm.

**MVP scope.** [ROS 2 recordings #107](https://github.com/REVSIX/Pivot/issues/107) and [remote over SSH #108](https://github.com/REVSIX/Pivot/issues/108). Then [live ROS 2 #109](https://github.com/REVSIX/Pivot/issues/109), [Gazebo #110](https://github.com/REVSIX/Pivot/issues/110), and [simulated teleoperation #111](https://github.com/REVSIX/Pivot/issues/111).

**Deferred.** Teleoperation over the internet, publishing to ROS topics, and copying rviz. [Real arm jogging #112](https://github.com/REVSIX/Pivot/issues/112), which moves a real arm, needs a separate approval after [simulated teleoperation #111](https://github.com/REVSIX/Pivot/issues/111) passes in full.

**Exit criteria**
- After a 60-second network loss, a remote program and its log are still there.
- No Pivot port on the remote computer is reachable from the network.
- The simulated arm holds within 250 ms after the page, service, tunnel, or network is killed, 50 times each.

**Example project.** A recorded joint-state bag, a small Gazebo world, and the SO101 scene.

**Testing.** An SSH server and ROS 2 Jazzy in containers, and an injected fault for each safety rule.

**Documentation.** Guides for remote work, ROS 2, and teleoperation.

**Risks and open questions.** This release is the least certain. Split it if remote work alone takes a full release.

## 1.0.0 Ready to rely on

[Milestone](https://github.com/REVSIX/Pivot/milestone/9) · tracking issue [1.0 criteria #113](https://github.com/REVSIX/Pivot/issues/113)

**Theme and why it matters.** Version 1.0 is a promise that saved files keep working and updates don't lose data.

**User-facing outcomes**
- Update in one click, and go back if the new version fails.
- Install a signed app.
- Recover from a stopped service without losing the window or drafts.

**Architectural dependencies.** [Draft protection #84](https://github.com/REVSIX/Pivot/issues/84), [saved runs #75](https://github.com/REVSIX/Pivot/issues/75), [lasting settings #88](https://github.com/REVSIX/Pivot/issues/88), [data outside the app #89](https://github.com/REVSIX/Pivot/issues/89), and [update notice #90](https://github.com/REVSIX/Pivot/issues/90).

**MVP scope.** [Interrupted upgrade trial #115](https://github.com/REVSIX/Pivot/issues/115), [signed releases #116](https://github.com/REVSIX/Pivot/issues/116), [one-click update #117](https://github.com/REVSIX/Pivot/issues/117), [service recovery #118](https://github.com/REVSIX/Pivot/issues/118), and the decision about the default editor ([default editor #114](https://github.com/REVSIX/Pivot/issues/114)).

**Deferred.** A plugin marketplace, and equal depth in every integration. An integration may stay **Experimental**.

**Exit criteria.** The full list is in [1.0 criteria #113](https://github.com/REVSIX/Pivot/issues/113). Most important: Pivot opens files from every release since 0.8.0, one-click updates have worked for two releases, and someone outside the project has reviewed security.

**Example projects.** All of the above, opened in every supported version.

**Testing.** Interrupted upgrades at every step, damaged files, performance limits in CI, and five new users with the first tutorial.

**Documentation.** A compatibility promise, supported platforms, and a check of every guide.

**Risks and open questions.** Whether an interrupted installer can always recover is unknown until [interrupted upgrade trial #115](https://github.com/REVSIX/Pivot/issues/115). Signing needs an account that only the maintainer can open.

---

## Decisions

### Answered on December 28

| Decision | Answer | Where |
| --- | --- | --- |
| Format all code now? | Yes | [code formatting #43](https://github.com/REVSIX/Pivot/issues/43) |
| Start with a small first-party registry? | Yes, with a configurable plugin system for any service after it | [shared runs and integrations #45](https://github.com/REVSIX/Pivot/issues/45), [plugin system #127](https://github.com/REVSIX/Pivot/issues/127) |
| Support FRC 2027 fully, and 2026 for build, test, and simulation only? | Yes | [FRC #46](https://github.com/REVSIX/Pivot/issues/46) |
| Ship AdvantageScope Lite with a one-line fix? | Yes | [FRC #46](https://github.com/REVSIX/Pivot/issues/46) |
| Leave robot installation out of the first Viam release? | Yes, and build it right after, in 0.6.1 | [Viam #62](https://github.com/REVSIX/Pivot/issues/62) |
| Use Viam's own SDK and its WebRTC connection? | Yes | [Viam #62](https://github.com/REVSIX/Pivot/issues/62) |
| Raise model limits for projects that the user trusts? | Yes | [larger models #71](https://github.com/REVSIX/Pivot/issues/71) |
| Use TOML for test files? | Yes | [tests and comparison #73](https://github.com/REVSIX/Pivot/issues/73) |
| Save recordings in `.pivot/runs/`? | Yes, as the default. The folder can be changed. | [saved runs #75](https://github.com/REVSIX/Pivot/issues/75) |
| Ask before hardware moves? | One check before each run, and none between its motions | [calibration #93](https://github.com/REVSIX/Pivot/issues/93) |
| Which arms first? | The SO101 and the xArm6, one joint at a time | [calibration #93](https://github.com/REVSIX/Pivot/issues/93) |
| Check for updates once a day by default? | Yes, with an off switch | [updates #83](https://github.com/REVSIX/Pivot/issues/83) |

### Still open

| Decision | Recommended | Where |
| --- | --- | --- |
| Accept three.js for the 3D view? | Yes, if its speed trial passes | [meshes #72](https://github.com/REVSIX/Pivot/issues/72) |

Smaller questions are in the issues they affect.

## How issues are organized

- **Milestones** are releases. **Tracking** issues give the order and rules for a group.
- **`awaiting feedback`** means proposed. Don't start until the label is removed. Issues without it are ready once their blockers are done.
- **`spike`** issues are short trials with a go or no-go result. Post the result before building on it.
- **`hardware`** needs a real device. **`safety`** can change a device or move something.

Contracts, prototypes, and mockups are in [design proposals](design/README.md).
