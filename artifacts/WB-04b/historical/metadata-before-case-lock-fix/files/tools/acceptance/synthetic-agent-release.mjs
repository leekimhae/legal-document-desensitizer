import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

/** A schema-valid local release fixture. It contains no source material. */
export async function seedSyntheticAgentRelease(version, releaseId, files = {}) {
  const contents = {
    'safety-report.json': '{}\n',
    '案件材料索引.md': 'synthetic index',
    ...files,
  };
  const entries = Object.entries(contents).map(([path, value]) => {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
    return { path, byteSize: bytes.length, digest: digest(bytes), bytes };
  }).sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  await mkdir(version, { recursive: true });
  for (const entry of entries) {
    const path = join(version, ...entry.path.split('/'));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, entry.bytes);
  }
  const manifestEntries = entries.map(({ path, byteSize, digest }) => ({ path, byteSize, digest }));
  const canonicalEntries = manifestEntries.map(({ path, byteSize, digest }) => ({ byteSize, digest, path }));
  const manifest = Buffer.from(JSON.stringify({
    schemaVersion: 1, releaseVersion: 'atomic-release-v1', releaseId,
    entries: manifestEntries,
    counts: { entryCount: entries.length, byteCount: entries.reduce((sum, item) => sum + item.byteSize, 0) },
    contentDigest: digest(Buffer.from(JSON.stringify(canonicalEntries))),
    provenance: { sourcePlanDigest: null, indexDigest: null, reportDigest: null },
  }) + '\n');
  await writeFile(join(version, 'manifest.json'), manifest);
  return { manifest, manifestSha256: digest(manifest) };
}
