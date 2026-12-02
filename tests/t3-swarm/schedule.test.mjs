import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, initRun, swarmScript } from './helpers.mjs';
import {
  acpBridgeAvailable,
  encodeAcpJson,
  callAcpMcp,
  parseLeadSpecs,
  slugFromRunId,
  validateEveryMs,
  buildStatusPrompt,
} from '../../skills/t3-swarm/scripts/swarm-schedule.mjs';

function writeFakeAcpBridge(dir) {
  const logPath = path.join(dir, 'acp-calls.jsonl');
  const scriptPath = path.join(dir, 'fake-acp-bridge.mjs');
  const code = `#!/usr/bin/env node
import fs from 'node:fs';
const logPath = ${JSON.stringify(logPath)};
const args = process.argv.slice(2);
const idx = args.indexOf('acp-mcp-call');
const tool = idx >= 0 ? args[idx + 1] : args[0];
const rawArg = idx >= 0 ? args[idx + 2] : args[1];
const rawJson = rawArg === '-' ? fs.readFileSync(0, 'utf8') : (rawArg || '{}');
const payload = JSON.parse(rawJson);
fs.appendFileSync(logPath, JSON.stringify({ tool, payload, electronNode: process.env.ELECTRON_RUN_AS_NODE }) + '\\n');
if (tool === 'schedule_task') {
  const id = payload.scheduledTaskId || 'scheduled-task:test-123';
  process.stdout.write(JSON.stringify({
    content: [],
    structuredContent: {
      scheduledTaskId: id,
      title: payload.title || 'Swarm status: test',
      prompt: payload.prompt || '',
      enabled: payload.enabled ?? true,
      boundThreadId: payload.bindToCurrentThread === false ? null : 'thread-bound-1',
      schedule: payload.schedule || { type: 'interval', everyMs: 1800000 },
      nextRunAt: '2026-12-01T21:00:00.000Z',
    },
    isError: false,
  }));
} else if (tool === 'delete_scheduled_task') {
  process.stdout.write(JSON.stringify({
    content: [],
    structuredContent: { scheduledTaskId: payload.scheduledTaskId, deleted: true },
    isError: false,
  }));
} else if (tool === 'list_scheduled_tasks') {
  process.stdout.write(JSON.stringify({
    content: [],
    structuredContent: { tasks: [{ scheduledTaskId: 'scheduled-task:test-123', title: 'Swarm status: test' }] },
    isError: false,
  }));
} else {
  process.stdout.write(JSON.stringify({ content: [{ type: 'text', text: 'unknown tool' }], isError: true }));
}
`;
  fs.writeFileSync(scriptPath, code, { mode: 0o755 });
  const readLog = () =>
    fs.existsSync(logPath)
      ? fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
      : [];
  return {
    env: { T3_ACP_MCP_NODE: process.execPath, T3_ACP_MCP_ENTRYPOINT: scriptPath },
    readLog,
  };
}

test('swarm-schedule helpers encode Unicode, parse leads, extract slugs and validate intervals', () => {
  assert.equal(acpBridgeAvailable({}), false);
  assert.equal(acpBridgeAvailable({ T3_ACP_MCP_NODE: '/bin/node' }), true);
  assert.equal(acpBridgeAvailable({ T3_ACP_MCP_CALL: 'C:\\t3\\acp.cmd' }), true);

  const encoded = encodeAcpJson({ title: 'Swarm — status ✅' });
  assert.doesNotMatch(encoded, /[^\x00-\x7f]/);
  assert.deepEqual(JSON.parse(encoded), { title: 'Swarm — status ✅' });

  assert.deepEqual(parseLeadSpecs('thread-1'), [{ stream: null, threadId: 'thread-1' }]);
  assert.deepEqual(parseLeadSpecs('ios=thread-a, web=thread-b'), [
    { stream: 'ios', threadId: 'thread-a' },
    { stream: 'web', threadId: 'thread-b' },
  ]);

  assert.equal(slugFromRunId('2026-12-01T19-57-00-my-feature-a1b2'), 'my-feature');
  assert.equal(validateEveryMs(59_999).ok, false);
  assert.equal(validateEveryMs(60_000).ok, true);

  const prompt = buildStatusPrompt({
    runId: '2026-12-01T19-57-00-demo-abcd',
    statePath: '/tmp/runs/demo.md',
    leads: [{ stream: 'ios', threadId: 't-ios' }],
    streamLedgers: [{ name: 'ios', statePath: '/tmp/runs/demo.stream-ios.md' }],
  });
  assert.match(prompt, /2026-12-01T19-57-00-demo-abcd/);
  assert.match(prompt, /ios=`t-ios`/);
  assert.match(prompt, /delete_scheduled_task/);
});

test('callAcpMcp handles missing bridge, Unix node bridge, Windows .cmd bridge, and errors', () => {
  const missing = callAcpMcp('schedule_task', {}, { env: {} });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'no_acp_bridge');

  const calls = [];
  const fakeRunner = (bin, args, opts) => {
    calls.push({ bin, args, opts });
    return JSON.stringify({ content: [], structuredContent: { scheduledTaskId: 't-1' }, isError: false });
  };

  const unixRes = callAcpMcp(
    'schedule_task',
    { title: 'Check — in' },
    {
      env: { T3_ACP_MCP_NODE: '/app/electron', T3_ACP_MCP_ENTRYPOINT: '/app/index.mjs' },
      runner: fakeRunner,
    }
  );
  assert.equal(unixRes.ok, true);
  assert.equal(unixRes.result.scheduledTaskId, 't-1');
  assert.equal(calls[0].bin, '/app/electron');
  assert.deepEqual(calls[0].args, ['/app/index.mjs', 'acp-mcp-call', 'schedule_task', '-']);
  assert.equal(calls[0].opts.env.ELECTRON_RUN_AS_NODE, '1');

  const winRes = callAcpMcp(
    'schedule_task',
    { title: 'Win' },
    {
      env: { T3_ACP_MCP_CALL: 'C:\\T3\\acp-mcp-call.cmd', ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
      platform: 'win32',
      runner: fakeRunner,
    }
  );
  assert.equal(winRes.ok, true);
  assert.equal(calls[1].bin, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(calls[1].args, ['/d', '/s', '/c', 'C:\\T3\\acp-mcp-call.cmd', 'schedule_task', '-']);

  const errRes = callAcpMcp(
    'schedule_task',
    {},
    {
      env: { T3_ACP_MCP_NODE: '/app/electron' },
      runner: () => JSON.stringify({ content: [{ type: 'text', text: 'bad interval' }], isError: true }),
    }
  );
  assert.equal(errRes.ok, false);
  assert.equal(errRes.code, 'mcp_error');
  assert.match(errRes.error, /bad interval/);
});

test('status-schedule CLI creates, updates, lists, deletes and auto-cleans on finish', (t) => {
  const f = fixture(t, {
    config: (c) => {
      c.statusUpdates = { enabled: true, intervalMinutes: 20 };
    },
  });
  const bridge = writeFakeAcpBridge(f.dir);

  const initRes = f.call(swarmScript, ['init', 'check-in-demo', '--goal', 'Verify schedules', '--config', f.configPath], undefined, bridge.env);
  assert.equal(initRes.status, 0);
  const runId = initRes.json.runId;
  assert.equal(initRes.json.statusUpdates.enabled, true);
  assert.equal(initRes.json.statusUpdates.everyMs, 20 * 60_000);
  assert.equal(initRes.json.statusUpdates.acpBridgeAvailable, true);
  assert.match(initRes.json.statusUpdates.cli, new RegExp(`status-schedule create --run ${runId}`));

  // Without bridge env, status-schedule fails cleanly with no_acp_bridge.
  const noBridge = f.sw('status-schedule', 'create', '--run', runId, '--lead', 'lead-thread-1');
  assert.equal(noBridge.status, 1);
  assert.equal(noBridge.json.code, 'no_acp_bridge');

  // Create via ACP bridge and verify saved metadata.
  const created = f.call(
    swarmScript,
    ['status-schedule', 'create', '--run', runId, '--lead', 'lead-thread-1', '--config', f.configPath],
    undefined,
    bridge.env
  );
  assert.equal(created.status, 0, created.stdout);
  assert.equal(created.json.ok, true);
  assert.equal(created.json.scheduledTaskId, 'scheduled-task:test-123');
  assert.equal(created.json.everyMs, 20 * 60_000);
  assert.equal(created.json.via, 'acp-mcp-call');

  const metaFile = path.join(f.runsDir, `${runId}.schedule.json`);
  assert.equal(fs.existsSync(metaFile), true);

  // Hot failover update uses saved scheduledTaskId automatically.
  const updated = f.call(
    swarmScript,
    ['status-schedule', 'update', '--run', runId, '--lead', 'lead-thread-2', '--config', f.configPath],
    undefined,
    bridge.env
  );
  assert.equal(updated.status, 0, updated.stdout);
  assert.equal(updated.json.scheduledTaskId, 'scheduled-task:test-123');

  // List works over the bridge too.
  const listed = f.call(swarmScript, ['status-schedule', 'list', '--config', f.configPath], undefined, bridge.env);
  assert.equal(listed.status, 0);
  assert.equal(listed.json.tasks.length, 1);

  // Verify logged payloads.
  const log = bridge.readLog();
  assert.equal(log[0].tool, 'schedule_task');
  assert.equal(log[0].electronNode, '1');
  assert.equal(log[0].payload.bindToCurrentThread, true);
  assert.equal(log[0].payload.schedule.everyMs, 20 * 60_000);
  assert.match(log[0].payload.prompt, /lead-thread-1/);
  assert.equal(log[1].tool, 'schedule_task');
  assert.equal(log[1].payload.scheduledTaskId, 'scheduled-task:test-123');
  assert.match(log[1].payload.prompt, /lead-thread-2/);

  // finish auto-deletes the schedule when ACP bridge is available.
  const fin = f.call(swarmScript, ['finish', runId, '--force', '--config', f.configPath], undefined, bridge.env);
  assert.equal(fin.status, 0, fin.stdout);
  assert.equal(fin.json.scheduleDeleted, true);
  assert.equal(fin.json.scheduledTaskId, 'scheduled-task:test-123');
  assert.equal(fs.existsSync(metaFile), false);
  assert.equal(bridge.readLog().at(-1).tool, 'delete_scheduled_task');

  // A second run whose finish runs without the ACP bridge reports pendingScheduleDelete.
  const run2 = initRun(f, 'manual-del');
  const c2 = f.call(
    swarmScript,
    ['status-schedule', 'create', '--run', run2, '--lead', 'lead-x', '--config', f.configPath],
    undefined,
    bridge.env
  );
  assert.equal(c2.status, 0);
  const fin2 = f.swOk('finish', run2, '--force');
  assert.equal(fin2.pendingScheduleDelete.scheduledTaskId, 'scheduled-task:test-123');
});
