# Simulation, replay, SIL, HIL, and real hardware

These terms describe how much of your robot is real when you test it. Moving from the top of this table to the bottom, tests become more realistic, slower, and more expensive to get wrong.

| Method | Control code | Robot | Tells you | In Pivot |
| --- | --- | --- | --- | --- |
| **Model run** | None, or constant commands | Simulated | Is the model built correctly? | Yes: **Run sim** |
| **Controller-driven simulation** | Yours, in a script that also steps the physics | Simulated | Does the control idea work? | Yes: **Run file** |
| **Telemetry replay** | Not running | A recording | What happened in that run? | Partly: the current session only |
| **Software-in-the-loop (SIL)** | The real program, on your computer | Simulated | Does the code we'll ship behave correctly? | No built-in support |
| **Hardware-in-the-loop (HIL)** | The real program, on the real controller board | Simulated, in real time | Does it still work with real timing and wiring? | No |
| **Real hardware** | The real program, on the real board | Real | Does the robot work? | Partly: upload firmware and plot serial readings |

## How they differ

```mermaid
flowchart LR
    subgraph A[Model run]
        direction LR
        A1[Constant commands] --> A2[Simulated robot]
    end
    subgraph B[Controller-driven]
        direction LR
        B1[Your Python controller] <--> B2[Simulated robot]
    end
    subgraph C[SIL]
        direction LR
        C1[Production code on your computer] <--> C2[Simulated robot]
    end
    subgraph D[HIL]
        direction LR
        D1[Production code on the real board] <--> D2[Simulated robot in real time]
    end
    subgraph E[Real hardware]
        direction LR
        E1[Production code on the real board] <--> E2[Real robot]
    end
    A ~~~ B ~~~ C ~~~ D ~~~ E
```

**A model run has no feedback.** Nothing reacts to what the robot does. An arm that falls over in a model run isn't a broken controller, because there's no controller.

**Controller-driven simulation closes the loop.** Your script reads the simulated state, decides what to do, and advances the physics. The [first controller tutorial](../tutorials/first-controller.md) is an example. The controller is often a quick Python version, not the code that will run on the robot.

**SIL tests the code you'll ship.** The difference from the previous step is what is being tested. If your robot runs C++ firmware, SIL means compiling that same C++ for your computer and connecting it to a simulator. SIL is usually automated, with a pass or fail result. You can write tests like this yourself and run them as a [project task](../guides/terminals-and-tasks.md#project-tasks), but Pivot has no test runner for them.

**HIL adds the real controller board.** The board runs its real firmware, while another machine pretends to be the robot by simulating its sensors and motors at real speed. This catches problems with timing, buses, and electrical interfaces that SIL can't.

> [!NOTE]
> Plotting a board's serial output in Pivot is hardware monitoring, not HIL. In HIL, a simulation answers the board's commands with simulated sensor readings.

**Replay runs nothing.** It shows recorded data again. It's good for understanding a run, but it can't tell you how a changed controller would have behaved.

## Why a good simulation still isn't the robot

A controller that works in simulation can fail on hardware because the model leaves things out: friction, gear backlash, motor limits, sensor noise, loose joints, and delay between measuring and acting. The tutorial's gravity compensation reaches zero error only because the simulated arm and the controller share the same numbers.

Two habits help:

- Change the masses and friction in your model by 10 to 20 percent and check that the controller still works.
- Log the same signals, in the same units, in simulation and on the robot, so you can compare them.

## Moving to hardware

Pivot has no safety features for physical robots, and **Stop** is not an emergency stop. It interrupts a program on your computer. A board that has already been programmed keeps running.

Before the first powered test, limit torque and speed in the firmware, support the robot so it can't fall, keep clear of it, and have a way to cut power by hand.
