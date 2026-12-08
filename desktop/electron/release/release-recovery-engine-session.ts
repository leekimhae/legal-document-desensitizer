import { MAX_CASE_FRAME_BYTES } from '../../shared/sidecar-contract.ts';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { CaseController } from '../case/case-controller.ts';
import { bytesDigest, canonicalJson, verifyContainer } from '../case/commit-container.ts';
import { SALT_FILE_RELATIVE } from '../case/passphrase-record.ts';
import { nativeSecretPrompt } from '../case/secret-prompt.ts';
import { strictJson } from '../ipc/strict-json.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { recoveryWarningViewSchema, recoveryGrantViewSchema, recoveryRunViewSchema } from '../../shared/release-actions-contract.ts';
import { sensitiveVaultReceiptSchema } from '../../shared/sensitive-contract.ts';
import { caseEngineResultSchema, recoveryCommandSchema, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import type { LiveRecoveryEngine, RecoveryRunInput } from './release-recovery-controller.ts';
import { openRecoveryIntent } from './release-recovery-intent.ts';
import { readCaseContainerBytes, registeredCaseStorage } from '../case/case-storage.ts';

export interface ReleaseRecoveryEngineDeps {
  store: WorkspaceStore; installRoot: string; recoveryRoot: string;
  caseController: Pick<CaseController, 'withReleasePointerScope'>;
  collectSecret?: (signal: AbortSignal) => Promise<Buffer | null>;
  onStage?: (stage: string, pid?: number) => void;
}
function refusal(code: string): never { throw new SidecarError(code); }
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  void promise.catch(() => {});
  return { promise, resolve, reject };
}
export async function encryptedFacts(broker: NativePathBroker, root: string, workspaceId: string) {
  const anchor = await broker.inspect(root);
  const read = (relative: string, maxBytes: number) => broker.read(join(root, ...relative.split('/')),
    { anchor: root, anchorIdentity: anchor.identity, maxBytes });
  const mapping = registeredCaseStorage(broker,root) ? await readCaseContainerBytes(broker,root,'vault.seal') : await read('03_实体与映射/mapping.json', 1_048_576);
  if(!mapping)refusal('SENSITIVE_RECOVERY_INPUT_INVALID');
  const parsed = strictJson(new TextDecoder('utf-8', { fatal: true }).decode(mapping));
  const verified = verifyContainer(mapping);
  if (!verified.ok || canonicalJson(parsed) !== canonicalJson(verified.container) ||
      verified.container.action !== 'vault.seal' || verified.container.payload.caseId !== workspaceId)
    refusal('SENSITIVE_RECOVERY_INPUT_INVALID');
  const receipt = sensitiveVaultReceiptSchema.safeParse(verified.container.resultPayload);
  const envelope = Buffer.from(canonicalJson(verified.container.payload));
  if (!receipt.success || receipt.data.caseId !== workspaceId || receipt.data.envelopeSha256 !== bytesDigest(envelope))
    refusal('SENSITIVE_RECOVERY_INPUT_INVALID');
  const salt = await read(SALT_FILE_RELATIVE, 8192);
  const mappingSha256 = bytesDigest(mapping), saltRecordSha256 = bytesDigest(salt);
  return { mappingSha256, saltRecordSha256, envelope, salt,
    inputDigest: bytesDigest(Buffer.from(canonicalJson({ mappingSha256, saltRecordSha256 }))) };
}

/** Stable metadata replay requires no new live grant, native prompt or worker. */
export async function replayReleaseRecovery(deps: ReleaseRecoveryEngineDeps, input: RecoveryRunInput) {
  return deps.caseController.withReleasePointerScope(input.workspaceId, async scope => {
    const { caseRoot } = await deps.store.businessContext(input.workspaceId);
    const facts = await encryptedFacts(scope.broker, caseRoot, input.workspaceId);
    return (await openRecoveryIntent(scope.broker, caseRoot, input, facts.inputDigest)).replay;
  });
}

/** One worker and one private engine grant survive all three lawyer IPC calls.
 * Only ciphertext and safe metadata use JSON. The consumed grant requests the
 * secret later on the native byte channel; Main never writes the plaintext. */
export async function openReleaseRecoveryEngineSession(deps: ReleaseRecoveryEngineDeps,
  workspaceId: string, outerSignal: AbortSignal): Promise<LiveRecoveryEngine> {
  return deps.caseController.withReleasePointerScope(workspaceId, async scope => {
    if (outerSignal.aborted || scope.signal.aborted) refusal('CANCELLED');
    const { caseRoot } = await deps.store.businessContext(workspaceId);
    const facts = await encryptedFacts(scope.broker, caseRoot, workspaceId);
    const owner = new AbortController();
    const abort = () => owner.abort();
    outerSignal.addEventListener('abort', abort, { once: true });
    scope.signal.addEventListener('abort', abort, { once: true });
    const jobId = randomUUID(), requestId = randomUUID();
    const binding = { owner: randomUUID(), workspaceId, jobId };
    const grants = new PathGrantService(deps.store);
    let closed = false, verifiedCleanup = false, workerExited = false, localError: unknown = null;
    let terminalCleanup: Promise<unknown> | null = null;
    let inRun: { signal: AbortSignal; intent: Awaited<ReturnType<typeof openRecoveryIntent>>;
      broker: NativePathBroker } | null = null;
    const warning = deferred<unknown>(), confirmed = deferred<unknown>();
    const tasks = new Set<Promise<void>>();
    const ensureBinding = async (broker: NativePathBroker) => {
      if (owner.signal.aborted) refusal('CANCELLED');
      const current = await encryptedFacts(broker, caseRoot, workspaceId);
      if (current.inputDigest !== facts.inputDigest) refusal('SENSITIVE_RECOVERY_INPUT_INVALID');
    };
    try {
      const grant = await grants.grantContainedRecovery(binding);
      const caseIdentity = await scope.broker.inspect(caseRoot);
      const directoryIdentity = await scope.broker.inspect(join(caseRoot, '04_审计与恢复'));
      const frame = sidecarRequestSchema.parse({ protocolVersion: 1, type: 'request', requestId,
        jobId, caseId: workspaceId, method: 'sensitive.recovery-session', timeoutMs: 600_000,
        params: { envelopeBase64: facts.envelope.toString('base64'), saltRecordBase64: facts.salt.toString('base64'),
          caseRootIdentity: caseIdentity.identity, recoveryDirectoryIdentity: directoryIdentity.identity,
          inputDigest: facts.inputDigest } });
      if (Buffer.byteLength(JSON.stringify(frame)) > MAX_CASE_FRAME_BYTES) refusal('RESOURCE_LIMIT');
      await mkdir(deps.recoveryRoot, { recursive: true });
      const host = new NativeHostTransport(deps.installRoot);
      const command = (stage: 'confirm' | 'run' | 'commit', data: unknown) => host.send(recoveryCommandSchema.parse({
        protocolVersion: 1, type: 'recovery.command', requestId, jobId, caseId: workspaceId, stage, data }));
      const track = (body: () => Promise<void>) => {
        const pending = body().catch(error => { localError ??= error; owner.abort(); });
        tasks.add(pending); void pending.finally(() => tasks.delete(pending));
      };
      deps.onStage?.('preparing');
      const complete = superviseConversation(host, frame, {
        workingDirectory: caseRoot, signal: owner.signal, cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
        onPrepared: async sid => { await grants.applyAcl(grant.id, binding, sid); deps.onStage?.('prepared'); },
        onStarted: pid => deps.onStage?.('started', pid),
        onProgress: stage => deps.onStage?.(stage),
        onRecovery: message => {
          deps.onStage?.(message.stage);
          if (message.stage === 'warning') warning.resolve(message.data);
          else if (message.stage === 'confirmed') confirmed.resolve(message.data);
          else if (message.stage === 'secret-required') track(async () => {
            if (!inRun || inRun.signal.aborted) refusal('CANCELLED');
            await ensureBinding(inRun.broker);
            const secret = await (deps.collectSecret ?? (signal => nativeSecretPrompt({ signal })))(inRun.signal);
            if (!secret) refusal('CANCELLED');
            try {
              if (inRun.signal.aborted || owner.signal.aborted) refusal('CANCELLED');
              host.sendSecret(secret);
            } finally { secret.fill(0); }
          });
          else track(async () => {
            if (!inRun || inRun.signal.aborted) refusal('CANCELLED');
            await ensureBinding(inRun.broker);
            await inRun.intent.begin(message.data);
            if (workerExited || inRun.signal.aborted) refusal('CANCELLED');
            command('commit', { containerSha256: message.data.containerSha256 });
          });
        },
        onExited: async () => {
          workerExited = true; owner.abort();
          await Promise.allSettled([...tasks]);
          await grants.revoke(grant.id, binding); await grants.close(); closed = true;
          deps.onStage?.('exited');
        },
      });
      // Retain the terminal promise, including failures, until actual cleanup.
      const completion = complete.then(terminal => { verifiedCleanup = true; deps.onStage?.('cleaned'); return terminal; },
        error => {
          verifiedCleanup = closed && (error as { code?: string }).code !== 'ISOLATION_REQUIRED';
          if (verifiedCleanup) deps.onStage?.('cleaned');
          throw error;
        });
      terminalCleanup = completion;
      void completion.catch(error => { warning.reject(localError ?? error); confirmed.reject(localError ?? error); });
      void completion.finally(() => {
        outerSignal.removeEventListener('abort', abort); scope.signal.removeEventListener('abort', abort);
      }).catch(() => {});
      try { host.send({ protocolVersion: 1, type: 'host.prepare', jobId,
        installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot }); } catch { host.terminate(); }
      const publicWarning = recoveryWarningViewSchema.parse(await warning.promise);
      scope.signal.removeEventListener('abort', abort);
      return {
        warning: publicWarning,
        checkBinding: () => deps.caseController.withReleasePointerScope(workspaceId, next => ensureBinding(next.broker)),
        async confirm(input, signal) {
          if (signal.aborted || owner.signal.aborted) refusal('CANCELLED');
          const cancel = () => owner.abort(); signal.addEventListener('abort', cancel, { once: true });
          try {
            command('confirm', { warningSha256: input.warningSha256, warningText: input.warningText, actor: input.actor });
            const view = recoveryGrantViewSchema.parse(await confirmed.promise);
            if (view.warningSha256 !== publicWarning.warningSha256) refusal('INVALID_RESPONSE');
            return view;
          } finally { signal.removeEventListener('abort', cancel); }
        },
        async run(input, signal) {
          return deps.caseController.withReleasePointerScope(workspaceId, async next => {
            const combined = AbortSignal.any([signal, owner.signal, next.signal]);
            const cancel = () => owner.abort(); combined.addEventListener('abort', cancel, { once: true });
            try {
              if (combined.aborted) refusal('CANCELLED');
              await ensureBinding(next.broker);
              const intent = await openRecoveryIntent(next.broker, caseRoot, input, facts.inputDigest);
              if (intent.replay !== null) { owner.abort(); await completion.catch(() => {}); return intent.replay; }
              inRun = { signal: combined, intent, broker: next.broker };
              command('run', { grantId: input.grantId, commitContext: intent.context });
              let terminal;
              try { terminal = await completion; } catch (error) { throw localError ?? error; }
              const result = terminal.type === 'result' ? caseEngineResultSchema.safeParse(terminal.result) : null;
              if (!result?.success) refusal('INVALID_RESPONSE');
              const receipt = recoveryRunViewSchema.parse(result.data.receipt);
              const settled = await intent.complete();
              if (canonicalJson(receipt) !== canonicalJson(settled)) refusal('INVALID_RESPONSE');
              return settled;
            } finally { inRun = null; combined.removeEventListener('abort', cancel); }
          });
        },
        cancel: () => owner.abort(),
        async reclaim() { await completion.catch(() => {}); return verifiedCleanup && closed; },
      };
    } catch (error) {
      owner.abort();
      if (terminalCleanup) await terminalCleanup.catch(() => {});
      if (!closed) await grants.close();
      outerSignal.removeEventListener('abort', abort); scope.signal.removeEventListener('abort', abort);
      throw error;
    }
  });
}
