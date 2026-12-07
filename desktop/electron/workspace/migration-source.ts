import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { migrationViewSchema, type MigrationView, migrationSignatureHistorySchema } from '../../shared/migration-contract.ts';
import { importReceiptSchema, importLimits, type ImportReceipt } from '../../shared/import-contract.ts';
import { sensitivePolicySchema, caseScanReceiptSchema, sensitiveResolutionReceiptSchema, sensitiveVaultReceiptSchema } from '../../shared/sensitive-contract.ts';
import { releaseManifestSchema, publishPointerSchema, releaseLedgerSchema, releaseJournalSchema, PUBLISH_ROOT_STRAYS } from '../../shared/atomic-release-contract.ts';
import { publicationLogPaths } from '../paths/publisher-paths.ts';
import { bytesDigest, canonicalJson, verifyContainer, type CommitContainer } from '../case/commit-container.ts';
import { CASE_ARTIFACTS } from '../case/commit-store.ts';
import { parseLedger, foldLedger } from '../case/idempotency-ledger.ts';
import { SALT_FILE_RELATIVE, classifySaltRecordText } from '../case/passphrase-record.ts';
import { REVIEW_SALT_RELATIVE, classifyReviewSaltText } from '../case/review-salt.ts';
import { NativePathBroker, type HeldFile } from '../paths/native-broker.ts';
import { DecisionJournalStore } from '../review/decision-journal-store.ts';
import { BatchJournalStore } from '../review/batch-journal-store.ts';
import { ManualJournalStore } from '../review/manual-journal-store.ts';
import { replayBatches } from '../review/batch-journal.ts';
import { regionRenderResultSchema } from '../../shared/region-render-contract.ts';
import { previewConfirmationSchema } from '../../shared/review-readiness-contract.ts';
import { safeMarkdownReportSchema } from '../../shared/safe-markdown-contract.ts';
import { signatureCalculationSchema } from '../release/release-sign-engine-session.ts';
import { validateLog } from '../release/release-audit-engine-session.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { WorkspaceStore, configurationManifestSchema, configurationPointerSchema } from './workspace-store.ts';
import { WorkspaceError } from './layout.ts';
import { exists } from './recovery-io.ts';
import { migrationEnvelopeSchema } from './migration-engine.ts';

function invalid(): never { throw new WorkspaceError('WORKSPACE_RECOVERY'); }
const json = (bytes: Buffer): unknown => strictJson(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
export interface MigrationSourceFile { relative: string; path: string; domain: 'case' | 'publication' | 'publication-control';
  identity: string; bytes: number; sha256: string; leaseId: string; original: boolean }
export interface LegacyMigrationSource {
  workspaceId: string; caseRoot: string; publishRoot: string; caseLabel: string; broker: NativePathBroker;
  files: readonly MigrationSourceFile[]; receipts: readonly ImportReceipt[];
  mapping: CommitContainer | null; policy: CommitContainer | null; oldSalt: Buffer | null;
  view: MigrationView; verify(): Promise<void>;
}
/** Only fixed metadata, verified originals and immutable history are selected.
 * Parsed/OCR intermediates, recovered plaintext and old active decisions are never imported as new state. */
export async function withLegacyMigrationSource<T>(store: WorkspaceStore, workspaceId: string,
  operation: (source: LegacyMigrationSource) => Promise<T>): Promise<T> {
  uuidSchema.parse(workspaceId);
  if (await store.storageFormat(workspaceId) !== 'legacy-v1') throw new WorkspaceError('WORKSPACE_VERSION');
  await store.assertLegacyQuiescent(workspaceId);
  const context = await store.importContext(workspaceId), binding = await store.publicationBinding(workspaceId);
  const broker = new NativePathBroker(), files: MigrationSourceFile[] = [], directories = new Map<string, {identity: string; names: string[]}>();
  try {
    await broker.lock(store.internalRoot, 'workspace');
    const roots = { case: { anchor: context.caseRoot, anchorIdentity: (await broker.inspect(context.caseRoot)).identity },
      publication: { anchor: context.publishRoot, anchorIdentity: binding.rootIdentity },
      'publication-control':{anchor:dirname(context.publishRoot),anchorIdentity:binding.parentIdentity} };
    await broker.inspect(context.publishRoot, { identity: binding.rootIdentity });
    await broker.inspect(dirname(context.publishRoot), { identity: binding.parentIdentity });
    const names = async (path: string, domain: MigrationSourceFile['domain']): Promise<string[]> => {
      if (!await exists(path)) return [];
      const info = await broker.inspect(path, roots[domain]); if (!info.directory) invalid();
      const entries = (await broker.listNames(path, { ...roots[domain], identity: info.identity })).sort();
      directories.set(path, { identity: info.identity, names: entries }); return entries;
    };
    const hold = async (relative: string, domain: MigrationSourceFile['domain'] = 'case', optional = false,
      original = false, expected?: { bytes: number; sha256: string }): Promise<Buffer | null> => {
      if (files.length >= 2048) throw new WorkspaceError('MIGRATION_LIMIT');
      const path = join(roots[domain].anchor, ...relative.split('/'));
      if (optional && !await exists(path)) return null;
      let file: HeldFile, data: Buffer | null;
      if (original || expected) {
        const info = await broker.inspect(path, roots[domain]); if (info.directory || !expected) invalid();
        file = await broker.holdSourceFile(path, { ...roots[domain], identity: info.identity,
          expectedBytes: expected.bytes, expectedSha256: expected.sha256 }); data = null;
      } else {
        const value = await broker.tryReadHeldFile(path, roots[domain]); if (!value.present) invalid();
        file = value.file; data = value.data;
      }
      files.push({ relative, path, domain, ...file, original }); return data;
    };
    const config = configurationPointerSchema.parse(json((await hold('00_任务配置/current.json'))!));
    if (config.workspaceId !== workspaceId) invalid();
    let manifest: z.infer<typeof configurationManifestSchema> | undefined;
    const versions = await names(join(context.caseRoot, '00_任务配置/versions'), 'case');
    if (!versions.length || versions.length > 4096) invalid();
    for (const name of versions) {
      if (!/^\d{8}\.json$/u.test(name)) invalid();
      const raw = (await hold(`00_任务配置/versions/${name}`))!, version = configurationManifestSchema.parse(json(raw));
      if (version.workspaceId !== workspaceId || `${String(version.revision).padStart(8, '0')}.json` !== name ||
        version.publishRoot !== context.publishRoot) invalid();
      if (version.revision === config.revision) { if (bytesDigest(raw) !== config.manifestSha256) invalid(); manifest = version; }
    }
    if (!manifest) invalid();
    await hold('00_任务配置/publication-root.json');
    const configNames = await names(join(context.caseRoot, '00_任务配置'), 'case');
    if (configNames.some(name => name.startsWith('.') || name.endsWith('.tmp'))) invalid();
    const auditNames = await names(join(context.caseRoot, '04_审计与恢复'), 'case');
    if (auditNames.some(name => name.startsWith('.') && name !== '.idempotency.jsonl')) invalid();
    const containers = new Map<string, CommitContainer>();
    for (const relative of new Set(Object.values(CASE_ARTIFACTS))) {
      const raw = await hold(relative, 'case', true); if (!raw) continue;
      const parsed = json(raw), verdict = verifyContainer(raw);
      if (!verdict.ok || canonicalJson(parsed) !== canonicalJson(verdict.container) ||
        CASE_ARTIFACTS[verdict.container.action as keyof typeof CASE_ARTIFACTS] !== relative) invalid();
      containers.set(relative, verdict.container);
    }
    const policy = containers.get(CASE_ARTIFACTS['policy.set']) ?? null;
    if (policy) sensitivePolicySchema.parse(policy.payload);
    const scan = containers.get(CASE_ARTIFACTS['scan.run']); if (scan) caseScanReceiptSchema.parse(scan.payload);
    const resolution = containers.get(CASE_ARTIFACTS['resolve.run']); if (resolution) sensitiveResolutionReceiptSchema.parse(resolution.payload);
    const region = containers.get(CASE_ARTIFACTS['region.render']); if(region)regionRenderResultSchema.parse(region.payload);
    const preview = containers.get(CASE_ARTIFACTS['review.confirm-preview']); if(preview)previewConfirmationSchema.parse(preview.payload);
    const mapping = containers.get(CASE_ARTIFACTS['vault.seal']) ?? null;
    const oldSalt = await hold(SALT_FILE_RELATIVE, 'case', true), reviewSalt = await hold(REVIEW_SALT_RELATIVE, 'case', true);
    if (oldSalt && classifySaltRecordText(oldSalt.toString('utf8')).kind !== 'ok') invalid();
    if (reviewSalt && !classifyReviewSaltText(reviewSalt.toString('utf8')).ok) invalid();
    if (mapping) {
      const envelope = migrationEnvelopeSchema.parse(mapping.payload), receipt = sensitiveVaultReceiptSchema.parse(mapping.resultPayload);
      if (!oldSalt || envelope.caseId !== workspaceId || receipt.caseId !== workspaceId ||
        receipt.envelopeSha256 !== bytesDigest(Buffer.from(canonicalJson(envelope)))) invalid();
    }
    const ledger = await hold('04_审计与恢复/.idempotency.jsonl', 'case', true);
    if (ledger) {
      const parsed = parseLedger(ledger.toString('utf8')); if (!parsed.ok || foldLedger(parsed.rows).pending.length ||
        parsed.rows.some(row => row.workspaceId !== workspaceId)) invalid();
      for (const container of containers.values()) {
        const row = parsed.rows.find(row => row.state === 'committed' && row.operationId === container.operationId);
        const file = files.find(file => file.relative === CASE_ARTIFACTS[container.action as keyof typeof CASE_ARTIFACTS]);
        if (!row || !file || row.action !== container.action || row.artifactDigest !== file.sha256 || row.artifactBytes !== file.bytes) invalid();
      }
    } else if (containers.size) invalid();
    for (const name of auditNames) if (/^(?:decision|batch|manual)(?:-|\.)(?!.*\.tmp)/u.test(name))
      await hold(`04_审计与恢复/${name}`);
    await hold('00_任务配置/decision-generation.json', 'case', true);
    const passive: Pick<WorkspaceStore, 'transaction'> = { transaction: async (id, body) => {
      if (id !== workspaceId) invalid(); return body(context);
    } };
    const decisions = await new DecisionJournalStore(passive).load(workspaceId), batches = await new BatchJournalStore(passive).load(workspaceId),
      manual = await new ManualJournalStore(passive).load(workspaceId);
    if(batches){if(!decisions)invalid();replayBatches(batches,decisions);}
    const audit = await hold('04_审计与恢复/audit-log.jsonl', 'case', true); if (audit) validateLog(audit, workspaceId);
    const receipts: ImportReceipt[] = [], materialIds = new Set<string>(); let totalBytes = 0;
    for (const name of await names(join(context.caseRoot, '00_任务配置/imports'), 'case')) {
      if (!uuidSchema.safeParse(name.slice(0, -5)).success || !name.endsWith('.json') || receipts.length >= importLimits.batches) invalid();
      const receipt = importReceiptSchema.parse(json((await hold(`00_任务配置/imports/${name}`))!));
      if (receipt.workspaceId !== workspaceId || `${receipt.batchId}.json` !== name) invalid();
      const originalNames = await names(join(context.caseRoot, '01_原始材料', receipt.batchId), 'case');
      if (originalNames.length !== receipt.files.length) invalid();
      for (const record of receipt.files) {
        if (materialIds.has(record.materialId) || record.sourceSha256 !== record.sha256) invalid();
        materialIds.add(record.materialId); totalBytes += record.bytes;
        if (materialIds.size > importLimits.workspaceFiles || totalBytes > importLimits.workspaceBytes) invalid();
        await hold(`01_原始材料/${receipt.batchId}/${record.materialId}${record.extension}`, 'case', false, true, record);
      }
      receipts.push(receipt);
    }
    receipts.sort((a, b) => a.sequence - b.sequence);
    if (receipts.some((receipt, index) => receipt.sequence !== index + 1)) invalid();
    const originalBatches = await names(join(context.caseRoot, '01_原始材料'), 'case');
    if (originalBatches.length !== receipts.filter(receipt => receipt.files.length).length ||
      originalBatches.some(name => !receipts.some(receipt => receipt.batchId === name && receipt.files.length))) invalid();
    const publicationNames = await names(context.publishRoot, 'publication');
    if (publicationNames.some(name => (PUBLISH_ROOT_STRAYS as readonly string[]).includes(name))) invalid();
    const pointerBytes = await hold('current.json', 'publication', true), pointer = pointerBytes ? publishPointerSchema.parse(json(pointerBytes)) : null;
    await hold('AGENTS.md', 'publication', true);
    const logs=await publicationLogPaths(context.publishRoot),parentNames=await names(logs.parent,'publication-control');
    if(parentNames.some(name=>name===basename(logs.journal)+'.next'||name===basename(logs.ledger)+'.next'||
      name.startsWith(`.CaseRedactor.publish-staging-${logs.rootKey}-`)))invalid();
    const publicationLedger = await hold(basename(logs.ledger), 'publication-control', true);
    const oldPublicationLedger=publicationLedger?releaseLedgerSchema.parse(json(publicationLedger)):null;
    const publicationJournal=await hold(basename(logs.journal),'publication-control',true);
    const oldPublicationJournal=publicationJournal?releaseJournalSchema.parse(json(publicationJournal)):null;
    if(oldPublicationJournal?.state==='staging')invalid();
    const published = new Map<string, { digest: string; manifest: z.infer<typeof releaseManifestSchema> }>();
    for (const releaseId of await names(join(context.publishRoot, 'versions'), 'publication')) {
      if (!uuidSchema.safeParse(releaseId).success || published.size >= 4096) invalid();
      const raw = (await hold(`versions/${releaseId}/manifest.json`, 'publication'))!, release = releaseManifestSchema.parse(json(raw));
      if (release.releaseId !== releaseId || release.contentDigest !== bytesDigest(Buffer.from(JSON.stringify(
        release.entries.map(entry => ({ byteSize: entry.byteSize, digest: entry.digest, path: entry.path })))))) invalid();
      for (const entry of release.entries) {
        await hold(`versions/${releaseId}/${entry.path}`, 'publication',false,false,{bytes:entry.byteSize,sha256:entry.digest});
      }
      published.set(releaseId, { digest: bytesDigest(raw), manifest: release });
    }
    if (pointer?.releaseId && published.get(pointer.releaseId)?.digest !== pointer.manifestSha256) invalid();
    if(oldPublicationJournal?.releaseId&&!published.has(oldPublicationJournal.releaseId))invalid();
    if(oldPublicationLedger)for(const row of oldPublicationLedger.entries)
      if(published.get(row.releaseId)?.digest!==row.manifestDigest||(row.previousReleaseId&&!published.has(row.previousReleaseId)))invalid();
    const signatures = await hold('04_审计与恢复/release-signatures.jsonl', 'case', true); let signatureCount = 0;
    const signatureHistory:Array<z.infer<typeof migrationSignatureHistorySchema>>=[],signedReleases=new Set<string>();
    if (signatures) {
      if (signatures.at(-1) !== 10) invalid();
      for (const line of signatures.toString('utf8').split('\n').slice(0, -1)) {
        const value = signatureCalculationSchema.parse({ line: `${line}\n`, record: json(Buffer.from(line)) }).record;
        const publication = published.get(value.releaseId);
        if (value.recordVersion !== 'release-signature-v1' || !publication || signedReleases.has(value.releaseId)||publication.digest !== value.manifestDigest ||
          publication.manifest.provenance.reportDigest !== value.reportDigest || value.materialRoot!==publication.manifest.contentDigest ||
          value.materialCount!==publication.manifest.entries.length) invalid();
        const reportFile=files.find(file=>file.domain==='publication'&&file.relative===`versions/${value.releaseId}/safety-report.json`);
        if(!reportFile)invalid();
        const report=safeMarkdownReportSchema.parse(json(await broker.readHeldFile(reportFile.leaseId)));
        const {reportDigest,...body}=report;
        if(reportDigest!==value.reportDigest||bytesDigest(Buffer.from(canonicalJson(body)))!==reportDigest||report.releaseId!==value.releaseId||
          !report.stats.converged||report.stats.refusedReferenceCount!==0||report.stats.documentCount!==value.reportDocumentCount)invalid();
        signedReleases.add(value.releaseId);signatureHistory.push(migrationSignatureHistorySchema.parse({sourceWorkspaceId:workspaceId,
          format:'release-signature-v1',releaseId:value.releaseId,reviewer:value.reviewer,signedAt:value.signedAt,
          manifestSha256:value.manifestDigest,recordDigest:value.recordDigest}));
        if(signatureHistory.length>50)signatureHistory.shift();
        signatureCount++; if (signatureCount > 4096) invalid();
      }
    }
    const verify = async () => {
      await store.assertLegacyQuiescent(workspaceId);
      for (const [path, before] of directories) {
        const now = (await broker.listNames(path, { identity: before.identity })).sort();
        if (JSON.stringify(now) !== JSON.stringify(before.names)) invalid();
      }
      for (const file of files) {
        const root = roots[file.domain];
        if ((await broker.inspect(file.path, { ...root, identity: file.identity })).bytes !== file.bytes ||
          await broker.hash(file.path, { ...root, identity: file.identity, maxBytes: Math.max(1, file.bytes) }) !== file.sha256) invalid();
      }
    };
    const sourceDigest = bytesDigest(Buffer.from(canonicalJson(files.map(({ relative, domain, bytes, sha256 }) =>
      ({ relative, domain, bytes, sha256 })).sort((a, b) => `${a.domain}/${a.relative}`.localeCompare(`${b.domain}/${b.relative}`)))));
    const view = migrationViewSchema.parse({ sourceWorkspaceId: workspaceId, sourceDigest, originals: materialIds.size,
      historyFiles: files.filter(file => !file.original).length, decisions: decisions?.records.length ?? 0,
      batches: batches?.records.length ?? 0, manualActs: manual?.records.length ?? 0, publications: published.size,
      signatures: signatureCount,signatureHistory,signatureHistoryTruncated:signatureCount>signatureHistory.length,
      hasEncryptedMapping: !!mapping, requiresNewReview: true,
      legacyState:{hasScan:!!scan,hasResolution:!!resolution,hasRegion:!!region,hasPreviewConfirmation:!!preview,
        policy:policy?sensitivePolicySchema.parse(policy.payload):null},
      legacyPublications:[...published].map(([releaseId,value])=>({releaseId,manifestSha256:value.digest,
        entryCount:value.manifest.entries.length,byteCount:value.manifest.entries.reduce((total,entry)=>total+entry.byteSize,0)})) });
    await verify();
    return await operation({ workspaceId, ...context, caseLabel: manifest.caseLabel, broker, files, receipts,
      mapping, policy, oldSalt, view, verify });
  } finally { await broker.close(); }
}
