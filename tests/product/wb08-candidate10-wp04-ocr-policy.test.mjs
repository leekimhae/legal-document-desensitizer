import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildMineruHost } from '../../tools/windows/build-mineru-host.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
const tempDirs = [];

after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

test('WP-04: Paddle OCR policy enables production-offline-ocr without synthetic SHA allowlist', () => {
  const policy = JSON.parse(readFileSync(resolve(ROOT, 'references/paddle/ocr-policy.json'), 'utf8'));
  assert.deepEqual(policy, {
    schemaVersion: 1,
    scope: 'production-offline-ocr',
    productionReady: true,
    allowedSourceSha256: [],
  });
});

test('WP-04: mineru_ocr.py, paddle_ocr.py, and MineruHost.exe support production-offline-ocr fail-closed', () => {
  const mineruOcr = readFileSync(resolve(ROOT, 'python-core/desensitizer_core/mineru_ocr.py'), 'utf8');
  assert.match(mineruOcr, /elif policy\['scope'\] == 'production-offline-ocr':/);
  assert.match(mineruOcr, /policy\['productionReady'\] is not True or len\(policy\['allowedSourceSha256'\]\) != 0/);

  const paddleOcr = readFileSync(resolve(ROOT, 'python-core/desensitizer_core/paddle_ocr.py'), 'utf8');
  assert.match(paddleOcr, /production_ready = _artifacts\._load_policy/);

  const outDir = mkdtempSync(join(tmpdir(), 'c10-wp04-mineru-'));
  tempDirs.push(outDir);
  buildMineruHost({ outDir, rootDir: ROOT });
  const peBytes = readFileSync(join(outDir, 'MineruHost.exe')).toString('latin1');
  assert.ok(peBytes.includes('longPathAware'), 'MineruHost.exe must compile cleanly with longPathAware manifest');
});
