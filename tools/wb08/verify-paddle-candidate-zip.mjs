import assert from 'node:assert/strict';
import { withPinnedZip } from '../portable/zip-read.mjs';

const root = 'CaseRedactor-Paddle';
const lock = '便携清单.json';
const manifestLimit = 16 * 1024 * 1024;
const memberName = path => `${root}/${path}`;

/** Read-only verification against the frozen Paddle candidate receipt and manifest. */
export async function verifyPaddleCandidateZip(archive, candidate) {
  return withPinnedZip(archive, candidate, async zip => {
    assert.equal(zip.entries.length, candidate.entries, 'candidate ZIP member count');
    const names = new Set();
    for (const { name } of zip.entries) {
      assert.ok(name.startsWith(root + '/') && !/[\\:]/u.test(name) && [...name].every(char => char.codePointAt(0) >= 32)
        && name.split('/').every(part => part && part !== '.' && part !== '..'), 'candidate ZIP member path');
      assert.ok(!names.has(name.toLowerCase()), 'candidate ZIP case-colliding member');
      names.add(name.toLowerCase());
    }
    const raw = await zip.read(memberName(lock), { sha256: candidate.payloadManifestSha256, bufferLimit: manifestLimit });
    const manifest = JSON.parse(raw.data);
    assert.deepEqual([manifest.schemaVersion, manifest.profile, manifest.archiveRoot, manifest.selfDigestExcluded],
      [1, 'full', root, lock], 'candidate manifest format');
    assert.equal(manifest.declaredEntries, candidate.entries);
    assert.equal(manifest.entries.length, candidate.verifiedMembers);
    assert.equal(manifest.declaredBytes, candidate.unpackedBytes);
    assert.deepEqual(manifest.runtime, candidate.runtime);

    const expected = new Map(manifest.entries.map(row => [memberName(row.path), row]));
    assert.equal(expected.size, manifest.entries.length, 'duplicate manifest path');
    assert.ok(!expected.has(memberName(lock)), 'manifest describes itself');
    assert.equal(expected.size + 1, names.size, 'ZIP and manifest member counts differ');
    for (const pin of candidate.pins) {
      const row = expected.get(memberName(pin.path));
      assert.deepEqual([row?.bytes, row?.sha256], [pin.bytes, pin.sha256], `candidate receipt pin ${pin.path}`);
    }
    for (const [prefix, count] of Object.entries(candidate.runtimeFiles)) {
      assert.equal(manifest.entries.filter(row => row.path.startsWith(prefix)).length, count, `runtime files under ${prefix}`);
    }

    let bytes = raw.bytes, verifiedMembers = 0, largest = { bytes: 0, path: '' };
    for (const entry of zip.entries) {
      if (entry.name === memberName(lock)) continue;
      const row = expected.get(entry.name);
      assert.ok(row && Number.isSafeInteger(row.bytes) && row.bytes >= 0 && /^[a-f0-9]{64}$/u.test(row.sha256),
        `missing or invalid manifest entry ${entry.name}`);
      const actual = await zip.read(entry.name, row);
      bytes += actual.bytes;
      verifiedMembers += 1;
      if (actual.bytes > largest.bytes) largest = { bytes: actual.bytes, path: row.path };
    }
    assert.equal(bytes, candidate.unpackedBytes);
    return { archiveSha256: candidate.sha256, manifestSha256: raw.sha256, members: zip.entries.length,
      verifiedMembers, unpackedBytes: bytes, largest };
  });
}
