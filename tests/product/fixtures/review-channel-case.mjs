// A case assembled on disk the way the store makes one, with a resolution receipt
// committed for it - the fixture the review family's channel tests share.
//
// It lives here rather than in one test file because two suites need it:
// `case-review-channel.test.mjs` reads through the controller, and
// `case-review-writes.test.mjs` writes through it.  A second copy of "how a case
// is built" is a second answer to what a case is, and the two would drift exactly
// when it mattered - when one of them was updated for a layout change.
//
// The resolution receipt is the engine's own output for these documents
// (`preview-cleared-receipt.json`), renamed to this case's material ids.  The
// rename is applied once over the whole receipt, so the bindings, the findings and
// the entity groups cannot end up naming different documents - a receipt whose
// sources disagreed with the case is refused by `sourcesMatch`, which is the check
// that exists to catch precisely that.
import { createHash, randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after } from 'node:test';
import { createOwnedTestRoot } from '../../../tools/regression/owned-test-temp.mjs';

import { createCaseController } from '../../../desktop/electron/case/case-controller.ts';
import { commitReplace, withCaseLock } from '../../../desktop/electron/case/commit-store.ts';
import { REVIEW_SALT_RELATIVE } from '../../../desktop/electron/case/review-salt.ts';
import { reviewContextDigest } from '../../../desktop/shared/review-context.ts';
import { buildSensitiveReviewList } from '../../../desktop/shared/review-contract.ts';
import { canonicalJson } from '../../../desktop/electron/case/commit-container.ts';
import { CaseSessionRegistry } from '../../../desktop/electron/case/session-registry.ts';
import { WorkspaceStore } from '../../../desktop/electron/workspace/workspace-store.ts';

export const repoRoot = process.cwd();
const ownedFixtures = [];
after(async () => {
  for (const owned of ownedFixtures) await owned.remove({ recursive: true });
}, { timeout: 120_000 });
export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
export const digestOf = (value) => sha256(Buffer.from(canonicalJson(value), 'utf8'));
export const readFixture = async (name) =>
  JSON.parse(await readFile(join(repoRoot, 'tests', 'product', 'fixtures', name), 'utf8'));

/** Rewrite the fixture's own document ids to this case's material ids, everywhere
 *  they appear - as a whole value and as the prefix of a `document#mention` id. */
export function renameDocuments(value, mapping) {
  if (Array.isArray(value)) return value.map((entry) => renameDocuments(entry, mapping));
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, renameDocuments(entry, mapping)]));
  if (typeof value !== 'string') return value;
  if (mapping[value] !== undefined) return mapping[value];
  const at = value.indexOf(':');
  if (at > 0 && mapping[value.slice(0, at)] !== undefined)
    return `${mapping[value.slice(0, at)]}${value.slice(at)}`;
  return value;
}

export async function makeReviewCase(label, { resolution = true, materials = true, storageVersion = 1 } = {}) {
  const owned = await createOwnedTestRoot('wb03-review-');
  ownedFixtures.push(owned);
  const base = owned.path;
  const internalRoot = join(base, 'internal');
  const publishParent = join(base, 'publish');
  await mkdir(internalRoot, { recursive: true });
  await mkdir(publishParent, { recursive: true });
  const store = new WorkspaceStore(internalRoot, '1.0.0');
  const summary = await (storageVersion === 2 ? store.createV2(publishParent, label) : store.create(publishParent, label));
  const storage = storageVersion === 2 ? await store.storageContext(summary.workspaceId) : undefined;
  const { caseRoot } = storage ?? await store.importContext(summary.workspaceId);

  const documents = await readFixture('decision-documents.json');
  const source = await readFixture('preview-cleared-receipt.json');
  const mapping = Object.fromEntries(documents.map((document) => [document.documentId, randomUUID()]));
  const receipt = renameDocuments(source, mapping);

  if (materials) {
    const batchId = randomUUID();
    const stamp = new Date().toISOString();
    const materialDir = join(caseRoot, '01_原始材料', batchId);
    await mkdir(materialDir, { recursive: true });
    const files = [];
    for (const document of documents) {
      const materialId = mapping[document.documentId];
      const bytes = Buffer.from(document.text, 'utf8');
      const path = join(materialDir, `${materialId}.txt`);
      await writeFile(path, bytes);
      // The imported copy is read-only once promoted, and `verifyStoredFile`
      // refuses a stored file that is still writable - a fixture that left it
      // writable would be asserting against a case the app cannot produce.
      await chmod(path, 0o444);
      files.push({ materialId, name: `${document.documentId}.txt`, bytes: bytes.length, sha256: sha256(bytes),
        extension: '.txt', importedAt: stamp,
        sourcePath: `C:\\source\\${document.documentId}.txt`, selectionRoot: 'C:\\source',
        relativeSource: `${document.documentId}.txt`, sourceSha256: sha256(bytes), mime: 'text/plain',
        sourceIdentity: { device: '1', inode: '1', mtimeNs: '1', ctimeNs: '1' } });
    }
    const importDir = join(caseRoot, '00_任务配置', 'imports');
    await mkdir(importDir, { recursive: true });
    await writeFile(join(importDir, `${batchId}.json`), JSON.stringify({
      schemaVersion: 1, workspaceId: summary.workspaceId, batchId, sequence: 1,
      importedAt: stamp, appVersion: '1.0.0', files, rejected: [],
    }));
  }

  if (resolution) {
    await withCaseLock(caseRoot, async (broker) => await commitReplace(broker, {
      caseRoot, action: 'resolve.run', workspaceId: summary.workspaceId,
      token: randomUUID(), requestId: randomUUID(),
      requestDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64),
      stableDigest: digestOf(receipt), resultPayload: receipt, payload: receipt,
    }), storage);
  }
  return { base, store, workspaceId: summary.workspaceId, caseRoot, mapping, documents, receipt, storage };
}

/** The controller, wired the way `main.ts` wires it.  The session has to be *moved*
 *  onto the case, not merely constructed: `handle` refuses an envelope whose
 *  `workspaceId` is not the live one, and `switchTo` is the only door that sets it. */
export async function makeReviewController(info, options = {}) {
  const session = new CaseSessionRegistry();
  const outcome = await session.switchTo(info.workspaceId, {
    prepare: async (next) => { await info.store.businessContext(next); },
  });
  if (!outcome.ok) throw new Error(`the session refused to open the case: ${JSON.stringify(outcome)}`);
  return createCaseController({ store: info.store, session, installRoot: repoRoot,
    recoveryRoot: join(info.base, 'recovery'), scanTimeoutMs: 180_000,
    // Passed through only when a test arms it: the production wiring never sets it.
    ...(options.faultInjection ? { faultInjection: options.faultInjection } : {}) });
}

export const send = (controller, request) => controller.handle(request, () => true);
export const call = async (info, controller, action, extra = {}) => {
  const context = (action === 'review.decide' || action === 'batch.apply')
    && !('reviewContextDigest' in extra)
    ? { reviewContextDigest: await reviewContextDigest(buildSensitiveReviewList(info.receipt)) } : {};
  return await send(controller,
    { protocolVersion: 1, requestId: randomUUID(), workspaceId: info.workspaceId, action,
      ...context, ...extra });
};
export const refusal = (response) => (response.ok ? null : response.error.code);
export const saltFile = (info) => join(info.caseRoot, ...REVIEW_SALT_RELATIVE.split('/'));
export const exists = async (path) => readFile(path).then(() => true, () => false);
