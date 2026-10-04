import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { buildContainer, bytesDigest, canonicalJson, containerBytes } from '../../desktop/electron/case/commit-container.ts';
import { withCaseLock } from '../../desktop/electron/case/commit-store.ts';
import { createReleaseRecoveryController } from '../../desktop/electron/release/release-recovery-controller.ts';
import { replayReleaseRecovery } from '../../desktop/electron/release/release-recovery-engine-session.ts';

for (const mode of ['ack-lost', 'write-interruption']) {
  test(`independent Native recovery Main process ${mode} leaves a reconcilable result and no portable grant`, { timeout: 240000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'wb04b-recovery-restart-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const internal = join(root, 'internal'); await mkdir(internal); await mkdir(join(root, 'publish'));
    const store = new WorkspaceStore(internal, '0.1.0');
    const { workspaceId } = await store.create(join(root, 'publish'), '恢复进程重启合成案件');
    const caseRoot = join(internal, workspaceId), directory = join(caseRoot, '04_审计与恢复');
    const seed = JSON.parse(execFileSync('.runtime/python/python.exe', ['-X', 'utf8', '-B', '-c', `import sys,json,base64
sys.path.insert(0,'python-core')
from desensitizer_core.sensitive import vault,passphrase
r=passphrase.salt_record(bytes(range(16)),params={'n':16,'r':1,'p':1})
k=passphrase.derive_master(bytearray(b'wb04b-native-synthetic-secret'),bytes(range(16)),'scrypt',r['params'])
v=vault.CaseVault('${workspaceId}',k,bytes(range(16,32)))
e=v.seal([{'token':'【姓名1】','categoryId':'name','values':['合成重启甲']}])
print(json.dumps({'envelope':e,'receipt':v.receipt(e),'salt':base64.b64encode(passphrase.salt_file_bytes(r)).decode()},ensure_ascii=False))`], { encoding: 'utf8', windowsHide: true }));
    await writeFile(join(caseRoot, '03_实体与映射/mapping.json'), containerBytes(buildContainer({ action: 'vault.seal',
      operationId: randomUUID(), requestDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64), preStateDigest: null,
      payload: seed.envelope, resultPayload: seed.receipt, stableDigest: bytesDigest(Buffer.from(canonicalJson(seed.receipt))) })));
    await writeFile(join(caseRoot, '03_实体与映射/vault-passphrase.json'), Buffer.from(seed.salt, 'base64'));
    const child = spawn(process.execPath, ['--experimental-strip-types', 'tests/product/helpers/recovery-native-child.mjs'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = ''; child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
    child.stdin.end(JSON.stringify({ internal, caseRoot, workspaceId, mode, recoveryRoot: join(root, 'runtime-recovery') }));
    const exit = await new Promise(resolve => child.on('close', resolve));
    assert.equal(err, ''); assert.equal(exit, mode === 'ack-lost' ? 23 : 0);
    const frames = out.trim().split('\n').map(line => JSON.parse(line));
    console.log(JSON.stringify({ mode, mainPid: child.pid, exit, stages: frames.filter(frame => frame.stage) }));
    const input = frames.find(frame => frame.input).input;
    assert.ok(frames.find(frame => frame.stage === 'started').pid > 0);
    assert.equal(out.includes('合成重启甲'), false); assert.equal(out.includes('wb04b-native-synthetic-secret'), false);
    const names = await readdir(directory);
    assert.equal(names.includes('.path-lease.json'), false); assert.equal(names.includes('.recovered-mapping.json.staging'), false);
    const deps = { store, caseController: { withReleasePointerScope: (id, body) => withCaseLock(caseRoot,
      broker => body({ broker, workspaceId: id, signal: new AbortController().signal })) } };
    let opens = 0;
    const restarted = createReleaseRecoveryController({ open: async () => { opens++; throw Error('NO_NEW_WORKER'); },
      replay: value => replayReleaseRecovery(deps, value) });
    if (mode === 'ack-lost') {
      const before = await readFile(join(directory, 'recovered-mapping.json'));
      const result = await restarted.run({ ...input, requestId: randomUUID() }, () => true, new AbortController().signal);
      assert.equal(result.ok, true); assert.equal(result.result.recordCount, 1);
      assert.equal((await readFile(join(directory, 'recovered-mapping.json'))).equals(before), true);
    } else {
      assert.equal(names.includes('recovered-mapping.json'), false);
      const retry = await restarted.run({ ...input, requestId: randomUUID() }, () => true, new AbortController().signal);
      assert.equal(retry.ok, false); assert.ok(['SENSITIVE_RECOVERY_GRANT_UNKNOWN', 'IDEMPOTENCY_ATTEMPT_CLOSED'].includes(retry.error.code));
    }
    const fresh = await restarted.run({ ...input, requestId: randomUUID(), clientToken: randomUUID() }, () => true, new AbortController().signal);
    assert.equal(fresh.error.code, 'SENSITIVE_RECOVERY_GRANT_UNKNOWN'); assert.equal(opens, 0);
  });
}
