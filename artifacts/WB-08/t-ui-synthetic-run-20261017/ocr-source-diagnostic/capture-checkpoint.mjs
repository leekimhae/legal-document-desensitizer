import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectSnapshot } from './snapshot-integrity.mjs';
import { inspectResolution } from './resolution-binding.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../..');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const archive = resolve(here, 'received.zip');
const output = resolve(here, 'diagnosis.json');
assert.equal(existsSync(output), false, 'The captured checkpoint is immutable; use a new directory for another observation');
const integrity = inspectSnapshot(archive);
const resolution = await inspectResolution(archive);
const screenshots = [
  ['input-archive-sha.png', 'a5b396fe-f395-4a5e-8871-393b02c141cf'],
  ['old-launcher-refusal.png', 'd83af86b-ad70-49c9-a5fb-ecbfe75f0e41'],
  ['old-launcher-process.png', 'bc2a1e18-4703-447f-888b-19645d787045'],
  ['new-launcher-no-workspace.png', 'f7f78344-6aa5-4197-b453-9b23a2733025'],
  ['review-before-resolution.png', '9b6341ff-674a-42f0-96fd-55001b1dea36'],
  ['initial-resolution-complete.png', 'eb98d4d4-4bde-43c2-abca-9a7fc509edad'],
  ['two-records-one-pending.png', 'a9c74c54-278b-47b4-85a0-a696607ef840'],
].map(([file, id]) => {
  const attachment = `codex-clipboard-${id}.png`;
  const source = resolve('C:/Users/29628/AppData/Local/Temp', attachment);
  const bytes = readFileSync(source);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  copyFileSync(source, resolve(here, file));
  return { file, attachment, bytes: bytes.length, sha256: sha(bytes),
    width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
});
const productCommit = '8a0187a3a34b1f685a784aac50bccf8f7a8b66a0';
const sources = ['desktop/electron/case/case-controller.ts',
  'python-core/desensitizer_core/sensitive/scan.py',
  'python-core/desensitizer_core/sensitive/regions.py'].map(path => {
  const bytes = readFileSync(resolve(root, path));
  const committed = execFileSync('git', ['show', `${productCommit}:${path}`], { cwd: root });
  const normalize = value => value.toString('utf8').replaceAll('\r\n', '\n');
  assert.equal(normalize(bytes), normalize(committed), `Relevant product source changed: ${path}`);
  return { path, checkoutSha256: sha(bytes), gitBlobContentSha256: sha(committed),
    normalizedMatchesProductCommit: true };
});
const mismatches = resolution.documents.filter(document => document.mismatch);
assert.equal(mismatches.length, 1);
assert.equal(mismatches[0].receiptLength, 65);
assert.equal(mismatches[0].utf16Length, 66);
assert.equal(mismatches[0].shaMismatch, false);
const diagnosis = {
  schemaVersion: 1, observedOn: '2026-10-17',
  status: 'T_SYNTHETIC_RETEST_BLOCKED_AT_REGION_PLAN',
  errorCode: 'SENSITIVE_REGION_SOURCE_UNAVAILABLE', errorEvidence: 'user-text-report',
  workspaceId: '9228e43e-f276-4161-aeba-64d01d699ab6',
  caseCode: 'WB08-UI合成复测-20261016',
  candidateArchiveSha256: 'a10182ad97e099b6aff6b904870df2b8dbfa5f7eb3f6a5ea73b5e63720437721',
  productCommit, toolingCommit: 'a6979c1e475bf694e4bff40d9d1fceec12364bc0',
  candidateIdentityBasis: 'previously-bound-candidate-not-new-live-process-attestation',
  archive: { file: 'received.zip', bytes: integrity.archive.bytes, sha256: integrity.archive.sha256 },
  sources, screenshots,
  userReports: { inputImportSucceeded: true, fourMaterialsParsed: true,
    categorySaveSucceeded: true, recognitionMaterials: 4, recognitionSuggestions: 2,
    bothRowsConfirmed: true, undecided: 0,
    finalDecisionRawJournalReceived: false },
  snapshotChecks: { memberCount: integrity.safety.memberCount, fileCount: integrity.safety.fileCount,
    routeCount: integrity.routes.length, allFourSourcePinsMatched: integrity.fixtures.allFourSourcePinsMatched,
    ocrPageCount: integrity.ocr.pages.length, snapshotIntegrityPassed: true,
    selectedResolveGeneration: resolution.binding.generationId, allFourDerivedTextShaMatched: true },
  defect: { id: 'WB08-T-NONBMP-REGION-01',
    classification: 'CONFIRMED_DETERMINISTIC_REFUSAL_CONDITION_IN_RECEIVED_DATA_AND_BOUND_SOURCE',
    affectedDocument: mismatches[0],
    sourceGuard: 'desktop/electron/case/case-controller.ts:1175',
    description: 'Main compares JavaScript UTF-16 length with the Python code-point length in the bound resolution receipt.',
    actualFirstRuntimeRefusalBranchVerified: false,
    ocrPageLossProven: false,
    mainLengthOnlyChangeSufficient: false,
    additionalBoundary: 'Python regions also rejects non-BMP offset mismatches; a repair must preserve source hashes and define code-point/UTF-16 offset handling.' },
  actionBoundary: { productModified: false, candidateRebuilt: false, targetDataEdited: false,
    targetReparsed: false, specialCharacterRemoved: false, newPositiveCaseSubstituted: false,
    originalWorkspaceModified: false, archiveExtracted: false, nativeStarted: false },
  limitations: ['No imports manifest or imported original bytes in the provided ZIP.',
    'No live target ACL/root registration or running package byte attestation.',
    'The copied successor chain is internally valid; export completeness against live T is unverified.',
    'The provided data proves a deterministic source guard refusal, not the first actual runtime branch.',
    'User reports and UI screenshots do not replace the final decision journal.'],
  gates: { wb08Passed: false, wb09FreezeAllowed: false, functionalAcceptance: false,
    formalAcceptance: false, distributionAllowed: false, productionReady: false,
    cleanEnvironmentVerified: false, powerLossTested: false },
  next: 'Keep this candidate and synthetic workspace as the failure checkpoint. Repair and rebuild separately, then retest mixed Unicode text and OCR without deleting characters or weakening receipt/offset checks.',
};
writeFileSync(resolve(here, 'integrity-result.json'), `${JSON.stringify(integrity, null, 2)}\n`);
writeFileSync(resolve(here, 'resolution-result.json'), `${JSON.stringify(resolution, null, 2)}\n`);
writeFileSync(output, `${JSON.stringify(diagnosis, null, 2)}\n`);
console.log(JSON.stringify({ status: diagnosis.status, archive: diagnosis.archive,
  screenshots: screenshots.length, mismatchedDocuments: mismatches.length,
  utf16Length: mismatches[0].utf16Length, receiptLength: mismatches[0].receiptLength,
  productModified: false }));
