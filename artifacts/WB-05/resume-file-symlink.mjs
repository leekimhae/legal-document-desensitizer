// Single real Windows file-symlink gate. Does not change system permissions.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { appendArtifactLine } from '../../desktop/electron/case/commit-store.ts';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = ['desktop/electron/case/commit-store.ts', 'desktop/electron/paths/native-broker.ts',
  'desktop/native/PathBroker.cs', 'out/native/PathBroker.exe', 'artifacts/WB-05/resume-file-symlink.mjs'];
const bindings = async () => Object.fromEntries(await Promise.all(sources.map(async path => [path, sha(await readFile(path))])));
const before = await bindings();
const report = { task: 'WB-05', runId: randomUUID(), checkedAt: new Date().toISOString(),
  productionReady: false, scope: 'Main append: actual Windows file symlink after inspection', before, results: [] };
for (const attack of ['clean-control', 'symlink-after-inspect']) {
  const scratch = await mkdtemp(join(tmpdir(), 'wb05-resume-symlink-'));
  const root = join(scratch, 'case'), section = join(root, '04_审计与恢复');
  const target = join(section, 'release-signatures.jsonl'), external = join(scratch, 'outside.jsonl');
  const old = Buffer.from('{"synthetic":"old"}\n'), line = '{"synthetic":"new"}\n';
  const broker = new NativePathBroker();
  const row = { attack, attackCreated: false, synchronized: false, passed: false };
  try {
    await mkdir(section, { recursive: true }); await writeFile(target, old); await writeFile(external, old);
    const inspect = broker.inspect.bind(broker);
    broker.inspect = async (path, ...args) => {
      const info = await inspect(path, ...args);
      if (path === target && attack !== 'clean-control' && !row.synchronized) {
        row.synchronized = true;
        await rm(target);
        await symlink(external, target, 'file');
        row.attackCreated = true;
      }
      return info;
    };
    try { await appendArtifactLine(broker, root, '04_审计与恢复/release-signatures.jsonl', line, old.length, sha(old)); }
    catch (error) { row.code = error.code ?? error.name; }
    const actual = await readFile(external);
    row.outsideBeforeSha256 = sha(old); row.outsideAfterSha256 = sha(actual);
    row.outsideUnchanged = actual.equals(old);
    assert.deepEqual(actual, old);
    if (attack === 'clean-control') {
      assert.equal(row.code, undefined); assert.deepEqual(await readFile(target), Buffer.concat([old, Buffer.from(line)]));
    } else if (!row.attackCreated && row.code === 'EPERM') row.classification = 'environment-permission-blocked';
    else { assert.equal(row.attackCreated, true); assert.match(row.code, /^PATH_/u); }
    await broker.close(); await rename(external, `${external}.closed`); row.handleReleased = true;
    row.passed = attack === 'clean-control' || row.attackCreated;
  } catch (error) { row.error = { name: error.name, code: error.code ?? null, message: error.message }; }
  finally {
    await broker.close();
    assert.ok(resolve(scratch).startsWith(`${resolve(tmpdir())}\\wb05-resume-symlink-`));
    await rm(scratch, { recursive: true, force: true });
    row.cleanupAbsent = await stat(scratch).then(() => false, error => error.code === 'ENOENT');
    report.results.push(row);
  }
}
report.after = await bindings();
report.sourceUnchanged = JSON.stringify(report.before) === JSON.stringify(report.after);
report.status = report.sourceUnchanged && report.results.every(r => r.passed && r.cleanupAbsent && r.handleReleased)
  ? 'passed' : report.results.some(r => r.classification === 'environment-permission-blocked') ? 'blocked' : 'failed';
// Each invocation preserves its own immutable raw report, including blocked runs.
const path = `artifacts/WB-05/resume-file-symlink-${report.runId}.json`;
await writeFile(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ report: path, status: report.status, results: report.results }));
process.exitCode = report.status === 'passed' ? 0 : report.status === 'blocked' ? 2 : 1;
