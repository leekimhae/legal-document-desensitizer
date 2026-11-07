import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, win32 } from 'node:path';
import test from 'node:test';

const receipt = JSON.parse(readFileSync(new URL('../../docs/verification/DESKTOP-CLEANUP-01-20261107.json', import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const live = process.env.DESKTOP_COLLECTION_LIVE === '1';
const sortFiles = files => files.sort((a, b) => a.Relative.localeCompare(b.Relative));

test('desktop collection contains only the reviewed diagnostic and synthetic test residue', () => {
  assert.equal(receipt.Task, 'DESKTOP-CLEANUP-01');
  assert.equal(receipt.Verified, true);
  assert.equal(receipt.Deleted, false);
  assert.equal(receipt.ProcessReferences, 0);
  assert.equal(receipt.SourceEntries, 2);
  assert.equal(receipt.Entries.length, 2);
  assert.deepEqual(receipt.Entries.map(entry => entry.Kind).sort(), ['failed-diagnostic-log', 'synthetic-smoke-residue']);
  const blocked = ['2026案件脱敏软件', '_wb02-backup-20260918', 'WB01-证据保全-20260918', 'git-destroyed-backup', '333', '最新文件', '工作台', '律师工作台', '律师Agent工作台'];
  for (const entry of receipt.Entries) {
    assert.ok(!blocked.includes(entry.Name));
    assert.equal(win32.basename(entry.Name), entry.Name);
    assert.ok(!['.', '..'].includes(entry.Name));
    assert.equal(entry.Source, win32.join(receipt.Desktop, entry.Name));
    assert.equal(entry.Destination, win32.join(receipt.Collection, entry.Name));
    assert.equal(entry.SourceAbsent, true);
    assert.deepEqual(entry.After, entry.Before);
    for (const relative of [...entry.Before.Directories, ...entry.Before.Files.map(file => file.Relative)]) {
      assert.equal(win32.isAbsolute(relative), false);
      assert.ok(!relative.split(/[\\/]/).includes('..'));
    }
  }
});

test('all six file hashes and all 35 directories survived the move', () => {
  const files = receipt.Entries.flatMap(entry => entry.Before.Files);
  assert.equal(files.length, receipt.Files);
  assert.equal(files.length, 6);
  assert.equal(files.reduce((total, file) => total + file.Bytes, 0), 1280);
  assert.equal(receipt.Bytes, 1280);
  assert.equal(receipt.Entries.reduce((total, entry) => total + entry.Before.Directories.length, 0), 35);
  assert.equal(receipt.Directories, 35);
  const diagnostic = receipt.Entries.find(entry => entry.Kind === 'failed-diagnostic-log');
  assert.equal(diagnostic.Name, 'gitstate.txt');
  assert.equal(diagnostic.Before.Files[0].SHA256, '1467cfe6673a737dd4255fced4d63cc5f111281cd6eecb6b5c8b226d8eeb7537');
  const synthetic = receipt.Entries.find(entry => entry.Kind === 'synthetic-smoke-residue');
  assert.equal(synthetic.Before.Files.length, 5);
  for (const file of synthetic.Before.Files) {
    assert.equal(file.Bytes, 9);
    assert.equal(file.SHA256, sha256('synthetic'));
  }
});

test('existing dirty files and retained desktop material were checked independently', () => {
  assert.equal(receipt.Preservation.DirtyTrackedPaths, 24);
  assert.equal(receipt.Preservation.DesktopEntries, 11);
  assert.equal(receipt.Preservation.MarkerFiles, 6);
  assert.equal(receipt.Preservation.Failures, 0);
});

// Opt-in only: the user is explicitly expected to delete this folder later.
test('live desktop paths match the frozen receipt', { skip: !live }, () => {
  for (const entry of receipt.Entries) {
    assert.equal(existsSync(entry.Source), false);
    const files = [];
    const directories = [];
    const visit = (path, relative) => {
      const stat = lstatSync(path);
      assert.equal(stat.isSymbolicLink(), false, `Unexpected link: ${path}`);
      if (stat.isDirectory()) {
        directories.push(relative);
        for (const name of readdirSync(path)) visit(join(path, name), relative === '.' ? name : win32.join(relative, name));
      } else {
        files.push({ Relative: relative, Bytes: stat.size, SHA256: sha256(readFileSync(path)) });
      }
    };
    visit(entry.Destination, '.');
    assert.deepEqual(directories.sort(), [...entry.Before.Directories].sort());
    assert.deepEqual(sortFiles(files), sortFiles([...entry.Before.Files]));
  }
  assert.deepEqual(readdirSync(receipt.Collection).sort(), [...receipt.Entries.map(entry => entry.Name), '删除说明.txt'].sort());
});
