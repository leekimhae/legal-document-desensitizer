import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { releaseRequestSchema, matchesReleaseResponse } from '../../desktop/shared/release-contract.ts';
const input = action => ({ protocolVersion: 1, requestId: randomUUID(), workspaceId: randomUUID(), action });

test('audit requests cannot supply paths, plaintext, key material or recovery grants', () => {
  for (const action of ['audit.read', 'audit.verify']) {
    const request = input(action);
    assert.equal(releaseRequestSchema.safeParse(request).success, true);
    for (const extra of [{ path: 'C:\\private' }, { secret: 'private' }, { grantId: 'a'.repeat(32) }, { records: [] }])
      assert.equal(releaseRequestSchema.safeParse({ ...request, ...extra }).success, false);
  }
  for (const limit of [0, 101, true]) assert.equal(releaseRequestSchema.safeParse({ ...input('audit.read'), limit }).success, false);
});

test('audit controller returns bounded metadata and preserves unchecked claims and named cancellation', async () => {
  assert.equal(existsSync('desktop/electron/release/release-audit-controller.ts'), true);
  const { createReleaseAuditController } = await import('../../desktop/electron/release/release-audit-controller.ts');
  let calls = 0;
  const controller = createReleaseAuditController({ read: async () => { calls++; return { entries: [], total: 0, truncated: false }; },
    verify: async () => ({ ok: true, claims: { tokens: null, envelope: true, binding: true }, issues: [] }) });
  for (const action of ['audit.read', 'audit.verify']) {
    const request = input(action);
    const response = await controller[action === 'audit.read' ? 'read' : 'verify'](request, () => true, new AbortController().signal);
    assert.equal(response.ok, true); assert.equal(matchesReleaseResponse(request, response), true);
    if (action === 'audit.verify') assert.equal(response.result.claims.tokens, null);
  }
  assert.equal((await controller.read(input('audit.read'), () => false, new AbortController().signal)).error.code, 'FORBIDDEN');
  const stopped = new AbortController(); stopped.abort();
  assert.equal((await controller.read(input('audit.read'), () => true, stopped.signal)).error.code, 'CANCELLED');
  assert.equal(calls, 1);
});
