import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const root = join(repo, 'artifacts/WB-08/final-closeout-20261112');
const source = 'c1c30fb265df849b3b14f45c4efdc04a5f82cd2b';
const original = 'artifacts/WB-08/clean-machine-handoff-20261102/kit/样本/';
const pins = [
  ['01-同名甲-合成.txt', 212, '2add9ce65f44b66be2245d8a9685d22379b7b0f45f87b1d41af138e24537a1a2'],
  ['02-同名乙-合成.txt', 250, 'f4ead3ba0e708c876cfdce4c86fbacc3e6d5aca961f33e02206a25d7e54a2650'],
  ['03-文书-合成.docx', 940, '7bbfd01f46fff43755a5fa0d2524fd40244972afeea8e2bd6680237921f1335d'],
  ['04-表格-合成.html', 324, '5bea7069fa032eb50be79a0c439896a5426c25886bdb5d7a720533c71d710ab5'],
  ['05-文字-合成.pdf', 2274, '338bc42529698becbfcee4773784565b56122a318b9d892fe8508d1d4b549e0b'],
  ['07-损坏输入-负例.pdf', 35, 'd63ab23198027f33daf63b59151af6d2687766efdbc78a1336e2a62ce83baa30'],
];
const oldScan = '120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function load() {
  const path = join(root, 'materials-manifest.json');
  assert.ok(existsSync(path), 'the final package must supply its materials manifest');
  return JSON.parse(readFileSync(path, 'utf8'));
}
function bytes(entry) {
  const path = resolve(root, entry.path);
  assert.ok(path.startsWith(join(root, 'materials') + sep));
  return readFileSync(path);
}

test('final materials retain the exact approved source bytes instead of silently altering the business case', () => {
  const manifest = load();
  assert.equal(manifest.sourceCommit, source);
  for (const [name, size, digest] of pins) {
    const entry = manifest.entries.find(row => row.source?.path === original + name);
    assert.ok(entry, `missing original input: ${name}`);
    assert.equal(entry.source.commit, source);
    assert.equal(entry.bytes, size);
    assert.equal(entry.sha256, digest);
    const raw = bytes(entry);
    assert.equal(raw.length, size);
    assert.equal(sha(raw), digest);
    assert.deepEqual(raw, execFileSync('git', ['show', `${source}:${original}${name}`], { cwd: repo }));
  }
});

test('the import list covers five routes and keeps broken input and reviewer truth out of the positive case', () => {
  const manifest = load();
  const positive = manifest.entries.filter(row => row.role === 'positive');
  const negative = manifest.entries.filter(row => row.role === 'negative');
  assert.equal(positive.length, 6);
  assert.deepEqual([...new Set(positive.map(row => row.format))].sort(),
    ['docx', 'html', 'pdf_scan', 'pdf_text', 'txt']);
  assert.equal(negative.length, 1);
  assert.equal(negative[0].format, 'pdf_broken');
  assert.ok(negative[0].path.startsWith('materials/negative/'));
  assert.ok(positive.every(row => row.path.startsWith('materials/positive/')));
  assert.deepEqual(manifest.importPositive, positive.map(row => row.path));
  assert.ok(!manifest.importPositive.some(path => /reviewer|negative|truth|\.json$/iu.test(path)));
  assert.equal(manifest.productExecuted, false);
  assert.equal(manifest.ocrExecuted, false);
  assert.equal(manifest.productCandidateBound, false);
  for (const entry of manifest.entries) assert.equal(sha(bytes(entry)), entry.sha256);
});

test('the new scan is two genuine image pages with no embedded text, external actions or reused old payload', () => {
  const manifest = load();
  const scan = manifest.entries.find(row => row.format === 'pdf_scan');
  assert.ok(scan);
  assert.equal(scan.sha256, 'b5d6b2c4bc61950080effe98cd9b85dbe0e154f7d989e8ac875aaa4feb5296ba');
  assert.notEqual(scan.sha256, oldScan);
  const python = join(repo, '.runtime/mineru-3.4.5-cpu/python/python.exe');
  const inspect = String.raw`
import hashlib, io, json, sys, zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
repo, root = map(Path, sys.argv[1:3])
sys.path.insert(0, str(repo / '.runtime/mineru-3.4.5-cpu/packages'))
from pypdf import PdfReader
from PIL import Image
manifest = json.loads((root / 'materials-manifest.json').read_text('utf-8'))
scan = next(row for row in manifest['entries'] if row['format'] == 'pdf_scan')
reader = PdfReader(root / scan['path'])
assert len(reader.pages) == 2
assert not reader.is_encrypted
assert '/OpenAction' not in reader.trailer['/Root']
assert '/AcroForm' not in reader.trailer['/Root']
assert '/AA' not in reader.trailer['/Root'] and '/Names' not in reader.trailer['/Root']
truth = json.loads((root / manifest['reviewerTruth']).read_text('utf-8'))
expected = [
['合成验收回执','当事人：澄帆公司','事由：办公用品采购','日期：2026年11月12日','金额：208元','仅供流程验收'],
['合成材料清单','当事人：澄帆公司','编号：FINAL-SCAN-02','说明：验收后保留原件','本页不含真实案件信息','第2页']]
assert truth['scan']['runLabel'] == 'WB08-FINAL-20261112'
assert [row['lines'] for row in truth['scan']['pages']] == expected
for index, page in enumerate(reader.pages):
    assert not (page.extract_text() or '').strip()
    assert not page.get('/Annots')
    assert not page.get('/AA')
    resources = page['/Resources'].get_object()
    assert not resources.get('/Font')
    images = list(page.images)
    assert len(images) == 1 and images[0].image.size == (480, 640)
    check = truth['scan']['pages'][index]
    raw = (root / check['rasterPath']).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == check['rasterSha256']
    original = Image.open(io.BytesIO(raw)).convert('RGB')
    assert original.tobytes() == images[0].image.convert('RGB').tobytes()
    assert len(check['sensitiveRegions']) == 1
    box = check['sensitiveRegions'][0]['bbox']
    assert check['sensitiveRegions'][0]['text'] == '澄帆公司'
    assert 0 <= box[0] < box[2] < 480 and 0 <= box[1] < box[3] < 640
docx = next(row for row in manifest['entries'] if row['format'] == 'docx')
with zipfile.ZipFile(root / docx['path']) as archive:
    assert archive.testzip() is None
    for member in archive.namelist():
        if member.endswith('.rels'):
            tree = ET.fromstring(archive.read(member))
            assert all(row.get('TargetMode') != 'External' for row in tree)
    assert '100元' in archive.read('word/document.xml').decode('utf-8')
html = next(row for row in manifest['entries'] if row['format'] == 'html')
text = (root / html['path']).read_text('utf-8')
assert '<table>' in text and '办公用品' in text and '100元' in text
assert '<script' not in text.lower() and 'href=' not in text.lower()
print(json.dumps({'pages': 2, 'imagePages': 2, 'textPages': 0, 'externalDocxRelationships': 0}))
`;
  const result = JSON.parse(execFileSync(python, ['-X', 'utf8', '-B', '-c', inspect, repo, root],
    { cwd: repo, encoding: 'utf8', timeout: 30_000 }));
  assert.deepEqual(result, { pages: 2, imagePages: 2, textPages: 0, externalDocxRelationships: 0 });
});

test('reviewer expectations expose identity decisions and preserve the decoy as a negative control rather than a false ID', () => {
  const manifest = load();
  const truthBytes = readFileSync(join(root, manifest.reviewerTruth));
  assert.equal(sha(truthBytes), manifest.reviewerTruthSha256);
  const truth = JSON.parse(truthBytes.toString('utf8'));
  assert.equal(truth.scope, 'REVIEWER_ONLY_SYNTHETIC_GROUND_TRUTH_NOT_FOR_IMPORT');
  assert.deepEqual(truth.sameNamePeople, ['采购方王同名', '供货方王同名']);
  assert.equal(truth.sameNameExpected, 'two-explicitly-separated-entities');
  assert.ok(truth.negativeControls.some(row => row.literal === 'EXAMPLE-NOT-ID-001'
    && row.expected === 'not-an-identity-number'));
  assert.ok(truth.nonSensitivePreserve.includes('208元'));
  assert.equal(truth.scan.oldScanReused, false);
  assert.equal(truth.scan.pages.length, 2);
  assert.ok(truth.inputs.every(row => manifest.entries.some(entry => entry.path === row.path)
    && row.expectedReview.length > 0));
});
