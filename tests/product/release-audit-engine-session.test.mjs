import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rename, link, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { CASE_ARTIFACTS, withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { buildContainer, containerBytes, bytesDigest, canonicalJson } from '../../desktop/electron/case/commit-container.ts';
import { NativeHostTransport } from '../../desktop/electron/sidecar/host-transport.ts';
import { createReleaseAuditController } from '../../desktop/electron/release/release-audit-controller.ts';
import { createReleaseBridge } from '../../desktop/shared/release-client.ts';
import { createRuntimePrivacy } from './wb05-runtime-privacy.mjs';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

const longSyntheticSecret = 'wb04b-audit-' + 'a'.repeat(256);
async function fixture(t, syntheticSecret = 'wb04b-audit-synthetic-secret', storageVersion = 1) {
  assert.equal(existsSync('desktop/electron/release/release-audit-engine-session.ts'), true);
  const api = await import('../../desktop/electron/release/release-audit-engine-session.ts');
  const root = await mkdtemp(join(tmpdir(), 'wb04b-audit-job-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const internal = join(root, 'internal'); await mkdir(internal); await mkdir(join(root, 'publish'));
  const store = new WorkspaceStore(internal, '0.1.0');
  const { workspaceId } = await (storageVersion===2?store.createV2(join(root,'publish'),'合成映射审计'):store.create(join(root, 'publish'), '合成映射审计'));
  const caseRoot = join(internal, workspaceId), directory = join(caseRoot, '04_审计与恢复');
  const privacy = createRuntimePrivacy({ secrets: [syntheticSecret, 'wb05-audit-wrong-password'],
    content: ['合成映射审计甲', 'private-body', 'WB05_EXCEPTION_PRIVATE', '13812345678'] });
  const privacyWitness = privacy.observeNativeHost(t, NativeHostTransport);
  const checkPrivacy = async ({ allowContentPaths = [] } = {}) => {
    privacyWitness.check();
    await privacy.checkTree('case-metadata', caseRoot, { allowContentPaths });
    await privacy.checkTree('runtime-recovery', join(root, 'runtime-recovery'), { allowMissing: true });
    await privacy.checkTree('publication', join(root, 'publish'));
    privacy.emitReport();
  };
  const seed = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X', 'utf8', '-B', '-c', `import sys,json,base64
sys.path.insert(0,'python-core')
from desensitizer_core.sensitive import vault,passphrase,audit
r=passphrase.salt_record(bytes(range(16)),params={'n':16,'r':1,'p':1})
k=passphrase.derive_master(bytearray(b'${syntheticSecret}'),bytes(range(16)),'scrypt',r['params'])
v=vault.CaseVault('${workspaceId}',k,bytes(range(16,32)))
e=v.seal([{'token':'【姓名1】','categoryId':'name','values':['合成映射审计甲']}])
entry=audit.entry('${workspaceId}','lawyer-001','mapping-verified','succeeded','2026-10-04T01:00:00.123456Z','request-1')[0]
print(json.dumps({'envelope':e,'receipt':v.receipt(e),'salt':base64.b64encode(passphrase.salt_file_bytes(r)).decode(),'entry':entry},ensure_ascii=False))`], { encoding: 'utf8', windowsHide: true }));
  const mappingBytes=containerBytes(buildContainer({ action: 'vault.seal',
    operationId: randomUUID(), requestDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64), preStateDigest: null,
    payload: seed.envelope, resultPayload: seed.receipt, stableDigest: bytesDigest(Buffer.from(canonicalJson(seed.receipt))) }));
  const storage=storageVersion===2?await store.storageContext(workspaceId):undefined;
  if(storage){const {commitReplace}=await import('../../desktop/electron/case/commit-store.ts');
    await withCaseLock(caseRoot,async broker=>assert.equal((await commitReplace(broker,{caseRoot,workspaceId,action:'vault.seal',
      token:randomUUID(),requestId:randomUUID(),requestDigest:'a'.repeat(64),body:async()=>({inputDigest:'b'.repeat(64),
        stableDigest:bytesDigest(Buffer.from(canonicalJson(seed.receipt))),payload:seed.envelope,resultPayload:seed.receipt})})).kind,'committed'),storage);
  }else await writeFile(join(caseRoot, '03_实体与映射/mapping.json'),mappingBytes);
  await writeFile(join(caseRoot, '03_实体与映射/vault-passphrase.json'), Buffer.from(seed.salt, 'base64'));
  const deps = { store, installRoot: process.cwd(), recoveryRoot: join(root, 'runtime-recovery'),
    caseController: { withReleasePointerScope: (id, body) => withCaseLock(caseRoot, broker => body({ broker, workspaceId: id, signal: new AbortController().signal }),storage) } };
  const request = action => ({ protocolVersion: 1, requestId: randomUUID(), action, workspaceId });
  return { ...api, deps, caseRoot, directory, seed, request, privacy, privacyWitness, checkPrivacy };
}

test('WB05 v2 actual audit calculation uses activated encrypted bytes without mapping.json', {timeout:240000},async t=>{
  const secret='wb04b-audit-synthetic-secret',f=await fixture(t,secret,2);
  f.deps.collectSecret=async()=>Buffer.from(secret);
  await assert.rejects(readFile(join(f.caseRoot,'03_实体与映射/mapping.json')),{code:'ENOENT'});
  const result=await f.runReleaseAuditVerify(f.deps,f.request('audit.verify'),new AbortController().signal);
  assert.deepEqual(result,{ok:true,claims:{tokens:null,envelope:true,binding:true},issues:[]});
  await f.checkPrivacy();
});

test('Main audit, mapping, salt and resolution reads refuse actual replacements before returning private content', async t => {
  for (const relative of ['04_审计与恢复/audit-log.jsonl', '03_实体与映射/mapping.json',
    '03_实体与映射/vault-passphrase.json', CASE_ARTIFACTS['resolve.run']]) {
    for (const attack of ['hardlink', 'junction']) {
      await t.test(`${relative} ${attack}`, async sub => {
        const f = await fixture(sub);
        const target = join(f.caseRoot, ...relative.split('/'));
        const auditRead = relative.endsWith('audit-log.jsonl');
        if (auditRead) await writeFile(target, canonicalJson(f.seed.entry) + '\n');
        if (relative.includes('/resolve/')) {
          await mkdir(join(f.directory, 'resolve'), { recursive: true });
          await writeFile(target, 'synthetic-resolution-input');
        }
        const outside = join(f.caseRoot, 'outside'); await mkdir(outside);
        const filename = relative.split('/').at(-1), external = join(outside, filename);
        const bytes = await readFile(target); await writeFile(external, bytes);
        const read = NativePathBroker.prototype.read;
        let reached = false, calculations = 0;
        f.deps.calculation = async () => { calculations++; throw Error('MUST_NOT_START'); };
        f.deps.collectSecret = async () => { throw Error('MUST_NOT_PROMPT'); };
        NativePathBroker.prototype.read = async function(path, ...args) {
          if (path === target && !reached) {
            if (attack === 'hardlink') { await rm(target); await link(external, target); }
            else {
              const parent = join(target, '..');
              await rename(parent, `${parent}.retired`);
              await symlink(outside, parent, 'junction');
            }
            reached = true;
          }
          return read.call(this, path, ...args);
        };
        try {
          await assert.rejects((auditRead ? f.runReleaseAuditRead : f.runReleaseAuditVerify)(
            f.deps, f.request(auditRead ? 'audit.read' : 'audit.verify'), new AbortController().signal), error => {
              f.privacy.checkValue('main-read-path-refusal', error);
              return ['PATH_LINK', 'PATH_CHANGED'].includes(error.code);
            });
        } finally { NativePathBroker.prototype.read = read; }
        assert.equal(reached, true, 'actual replacement must precede the real native read');
        assert.equal(calculations, 0);
        assert.deepEqual(await readFile(external), bytes);
        await withCaseLock(f.caseRoot, async () => {});
      });
    }
  }
});
test('Main refuses malformed, foreign and sensitive audit rows before calculation without rewriting them', async t => {
  const f = await fixture(t); let calculations = 0;
  f.deps.calculation = async () => { calculations++; throw Error('MUST_NOT_START'); };
  const path = join(f.directory, 'audit-log.jsonl'), signal = new AbortController().signal;
  assert.deepEqual(await f.runReleaseAuditRead(f.deps, f.request('audit.read'), signal), { entries: [], total: 0, truncated: false });
  const unsafe = { ...f.seed.entry, actor: '13812345678' };
  const { entryDigest: _old, ...body } = unsafe;
  unsafe.entryDigest = bytesDigest(Buffer.from(canonicalJson(body))).slice(0, 32);
  for (const raw of [Buffer.from('{'), Buffer.from(canonicalJson({ ...f.seed.entry, documentText: 'private-body' }) + '\n'),
    Buffer.from(canonicalJson({ ...f.seed.entry, caseId: 'other-case' }) + '\n'), Buffer.from(canonicalJson(unsafe) + '\n')]) {
    await writeFile(path, raw);
    await assert.rejects(f.runReleaseAuditRead(f.deps, f.request('audit.read'), signal), error => {
      f.privacy.checkValue('main-audit-refusal', error);
      return /^SENSITIVE_AUDIT_/u.test(error.code);
    });
    assert.equal((await readFile(path)).equals(raw), true);
  }
  assert.equal(calculations, 0);
  // The exact refused source log retains the attack bytes; only this input may
  // contain them. Passwords remain forbidden even on this allowed content path.
  await f.checkPrivacy({ allowContentPaths: [path] });
});
test('a successful-looking empty engine projection cannot hide existing audit rows', async t => {
  const f = await fixture(t);
  await writeFile(join(f.directory, 'audit-log.jsonl'), canonicalJson(f.seed.entry) + '\n');
  f.deps.calculation = async () => ({ entries: [], total: 0, truncated: false });
  await assert.rejects(f.runReleaseAuditRead(f.deps, f.request('audit.read'), new AbortController().signal), { code: 'INVALID_RESPONSE' });
});
test('mapping drift during secret collection refuses calculation and zeroes the collected buffer', async t => {
  const f = await fixture(t); let calls = 0;
  const secret = Buffer.from('wb04b-audit-synthetic-secret');
  f.deps.collectSecret = async () => { await writeFile(join(f.caseRoot, '03_实体与映射/mapping.json'), '{}\n'); return secret; };
  f.deps.calculation = async () => { calls++; throw Error('MUST_NOT_START'); };
  await assert.rejects(f.runReleaseAuditVerify(f.deps, f.request('audit.verify'), new AbortController().signal), { code: 'SENSITIVE_INTEGRITY_INPUT_INVALID' });
  assert.equal(calls, 0); assert.ok(secret.every(byte => byte === 0));
  await f.checkPrivacy();
});
test('native audit prompt cancellation starts no calculation and preserves the mapping', async t => {
  const f = await fixture(t), path = join(f.caseRoot, '03_实体与映射/mapping.json');
  const before = await readFile(path); let calls = 0;
  f.deps.calculation = async () => { calls++; throw Error('MUST_NOT_START'); };
  const driver = spawn('.runtime/python/python.exe', ['-X', 'utf8', '-B', 'tools/acceptance/answer-secret-prompt.py',
    '--mode', 'cancel', '--timeout-ms', '8000'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; driver.stderr.on('data', chunk => { err += chunk; }); driver.stdout.resume();
  const driverExit = new Promise(resolve => driver.on('close', resolve));
  await assert.rejects(f.runReleaseAuditVerify(f.deps, f.request('audit.verify'), new AbortController().signal), error => {
    f.privacy.checkValue('main-audit-cancel', error); return error.code === 'CANCELLED';
  });
  assert.equal(await driverExit, 0); assert.equal(err, ''); assert.equal(calls, 0);
  assert.equal((await readFile(path)).equals(before), true); assert.equal(existsSync(f.deps.recoveryRoot), false);
  await f.checkPrivacy();
});
test('actual Native audit reads bounded records and verifies the mapping through the real prompt without a recovery grant', { timeout: 240000 }, async t => {
  const f = await fixture(t, longSyntheticSecret), stages = [];
  f.deps.onStage = (stage, pid) => { stages.push({ stage, pid }); console.log(JSON.stringify({ stage, pid, at: new Date().toISOString() })); };
  const path = join(f.directory, 'audit-log.jsonl');
  const raw = Buffer.from((canonicalJson(f.seed.entry) + '\n').repeat(3)); await writeFile(path, raw);
  const signal = new AbortController().signal;
  const read = await f.runReleaseAuditRead(f.deps, { ...f.request('audit.read'), limit: 2 }, signal);
  f.privacy.checkValue('main-audit-read', read);
  assert.deepEqual(read, { entries: [f.seed.entry, f.seed.entry], total: 3, truncated: true });
  const driver = spawn('.runtime/python/python.exe', ['-X', 'utf8', '-B', 'tools/acceptance/answer-secret-prompt.py',
    '--mode', 'answer', '--timeout-ms', '8000', '--text', longSyntheticSecret], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = ''; driver.stdout.on('data', chunk => { out += chunk; }); driver.stderr.on('data', chunk => { err += chunk; });
  const driverExit = new Promise(resolve => driver.on('close', resolve));
  const result = await f.runReleaseAuditVerify(f.deps, f.request('audit.verify'), signal);
  f.privacy.checkValue('main-audit-verify', result);
  assert.equal(await driverExit, 0); assert.equal(err, ''); assert.equal(out.includes(longSyntheticSecret), false);
  assert.deepEqual(result, { ok: true, claims: { tokens: null, envelope: true, binding: true }, issues: [] });
  const controller = createReleaseAuditController({ read: async () => read, verify: async () => result });
  const bridge = createReleaseBridge(async (_channel, input) =>
    controller[input.action === 'audit.read' ? 'read' : 'verify'](input, () => true, signal));
  for (const action of ['audit.read', 'audit.verify']) {
    const reply = await bridge.request(f.request(action));
    assert.equal(reply.ok, true); f.privacy.checkValue(`ipc-${action}`, reply);
  }
  assert.equal(JSON.stringify(result).includes('合成映射审计甲'), false);
  assert.equal((await readFile(path)).equals(raw), true);
  assert.equal(stages.filter(stage => stage.stage === 'started').length, 2);
  assert.ok(stages.filter(stage => stage.stage === 'started').every(stage => stage.pid > 0));
  assert.equal(stages.filter(stage => stage.stage === 'cleaned').length, 2);
  assert.deepEqual(await readdir(f.deps.recoveryRoot), []);
  assert.equal((await readdir(f.directory)).includes('.path-lease.json'), false);
  assert.equal(f.privacyWitness.hostCount, 2); assert.equal(f.privacyWitness.secretSends, 1);
  await f.checkPrivacy();
});

test('actual Native audit wrong password returns only named integrity claims and cleans its runtime', { timeout: 240000 }, async t => {
  const f = await fixture(t);
  const secret = Buffer.from('wb05-audit-wrong-password');
  f.deps.collectSecret = async () => secret;
  const before = await readFile(join(f.caseRoot, '03_实体与映射/mapping.json'));
  const result = await f.runReleaseAuditVerify(f.deps, f.request('audit.verify'), new AbortController().signal);
  f.privacy.checkValue('main-audit-wrong-password', result);
  assert.equal(result.ok, false); assert.equal(result.claims.envelope, false);
  assert.ok(secret.every(byte => byte === 0));
  assert.equal(f.privacyWitness.hostCount, 1); assert.equal(f.privacyWitness.secretSends, 1);
  assert.deepEqual(await readFile(join(f.caseRoot, '03_实体与映射/mapping.json')), before);
  assert.deepEqual(await readdir(f.deps.recoveryRoot), []);
  await f.checkPrivacy();
});

test('audit controller hides exception text and hidden private fields after the real Main snapshot', async t => {
  const f = await fixture(t);
  f.deps.collectSecret = async () => Buffer.from('wb04b-audit-synthetic-secret');
  f.deps.calculation = async () => {
    const error = Error('WB05_EXCEPTION_PRIVATE');
    Object.defineProperty(error, 'originalValue', { value: '合成映射审计甲' });
    throw error;
  };
  const controller = createReleaseAuditController({
    read: (input, signal) => f.runReleaseAuditRead(f.deps, input, signal),
    verify: (input, signal) => f.runReleaseAuditVerify(f.deps, input, signal),
  });
  const bridge = createReleaseBridge(async (_channel, input) =>
    controller.verify(input, () => true, new AbortController().signal));
  const reply = await bridge.request(f.request('audit.verify'));
  assert.equal(reply.ok, false); assert.equal(reply.error.code, 'INTERNAL_ERROR');
  f.privacy.checkValue('ipc-audit-exception', reply);
  await f.checkPrivacy();
});
