import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, link, rename, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { writeSignatureLedger } from '../../tools/sensitive/signature-native-writer.mjs';
const record = () => {
  const value = { recordVersion: 'release-signature-v1', releaseId: randomUUID(), manifestDigest: 'a'.repeat(64),
    reviewer: 'lawyer-001', ruleSetVersion: 'sensitive-rules-v4', policyVersion: 'sensitive-policy-v2',
    reportDigest: 'b'.repeat(64), reportDocumentCount: 1, reportRefusedCount: 0, materialCount: 1,
    materialRoot: 'c'.repeat(64), signedAt: '2026-10-06T12:00:00Z', correlationId: randomUUID() };
  return { ...value, recordDigest: createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 32) };
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb05-native-signature-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const section = join(root, 'case', '04_审计与恢复'), outside = join(root, 'outside');
  await mkdir(section, { recursive: true }); await mkdir(outside);
  return { root, section, outside, target: join(section, 'release-signatures.jsonl') };
}
test('native signature control creates once, appends another version and refuses duplicates', async t => {
  const f = await fixture(t), first = record(), second = record();
  assert.equal(await writeSignatureLedger([first], f.target), 1);
  assert.equal(await writeSignatureLedger([second], f.target), 1);
  const original = await readFile(f.target);
  await assert.rejects(writeSignatureLedger([first], f.target), { code: 'SENSITIVE_SIGN_ALREADY_SIGNED' });
  assert.deepEqual(await readFile(f.target), original);
  assert.equal(original.toString().trim().split('\n').length, 2);
});
for (const attack of ['hardlink', 'junction', 'content-cas', 'first-create-collision']) {
  test(`native signature refuses ${attack} after the bound read without outside writes`, async t => {
    const f = await fixture(t), external = join(f.outside, 'release-signatures.jsonl');
    const old = Buffer.from(''); await writeFile(external, old);
    if (attack !== 'first-create-collision') await writeFile(f.target, old);
    let reached = false;
    await assert.rejects(writeSignatureLedger([record()], f.target, { afterRead: async () => {
      reached = true;
      if (attack === 'junction') { await rename(f.section, join(f.root, 'retired')); await symlink(f.outside, f.section, 'junction'); }
      if (attack === 'hardlink') { await rm(f.target); await link(external, f.target); }
      if (attack === 'content-cas') await writeFile(f.target, 'non-cooperative-write\n');
      if (attack === 'first-create-collision') await writeFile(f.target, 'rival\n');
    } }), error => ['PATH_LINK', 'PATH_CHANGED', 'PATH_COLLISION'].includes(error.code));
    assert.equal(reached, true);
    assert.deepEqual(await readFile(external), old);
    if (attack === 'content-cas') assert.equal(await readFile(f.target, 'utf8'), 'non-cooperative-write\n');
    if (attack === 'first-create-collision') assert.equal(await readFile(f.target, 'utf8'), 'rival\n');
    await rename(external, `${external}.closed`);
  });
}

test('direct native adapter refuses raw traversal before normalization erases it', async t => {
  const f = await fixture(t);
  const original = Buffer.from('preserve\n');
  await writeFile(f.target, original);
  const raw = `${join(f.root, 'case')}/02_Agent脱敏材料/../04_审计与恢复/release-signatures.jsonl`;
  await assert.rejects(writeSignatureLedger([record()], raw), { code: 'SENSITIVE_SIGN_TARGET_FORBIDDEN' });
  assert.deepEqual(await readFile(f.target), original);
});
