# Quota: cooldowns, weights and outcomes

## Cooldowns — scope them to what ran out

A cooldown broader than the limit hides healthy models: one model's weekly cap, recorded as a cooldown on the whole `claudeAgent` bucket, also hides a healthy Opus. Read the error, then pick the narrowest key:

| The error says… | Key | Example |
| :--- | :--- | :--- |
| One model's cap (weekly model limit, "Fable limit") | `<provider>:<model>` | `cooldown claudeAgent:claude-fable-5-2 --until <reset ISO>` |
| A model family on a shared harness ("third-party quota") | quoted glob | `cooldown 'antigravity:claude-*' 2h` |
| The whole account or plan ("individual quota", "usage limit reached") | bucket | `cooldown codex --until <reset ISO>` |
| Transient 429 / overloaded with no reset time | bucket, short | `cooldown codex 15m` |

- When the error gives a reset time ("resets in 1h42m", "until Nov 24"), pass it as a duration (`1h42m`, `7d`) or `--until <ISO time>`; don't leave the 60-minute default on a limit that lasts a day.
- Always quote globs (zsh fails on an unquoted `*`).
- Read the `cooldown` output: `affects` lists every configured model you just blocked, and `warnings` says when no Lead is left. If that's wider than intended, `clear-cooldown <key>` and use a narrower one.

## Weights

Routing follows `weights` in `config.json`: each billing bucket gets work in proportion to its weight (e.g. Claude 10, Codex 5, Gemini 1), and `--avoid <bucket>` scales that bucket down (×0.5 by default) instead of excluding it. Don't hand-pick a different model to spare a quota; if the shares are wrong, change the weights through `t3-swarm-setup`. A weight of `0` means "only when nothing else is available".

- **`singleBucket: true`** on `pick-lead` / `pick-worker(s)` means every eligible candidate bills to one quota bucket (the others are cooled down, excluded or tiny): `--avoid` is a no-op and a swarm drains that one quota in parallel. Tell the user in one line (`singleBucketWarning`) and prefer Mode 1 or solo over Mode 2 until another bucket is back.
- **Outcomes steer weights:** `report --model <provider:model> --outcome done|blocked|quota` after each delegate returns. A model blocked twice in a row (or on 30%+ of 3+ tasks) gets its weight decayed until a `done`; `doctor` lists `outcomeDecay`, and `clear-outcomes` resets it. `report --outcome quota` also cools that model down (`--reset <time>`).
- **Recent quota errors** (from `report --outcome quota`) keep Lead picks off that bucket for `defaults.quotaSkipHours` (4 h) while another bucket is healthy.

## Recording outcomes

`report --model <provider:model> --outcome done|blocked|quota [--run <runId>] [--stream <name>] [--slot <waveSlot>] [--reset <duration|ISO>] [--reason "..."]` after each delegate (worker or Lead) returns:

- Counts go to `health.outcomes[<provider:model>]` (`done`, `blocked`, `quota`, `streakBlocked`, `lastOutcome`, `lastAt`) and one line to `~/.t3/swarm/history.jsonl`.
- **Weight decay:** 2+ `blocked` in a row scales that model's weight by 0.5 per step (×0.25, then ×0.125); 3+ `blocked` at a 30%+ block rate gives ×0.25; never below ×0.1. A `done` resets the streak. `pick-worker(s)` and `doctor` show it as `outcomeDecay`; `clear-outcomes [<provider:model>]` resets it.
- **`--outcome quota`** cools that model down until `--reset` (else `defaults.cooldownMinutes`) and records a recent quota error on its bucket, which keeps Lead picks off that bucket for `defaults.quotaSkipHours` (default 4) while another bucket is healthy. If the model is the run's Lead (`--run`) and it was dispatched under 5 minutes ago, it also picks the next Lead (`leadFailover`), returning the failed Lead's turn credit.
- `--slot` (or `--run` + `--model`) frees that pick's place in the wave cap.

## Quota hook

`~/.t3/swarm/hooks.mjs` may export `async function checkQuota(provider, model, bucket)` returning `{ available, reason? }`. Its failures fail open (picks go on) but are never silent: a load failure shows as `hookError` and a warning in `doctor`, and a throw during a pick shows in that pick's `hookWarnings`.

