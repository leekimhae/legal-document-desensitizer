import { createHash, randomUUID } from 'node:crypto';
import { CASE_CONTAINER_MAX_BYTES, CASE_LEDGER_MAX_BYTES, CASE_LEDGER_MAX_LINE_BYTES } from '../../shared/case-storage-limits.ts';
import { basename, dirname, join } from 'node:path';
import { exists } from '../workspace/recovery-io.ts';
import { plainDirectory, WorkspaceError } from '../workspace/layout.ts';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import type { CaseErrorCode } from '../../shared/case-contract.ts';
import { bytesDigest, buildContainer, containerBytes, verifyContainer, type CommitContainer } from './commit-container.ts';
import {
  IDEMPOTENCY_MAX_ROWS, IDEMPOTENCY_NAME, IDEMPOTENCY_SCHEMA_VERSION, IDEMPOTENCY_SECTION, admit, adjudicate, buildRow,
  foldLedger, nextSeq, parseLedger, serializeRow, settleRow, type LedgerRow,
} from './idempotency-ledger.ts';
import { SENSITIVE_MAPPING_SECTION } from '../../shared/sensitive-contract.ts';
import { registeredCaseStorage, withRegisteredCaseStorage, caseLedgerPath,
  readCaseAppendLedgerBytes, releaseCaseAppendLedger } from './case-storage.ts';
import type { V2StorageContext } from '../workspace/v2-workspace.ts';

// §4.7.4.2 / §4.9.4.  Every write action's product is a *container*: the file the
// action owns is replaced whole (temp file + same-directory rename), while the
// bookkeeping line naming it is appended.  The two mechanisms are deliberately
// different because they answer different questions - "what is the state now"
// versus "what has been attempted" - and appending is the only one that survives
// a crash in the middle of the other.
//
// The three on-disk products, and nothing else:
//   policy.set  -> 00_任务配置/policy.commit.json         (replace)
//   scan.run    -> 04_审计与恢复/scan/receipt.commit.json   (replace)
//   resolve.run -> 04_审计与恢复/resolve/receipt.commit.json (replace)
// The policy container lives in the configuration section: the workspace layout's
// `internalDirectories` is the pinned table, and it has no policy section, so
// `WorkspaceStore.read()` would refuse one.  The design's §4.9.4 table names the
// same path as this constant - one path, spelled once here and once there, and
// `tests/product/case-engine-integration.test.mjs` asserts they agree.
/** The one mapping product, which is written through the same container machinery
 *  but whose payload is a ciphertext envelope rather than a receipt (§4.7.4.4). */
export const MAPPING_ARTIFACT = `${SENSITIVE_MAPPING_SECTION}/mapping.json`;

export const CASE_ARTIFACTS = Object.freeze({
  'policy.set': '00_任务配置/policy.commit.json',
  'scan.run': `${IDEMPOTENCY_SECTION}/scan/receipt.commit.json`,
  'resolve.run': `${IDEMPOTENCY_SECTION}/resolve/receipt.commit.json`,
  // `resolve.decide` writes the **same slot**, and that is the design rather than
  // an economy: §4.9.1 says a re-grouping changes the resolution receipt the case
  // is governed by, so there is one resolution and not one per action.  A reader
  // that wants "the resolution this case is under" reads the slot; the ledger and
  // its idempotency rows stay per action, so an in-flight decision can never be
  // mistaken for an in-flight run.  Two action names pointing at one path is
  // therefore the arrangement, and the container's own `action` still says which
  // of the two wrote the container that is there now.
  'resolve.decide': `${IDEMPOTENCY_SECTION}/resolve/receipt.commit.json`,
  // The mapping travels through the same commit machinery as the three receipts
  // and differs only in what its container wraps: a ciphertext envelope rather
  // than a receipt.  Leaving it out would mean a second write path for one
  // action, and the ledger's "is this container the one I wrote" comparison
  // would then have nothing to compare against.
  'vault.seal': MAPPING_ARTIFACT,
  'region.render': '05_发布暂存/regions/current.commit.json',
  'review.confirm-preview': '00_任务配置/preview-confirmation.commit.json',
});

export const ledgerPath = (caseRoot: string): string => join(caseRoot, IDEMPOTENCY_SECTION, IDEMPOTENCY_NAME);
// A root registered for activation-v2 cannot be served by the fixed-path v1
// protocol, even when its old product/ledger does not exist yet.
export const isV2Root=async(caseRoot:string):Promise<boolean>=>await exists(join(caseRoot,'storage-format.v2.json'))||
  await exists(join(dirname(caseRoot),`.v2-creation-${basename(caseRoot)}`));

/** The line-ending-normalised SHA-256 the ledger stores for an append product.
 *  Kept local to this module so that "what the digest is over" is written once. */
export const normalizedDigest = (bytes: Buffer): string =>
  createHash('sha256').update(bytes.toString('utf8').replace(/\r\n?/g, '\n'), 'utf8').digest('hex');

/** The readings a first run produces: everything the container and the ledger
 *  row need that cannot be known until the run is known to be a *first* one.
 *
 *  Two different reasons put a reading here rather than at the call site.
 *  `policy.set`'s report names the next revision, which is read off the product
 *  the write is admitted against (§4.7.4.4) - and that state does not exist
 *  until the admission has passed.  The other three carry the engine's own
 *  answer, and running the engine is first-run work: a replay must not scan or
 *  seal a second time, because the ledger already holds the answer it is about
 *  to hand back, and for `vault.seal` a second run means asking the lawyer for
 *  a passphrase that the first run already used. */
export interface CommitBody {
  inputDigest: string;
  stableDigest: string;
  resultPayload: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export interface CommitRequest {
  caseRoot: string;
  action: keyof typeof CASE_ARTIFACTS;
  workspaceId: string;
  token: string;
  requestId: string;
  requestDigest: string;
  /** First mapping setup may only create the absent legacy product. The final
   * native create remains exclusive if an external writer races the body. */
  requireAbsent?: true;
  /** Runs only when the ledger says this is a first run - the admission came
   *  back `proceed`, so the line about to be appended is this attempt's own
   *  `pending` line.  It is not called for a replay, a refusal, or an unsettled
   *  gate, and that is the whole point of the field: answering a replay is only
   *  possible if nothing in front of the answer needed a reading a replay cannot
   *  supply.
   *
   *  A *domain* precondition belongs in here, not at the call site.  `policy.set`
   *  compares `expectedPolicyDigest` with the policy on disk, and that comparison
   *  means something different depending on which arrival it guards: for a new
   *  intent it is "you are editing a policy you have not seen", but for a retry
   *  of an intent that already committed it is only "the policy moved" - which
   *  is true of every retry of a successful write, because the write is what
   *  moved it.  Evaluated before the admission, as it was, it refuses the very
   *  retry R1/R6 exist to answer. */
  body?: () => Promise<CommitBody>;
  /** The same four readings, given directly, for callers that already hold
   *  them.  The failure-injection tests drive the ledger this way: there the
   *  subject is the ledger, and how a reading was produced is not.  Exactly one
   *  of `body` and this group must be present. */
  inputDigest?: string;
  stableDigest?: string;
  resultPayload?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

/** The direct form, with a missing field named rather than allowed to reach the
 *  container as `undefined` - `buildContainer` would reject it, but as a schema
 *  failure whose message says nothing about which of the two request shapes the
 *  caller was trying to use. */
function directReadings(request: CommitRequest): CommitBody {
  const { inputDigest, stableDigest, resultPayload, payload } = request;
  if (inputDigest === undefined || stableDigest === undefined
    || resultPayload === undefined || payload === undefined)
    throw new Error('commit-store: a CommitRequest needs either `body` or all four readings');
  return { inputDigest, stableDigest, resultPayload, payload };
}

export type CommitOutcome =
  /** `replay` means the ledger already held this intent's result; nothing was written. */
  | { kind: 'committed'; payload: Record<string, unknown>; replay: boolean }
  | { kind: 'uncertain'; code: 'IDEMPOTENCY_INDETERMINATE'; operationId: string }
  | { kind: 'refused'; code: CaseErrorCode };

const refuse = (code: CaseErrorCode): CommitOutcome => ({ kind: 'refused', code });

/** The ledger's admission verdicts, as the codes the channel reports them with.
 *  Exported because `append-store.ts` runs the same gate for the `append-files`
 *  kind, and two tables mapping one verdict to one code is how the two kinds would
 *  come to answer the same condition differently. */
export const ADMISSION_CODES: Record<string, CaseErrorCode> = {
  limit: 'IDEMPOTENCY_LIMIT',
  'ledger-invalid': 'IDEMPOTENCY_LEDGER_INVALID',
  blocked: 'IDEMPOTENCY_INDETERMINATE',
  'token-reused': 'IDEMPOTENCY_TOKEN_REUSED',
  'in-flight': 'DUPLICATE_IN_FLIGHT',
};

// `Readonly` rather than the concrete class: this function reads through the
// broker and never mutates it, and `readCommitted` is called from positions that
// hold a read-only reference - `settleRow` inside a ledger fold, for one - where
// widening the parameter here would force those callers to claim a mutability
// they do not have.
/** The three readings a *single file* can give.  Narrower than
 *  `ArtifactObservation` on purpose: this reader can never produce a tree, and
 *  saying so is what keeps `verifyContainer` below from being handed a byte count
 *  where it expects bytes. */
type FileObservation = { kind: 'absent' } | { kind: 'unreadable'; reason: string } | { kind: 'bytes'; bytes: Buffer; identity: string };

async function readArtifact(broker: Readonly<NativePathBroker>, path: string, caseRoot: string,
  maxBytes = CASE_CONTAINER_MAX_BYTES): Promise<FileObservation> {
  // Existence is probed with the filesystem for the same reason
  // `workspace-store.ts` does it: the broker's failure vocabulary has no "missing"
  // code, so catching its `PATH_IO` here would read "unreadable" as "absent" and
  // let a broken file be silently replaced.  The *bytes that decide* still come
  // from the broker, with the anchor pinned, so a file swapped between the probe
  // and the read is refused rather than mistaken for something else.
  if (!(await exists(path))) return { kind: 'absent' };
  try {
    const root = await broker.inspect(caseRoot);
    const fence = { anchor: caseRoot, anchorIdentity: root.identity };
    const file = await broker.inspect(path, fence);
    const read = await broker.tryReadHeldFile(path, { ...fence, identity: file.identity, maxBytes });
    if (!read.present) return { kind: 'unreadable', reason: 'PATH_CHANGED' };
    try { return { kind: 'bytes', identity: read.file.identity, bytes: read.data }; }
    finally { await broker.releaseHeld(read.file.leaseId); }
  } catch (error) {
    return { kind: 'unreadable', reason: error instanceof PathError ? error.code : 'PATH_IO' };
  }
}

/** Reads the ledger, or reports why it cannot be read.  A missing ledger is a
 *  first write, not a damaged one; a half-written line is a crash and is named
 *  rather than skipped - skipping it would drop the record of an attempt. */
export async function readLedger(broker: NativePathBroker, caseRoot: string): Promise<
  { ok: true; rows: LedgerRow[]; byteLength: number } | { ok: false; code: CaseErrorCode; detail: string }> {
  let binding;try{binding=registeredCaseStorage(broker,caseRoot);}catch{return {ok:false,code:'IDEMPOTENCY_LEDGER_INVALID',detail:'FORMAT_UNSUPPORTED'};}
  if(!binding&&await isV2Root(caseRoot))return {ok:false,code:'IDEMPOTENCY_LEDGER_INVALID',detail:'FORMAT_UNSUPPORTED'};
  const path = caseLedgerPath(broker,caseRoot,ledgerPath(caseRoot));
  if(binding)try{await binding.store.inspectLedger();}catch{return {ok:false,code:'IDEMPOTENCY_LEDGER_INVALID',detail:'ACTIVATION_INVALID'};}
  if (!binding&&!(await exists(path))) return { ok: true, rows: [], byteLength: 0 };
  let bytes: Buffer;
  try {
    if(binding){
      const read=await readCaseAppendLedgerBytes(broker,caseRoot);
      if(read===null)return {ok:true,rows:[],byteLength:0};
      bytes=read;
    } else {
      const observed=await readArtifact(broker,path,caseRoot,CASE_LEDGER_MAX_BYTES);
      if(observed.kind==='absent')return {ok:true,rows:[],byteLength:0};
      if(observed.kind==='unreadable')return {ok:false,code:'IDEMPOTENCY_LEDGER_INVALID',detail:observed.reason};
      bytes=observed.bytes;
    }
  } catch (error) {
    return { ok: false, code: 'IDEMPOTENCY_LEDGER_INVALID', detail: error instanceof PathError ? error.code : 'PATH_IO' };
  }
  const parsed = parseLedger(bytes.toString('utf8'));
  return parsed.ok ? { ok: true, rows: parsed.rows, byteLength: bytes.length }
    : { ok: false, code: 'IDEMPOTENCY_LEDGER_INVALID', detail: parsed.reason };
}

export function ledgerWriteFits(byteLength: number, ...lines: string[]): boolean {
  const lengths=lines.map(line=>Buffer.byteLength(line));
  return lengths.every(length=>length<=CASE_LEDGER_MAX_LINE_BYTES)
    && lengths.reduce((total,length)=>total+length,byteLength)<=CASE_LEDGER_MAX_BYTES;
}

/** Append one ledger line, creating the file when it is the first.  Exported for
 *  the same reason `ADMISSION_CODES` is: the `append-files` commit writes ledger
 *  lines too, and it must write them the same way - one CAS-guarded append with
 *  the readings the broker itself just reported. */
const APPEND_CHUNK_BYTES = 1024 * 1024;

async function appendChunked(
  broker: NativePathBroker,
  path: string,
  bytes: Buffer,
  fence: { anchor: string; anchorIdentity: string },
  identity: string,
  initial: Buffer,
): Promise<void> {
  let current = initial;
  for (let offset = 0; offset < bytes.length; offset += APPEND_CHUNK_BYTES) {
    const part = bytes.subarray(offset, offset + APPEND_CHUNK_BYTES);
    await broker.append(path, part, {
      ...fence,
      identity,
      expectedBytes: current.length,
      expectedDigest: normalizedDigest(current),
    });
    current = Buffer.concat([current, part]);
  }
}

export async function appendLine(broker: NativePathBroker, caseRoot: string, line: string): Promise<void> {
  const binding=registeredCaseStorage(broker,caseRoot);
  if(!binding&&await isV2Root(caseRoot))throw new WorkspaceError('WORKSPACE_VERSION');
  const path = caseLedgerPath(broker,caseRoot,ledgerPath(caseRoot));
  const bytes = Buffer.from(line, 'utf8');
  if(!ledgerWriteFits(0,line))throw new PathError('PATH_LIMIT');
  if(binding)await releaseCaseAppendLedger(broker,caseRoot);
  const root = await broker.inspect(caseRoot,binding?{identity:binding.context.case.rootIdentity}:undefined);
  const fence = { anchor: caseRoot, anchorIdentity: root.identity };
  if (!(await exists(path))) {
    if(binding)throw new WorkspaceError('WORKSPACE_RECOVERY');
    // The first line creates the file; `append` deliberately cannot, so the two
    // paths stay separate and each one is atomic on its own.
    const first = bytes.subarray(0, APPEND_CHUNK_BYTES);
    await broker.writeNew(path, first, fence);
    if (bytes.length > first.length) {
      const created = await broker.inspect(path, fence);
      await appendChunked(broker, path, bytes.subarray(first.length), fence, created.identity, first);
    }
    if(binding&&!(await readCaseAppendLedgerBytes(broker,caseRoot))?.equals(bytes))throw new WorkspaceError('WORKSPACE_IO');
    return;
  }
  const before = await readArtifact(broker, path, caseRoot, CASE_LEDGER_MAX_BYTES);
  if (before.kind !== 'bytes') throw new WorkspaceError('WORKSPACE_IO');
  if(!ledgerWriteFits(before.bytes.length,line))throw new PathError('PATH_LIMIT');
  // CAS: `identity` answers "is this still the object I opened"; it cannot answer
  // "did the content change while I was deciding", because an in-place append
  // leaves the file index alone.  Both readings therefore travel with the write,
  // and the identity sent is one the broker itself just reported.
  await appendChunked(broker, path, bytes, fence, binding?.context.case.appendLedgerIdentity??before.identity, before.bytes);
  if(binding&&!(await readCaseAppendLedgerBytes(broker,caseRoot))?.equals(Buffer.concat([before.bytes,bytes])))throw new WorkspaceError('WORKSPACE_IO');
}

/** Fixed signing product; the caller holds the case lock and supplies the
 * pre-state judged by the engine. Re-reading must not silently refresh a stale
 * CAS expectation. Idempotency lines retain the existing appendLine writer. */
export async function appendArtifactLine(broker: NativePathBroker, caseRoot: string,
  relativeArtifact: string, line: string, expectedBytes: number | null,
  expectedDigest: string | null): Promise<void> {
  if (relativeArtifact !== '04_审计与恢复/release-signatures.jsonl')
    throw new PathError('PATH_DENIED');
  if (!line.endsWith('\n') || line.split('\n').length !== 2 ||
      Buffer.byteLength(line) > CASE_LEDGER_MAX_LINE_BYTES ||
      (expectedBytes === null) !== (expectedDigest === null))
    throw new PathError('PATH_INVALID');
  const path = join(caseRoot, ...relativeArtifact.split('/'));
  const root = await broker.inspect(caseRoot);
  const fence = { anchor: caseRoot, anchorIdentity: root.identity };
  const present = await exists(path);
  if (expectedBytes === null) {
    if (present) throw new PathError('PATH_CHANGED');
    await broker.writeNew(path, Buffer.from(line, 'utf8'), fence);
    return;
  }
  if (!present) throw new PathError('PATH_CHANGED');
  const info = await broker.inspect(path, fence);
  await broker.append(path, Buffer.from(line, 'utf8'), { ...fence,
    identity: info.identity, expectedBytes, expectedDigest: expectedDigest! });
}

/** The whole of §4.7.4.2 for a `replace` product, inside the case's single-writer
 *  critical section.  Order matters and is the design's: the `pending` line is
 *  written *before* the product changes, so a crash between the two leaves a line
 *  that reconciliation can resolve against what is on disk - the reverse order
 *  would leave a changed product nothing accounts for. */
export async function commitReplace(broker: NativePathBroker, request: CommitRequest): Promise<CommitOutcome> {
  let binding;try{binding=registeredCaseStorage(broker,request.caseRoot);}catch{return refuse('FORBIDDEN');}
  if(binding){
    if(binding.context.workspaceId!==request.workspaceId)return refuse('FORBIDDEN');
    try{await readCaseAppendLedgerBytes(broker,request.caseRoot,true);}catch{return refuse('IDEMPOTENCY_LEDGER_INVALID');}
    const append=await readLedger(broker,request.caseRoot);if(!append.ok)return refuse(append.code);
    if(append.rows.some(row=>row.token===request.token))return refuse('IDEMPOTENCY_TOKEN_REUSED');
    return binding.store.commit({...request,body:async()=>request.body?await request.body():directReadings(request)});
  }
  const relative = CASE_ARTIFACTS[request.action];
  const target = join(request.caseRoot, ...relative.split('/'));

  const ledger = await readLedger(broker, request.caseRoot);
  if (!ledger.ok) return refuse(ledger.code);
  let rows = ledger.rows;
  let ledgerBytes = ledger.byteLength;
  let fold = foldLedger(rows);

  let admission = admit(fold, { workspaceId: request.workspaceId, action: request.action, token: request.token, requestDigest: request.requestDigest });
  if (admission.kind === 'blocked' || admission.kind === 'in-flight') {
    // Neither `blocked` nor `in-flight` is final, and `admit` says so itself: it
    // "decides only what can be decided from the ledger alone", because the
    // reconciliation that releases a `pending` needs the product on disk.  Two
    // different arrivals reach this point and both are settled the same way:
    //   * `blocked` - a *different* token's unsettled `pending` holds the gate;
    //   * `in-flight` - the *same* token's own `pending` is still there.
    // The second one is the crash the design names in R5 (§4.7.4.2 中断点 ②③④):
    // ④ leaves a complete product and no `committed` line, which is exactly the
    // state that must be backfilled and answered with the first result; ②③ leave
    // the pre-state or nothing, which settles `abandoned` and lets the same token
    // re-send (§4.7.4.2: "**允许**：该 `pending` 自己的 `clientToken` 重发（对账路径）").
    // Refusing `in-flight` on sight instead would make a crash unrecoverable: the
    // client's only instrument is the token it already holds, so "retry" would
    // answer `DUPLICATE_IN_FLIGHT` forever and the row would never converge.
    // `DUPLICATE_IN_FLIGHT` therefore stays what R2/R4 name it as - the answer to
    // a request that arrives *while the first one is still running*, which is the
    // case that never reaches this branch because it holds the case lock.
    const released = await reconcile(broker, request.caseRoot, admission.row, fold);
    if (released) {
      rows = released.rows;
      ledgerBytes = released.byteLength;
      fold = foldLedger(rows);
      admission = admit(fold, { workspaceId: request.workspaceId, action: request.action, token: request.token, requestDigest: request.requestDigest });
    }
  }
  if (admission.kind !== 'proceed') {
    if (admission.kind === 'replay') {
      const verdict = adjudicate(admission.row, fold, await readArtifact(broker, target, request.caseRoot));
      if (verdict.divergent) return refuse('IDEMPOTENCY_DIVERGENCE');
      if (verdict.resultPayload === null) return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
      return { kind: 'committed', payload: verdict.resultPayload, replay: true };
    }
    return refuse(ADMISSION_CODES[admission.kind]);
  }
  if (rows.length > IDEMPOTENCY_MAX_ROWS - 2) return refuse('IDEMPOTENCY_LIMIT');

  // Resolved here rather than at the call site, because this is the first point
  // at which "this really is a first run" is known and the last point at which
  // nothing has been written.  Every earlier return answered from the ledger, so
  // a replay reaches none of the work below: not the engine, not the
  // precondition, not the `pending` line.  A body that refuses - `policy.set`'s
  // stale digest, for one - therefore leaves the ledger exactly as it found it,
  // which is why the refusal can be re-sent against the same token.
  const readings = request.body ? await request.body() : directReadings(request);

  const before = await readArtifact(broker, target, request.caseRoot);
  if (request.requireAbsent && before.kind !== 'absent') return refuse('SENSITIVE_VAULT_INPUT_INVALID');
  if (before.kind === 'unreadable') return refuse('IDEMPOTENCY_LEDGER_INVALID');
  const preStateDigest = before.kind === 'bytes' ? bytesDigest(before.bytes) : null;
  const preStateBytes = before.kind === 'bytes' ? before.bytes.length : null;

  const operationId = randomUUID();
  const container: CommitContainer = buildContainer({
    action: request.action, operationId, requestDigest: request.requestDigest, inputDigest: readings.inputDigest,
    preStateDigest, resultPayload: readings.resultPayload, stableDigest: readings.stableDigest, payload: readings.payload,
  });
  // The bytes are assembled once.  What the `pending` line promises and what the
  // rename publishes are the same Buffer, which is what makes V3 checkable.
  const intended = containerBytes(container);
  // Legacy replacements use the original atomic single-write broker operation.
  if(intended.length>CASE_LEDGER_MAX_LINE_BYTES)return refuse('IDEMPOTENCY_LIMIT');

  const pending=buildRow({
    schemaVersion: IDEMPOTENCY_SCHEMA_VERSION,
    seq: nextSeq(rows), token: request.token, workspaceId: request.workspaceId, action: request.action,
    operationId, requestDigest: request.requestDigest, inputDigest: readings.inputDigest, preStateDigest,
    preStateBytes, commitKind: 'replace', intendedWriteBytes: intended.length,
    intendedWriteDigest: bytesDigest(intended), acceptedResult: {}, state: 'pending',
    artifactBytes: null, artifactDigest: null, resultPayload: {}, stableDigest: null,
    requestId: request.requestId, startedAt: new Date().toISOString(), settledAt: null,
  });
  const projected=settleRow(pending,'committed',pending.seq+1,{kind:'bytes',bytes:intended});
  const line=serializeRow(pending);
  if(!ledgerWriteFits(ledgerBytes,line,serializeRow(projected)))return refuse('IDEMPOTENCY_LIMIT');
  await appendLine(broker, request.caseRoot, line);

  // §4.9.4 puts the two receipts in `<04_审计与恢复>/scan/` and `/resolve/`, one
  // level below a pinned section - and the layout only creates the six sections,
  // so nothing ever made this directory (`policy.set`'s container sits directly
  // in `00_任务配置` and so never met the gap).  Without it the atomic write below
  // dies in its own temp file: `atomicWrite` writes `.<name>.<uuid>.tmp` in the
  // target's directory, and an ENOENT there arrives as an anonymous `Error`, which
  // the controller can only report as `INTERNAL_ERROR` - a missing directory
  // masquerading as an engine fault.
  //
  // Creating it here rather than inside `atomicWrite` keeps "make this path" off
  // that helper's other five callers, whose directories belong to the layout and
  // where creating one would paper over a damaged tree.  The path is not invented
  // here either: it is `dirname` of a member of the pinned `CASE_ARTIFACTS` table.
  // `plainDirectory(..., true)` validates creation. The broker independently
  // checks and pins this directory again before any temporary bytes are written.
  await plainDirectory(dirname(target), true);

  // Revalidate and pin the entire write inside the broker. A previous directory
  // inspection cannot protect a subsequent Node temporary open or rename.
  const root = await broker.inspect(request.caseRoot);
  const fence = { anchor: request.caseRoot, anchorIdentity: root.identity };
  await broker.atomicWrite(target, intended, before.kind === 'bytes'
    ? { ...fence, mode: 'replace', identity: before.identity, expectedBytes: before.bytes.length,
      expectedSha256: createHash('sha256').update(before.bytes).digest('hex') }
    : { ...fence, mode: 'create' });

  const written = await readArtifact(broker, target, request.caseRoot);
  if (written.kind !== 'bytes') return refuse('IDEMPOTENCY_RESULT_UNAVAILABLE');
  const current = await readLedger(broker, request.caseRoot);
  if (!current.ok || !current.rows.length) return refuse('IDEMPOTENCY_LEDGER_INVALID');
  await appendLine(broker, request.caseRoot, serializeRow(settleRow(current.rows[current.rows.length - 1],
    'committed', nextSeq(current.rows), { kind: 'bytes', bytes: written.bytes })));

  return { kind: 'committed', payload: readings.resultPayload, replay: false };
}

/** Reconciliation for one unsettled row: read what is on disk, decide whether the
 *  attempt was applied, and write back the terminal line it is missing.  Returns
 *  the new row list when the gate opened, or `null` when it stays closed. */
async function reconcile(broker: NativePathBroker, caseRoot: string, row: LedgerRow,
  fold: ReturnType<typeof foldLedger>): Promise<{ rows: LedgerRow[]; byteLength: number } | null> {
  const relative = CASE_ARTIFACTS[row.action as keyof typeof CASE_ARTIFACTS];
  if (!relative) return null;
  const target = join(caseRoot, ...relative.split('/'));
  const artifact = await readArtifact(broker, target, caseRoot);
  const verdict = adjudicate(row, fold, artifact);
  if (verdict.settle === null) return null;
  // The refusal names it, so it has to hold: a row may only be backfilled as
  // `committed` when the product really is *this* operation's.  `adjudicate` can
  // settle a row that wrote nothing at all - its `preStateDigest` is null and the
  // product position is empty, so "nothing here" is indistinguishable from "the
  // first write never happened" - while a later intent has since put its own
  // container in that same position.  Backfilling then would record this
  // operation as applied and stamp it with somebody else's bytes, and the next
  // arrival of its token would take R1 and be handed a result it never produced.
  // The reading that separates the two is the product's own `operationId`.
  if (verdict.settle === 'committed'
    && (artifact.kind !== 'bytes' || verdict.usability.state !== 'usable'
      || verdict.usability.container.operationId !== row.operationId)) return null;  const parsed = await readLedger(broker, caseRoot);
  if (!parsed.ok) return null;
  await appendLine(broker, caseRoot, serializeRow(settleRow(row, verdict.settle, nextSeq(parsed.rows),
    await readArtifact(broker, target, caseRoot))));
  const next = await readLedger(broker, caseRoot);
  return next.ok ? { rows: next.rows, byteLength: next.byteLength } : null;
}

/** Reads a committed product back.  `verifyContainer` runs first and on its own,
 *  because a container that does not hold together may not be unwrapped - not
 *  even to report its `resultPayload`. */
export async function readCommitted(broker: Readonly<NativePathBroker>, caseRoot: string,
  action: keyof typeof CASE_ARTIFACTS): Promise<{ kind: 'ok'; container: CommitContainer } | { kind: 'none' } | { kind: 'refused'; code: CaseErrorCode }> {
  try{const binding=registeredCaseStorage(broker,caseRoot);if(binding){
    const container=await binding.store.readForScope(action);return container?{kind:'ok',container}:{kind:'none'};
  }}catch{return {kind:'refused',code:'IDEMPOTENCY_LEDGER_INVALID'};}
  if(await isV2Root(caseRoot))return {kind:'refused',code:'IDEMPOTENCY_LEDGER_INVALID'};
  const relative = CASE_ARTIFACTS[action];
  const target = join(caseRoot, ...relative.split('/'));
  const artifact = await readArtifact(broker, target, caseRoot);
  if (artifact.kind === 'absent') return { kind: 'none' };
  if (artifact.kind === 'unreadable') return { kind: 'refused', code: 'IDEMPOTENCY_RESULT_UNAVAILABLE' };
  const verdict = verifyContainer(artifact.bytes);
  if (!verdict.ok) return { kind: 'refused', code: 'IDEMPOTENCY_LEDGER_INVALID' };
  return { kind: 'ok', container: verdict.container };
}

/** The case-granularity single writer (§5.4.1's first line of defence).  The
 *  second line is the CAS inside `appendLine`; neither substitutes for the other,
 *  and this lock is explicitly not a security boundary - a non-cooperating
 *  process can ignore it entirely. */
export async function withCaseLock<T>(caseRoot: string, operation: (broker: NativePathBroker) => Promise<T>,storageContext?:V2StorageContext): Promise<T> {
  if(storageContext){if(storageContext.caseRoot!==caseRoot)throw new WorkspaceError('WORKSPACE_INVALID');return withRegisteredCaseStorage(storageContext,operation);}
  const broker = new NativePathBroker();
  try {
    try { await broker.lock(caseRoot, 'workspace'); }
    catch (error) { if (error instanceof PathError && error.code === 'PATH_BUSY') throw new WorkspaceError('BUSY'); throw error; }
    return await operation(broker);
  } finally { await broker.close(); }
}
