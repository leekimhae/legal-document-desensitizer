import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { PUBLISH_MAX_FILE_BYTES, PUBLISH_STAGE_ENTRY_TOO_LARGE,
  PUBLISH_STAGE_TOO_MANY_ENTRIES } from '../../desktop/shared/atomic-release-contract.ts';
import { bindSafePages } from '../../desktop/electron/release/safe-page-package.ts';

const CASE_ROOT = 'C:\\synthetic-case';
const ID = '12345678:1234567890abcdef';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function brokerWithPages(files) {
  const seen = [];
  return { seen,
    async inspect(path, check = {}) {
      seen.push({ op: 'inspect', path, check });
      const body = files.get(path);
      return { identity: ID, directory: body === undefined, readonly: false,
        bytes: body?.length ?? 0 };
    },
    async hash(path, check = {}) {
      seen.push({ op: 'hash', path, check });
      const body = files.get(path);
      if (body === undefined) throw Error('missing');
      return sha(body);
    },
  };
}

test('page references come only from fixed safe-PNG names and native bytes', async () => {
  const data = Buffer.from('synthetic PNG bytes');
  const digest = sha(data);
  const file = join(CASE_ROOT, '05_发布暂存', 'regions', 'pages', `${digest}.png`);
  const broker = brokerWithPages(new Map([[file, data]]));
  const pages = await bindSafePages(broker, CASE_ROOT,
    [{ sha256: digest, bytes: data.length }, { sha256: digest, bytes: data.length }], 2);
  assert.deepEqual(pages, [{ sha256: digest, bytes: data.length, identity: ID }]);
  assert.equal(broker.seen.filter((item) => item.op === 'hash').length, 1);
  assert.equal(broker.seen.find((item) => item.op === 'hash').path, file);
  assert.equal(broker.seen.find((item) => item.op === 'hash').check.identity, ID);
});

test('the existing 1 MiB and 512-entry publish limits fail early by name', async () => {
  const broker = brokerWithPages(new Map());
  await assert.rejects(bindSafePages(broker, CASE_ROOT,
    [{ sha256: 'a'.repeat(64), bytes: PUBLISH_MAX_FILE_BYTES + 1 }], 2),
  (error) => error.code === PUBLISH_STAGE_ENTRY_TOO_LARGE);
  await assert.rejects(bindSafePages(broker, CASE_ROOT,
    Array.from({ length: 511 }, (_, i) => ({
      sha256: i.toString(16).padStart(64, '0'), bytes: 1 })), 2),
  (error) => error.code === PUBLISH_STAGE_TOO_MANY_ENTRIES);
  assert.equal(broker.seen.length, 0, 'budget refusal happens before disk traversal');
});

test('a forged manifest length, digest or shared-hash conflict refuses', async () => {
  const data = Buffer.from('safe-page');
  const digest = sha(data);
  const file = join(CASE_ROOT, '05_发布暂存', 'regions', 'pages', `${digest}.png`);
  const broker = brokerWithPages(new Map([[file, data]]));
  for (const bad of [
    [{ sha256: digest, bytes: data.length + 1 }],
    [{ sha256: 'f'.repeat(64), bytes: data.length }],
    [{ sha256: digest, bytes: data.length }, { sha256: digest, bytes: data.length + 1 }],
  ]) {
    await assert.rejects(bindSafePages(broker, CASE_ROOT, bad, 2),
      (error) => error.code === 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT');
  }
});
