import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('packaged IPC positive fixture is bound, raster-only and fits the existing region budget', async () => {
  const path = 'tests/fixtures/WB-04/synthetic-small-scan.pdf';
  const [pdf, metadata, regionSource] = await Promise.all([readFile(path),
    readFile(path.replace('.pdf', '.json'), 'utf8').then(JSON.parse),
    readFile('python-core/desensitizer_core/sensitive/regions.py', 'utf8')]);
  assert.equal(createHash('sha256').update(pdf).digest('hex'), metadata.sha256);
  assert.equal(pdf.length, metadata.bytes);
  assert.equal(metadata.rasterOnly, true);
  const maxPixels = Number(/MAX_PIXELS\s*=\s*([\d_]+)/u.exec(regionSource)[1].replaceAll('_', ''));
  const maxSide = Number(/MAX_SIDE\s*=\s*(\d+)/u.exec(regionSource)[1]);
  assert.equal(metadata.regionMaxPixels, maxPixels);
  const source = pdf.toString('latin1');
  const pages = [...source.matchAll(/\d+ 0 obj\s*([\s\S]*?)endobj/gu)]
    .map(match => match[1]).filter(object => /\/Type\s*\/Page\b/u.test(object));
  assert.equal(pages.length, 2);
  for (const page of pages) {
    const box = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/u.exec(page);
    assert.ok(box);
    const points = [Number(box[3]) - Number(box[1]), Number(box[4]) - Number(box[2])];
    assert.deepEqual(points, metadata.pagePoints);
    for (const dpi of metadata.testedRenderDpi) {
      const [width, height] = points.map(value => Math.ceil(value * dpi / 72));
      assert.ok(width <= maxSide && height <= maxSide && width * height <= maxPixels,
        'positive fixture must satisfy unchanged pixel and side budgets');
    }
    const contentId = /\/Contents\s+(\d+) 0 R/u.exec(page)[1];
    const content = new RegExp(`\\b${contentId} 0 obj\\s*([\\s\\S]*?)endobj`, 'u').exec(source)[1];
    assert.doesNotMatch(content, /\/Filter/u, 'fixture page operators are readable for scan-only verification');
    assert.match(content, /\bDo\b/u, 'page must paint the raster scan');
    assert.doesNotMatch(content, /\b(?:Tj|TJ)\b/u, 'a scan-only positive must not carry a searchable text layer');
  }
});

test('the positive scan is individually allowed by the synthetic-only OCR policy', async () => {
  const metadata = JSON.parse(await readFile('tests/fixtures/WB-04/synthetic-small-scan.json', 'utf8'));
  const policy = JSON.parse(await readFile('references/mineru/ocr-policy.json', 'utf8'));
  assert.equal(policy.schemaVersion, 1);
  assert.equal(policy.scope, 'synthetic-ocr-only');
  assert.equal(policy.productionReady, false);
  assert.deepEqual(policy.allowedSourceSha256, [
    'a31356d5a034ae732074a6e086319a4122213510d0e828f0631bd5995e0fb7b3',
    'cfd79f35299dab470e990ffb69e958ac75f3ce225a9650e82d214f43a26ea52c',
    metadata.sha256,
  ], 'allow exactly the known synthetic scans; preserve the digest gate');
});

test('Git preserves the hash-bound scan bytes on Windows instead of converting its PDF line endings', () => {
  const path = 'tests/fixtures/WB-04/synthetic-small-scan.pdf';
  const attributes = spawnSync('git', ['check-attr', 'text', 'diff', '--', path], { encoding: 'utf8', windowsHide: true });
  assert.equal(attributes.status, 0, attributes.stderr);
  assert.match(attributes.stdout, /: text: unset/u);
  assert.match(attributes.stdout, /: diff: unset/u);
  const hashes = [['-c', 'core.autocrlf=true', 'hash-object', `--path=${path}`, path],
    ['hash-object', '--no-filters', path]].map(args => spawnSync('git', args, { encoding: 'utf8', windowsHide: true }));
  for (const result of hashes) assert.equal(result.status, 0, result.stderr);
  assert.equal(hashes[0].stdout.trim(), hashes[1].stdout.trim());
});

test('Git preserves exact bytes of WB-04 child output and original receipt records', () => {
  const paths = ['artifacts/WB-04/child.log', 'artifacts/WB-04/receipt.json', 'artifacts/WB-04/window.png'];
  const result = spawnSync('git', ['check-attr', 'text', '--', ...paths], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  const rows = result.stdout.trim().split(/\r?\n/u);
  assert.equal(rows.length, paths.length);
  for (const row of rows) assert.match(row, /: text: unset$/u);
});
