import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { PublicationLockError } from '../../desktop/electron/release/publication-lock.ts';
import { REVIEW_READINESS_BLOCKERS } from '../../desktop/shared/review-readiness-contract.ts';
import { releaseErrorSchema } from '../../desktop/shared/release-contract.ts';

// Execute the private production verifier with controlled disk facts. This
// isolates error metadata without opening an AppContainer or weakening the
// separate real disk/IPC acceptance tests.
const source = await readFile(new URL('../../desktop/electron/case/case-controller.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('case-controller.ts', source, ts.ScriptTarget.Latest, true);
let declaration;
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'previewWitnessInLock') declaration = node;
  ts.forEachChild(node, visit);
}
visit(tree); assert.ok(declaration, 'production witness verifier exists');
const executable = ts.transpileModule(declaration.getText(tree), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const createVerifier = new Function('readCommitted', 'readCaseLedger', 'verifyPreviewWitnessRecord',
  'reviewReadinessInLock', 'CaseRefusal', 'PublicationLockError', 'REVIEW_READINESS_BLOCKERS',
  executable + '\nreturn previewWitnessInLock;');
const witness = { previewDigest: 'a'.repeat(64), contextDigest: 'b'.repeat(64), renderDigest: 'c'.repeat(64) };
function verifier(current) {
  const calls = [];
  const verify = createVerifier(async () => ({ kind: 'ok' }), async () => ({ ok: true, rows: [] }),
    () => witness, async (_broker, _root, _workspace, digest) => { calls.push(digest); return current; },
    class extends Error {}, PublicationLockError, REVIEW_READINESS_BLOCKERS);
  return { calls, verify: () => verify({}, 'owned-fixture', 'owned-workspace') };
}

test('publication refuses missing and stale safe images with their named current blockers', async () => {
  for (const blocker of ['IMAGE_NOT_RENDERED', 'IMAGE_STALE']) {
    const f = verifier({ ...witness, previewDigest: 'd'.repeat(64), renderDigest: null,
      blockers: ['PREVIEW_STALE', blocker] });
    await assert.rejects(f.verify(), error => error instanceof PublicationLockError
      && error.code === 'SENSITIVE_RELEASE_PLAN_STALE'
      && error.blockers.includes(blocker) && error.blockers.includes('PREVIEW_STALE'));
    assert.deepEqual(f.calls, [witness.previewDigest]);
  }
});

test('a missing render with an unchanged text preview produces a valid ordered IPC refusal', async () => {
  const f = verifier({ ...witness, renderDigest: null, blockers: ['IMAGE_NOT_RENDERED'] });
  await assert.rejects(f.verify(), error => {
    assert.ok(error instanceof PublicationLockError);
    const parsed = releaseErrorSchema.safeParse({ code: error.code,
      message: '发布前检查未通过。', blockers: [...error.blockers] });
    assert.equal(parsed.success, true, JSON.stringify(parsed.error?.issues));
    assert.deepEqual(parsed.data.blockers, ['PREVIEW_STALE', 'IMAGE_NOT_RENDERED']);
    return true;
  });
});

test('publication preserves the current policy reason when the confirmed context changes', async () => {
  const f = verifier({ ...witness, contextDigest: 'd'.repeat(64), blockers: ['POLICY_SCAN_STALE'] });
  await assert.rejects(f.verify(), error => error instanceof PublicationLockError
    && error.blockers.includes('POLICY_SCAN_STALE') && error.blockers.includes('PREVIEW_STALE'));
});

test('an unchanged confirmed witness still supplies only its durable preview digest', async () => {
  const f = verifier({ ...witness, blockers: [] });
  assert.deepEqual(await f.verify(), { expectedPreviewDigest: witness.previewDigest });
  assert.deepEqual(f.calls, [witness.previewDigest]);
});
