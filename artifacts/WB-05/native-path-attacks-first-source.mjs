import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';
import { appendArtifactLine } from '../../desktop/electron/case/commit-store.ts';

const runId = randomUUID();
const hash = value => createHash('sha256').update(value).digest('hex');
const sources = ['desktop/electron/case/commit-store.ts', 'desktop/electron/paths/native-broker.ts',
  'desktop/native/PathBroker.cs', 'out/native/PathBroker.exe', 'artifacts/WB-05/native-path-attacks.mjs'];
const binding = async () => Object.fromEntries(await Promise.all(sources.map(async path => [path, hash(await readFile(path))])));
const before = await binding();
const results = [];
for (const attack of ['clean-control', 'junction-after-inspect', 'hardlink-after-inspect', 'symlink-after-inspect']) {
  const scratch = await mkdtemp(join(tmpdir(), 'wb05-native-'));
  const caseRoot = join(scratch, 'case');
  const section = join(caseRoot, '04_审计与恢复');
  const outside = join(scratch, 'outside');
  const target = join(section, 'release-signatures.jsonl');
  const external = join(outside, 'release-signatures.jsonl');
  const oldBytes = Buffer.from('{"synthetic":"old"}\n');
  const line = '{"synthetic":"new"}\n';
  const broker = new NativePathBroker();
  let row;
  try {
    await mkdir(section, { recursive: true });
    await mkdir(outside);
    await writeFile(target, oldBytes);
    await writeFile(external, oldBytes);
    const inspect = broker.inspect.bind(broker);
    let synchronized = false;
    broker.inspect = async (path, fence) => {
      const info = await inspect(path, fence);
      if (path === target && attack !== 'clean-control' && !synchronized) {
        synchronized = true;
        if (attack === 'junction-after-inspect') {
          await rename(section, join(caseRoot, 'retired'));
          await symlink(outside, section, 'junction');
        } else {
          await rm(target);
          if (attack === 'hardlink-after-inspect') await link(external, target);
          else await symlink(external, target, 'file');
        }
      }
      return info;
    };
    let refusal = null;
    try { await appendArtifactLine(broker, caseRoot, '04_审计与恢复/release-signatures.jsonl',
      line, oldBytes.length, hash(oldBytes)); }
    catch (error) { refusal = error.code ?? error.name; }
    const externalAfter = await readFile(external);
    assert.deepEqual(externalAfter, oldBytes, 'external file changed');
    if (attack === 'clean-control') {
      assert.equal(refusal, null);
      assert.deepEqual(await readFile(target), Buffer.concat([oldBytes, Buffer.from(line)]));
    } else {
      assert.equal(synchronized, true, 'attack did not reach deterministic synchronization point');
      assert.match(refusal ?? '', /^PATH_/, 'attack did not produce a named path refusal');
    }
    // A successful rename after broker close demonstrates no retained file handle.
    await broker.close();
    await rename(external, `${external}.closed`);
    row = { attack, passed: true, synchronized, refusal, outsideUnchanged: true,
      outsideBeforeSha256: hash(oldBytes), outsideAfterSha256: hash(externalAfter), handleReleased: true };
  } catch (error) {
    row = { attack, passed: false, errorType: error.name, code: error.code ?? null };
  } finally {
    await broker.close();
    // Only delete this invocation's mkdtemp root, after checking its resolved boundary.
    assert.equal(resolve(scratch).startsWith(`${resolve(tmpdir())}\\wb05-native-`), true);
    await rm(scratch, { recursive: true, force: true });
    row.cleanupAbsent = await stat(scratch).then(() => false, e => e.code === 'ENOENT');
    results.push(row);
  }
}
const after = await binding();
const sourceUnchanged = JSON.stringify(before) === JSON.stringify(after);
const report = { task: 'WB-05', runId, scope: 'Main appendArtifactLine real Windows path attacks',
  productionReady: false, sourceUnchanged, before, after, results,
  status: sourceUnchanged && results.every(r => r.passed && r.cleanupAbsent) ? 'passed' : 'failed' };
await writeFile('artifacts/WB-05/native-path-attacks.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ runId, status: report.status, results }));
process.exitCode = report.status === 'passed' ? 0 : 1;
