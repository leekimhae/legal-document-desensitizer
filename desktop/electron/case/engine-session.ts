// The real Main-to-engine call for the case channel. Engine actions reach it
// the same way: the sidecar host is
// spawned, the job runs inside its AppContainer, and the answer comes back as a
// terminal frame.  What differs between the actions is the *request* the worker
// receives and the *shape* the answer has to parse as - not the transport.
//
// Three boundaries, stated because a reader would otherwise have to infer them:
//
//   * no mock and no stub.  `runCaseJob` spawns `SidecarHost.exe` and hands it a
//     real frame; the only thing this module decides is what goes in the frame.
//     A test that replaces this module is not testing this module.
//   * no secret is written down.  The passphrase reaches the worker as a frame
//     body and is never logged, never echoed into an error, and never placed in
//     the container.  `scrub` exists so that a caught engine error - which may
//     quote its own input - can be reduced to its code before it becomes a
//     message.
//   * the host validates the frame shape before the worker ever sees it, and the
//     worker's answer is re-validated here.  The contract is therefore enforced
//     at the boundary rather than trusted on one side of it.

import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_CASE_FRAME_BYTES, sidecarRequestLimitCode, sidecarRequestSchema } from '../../shared/sidecar-contract.ts';
import { SENSITIVE_MAX_CASE_DOCUMENTS, SENSITIVE_MAX_TEXT_CHARS, SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES } from '../../shared/sensitive-contract.ts';
import { unicodeCodePointLength } from '../../shared/unicode-text.ts';
import { assertSidecarRequestFrameSize } from '../ipc/sidecar-codec.ts';
import { importedInputs } from '../import/import-store.ts';
import { RouteRecordStore } from '../sidecar/route-record-store.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { PathGrantService } from '../paths/path-grant-service.ts';
import { SALT_FILE_RELATIVE } from './passphrase-record.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { NativeHostTransport } from '../sidecar/host-transport.ts';
import { SHARED_ACL_CLEANUP_TIMEOUT_MS } from '../sidecar/service.ts';
import { SidecarError, superviseConversation, type WorkerDiagnosticObserver } from '../sidecar/supervisor.ts';
import { diagnosticPayload, mineruDiagnosticPayloadSchema } from '../sidecar/mineru-diagnostics.ts';
import { RegionStageError, removeRegionInput, stageRegionInput,
  type RegionSourceFile, type RegionStagePayload, type RegionIndexReference,
  type RegionTextInspection } from './region-input-stage.ts';

/** The engine methods this phase calls.  Each one is a `sidecar_worker` op that
 *  already existed; none was added for WB-02, and `resolve.decide` adds none
 *  either - it is `sensitive.resolve` with the lawyer's `decisions` filled in,
 *  which that op has accepted since it was written. */
export const CASE_ENGINE_METHODS = Object.freeze({
  'scan.run': 'sensitive.scan',
  'resolve.run': 'sensitive.resolve',
  'resolve.decide': 'sensitive.resolve',
  'vault.seal': 'sensitive.vault-seal',
  'manual.plan': 'sensitive.manual',
  'manual.apply': 'sensitive.manual',
  'manual.revoke': 'sensitive.manual',
  'manual.state': 'sensitive.manual',
  'region.plan': 'sensitive.region-plan',
  'region.final-plan': 'sensitive.region-final-plan',
  'region.render': 'sensitive.region-render',
  'publish.safe-text': 'sensitive.publish-safe-text',
} as const);

export type CaseEngineAction = keyof typeof CASE_ENGINE_METHODS;

/** A refusal that came from the engine, already reduced to its named code.  The
 *  message is deliberately the code: an engine error string can quote the
 *  document it was scanning, and a document is exactly what must not travel. */
export class EngineRefusal extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}

/** The engine names its refusals `SENSITIVE_*`; anything else is a transport
 *  failure wearing an error's clothes.  Named rather than pattern-matched on
 *  `Error`, because "the worker said no" and "the worker died" are different
 *  outcomes and the caller has to tell them apart. */
const ENGINE_CODE = /^[A-Z][A-Z0-9_]{2,63}$/u;

export function classifyEngineError(error: unknown): EngineRefusal | null {
  if (!(error instanceof SidecarError)) return null;
  const code = String(error.code ?? '');
  if (code === 'CANCELLED' || code === 'TIMEOUT' || code === 'RESOURCE_LIMIT')
    return new EngineRefusal(code);
  // The supervisor normalises a worker's own `error` frame into a SidecarError
  // whose code is the worker's code, so the naming test is the discriminator.
  return ENGINE_CODE.test(code) && code.startsWith('SENSITIVE_') ? new EngineRefusal(code) : null;
}

export interface CaseEngineDeps {
  onScanDiagnostic?: WorkerDiagnosticObserver;
  store: WorkspaceStore;
  installRoot: string;
  /** Overridden only by the acceptance that has to run against a synthetic root. */
  recoveryRoot: string;
  /** The engine's own timeout budget, supplied by the action. */
  timeoutMs: number;
  /** The secret-carrying transport.  Injected rather than constructed here so a
   *  test can drive the same job against a host that records what it was sent -
   *  and so "the secret went out on the secret channel" is a checkable claim
   *  rather than a reading of this function's source. */
  sendSecret?: SecretSender;
}

/** A preparation failure can precede creation of the native host. The
 * observer receives the same closed payload as a running worker. */
export async function observeScanStep<T>(observer: WorkerDiagnosticObserver | undefined,
  phase: 'main-scan-input' | 'main-grant' | 'main-bind-output', run: () => Promise<T>): Promise<T> {
  if (!observer) return run();
  const started = performance.now();
  function note(outcome: 'started' | 'passed' | 'failed', error?: unknown) {
    try {
      const code = mineruDiagnosticPayloadSchema.shape.code.safeParse(
        outcome === 'failed' ? (error as {code?: unknown} | null)?.code : null);
      observer?.('main', diagnosticPayload(phase, outcome, { code: code.success ? code.data : 'UNKNOWN_CODE',
        elapsedMs: Math.min(900000, Math.floor(performance.now() - started)) }));
    } catch { /* Observation cannot change the operation. */ }
  }
  note('started');
  try {
    const result = await run();
    note('passed');
    return result;
  } catch (error) {
    note('failed', error);
    throw error;
  }
}

/** Preparation and the worker share the existing one-shot module grant ceiling.
 *  Keep the supported worker maximum and reserve at least its original minute
 *  for preparation; this does not renew a grant consumed by earlier staging. */
export function caseEngineBudgets(workerTimeoutMs: number): {
  prepareTimeoutMs: number; moduleGrantTtlMs: number;
} {
  if (!Number.isInteger(workerTimeoutMs) || workerTimeoutMs < 1 || workerTimeoutMs > 840_000)
    throw new PathError('PATH_INVALID');
  const prepareTimeoutMs = Math.min(120_000, 900_000 - workerTimeoutMs);
  return { prepareTimeoutMs, moduleGrantTtlMs: workerTimeoutMs + prepareTimeoutMs };
}

/** The narrow slice of `NativeHostTransport` a secret needs: one call, a Buffer,
 *  and no return value.  `NativeHostTransport` satisfies it structurally. */
export interface SecretSender { sendSecret(secret: Buffer): void }

/** The name the seal's envelope travels under, inside the job's own output
 *  directory.  It is `sidecar_worker.ENVELOPE_PRODUCT_NAME`, spelled again here
 *  because the two processes cannot share a constant and Main has to know what to
 *  look for; `tests/product/case-controller-chain.test.mjs` asserts the two
 *  spellings agree, so the coupling is checked rather than assumed.
 *
 *  The engine may not write the case's artefacts - the container is Main's - so
 *  the envelope is left on the one surface the job's grant covers, and this
 *  constant names the one reading point WB-02 adds. */
export const ENVELOPE_PRODUCT_NAME = 'mapping.envelope.json';

// Each ciphertext byte is encoded as two hex digits. Allow up to 4 KiB for
// the fixed envelope fields, including identifiers and encoding overhead.
const MAX_ENVELOPE_BYTES = 2 * SENSITIVE_VAULT_MAX_PLAINTEXT_BYTES + 4096;

/** Read the product body the engine left for Main, or `null` when the action has
 *  none - for `scan.run` and `resolve.run` the answer *is* the product, and only
 *  the seal produces something that has to be wrapped.
 *
 *  Read through the broker and not with `node:fs`: the job's directory is a case
 *  path like any other, and "which file was opened" has to be answered by the
 *  thing that pins identities, not by a path string that could have been swapped
 *  underneath. */
async function readProductBody(broker: NativePathBroker, outputDirectory: string,
  outputIdentity: string, action: CaseEngineAction): Promise<Buffer | null> {
  if (action !== 'vault.seal') return null;
  const fence = { anchor: outputDirectory, anchorIdentity: outputIdentity };
  const path = join(outputDirectory, ENVELOPE_PRODUCT_NAME);
  const info = await broker.inspect(path, fence);
  if (info.directory || info.bytes === 0) throw new EngineRefusal('INVALID_RESPONSE');
  if (info.bytes > MAX_ENVELOPE_BYTES) throw new EngineRefusal('SENSITIVE_VAULT_LIMIT_EXCEEDED');
  const held = await broker.tryReadHeldFile(path, { ...fence, identity: info.identity, maxBytes: MAX_ENVELOPE_BYTES });
  if (!held.present) throw new EngineRefusal('INVALID_RESPONSE');
  try {
    if (held.data.length !== info.bytes) throw new EngineRefusal('INVALID_RESPONSE');
    return held.data;
  } finally { await broker.releaseHeld(held.file.leaseId); }
}

export interface CaseEngineResult {
  /** The worker's `result` object, unmodified.  Parsing it is the caller's job:
   *  a scan receipt and a vault receipt share a transport and nothing else. */
  raw: Record<string, unknown>;
  /** The non-secret readings the worker reported about its own run.  Carried so
   *  the caller can put them in the container's `resultPayload` without ever
   *  reaching back into `raw` for a field it did not expect. */
  receipt: Record<string, unknown>;
  /** The product body, when the action produced one off the wire.  The envelope
   *  travels this way rather than as a frame field because the answer's shape is
   *  the receipt's and only the receipt's (§4.7.4.4 的 (i)：无线回报仍 ＝
   *  `envelope_receipt` 的既有 16 字段). */
  product: Buffer | null;
  outputDirectory: string;
  outputIdentity: string;
}

/** Run one case job inside the sandbox and return the worker's answer.
 *
 *  The shape of the call is the sidecar service's, because the isolation it buys
 *  is the reason the case channel is allowed to touch files at all: a fresh
 *  AppContainer per job, an explicit path grant for the case root, and a
 *  whole-tree reclaim that has to confirm before the job counts as finished. */
async function runCaseJobOnce(deps: CaseEngineDeps, request: {
  action: CaseEngineAction;
  caseRoot: string;
  caseId: string;
  input: Record<string, unknown>;
  /** The material digest the engine's own param schema requires.  It is the
   *  frame's `sourceSha256`, and it has to describe something real: a value made
   *  up for the envelope would be a parameter the host validates and the worker
   *  then ignores, which is worse than not sending it. */
  sourceSha256: string;
  regionStage?: { payload: RegionStagePayload; sources: readonly RegionSourceFile[];
    textInspections?: readonly RegionTextInspection[];
    planDigest?: string; releaseId?: string; expectedContextDigest?: string };
  /** The passphrase, already collected natively (C3) and already validated for
   *  shape by the caller.  `null` for actions that need no secret. */
  secret: Buffer | null;
  signal?: AbortSignal;
  onProgress?: (stage: string, percent: number) => void;
}): Promise<CaseEngineResult> {
  const budgets = caseEngineBudgets(deps.timeoutMs);
  const broker = new NativePathBroker();
  const grants = new PathGrantService(deps.store);
  const jobId = randomUUID();
  const observer = request.action === 'scan.run' ? deps.onScanDiagnostic : undefined;
  // `owner` is a binding *identity*, and `bindingSchema` pins it to a uuid: it is
  // there to be compared for equality, not read.  An earlier version put
  // `case:<action>` here, which compiles and then fails at the first grant with
  // `PATH_INVALID` - the action name belongs in the binding's meaning, not in a
  // field whose only job is to be an unguessable id.  It is fresh per job so that
  // a lease from a dead job can never be renewed by a live one.
  const binding = { owner: randomUUID(), workspaceId: request.caseId, jobId };
  let grantId: string | undefined;
  let regionReference: RegionIndexReference | undefined;
  let outputDirectoryForCleanup: string | undefined;
  let outputIdentityForCleanup: string | undefined;
  try {
    // The grant is the module role: it covers the case's imported inputs and one
    // output directory, which is exactly the reach this job needs.  `issue`
    // creates that output directory as `<caseRoot>/02_解析中间产物/<jobId>`, so
    // the path is derived from the grant rather than chosen a second time.
    //
    // The input ids are the case's own materials, and `issue` refuses an empty
    // list: a module grant with no inputs is a grant to reach the whole case
    // root, which is the one thing this role exists to avoid.  They are read
    // from the same receipt the engine's documents came from, so "granted" and
    // "scanned" name the same set.  Only the ids are taken here - the grant
    // verifies each file's size and digest itself, and reading the text twice
    // would be a second reader of a file the first one already vouched for.
    // A seal is the only action that reads the passphrase record - it needs the
    // salt to reproduce the case key, and that file is where the salt lives.  scan
    // and resolve never open it, so they are not granted it: the reach a job has is
    // the reach its action needs, not the union of what any action might need.
    const extraReads = request.action === 'vault.seal'
      ? [join(request.caseRoot, ...SALT_FILE_RELATIVE.split('/'))] : [];
    const grant = await observeScanStep(observer, 'main-grant', async () => {
      const materialIds = (await importedInputs(deps.store, request.caseId)).map((record) => record.materialId);
      return await grants.grantModule(binding, materialIds, budgets.moduleGrantTtlMs, extraReads);
    });
    grantId = grant.id;
    const outputDirectory = join(request.caseRoot, '02_解析中间产物', jobId);
    const { frame, outputInfo } = await observeScanStep(observer, 'main-bind-output', async () => {
      const outputInfo = await broker.inspect(outputDirectory);
      const caseIdentity = await broker.inspect(request.caseRoot);
      outputDirectoryForCleanup = outputDirectory;
      outputIdentityForCleanup = outputInfo.identity;
      if (request.regionStage) {
        regionReference = await stageRegionInput(broker, outputDirectory, outputInfo.identity,
          request.regionStage.payload, request.regionStage.sources, request.regionStage.textInspections);
      }
      const frameInput = regionReference
        ? { ...regionReference, ...(request.regionStage?.planDigest
          ? { planDigest: request.regionStage.planDigest } : {}),
        ...(request.action === 'publish.safe-text'
          ? { releaseId: request.regionStage?.releaseId,
            expectedContextDigest: request.regionStage?.expectedContextDigest } : {}) }
        : request.input;

      const frame = sidecarRequestSchema.parse({
        protocolVersion: 1, type: 'request', requestId: randomUUID(), jobId, caseId: request.caseId,
        method: CASE_ENGINE_METHODS[request.action],
        // The action's own input travels as `params.input`, a nested record, not as
        // extra keys beside the routing ones: `caseInput` is a strict object, and a
        // spread here would put `policy` and `documents` where the frame only
        // expects to find the ids and paths it routes on.
        params: { inputPath: request.caseRoot, outputPath: outputDirectory,
          inputIdentity: caseIdentity.identity, outputDirectoryIdentity: outputInfo.identity,
          format: 'txt', sourceSha256: regionReference?.indexSha256 ?? request.sourceSha256,
          input: frameInput },
        timeoutMs: deps.timeoutMs,
      });
      const limitCode = sidecarRequestLimitCode(frame.method);
      if (limitCode) {
        try { assertSidecarRequestFrameSize(frame); }
        catch (error) {
          if (error instanceof Error && error.message === limitCode) throw new EngineRefusal(limitCode);
          throw error;
        }
      }

      // Fresh profiles have no engine recovery directory until their first job.
      await mkdir(deps.recoveryRoot, { recursive: true })
        .catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
      await broker.inspect(deps.recoveryRoot);
      return { frame, outputInfo };
    });
    const host = new NativeHostTransport(deps.installRoot);
    // The supervisor requires a signal; the caller's is optional because most
    // callers cancel through the session rather than through this function.  A
    // job either has a caller-provided signal or its own, never neither.
    const controller = new AbortController();
    const signal = request.signal ?? controller.signal;
    const resultPromise = superviseConversation(host, frame, {
      workingDirectory: outputDirectory, signal, onProgress: request.onProgress, onDiagnostic: observer,
      prepareTimeoutMs: budgets.prepareTimeoutMs,
      cleanupTimeoutMs: SHARED_ACL_CLEANUP_TIMEOUT_MS,
      onPrepared: async (sid) => { await grants.applyAcl(grant.id, binding, sid); },
      // The secret travels after the job exists and before the worker is asked
      // for anything, and it travels on the transport's own secret channel - not
      // as a frame field, which is what keeps it out of any transcript of the
      // conversation.  "The job exists" is the host's `started` event, not the
      // earlier `host.prepare` acknowledgement: the host refuses a secret that
      // arrives before the worker process is running - `DeliverSecret` opens
      // with `if(!Prepared||!Started||Exited||Failed)Fail("HOST_STATE")` - because
      // the queue the secret is written into is created alongside that process.
      // Sending it any earlier aborts the job before the worker's first frame,
      // and the abort reaches this layer as a transport failure far from its
      // cause, which is how it read until the timing was measured.
      onStarted: () => { if (request.secret) (deps.sendSecret ?? host).sendSecret(request.secret); },
      onExited: async () => { await grants.revoke(grant.id, binding); },
    });
    try {
      host.send({ protocolVersion: 1, type: 'host.prepare', jobId, installRoot: deps.installRoot, recoveryRoot: deps.recoveryRoot });
    } catch { host.terminate(); }
    const terminal = await resultPromise;
    if (terminal.type !== 'result') throw new EngineRefusal('INTERNAL_ERROR');
    const result = terminal.result as Record<string, unknown>;
    const receipt = result.receipt as Record<string, unknown> | undefined;
    if (!receipt || typeof receipt !== 'object') throw new EngineRefusal('INVALID_RESPONSE');
    // Read before the `finally` reclaims the grant: the body is the job's own
    // output, and a job whose tree has been reclaimed has nothing left to read.
    const product = await readProductBody(broker, outputDirectory, outputInfo.identity, request.action);
    return { raw: result, receipt, product,
      outputDirectory, outputIdentity: outputInfo.identity };
  } finally {
    let cleanupFailed = false;
    try { if (grantId) await grants.revoke(grantId, binding); }
    catch { cleanupFailed = true; }
    try {
      if (regionReference && outputDirectoryForCleanup && outputIdentityForCleanup)
        await removeRegionInput(broker, outputDirectoryForCleanup,
          outputIdentityForCleanup, regionReference);
    } catch { cleanupFailed = true; }
    try { await grants.close(); } catch { cleanupFailed = true; }
    await broker.close();
    // oxlint-disable-next-line no-unsafe-finally -- An unreclaimed grant must override any business result.
    if (cleanupFailed) throw new EngineRefusal('ISOLATION_REQUIRED');
  }
}

/** Run one case job inside the sandbox and return the worker's answer.
 *
 *  This is the boundary where the engine's own vocabulary is translated into the
 *  case channel's.  `superviseConversation` reports a worker's named refusal as a
 *  `SidecarError` carrying the worker's code, and it reports a transport failure
 *  as a `SidecarError` carrying one of its own; until this wrapper existed,
 *  nothing told the two apart and the caller's `catch` - which recognises only
 *  `CaseRefusal` and `WorkspaceError` - answered every one of them with
 *  `INTERNAL_ERROR`.  A lawyer who selected a category the engine has no rule for
 *  therefore read "内部错误" instead of "该脱敏类别尚未实现".
 *
 *  The translation is a *filter*, not a widening: `classifyEngineError` accepts a
 *  code only when it is shaped like the engine's naming convention and starts with
 *  `SENSITIVE_`.  The codes the three case ops can reach were measured against the
 *  channel's closed set, and none of them falls outside it - so this wrapper
 *  introduces no new public code and changes no approved meaning.  An unmatched
 *  transport failure keeps travelling unchanged and is still reported as
 *  `INTERNAL_ERROR`, which is what it is.
 *
 *  `ISOLATION_REQUIRED` is not weakened by the wrap: the `finally` above raises it
 *  in place of whatever else was in flight, and `classifyEngineError` returns
 *  `null` for it (it is an `EngineRefusal`, not a `SidecarError`), so the cleanup
 *  failure still reaches the caller ahead of the business error it replaced. */
export async function runCaseJob(deps: CaseEngineDeps, request: Parameters<typeof runCaseJobOnce>[1]): Promise<CaseEngineResult> {
  try {
    return await runCaseJobOnce(deps, request);
  } catch (error) {
    if (error instanceof RegionStageError) throw new EngineRefusal(error.code);
    throw classifyEngineError(error) ?? error;
  }
}

/** Read the case's imported materials as the engine's scan input.
 *
 *  The engine reads text, not paths, so Main has to hand it the documents.  The
 *  order is fixed by `materialId` so that two runs over the same case produce the
 *  same `inputDigest` - an unordered read would make a replay look like a
 *  different intent. */
export async function caseDocuments(store: WorkspaceStore, workspaceId: string,
  materialIds?: readonly string[],
  limitCode?: 'SENSITIVE_SCAN_LIMIT_EXCEEDED' | 'SENSITIVE_RESOLUTION_LIMIT_EXCEEDED'
): Promise<Array<{ documentId: string; text: string }>> {
  const records = await importedInputs(store, workspaceId);
  const wanted = materialIds ? new Set(materialIds) : null;
  const selected = records
    .filter((record) => !wanted || wanted.has(record.materialId))
    .sort((left, right) => (left.materialId < right.materialId ? -1 : left.materialId > right.materialId ? 1 : 0));
  const routes = new RouteRecordStore(store);
  if (limitCode && selected.length > SENSITIVE_MAX_CASE_DOCUMENTS) throw new EngineRefusal(limitCode);
  try {
    const documents: Array<{ documentId: string; text: string }> = [];
    let textBytes = 0;
    for (const record of selected) {
      const parsed = await routes.parsedTextSource(workspaceId, record.materialId);
      if (parsed) {
        const text = parsed.material.text;
        if (limitCode) {
          textBytes += Buffer.byteLength(text);
          if (textBytes > MAX_CASE_FRAME_BYTES ||
            (text.length > SENSITIVE_MAX_TEXT_CHARS && unicodeCodePointLength(text) > SENSITIVE_MAX_TEXT_CHARS))
            throw new EngineRefusal(limitCode);
        }
        documents.push({ documentId: record.materialId, text });
        continue;
      }
      throw new EngineRefusal('SENSITIVE_TEXT_INVALID');
    }
    return documents;
  } catch (error) {
    const classified = classifyEngineError(error);
    if (limitCode && classified?.code === 'SENSITIVE_SCAN_LIMIT_EXCEEDED') throw new EngineRefusal(limitCode);
    throw classified ?? error;
  }
}
