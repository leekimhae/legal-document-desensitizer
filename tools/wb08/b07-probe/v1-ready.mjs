import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bindRunWorkspace, digest, exact, requireFact, uuid } from './evidence.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
async function plain(path, directory = false) {
  const info = await lstat(path);
  requireFact(!info.isSymbolicLink() && (directory ? info.isDirectory() : info.isFile())
    && (await realpath(path)).toLowerCase() === resolve(path).toLowerCase(), 'V1_NOT_READY');
  return info;
}
async function json(path) {
  await plain(path);
  const bytes = await readFile(path);
  return { bytes, value: JSON.parse(bytes.toString('utf8')) };
}

// An Enter guard, not a replacement for Main's release.status or verifyEvidence().
// Candidate 09 activation-v2 synthesizes access.read("current.json"); there is no disk pointer.
export async function hasPublishedV1(directory) {
  try {
    const root = resolve(directory);
    const internal = join(root, 'local/CaseRedactor/workspaces');
    await plain(internal, true);
    const ids = (await readdir(internal)).filter(uuid);
    requireFact(ids.length === 1, 'V1_NOT_READY');
    const [id] = ids;
    await plain(join(internal, id), true);
    await bindRunWorkspace(root, id);
    const config = join(internal, id, '00_任务配置');
    const { value: pointer } = await json(join(config, 'current.json'));
    requireFact(pointer.workspaceId === id && Number.isSafeInteger(pointer.revision)
      && pointer.revision > 0 && pointer.revision <= 99999999 && digest(pointer.manifestSha256), 'V1_NOT_READY');
    const settings = await json(join(config, 'versions', String(pointer.revision).padStart(8, '0') + '.json'));
    const manifest = settings.value;
    requireFact(sha(settings.bytes) === pointer.manifestSha256 && manifest.schemaVersion === 2
      && manifest.workspaceId === id && typeof manifest.publishRoot === 'string'
      && resolve(manifest.publishRoot).toLowerCase() === join(root, 'case/02_Agent脱敏材料').toLowerCase(), 'V1_NOT_READY');
    const publish = join(root, 'case/02_Agent脱敏材料');
    await plain(publish, true);
    const { bytes: anchorBytes, value: anchor } = await json(join(publish, 'publication-format.v2.json'));
    requireFact(exact(anchor, ['epochId', 'protocol', 'resourceKeys', 'rootRole', 'schemaVersion', 'workspaceId'])
      && anchor.protocol === 'wb05-activation-v2' && anchor.schemaVersion === 2 && anchor.rootRole === 'publication'
      && anchor.workspaceId === id && uuid(anchor.epochId) && JSON.stringify(anchor.resourceKeys) === '["publication"]'
      && manifest.storage?.publication?.epochId === anchor.epochId
      && manifest.storage.publication.formatSha256 === sha(anchorBytes), 'V1_NOT_READY');
    const successors = join(publish, 'activation-v2/successors');
    await plain(dirname(successors), true);
    await plain(successors, true);
    const remaining = new Set(await readdir(successors));
    let head = sha(`WB05-GENESIS\n${sha(anchorBytes)}\npublication`), sequence = 0, record;
    while (remaining.delete(`next-${head}.json`)) {
      requireFact(sequence < 256, 'V1_NOT_READY');
      const next = await json(join(successors, `next-${head}.json`));
      record = next.value;
      requireFact(exact(record, ['epochId', 'object', 'operationId', 'predecessorDigest', 'protocol', 'requestDigest',
        'resourceKey', 'schemaVersion', 'sequence', 'tokenDigest', 'workspaceId'])
        && record.protocol === anchor.protocol && record.schemaVersion === 2 && record.workspaceId === id
        && record.epochId === anchor.epochId && record.resourceKey === 'publication'
        && record.predecessorDigest === head && record.sequence === ++sequence
        && uuid(record.operationId) && digest(record.requestDigest) && digest(record.tokenDigest)
        && exact(record.object, ['byteCount', 'contentDigest', 'entryCount', 'kind', 'manifestSha256', 'releaseId', 'sourcePlanDigest'])
        && record.object.kind === 'publication' && uuid(record.object.releaseId)
        && ['contentDigest', 'manifestSha256', 'sourcePlanDigest'].every(key => digest(record.object[key])), 'V1_NOT_READY');
      head = sha(next.bytes);
    }
    requireFact(sequence > 0 && remaining.size === 0, 'V1_NOT_READY');
    const object = record.object;
    const versionRoot = join(publish, 'versions', object.releaseId);
    await plain(dirname(versionRoot), true);
    await plain(versionRoot, true);
    const { bytes, value } = await json(join(versionRoot, 'manifest.json'));
    requireFact(sha(bytes) === object.manifestSha256 && value.schemaVersion === 2
      && value.releaseVersion === 'wb05-publication-v2' && value.releaseId === object.releaseId
      && value.workspaceId === id && value.epochId === anchor.epochId && value.contentDigest === object.contentDigest
      && value.provenance?.sourcePlanDigest === object.sourcePlanDigest
      && Array.isArray(value.entries) && value.entries.length > 0 && value.entries.length === object.entryCount
      && value.counts?.entryCount === object.entryCount && value.counts.byteCount === object.byteCount, 'V1_NOT_READY');
    let total = 0;
    const paths = new Set();
    for (const entry of value.entries) {
      requireFact(exact(entry, ['byteSize', 'digest', 'path']) && digest(entry.digest)
        && Number.isSafeInteger(entry.byteSize) && entry.byteSize > 0
        && typeof entry.path === 'string' && !paths.has(entry.path)
        && /^(?:assets\/[a-f0-9]{64}\.png|documents\/[a-f0-9-]{36}\.md|safety-report\.json|案件材料索引\.md)$/u.test(entry.path), 'V1_NOT_READY');
      paths.add(entry.path);
      const file = join(versionRoot, entry.path);
      await plain(dirname(file), true);
      requireFact((await plain(file)).size === entry.byteSize && sha(await readFile(file)) === entry.digest, 'V1_NOT_READY');
      total += entry.byteSize;
    }
    requireFact(total === object.byteCount, 'V1_NOT_READY');
    return true;
  } catch { return false; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await hasPublishedV1(process.argv[2] ?? '') ? 0 : 1;
}
