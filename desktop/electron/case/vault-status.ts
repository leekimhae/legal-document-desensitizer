import { createHash } from 'node:crypto';
import type { CaseVaultStatus } from '../../shared/case-contract.ts';
import { SENSITIVE_VAULT_ENVELOPE_FIELDS, SENSITIVE_VAULT_VERSION, SENSITIVE_VAULT_KDF_VERSION,
  SENSITIVE_VAULT_CIPHER_VERSION, sensitiveVaultReceiptSchema } from '../../shared/sensitive-contract.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { canonicalJson, verifyContainer } from './commit-container.ts';
import { readCaseContainerBytes, readCaseLedger } from './case-storage.ts';
import { foldLedger } from './idempotency-ledger.ts';
import { readSaltRecord } from './passphrase-record.ts';

const digest = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');

/** Called only under the enclosing case lock (and V2 retained-head snapshot).
 * No decryption or write is attempted. A missing product with an unsettled or
 * committed seal is damaged/ambiguous state, never permission to create anew. */
export async function readVaultStatusInLock(broker: NativePathBroker, caseRoot: string,
  workspaceId: string, resolutionDigest: string | null): Promise<CaseVaultStatus> {
  const invalid = (): CaseVaultStatus => ({ state: 'invalid', resolutionDigest });
  try {
    const ledger = await readCaseLedger(broker, caseRoot);
    if (!ledger.ok) return invalid();
    const fold = foldLedger(ledger.rows);
    if (fold.pending.some(row => row.action === 'vault.seal')) return invalid();
    const raw = await readCaseContainerBytes(broker, caseRoot, 'vault.seal');
    const salt = await readSaltRecord(caseRoot);
    if (salt.kind === 'refused') return invalid();
    if (raw === null) {
      if (ledger.rows.some(row => row.action === 'vault.seal' && row.state === 'committed')) return invalid();
      return { state: 'missing', resolutionDigest };
    }
    if (salt.kind !== 'ok') return invalid();
    const verified = verifyContainer(raw);
    if (!verified.ok || verified.container.action !== 'vault.seal') return invalid();
    const container = verified.container;
    const receipt = sensitiveVaultReceiptSchema.safeParse(container.resultPayload);
    if (!receipt.success || receipt.data.caseId !== workspaceId) return invalid();
    const envelope = container.payload;
    if (Object.keys(envelope).sort().join() !== [...SENSITIVE_VAULT_ENVELOPE_FIELDS].sort().join()
      || envelope.vaultVersion !== SENSITIVE_VAULT_VERSION || envelope.kdfVersion !== SENSITIVE_VAULT_KDF_VERSION
      || envelope.cipherVersion !== SENSITIVE_VAULT_CIPHER_VERSION || envelope.caseId !== workspaceId
      || envelope.kind !== 'mapping') return invalid();
    for (const [field, bytes] of [['salt', 16], ['nonce', 12], ['tag', 16]] as const) {
      const value = envelope[field];
      if (typeof value !== 'string' || !new RegExp(`^[0-9a-f]{${bytes * 2}}$`).test(value)) return invalid();
    }
    if (typeof envelope.ciphertext !== 'string' || envelope.ciphertext.length < 2 || /[^0-9a-f]/u.test(envelope.ciphertext)
      || envelope.ciphertext.length / 2 !== receipt.data.ciphertextBytes
      || envelope.recordCount !== receipt.data.recordCount || envelope.valueCount !== receipt.data.valueCount
      || envelope.plaintextBytes !== receipt.data.plaintextBytes
      || digest(envelope.salt as string) !== receipt.data.saltSha256
      || digest(envelope.nonce as string) !== receipt.data.nonceSha256
      || digest(canonicalJson(envelope)) !== receipt.data.envelopeSha256
      || digest(canonicalJson(receipt.data)) !== container.stableDigest) return invalid();
    const committed = fold.settled.get(container.operationId);
    if (!committed || committed.state !== 'committed' || committed.action !== 'vault.seal'
      || committed.workspaceId !== workspaceId || committed.requestDigest !== container.requestDigest
      || committed.inputDigest !== container.inputDigest || committed.stableDigest !== container.stableDigest
      || committed.artifactBytes !== raw.length || committed.artifactDigest !== digest(raw)
      || canonicalJson(committed.resultPayload) !== canonicalJson(container.resultPayload)) return invalid();
    return { state: 'ready', resolutionDigest };
  } catch { return invalid(); }
}

/** The create-only path must refuse unresolved attempts before commitReplace's
 * normal recovery can settle them. Explicit reseal keeps that historical path. */
export async function hasUnsettledVaultAttemptInLock(broker: NativePathBroker, caseRoot: string): Promise<boolean> {
  const ledger = await readCaseLedger(broker, caseRoot);
  return !ledger.ok || foldLedger(ledger.rows).pending.some(row => row.action === 'vault.seal');
}
