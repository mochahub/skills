// Shared fixture for the t3-swarm CLI tests: an isolated HOME, swarm home and box-router home per test, a
// stub `t3` on PATH (box-router discovery must never reach a real T3), and the example config.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const swarmScript = path.join(root, 'skills/t3-swarm/scripts/swarm.mjs');
export const routerScript = path.join(root, 'skills/t3-box-router/scripts/box-router.mjs');
export const exampleConfig = JSON.parse(fs.readFileSync(path.join(root, 'skills/t3-swarm/references/config.example.json'), 'utf8'));

/**
 * @param {import('node:test').TestContext} t
 * @param {{ config?: (c: object) => object | void, git?: boolean, origin?: string }} [opts]
 */
export function fixture(t, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-swarm-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  const boxes = path.join(dir, 'boxes');
  const swarmHome = path.join(dir, 'swarm');
  const bin = path.join(dir, 'bin');
  for (const p of [repo, boxes, swarmHome, bin]) fs.mkdirSync(p);
  fs.writeFileSync(path.join(bin, 't3'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const env = {
    ...process.env,
    HOME: dir,
    T3_BOXES_HOME: boxes,
    T3_SWARM_HOME: swarmHome,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    GIT_CONFIG_NOSYSTEM: '1',
  };
  delete env.T3_SWARM_LOCK_TIMEOUT_MS;

  const cfg = structuredClone(exampleConfig);
  const edited = opts.config ? opts.config(cfg) : undefined;
  const configPath = path.join(dir, 'swarm-config.json');
  fs.writeFileSync(configPath, JSON.stringify(edited ?? cfg, null, 2));

  function git(...args) {
    const p = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
    assert.equal(p.status, 0, `git ${args.join(' ')}: ${p.stderr}`);
    return p.stdout.trim();
  }
  if (opts.git !== false) {
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    git('commit', '--allow-empty', '-qm', 'fixture');
    git('remote', 'add', 'origin', opts.origin || 'https://github.com/owner/repo.git');
  }

  function call(script, args, input, extraEnv = {}) {
    const p = spawnSync(process.execPath, [script, ...args], { cwd: repo, env: { ...env, ...extraEnv }, input, encoding: 'utf8', timeout: 30000 });
    assert.ifError(p.error);
    let json;
    try { json = JSON.parse(p.stdout); } catch { assert.fail(`Invalid JSON for ${args.join(' ')}: ${p.stdout}\n${p.stderr}`); }
    return { json, status: p.status, stdout: p.stdout, stderr: p.stderr };
  }
  const sw = (...args) => call(swarmScript, [...args, '--config', configPath]);
  const swOk = (...args) => {
    const r = sw(...args);
    assert.equal(r.status, 0, `${args.join(' ')} -> ${r.stdout}`);
    assert.equal(r.json.ok, true);
    return r.json;
  };
  const box = (...args) => call(routerScript, args);
  /** Run swarm.mjs asynchronously (for concurrency tests). Resolves { status, json, stdout }. */
  function swAsync(...args) {
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [swarmScript, ...args, '--config', configPath], { cwd: repo, env });
      let stdout = '';
      child.stdout.on('data', (d) => { stdout += d; });
      child.on('close', (status) => {
        let json = null;
        try { json = JSON.parse(stdout); } catch {}
        resolve({ status, json, stdout });
      });
    });
  }

  const healthPath = path.join(swarmHome, 'health.json');
  const readHealth = () => (fs.existsSync(healthPath) ? JSON.parse(fs.readFileSync(healthPath, 'utf8')) : {});
  const writeHealth = (h) => fs.writeFileSync(healthPath, JSON.stringify(h, null, 2));
  const editHealth = (fn) => { const h = readHealth(); h.credits ||= { workers: {}, leads: {}, envs: {} }; fn(h); writeHealth(h); };
  const runsDir = path.join(swarmHome, 'runs');

  return { dir, repo, boxes, swarmHome, runsDir, env, configPath, git, call, sw, swOk, swAsync, box, readHealth, writeHealth, editHealth, healthPath };
}

/** Init a run and return its id. */
export function initRun(f, slug = 'test', ...extra) {
  return f.swOk('init', slug, ...extra).runId;
}

/** Configure box-router with one always-on box and feed it fresh observations (as the integration test does). */
export function setupRouter(f, { maxConcurrent = 2 } = {}) {
  fs.writeFileSync(path.join(f.boxes, 'config.json'), JSON.stringify({
    version: 1, local: { tags: ['macos'], maxConcurrent: 2 },
    machines: { 'home-box': { kind: 'always-on', environmentId: 'env-home', tags: ['linux'], priority: 10, maxConcurrent } },
  }));
  const obs = f.call(routerScript, ['observe'], JSON.stringify([
    { tool: 't3_environment_links', args: {}, pages: [{ links: [{ environmentId: 'env-home', label: 'home-box', status: 'reachable', access: 'full-access', expiresAt: '2099-01-01T00:00:00Z' }] }] },
    { tool: 'orchestrator_capabilities', args: { environmentId: 'env-home' }, pages: [{ providers: [{ providerInstanceId: 'codex', canRunChildTask: true }, { providerInstanceId: 'claudeAgent', canRunChildTask: true }] }] },
    { tool: 't3_project_list', args: { environmentId: 'env-home' }, pages: [{ projects: [{ id: 'project-1', repositoryIdentity: { canonicalKey: 'github.com/owner/repo' } }] }] },
  ]));
  assert.equal(obs.json.ok, true, obs.stdout);
}

export const routerSlots = (f) => {
  try { return Object.values(JSON.parse(fs.readFileSync(path.join(f.boxes, 'state.json'), 'utf8')).slots || {}); } catch { return []; }
};
