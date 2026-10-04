import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { buildContainer, bytesDigest, canonicalJson, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { IDEMPOTENCY_NAME } from '../../desktop/electron/case/idempotency-ledger.ts';
import { nativeSecretPrompt } from '../../desktop/electron/case/secret-prompt.ts';

async function recoveryFixture(t, collectSecret) {
  assert.equal(existsSync('desktop/electron/release/release-recovery-engine-session.ts'), true);
  const api = await import('../../desktop/electron/release/release-recovery-engine-session.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb04b-live-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'internal')); await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const { workspaceId } = await store.create(join(root, 'publish'), '恢复活会话合成案件');
  const caseRoot = join(root, 'internal', workspaceId), directory = join(caseRoot, '04_审计与恢复');
  const code = `import sys,json,base64
sys.path.insert(0,'python-core')
from desensitizer_core.sensitive import vault,passphrase
secret=bytearray(b'wb04b-native-synthetic-secret')
record=passphrase.salt_record(bytes(range(16)),params={'n':16,'r':1,'p':1})
master=passphrase.derive_master(secret,bytes(range(16)),'scrypt',record['params'])
v=vault.CaseVault('${workspaceId}',master,bytes(range(16,32)))
e=v.seal([{'token':'【姓名1】','categoryId':'name','values':['合成恢复甲']}])
print(json.dumps({'envelope':e,'receipt':v.receipt(e),'salt':base64.b64encode(passphrase.salt_file_bytes(record)).decode()},ensure_ascii=False))`;
  const seed = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X', 'utf8', '-B', '-c', code], { encoding: 'utf8', windowsHide: true }));
  const mapping = buildContainer({ action: 'vault.seal', operationId: randomUUID(), requestDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64), preStateDigest: null,
    payload: seed.envelope, resultPayload: seed.receipt, stableDigest: bytesDigest(Buffer.from(canonicalJson(seed.receipt))) });
  await writeFile(join(caseRoot, '03_实体与映射', 'mapping.json'), containerBytes(mapping));
  await writeFile(join(caseRoot, '03_实体与映射', 'vault-passphrase.json'), Buffer.from(seed.salt, 'base64'));
  let prompts = 0; const stages = [];
  const deps = { store, installRoot: process.cwd(), recoveryRoot: join(root, 'runtime-recovery'),
    caseController: { withReleasePointerScope: (id, body) => withCaseLock(caseRoot, broker => body({ broker, workspaceId: id, signal: new AbortController().signal })) },
    collectSecret: async signal => { prompts++; return collectSecret ? collectSecret(signal) : Buffer.from('wb04b-native-synthetic-secret'); },
    onStage: (stage, pid) => { stages.push({ stage, pid }); console.log(JSON.stringify({ stage, pid, at: new Date().toISOString() })); } };
  return { ...api, deps, workspaceId, caseRoot, directory, stages, prompts: () => prompts };
}
async function confirmedEngine(f, lifetime) {
  const engine = await f.openReleaseRecoveryEngineSession(f.deps, f.workspaceId, lifetime.signal);
  const confirmation = await engine.confirm({ protocolVersion: 1, action: 'recovery.confirm', workspaceId: f.workspaceId,
    requestId: randomUUID(), actor: 'lawyer-001', warningSha256: engine.warning.warningSha256,
    warningText: engine.warning.warningText }, lifetime.signal);
  return { engine, input: { protocolVersion: 1, action: 'recovery.run', workspaceId: f.workspaceId,
    requestId: randomUUID(), clientToken: randomUUID(), grantId: confirmation.grantId } };
}
test('one real native worker owns warning/confirmation/recovery through verified cleanup and stable replay', { timeout: 240000 }, async t => {
  const f = await recoveryFixture(t);
  const { deps, workspaceId, directory, stages, openReleaseRecoveryEngineSession, replayReleaseRecovery } = f;
  const lifetime = new AbortController();
  const engine = await openReleaseRecoveryEngineSession(deps, workspaceId, lifetime.signal);
  assert.equal(f.prompts(), 0);
  assert.equal(engine.warning.facts.length, 5);
  const confirmation = await engine.confirm({ protocolVersion: 1, action: 'recovery.confirm', workspaceId, requestId: randomUUID(), actor: 'lawyer-001',
    warningSha256: engine.warning.warningSha256, warningText: engine.warning.warningText }, lifetime.signal);
  assert.equal(f.prompts(), 0);
  const input = { protocolVersion: 1, action: 'recovery.run', workspaceId, requestId: randomUUID(), clientToken: randomUUID(), grantId: confirmation.grantId };
  const result = await engine.run(input, lifetime.signal);
  assert.equal(f.prompts(), 1); assert.equal(result.recordCount, 1); assert.equal(await engine.reclaim(), true);
  const before = await readFile(join(directory, 'recovered-mapping.json'));
  assert.equal(JSON.parse(before).payload.records[0].values[0], '合成恢复甲');
  assert.deepEqual(await replayReleaseRecovery(deps, { ...input, requestId: randomUUID() }), result);
  assert.deepEqual(await readFile(join(directory, 'recovered-mapping.json')), before);
  assert.equal(stages.filter(s => s.stage === 'started').length, 1);
  assert.ok(stages.find(s => s.stage === 'started').pid > 0);
  assert.equal(stages.at(-1).stage, 'cleaned');
  assert.equal((await readdir(directory)).includes('.path-lease.json'), false);
  for (const filename of ['audit-log.jsonl', IDEMPOTENCY_NAME]) {
    const raw = await readFile(join(directory, filename), 'utf8');
    assert.equal(raw.includes('合成恢复甲'), false); assert.equal(raw.includes('wb04b-native-synthetic-secret'), false);
  }
});

for (const mode of ['wrong password', 'cancel after consumption', 'mapping drift']) {
  test(`native recovery refuses ${mode} and reclaims every owned lease`, { timeout: 240000 }, async t => {
    const lifetime = new AbortController();
    const f = await recoveryFixture(t, mode === 'wrong password' ? async () => Buffer.from('incorrect-synthetic-secret')
      : mode === 'cancel after consumption' ? async signal => {
        setTimeout(() => lifetime.abort(), 350);
        return nativeSecretPrompt({ signal });
      } : undefined);
    const { engine, input } = await confirmedEngine(f, lifetime);
    try {
      if (mode === 'mapping drift') await writeFile(join(f.caseRoot, '03_实体与映射', 'mapping.json'), '{}\n');
      await assert.rejects(engine.run(input, lifetime.signal), error => error.code ===
        (mode === 'wrong password' ? 'SENSITIVE_RECOVERY_DECRYPT_FAILED'
          : mode === 'mapping drift' ? 'SENSITIVE_RECOVERY_INPUT_INVALID' : 'CANCELLED'));
    } finally { engine.cancel(); assert.equal(await engine.reclaim(), true); }
    assert.equal(f.prompts(), mode === 'mapping drift' ? 0 : 1);
    const names = await readdir(f.directory);
    for (const owned of ['recovered-mapping.json', '.recovered-mapping.json.staging', '.path-lease.json'])
      assert.equal(names.includes(owned), false, owned);
    assert.equal(f.stages.some(s => s.stage === 'staged'), false);
    const { caseRoot: checkedCaseRoot, publishRoot } = await f.deps.store.importContext(f.workspaceId);
    assert.equal(checkedCaseRoot, f.caseRoot);
    assert.equal((await readdir(publishRoot)).includes('recovered-mapping.json'), false);
  });
}
