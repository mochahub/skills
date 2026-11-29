/**
 * t3-swarm lock: a token-checked, PID-liveness-aware directory lock (Node 18+, built-in modules only).
 *
 * Modeled on t3-box-router's store.mjs lock. The lock is a directory holding one marker file named
 * `<pid>.<token>`. It is published in one rename of a staged, already-populated directory, so another
 * writer can never observe an empty or half-written lock. A waiting writer breaks the lock only when the
 * marker's PID is dead (`process.kill(pid, 0)` says ESRCH); a live owner is never broken, however long it
 * holds the lock. Release removes the directory only when our own marker is still inside.
 *
 * Compatibility: older swarm versions used an O_EXCL regular file at the same path (`<pid>\n<iso time>\n`).
 * A rename onto that file fails, and an old writer's O_EXCL open fails on our directory, so the two stay
 * mutually exclusive. A regular file is broken when its PID is dead or it is older than `legacyStaleMs`.
 *
 * Synchronous on purpose: swarm.mjs is a short-lived CLI and sleeps with Atomics.wait between attempts.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const RETRY_CODES = new Set(["EEXIST", "ENOTEMPTY", "EPERM", "ENOTDIR", "EISDIR"]);
const IGNORE_CODES = new Set(["ENOENT", "EEXIST", "ENOTEMPTY", "ENOTDIR"]);

export const LEGACY_STALE_MS = 10_000;

export function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** True unless the OS says this PID no longer exists (EPERM means it exists but isn't ours). */
export function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code !== "ESRCH";
  }
}

/** The owners currently recorded in a lock path: [{ pid, marker }] for a directory, [{ pid, legacy }] for a file. */
export function lockOwners(lockPath) {
  let st;
  try {
    st = fs.lstatSync(lockPath);
  } catch {
    return [];
  }
  if (st.isFile()) {
    let pid = NaN;
    try { pid = Number(fs.readFileSync(lockPath, "utf8").split("\n")[0]); } catch {}
    return [{ pid, legacy: true, mtimeMs: st.mtimeMs }];
  }
  try {
    return fs.readdirSync(lockPath).map((marker) => ({ pid: Number(marker.split(".")[0]), marker }));
  } catch {
    return [];
  }
}

// One look at an existing lock: break it if its owner is provably gone. Never throws for races.
function breakIfAbandoned(lockPath, legacyStaleMs) {
  try {
    const st = fs.lstatSync(lockPath);
    if (st.isFile()) {
      const pid = Number(fs.readFileSync(lockPath, "utf8").split("\n")[0]);
      const dead = Number.isSafeInteger(pid) && pid > 0 ? !pidAlive(pid) : false;
      if (dead || Date.now() - st.mtimeMs > legacyStaleMs) fs.unlinkSync(lockPath);
      return;
    }
    const owners = fs.readdirSync(lockPath);
    if (owners.length === 0) {
      fs.rmdirSync(lockPath);
      return;
    }
    if (owners.length === 1) {
      const pid = Number(owners[0].split(".")[0]);
      if (Number.isSafeInteger(pid) && pid > 0 && !pidAlive(pid)) releaseLock(lockPath, owners[0]);
    }
  } catch (err) {
    if (!IGNORE_CODES.has(err?.code)) throw err;
  }
}

/**
 * Acquire `lockPath`. Returns the owner token to pass to releaseLock. Throws after `timeoutMs`.
 * @param {string} lockPath
 * @param {{ timeoutMs?: number, legacyStaleMs?: number }} [opts]
 */
export function acquireLock(lockPath, { timeoutMs = 15_000, legacyStaleMs = LEGACY_STALE_MS } = {}) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const token = `${process.pid}.${crypto.randomBytes(8).toString("hex")}`;
  const staged = `${lockPath}.${token}.tmp`;
  const deadline = Date.now() + timeoutMs;
  fs.mkdirSync(staged, { mode: 0o700 });
  try {
    fs.writeFileSync(path.join(staged, token), `${new Date().toISOString()}\n`, { mode: 0o600 });
    for (;;) {
      try {
        fs.renameSync(staged, lockPath);
        return token;
      } catch (err) {
        if (!RETRY_CODES.has(err?.code)) throw err;
      }
      breakIfAbandoned(lockPath, legacyStaleMs);
      if (Date.now() >= deadline) throw new Error(`Timed out after ${timeoutMs} ms waiting for lock ${lockPath}`);
      sleepSync(10 + Math.floor(Math.random() * 20));
    }
  } finally {
    fs.rmSync(staged, { recursive: true, force: true });
  }
}

/** Release only our own lock: unlink our marker, then remove the directory if it is now empty. */
export function releaseLock(lockPath, token) {
  if (!token) return;
  try {
    fs.unlinkSync(path.join(lockPath, token));
    fs.rmdirSync(lockPath);
  } catch (err) {
    // Already broken by someone who saw us dead, or a successor's nonempty directory replaced ours.
    if (!["ENOENT", "EEXIST", "ENOTEMPTY", "ENOTDIR", "EACCES", "EPERM"].includes(err?.code)) throw err;
  }
}

/** Run `fn` under the lock (sync or async); always releases. */
export function withLockSync(lockPath, fn, opts) {
  const token = acquireLock(lockPath, opts);
  try {
    return fn();
  } finally {
    releaseLock(lockPath, token);
  }
}
