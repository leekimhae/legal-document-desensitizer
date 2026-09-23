import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareCaseMaterial } from '../../desktop/electron/case/acceptance-material.ts';

test('acceptance PDF fixture keeps the binary source and its receipt bound', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-material-'));
  try {
    const workspaceId = randomUUID();
    const source = await readFile('tests/fixtures/T03.4/text-short.pdf');
    const materialId = await prepareCaseMaterial(root, workspaceId, source, '1.0.0', '.pdf');
    const [batchId] = await readdir(join(root, '01_原始材料'));
    const bytes = await readFile(join(root, '01_原始材料', batchId, `${materialId}.pdf`));
    assert.deepEqual(bytes, source);
    const importDir = join(root, '00_任务配置', 'imports');
    const [receiptName] = await readdir(importDir);
    const receipt = JSON.parse(await readFile(join(importDir, receiptName), 'utf8'));
    assert.equal(receipt.files[0].mime, 'application/pdf');
    assert.equal(receipt.files[0].sha256, createHash('sha256').update(source).digest('hex'));
  } finally { await rm(root, { recursive: true, force: true }); }
});
