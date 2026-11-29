import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fixture, initRun } from './helpers.mjs';

const setStatus = (file, status) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\*\*Status:\*\* \w+/, `**Status:** ${status}`));
const age = (file, hours) => { const t = new Date(Date.now() - hours * 3_600_000); fs.utimesSync(file, t, t); };

test('status lists RUNNING ledgers idle for 24 h and stray files in runs/', (t) => {
  const f = fixture(t);
  const stale = initRun(f, 'stale');
  const done = initRun(f, 'done');
  const fresh = initRun(f, 'fresh');
  setStatus(path.join(f.runsDir, `${done}.md`), 'COMPLETE');
  age(path.join(f.runsDir, `${stale}.md`), 30);
  age(path.join(f.runsDir, `${done}.md`), 30);
  fs.writeFileSync(path.join(f.runsDir, 'app-release.apk'), 'x');
  fs.writeFileSync(path.join(f.runsDir, `${fresh}.findings-review.txt`), 'companion, not stray');

  const s = f.swOk('status');
  assert.deepEqual(s.staleRuns.map((r) => r.runId), [stale]);
  assert.ok(s.staleRuns[0].ageHours >= 29);
  assert.deepEqual(s.strayFiles, [path.join(f.runsDir, 'app-release.apk')]);
  assert.match(s.hygieneHint, /finish <runId> --force/);

  fs.unlinkSync(path.join(f.runsDir, 'app-release.apk'));
  setStatus(path.join(f.runsDir, `${stale}.md`), 'COMPLETE');
  const clean = f.swOk('status');
  assert.equal(clean.staleRuns, undefined);
  assert.equal(clean.strayFiles, undefined);
});

test('finish forgets the run\'s waves and Lead picks and prunes env credits no live run uses', (t) => {
  const f = fixture(t);
  const a = initRun(f, 'a');
  const b = initRun(f, 'b');
  f.swOk('pick-lead', '--run', a);
  f.swOk('pick-workers', 'fast', 'fast', '--run', a);
  f.swOk('boxes', 'register', '--run', b, JSON.stringify([{ label: 'box-live', environmentId: 'env-live', providers: ['codex'], projects: {} }]));
  f.editHealth((h) => { h.credits.envs = { local: 1, 'box-live': 2, 'box-gone': 3 }; });

  setStatus(path.join(f.runsDir, `${a}.md`), 'COMPLETE');
  const fin = f.swOk('finish', a);
  assert.deepEqual(fin.prunedEnvCredits, ['box-gone']);
  assert.deepEqual(fin.forgotten.sort(), [`activeWaves.${a}`, `leadPicks.${a}`]);
  const h = f.readHealth();
  assert.deepEqual(Object.keys(h.credits.envs).sort(), ['box-live', 'local']);
  assert.equal(h.activeWaves[a], undefined);
  assert.equal(h.leadPicks[a], undefined);
  assert.ok(Array.isArray(fin.cleanupHints));
});

test('finish returns cleanup hints from local refs and deletes only merged remote swarm branches on request', (t) => {
  const f = fixture(t);
  const bare = path.join(f.dir, 'origin.git');
  assert.equal(spawnSync('git', ['init', '-q', '--bare', '-b', 'main', bare]).status, 0);
  f.git('remote', 'set-url', 'origin', bare);
  f.git('push', '-q', '-u', 'origin', 'main');

  // run A: its branch has a commit main doesn't -> not merged
  const a = initRun(f, 'unmerged');
  f.git('switch', '-q', '-c', `swarm/${a}`);
  f.git('commit', '--allow-empty', '-qm', 'work');
  f.git('push', '-q', '-u', 'origin', `swarm/${a}`);
  f.git('switch', '-q', 'main');
  f.git('worktree', 'add', '-q', path.join(f.dir, 'wt-a'), '-b', `swarm/${a}--ios`);

  const finA = f.swOk('finish', a, '--force');
  assert.ok(finA.cleanupHints.some((h) => h.includes('git worktree remove') && h.includes('wt-a')));
  assert.ok(finA.cleanupHints.some((h) => h.includes(`git branch -d swarm/${a}`)));
  assert.ok(finA.cleanupHints.some((h) => h.includes('--delete-remote-branch')));
  assert.equal(finA.remoteBranches, undefined, 'no network work unless asked');

  // run B: its branch is already in main -> deletable
  const b = initRun(f, 'merged');
  f.git('branch', `swarm/${b}`);
  f.git('push', '-q', 'origin', `swarm/${b}`);
  const finB = f.swOk('finish', b, '--force', '--delete-remote-branch');
  assert.deepEqual(finB.remoteBranches.deleted, [`swarm/${b}`]);
  assert.equal(spawnSync('git', ['--git-dir', bare, 'rev-parse', '--verify', '--quiet', `refs/heads/swarm/${b}`]).status, 1);

  // run A's branch is left alone, with the reason
  const c = initRun(f, 'again');
  f.git('switch', '-q', '-c', `swarm/${c}`);
  f.git('commit', '--allow-empty', '-qm', 'more work');
  f.git('push', '-q', 'origin', `swarm/${c}`);
  f.git('switch', '-q', 'main');
  const finC = f.swOk('finish', c, '--force', '--delete-remote-branch');
  assert.deepEqual(finC.remoteBranches.deleted, []);
  assert.deepEqual(finC.remoteBranches.skipped, [{ branch: `swarm/${c}`, reason: 'not merged into main' }]);

  const none = initRun(f, 'never-pushed');
  const finN = f.swOk('finish', none, '--force', '--delete-remote-branch');
  assert.match(finN.remoteBranches.skipped[0].reason, /not on origin/);
});
