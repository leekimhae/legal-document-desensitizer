import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import test from 'node:test';
import electron from 'electron';
import { caseChannel, caseFailure } from '../../desktop/shared/case-contract.ts';
import { readCaseFailureDiagnostics } from '../../desktop/electron/case/case-controller.ts';
import { workspaceChannel } from '../../desktop/shared/workspace-contract.ts';
import { listImports } from '../../desktop/electron/import/import-store.ts';
import { defaultPolicy, digestOf, grantRecoveryRoot, host, makeController, prepareSid,
  root, scanRequest, send } from './fixtures/case-engine-chain.mjs';
import { makeMixedRegionCase } from './fixtures/region-mixed-case.mjs';

// Run after pnpm build on the signed-in Windows desktop for AppContainer.
// The window loads the shipped renderer and sandboxed preload. Its parent
// owns the synthetic case and serves its real case controller.
test('step 03 synchronizes edits across documents, reads them back, and confirms what the lawyer saw', {
  skip: process.platform !== 'win32' || !existsSync(host), timeout: 3_600_000,
}, async t => {
  const info = await makeMixedRegionCase({ unicodeText: 'TXT保留段。联系电话 13900139000。联系电话 13600136000，备用联系电话 13600136000。' });
  t.after(() => info.cleanup());
  const recovery = join(info.base, 'recovery');
  await mkdir(recovery, { recursive: true });
  grantRecoveryRoot(recovery, prepareSid(randomUUID(), root, recovery));
  const controller = await makeController(info);
  const materialIds = [info.materialId, ...info.verified.map(material => material.materialId)];
  t.diagnostic('Preparing four synthetic materials for the review window.');
  const scan = await send(controller, scanRequest(info, { materialIds, policyDigest: digestOf(defaultPolicy()) }));
  assert.ok(scan.ok, JSON.stringify({ error: scan.error?.code, diagnostics: readCaseFailureDiagnostics().slice(-2) }));
  const workspace = await info.store.open(info.workspaceId);
  const actions = [];
  const matchingConfirms = [];
  let confirmedPreviewDigest;
  const env = { ...process.env, STEP03_CHANNELS: JSON.stringify([caseChannel, workspaceChannel]) };
  delete env.ELECTRON_RUN_AS_NODE;
  const window = spawn(electron, [resolve('tests/product/fixtures/step03-review-window.cjs'),
    join(info.base, 'electron-profile')], {
    env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  window.stderr.on('data', chunk => { output += chunk; });
  window.stdout.on('data', chunk => { output += chunk; });
  window.on('message', async ({ channel, input }) => {
    try {
      let answer;
      if (channel === caseChannel) {
        actions.push(input.action);
        answer = await send(controller, input);
        if (input.action === 'review.decide' && input.scope === 'matching' && input.kind === 'confirm') {
          matchingConfirms.push(input);
          // Simulate losing the first reply after the real controller committed.
          if (answer.ok && matchingConfirms.length === 1) answer = caseFailure(input.requestId, 'TRANSPORT_ERROR');
        }
        if (input.action === 'review.confirm-preview' && answer.ok) {
          confirmedPreviewDigest = answer.result.previewDigest;
          assert.equal(confirmedPreviewDigest, input.expectedPreviewDigest);
        }
        console.log('review window:', input.action, answer.ok ? 'ok' : answer.error.code);
      } else {
        assert.equal(channel, workspaceChannel);
        assert.ok(['status', 'list-imports'].includes(input.action));
        answer = { protocolVersion: 1, requestId: input.requestId, ok: true, workspace, cancelled: false };
        if (input.action === 'list-imports') answer.imports = await listImports(info.store, info.workspaceId);
      }
      if (window.connected) window.send({ id: input.requestId, answer });
    } catch (error) {
      if (window.connected) window.send({ id: input.requestId, error: error.message });
    }
  });
  t.after(() => { if (window.exitCode === null) window.kill(); });
  const code = await new Promise((done, reject) => {
    window.once('error', reject);
    window.once('close', done);
  });
  assert.equal(code, 0, output);
  for (const action of ['resolve.run', 'review.preview', 'manual.state', 'review.decide',
    'batch.plan', 'batch.apply', 'region.render', 'review.confirm-preview', 'review.readiness']) {
    assert.ok(actions.includes(action), action);
  }
  assert.equal(actions.filter(action => action === 'review.confirm-preview').length, 1);
  assert.equal(matchingConfirms.length, 2);
  const [first, retry] = matchingConfirms;
  assert.notEqual(first.requestId, retry.requestId);
  assert.deepEqual({ ...retry, requestId: first.requestId }, first);
  assert.equal(actions.filter(action => action === 'manual.state').length, 2,
    'only opening and the explicit refresh should restart the native manual draft reader');
  assert.match(confirmedPreviewDigest, /^[a-f0-9]{64}$/u);
  const readiness = await send(controller, { protocolVersion: 1, requestId: randomUUID(),
    workspaceId: info.workspaceId, action: 'review.readiness', expectedPreviewDigest: confirmedPreviewDigest });
  assert.ok(readiness.ok && readiness.result.ready, readiness.error?.code);
  assert.equal(readiness.result.previewDigest, confirmedPreviewDigest);
});
