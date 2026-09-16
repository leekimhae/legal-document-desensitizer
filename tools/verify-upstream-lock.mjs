import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const gitObjectPattern = /^[0-9a-f]{40}$/;
const expectedPin = Object.freeze({
  commit: '033b1e545bddf43d96d626d2b97783ef9316cb83',
  tree: '49abdfdf995c83e090890235cfaeaa065d213317',
  parent: '5b882798d3add9c78d9e706b759be498cc506b5c',
});
const expectedEntryCount = 47;
const expectedKeyBlobs = new Map([
  ['README.md', ['12ac77d3502d40334dfc7a888c0d0b4bcff177d9', 16123]],
  ['desensitize.py', ['aafd387d2f0d6054d644d0abb371cf333083ca3f', 290437]],
  ['evaluate.py', ['59424756c5fa6f43b9a1851955a1e76c4d3558ab', 16861]],
  ['image_redact.py', ['9fc7bcbec7112da8c0718e84f524dc89c77bf196', 15202]],
  ['llm_layer.py', ['174cb292bf95d53c612f72d8ee446e2dd5ba6557', 13955]],
  ['ner_interface.py', ['12bbd80da0f6a5f5e2040c275a87afb84848de14', 25293]],
  ['ocr_common.py', ['3e4d60980385451293dc45cab88dffc12dc53002', 3470]],
  ['pdf_redact.py', ['40888cdb58a302042a84baa5f0b028e520ce4d1f', 16644]],
  ['selfcheck.py', ['cbe354e9707b8fbabfcbf769b9e52f34aa89c91f', 7617]],
  ['test_desensitize.py', ['9719755f668bc0082359de867bba69c5c225f46f', 119839]],
  ['test_llm_layer.py', ['f35103cd3180848281dadb732c97f1e8700e2b6f', 14160]],
  ['tests/合成语料.jsonl', ['5ceb411b36bcb57d43e3f80e26bfd5c98a946811', 403040]],
  ['tests/红队语料库.jsonl', ['3a241d3b640b3bf4db4c187979911c0018fe5f27', 21899]],
  ['format-converter/package.json', ['adbc2be7914aee6455d7c5b0c39c0f3191848f88', 688]],
  ['format-converter/cli.js', ['c3b825e9d3d35da3ab5e9430cc794a68a5a244bd', 14775]],
  ['format-converter/test-cli.js', ['e02901998031b791d3bf7134c80cc017eeb2864f', 6186]],
]);

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

function isCanonicalRepositoryPath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.startsWith('/') || /^[A-Za-z]:/.test(path)) return false;
  if (path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path)) return false;
  const segments = path.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function validateUpstreamLock(lock) {
  invariant(lock?.schemaVersion === 1, 'schemaVersion must be 1');
  invariant(lock?.source?.repository === 'https://github.com/Lirunyi-123/legal-document-desensitizer', 'unexpected upstream repository');
  invariant(lock?.source?.defaultBranch === 'main', 'default branch metadata must be main');

  for (const field of ['commit', 'tree', 'parent']) {
    invariant(gitObjectPattern.test(lock?.pin?.[field] ?? ''), `${field} must be a 40-character Git object id`);
    invariant(lock.pin[field] === expectedPin[field], `${field} does not match the reviewed snapshot`);
  }

  invariant(Number.isInteger(lock?.snapshot?.entryCount) && lock.snapshot.entryCount > 0, 'entryCount must be a positive integer');
  invariant(lock.snapshot.entryCount === expectedEntryCount, 'entryCount does not match the reviewed snapshot');
  invariant(lock?.snapshot?.truncated === false, 'snapshot tree must not be truncated');
  invariant(Array.isArray(lock?.snapshot?.topLevelEntries) && lock.snapshot.topLevelEntries.length > 0, 'topLevelEntries must not be empty');
  invariant(Array.isArray(lock?.snapshot?.keyBlobs), 'keyBlobs must be an array');

  const seenPaths = new Set();
  for (const blob of lock.snapshot.keyBlobs) {
    invariant(isCanonicalRepositoryPath(blob.path), 'key blob path must be a canonical repository-relative POSIX path');
    invariant(!seenPaths.has(blob.path), `duplicate key blob path: ${blob.path}`);
    invariant(gitObjectPattern.test(blob.sha ?? ''), 'key blob sha must be a 40-character Git object id');
    invariant(Number.isInteger(blob.size) && blob.size > 0, `key blob size must be positive: ${blob.path}`);
    const expectedIdentity = expectedKeyBlobs.get(blob.path);
    invariant(expectedIdentity !== undefined, `unexpected key blob: ${blob.path}`);
    invariant(blob.sha === expectedIdentity[0] && blob.size === expectedIdentity[1], `key blob identity does not match: ${blob.path}`);
    seenPaths.add(blob.path);
  }
  invariant(lock.snapshot.keyBlobs.length === expectedKeyBlobs.size, 'keyBlobs must contain exactly the reviewed snapshot entries');
  for (const path of expectedKeyBlobs.keys()) invariant(seenPaths.has(path), `missing required key blob: ${path}`);

  const expectedUrls = {
    browse: `https://github.com/Lirunyi-123/legal-document-desensitizer/tree/${expectedPin.commit}`,
    archive: `https://github.com/Lirunyi-123/legal-document-desensitizer/archive/${expectedPin.commit}.zip`,
    rawBase: `https://raw.githubusercontent.com/Lirunyi-123/legal-document-desensitizer/${expectedPin.commit}/`,
  };
  const urlKeys = Object.keys(lock?.immutableUrls ?? {}).sort();
  invariant(JSON.stringify(urlKeys) === JSON.stringify(Object.keys(expectedUrls).sort()), 'immutableUrls must contain exactly browse, archive and rawBase');
  for (const [name, expectedUrl] of Object.entries(expectedUrls)) {
    invariant(lock.immutableUrls[name] === expectedUrl, `${name} URL must exactly match the pinned snapshot`);
  }
  invariant(lock?.policy?.trackingMode === 'commit-only', 'trackingMode must be commit-only');
  invariant(lock?.policy?.autoUpdate === false, 'autoUpdate must be false');
  invariant(lock?.policy?.sourceCopied === false, 'sourceCopied must remain false before T00.2');

  return {
    commit: lock.pin.commit,
    tree: lock.pin.tree,
    entryCount: lock.snapshot.entryCount,
    keyBlobCount: lock.snapshot.keyBlobs.length,
  };
}

async function main() {
  const lockPath = resolve(process.argv[2] ?? 'references/upstream/legal-document-desensitizer.lock.json');
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  const result = validateUpstreamLock(lock);
  process.stdout.write(`validated commit ${result.commit}, tree ${result.tree}, ${result.entryCount} entries, ${result.keyBlobCount} key blobs\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    process.stderr.write(`[upstream-lock] ${error.message}\n`);
    process.exitCode = 1;
  });
}
