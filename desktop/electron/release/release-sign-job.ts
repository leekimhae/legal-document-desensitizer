import { PUBLISH_MAX_FILE_BYTES } from '../../shared/publication-limits.ts';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { publishPointerSchema, releaseManifestSchema } from '../../shared/atomic-release-contract.ts';
import type { CaseController } from '../case/case-controller.ts';
import { appendArtifactLine, normalizedDigest, withCaseLock } from '../case/commit-store.ts';
import type { NativePathBroker } from '../paths/native-broker.ts';
import { SidecarError } from '../sidecar/supervisor.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import type { SafeTextPackageReference } from './safe-text-package.ts';
import { runSignatureCalculation } from './release-sign-engine-session.ts';
import { openSignIntent, SIGNATURE_ARTIFACT } from './release-sign-intent.ts';
import type { ReleaseSignInput } from './release-sign-controller.ts';
import {releaseBusinessContext} from './publication-context.ts';
import {runReleaseSignV2} from './release-sign-v2.ts';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
async function readBound(broker: NativePathBroker, root: string, relative: string) {
  const anchor = await broker.inspect(root);
  return await broker.readBounded(join(root, ...relative.split('/')),
    { anchor: root, anchorIdentity: anchor.identity, maxBytes: PUBLISH_MAX_FILE_BYTES });
}
async function publishedSnapshot(broker: NativePathBroker, publishRoot: string,
  expected?: ReleaseSignInput) {
  const pointerBytes = await readBound(broker, publishRoot, 'current.json');
  const pointer = publishPointerSchema.parse(JSON.parse(pointerBytes.toString('utf8')));
  if (pointer.releaseId === null || pointer.manifestSha256 === null)
    throw new SidecarError('SENSITIVE_SIGN_MANIFEST_INVALID');
  if (expected && (pointer.releaseId !== expected.releaseId || pointer.manifestSha256 !== expected.manifestSha256))
    throw new SidecarError('PATH_CHANGED');
  const directory = join(publishRoot, 'versions', pointer.releaseId);
  const bytes = await readBound(broker, directory, 'manifest.json');
  if (sha(bytes) !== pointer.manifestSha256) throw new SidecarError('SENSITIVE_SIGN_MANIFEST_INVALID');
  const manifest = releaseManifestSchema.safeParse(JSON.parse(bytes.toString('utf8')));
  if (!manifest.success || manifest.data.releaseId !== pointer.releaseId)
    throw new SidecarError('SENSITIVE_SIGN_MANIFEST_INVALID');
  if (expected && manifest.data.provenance.reportDigest !== expected.safetyReportDigest)
    throw new SidecarError('SENSITIVE_SIGN_REPORT_DRIFT');
  return { directory, bytes, manifest: manifest.data, pointerBytes, pointer };
}
export async function reportReading(broker: NativePathBroker, safeText: SafeTextPackageReference) {
  const reference = safeText.files.find(file => file.name === 'safety-report.json');
  if (!reference) throw new SidecarError('SENSITIVE_SIGN_REPORT_ABSENT');
  const raw = await broker.readBounded(join(safeText.packagePath, reference.name), {
    anchor: safeText.packagePath, anchorIdentity: safeText.packageIdentity,
    identity: reference.identity, maxBytes: PUBLISH_MAX_FILE_BYTES });
  if (raw.length !== reference.bytes || sha(raw) !== reference.sha256)
    throw new SidecarError('SENSITIVE_SIGN_REPORT_DRIFT');
  return JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
}
export interface ReleaseSignJobDeps {
  store: WorkspaceStore; installRoot: string; recoveryRoot: string;
  caseController: Pick<CaseController, 'withReleasePointerScope' | 'withReleasePlanSnapshot'>;
  calculationJob?: typeof runSignatureCalculation;
}

export async function runReleaseSignJob(deps: ReleaseSignJobDeps,
  input: ReleaseSignInput, outerSignal: AbortSignal) {
  return await deps.caseController.withReleasePointerScope(input.workspaceId, async scope => {
    const signal = AbortSignal.any([scope.signal, outerSignal]);
    if (signal.aborted) throw new SidecarError('CANCELLED');
    const context=await releaseBusinessContext(deps.store,input.workspaceId);
    if(context.storage)return runReleaseSignV2(deps,context.storage,input,scope,signal);
    const { caseRoot, publishRoot } = context;
    const intent = await openSignIntent(scope.broker, caseRoot, input);
    if (intent.replay !== null) return intent.replay;
    const published = await publishedSnapshot(scope.broker, publishRoot, input);
    return await deps.caseController.withReleasePlanSnapshot({ workspaceId: input.workspaceId,
      releaseId: input.releaseId }, async (snapshot, caseSignal) => {
      const combined = AbortSignal.any([signal, caseSignal]);
      if (combined.aborted) throw new SidecarError('CANCELLED');
      if (snapshot.safeText.reportDigest !== input.safetyReportDigest)
        throw new SidecarError('SENSITIVE_SIGN_REPORT_DRIFT');
      const report = await reportReading(scope.broker, snapshot.safeText);
      const materialReadings = [];
      for (const entry of published.manifest.entries) {
        if (combined.aborted) throw new SidecarError('CANCELLED');
        const raw = await readBound(scope.broker, published.directory, entry.path);
        materialReadings.push({ path: entry.path, byteSize: raw.length, digest: sha(raw) });
      }
      const prepared = await (deps.calculationJob ?? runSignatureCalculation)(deps, input.workspaceId, {
        manifestBase64: published.bytes.toString('base64'), manifestSha256: input.manifestSha256,
        report, materialReadings, recognitionVersion: snapshot.recognitionVersion,
        reviewer: input.reviewer, signedAt: new Date().toISOString(),
        correlationId: intent.operationId, ledgerBase64: intent.before?.toString('base64') ?? null,
      }, combined);
      if (snapshot.recognitionVersion && prepared.record.ruleSetVersion !== snapshot.recognitionVersion)
        throw new SidecarError('INVALID_RESPONSE');
      const after = await publishedSnapshot(scope.broker, publishRoot, input);
      if (!after.bytes.equals(published.bytes) || !after.pointerBytes.equals(published.pointerBytes))
        throw new SidecarError('PATH_CHANGED');
      for (const reading of materialReadings) {
        const raw = await readBound(scope.broker, published.directory, reading.path);
        if (raw.length !== reading.byteSize || sha(raw) !== reading.digest)
          throw new SidecarError('SENSITIVE_SIGN_MATERIAL_MISMATCH');
      }
      if (combined.aborted) throw new SidecarError('CANCELLED');
      await intent.begin(prepared, snapshot.finalContextDigest);
      if (combined.aborted) throw new SidecarError('CANCELLED');
      await appendArtifactLine(scope.broker, caseRoot, SIGNATURE_ARTIFACT, prepared.line,
        intent.before?.length ?? null, intent.before === null ? null : normalizedDigest(intent.before));
      return await intent.complete();
    }, undefined, scope);
  });
}

export async function readPublishedSigningBinding(store: WorkspaceStore, workspaceId: string,
  current: { releaseId: string; manifestSha256: string } | null) {
  if (current === null) return null;
  const { caseRoot, publishRoot } = await store.importContext(workspaceId);
  return await withCaseLock(caseRoot, async broker => {
    const snapshot = await publishedSnapshot(broker, publishRoot);
    if (snapshot.pointer.releaseId !== current.releaseId || snapshot.pointer.manifestSha256 !== current.manifestSha256)
      throw new SidecarError('PATH_CHANGED');
    const safetyReportDigest = snapshot.manifest.provenance.reportDigest;
    return safetyReportDigest === null ? null : { ...current, safetyReportDigest };
  });
}
