import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// WB-02 contract surface.  Every assertion here compares the shipped contract
// against the design's own table rather than against a number written down twice:
// a count retyped in a test is a claim that expires the next time the table moves.

const ROOT = process.cwd();
const read = (path) => readFile(join(ROOT, path), 'utf8');

test('the case channel carries exactly the design table, and says which names it answers', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const design = await read('docs/WB-01-接线与权限设计.md');
  const regionDesign = await read('docs/superpowers/specs/2026-09-25-wb03-safe-image-readiness-design.md');
  const releaseDesign = await read('docs/WB-04-发布签署恢复与Agent读取设计与验收矩阵.md');
  const table = [...(design + regionDesign + releaseDesign).matchAll(/`([a-z]+\.[a-z-]+)`/g)]
    .map((match) => match[1]);
  // The 22 names of §4.2.1 are a subset of all dotted names in the document, so the
  // check is one-directional on purpose: everything the channel declares has to
  // appear in the design, and the count has to be the design's own count.
  for (const action of contract.CASE_CHANNEL_ACTIONS) {
    assert.ok(table.includes(action), `${action} is declared by the channel but absent from the design`);
  }
  assert.equal(new Set(contract.CASE_CHANNEL_ACTIONS).size, contract.CASE_CHANNEL_ACTIONS.length);
  // Only eight names have a request schema, and the wired list must be exactly
  // those: a name that is wired without a schema cannot be reached, and a name that
  // has a schema without being wired is a promise the controller does not keep.
  const union = contract.caseRequestSchema.options.map((option) => option.shape.action.value).sort();
  assert.deepEqual(union, [...contract.CASE_WIRED_ACTIONS].sort());
  for (const action of contract.CASE_WIRED_ACTIONS) {
    assert.ok(contract.CASE_CHANNEL_ACTIONS.includes(action), `${action} is wired but not in the channel table`);
  }
  // The four write actions carry a token; the reads do not.  This is the §4.7.1
  // split, and it is checked against the schema rather than against the list.
  for (const option of contract.caseRequestSchema.options) {
    const shape = option.shape;
    const writes = contract.CASE_WRITE_ACTIONS.includes(shape.action.value);
    assert.equal('clientToken' in shape, writes, `${shape.action.value}: clientToken presence`);
  }
});

test('the eighteen new codes are the design table, name by name', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const design = await read('docs/WB-01-接线与权限设计.md');
  const section = design.slice(design.indexOf('#### 4.3.1'), design.indexOf('**复用而不新增**'));
  const stated = new Set([...section.matchAll(/^\| `([A-Z_]+)` \|/gm)].map((match) => match[1]));
  const declared = new Set(contract.CASE_NEW_ERROR_CODES);
  assert.deepEqual([...declared].sort(), [...stated].sort(),
    'the new-code table and the design table must be the same set');
  for (const code of declared) assert.ok(contract.caseErrorMessages[code], `${code} has no message`);
  // A code that is also an engine passthrough code would be two names for one
  // condition, which is how two readings of one measurement start.
  for (const code of declared) {
    assert.equal(contract.casePassthroughCodeSchema.safeParse(code).success, false, `${code} is both owned and passed through`);
  }
});

test('every request is strict, bounded, and refuses an action name it does not carry', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const id = '0f9a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d';
  const ok = contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'policy.catalog' });
  assert.equal(ok.success, true);
  // An unwired name is not a request this channel answers.  `review.decide` is
  // the probe rather than `review.list`, which WB-03 wired: the name is in the
  // channel's table, so only the absence of a request shape can refuse it.
  assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'review.decide' }).success, false);
  assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'manual.plan', workspaceId: 'case-1' }).success, false);
  // Extra keys are refused rather than ignored.
  assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'policy.catalog', workspaceId: 'x' }).success, false);
  for (const workspaceId of ['', 'a'.repeat(65), 'has space', 'has/slash', '中文']) {
    assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'policy.get', workspaceId }).success, false, workspaceId);
  }
  assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'scan.run', workspaceId: 'case-1', policyDigest: 'A'.repeat(64), timeoutMs: 1, clientToken: id }).success, false, 'uppercase hex is not a digest');
  assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: id, action: 'scan.run', workspaceId: 'case-1', policyDigest: 'a'.repeat(64), timeoutMs: contract.CASE_SCAN_TIMEOUT_MAX_MS + 1, clientToken: id }).success, false, 'the timeout bound is the contract');
});

test('resolve.receipt is a strict case-bound read of the existing resolution shape', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const id = '0f9a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d';
  const request = { protocolVersion: 1, requestId: id, action: 'resolve.receipt', workspaceId: 'case-1' };
  assert.equal(contract.caseRequestSchema.safeParse(request).success, true);
  assert.equal(contract.CASE_WRITE_ACTIONS.includes(request.action), false);
  assert.equal(contract.caseRequestSchema.safeParse({ ...request, clientToken: id }).success, false);
  assert.equal(contract.caseRequestSchema.safeParse({ ...request, workspaceId: '../case' }).success, false);
  assert.equal(contract.matchesCaseResponse(request, { protocolVersion: 1, requestId: id,
    ok: true, result: { resolved: true } }), false, 'a partial receipt must be refused');
});

test('task.status keeps the queried id and the envelope id apart', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const envelope = '0f9a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d';
  const target = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  const input = contract.caseRequestSchema.parse({ protocolVersion: 1, requestId: envelope, action: 'task.status', workspaceId: 'case-1', targetRequestId: target });
  // Passing the query's own id where the queried id belongs is refused at the
  // schema, so the two names cannot quietly become the same field.
  assert.equal(contract.caseRequestSchema.safeParse({ protocolVersion: 1, requestId: envelope, action: 'task.status', workspaceId: 'case-1' }).success, false);
  const record = { requestId: target, action: 'scan.run', workspaceId: 'case-1', state: 'succeeded', stage: null, percent: 100, startedAt: 1, endedAt: 2, code: null };
  assert.equal(contract.matchesCaseResponse(input, { protocolVersion: 1, requestId: envelope, ok: true, result: record }), true);
  // The record for another task, and the record for another case, are both refused.
  assert.equal(contract.matchesCaseResponse(input, { protocolVersion: 1, requestId: envelope, ok: true, result: { ...record, requestId: envelope } }), false);
  assert.equal(contract.matchesCaseResponse(input, { protocolVersion: 1, requestId: envelope, ok: true, result: { ...record, workspaceId: 'case-2' } }), false);
  assert.equal(contract.matchesCaseResponse(input, { protocolVersion: 1, requestId: target, ok: true, result: record }), false, 'the envelope id must match the response');
});

test('a response that belongs to another action is refused in both directions', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const catalogue = (await import('../../desktop/shared/sensitive-contract.ts')).sensitiveCategoryCatalog;
  const id = '0f9a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d';
  const request = contract.caseRequestSchema.parse({ protocolVersion: 1, requestId: id, action: 'policy.catalog' });
  assert.equal(contract.matchesCaseResponse(request, { protocolVersion: 1, requestId: id, ok: true, result: catalogue }), true);
  // A catalogue answering `policy.get` (which must carry a revision) is not a
  // success, and a policy view answering `policy.catalog` is not either.
  assert.equal(contract.matchesCaseResponse({ ...request, action: 'policy.get', workspaceId: 'case-1' },
    { protocolVersion: 1, requestId: id, ok: true, result: catalogue }), false);
  assert.equal(contract.matchesCaseResponse(request,
    { protocolVersion: 1, requestId: id, ok: true, result: { policy: catalogue.categories, revision: 1, policyDigest: 'a'.repeat(64) } }), false);
  // A refusal carries no payload at all, so it is valid for every action.
  assert.equal(contract.matchesCaseResponse(request, contract.caseFailure(id, 'FORBIDDEN')), true);
  assert.equal(contract.matchesCaseResponse(request, contract.caseFailure('7f3a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4e', 'FORBIDDEN')), false);
});

test('scan.run is answered by the case-level receipt, and the single-text receipt is refused (§5.3.2)', async () => {
  const contract = await import('../../desktop/shared/case-contract.ts');
  const sensitive = await import('../../desktop/shared/sensitive-contract.ts');
  const id = '0f9a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d';
  const envelope = { protocolVersion: 1, requestId: id, ok: true };
  const scanRequest = contract.caseRequestSchema.parse({ protocolVersion: 1, requestId: id, action: 'scan.run',
    workspaceId: 'case-1', policyDigest: 'a'.repeat(64), timeoutMs: 1_000, clientToken: id });
  const stats = { findingCount: 0, verifiedCount: 0, unverifiedCount: 0, supersededCount: 0, supersededByCategory: {},
    vetoedCount: 0, vetoedByCategory: {}, nestedCount: 0, nestedTruncated: false, overlapCount: 0,
    nestedCandidates: [], byCategory: {} };
  // The five fields `sidecar_worker.case_scan` projects for one document, in the
  // wrapper it returns them in.
  // The case-level receipt: what is true of the run said once (`ruleSetVersion`,
  // `policyVersion`, `foldingVersion`, the split), what is true of one document
  // said per document.  `sidecar_worker.case_scan` produces exactly this.
  const caseLevel = { ruleSetVersion: sensitive.SENSITIVE_RULE_SET_VERSION,
    policyVersion: sensitive.SENSITIVE_POLICY_VERSION, foldingVersion: sensitive.SENSITIVE_FOLDING_VERSION,
    enabled: [...sensitive.sensitiveCategoryIdSchema.options], disabled: [],
    documents: [{ documentId: '3f3a1d2c-3b4e-4a5f-8c7d-9e0f1a2b3c4d', textLength: 0,
      textSha256: 'b'.repeat(64), findings: [], stats }] };
  // §666: the reply is the `resultPayload` - the product (the case-level receipt,
  // which is also what the container stores as `payload`) plus the readings the
  // run was made under.  The digest is therefore *required* in the reply and
  // *refused* in the product, so the two cannot be confused for one another.
  assert.equal(contract.matchesCaseResponse(scanRequest, { ...envelope, result: caseLevel }), false,
    'the bare product is not the reply: the binding readings are part of it');
  assert.equal(contract.matchesCaseResponse(scanRequest,
    { ...envelope, result: { ...caseLevel, policyDigest: 'a'.repeat(64) } }), true);
  assert.equal(contract.matchesCaseResponse(scanRequest,
    { ...envelope, result: { ...caseLevel, policyDigest: 'A'.repeat(64) } }), false, 'uppercase hex is not a digest');
  // The single-text receipt is the shape the offline harnesses use, and the
  // fixture below is a *valid* one - so its refusal is a disagreement about which
  // shape `scan.run` answers with, not a malformed object.
  const singleText = { ruleSetVersion: sensitive.SENSITIVE_RULE_SET_VERSION,
    policyVersion: sensitive.SENSITIVE_POLICY_VERSION, foldingVersion: sensitive.SENSITIVE_FOLDING_VERSION,
    textLength: 0, enabled: [...sensitive.sensitiveCategoryIdSchema.options], disabled: [], findings: [], stats };
  assert.equal(sensitive.sensitiveScanReceiptSchema.safeParse(singleText).success, true);
  assert.equal(contract.matchesCaseResponse(scanRequest,
    { ...envelope, result: { ...singleText, policyDigest: 'a'.repeat(64) } }), false,
    'the single-text receipt must not answer scan.run');
  // Neither shape may be read as the other, so the difference is a key that is
  // checked rather than two names for one object.
  assert.equal(sensitive.sensitiveScanReceiptSchema.safeParse(caseLevel).success, false);
  assert.equal(sensitive.caseScanReceiptSchema.safeParse(singleText).success, false);
  assert.equal(sensitive.caseScanReceiptSchema.safeParse({ documents: [] }).success, false,
    'a scan without a document is not a scan');
  // `scan.receipt` carries the same shape as the container's `payload`, so "the
  // receipt on the disk" and "the receipt in the reply" cannot be two different
  // things.
  const receiptRequest = contract.caseRequestSchema.parse({ protocolVersion: 1, requestId: id,
    action: 'scan.receipt', workspaceId: 'case-1' });
  assert.equal(contract.matchesCaseResponse(receiptRequest, { ...envelope, result: { receipt: caseLevel, stale: false } }), true);
  assert.equal(contract.matchesCaseResponse(receiptRequest, { ...envelope, result: { receipt: singleText, stale: false } }), false);
  assert.equal(contract.matchesCaseResponse(receiptRequest, { ...envelope, result: { receipt: null, stale: true } }), true);
});

test('the case and release contracts are pinned, and the pin set is closed in both directions', async () => {
  const files = (await readdir(join(ROOT, 'contracts/ipc'))).filter((name) => name.endsWith('.json')).sort();
  for (const name of ['case-request-v1.json', 'case-response-v1.json', 'release-request-v1.json', 'release-response-v1.json']) {
    assert.ok(files.includes(name), `${name} is not pinned`);
  }
  const registry = await read('tools/ipc/export-schemas.mjs');
  const registered = [...registry.matchAll(/^\s*'([a-z0-9-]+)':/gm)].map((match) => match[1]).sort();
  const pinned = files.map((name) => name.replace(/\.json$/, '')).sort();
  assert.deepEqual(registered, pinned, 'the registry and contracts/ipc must name the same set');
  const request = JSON.parse(await read('contracts/ipc/case-request-v1.json'));
  // The union is a discriminated union, so the pin must keep the discriminator.
  assert.ok(JSON.stringify(request).includes('clientToken'), 'the request pin must carry the new envelope field');
  const release = JSON.parse(await read('contracts/ipc/release-response-v1.json'));
  // (2026-09-25, WB-04a) **This assertion expired rather than broke, and the
  // evidence is its own wording.**  It read:
  //     assert.equal(release.properties.ok.const, false);
  //     assert.equal('result' in release.properties, false);
  // with the reason written above it - "the release channel pins only the failure
  // variant: no action's success shape is fixed **yet**".  WB-04a is the step that
  // fixes eight of them, so the pin it described could not survive the step that
  // was always going to follow it.  What replaces it is the same claim made where
  // it still holds: the pin is a two-arm union, the refusal arm carries no
  // `result`, and `result` belongs to the success arm alone.
  const arms = release.oneOf;
  assert.ok(Array.isArray(arms) && arms.length === 2, 'the release pin is a two-arm union');
  const refusal = arms.find((arm) => arm.properties.ok.const === false);
  const success = arms.find((arm) => arm.properties.ok.const === true);
  assert.ok(refusal && success, 'both arms keep their discriminator');
  assert.equal('result' in refusal.properties, false, 'a refusal carries no result');
  assert.equal('error' in success.properties, false, 'a success carries no refusal');
  assert.ok('result' in success.properties, 'the success arm carries the action\u2019s own shape');
  const releaseRequest = JSON.parse(await read('contracts/ipc/release-request-v1.json'));
  assert.deepEqual(releaseRequest.oneOf.map((arm) => {
    const variants = arm.oneOf ?? [arm];
    const actions = variants.map((variant) => variant.properties?.action?.const);
    assert.ok(actions.length > 0 && actions.every((action) => action === actions[0]));
    return actions[0];
  }),
    ['audit.read', 'audit.verify', 'recovery.warning', 'recovery.confirm', 'recovery.run', 'release.sign',
      'release.plan', 'release.publish', 'release.status', 'release.copy-publish-root', 'release.rollback', 'release.recover',
      'access.grant', 'access.read', 'access.revoke'],
    'the request pin carries the fifteen approved wired actions and no others');
});
