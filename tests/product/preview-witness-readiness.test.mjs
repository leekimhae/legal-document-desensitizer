import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { verifyPreviewWitnessRecord } from '../../desktop/electron/case/case-controller.ts';
import { bindCommittedPreview } from '../../desktop/electron/case/review-readiness.ts';
import { PublicationLockError } from '../../desktop/electron/release/publication-lock.ts';
import { canonicalDecision } from '../../desktop/electron/review/decision-journal.ts';
import { deriveReadiness, REVIEW_READINESS_BLOCKERS } from '../../desktop/shared/review-readiness-contract.ts';
import { releaseErrorSchema } from '../../desktop/shared/release-contract.ts';

// Execute the private production verifier with controlled disk facts. This
// isolates error metadata without opening an AppContainer or weakening the
// separate real disk/IPC acceptance tests.
const sourceFile = process.env.WB08_PREVIEW_MAIN_SOURCE
  ? pathToFileURL(resolve(process.env.WB08_PREVIEW_MAIN_SOURCE))
  : new URL('../../desktop/electron/case/case-controller.ts', import.meta.url);
const source = await readFile(sourceFile, 'utf8');
const tree = ts.createSourceFile('case-controller.ts', source, ts.ScriptTarget.Latest, true);
const declarations = new Map();
function visit(node) {
  if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name)
    declarations.set(node.name.text, node);
  ts.forEachChild(node, visit);
}
visit(tree);
function executable(name) {
  const declaration = declarations.get(name);
  assert.ok(declaration, `production declaration ${name} exists`);
  return ts.transpileModule(declaration.getText(tree).replace(/^export\s+/u, ''), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
}
const CaseRefusal = new Function(executable('CaseRefusal') + '\nreturn CaseRefusal;')();
// Rollup disambiguates this local wrapper from the storage module's lock export.
// Inject the boundary under its real emitted name; do not rewrite the handler.
const caseLockName = declarations.get('handleReviewReadiness').getText(tree)
  .match(/\bwithCaseLock(?:\$\d+)?(?=\s*\()/u)?.[0];
assert.ok(caseLockName, 'production handler calls the case lock');
const createHandlers = new Function('readCommitted', 'readCaseLedger', 'verifyPreviewWitnessRecord',
  'reviewReadinessInLock', 'CaseRefusal', 'PublicationLockError', 'REVIEW_READINESS_BLOCKERS',
  'caseRootOf', caseLockName, 'bindCommittedPreview', 'commitReplace',
  ['committedPreviewWitnessInLock', 'previewWitnessInLock', 'handleReviewReadiness']
    .map(executable).join('\n')
    + '\nreturn { previewWitnessInLock, handleReviewReadiness };');
const witness = { previewDigest: 'a'.repeat(64), contextDigest: 'b'.repeat(64), renderDigest: 'c'.repeat(64) };
function verifier(current) {
  const calls = [];
  const handlers = createHandlers(async () => ({ kind: 'ok' }), async () => ({ ok: true, rows: [] }),
    () => witness, async (_broker, _root, _workspace, digest) => { calls.push(digest); return current; },
    CaseRefusal, PublicationLockError, REVIEW_READINESS_BLOCKERS);
  return { calls, verify: () => handlers.previewWitnessInLock({}, 'owned-fixture', 'owned-workspace') };
}

const WORKSPACE = 'owned-workspace';
const CASE_ROOT = 'owned-memory-case';
function confirmedDisk(confirmed) {
  const operationId = randomUUID();
  return {
    stored: { kind: 'ok', container: { action: 'review.confirm-preview', operationId, payload: confirmed } },
    ledger: { ok: true, rows: [{ seq: 2, workspaceId: WORKSPACE, action: 'review.confirm-preview',
      operationId, state: 'committed', resultPayload: confirmed,
      stableDigest: createHash('sha256').update(canonicalDecision(confirmed)).digest('hex') }] },
  };
}

async function publicFixture({ confirmed = true, witnessChanges = {}, verify = verifyPreviewWitnessRecord } = {}) {
  const facts = { policyDigest: '1'.repeat(64), scanDigest: '2'.repeat(64),
    resolutionDigest: '3'.repeat(64), finalContextDigest: '4'.repeat(64),
    previewDigest: witness.previewDigest, renderDigest: witness.renderDigest,
    imageState: 'current', sourceProblem: null, planBlockers: [] };
  const current = await deriveReadiness({ ...facts, expectedPreviewDigest: facts.previewDigest });
  const saved = { previewDigest: current.previewDigest, contextDigest: current.contextDigest,
    renderDigest: current.renderDigest, ...witnessChanges };
  const disk = confirmed ? confirmedDisk(saved) : { stored: { kind: 'none' }, ledger: { ok: true, rows: [] } };
  const broker = Object.freeze({}), calls = [], digests = [];
  let locked = false, writes = 0;
  const withLock = async (root, callback) => {
    assert.equal(root, CASE_ROOT);
    assert.equal(locked, false);
    locked = true;
    try { return await callback(broker); } finally { locked = false; }
  };
  const checkRead = (supplied, root) => {
    assert.equal(locked, true, 'persistent facts must be read under the case lock');
    assert.equal(supplied, broker); assert.equal(root, CASE_ROOT);
  };
  const handlers = createHandlers(
    async (supplied, root, action) => {
      checkRead(supplied, root); assert.equal(action, 'review.confirm-preview');
      calls.push('stored'); return disk.stored;
    },
    async (supplied, root) => { checkRead(supplied, root); calls.push('ledger'); return disk.ledger; },
    verify,
    async (supplied, root, workspaceId, expectedPreviewDigest) => {
      checkRead(supplied, root); assert.equal(workspaceId, WORKSPACE);
      calls.push('readiness'); digests.push(expectedPreviewDigest);
      return await deriveReadiness({ ...facts, expectedPreviewDigest });
    },
    CaseRefusal, PublicationLockError, REVIEW_READINESS_BLOCKERS,
    async workspaceId => { assert.equal(workspaceId, WORKSPACE); return CASE_ROOT; },
    withLock, bindCommittedPreview,
    async () => { writes++; throw Error('Public readiness attempted a commit'); },
  );
  return { disk, current, calls, digests,
    async read(expectedPreviewDigest) {
      const before = canonicalDecision(disk);
      try {
        return await handlers.handleReviewReadiness({ action: 'review.readiness',
          workspaceId: WORKSPACE, expectedPreviewDigest });
      } finally {
        assert.equal(locked, false); assert.equal(writes, 0);
        assert.equal(canonicalDecision(disk), before, 'readiness must not change persisted facts');
      }
    },
  };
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

test('public handler keeps an entirely absent confirmation unconfirmed for null and echoed caller digests', async () => {
  const f = await publicFixture({ confirmed: false });
  for (const expected of [null, f.current.previewDigest]) {
    const reading = await f.read(expected);
    assert.equal(reading.ready, false);
    assert.deepEqual(reading.blockers, ['PREVIEW_NOT_CONFIRMED']);
    assert.equal(reading.contextDigest, f.current.contextDigest);
  }
  assert.deepEqual(f.digests, [null, f.current.previewDigest]);
  assert.deepEqual(f.calls, ['stored', 'ledger', 'readiness', 'stored', 'ledger', 'readiness']);
});

test('public handler restores a valid saved confirmation for null but preserves explicit caller staleness', async () => {
  const f = await publicFixture();
  for (const expected of [null, f.current.previewDigest]) {
    const reading = await f.read(expected);
    assert.deepEqual(reading, f.current);
  }
  const stale = 'f'.repeat(64);
  const reading = await f.read(stale);
  assert.equal(reading.ready, false);
  assert.deepEqual(reading.blockers, ['PREVIEW_STALE']);
  assert.equal(reading.contextDigest, f.current.contextDigest);
  assert.deepEqual(f.digests, [f.current.previewDigest, f.current.previewDigest, stale]);
});

for (const field of ['previewDigest', 'contextDigest', 'renderDigest']) {
  test(`public handler refuses a committed ${field} mismatch even with the fresh caller preview`, async () => {
    const f = await publicFixture({ witnessChanges: { [field]: 'e'.repeat(64) } });
    for (const expected of [null, f.current.previewDigest]) {
      const reading = await f.read(expected);
      assert.equal(reading.ready, false);
      assert.deepEqual(reading.blockers, ['PREVIEW_STALE']);
      assert.equal(reading.previewDigest, f.current.previewDigest);
      assert.equal(reading.contextDigest, f.current.contextDigest);
    }
  });
}

const damagedFacts = [
  ['refused confirmation storage', 'IDEMPOTENCY_RESULT_UNAVAILABLE', f => {
    f.disk.stored = { kind: 'refused', code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' };
  }],
  ['invalid ledger', 'IDEMPOTENCY_LEDGER_INVALID', f => {
    f.disk.ledger = { ok: false, code: 'IDEMPOTENCY_LEDGER_INVALID' };
  }],
  ['missing commit with a surviving ledger', 'IDEMPOTENCY_RESULT_UNAVAILABLE', f => {
    f.disk.stored = { kind: 'none' };
  }],
  ['missing ledger with a surviving commit', 'IDEMPOTENCY_RESULT_UNAVAILABLE', f => {
    f.disk.ledger.rows = [];
  }],
  ['mismatched operation', 'IDEMPOTENCY_LEDGER_INVALID', f => {
    f.disk.stored.container.operationId = randomUUID();
  }],
  ['pending latest confirmation', 'IDEMPOTENCY_LEDGER_INVALID', f => {
    f.disk.ledger.rows[0].state = 'pending';
  }],
  ['divergent confirmation payload', 'IDEMPOTENCY_DIVERGENCE', f => {
    f.disk.stored.container.payload = { ...f.disk.stored.container.payload, previewDigest: 'e'.repeat(64) };
  }],
];
for (const [name, code, damage] of damagedFacts) {
  test(`public handler preserves ${name} as a hard refusal before computing readiness`, async () => {
    const f = await publicFixture(); damage(f);
    await assert.rejects(f.read(f.current.previewDigest), error => error.code === code);
    assert.equal(f.calls.includes('readiness'), false);
  });
}

test('public helper does not downgrade any near-match publication error to an absent confirmation', async () => {
  for (const error of [new PublicationLockError(['PREVIEW_STALE']),
    new PublicationLockError(['PREVIEW_NOT_CONFIRMED', 'PREVIEW_STALE']),
    Object.assign(new Error('untrusted error'), { blockers: ['PREVIEW_NOT_CONFIRMED'] })]) {
    const f = await publicFixture({ confirmed: false, verify: () => { throw error; } });
    await assert.rejects(f.read(null), actual => actual === error);
    assert.equal(f.calls.includes('readiness'), false);
  }
});
