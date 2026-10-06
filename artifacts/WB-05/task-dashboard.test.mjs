import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { model, page, snapshot, createDashboardServer } from './task-dashboard.mjs';

const evidence = JSON.parse(await readFile(new URL('initial-acceptance.json', import.meta.url), 'utf8'));
test('registered WB-05 results keep passed, failed, blocked and pending distinct', () => {
  const m = model(evidence, Date.parse('2026-10-06T13:00:00Z'));
  assert.deepEqual(m.counts, { passed: 1, failed: 2, blocked: 1, pending: 1 });
  assert.equal(m.closed, false);
  assert.equal(m.tasks.length, 5);
  assert.equal(m.evidenceAt, evidence.generatedAt);
  const html = page(m);
  for (const label of ['已通过', '需修复', '权限阻塞', '待验收', '645 字节', '40/40', '23/23', '9/9']) assert.ok(html.includes(label));
  assert.match(html, /每 15 秒/);
  assert.match(html, /尚未收口/);
  const visibleText = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '');
  assert.doesNotMatch(visibleText, /\d+%|\d+％/);
});
test('a summary success flag cannot erase failed gates or imply live execution', () => {
  const m = model({ ...evidence, status: 'passed', advanceToWB06: true });
  assert.equal(m.closed, false);
  assert.match(page(m), /展示已登记证据/);
  assert.doesNotMatch(page(m), /WB-05 已完成|验收正在执行/);
});
test('missing, duplicate, foreign or unknown-state gates fail visibly', () => {
  for (const bad of [{ ...evidence, task: 'WB-04b' }, { ...evidence, gates: evidence.gates.slice(1) },
    { ...evidence, gates: [...evidence.gates, evidence.gates[0]] },
    { ...evidence, gates: evidence.gates.map((g, i) => i ? g : { ...g, status: 'magic' }) }]) {
    assert.throws(() => model(bad), /证据/);
  }
});
test('untrusted evidence identifiers are escaped in HTML, and timestamps stay distinct', () => {
  const changed = structuredClone(evidence);
  changed.sourceHead = '<script>alert(1)</script>';
  const html = page(model(changed, Date.parse('2026-10-06T13:00:00Z')));
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /证据更新时间/);
  assert.match(html, /本次读取/);
  assert.match(html, /Asia\/Shanghai|北京时间/);
});
test('snapshot re-reads evidence and does not mutate it', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-dashboard-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, 'artifacts/WB-05');
  await mkdir(base, { recursive: true });
  const file = join(base, 'initial-acceptance.json');
  const raw = JSON.stringify(evidence);
  await writeFile(file, raw);
  assert.equal((await snapshot(root)).counts.failed, 2);
  assert.equal(await readFile(file, 'utf8'), raw);
  const changed = structuredClone(evidence);
  changed.gates.find(g => g.status === 'blocked').status = 'pending';
  await writeFile(file, JSON.stringify(changed));
  assert.equal((await snapshot(root)).counts.blocked, 0);
  assert.equal((await snapshot(root)).counts.pending, 2);
});
test('HTTP only serves read-only known routes and fails closed on invalid evidence', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-dashboard-http-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = join(root, 'artifacts/WB-05');
  await mkdir(base, { recursive: true });
  const file = join(base, 'initial-acceptance.json');
  await writeFile(file, JSON.stringify(evidence));
  const server = createDashboardServer(root);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await response.text(), /http-equiv="refresh" content="15"/);
  assert.equal((await fetch(url, { method: 'POST', body: 'ignored' })).status, 405);
  assert.equal((await fetch(url + '/anything')).status, 404);
  await writeFile(file, '{broken');
  const invalid = await fetch(url);
  assert.equal(invalid.status, 503);
  assert.match(await invalid.text(), /证据暂不可读/);
});
