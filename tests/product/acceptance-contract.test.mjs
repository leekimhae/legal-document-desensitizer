import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const artifactRoot = join(repoRoot, 'artifacts', 'T01.1');

async function readPngSize(filename) {
  const png = await readFile(join(artifactRoot, filename));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

test('T01.1 has real production acceptance evidence', async () => {
  const result = JSON.parse(await readFile(join(artifactRoot, 'acceptance.json'), 'utf8'));

  assert.equal(result.status, 'passed');
  assert.deepEqual(result.sizes, ['1366x768', '1920x1080']);
  assert.equal(result.horizontalOverflow, false);
  assert.equal(result.fileButtonDisabled, true);
  assert.equal(result.productionDevBadgeVisible, false);
  assert.equal(result.runtimeStatusVisible, true);
  assert.equal(result.landmarksPresent, true);
  assert.equal(result.focusVisible, true);
  assert.equal(result.skipLinkHiddenAtCapture, true);
  assert.equal(result.appContainer.status, 'passed');
  assert.equal(result.leftoverProcessCount, 0);
});

test('T01.1 production screenshots have exact content dimensions', async () => {
  assert.deepEqual(await readPngSize('workbench-1366x768.png'), { width: 1366, height: 768 });
  assert.deepEqual(await readPngSize('workbench-1920x1080.png'), { width: 1920, height: 1080 });
});

test('T01.1 stays recorded as complete after its checked-in acceptance passes', async () => {
  const result = JSON.parse(await readFile(join(artifactRoot, 'acceptance.json'), 'utf8'));
  const taskBook = await readFile(join(repoRoot, 'docs', '产品设计与分阶段任务书.md'), 'utf8');
  const marksT011Complete = /\| T01\.1 \| 工程骨架 \| \*\*已完成/.test(taskBook);

  assert.equal(marksT011Complete, result.verification?.status === 'passed');
});
