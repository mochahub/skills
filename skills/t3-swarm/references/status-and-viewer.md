# Status updates and the live view (Mode 2)

## Periodic status updates (optional)

If `init` returned `statusUpdates.enabled: true` (or the user asked for periodic updates on this run), call `schedule_task` once, right after dispatching the Lead, with `title: "Swarm status: <slug>"`, `bindToCurrentThread: true`, `schedule: { type: "interval", everyMs: <everyMs> }`, and a concise prompt referencing `<runId>`, `<statePath>`, and the Lead's `childThreadId`.

- **Interval:** 30 minutes is the default and the recommendation (`statusUpdates.intervalMinutes`, from `init`'s `everyMs`). Shorter intervals mostly report "still running".
- **On each tick**, read `<statePath>` and call `t3_thread_read` (`view: "messages"`, `limit: 5`; `view: "activity"` only if messages are stale) on the active Lead thread (`<childThreadId>`, or the latest failover Lead in this thread). If the Lead is waiting on workers, `t3_thread_list(includeSubagents: true)` gives running/completed worker counts.
- **Skip quiet ticks:** if the ledger's Status, Tasks and Decisions are unchanged since your last posted update (compare with your previous update in this thread) and the Lead is still running, post nothing and end the turn. Post again as soon as something changed, or after 3 quiet ticks in a row (so the user knows it's alive).
- **Never interrupt the Lead or touch workers:** do **not** call `t3_thread_send` on a running/waiting Lead, and do **not** call `t3_thread_read` on worker threads (reading a child's final result marks it delivered before the Lead gets it).
- **Self-cleanup & delivered results:** if `<statePath>` is already `COMPLETE`, `ESCALATE`, or archived—or `t3_thread_read` returns the Lead's final result (which marks it delivered)—call `delete_scheduled_task` immediately and handle the outcome normally. If `t3_thread_read` shows the Lead thread is `cancelled`, `interrupted`, missing, or `failed` with no active workers, call `delete_scheduled_task` immediately, report the stopped state once, and do **not** revive or fail over a user-cancelled/interrupted run.
- Otherwise post a concise 3–5 line update (elapsed time, done / in-flight / remaining tasks, current focus or blockers, and a rough ETA from elapsed time and remaining waves) and end your turn.
- **Always try calling T3's `schedule_task` tool once before treating it as unavailable** (it may be namespaced by your harness, e.g. `mcp_t3-code_schedule_task` or `mcp__t3-code__schedule_task`, or load late—do not confuse it with a native timer/sleep tool). Only skip with a 1-line note if an actual call fails as missing/unsupported.
- **Stopping it:** delete the schedule (`delete_scheduled_task`) whenever the run reaches `STATUS: COMPLETE`, `STATUS: ESCALATE` (re-create if resumed), is aborted/cancelled, or the user drops back to direct mode (if `scheduledTaskId` was lost to compaction, use `list_scheduled_tasks` outside a scheduled run to find and delete it). On a hot failover, update its prompt with the new Lead's `childThreadId` via `schedule_task({ scheduledTaskId, prompt })` so check-ins stay compaction-safe.
- **Workstreams:** one schedule for the run; its prompt lists every Lead's thread and workstream ledger. Update it when a workstream fails over.

## Live view (only when `init` returned `viewer.enabled: true`)

Run `viewer.start` with the Lead's `childThreadId` in place of `<first Lead's childThreadId>` (with workstreams: once, after the first Lead is dispatched). It returns `{ "url", "port" }` once the viewer is listening; automatically open it in a T3 preview tab (`preview_open` with `target: { kind: "environment-port", port }`, leaving the tab open for the user; skip only if `preview_open` is unavailable) **and always include that `url` in your reply to the user**. `finish` stops it. Don't start it otherwise.

`scripts/swarm-viz.mjs` draws the run, with agents on other machines in a labelled frame. It runs only when config has `viewer: { enabled: true }`.
