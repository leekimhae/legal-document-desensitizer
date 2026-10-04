import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { cleanupReleasePlanJob, verifyReleasePlanJob } from '../../desktop/electron/release/plan-job-cleanup.ts';

const root = 'C:\\cases\\case-1';
const jobId = '6a2f1d42-bba2-4f18-97e8-bab58fb49840';
const job = join(root, '02_解析中间产物', jobId);
const identity = '12345678:1234567890abcdef';

function fixture(packagePath = join(job, 'publish-safe-text')) {
  const calls = [];
  const broker = {
    async inspect(path, check) {
      calls.push(['inspect', path, check]);
      return { identity: path === root ? identity : '87654321:abcdef0123456789',
        directory: true, bytes: 0, readonly: false };
    },
    async remove(path, check) { calls.push(['remove', path, check]); },
  };
  return { broker, calls, reference: { packagePath,
    jobIdentity: '87654321:abcdef0123456789' } };
}

test('plan job is removed by native identity while the case lock is held', async () => {
  const f = fixture();
  await cleanupReleasePlanJob(f.broker, root, f.reference);
  assert.deepEqual(f.calls.at(-1), ['remove', job, { anchor: root,
    anchorIdentity: identity, identity: f.reference.jobIdentity }]);
});

test('plan cleanup refuses a path outside the fixed internal job layout', async () => {
  for (const path of [join(root, '02_解析中间产物', 'other', jobId,
    'publish-safe-text'), join(root, '02_Agent脱敏材料', jobId, 'publish-safe-text'),
  join(root, '02_解析中间产物', '..', 'publish-safe-text')]) {
    const f = fixture(path);
    await assert.rejects(cleanupReleasePlanJob(f.broker, root, f.reference),
      { code: 'ISOLATION_REQUIRED' });
    assert.equal(f.calls.some(([op]) => op === 'remove'), false);
  }
});

test('changed job identity cannot trigger removal', async () => {
  const f = fixture();
  f.reference.jobIdentity = identity;
  await assert.rejects(cleanupReleasePlanJob(f.broker, root, f.reference),
    { code: 'ISOLATION_REQUIRED' });
  assert.equal(f.calls.some(([op]) => op === 'remove'), false);
});

test('a rejected safe text package removes its allocated job before returning the refusal', async () => {
  const f = fixture();
  const refusal = Object.assign(Error('stale'), { code: 'SENSITIVE_RELEASE_PLAN_STALE' });
  await assert.rejects(verifyReleasePlanJob(f.broker, root, {
    outputDirectory: job, outputIdentity: f.reference.jobIdentity,
  }, async () => { throw refusal; }), (error) => error === refusal);
  assert.deepEqual(f.calls.at(-1), ['remove', job, { anchor: root,
    anchorIdentity: identity, identity: f.reference.jobIdentity }]);
});

test('a failed cleanup overrides a package refusal with isolation required', async () => {
  const f = fixture();
  f.broker.remove = async () => { throw Error('blocked'); };
  await assert.rejects(verifyReleasePlanJob(f.broker, root, {
    outputDirectory: job, outputIdentity: f.reference.jobIdentity,
  }, async () => { throw Error('package invalid'); }), { code: 'ISOLATION_REQUIRED' });
});

test('a verified job remains available for the publication callback to consume', async () => {
  const f = fixture();
  const result = await verifyReleasePlanJob(f.broker, root, {
    outputDirectory: job, outputIdentity: f.reference.jobIdentity,
  }, async () => 'verified');
  assert.equal(result, 'verified');
  assert.equal(f.calls.some(([operation]) => operation === 'remove'), false);
});
