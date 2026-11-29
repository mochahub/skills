/**
 * t3-swarm outcomes: per-model worker outcome stats and the weight decay they drive (pure, no I/O except
 * appendHistory).
 *
 * health.outcomes[<provider:model>] = { done, blocked, quota, streakBlocked, lastOutcome, lastAt }
 *   - `done` resets streakBlocked to 0; `blocked` increments it; `quota` leaves it alone (a quota stop says
 *     nothing about whether the model can do the work).
 * Decay (applied to a worker's effective weight in selectOneWorker):
 *   - streakBlocked >= 2                          -> 0.5 ^ min(streakBlocked, 3)   (0.25, then 0.125)
 *   - blocked >= 3 and blocked/(done+blocked) >= 0.30 -> 0.25
 *   The smaller factor wins, floored at 0.1.
 */

import fs from "node:fs";
import path from "node:path";

export const OUTCOMES = ["done", "blocked", "quota"];
export const DECAY_FLOOR = 0.1;
export const STREAK_THRESHOLD = 2;
export const RATE_MIN_BLOCKED = 3;
export const RATE_THRESHOLD = 0.3;
export const RATE_FACTOR = 0.25;

const blank = () => ({ done: 0, blocked: 0, quota: 0, streakBlocked: 0, lastOutcome: null, lastAt: null });

export function normalizeOutcome(rec) {
  const r = rec && typeof rec === "object" && !Array.isArray(rec) ? rec : {};
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : 0);
  return {
    done: n(r.done),
    blocked: n(r.blocked),
    quota: n(r.quota),
    streakBlocked: n(r.streakBlocked),
    lastOutcome: OUTCOMES.includes(r.lastOutcome) ? r.lastOutcome : null,
    lastAt: typeof r.lastAt === "string" ? r.lastAt : null,
  };
}

/** Apply one outcome to a stats record; returns the new record (input untouched). */
export function applyOutcome(rec, outcome, at = new Date().toISOString()) {
  if (!OUTCOMES.includes(outcome)) throw new Error(`outcome must be one of ${OUTCOMES.join(", ")}`);
  const next = { ...blank(), ...normalizeOutcome(rec) };
  next[outcome] += 1;
  if (outcome === "done") next.streakBlocked = 0;
  if (outcome === "blocked") next.streakBlocked += 1;
  next.lastOutcome = outcome;
  next.lastAt = at;
  return next;
}

/**
 * The weight multiplier a model's outcome history earns, with why. `{ factor: 1 }` when there is no decay.
 * @returns {{ factor: number, reasons?: string[], streakBlocked?: number, blockRate?: number }}
 */
export function decayFactor(rec) {
  if (!rec) return { factor: 1 };
  const r = normalizeOutcome(rec);
  const reasons = [];
  let factor = 1;
  if (r.streakBlocked >= STREAK_THRESHOLD) {
    factor = Math.min(factor, 0.5 ** Math.min(r.streakBlocked, 3));
    reasons.push(`${r.streakBlocked} blocked in a row`);
  }
  const attempts = r.done + r.blocked;
  const rate = attempts ? r.blocked / attempts : 0;
  if (r.blocked >= RATE_MIN_BLOCKED && rate >= RATE_THRESHOLD) {
    factor = Math.min(factor, RATE_FACTOR);
    reasons.push(`block rate ${Math.round(rate * 100)}% over ${attempts}`);
  }
  if (factor === 1) return { factor: 1 };
  return {
    factor: Math.max(DECAY_FLOOR, factor),
    reasons,
    streakBlocked: r.streakBlocked,
    blockRate: Math.round(rate * 1000) / 1000,
  };
}

/** Every model whose outcomes currently decay its weight: { "<provider:model>": { factor, reasons, ... } }. */
export function decayTable(outcomes) {
  const table = {};
  for (const [id, rec] of Object.entries(outcomes || {})) {
    const d = decayFactor(rec);
    if (d.factor < 1) table[id] = d;
  }
  return table;
}

/** Append one JSON line to history.jsonl, created with mode 600. Best effort: returns false on failure. */
export function appendHistory(historyPath, entry) {
  try {
    fs.mkdirSync(path.dirname(historyPath), { recursive: true });
    const fd = fs.openSync(historyPath, "a", 0o600);
    try {
      fs.writeSync(fd, JSON.stringify(entry) + "\n");
    } finally {
      fs.closeSync(fd);
    }
    try { fs.chmodSync(historyPath, 0o600); } catch {}
    return true;
  } catch {
    return false;
  }
}
