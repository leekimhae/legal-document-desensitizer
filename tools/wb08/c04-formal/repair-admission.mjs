import assert from 'node:assert/strict';
import { withPinnedZip } from '../../portable/zip-read.mjs';
import { verifyPaddleCandidateZip } from '../verify-paddle-candidate-zip.mjs';
import { logicalName, metadataLimit, parseJson, plainPath, readPinned, sha256, under, validPin } from './pinned-files.mjs';

const manifestName = '便携清单.json';
const supportedRoots = new Set(['CaseRedactor-Paddle', '法律文书脱敏助手-便携版']);
const receiptPath = 'artifacts/WB-08/paddle-20261122-09/candidate.json';
const receiptPins = [
  { bytes: 3356, sha256: 'af30b0af0da2965c7b5ddfeef34fa0d8e3e476566026aed5f86103902776aadf' },
  { bytes: 3255, sha256: 'aa3655551b37b828f8e5af46137a2b7417f24a013ab8b739f780f7d3031eceb3' },
];
export const candidate09ProductCommit = '35d420c971d8abcc2ef9ee9efdf7cc2119b46d32';

async function checkedArchive(path, verify) {
  const before = await plainPath(path);
  assert.ok(before.isFile(), 'REGULAR_ZIP_REQUIRED');
  const result = await verify();
  const after = await plainPath(path);
  assert.ok(after.isFile() && ['dev', 'ino', 'size', 'ctimeNs', 'mtimeNs', 'nlink'].every(key => before[key] === after[key]),
    'ARCHIVE_IDENTITY_CHANGED');
  return result;
}

// Compatibility for a reviewed full ZIP closure. External member pins may come
// from a separately verified profile walk. This function never consumes an
// old admission policy or grants permission to run the candidate.
export async function verifyRepairArchive(path, policy) {
  assert.ok(validPin(policy) && supportedRoots.has(policy.archiveRoot) && sha256(policy.manifestSha256)
    && Number.isSafeInteger(policy.maxUnpackedBytes) && policy.maxUnpackedBytes > 0
    && Array.isArray(policy.members) && policy.members.length, 'INDEPENDENT_FULL_PACKAGE_PINS_REQUIRED');
  const prefix = policy.archiveRoot + '/', expected = new Map(), folded = new Set([manifestName.toLowerCase()]);
  for (const pin of policy.members) {
    const logical = logicalName(pin.path);
    const key = logical.toLowerCase();
    assert.ok(validPin(pin) && !folded.has(key), 'MEMBER_CLOSURE: duplicate or invalid pin');
    folded.add(key);
    expected.set(prefix + logical, pin);
  }
  return checkedArchive(path, () => withPinnedZip(path, policy, async zip => {
    assert.ok(zip.entries.length === expected.size + 1 && zip.entries.every(e => e.name === prefix + manifestName || expected.has(e.name)),
      'MEMBER_CLOSURE: ZIP members');
    let bytes = 0;
    for (const entry of zip.entries) {
      bytes += entry.bytes;
      assert.ok(bytes <= policy.maxUnpackedBytes, 'UNPACKED_LIMIT');
    }
    const raw = await zip.read(prefix + manifestName, { sha256: policy.manifestSha256, bufferLimit: metadataLimit });
    const manifest = parseJson(raw.data);
    assert.deepEqual([manifest.schemaVersion, manifest.task, manifest.profile, manifest.archiveRoot, manifest.selfDigestExcluded],
      [1, 'T09.3', 'full', policy.archiveRoot, manifestName], 'FULL_MANIFEST_REQUIRED');
    assert.ok(Array.isArray(manifest.entries) && manifest.entries.length === expected.size, 'MEMBER_CLOSURE: manifest member count');
    const declared = new Set();
    for (const row of manifest.entries) {
      const entry = prefix + logicalName(row.path), pin = expected.get(entry);
      assert.ok(pin && !declared.has(entry) && row.bytes === pin.bytes && row.sha256 === pin.sha256,
        'MEMBER_CLOSURE: manifest pin mismatch');
      declared.add(entry);
      await zip.read(entry, { bytes: pin.bytes, sha256: pin.sha256 });
    }
    return { archiveSha256: policy.sha256, manifestSha256: raw.sha256, members: zip.entries.length,
      verifiedMembers: expected.size, unpackedBytes: bytes };
  }));
}

export async function readCandidate09(repo) {
  const raw = await readPinned(under(repo, receiptPath), undefined, { bufferLimit: 65536 });
  assert.ok(receiptPins.some(pin => raw.bytes === pin.bytes && raw.sha256 === pin.sha256), 'CANDIDATE_09_RECEIPT_PIN_MISMATCH');
  const candidate = parseJson(raw.data);
  assert.equal(candidate.id, 'paddle-20261122-09');
  assert.equal(candidate.productCommit, candidate09ProductCommit);
  return candidate;
}

export async function verifyCandidate09(repo, archiveRoot) {
  const candidate = await readCandidate09(repo);
  const path = under(archiveRoot, candidate.archive);
  return checkedArchive(path, () => verifyPaddleCandidateZip(path, candidate));
}
