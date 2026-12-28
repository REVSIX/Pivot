# Integrations

An integration connects Pivot to a robotics tool. The registry in `server/integrations/index.ts` gives each one the same routes and the same shutdown. Viam is the only entry today. MuJoCo and PlatformIO predate it and are still wired by hand.

## Add one

1. Write a function that returns an `Integration`: a `summary()`, a `status()`, its `operations`, and `close()`.
2. Add it to the list in `createWorkbench`.
3. Test it in `tests/integrations.test.ts` through `createWorkbench`, with a stand-in for the outside program.

Rules:

- **`status()` never contains a secret.** Every open Pivot window can read it. Programs that Pivot starts can't: the integration routes need `workspace` access.
- **Check all input on the server.** `run` receives whatever the caller sent.
- **`close()` must end every process and connection.** It runs when Pivot shuts down.
- **Operations can only observe.** The confirmation before a firmware upload exists only in the interface, and that isn't enough here. Before adding an operation that changes a device or moves hardware, add a confirmation that the service checks.

## How the Viam connection works

```mermaid
flowchart LR
  page["Viam dialog and Debug<br/>client/src/viam.ts"] <-->|"HTTP, every 0.5 s"| adapter["viam.ts<br/>key, state, logs"]
  adapter --> connection["viam-connection.ts<br/>one worker, one request"]
  connection <-->|"private IPC"| worker["viam-worker.ts<br/>Viam SDK, WebRTC"]
  worker <--> robot["Robot and app.viam.com"]
  adapter -->|"readings"| telemetry["telemetry.ts"]
```

The SDK runs in its own process. In the Windows trial, a call to the robot ignored both its timeout and its abort signal when the network was lost. `viam-connection.ts` ends a worker that doesn't answer within three seconds and starts another, with a growing delay up to five seconds. A refused key stops the retries.

`viam-worker.ts` declares the few SDK calls it uses, all of them reads, so a movement call doesn't compile. It also turns off Viam sessions, because a session belongs to the client that moves the robot.

To try it without hardware, run `viam-server` with a `fake` arm on your own computer. `createWorkbench` accepts `viam.endpoints` and `viam.address` for a local server. They are options in code and not environment variables, so nothing can redirect a user's key.
