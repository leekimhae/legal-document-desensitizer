import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { auditCandidate, defaultArchive, isLegal, kindOf, openZip, pins, qualifications, safeMember, unknowns, validateAudit } from '../../tools/wb08/c05-wb07/audit-license-composition.mjs';

const artifact = new URL('../../artifacts/WB-08/c05-wb07-20261125/composition-license-audit.json', import.meta.url);
const saved = JSON.parse(await readFile(artifact, 'utf8'));
const digest = data => createHash('sha256').update(data).digest('hex');

// Synthetic archives are created only in a test-owned OS temporary directory.
// No extraction and no product, historical evidence or candidate ZIP writes.
function zipBytes(rows) {
  const local = [], central = []; let offset = 0;
  for (const row of rows) {
    const data = Buffer.from(row.data ?? 'synthetic'), name = Buffer.from(row.name ?? 'root/file.txt');
    const method = row.method ?? 8, flags = row.flags ?? 0x0800;
    const compressed = row.raw ?? (method === 8 ? deflateRawSync(data) : data);
    const crc = row.crc ?? crc32(data), bytes = row.bytes ?? data.length;
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4); header.writeUInt16LE(flags, 6); header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(compressed.length, 18); header.writeUInt32LE(bytes, 22); header.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(flags, 8); directory.writeUInt16LE(method, 10);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(compressed.length, 20); directory.writeUInt32LE(bytes, 24);
    directory.writeUInt16LE(name.length, 28); directory.writeUInt32LE(row.attributes ?? 0, 38); directory.writeUInt32LE(offset, 42);
    local.push(header, name, compressed); central.push(directory, name); offset += header.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(rows.length, 8); end.writeUInt16LE(rows.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
async function fixture(t, bytes) {
  const dir = await mkdtemp(join(tmpdir(), 'wb07-license-'));
  t.after(async () => {
    // Resolve/verify the test-owned absolute target before recursive cleanup.
    assert.ok(dir.startsWith(join(tmpdir(), 'wb07-license-'))); await rm(dir, { recursive: true, force: true });
  });
  const path = join(dir, 'synthetic.zip'); await writeFile(path, bytes); return path;
}

test('Candidate 09: full original ZIP re-audit equals every saved payload, model, binary and notice row', { timeout: 180000 }, async () => {
  // Mandatory local integration test: missing original ZIP fails, never skips.
  const actual = await auditCandidate(defaultArchive);
  assert.deepEqual(actual, saved);
  assert.equal(validateAudit(actual), true);
  assert.equal(actual.payload.length, 20741);
  assert.equal(actual.manifest.selfDigestExcluded, '便携清单.json');
  assert.equal(actual.identity.manifestEntries, 20740);
  assert.equal(actual.method.networkRequests, 0); assert.equal(actual.method.vmActions, 0);
});

test('pinned candidate identity is independent of generated inventory claims', () => {
  assert.equal(pins.zipSha256, '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30');
  assert.equal(pins.productCommit, '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32');
  assert.equal(pins.manifestSha256, '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03');
  assert.equal(saved.identity.zipBytes, 553912983);
  assert.equal(saved.payload.reduce((sum, row) => sum + row.bytes, 0), 1393752351);
});

test('PDFium versions, exact DLL bytes/SHA and distinct build origins are not inherited from old packages', () => {
  assert.deepEqual(saved.pdfium.map(p => [p.packageVersion, p.pdfiumVersion.build, p.pdfiumVersion.origin, p.binary.bytes, p.binary.sha256, p.licenseFiles.length]), [
    ['5.13.0', 7999, 'pdfium-binaries', 7260672, 'fb898a1f5ace57805834f390407500bdb6ef93eff326a252ad334a8aae809d8e', 19],
    ['5.15.2', 8149, 'sourcebuild-toolchained', 7835648, '42d87f68957d745ce9377dfb1d8d63691e19082a7ec29ff421d22779d3142b29', 37],
  ]);
  assert.equal(saved.binaries.filter(row => row.path.endsWith('pdfium.dll')).length, 2);
  assert.equal(saved.pdfium.some(p => p.packageVersion === '5.10.1'), false);
});

test('all three Paddle weight hashes and model license absence are explicit', () => {
  assert.deepEqual(saved.paddleModels.map(m => [m.name, m.weight.bytes, m.weight.sha256]), [
    ['PP-OCRv6_small_det', 9817888, '5043d4ccc8d63402ccea8feefcee4db57077431a873e78d2191836a178a492da'],
    ['PP-OCRv6_small_rec', 21074618, '406e1e689c9a7fbb04178007a3fe10cf852afe7bf8bb3bc6dbb9d532b13bd907'],
    ['PP-LCNet_x1_0_textline_ori', 6743918, '0de2bcf996cf553e2b848dd7b1769dafffc6917b1ccdf55c1d8efe7909fbf743'],
  ]);
  for (const model of saved.paddleModels) {
    assert.deepEqual(model.licenseFiles, []); assert.equal(model.knownApplicableLicense, 'UNKNOWN');
    assert.match(model.engineLicenseDeclaration, /not proof of model weight terms/);
  }
});

test('embedded runtimes, native programs and lock-check counts stay distinct', () => {
  assert.equal(saved.runtimes.electron.version, '44.1.1');
  assert.deepEqual(saved.runtimes.python.map(p => p.version), ['3.12.10', '3.10.11']);
  assert.equal(saved.runtimes.markitdown.version, '0.1.7');
  assert.deepEqual(saved.runtimes.paddle.map(p => [p.name, p.version]), [['paddleocr', '3.7.0'], ['paddlepaddle', '3.3.1'], ['paddlex', '3.7.2']]);
  assert.deepEqual(saved.runtimes.lockChecks.map(p => p.checkedFiles), [35, 4211, 16077]);
  assert.deepEqual(saved.nativePrograms.map(p => p.binary.bytes), [66560, 78848, 41984, 10752]);
  assert.equal(saved.prerequisites.bundledVcRuntimeFiles.length, 9);
  assert.deepEqual(saved.prerequisites.bundledDotnetRuntimeFiles, []);
});

test('Magika Apache declaration does not manufacture an accompanying license or model approval', () => {
  assert.equal(saved.magika.version, '0.6.3'); assert.equal(saved.magika.model.bytes, 3163737);
  assert.equal(saved.magika.model.sha256, 'fe2d2eb49c5f88a9e0a6c048e15d6ffdf86235519c2afc535044de433169ec8c');
  assert.deepEqual(saved.magika.localSupplement.deliveredSameBytesAt, []);
  assert.deepEqual(saved.magika.packageOrModelLicenseFiles, []);
  assert.equal(saved.magika.licenseStatus, 'UNKNOWN');
});

test('repository NOTICE, supplemental MarkItDown license and SBOM do not count as delivered', () => {
  for (const path of ['references/markitdown/NOTICE.md', 'references/markitdown/sbom.cdx.json', 'references/markitdown/licenses/markitdown/LICENSE']) {
    assert.deepEqual(saved.localEvidence.find(row => row.path === path).deliveredSameBytesAt, []);
    assert.equal(saved.payload.some(row => row.path === path), false);
  }
  assert.equal(saved.noticeCoverage.candidateWideNotice, 'ABSENT');
  assert.equal(saved.payload.some(row => !row.path.includes('/') && /notice/i.test(row.path)), false);
  assert.equal(saved.noticeCoverage.markitdownSupplementTree, 'ABSENT');
  assert.equal(saved.payload.some(row => row.path.startsWith('references/markitdown/licenses/')), false);
  assert.ok(saved.legalFiles.some(row => row.path === 'runtime/electron/LICENSES.chromium.html'));
  assert.ok(saved.legalFiles.some(row => row.path.endsWith('/onnxruntime/ThirdPartyNotices.txt')));
  assert.ok(saved.packages.find(p => p.name === 'cobble').licenseFiles.length === 0);
});

test('classification avoids Python path hooks and license-plate source false positives', () => {
  assert.equal(kindOf('x/coloredlogs.pth'), 'PYTHON_PATH_CONFIGURATION');
  assert.equal(kindOf('x/distutils-precedence.pth'), 'PYTHON_PATH_CONFIGURATION');
  assert.equal(isLegal('modelscope/pipelines/cv/license_plate_detection_pipeline.py'), false);
  assert.equal(isLegal('x/LICENSE_win32'), true);
  assert.equal(isLegal('x.dist-info/licenses/vendor/thirdparty.txt'), true);
  assert.equal(kindOf('x/model.onnx'), 'MODEL'); assert.equal(kindOf('x/lib.lib'), 'BINARY');
  assert.equal(saved.modelPayloads.length, 7); // Magika + three ONNX examples + three Paddle weights.
});

test('qualifications are three separate scopes, not a single allowed boolean', () => {
  const q = qualifications();
  assert.deepEqual(Object.keys(q), ['internalCandidateEvaluation', 'externalDistribution', 'productionCaseUse']);
  assert.equal(q.internalCandidateEvaluation.eligible, true);
  assert.equal(q.externalDistribution.distributionAllowed, false); assert.equal(q.productionCaseUse.productionReady, false);
  assert.equal('distributionAllowed' in q.internalCandidateEvaluation, false);
});

const mutations = [
  ['ZIP identity', a => { a.identity.zipSha256 = '0'.repeat(64); }],
  ['manifest identity', a => { a.identity.manifestSha256 = '0'.repeat(64); }],
  ['missing payload', a => { a.payload.pop(); }],
  ['duplicate payload', a => { a.payload[1] = a.payload[0]; }],
  ['missing binary index', a => { a.binaries.pop(); }],
  ['missing model index', a => { a.modelPayloads.pop(); }],
  ['missing NOTICE index', a => { a.legalFiles.pop(); }],
  ['unknown to VERIFIED', a => { a.unknowns[0].status = 'VERIFIED'; }],
  ['deleted unknown', a => { a.unknowns.pop(); }],
  ['cleared unknowns', a => { a.unknowns = []; }],
  ['PDFium certification', a => { a.pdfium[0].compositionStatus = 'VERIFIED'; }],
  ['new PDFium origin borrowed from old evidence', a => { a.pdfium[1].pdfiumVersion.origin = 'pdfium-binaries'; }],
  ['PDFium evidence omitted', a => { a.pdfium = []; }],
  ['Paddle engine terms applied to weight', a => { a.paddleModels[0].knownApplicableLicense = 'Apache-2.0'; }],
  ['Paddle weight certified', a => { a.paddleModels[0].licenseStatus = 'VERIFIED'; }],
  ['Paddle model omitted', a => { a.paddleModels.pop(); }],
  ['Magika model certified', a => { a.magika.licenseStatus = 'VERIFIED'; }],
  ['Electron composition certified', a => { a.runtimes.electron.compositionStatus = 'VERIFIED'; }],
  ['native prerequisites certified', a => { a.prerequisites.status = 'VERIFIED'; }],
  ['distribution elevated', a => { a.qualifications.externalDistribution.distributionAllowed = true; }],
  ['production elevated', a => { a.qualifications.productionCaseUse.productionReady = true; }],
  ['distribution blockers hidden', a => { a.qualifications.externalDistribution.blockers = []; }],
  ['internal approval confused with distribution', a => { a.qualifications.externalDistribution = a.qualifications.internalCandidateEvaluation; }],
];
for (const [name, mutate] of mutations) test('fail-closed: ' + name, () => {
  const altered = structuredClone(saved); mutate(altered); assert.throws(() => validateAudit(altered));
});
for (const [id] of unknowns) test('required unknown retained: ' + id, () => {
  assert.equal(saved.unknowns.find(row => row.id === id)?.status, 'UNKNOWN');
  assert.ok(saved.qualifications.externalDistribution.blockers.includes(id));
});

for (const method of [0, 8]) test('streamed ZIP payload size, SHA and CRC: method ' + method, async t => {
  const data = Buffer.alloc(192 * 1024 + 3, 123), path = await fixture(t, zipBytes([{ name: 'root/中文.bin', data, method }, { name: 'root/empty', data: '', method }]));
  const zip = await openZip(path);
  try {
    const actual = await zip.read(zip.entries[0], true);
    assert.deepEqual(actual.data, data); assert.equal(actual.bytes, data.length); assert.equal(actual.sha256, digest(data));
    assert.equal(actual.crc32, crc32(data).toString(16).padStart(8, '0'));
    assert.equal((await zip.read(zip.entries[1])).bytes, 0);
  } finally { await zip.close(); }
});
for (const name of ['../escape', '/absolute', 'root/../escape', 'C:/drive', 'root\\backslash', 'root//empty', 'root/./dot', 'root/\u0000nul']) {
  test('reject unsafe ZIP member: ' + JSON.stringify(name), () => assert.throws(() => safeMember(name)));
}
for (const [name, rows] of [
  ['case-insensitive duplicate', [{ name: 'root/A' }, { name: 'root/a' }]],
  ['encrypted flag', [{ flags: 0x0801 }]],
  ['unknown compression', [{ method: 99 }]],
  ['symlink', [{ attributes: 0xa0000000 }]],
  ['member budget', [{ bytes: 1024 ** 3 + 1 }]],
]) test('reject ZIP structure: ' + name, async t => {
  await assert.rejects(openZip(await fixture(t, zipBytes(rows))));
});
for (const [name, row] of [
  ['CRC mismatch', { crc: 0 }], ['size overflow', { bytes: 2 }], ['size underflow', { bytes: 99 }],
  ['invalid deflate stream', { raw: Buffer.from('not deflate') }],
]) test('reject streamed payload: ' + name, async t => {
  const zip = await openZip(await fixture(t, zipBytes([row])));
  try { await assert.rejects(zip.read(zip.entries[0])); } finally { await zip.close(); }
});
test('reject archive truncation and bad candidate identity without extraction', async t => {
  const path = await fixture(t, zipBytes([{}]).subarray(0, -1)); await assert.rejects(openZip(path));
  await assert.rejects(auditCandidate(path), /Candidate ZIP length/);
});

test('audit implementation imports only Node built-ins and has no write/network/process APIs', async () => {
  const source = await readFile(new URL('../../tools/wb08/c05-wb07/audit-license-composition.mjs', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from '(.*?)'/g)].map(match => match[1]);
  assert.ok(imports.length >= 8 && imports.every(name => name.startsWith('node:')));
  assert.doesNotMatch(source, /node:(?:https?|net|tls|dns|child_process)|\b(?:fetch|writeFile|createWriteStream|spawn|execFile)\s*\(/);
  assert.match(source, /open\(path, 'r'\)/);
});
