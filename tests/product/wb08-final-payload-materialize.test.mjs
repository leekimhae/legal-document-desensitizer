import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { measureBuffer, writeArchive } from '../../tools/portable/zip-write.mjs';

const toolUrl = new URL('../../tools/wb08/materialize-final-r2-payload.mjs', import.meta.url);
const sha = value => createHash('sha256').update(value).digest('hex');
async function tool() {
  assert.ok(existsSync(toolUrl), 'materialization implementation is required');
  return import(toolUrl);
}
function fixture(t, entries = [{ path: 'python-core/a.py', role: 'engine', data: 'original\r\n' }]) {
  const root = mkdtempSync(join(tmpdir(), 'wb08-final-materialize-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sourceRoot = join(root, 'source');
  const allowedOutputRoot = join(root, 'delivery');
  const outputRoot = join(allowedOutputRoot, '全新软件');
  const logRoot = join(root, 'logs');
  mkdirSync(sourceRoot);
  const rows = entries.map(({ path, role, data }) => {
    const raw = Buffer.from(data);
    mkdirSync(dirname(join(sourceRoot, path)), { recursive: true });
    writeFileSync(join(sourceRoot, path), raw);
    return { path, role, bytes: raw.length, sha256: sha(raw) };
  });
  const manifestRaw = Buffer.from(JSON.stringify({ schemaVersion: 1, entries: rows }));
  return { root, sourceRoot, allowedOutputRoot, outputRoot, logRoot, manifestRaw,
    manifestSha256: sha(manifestRaw), carrierMap: { rows: [] } };
}

test('copies exact manifest bytes and source bytes into a new isolated payload', async t => {
  const f = fixture(t, [{ path: 'python-core/a.py', role: 'engine', data: 'original\r\n' },
    { path: 'python-core/multiple-blocks.bin', role: 'engine', data: 'x'.repeat(1024 * 1024 + 17) },
    { path: 'python-core/empty', role: 'engine', data: '' }]);
  const before = readFileSync(join(f.sourceRoot, 'python-core/a.py'));
  const receipt = await (await tool()).materializePayload(f);
  assert.equal(receipt.status, 'MATERIALIZED_EXACT_R2_BASELINE');
  assert.equal(receipt.files, 4);
  assert.equal(receipt.sourceCounts.main.files, 3);
  assert.equal(sha(readFileSync(join(f.outputRoot, 'python-core/multiple-blocks.bin'))), sha('x'.repeat(1024 * 1024 + 17)));
  assert.equal(readFileSync(join(f.outputRoot, 'python-core/empty')).length, 0);
  assert.deepEqual(readFileSync(join(f.outputRoot, '便携清单.json')), f.manifestRaw);
  assert.deepEqual(readFileSync(join(f.outputRoot, 'python-core/a.py')), before);
  assert.deepEqual(readFileSync(join(f.sourceRoot, 'python-core/a.py')), before);
});

test('rejects a wrong trusted-manifest pin before creating the output', async t => {
  const f = fixture(t);
  await assert.rejects((await tool()).materializePayload({ ...f, manifestSha256: '0'.repeat(64) }), /MANIFEST_SHA_MISMATCH/);
  assert.equal(existsSync(f.outputRoot), false);
});

test('rejects path escape and case-insensitive duplicate destinations', async t => {
  const f = fixture(t);
  for (const paths of [['../escape'], ['bad\u0001name'], ['a.txt', 'A.txt'], ['a.txt', 'a.txt/child']]) {
    const manifestRaw = Buffer.from(JSON.stringify({ entries: paths.map(path => ({ path, bytes: 0, sha256: sha('') })) }));
    await assert.rejects((await tool()).materializePayload({ ...f, manifestRaw, manifestSha256: sha(manifestRaw) }), /PATH_|DUPLICATE|ANCESTOR/);
    assert.equal(existsSync(f.outputRoot), false);
  }
});

test('refuses an existing destination and preserves its original bytes', async t => {
  const f = fixture(t);
  mkdirSync(f.outputRoot, { recursive: true });
  writeFileSync(join(f.outputRoot, 'retained'), 'keep');
  await assert.rejects((await tool()).materializePayload(f), /OUTPUT_EXISTS/);
  assert.equal(readFileSync(join(f.outputRoot, 'retained'), 'utf8'), 'keep');
});

test('refuses stale log filenames before creating a new payload and preserves old evidence', async t => {
  const f = fixture(t);
  mkdirSync(f.logRoot, { recursive: true });
  writeFileSync(join(f.logRoot, 'materialize-files.jsonl'), 'old evidence\n');
  await assert.rejects((await tool()).materializePayload(f), /LOG_COLLISION/);
  assert.equal(existsSync(f.outputRoot), false);
  assert.equal(readFileSync(join(f.logRoot, 'materialize-files.jsonl'), 'utf8'), 'old evidence\n');
});

test('preserves failed stage and refuses source SHA drift without fallback', async t => {
  const f = fixture(t);
  writeFileSync(join(f.sourceRoot, 'python-core/a.py'), 'changed!\r\n');
  await assert.rejects((await tool()).materializePayload(f), /CONTENT_(SHA|BYTES)_MISMATCH/);
  assert.equal(readFileSync(join(f.sourceRoot, 'python-core/a.py'), 'utf8'), 'changed!\r\n');
  assert.equal(existsSync(f.outputRoot), true);
  const failure = JSON.parse(readFileSync(join(f.logRoot, 'materialize-receipt.json')));
  assert.equal(failure.status, 'FAILED_STAGE_PRESERVED');
});

test('refuses source junctions and output paths outside the designated delivery root', async t => {
  const f = fixture(t);
  const outside = join(f.root, 'outside');
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret'), 'untouched');
  symlinkSync(outside, join(f.sourceRoot, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  const manifestRaw = Buffer.from(JSON.stringify({ entries: [{ path: 'linked/secret', bytes: 9, sha256: sha('untouched') }] }));
  await assert.rejects((await tool()).materializePayload({ ...f, manifestRaw, manifestSha256: sha(manifestRaw) }), /REPARSE/);
  await assert.rejects((await tool()).materializePayload({ ...f, outputRoot: outside }), /OUTPUT_SCOPE/);
  assert.equal(readFileSync(join(outside, 'secret'), 'utf8'), 'untouched');
});

test('streams a pinned ZIP member and gives it priority over mismatched Main bytes', async t => {
  const f = fixture(t);
  const data = Buffer.from('ZIP original\r\n');
  const member = 'old-root/payload/python-core/a.py';
  const measured = measureBuffer(data, 'deflate');
  const archive = join(f.sourceRoot, 'carrier.zip');
  await writeArchive(archive, [{ name: member, ...measured }]);
  const aliasRoot = join(f.root, 'known-source-alias');
  symlinkSync(f.sourceRoot, aliasRoot, process.platform === 'win32' ? 'junction' : 'dir');
  const manifestRaw = Buffer.from(JSON.stringify({ entries: [{ path: 'python-core/a.py', bytes: data.length, sha256: sha(data) }] }));
  const row = { path: 'python-core/a.py', bytes: data.length, sha256: sha(data), verified: true,
    verifiedZip: join(aliasRoot, 'carrier.zip'), archiveBytes: readFileSync(archive).length, member,
    memberCrc32: measured.crc.toString(16).padStart(8, '0'), verifiedCrc32: measured.crc.toString(16).padStart(8, '0') };
  const receipt = await (await tool()).materializePayload({ ...f, sourceAliasRoots: [aliasRoot], manifestRaw, manifestSha256: sha(manifestRaw), carrierMap: { rows: [row] } });
  assert.deepEqual(readFileSync(join(f.outputRoot, 'python-core/a.py')), data);
  assert.equal(receipt.sourceCounts.zip.files, 1);
  assert.equal(readFileSync(join(f.sourceRoot, 'python-core/a.py'), 'utf8'), 'original\r\n');
  assert.equal(receipt.archives[0].unchanged, true);
});

test('rejects a forged carrier pin before extracting or replacing Main', async t => {
  const f = fixture(t);
  const rows = [{ path: 'python-core/a.py', bytes: 10, sha256: '0'.repeat(64), verified: true }];
  await assert.rejects((await tool()).materializePayload({ ...f, carrierMap: { rows } }), /CARRIER_PIN_MISMATCH/);
  assert.equal(existsSync(f.outputRoot), false);
});

test('CLI binds the production manifest and fixed output directory', async () => {
  const m = await tool();
  assert.equal(m.TRUSTED_R2.sha256, '1bfd4497edeaf5e56acc6f7586f0191152dfab221ef7cb064f2fa4f6da90380b');
  assert.equal(m.TRUSTED_R2.entries, 30452);
  assert.match(m.productionPaths(fileURLToPath(new URL('../..', import.meta.url))).outputRoot.replaceAll('\\', '/'), /releases\/wb08-final-20261112\/r2-payload\/法律文书脱敏助手-便携版$/);
});

test('production input loader reads the actual small trusted ZIP and pins the carrier map', async () => {
  const m = await tool();
  const inputs = m.loadProductionInputs(fileURLToPath(new URL('../..', import.meta.url)));
  assert.equal(sha(inputs.manifestRaw), m.TRUSTED_R2.sha256);
  assert.equal(JSON.parse(inputs.manifestRaw).entries.length, 30452);
  assert.equal(inputs.carrierMap.rows.length, 4279);
  assert.equal(inputs.dependencyCarrierRows.length, 258);
  assert.ok(inputs.dependencyCarrierRows.every(row => row.path.startsWith('node_modules/zod/') && row.planFromTrustedManifest));
});

test('direct invocation recognizes the real tool through the project junction alias', async () => {
  const m = await tool();
  assert.equal(m.isDirectInvocation(join(process.cwd(), 'tools/wb08/materialize-final-r2-payload.mjs'), toolUrl.href), true);
  assert.equal(m.isDirectInvocation(fileURLToPath(import.meta.url), toolUrl.href), false);
});
