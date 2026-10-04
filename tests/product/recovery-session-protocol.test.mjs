import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { sidecarRequestSchema, sidecarMessageSchema } from '../../desktop/shared/sidecar-contract.ts';
import { SidecarConversation } from '../../desktop/electron/ipc/sidecar-codec.ts';
import { HostFrameDecoder, hostFrame } from '../../desktop/electron/sidecar/host-transport.ts';
import { SENSITIVE_RECOVERY_WARNING_FACTS, renderRecoveryWarning } from '../../desktop/shared/sensitive-contract.ts';
const identity = { protocolVersion: 1, requestId: randomUUID(), jobId: randomUUID(), caseId: randomUUID() };
const request = { ...identity, type: 'request', method: 'sensitive.recovery-session', timeoutMs: 600_000,
  params: { envelopeBase64: 'e30=', saltRecordBase64: 'e30=', caseRootIdentity: '00000001:0000000000000001',
    recoveryDirectoryIdentity: '00000001:0000000000000002', inputDigest: 'a'.repeat(64) } };
const lines = renderRecoveryWarning(2, 3);
const warning = { warningSha256: 'b'.repeat(64), recordCount: 2, valueCount: 3,
  facts: [...SENSITIVE_RECOVERY_WARNING_FACTS], warningText: SENSITIVE_RECOVERY_WARNING_FACTS.map(k => lines[k]).join('\n') };
const state = (sequence, stage, data) => ({ ...identity, sequence, type: 'recovery.state', stage, data });
test('live recovery protocol carries only closed controls and metadata', () => {
  assert.equal(sidecarRequestSchema.safeParse(request).success, true);
  const command = { ...identity, type: 'recovery.command', stage: 'confirm',
    data: { warningSha256: warning.warningSha256, warningText: warning.warningText, actor: 'lawyer-001' } };
  assert.equal(sidecarMessageSchema.safeParse(command).success, true);
  for (const extra of [{ secret: 'password' }, { target: 'C:\\outside' }, { grant: {} }])
    assert.equal(sidecarMessageSchema.safeParse({ ...command, data: { ...command.data, ...extra } }).success, false);
  assert.equal(sidecarMessageSchema.safeParse(state(3, 'warning', { ...warning, records: [] })).success, false);
  assert.equal(new HostFrameDecoder().push(hostFrame(state(3, 'warning', warning)))[0].type, 'recovery.state');
});
test('intermediate receipts stay nonterminal and preserve exact stage/identity/sequence', () => {
  const conversation = new SidecarConversation(request);
  assert.equal(conversation.accept({ ...identity, sequence: 1, type: 'progress', stage: 'starting', percent: 0 }).type, 'progress');
  assert.equal(conversation.accept({ ...identity, sequence: 2, type: 'progress', stage: 'checking', percent: 10 }).type, 'progress');
  assert.equal(conversation.accept(state(3, 'warning', warning)).type, 'recovery.state');
  assert.equal(conversation.accept(state(4, 'confirmed', { grantId: 'c'.repeat(32), warningSha256: warning.warningSha256 })).type, 'recovery.state');
  assert.equal(conversation.accept(state(5, 'secret-required', {})).type, 'recovery.state');
  assert.equal(conversation.accept({ ...identity, sequence: 6, type: 'error',
    error: { code: 'CANCELLED', message: '操作已取消。' } }).type, 'error');
});
test('reordered or foreign intermediate receipts fail closed', () => {
  for (const bad of [state(1, 'secret-required', {}),
    { ...state(1, 'warning', warning), caseId: randomUUID() }]) {
    const conversation = new SidecarConversation(request);
    assert.throws(() => conversation.accept(bad), /PROTOCOL_ERROR/u);
  }
});
