import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { discardWindowOutcome } from '../../tools/acceptance/release-discard-window-report.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
test('current real discard window evidence proves first-publication and post-discard restart boundaries', async () => {
  const root = resolve('artifacts/WB-04');
  const names = (await readdir(root)).filter((name) => /^release-discard-window-[a-f0-9-]+\.json$/u.test(name));
  assert.ok(names.length > 0, 'real first-publication discard window has not run');
  const reports = await Promise.all(names.map(async (name) => JSON.parse(await readFile(resolve(root, name), 'utf8'))));
  reports.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const report = reports[0], result = discardWindowOutcome(report);
  assert.equal(result.ok, true, result.message);
  assert.equal(report.task, 'WB-04b');
  for (const name of ['desktop/electron/release-discard-window-wb04b-acceptance.ts',
    'tools/acceptance/run-release-discard-window-wb04b.mjs'])
    assert.ok(Object.hasOwn(report.sourceHashes, name), `current WB-04b entry is unbound: ${name}`);
  assert.match(report.boundary, /Renderer -> preload -> IPC -> Main -> SidecarHost -> Python/u);
  for (const [path, expected] of Object.entries(report.sourceHashes)) {
    const bytes = await readFile(resolve(path));
    const current = /\.(?:ts|js|mjs|cjs|py|cs|json|html|css)$/iu.test(path)
      ? Buffer.from(bytes.toString('utf8').replace(/\r\n?/gu, '\n')) : bytes;
    assert.equal(sha(current), expected, `source changed: ${path}`);
  }
  for (const phase of report.phases)
    assert.equal(sha(await readFile(phase.artifactPath)), phase.artifactSha256, `phase evidence changed: ${phase.phase}`);
  assert.equal(existsSync(report.cleanup.path), false);
  assert.equal(existsSync(report.cleanup.compiledProbePath), false);
});
