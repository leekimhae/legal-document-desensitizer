import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { accessReadResultSchema } from '../../desktop/shared/release-actions-contract.ts';
import { matchesReleaseResponse } from '../../desktop/shared/release-contract.ts';

const request = { protocolVersion: 1, requestId: randomUUID(),
  action: 'access.read', workspaceId: randomUUID(), grantId: randomUUID(),
  path: 'current.json' };

test('a Main-mediated root marker has a bounded, typed access.read result', () => {
  for (const path of ['current.json', 'AGENTS.md']) {
    const result = { path, text: '# safe boundary\n', sha256: 'a'.repeat(64) };
    assert.equal(accessReadResultSchema.safeParse(result).success, true);
    assert.equal(matchesReleaseResponse({ ...request, path }, {
      protocolVersion: 1, requestId: request.requestId, ok: true, result }), true);
  }
  assert.equal(accessReadResultSchema.safeParse({ path: 'current.json',
    text: 'x'.repeat(65_537), sha256: 'a'.repeat(64) }).success, false);
  assert.equal(accessReadResultSchema.safeParse({ path: 'versions/x/secret',
    text: 'x', sha256: 'a'.repeat(64) }).success, false);
});
