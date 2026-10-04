import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { checkpointWorker, diagnosticWorker } from '../../tools/acceptance/release-checkpoint-runtime.mjs';

test('private error capture preserves worker error codes and all business operations', async () => {
  const original = (await readFile('python-core/desensitizer_core/sidecar_worker.py', 'utf8'))
    .replace(/\r\n?/gu, '\n');
  const { source, insertion } = diagnosticWorker(original);
  assert.equal(source.split(insertion).length, 2);
  assert.equal(source.replace(insertion, ''), original);
  assert.match(insertion, /traceback\.format_exc/u);
  assert.match(insertion, /except BaseException:\n\s+pass/u);
  assert.throws(() => diagnosticWorker(original + original));
});

test('private runtime pause changes one checkpoint hook and preserves the real publisher operations', async () => {
  const original = (await readFile('python-core/desensitizer_core/sidecar_worker.py', 'utf8'))
    .replace(/\r\n?/gu, '\n');
  const modified = checkpointWorker(original);
  const inserted = '        # Acceptance-only scheduling barrier in this private runtime copy.\n'
    + '        import time\n        time.sleep(3)\n';
  assert.equal(modified.split(inserted).length, 2);
  assert.equal(modified.replace(inserted, ''), original);
  assert.throws(() => checkpointWorker(original.replace('    def fill(staging):', '    def renamed(staging):')));
  assert.throws(() => checkpointWorker(original + original));
});
