// Local, read-only Candidate 09 audit. Only Node built-ins; no extraction,
// subprocesses, downloads, product execution, or release-state mutation.
// CLI emits JSON to stdout; the caller may redirect it to an audit artifact.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw, crc32 } from 'node:zlib';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const defaultArchive = resolve(root, '../orca-wb08-smoke/.task-work/paddle-build/paddle-20261122-09/PaddleOCR-offline-20261122-09.zip');
export const pins = Object.freeze({
  productCommit: '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32',
  zipBytes: 553912983,
  zipSha256: '52781ff2c5d5bd03bb05abb3200695f8f16b4bf033dd76290b4a740177080d30',
  manifestSha256: '2e00039a5c4b9b270174566d01945634e5bbe3170632d81acd6effd6d8b21e03',
  archiveRoot: 'CaseRedactor-Paddle', entries: 20741, unpackedBytes: 1393752351,
});
const sort = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const legalName = /(?:^|\/)(?:licen[cs]e(?:[._-][^/]*)?|licenses\.chromium\.html|copying(?:[._-][^/]*)?|copyright(?:[._-][^/]*)?|notice(?:[._-][^/]*)?|thirdpartynotices(?:[._-][^/]*)?|authors(?:[._-][^/]*)?)$/i;
export const isLegal = path => /\.dist-info\/licenses\/|\/BUILD_LICENSES\//i.test(path)
  || (legalName.test(path) && !/\.(?:py|pyi|pyc|xml|c|h|cpp|hpp|js|mjs)$/i.test(path));
export function kindOf(path) {
  if (isLegal(path)) return 'LICENSE_OR_NOTICE';
  if (/\.(?:exe|dll|pyd|so|node|dylib|lib|a|obj|o|wasm)$/i.test(path)) return 'BINARY';
  if (/\.(?:onnx|pdiparams|pdmodel|safetensors|pt|tflite)$/i.test(path)) return 'MODEL';
  // Python .pth files alter module search paths; they are not PyTorch weights.
  if (/\.pth$/i.test(path)) return 'PYTHON_PATH_CONFIGURATION';
  if (path.endsWith('.dist-info/METADATA')) return 'PACKAGE_METADATA';
  return 'OTHER';
}
export function safeMember(name) {
  assert.ok(name && !/[\\:]/.test(name) && [...name].every(c => c.codePointAt(0) >= 32 && c.codePointAt(0) !== 127)
    && name.split('/').every(p => p && p !== '.' && p !== '..'), 'Unsafe ZIP path');
  return name;
}
async function range(fd, offset, bytes) {
  const buffer = Buffer.alloc(bytes);
  let done = 0;
  while (done < bytes) {
    const result = await fd.read(buffer, done, bytes - done, offset + done);
    assert.ok(result.bytesRead, 'Truncated ZIP'); done += result.bytesRead;
  }
  return buffer;
}
export async function hashLocal(path, collect = false) {
  const hash = createHash('sha256'), chunks = []; let bytes = 0;
  const info = await lstat(path); assert.ok(info.isFile() && !info.isSymbolicLink(), 'Regular local file required');
  for await (const chunk of createReadStream(path)) {
    bytes += chunk.length; hash.update(chunk);
    if (collect) { assert.ok(bytes <= 32 * 1024 ** 2, 'Local text budget'); chunks.push(chunk); }
  }
  return { bytes, sha256: hash.digest('hex'), ...(collect ? { data: Buffer.concat(chunks) } : {}) };
}

// Bounded classic-ZIP reader. Candidate 09 is not ZIP64. Reject unsupported
// forms instead of silently miscounting or treating their metadata as proof.
export async function openZip(path) {
  const fd = await open(path, 'r');
  try {
    const size = (await fd.stat()).size;
    assert.ok(size >= 22, 'Truncated ZIP');
    const tail = await range(fd, Math.max(0, size - 65557), Math.min(size, 65557));
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { end = i; break; }
    }
    assert.ok(end >= 0, 'Missing ZIP EOCD');
    assert.equal(tail.readUInt16LE(end + 4), 0, 'Multi-disk ZIP');
    assert.equal(tail.readUInt16LE(end + 6), 0, 'Multi-disk ZIP');
    const count = tail.readUInt16LE(end + 10), length = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16);
    assert.equal(tail.readUInt16LE(end + 8), count, 'ZIP disk count');
    assert.ok(count < 65535 && length < 0xffffffff && offset < 0xffffffff, 'ZIP64 unsupported');
    assert.ok(length <= 32 * 1024 ** 2, 'ZIP directory budget');
    assert.equal(offset + length, size - tail.length + end, 'ZIP directory bounds');
    const directory = await range(fd, offset, length), entries = [], names = new Set();
    let cursor = 0, previousEnd = 0;
    for (let i = 0; i < count; i++) {
      assert.ok(cursor + 46 <= length, 'Truncated central header');
      assert.equal(directory.readUInt32LE(cursor), 0x02014b50, 'Central signature');
      const flags = directory.readUInt16LE(cursor + 8), method = directory.readUInt16LE(cursor + 10);
      const nameBytes = directory.readUInt16LE(cursor + 28), extra = directory.readUInt16LE(cursor + 30), comment = directory.readUInt16LE(cursor + 32);
      assert.ok(cursor + 46 + nameBytes + extra + comment <= length, 'Central name bounds');
      const name = safeMember(directory.subarray(cursor + 46, cursor + 46 + nameBytes).toString('utf8'));
      assert.ok(!names.has(name.toLowerCase()), 'Duplicate ZIP path'); names.add(name.toLowerCase());
      assert.equal(flags & ~0x0808, 0, 'Unsupported ZIP flags');
      assert.ok(method === 0 || method === 8, 'Unsupported ZIP compression');
      assert.equal(directory.readUInt16LE(cursor + 34), 0, 'Multi-disk entry');
      const attributes = directory.readUInt32LE(cursor + 38);
      assert.notEqual((attributes >>> 16) & 0xf000, 0xa000, 'ZIP symlink');
      const entry = { name, flags, method, crc: directory.readUInt32LE(cursor + 16),
        compressedBytes: directory.readUInt32LE(cursor + 20), bytes: directory.readUInt32LE(cursor + 24),
        localOffset: directory.readUInt32LE(cursor + 42) };
      assert.ok(entry.bytes <= 1024 ** 3 && entry.compressedBytes < 0xffffffff, 'ZIP member budget/ZIP64');
      const header = await range(fd, entry.localOffset, 30);
      assert.equal(header.readUInt32LE(0), 0x04034b50, 'Local signature');
      assert.equal(header.readUInt16LE(6), flags, 'Local flags');
      assert.equal(header.readUInt16LE(8), method, 'Local method');
      const localNameBytes = header.readUInt16LE(26), localExtra = header.readUInt16LE(28);
      assert.equal((await range(fd, entry.localOffset + 30, localNameBytes)).toString('utf8'), name, 'Local name');
      entry.start = entry.localOffset + 30 + localNameBytes + localExtra;
      assert.ok(entry.localOffset >= previousEnd && entry.start + entry.compressedBytes <= offset, 'Overlapping/out-of-bounds entry');
      previousEnd = entry.start + entry.compressedBytes;
      if (!(flags & 8)) {
        assert.equal(header.readUInt32LE(14), entry.crc, 'Local CRC');
        assert.equal(header.readUInt32LE(18), entry.compressedBytes, 'Local compressed size');
        assert.equal(header.readUInt32LE(22), entry.bytes, 'Local size');
      }
      entries.push(entry); cursor += 46 + nameBytes + extra + comment;
    }
    assert.equal(cursor, length, 'Unread central bytes');
    return { entries, close: () => fd.close(), async read(entry, collect = false) {
      const hash = createHash('sha256'), chunks = []; let bytes = 0, crc = 0;
      assert.ok(!collect || entry.bytes <= 32 * 1024 ** 2, 'ZIP text budget');
      const sink = async source => {
        for await (const chunk of source) {
          bytes += chunk.length; assert.ok(bytes <= entry.bytes, 'Inflated size exceeds declaration');
          hash.update(chunk); crc = crc32(chunk, crc); if (collect) chunks.push(chunk);
        }
      };
      if (entry.compressedBytes) {
        const source = createReadStream(path, { fd: fd.fd, autoClose: false, start: entry.start,
          end: entry.start + entry.compressedBytes - 1, highWaterMark: 64 * 1024 });
        await pipeline(...(entry.method === 8 ? [source, createInflateRaw(), sink] : [source, sink]));
      }
      assert.equal(bytes, entry.bytes, `ZIP length ${entry.name}`);
      assert.equal(crc, entry.crc, `ZIP CRC ${entry.name}`);
      return { bytes, sha256: hash.digest('hex'), crc32: crc.toString(16).padStart(8, '0'),
        ...(collect ? { data: Buffer.concat(chunks) } : {}) };
    } };
  } catch (error) { await fd.close(); throw error; }
}

export const unknowns = Object.freeze([
  ['PDFIUM_7999_COMPOSITION', '5.13.0 / PDFium 153.0.7999.0: static third-party sources, codecs, ICU data, libc++/compiler-rt and effective build inputs are not exhaustively bound to the actual DLL; preserved license files do not certify completeness.'],
  ['PDFIUM_8149_COMPOSITION', '5.15.2 / PDFium 159.0.8149.0 sourcebuild-toolchained: exact historical checkout, toolchain, effective flags, linked components/headers/data and notice applicability are UNKNOWN; old 7891/7999 evidence cannot certify 8149.'],
  ['COBBLE_MAIN_LICENSE', 'MarkItDown still contains cobble 0.1.4; authoritative complete main-package copyright/license is missing; README, author fields and generic templates are not substitutes.'],
  ['MARKITDOWN_NOTICE_DELIVERY', 'Repository MarkItDown NOTICE, SBOM and supplemental license tree are absent from the ZIP; local files are evidence outside the candidate, not delivered notices.'],
  ['PADDLE_MODEL_LICENSE_BINDING', 'All three exact Paddle weights lack model-local LICENSE/NOTICE/model-card license provenance in this ZIP; Apache-2.0 engine declarations do not establish the weight terms.'],
  ['MAGIKA_MODEL_NOTICE_DELIVERY', 'Magika 0.6.3 declares Apache-2.0 and a local supplemental LICENSE exists, but no package/model LICENSE or model-specific notice binding is shipped with standard_v3_3/model.onnx.'],
  ['RUNTIME_NATIVE_COMPOSITION', 'Electron Chromium notice and Python licenses exist, but full native/transitive component-to-notice coverage (Paddle libraries, VC++ redistribution and other bundled binaries) is not exhaustively reviewed.'],
  ['NATIVE_PREREQUISITES', 'Four first-party hosts are pinned; local build scripts target Framework64/v4.0.30319, not bundled modern dotnet; deployed .NET/VC++ prerequisites, exact supported minimum and redistribution rights remain unverified in this local static audit.'],
  ['FINAL_NOTICE_OBLIGATIONS', 'No candidate-wide NOTICE/release license index is shipped; final attribution, text reachability and behavior/non-endorsement obligations have not been signed off for these exact bytes.'],
]);
export function qualifications() {
  return {
    internalCandidateEvaluation: { status: 'ELIGIBLE_FOR_INTERNAL_EVALUATION', eligible: true,
      basis: ['docs/WorkBuddy交付收口任务书.md:2026-10-11', 'docs/superpowers/plans/2026-11-24-wb08-wb09-closeout.md:C05'],
      scope: 'License uncertainty does not prohibit internal candidate functional/closeout evaluation; this is not functional acceptance.',
      blockers: ['C03/C04 and other outstanding functional evidence are not resolved by this audit.'] },
    externalDistribution: { status: 'BLOCKED', distributionAllowed: false,
      basis: 'Actual candidate composition/notice gaps remain; local inventory is not permission to distribute.', blockers: unknowns.map(([id]) => id) },
    productionCaseUse: { status: 'NOT_AUTHORIZED', productionReady: false,
      basis: 'No production authorization or formal case-use acceptance in this task.', blockers: ['Production authorization and formal acceptance remain outstanding.', ...unknowns.map(([id]) => id)] },
  };
}
export function validateAudit(audit) {
  assert.deepEqual(audit.identity, { ...pins, manifestEntries: pins.entries - 1, verifiedPayloadEntries: pins.entries, verifiedPayloadBytes: pins.unpackedBytes });
  assert.deepEqual(audit.unknowns, unknowns.map(([id, reason]) => ({ id, status: 'UNKNOWN', reason })),'Unknown composition must remain UNKNOWN');
  assert.deepEqual(audit.qualifications, qualifications(), 'Three independent qualifications must remain fail-closed');
  assert.equal(audit.payload.length, pins.entries);
  assert.equal(new Set(audit.payload.map(row => row.path.toLowerCase())).size, pins.entries);
  const map = new Map(audit.payload.map(row => [row.path, row]));
  for (const row of audit.payload) {
    safeMember(row.path); assert.equal(row.kind, kindOf(row.path));
    assert.ok(Number.isSafeInteger(row.bytes) && row.bytes >= 0 && /^[a-f0-9]{64}$/.test(row.sha256));
    assert.ok(/^[a-f0-9]{8}$/.test(row.crc32));
  }
  assert.equal(audit.payload.reduce((total, row) => total + row.bytes, 0), pins.unpackedBytes);
  assert.equal(map.get('便携清单.json').sha256, pins.manifestSha256);
  for (const [key, kind] of [['binaries', 'BINARY'], ['modelPayloads', 'MODEL'], ['legalFiles', 'LICENSE_OR_NOTICE']]) {
    assert.deepEqual(audit[key], audit.payload.filter(row => row.kind === kind));
  }
  assert.deepEqual(audit.pdfium.map(pdf => [pdf.packageVersion, pdf.pdfiumVersion.build, pdf.pdfiumVersion.origin]),
    [['5.13.0', 7999, 'pdfium-binaries'], ['5.15.2', 8149, 'sourcebuild-toolchained']]);
  for (const pdf of audit.pdfium) {
    assert.deepEqual(pdf.binary, map.get(pdf.binary.path));
    assert.equal(pdf.compositionStatus, 'UNKNOWN');
    assert.ok(pdf.licenseFiles.length > 0);
    for (const row of pdf.licenseFiles) assert.deepEqual(row, map.get(row.path));
  }
  assert.deepEqual(audit.paddleModels.map(model => model.name), ['PP-OCRv6_small_det', 'PP-OCRv6_small_rec', 'PP-LCNet_x1_0_textline_ori']);
  assert.equal(audit.runtimes.electron.compositionStatus, 'UNKNOWN');
  assert.equal(audit.prerequisites.status, 'UNKNOWN');
  assert.deepEqual(audit.nativePrograms.map(program => program.name), ['MineruHost', 'SidecarHost', 'PathBroker', 'SecretPrompt']);
  for (const model of audit.paddleModels) {
    assert.equal(model.licenseStatus, 'UNKNOWN'); assert.equal(model.knownApplicableLicense, 'UNKNOWN');
    assert.deepEqual(model.weight, map.get(model.weight.path));
  }
  assert.equal(audit.magika.licenseStatus, 'UNKNOWN');
  return true;
}
function fields(text) {
  const lines = text.split(/\r?\n\r?\n/, 1)[0].replace(/\r/g, '').replace(/\n[ \t]+/g, ' ').split('\n');
  const all = name => lines.filter(line => line.startsWith(name + ': ')).map(line => line.slice(name.length + 2));
  return { name: all('Name')[0], version: all('Version')[0], licenseExpression: all('License-Expression'),
    licenseDeclaration: all('License'), licenseClassifiers: all('Classifier').filter(v => v.startsWith('License ::')),
    declaredLicenseFiles: all('License-File'), requiresDist: all('Requires-Dist') };
}
async function localEvidence() {
  const paths = [
    'references/markitdown/NOTICE.md', 'references/markitdown/sbom.cdx.json', 'references/markitdown/runtime-lock.json',
    'references/paddle/model-lock.json', 'references/paddle/runtime-lock.json', 'references/paddle/acquisition.json',
    'references/paddle/README.md', 'references/runtime/python-3.12.10-embed-amd64.files.json',
    ...['mineru-host', 'sidecar-host', 'path-broker', 'secret-prompt'].map(n => `tools/windows/build-${n}.mjs`),
    'docs/verification/WB07-重新收口与依赖替换验证-20261019.md',
  ];
  async function walk(dir) {
    for (const name of (await readdir(join(root, dir))).sort(sort)) {
      const path = dir + '/' + name, info = await lstat(join(root, path));
      assert.ok(!info.isSymbolicLink(), 'Local evidence symlink');
      if (info.isDirectory()) await walk(path); else if (info.isFile()) paths.push(path);
    }
  }
  await walk('references/markitdown/licenses');
  await walk('references/release-licenses');
  const results = [];
  for (const path of paths.sort(sort)) {
    const { bytes, sha256 } = await hashLocal(join(root, path)); results.push({ path, bytes, sha256, deliveredSameBytesAt: [] });
  }
  return results;
}

export async function auditCandidate(archive = defaultArchive) {
  const archiveHash = await hashLocal(archive);
  assert.equal(archiveHash.bytes, pins.zipBytes, 'Candidate ZIP length');
  assert.equal(archiveHash.sha256, pins.zipSha256, 'Candidate ZIP SHA-256');
  const zip = await openZip(archive), payload = [], texts = new Map();
  let manifest;
  try {
    assert.equal(zip.entries.length, pins.entries, 'Candidate member count');
    const entry = zip.entries.find(row => row.name === pins.archiveRoot + '/便携清单.json');
    assert.ok(entry, 'Missing portable manifest');
    const manifestRead = await zip.read(entry, true);
    assert.equal(manifestRead.sha256, pins.manifestSha256, 'Candidate manifest SHA-256');
    manifest = JSON.parse(manifestRead.data);
    assert.equal(manifest.archiveRoot, pins.archiveRoot);
    assert.equal(manifest.selfDigestExcluded, '便携清单.json');
    const declared = new Map();
    for (const row of manifest.entries) {
      safeMember(row.path); assert.ok(!declared.has(row.path.toLowerCase()), 'Duplicate manifest path');
      declared.set(row.path.toLowerCase(), row);
    }
    assert.equal(declared.size, pins.entries - 1);
    for (const row of zip.entries) {
      assert.ok(row.name.startsWith(pins.archiveRoot + '/'), 'Archive root');
      const path = row.name.slice(pins.archiveRoot.length + 1), kind = kindOf(path);
      const collect = path.endsWith('/METADATA') || /(?:version(?:\.json)?|runtime-lock\.json|model-lock\.json|python-3\.12\.10-embed-amd64\.files\.json)$/.test(path);
      const read = row === entry ? manifestRead : await zip.read(row, collect);
      const actual = { path, kind, bytes: read.bytes, sha256: read.sha256, crc32: read.crc32 };
      if (path !== '便携清单.json') {
        const expected = declared.get(path.toLowerCase());
        assert.ok(expected && expected.path === path, `Unlisted member ${path}`);
        assert.deepEqual([actual.bytes, actual.sha256], [expected.bytes, expected.sha256], `Manifest mismatch ${path}`);
        declared.delete(path.toLowerCase());
      }
      payload.push(actual); if (collect) texts.set(path, read.data.toString('utf8'));
    }
    assert.equal(declared.size, 0, 'Manifest member missing from archive');
  } finally { await zip.close(); }
  payload.sort((a, b) => sort(a.path, b.path));
  const byPath = new Map(payload.map(row => [row.path, row]));
  const get = path => { assert.ok(byPath.has(path), `Required member ${path}`); return byPath.get(path); };
  const legalFiles = payload.filter(row => row.kind === 'LICENSE_OR_NOTICE');
  const packages = payload.filter(row => row.kind === 'PACKAGE_METADATA').map(row => {
    const metadata = fields(texts.get(row.path));
    assert.ok(metadata.name && metadata.version, `Invalid package metadata ${row.path}`);
    const dir = row.path.slice(0, -'METADATA'.length);
    const licenseFiles = legalFiles.filter(f => f.path.startsWith(dir)).map(f => f.path);
    const base = dir.replace(/[^/]+\.dist-info\/$/, '');
    const packageName = ({ 'paddlepaddle': 'paddle', 'opencv-contrib-python': 'cv2', 'pillow': 'PIL' })[metadata.name.toLowerCase()]
      ?? metadata.name.replaceAll('-', '_');
    const packageTreeLegalFiles = legalFiles.filter(f => f.path.startsWith(base + packageName + '/')).map(f => f.path);
    return { metadata: row, ...metadata, licenseFiles, packageTreeLegalFiles,
      associationBasis: 'dist-info path and conventional package directory; not exhaustive legal applicability', coverageStatus: 'NOT_LEGALLY_VERIFIED' };
  });
  const evidence = await localEvidence();
  for (const local of evidence) {
    local.deliveredSameBytesAt = payload.filter(row => row.sha256 === local.sha256 && row.bytes === local.bytes).map(row => row.path);
    // Identical Apache boilerplate under an unrelated package does not prove
    // attribution/applicability. Keep byte correlation separate from coverage.
    if (/runtime-lock\.json$|model-lock\.json$|python-3\.12\.10-embed-amd64\.files\.json$/.test(local.path)) {
      assert.deepEqual([get(local.path).bytes, get(local.path).sha256], [local.bytes, local.sha256], 'Local/packaged lock identity');
    }
  }
  const pdfium = packages.filter(p => p.name === 'pypdfium2').map(p => {
    const base = p.metadata.path.replace(/pypdfium2-[^/]+\.dist-info\/METADATA$/, '');
    return { packageVersion: p.version, declaredLicense: p.licenseDeclaration, metadata: p.metadata.path,
      wrapperVersion: JSON.parse(texts.get(base + 'pypdfium2/version.json')),
      pdfiumVersion: JSON.parse(texts.get(base + 'pypdfium2_raw/version.json')),
      binary: get(base + 'pypdfium2_raw/pdfium.dll'),
      licenseFiles: legalFiles.filter(row => p.licenseFiles.includes(row.path)), compositionStatus: 'UNKNOWN',
      applicability: 'Bundled BUILD_LICENSES may include platform/feature supersets; filenames/count do not prove linked component coverage.' };
  });
  assert.equal(pdfium.length, 2); assert.deepEqual(pdfium.map(p => p.packageVersion), ['5.13.0', '5.15.2']);
  const modelLock = JSON.parse(texts.get('references/paddle/model-lock.json'));
  const paddleModels = modelLock.models.map(model => {
    const files = model.files.map(row => {
      const actual = get('.runtime/paddleocr-cpu/' + row.path);
      assert.deepEqual([actual.bytes, actual.sha256], [row.bytes, row.sha256], 'Paddle model lock'); return actual;
    });
    return { name: model.name, files, weight: files.find(f => f.path.endsWith('.pdiparams')),
      knownApplicableLicense: 'UNKNOWN', licenseStatus: 'UNKNOWN',
      engineLicenseDeclaration: 'Apache-2.0 (PaddleOCR/PaddleX; not proof of model weight terms)',
      licenseFiles: legalFiles.filter(row => row.path.startsWith('.runtime/paddleocr-cpu/' + model.directory + '/')) };
  });
  const lockChecks = [];
  for (const [lockPath, prefix] of [['references/runtime/python-3.12.10-embed-amd64.files.json', '.runtime/python/'],
    ['references/markitdown/runtime-lock.json', '.runtime/markitdown-0.1.7/'], ['references/paddle/runtime-lock.json', '.runtime/paddleocr-cpu/']]) {
    const lock = JSON.parse(texts.get(lockPath));
    const rows = lock.entries ?? lock.files;
    assert.ok(Array.isArray(rows), 'Runtime lock entries');
    for (const row of rows) {
      const actual = get(prefix + row.path); assert.deepEqual([actual.bytes, actual.sha256], [row.bytes, row.sha256], `Runtime lock ${actual.path}`);
    }
    lockChecks.push({ path: lockPath, checkedFiles: rows.length, status: 'BYTES_MATCH',
      scope: 'Declared lock rows only; full actual payload is independently inventoried.' });
  }
  const paddleRuntime = JSON.parse(texts.get('references/paddle/runtime-lock.json'));
  const audit = {
    schemaVersion: 1, task: 'WB08-C05-P1-WB07-LOCAL-COMPOSITION-20261125',
    method: { networkRequests: 0, githubRequests: 0, vmActions: 0, productExecutions: 0, extractionWrites: 0,
      inputs: 'Original Candidate 09 ZIP and repository-local preserved files only; no upstream lookup.',
      verification: 'Whole ZIP SHA-256; every member streamed with SHA-256/CRC32/size and exact manifest-set comparison.',
      legalBoundary: 'Byte identity and declared terms are evidence, not exhaustive legal clearance; UNKNOWN is never VERIFIED.' },
    archive: '../orca-wb08-smoke/.task-work/paddle-build/paddle-20261122-09/PaddleOCR-offline-20261122-09.zip',
    identity: { ...pins, manifestEntries: manifest.entries.length, verifiedPayloadEntries: payload.length,
      verifiedPayloadBytes: payload.reduce((sum, row) => sum + row.bytes, 0) },
    manifest: { path: '便携清单.json', declaredEntries: manifest.declaredEntries, declaredBytes: manifest.declaredBytes,
      runtime: manifest.runtime, selfDigestExcluded: manifest.selfDigestExcluded },
    qualifications: qualifications(), unknowns: unknowns.map(([id, reason]) => ({ id, status: 'UNKNOWN', reason })),
    pdfium,
    pdfParsingDependencies: packages.filter(p => /^(?:pypdfium2|pdfminer-six|pdfminer\.six|pdfplumber|pillow|cryptography|cffi|pycparser)$/i.test(p.name)),
    runtimes: {
      electron: { version: texts.get('runtime/electron/version').trim(), binary: get('runtime/electron/electron.exe'),
        licenseFiles: legalFiles.filter(row => row.path.startsWith('runtime/electron/')), compositionStatus: 'UNKNOWN' },
      python: [ { version: manifest.runtime.python, versionBasis: 'Portable manifest plus embedded runtime file-lock comparison',
        binary: get('.runtime/python/python.exe'), license: get('.runtime/python/LICENSE.txt') },
      { version: paddleRuntime.python, versionBasis: 'Packaged Paddle runtime lock plus file-lock comparison',
        binary: get('.runtime/paddleocr-cpu/python/python.exe'), license: get('.runtime/paddleocr-cpu/python/LICENSE.txt') } ],
      markitdown: packages.find(p => p.name === 'markitdown'),
      paddle: packages.filter(p => ['paddlepaddle', 'paddleocr', 'paddlex'].includes(p.name)), lockChecks,
    },
    magika: { version: packages.find(p => p.name === 'magika').version,
      model: get('.runtime/markitdown-0.1.7/magika/models/standard_v3_3/model.onnx'),
      declaredLicense: 'Apache-2.0', licenseStatus: 'UNKNOWN',
      localSupplement: evidence.find(row => row.path === 'references/markitdown/licenses/magika/LICENSE'),
      packageOrModelLicenseFiles: legalFiles.filter(row => /\/(?:magika\/|magika-[^/]+\.dist-info\/)/.test(row.path)) },
    paddleModels,
    nativePrograms: ['MineruHost', 'SidecarHost', 'PathBroker', 'SecretPrompt'].map(name => ({ name,
      binary: get(`out/native/${name}.exe`), ownership: 'FIRST_PARTY', version: 'Candidate source ' + pins.productCommit,
      prerequisite: '.NET Framework CLR v4 family per local build scripts; minimum deployment version UNKNOWN', licenseClearance: 'NOT_GRANTED' })),
    prerequisites: { bundledVcRuntimeFiles: payload.filter(row => /(?:vcruntime|msvcp)[^/]*\.dll$/i.test(row.path)),
      bundledDotnetRuntimeFiles: payload.filter(row => /(?:^|\/)(?:coreclr|hostfxr|clr)\.dll$|\.runtimeconfig\.json$/.test(row.path)),
      status: 'UNKNOWN', scope: 'Static package presence only; no machine registry, prerequisite installer or target runtime executed.' },
    noticeCoverage: {
      candidateWideNotice: legalFiles.some(row => /^(?:NOTICE(?:\.[^/]+)?|THIRD[-_]PARTY[-_]NOTICES(?:\.[^/]+)?)$/i.test(row.path)) ? 'PRESENT' : 'ABSENT',
      markitdownNotice: byPath.has('references/markitdown/NOTICE.md') ? 'PRESENT' : 'ABSENT',
      markitdownSupplementTree: payload.some(row => row.path.startsWith('references/markitdown/licenses/')) ? 'PRESENT' : 'ABSENT',
      modelSpecificLicenseNotices: legalFiles.some(row => row.path.startsWith('.runtime/paddleocr-cpu/models/')
        || row.path.startsWith('.runtime/markitdown-0.1.7/magika/models/')) ? 'PRESENT_REQUIRES_REVIEW' : 'ABSENT',
      caution: 'Many upstream license files and Chromium/ONNX/OpenCV notices exist, but are not a final candidate-wide notice/obligation review.',
    },
    localEvidence: evidence, packages, binaries: payload.filter(row => row.kind === 'BINARY'),
    modelPayloads: payload.filter(row => row.kind === 'MODEL'), legalFiles, payload,
  };
  validateAudit(audit); return audit;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.ok(process.argv.length <= 3, 'Usage: node audit-license-composition.mjs [original-zip]');
  const audit = await auditCandidate(process.argv[2] ? resolve(process.argv[2]) : defaultArchive);
  // One row per payload makes the complete machine inventory reviewable without
  // dumping ~150k lines. Still a single valid JSON document, no sidecar writes.
  const { payload, ...summary } = audit;
  const header = JSON.stringify(summary, null, 2);
  process.stdout.write(header.slice(0, -2) + ',\n  "payload": [\n' + payload.map(row => '    ' + JSON.stringify(row)).join(',\n') + '\n  ]\n}\n');
}
