---
title: Gate sync task writes on the startup handshake
parent: 20261223T1236-settle-remote-only-task-waits
created_at: 2026-12-23T12:53:00+11:00
---

In an isolated reconnect probe on `0199dcdac`, two export commands sent immediately after `forceRelaunchClient` reached the bridge's write path but neither Task row appeared. The bridge accepts a spawned child in `app/src/flux/mailsync-bridge.ts`. In `app/src/mailsync-process.ts`, spawning precedes writing the account and identity and emitting `ready`. The engine reads those two lines as configuration before accepting commands in `MailSync/main.cpp` at Mailsync `4b0662f61`.

Reproduce submission before and after the handshake, then protect the command boundary. Cover loss if the child closes during startup and preserve the existing rules for offline work and send delivery.
