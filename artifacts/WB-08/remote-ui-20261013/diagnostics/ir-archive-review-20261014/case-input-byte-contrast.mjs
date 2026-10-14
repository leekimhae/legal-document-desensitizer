import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';

// Bounded local byte contrast only. This does not call Main, WorkspaceStore,
// PathBroker, a sidecar, a model, or the GUI. It does not change product files.
const root = process.cwd();
const archiveRoot = resolve(root, 'artifacts/WB-08/remote-ui-20261013/diagnostics/ir-archive-review-20261014');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path, max = 65536) => {
  const bytes = readFileSync(path);
  assert.ok(bytes.length <= max, 'bounded input');
  return bytes;
};
const manifest = JSON.parse(read(join(archiveRoot, 'manifest.json')).toString('utf8'));
assert.ok(manifest.members.length <= 128);
const memberBytes = (relative) => {
  assert.match(relative, /^[0-9a-f-]{36}\/(?:route\.json|document\.md)$/);
  const item = manifest.members.find((member) => member.relativePath === relative);
  assert.ok(item && !item.directory);
  const bytes = read(join(archiveRoot, 'members', relative));
  assert.equal(bytes.length, item.bytes);
  assert.equal(hash(bytes), item.sha256);
  return bytes;
};
const routes = manifest.members.filter((item) => /\/route\.json$/.test(item.relativePath))
  .map((item) => ({ relative: item.relativePath, record: JSON.parse(memberBytes(item.relativePath).toString('utf8')) }));
const sourcePath = join(root, 'desktop/electron/case/engine-session.ts');
const sourceBytes = read(sourcePath);
const sourceText = sourceBytes.toString('utf8');
const start = sourceText.indexOf('export async function caseDocuments(');
assert.ok(start >= 0);
const functionText = sourceText.slice(start);
assert.ok(functionText.includes('const ocr = await routes.ocrSource(workspaceId, record.materialId);'));
assert.ok(functionText.includes("documents.push({ documentId: record.materialId, text: bytes.toString('utf8') });"));
assert.ok(!functionText.includes('document.md'));

const fixtures = [
  { name: 'docx-structure.docx', path: 'artifacts/WB-08/preparation-20261011/fixtures/mixed/docx-structure.docx', expectedSha256: 'e068a5960ee1813d96a8d94e142efce1b4c779150b1b6081d43357843c614560', markers: ['合成案件', '事实', '重点', '费用'] },
  { name: 'text-chinese.pdf', path: 'artifacts/WB-08/preparation-20261011/fixtures/mixed/text-chinese.pdf', expectedSha256: null, markers: null },
  { name: 'doc-08.txt', path: 'artifacts/WB-08/preparation-20261011/fixtures/decoys/doc-08.txt', expectedSha256: null, markers: null },
];
const observations = fixtures.map((fixture) => {
  const raw = read(join(root, fixture.path));
  const sourceSha256 = hash(raw);
  if (fixture.expectedSha256) assert.equal(sourceSha256, fixture.expectedSha256);
  const candidates = routes.filter(({ record }) => record.sourceSha256 === sourceSha256)
    .sort((left, right) => right.record.completedAt.localeCompare(left.record.completedAt));
  assert.ok(candidates.length > 0, 'received route binds the synthetic source');
  const selected = candidates[0];
  assert.equal(selected.record.status, 'succeeded');
  assert.equal(selected.record.finalEngine, 'markitdown');
  assert.equal(selected.record.artifact.output, 'document.md');
  const mdRelative = `${selected.record.artifact.jobId}/document.md`;
  const markdownBytes = memberBytes(mdRelative);
  assert.equal(hash(markdownBytes), selected.record.artifact.sha256);
  assert.equal(markdownBytes.length, selected.record.artifact.bytes);
  const decodedOriginal = raw.toString('utf8');
  const markdown = new TextDecoder('utf-8', { fatal: true }).decode(markdownBytes);
  const markers = fixture.markers ?? markdown.split(/\s+/u)
    .filter((value) => /[\u3400-\u9fff]/u.test(value)).slice(0, 6);
  return {
    fixture: fixture.name, fixturePath: fixture.path,
    sourceSha256, sourceBytes: raw.length,
    workspaceId: selected.record.workspaceId, materialId: selected.record.materialId,
    routeJobId: selected.record.routeJobId, routeRelativePath: selected.relative,
    artifactJobId: selected.record.artifact.jobId, markdownRelativePath: mdRelative,
    markdownBytes: markdownBytes.length, markdownSha256: hash(markdownBytes),
    recordedCompletedAt: selected.record.completedAt,
    staticallySelectedCaseDocumentsBranch: fixture.name.endsWith('.pdf')
      ? 'ocrSource returns null for latest successful markitdown route; then original-byte fallback'
      : 'original-byte fallback; no text-source route API is called',
    copiedFallbackOperation: "raw.toString('utf8')",
    decodedOriginalChars: decodedOriginal.length,
    decodedOriginalUtf8Sha256: hash(Buffer.from(decodedOriginal, 'utf8')),
    decodedOriginalReplacementChars: [...decodedOriginal].filter((char) => char === '\ufffd').length,
    decodedOriginalNulChars: [...decodedOriginal].filter((char) => char === '\0').length,
    markdownChars: markdown.length,
    fallbackEqualsSuccessfulMarkdown: decodedOriginal === markdown,
    markerContrast: markers.map((marker) => ({ marker,
      successfulMarkdownContains: markdown.includes(marker), decodedOriginalContains: decodedOriginal.includes(marker) })),
  };
});
assert.equal(observations[0].fallbackEqualsSuccessfulMarkdown, false);
assert.equal(observations[1].fallbackEqualsSuccessfulMarkdown, false);
assert.ok(observations[0].markerContrast.some((entry) => entry.successfulMarkdownContains && !entry.decodedOriginalContains));
assert.ok(observations[1].markerContrast.some((entry) => entry.successfulMarkdownContains && !entry.decodedOriginalContains));

const negativeNames = ['docx-merged-table.docx', 'broken.pdf'];
const negativeObservations = negativeNames.map((name) => {
  const bytes = read(join(root, 'artifacts/WB-08/preparation-20261011/fixtures/mixed', name));
  const matching = routes.filter(({ record }) => record.sourceSha256 === hash(bytes))
    .sort((left, right) => right.record.completedAt.localeCompare(left.record.completedAt));
  if (!matching.length) return { fixture: name, sourceSha256: hash(bytes),
    routeReceived: false, latestRouteStatus: null, latestArtifactPresent: null,
    staticFallbackIsNotGuardedByLatestRouteSuccess: true,
    negativeCaseDocumentsExecutionPerformed: false };
  return { fixture: name, sourceSha256: hash(bytes), latestRouteStatus: matching[0].record.status,
    routeReceived: true,
    latestRouteErrorCode: matching[0].record.errorCode, latestRouteJobId: matching[0].record.routeJobId,
    latestArtifactPresent: !!matching[0].record.artifact,
    staticFallbackIsNotGuardedByLatestRouteSuccess: true,
    negativeCaseDocumentsExecutionPerformed: false };
});
const record = {
  schemaVersion: 1, task: 'WB-08', status: 'STATIC_BRANCH_AND_ACTUAL_BYTES_CONTRAST_CONFIRMED',
  runtime: process.version,
  scope: { actualMainCaseDocumentsCalled: false, workspaceStoreCreated: false,
    nativePathBrokerExecuted: false, sidecarExecuted: false, modelExecuted: false,
    realWindowExecuted: false, productFilesChanged: false,
    routeArtifactsReadOnly: true, returnedValueClaimIsStaticInference: true },
  source: { path: 'desktop/electron/case/engine-session.ts', sha256: hash(sourceBytes),
    relevantFunction: 'caseDocuments', lines: '365-395',
    fallbackStatement: "documents.push({ documentId: record.materialId, text: bytes.toString('utf8') });" },
  archive: { path: 'archive.zip', sha256: manifest.source.sha256,
    scope: 'Only 02_解析中间产物; absence of 03 business files cannot establish absent scan/resolve commits' },
  observations, negativeObservations,
  policyIssue: { observedThroughExecution: false,
    status: 'NOT_TESTED_STATIC_PRECONDITION_ONLY',
    description: 'handleScanReceipt marks stale when no committed policy.set exists; not investigated or repaired here' },
  conclusion: 'Current static source uses original-byte fallback for successful MarkItDown DOCX and text PDF. Executing that exact Buffer operation on matching synthetic originals yields values different from target successful document.md and loses known body markers. This probe does not call Main or establish target scan behavior.',
  gates: { functionalAcceptance: false, formalAcceptance: false, distributionAllowed: false, productionReady: false },
};
writeFileSync(join(archiveRoot, 'case-input-byte-contrast.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ status: record.status, scope: record.scope,
  observations: observations.map(({ fixture, sourceBytes, markdownBytes,
    decodedOriginalReplacementChars, decodedOriginalNulChars, fallbackEqualsSuccessfulMarkdown,
    markerContrast }) => ({ fixture, sourceBytes, markdownBytes, decodedOriginalReplacementChars,
    decodedOriginalNulChars, fallbackEqualsSuccessfulMarkdown, markerContrast })),
  negativeObservations }, null, 2));
