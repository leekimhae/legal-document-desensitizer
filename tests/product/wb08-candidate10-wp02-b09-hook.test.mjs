import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const JOB_SRC = readFileSync(resolve(ROOT, 'desktop/electron/release/protected-material-job.ts'), 'utf8');
const SESSION_SRC = readFileSync(resolve(ROOT, 'desktop/electron/release/release-access-engine-session.ts'), 'utf8');

test('WP-02: ReleaseAccessEngineDeps exposes typed fail-closed onBeforeHostPrepare pre-ACL observation hook', () => {
  assert.match(SESSION_SRC, /export interface ProtectedMaterialJobPreAclSnapshot/);
  assert.match(SESSION_SRC, /phase:\s*'before-host-prepare'/);
  assert.match(SESSION_SRC, /onBeforeHostPrepare\?:/);
});

test('WP-02: runProtectedMaterialJob invokes onBeforeHostPrepare after job/lease creation and strictly before host.prepare and ACL apply', () => {
  const leaseIdx = JOB_SRC.indexOf('createControlledMaterialLease(');
  const hookIdx = JOB_SRC.indexOf('deps.onBeforeHostPrepare(');
  const hostIdx = JOB_SRC.indexOf('new NativeHostTransport(');
  const prepareIdx = JOB_SRC.indexOf("type:'host.prepare'");
  const applyIdx = JOB_SRC.indexOf('lease.apply(sid)');

  assert.ok(leaseIdx > 0, 'createControlledMaterialLease must exist');
  assert.ok(hookIdx > leaseIdx, 'onBeforeHostPrepare must run after jobId & lease creation');
  assert.ok(hostIdx > hookIdx, 'NativeHostTransport must be created only after onBeforeHostPrepare completes');
  assert.ok(prepareIdx > hostIdx, 'host.prepare must be sent after NativeHostTransport creation');
  assert.ok(applyIdx > hookIdx, 'ACL lease.apply(sid) must happen strictly after onBeforeHostPrepare');

  // Must re-check abort after awaiting observation hook and never pass document bytes to hook
  const betweenHookAndHost = JOB_SRC.slice(hookIdx, hostIdx);
  assert.match(betweenHookAndHost, /scope\.signal\.aborted/);
  assert.equal(/\bbytes\b/.test(betweenHookAndHost), false, 'pre-ACL hook must never receive raw document bytes');
});
