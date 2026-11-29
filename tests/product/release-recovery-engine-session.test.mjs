import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rename, link, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { buildContainer, bytesDigest, canonicalJson, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { IDEMPOTENCY_NAME } from '../../desktop/electron/case/idempotency-ledger.ts';
import { nativeSecretPrompt } from '../../desktop/electron/case/secret-prompt.ts';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';
import { createRuntimePrivacy } from './wb05-runtime-privacy.mjs';
import { createReleaseBridge } from '../../desktop/shared/release-client.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

async function recoveryFixture(t, collectSecret, storageVersion = 1) {
  assert.equal(existsSync('desktop/electron/release/release-recovery-engine-session.ts'), true);
  const api = await import('../../desktop/electron/release/release-recovery-engine-session.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb04b-live-recovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'internal')); await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(join(root, 'internal'), '0.1.0');
  const { workspaceId } = await (storageVersion===2?store.createV2(join(root,'publish'),'恢复活会话合成案件'):store.create(join(root, 'publish'), '恢复活会话合成案件'));
  const caseRoot = join(root, 'internal', workspaceId), directory = join(caseRoot, '04_审计与恢复');
  const privacy = createRuntimePrivacy({ secrets: ['wb04b-native-synthetic-secret', 'incorrect-synthetic-secret'],
    content: ['合成恢复甲'] });
  const privacyWitness = privacy.observeNativeHost(t, NativeHostTransport);
  const checkPrivacy = async () => {
    assert.ok(privacyWitness.hostCount > 0);
    privacyWitness.check();
    await privacy.checkTree('case-metadata', caseRoot, { allowContentPaths: [join(directory, 'recovered-mapping.json')] });
    await privacy.checkTree('runtime-recovery', join(root, 'runtime-recovery'), { allowMissing: true });
    await privacy.checkTree('publication', join(root, 'publish'));
    privacy.emitReport();
  };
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
  const storage=storageVersion===2?await store.storageContext(workspaceId):undefined,mappingToken=randomUUID();
  if(storage){const {commitReplace}=await import('../../desktop/electron/case/commit-store.ts');
    await withCaseLock(caseRoot,async broker=>assert.equal((await commitReplace(broker,{caseRoot,workspaceId,action:'vault.seal',
      token:mappingToken,requestId:randomUUID(),requestDigest:'a'.repeat(64),body:async()=>({inputDigest:'b'.repeat(64),
       stableDigest:bytesDigest(Buffer.from(canonicalJson(seed.receipt))),payload:seed.envelope,resultPayload:seed.receipt})})).kind,'committed'),storage);
  }else await writeFile(join(caseRoot, '03_实体与映射', 'mapping.json'), containerBytes(mapping));
  await writeFile(join(caseRoot, '03_实体与映射', 'vault-passphrase.json'), Buffer.from(seed.salt, 'base64'));
  let prompts = 0; const stages = [];
  const deps = { store, installRoot: process.cwd(), recoveryRoot: join(root, 'runtime-recovery'),
    caseController: { withReleasePointerScope: (id, body) => withCaseLock(caseRoot, broker => body({ broker, workspaceId: id, signal: new AbortController().signal }),storage) },
    collectSecret: async signal => { prompts++; return collectSecret ? collectSecret(signal) : Buffer.from('wb04b-native-synthetic-secret'); },
    onStage: (stage, pid) => { stages.push({ stage, pid }); console.log(JSON.stringify({ stage, pid, at: new Date().toISOString() })); } };
  return { ...api, deps, workspaceId, caseRoot, directory, stages, privacy, privacyWitness, checkPrivacy,mappingToken,
    prompts: () => prompts };
}

test('WB05 v2 recovery cannot reuse a token owned by an activated container',async t=>{
  const f=await recoveryFixture(t,undefined,2);
  await assert.rejects(f.replayReleaseRecovery(f.deps,{protocolVersion:1,action:'recovery.run',workspaceId:f.workspaceId,
    requestId:randomUUID(),clientToken:f.mappingToken,grantId:randomUUID()}),{code:'IDEMPOTENCY_TOKEN_REUSED'});
  assert.equal(f.prompts(),0);
});

test('WB05 v2 live recovery authenticates activated ciphertext and replays private output', {timeout:240000},async t=>{
  const f=await recoveryFixture(t,undefined,2),signal=new AbortController().signal;
  const { createCaseController } = await import('../../desktop/electron/case/case-controller.ts');
  const { CaseSessionRegistry } = await import('../../desktop/electron/case/session-registry.ts');
  const { restoreArtifactText } = await import('../../desktop/electron/restore/artifact.ts');
  const session = new CaseSessionRegistry();
  await session.switchTo(f.workspaceId, { prepare: async () => {} });
  const cases = createCaseController({ ...f.deps, session });
  const restore = () => cases.withReleasePointerScope(f.workspaceId, async scope =>
    restoreArtifactText('经办：【姓名1】', await cases.artifactRestorePairs(scope)));
  const unopened = new CaseSessionRegistry(), initial = unopened.snapshot();
  assert.equal(initial.workspaceId, null);
  const history = createCaseController({ ...f.deps, session: unopened });
  const historyRestore = () => history.withArtifactRestoreMapping(f.workspaceId, async pairs =>
    restoreArtifactText('经办：【姓名1】', pairs));
  assert.deepEqual(await history.readArtifactRestoreState(f.workspaceId), { status: 'needs-unlock', tokenCount: 0 });
  await assert.rejects(historyRestore(), { code: 'UNLOCK_REQUIRED' });
  await assert.rejects(restore(), { code: 'UNLOCK_REQUIRED' });
  await assert.rejects(readFile(join(f.caseRoot,'03_实体与映射/mapping.json')),{code:'ENOENT'});
  const engine=await f.openReleaseRecoveryEngineSession(f.deps,f.workspaceId,signal);
  const confirmed=await engine.confirm({protocolVersion:1,action:'recovery.confirm',workspaceId:f.workspaceId,requestId:randomUUID(),
    actor:'synthetic',warningSha256:engine.warning.warningSha256,warningText:engine.warning.warningText},signal);
  const input={protocolVersion:1,action:'recovery.run',workspaceId:f.workspaceId,requestId:randomUUID(),clientToken:randomUUID(),grantId:confirmed.grantId};
  const result=await engine.run(input,signal);assert.equal(result.recordCount,1);assert.equal(await engine.reclaim(),true);
  assert.deepEqual(await f.replayReleaseRecovery(f.deps,{...input,requestId:randomUUID()}),result);
  const raw=await readFile(join(f.directory,'recovered-mapping.json'));assert.equal(JSON.parse(raw).payload.records[0].values[0],'合成恢复甲');
  assert.deepEqual(await restore(), { restoredText:'经办：合成恢复甲', count:1, unmatched:[], ambiguous:[] });
  assert.deepEqual(await history.readArtifactRestoreState(f.workspaceId), { status: 'ready', tokenCount: 1 });
  assert.deepEqual(await historyRestore(), { restoredText: '经办：合成恢复甲', count: 1, unmatched: [], ambiguous: [] });
  assert.deepEqual(unopened.snapshot(), initial);
  assert.equal(f.prompts(),1);
  await f.checkPrivacy();
});

test('Main recovery refuses actual mapping and salt replacements before starting a worker or prompt', async t => {
  for (const filename of ['mapping.json', 'vault-passphrase.json']) {
    for (const attack of ['hardlink', 'junction']) {
      await t.test(`${filename} ${attack}`, async sub => {
        const f = await recoveryFixture(sub, async () => { throw Error('MUST_NOT_PROMPT'); });
        const section = join(f.caseRoot, '03_实体与映射'), target = join(section, filename);
        const outside = join(f.caseRoot, 'outside'); await mkdir(outside);
        const external = join(outside, filename), bytes = await readFile(target);
        await writeFile(external, bytes);
        const read = NativePathBroker.prototype.read;
        let reached = false;
        NativePathBroker.prototype.read = async function(path, ...args) {
          if (path === target && !reached) {
            if (attack === 'hardlink') { await rm(target); await link(external, target); }
            else { await rename(section, `${section}.retired`); await symlink(outside, section, 'junction'); }
            reached = true;
          }
          return read.call(this, path, ...args);
        };
        try {
          await assert.rejects(f.openReleaseRecoveryEngineSession(f.deps, f.workspaceId,
            new AbortController().signal), error => {
              f.privacy.checkValue('main-recovery-path-refusal', error);
              return ['PATH_LINK', 'PATH_CHANGED'].includes(error.code);
            });
        } finally { NativePathBroker.prototype.read = read; }
        assert.equal(reached, true);
        assert.equal(f.prompts(), 0);
        assert.deepEqual(f.stages, []);
        assert.deepEqual(await readFile(external), bytes);
        await withCaseLock(f.caseRoot, async () => {});
      });
    }
  }
});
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
  f.privacy.checkValue('main-result', result);
  const bridge = createReleaseBridge(async (_channel, request) => ({ protocolVersion: 1,
    requestId: request.requestId, ok: true, result }));
  const ipcReply = await bridge.request(input);
  assert.equal(ipcReply.ok, true); f.privacy.checkValue('ipc-recovery-result', ipcReply);
  assert.equal(f.prompts(), 1); assert.equal(result.recordCount, 1); assert.equal(await engine.reclaim(), true);
  const before = await readFile(join(directory, 'recovered-mapping.json'));
  assert.equal(JSON.parse(before).payload.records[0].values[0], '合成恢复甲');
  const replay = await replayReleaseRecovery(deps, { ...input, requestId: randomUUID() });
  f.privacy.checkValue('main-replay', replay);
  assert.deepEqual(replay, result);
  assert.deepEqual(await readFile(join(directory, 'recovered-mapping.json')), before);
  assert.equal(stages.filter(s => s.stage === 'started').length, 1);
  assert.ok(stages.find(s => s.stage === 'started').pid > 0);
  assert.equal(stages.at(-1).stage, 'cleaned');
  assert.equal((await readdir(directory)).includes('.path-lease.json'), false);
  for (const filename of ['audit-log.jsonl', IDEMPOTENCY_NAME]) {
    const raw = await readFile(join(directory, filename), 'utf8');
    assert.equal(raw.includes('合成恢复甲'), false); assert.equal(raw.includes('wb04b-native-synthetic-secret'), false);
  }
  assert.equal(f.privacyWitness.secretSends, 1);
  await f.checkPrivacy();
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
      await assert.rejects(engine.run(input, lifetime.signal), error => {
        f.privacy.checkValue('main-refusal', error);
        return error.code === (mode === 'wrong password' ? 'SENSITIVE_RECOVERY_DECRYPT_FAILED'
          : mode === 'mapping drift' ? 'SENSITIVE_RECOVERY_INPUT_INVALID' : 'CANCELLED');
      });
    } finally { engine.cancel(); assert.equal(await engine.reclaim(), true); }
    assert.equal(f.prompts(), mode === 'mapping drift' ? 0 : 1);
    const names = await readdir(f.directory);
    for (const owned of ['recovered-mapping.json', '.recovered-mapping.json.staging', '.path-lease.json'])
      assert.equal(names.includes(owned), false, owned);
    assert.equal(f.stages.some(s => s.stage === 'staged'), false);
    const { caseRoot: checkedCaseRoot, publishRoot } = await f.deps.store.importContext(f.workspaceId);
    assert.equal(checkedCaseRoot, f.caseRoot);
    assert.equal((await readdir(publishRoot)).includes('recovered-mapping.json'), false);
    await f.checkPrivacy();
  });
}

test('native recovery cancellation after plaintext staging removes the uncommitted artifact without exposing its values',
  { timeout: 240000 }, async t => {
    const lifetime = new AbortController();
    const secret = Buffer.from('wb04b-native-synthetic-secret');
    const f = await recoveryFixture(t, async () => secret);
    const previousStage = f.deps.onStage;
    let staged = false;
    f.deps.onStage = (stage, pid) => {
      previousStage(stage, pid);
      if (stage === 'staged') {
        const bytes = readFileSync(join(f.directory, '.recovered-mapping.json.staging'));
        assert.ok(bytes.includes(Buffer.from('合成恢复甲')));
        f.privacy.checkBytes('authorized-staging', bytes, { allowContent: true });
        staged = true; lifetime.abort();
      }
    };
    const { engine, input } = await confirmedEngine(f, lifetime);
    try {
      await assert.rejects(engine.run(input, lifetime.signal), error => {
        f.privacy.checkValue('main-staged-cancel', error);
        return error.code === 'CANCELLED';
      });
    } finally { engine.cancel(); assert.equal(await engine.reclaim(), true); }
    assert.equal(staged, true, 'the cancellation must occur after real plaintext staging');
    assert.equal(f.privacyWitness.secretSends, 1);
    assert.ok(secret.every(byte => byte === 0));
    const names = await readdir(f.directory);
    for (const name of ['recovered-mapping.json', '.recovered-mapping.json.staging', '.path-lease.json'])
      assert.equal(names.includes(name), false, name);
    assert.equal(f.stages.at(-1).stage, 'cleaned');
    await f.checkPrivacy();
  });
