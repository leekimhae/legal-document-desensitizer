// Apply only the reviewed diagnostic patch onto a new R10 clone of frozen R9.
// The root checkout and every R9/historical source or case remain untouched.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = process.cwd();
const directory = path.dirname(fileURLToPath(import.meta.url));
const pins = JSON.parse(fs.readFileSync(path.join(directory, 'r10-preview-diagnostics.pins.json')));
const patch = path.join(directory, 'r10-preview-diagnostics.patch');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const command = process.argv[2];
assert.equal(process.argv[3], '--source', 'USAGE: node apply-r10-preview-diagnostics.mjs apply|verify --source R10_SOURCE');
assert.ok(['apply', 'verify'].includes(command));
assert.ok(process.argv[4] && process.argv.length === 5);
const source = fs.realpathSync(path.resolve(process.argv[4]));
const relative = path.relative(root, source).replaceAll('\\', '/');
assert.ok(relative.startsWith('.task-work/r10-') && !relative.split('/').includes('..'),
  'ONLY_NEW_R10_SOURCE_UNDER_TASK_WORK_ALLOWED');
assert.equal(digest(fs.readFileSync(patch)), pins.patchSha256, 'PATCH_PIN_MISMATCH');
assert.deepEqual(pins.files.map(file => file.path).sort(), [
  'desktop/electron/case/case-controller.ts',
  'desktop/shared/final-text-preview.ts', 'desktop/shared/preview-contract.ts',
].sort(), 'EXACT_THREE_SOURCE_FILES_REQUIRED');
const verify = stage => {
  for (const file of pins.files) assert.equal(digest(fs.readFileSync(path.join(source, file.path))),
    file[stage + 'Sha256'], `${stage.toUpperCase()}_PIN_MISMATCH ${file.path}`);
};
if (command === 'apply') {
  verify('baseline');
  for (const args of [['--check'], []]) {
    const result = spawnSync('git', ['apply', ...args, '--directory=' + relative, '--', patch],
      { cwd: root, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
  }
}
verify('candidate');
console.log(JSON.stringify({ mode: command, source, changedFiles: pins.files.length,
  patchSha256: pins.patchSha256, allPinsMatch: true }));
