import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, initRun, setupRouter, routerSlots } from './helpers.mjs';

const NOT_ON_BOX = 'antigravity,acpRegistry_cline'; // providers the test box doesn't have signed in
const box1 = { label: 'box-1', environmentId: 'env-1', projects: { 'github.com/owner/repo': 'proj-1' } };

function writeRouterState(f, state) {
  fs.writeFileSync(path.join(f.boxes, 'state.json'), JSON.stringify({ version: 1, observations: {}, health: {}, leases: {}, slots: {}, ...state }));
}

test('a box the router has cooled down is skipped by swarm placement too (one cooldown store)', (t) => {
  const f = fixture(t);
  const run = initRun(f);
  f.swOk('boxes', 'register', '--run', run, JSON.stringify([box1]));
  const until = new Date(Date.now() + 3_600_000).toISOString();
  writeRouterState(f, { health: { 'box-1': { failures: 1, cooldownUntil: until } } });

  for (let i = 0; i < 4; i++) {
    const pick = f.swOk('pick-worker', 'fast', '--run', run, '--force-wave');
    assert.equal(pick.placement.environment, 'local');
    assert.deepEqual(pick.placement.skipped, [{ environment: 'box-1', reason: 'router-cooldown:box-1' }]);
  }
  const status = f.swOk('status', '--run', run);
  assert.equal(status.boxes.machines.find((m) => m.label === 'box-1').cooldown, 'router-cooldown:box-1');

  const cleared = f.swOk('clear-cooldown', 'env:box-1');
  assert.equal(cleared.routerCooldown.until, until);
  assert.match(cleared.warnings[0], /box-router clear-cooldown box-1/);

  // once the router's cooldown has passed, the box takes work again
  writeRouterState(f, { health: { 'box-1': { failures: 0, cooldownUntil: new Date(Date.now() - 1000).toISOString() } } });
  const envs = new Set();
  for (let i = 0; i < 4; i++) envs.add(f.swOk('pick-worker', 'fast', '--run', run, '--force-wave').placement.environment);
  assert.deepEqual([...envs].sort(), ['box-1', 'local']);
});

test('swarm works with no router home at all', (t) => {
  const f = fixture(t);
  fs.rmSync(f.boxes, { recursive: true, force: true });
  const run = initRun(f);
  f.swOk('boxes', 'register', '--run', run, JSON.stringify([box1]));
  assert.equal(f.swOk('pick-worker', 'fast', '--run', run).ok, true);
  assert.equal(f.swOk('cooldown', 'env:box-1', '10m').ok, true);
  assert.equal(f.swOk('clear-cooldown', 'env:box-1').warnings, undefined);
});

test('stale env credits are pruned to the boxes some run still has', (t) => {
  const f = fixture(t);
  const run = initRun(f);
  f.swOk('boxes', 'register', '--run', run, JSON.stringify([box1]));
  f.editHealth((h) => { h.credits.envs = { local: 0, 'old-box': 5 }; });
  f.swOk('pick-worker', 'fast', '--run', run);
  assert.deepEqual(Object.keys(f.readHealth().credits.envs).sort(), ['box-1', 'local']);
});

test('with a router lease, unpinned picks are booked through box-router place', (t) => {
  const f = fixture(t);
  setupRouter(f);
  const run = initRun(f);
  assert.equal(f.box('acquire', '--run', run, '--count', '1', '--needs', 'linux').json.ok, true);

  const pick = f.swOk('pick-worker', 'balanced', '--run', run, '--exclude', NOT_ON_BOX);
  assert.equal(pick.placedBy, 't3-box-router');
  assert.equal(pick.placement.via, 't3-box-router');
  assert.equal(pick.placement.environment, 'home-box');
  assert.equal(pick.placement.remote, true);
  assert.equal(pick.target.environmentId, 'env-home');
  assert.equal(pick.target.projectId, 'project-1');
  assert.match(pick.briefAddendum, new RegExp(`origin/swarm/${run}`));
  assert.equal(pick.waveSlot, pick.placement.slot.id);
  assert.match(pick.ledgerRow, /place:home-box/);
  const slots = routerSlots(f);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].run, run);
  assert.equal(pick.wave.localInFlight, 0, 'box placements are bounded by router slots, not the local cap');

  // a pinned label is honoured as already placed: no second booking (Level 0 flow)
  const local = f.swOk('pick-worker', 'balanced', '--run', run, '--place', 'local');
  assert.equal(local.placedBy, undefined);
  assert.equal(routerSlots(f).length, 1);

  // report frees the wave entry by the router slot id
  const rep = f.swOk('report', '--run', run, '--slot', pick.waveSlot, '--model', `${pick.provider}:${pick.model}`, '--outcome', 'done');
  assert.equal(rep.waveReleased.environment, 'home-box');
  assert.match(rep.next, new RegExp(`box-router done --slot ${pick.waveSlot}`));
});

test('a wave the router can\'t fully place books nothing (earlier slots are rolled back)', (t) => {
  const f = fixture(t);
  setupRouter(f, { maxConcurrent: 1 });
  const run = initRun(f);
  f.box('acquire', '--run', run, '--count', '1', '--needs', 'linux');
  const r = f.sw('pick-workers', 'balanced', 'balanced', '--run', run, '--place', 'box', '--exclude', NOT_ON_BOX);
  assert.equal(r.status, 1);
  assert.equal(r.json.status, 'placement_failed');
  assert.match(r.json.error, /box-router couldn't place/);
  assert.ok(Array.isArray(r.json.skipped));
  assert.equal(routerSlots(f).length, 0, 'the first booking was released');
  assert.equal(f.readHealth().activeWaves?.[run], undefined);
});

test('--read-only is forwarded to box-router and returns a detached no-push handoff', (t) => {
  const f = fixture(t);
  setupRouter(f);
  const run = initRun(f);
  f.box('acquire', '--run', run, '--count', '1', '--needs', 'linux');
  const pick = f.swOk('pick-worker', 'heavy:high', '--run', run, '--read-only', '--exclude', NOT_ON_BOX);
  assert.equal(pick.readOnly, true);
  assert.equal(pick.placedBy, 't3-box-router');
  assert.match(pick.briefAddendum, /--detach/);
  assert.doesNotMatch(pick.briefAddendum, /push your branch/i);
});

test('needsObservation from box-router is surfaced instead of falling back to the even spread', (t) => {
  const f = fixture(t);
  setupRouter(f);
  const run = initRun(f);
  f.box('acquire', '--run', run, '--count', '1', '--needs', 'linux');
  const statePath = path.join(f.boxes, 'state.json');
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  state.observations = {};
  delete state.discovered;
  fs.writeFileSync(statePath, JSON.stringify(state));
  const r = f.sw('pick-worker', 'balanced', '--run', run, '--place', 'box', '--exclude', NOT_ON_BOX);
  assert.equal(r.status, 1);
  assert.equal(r.json.status, 'needs_observation', r.stdout);
  assert.equal(r.json.needsObservation.observe, 'box-router observe');
  assert.ok(r.json.needsObservation.calls.some((c) => c.tool === 't3_environment_links'));
  assert.equal(r.json.placement, undefined);
  assert.equal(routerSlots(f).length, 0);
});
