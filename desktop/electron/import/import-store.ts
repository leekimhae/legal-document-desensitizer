import { lstat, mkdir, opendir, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { importLimits, importReceiptSchema, importViewSchema, importedDocumentSchema, type ImportReceipt, type ImportView } from '../../shared/import-contract.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { plainDirectory, readPlainFile, WorkspaceError } from '../workspace/layout.ts';
import { atomicWrite } from '../workspace/atomic-file.ts';
import { collectSources } from './collect-sources.ts';
import { copySource, verifyStoredFile } from './source-copy.ts';
import { displayName, importCode, refuse } from './source-path.ts';

async function optionalDirectory(path: string, create: boolean): Promise<boolean> {
  if (create) await mkdir(path, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
  try { const stat = await lstat(path); if (!stat.isDirectory() || stat.isSymbolicLink()) refuse('IMPORT_COLLISION'); await plainDirectory(path); return true; }
  catch (error) { if (!create && (error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}
async function readReceipts(store: WorkspaceStore, id: string, alive: () => boolean, selected?:ReadonlySet<string>): Promise<{ context: { caseRoot: string; publishRoot: string }; receipts: ImportReceipt[] }> {
  const context = await store.businessContext(id); const directoryPath = join(context.caseRoot, '00_任务配置/imports');
  const receipts: ImportReceipt[] = []; let totalBytes = 0; let totalFiles = 0; const ids = new Set<string>();
  if (!await optionalDirectory(directoryPath, false)) return { context, receipts };
  const directory = await opendir(directoryPath);
  for await (const entry of directory) {
    if (!alive()) refuse('IMPORT_CANCELLED');
    if (!entry.isFile() || !entry.name.endsWith('.json') || !uuidSchema.safeParse(entry.name.slice(0, -5)).success || receipts.length >= importLimits.batches) refuse('IMPORT_INTEGRITY');
    let receipt: ImportReceipt;
    try { receipt = importReceiptSchema.parse(JSON.parse((await readPlainFile(join(directoryPath, entry.name))).toString('utf8'))); } catch { refuse('IMPORT_INTEGRITY'); }
    if (receipt.workspaceId !== id || receipt.batchId + '.json' !== entry.name) refuse('IMPORT_INTEGRITY');
    for (const record of receipt.files) {
      if (ids.has(record.materialId) || record.sourceSha256 !== record.sha256) refuse('IMPORT_INTEGRITY'); ids.add(record.materialId);
      totalFiles++; totalBytes += record.bytes;
      if (totalFiles > importLimits.workspaceFiles || totalBytes > importLimits.workspaceBytes) refuse('IMPORT_INTEGRITY');
      if(!selected||selected.has(record.materialId))await verifyStoredFile(join(context.caseRoot, '01_原始材料', receipt.batchId, `${record.materialId}${record.extension}`), record.bytes, record.sha256, alive);
    }
    receipts.push(receipt);
  }
  receipts.sort((a, b) => a.sequence - b.sequence);
  if (receipts.some((receipt, index) => receipt.sequence !== index + 1)) refuse('IMPORT_INTEGRITY');
  return { context, receipts };
}
function view(receipts: ImportReceipt[]): ImportView {
  const last = receipts.at(-1);
  const documents = receipts.flatMap((batch) => batch.files.map((record) => importedDocumentSchema.parse({
    materialId: record.materialId, name: record.name, bytes: record.bytes, sha256: record.sha256, extension: record.extension, importedAt: record.importedAt,
  })));
  return importViewSchema.parse({ documents, lastBatch: last ? { batchId: last.batchId, importedAt: last.importedAt, accepted: last.files.length, rejected: last.rejected } : null });
}
export async function listImports(store: WorkspaceStore, id: string, alive: () => boolean = () => true): Promise<ImportView> {
  return store.transaction(id,async()=>{
  const context = await store.businessContext(id); await assertImportUnlocked(context.caseRoot);
  return view((await readReceipts(store, id, alive)).receipts);
  });
}
// Main-only lookup: a module can receive only immutable, committed imported copies.
export async function importedInputs(store: WorkspaceStore, id: string, selected?:ReadonlySet<string>, signal?:AbortSignal): Promise<Array<{ materialId: string; path: string; sha256: string; bytes: number }>> {
  return store.transaction(id,async()=>{
  const context = await store.businessContext(id); await assertImportUnlocked(context.caseRoot);
    if(selected&&(!selected.size||[...selected].some(value=>!uuidSchema.safeParse(value).success)))refuse('IMPORT_INTEGRITY');
    const { receipts } = await readReceipts(store, id, () => !signal?.aborted,selected);
    return receipts.flatMap((receipt) => receipt.files.filter(record=>!selected||selected.has(record.materialId)).map((record) => ({ materialId: record.materialId,
      path: join(context.caseRoot, '01_原始材料', receipt.batchId, `${record.materialId}${record.extension}`), sha256: record.sha256, bytes: record.bytes })));
  }, signal);
}
async function acquireImportLock(caseRoot: string): Promise<string> {
  const lock = join(caseRoot, '00_任务配置/.import-lock');
  try { await mkdir(lock); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new WorkspaceError('BUSY'); throw error; }
  return lock;
}
async function assertImportUnlocked(caseRoot:string):Promise<void> {
  try{await lstat(join(caseRoot,'00_任务配置/.import-lock'));throw new WorkspaceError('BUSY');}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
}
export async function importSelected(store: WorkspaceStore, id: string, selections: string[], alive: () => boolean = () => true): Promise<ImportView> {
  return store.transaction(id,async()=>{
  const context = await store.businessContext(id); const config = join(context.caseRoot, '00_任务配置');
  await assertImportUnlocked(context.caseRoot);
  const batchId = randomUUID(); const destination = join(context.caseRoot, '01_原始材料', batchId);
  for(const path of [destination,join(config,'imports',batchId+'.json')]) {
    if(await lstat(path).then(()=>true,(error:NodeJS.ErrnoException)=>{if(error.code==='ENOENT')return false;throw error;}))refuse('IMPORT_COLLISION');
  }
  await store.beginImport(id,batchId);
  const lock = await acquireImportLock(context.caseRoot);
  let committed=false;
  try {
    const previous = await readReceipts(store, id, alive);
    if (previous.receipts.length >= importLimits.batches) refuse('IMPORT_LIMIT');
    const collected = await collectSources(selections, [store.internalRoot, context.publishRoot], alive);
    const current = view(previous.receipts);
    await optionalDirectory(join(config, 'imports'), true);
    try { await mkdir(destination, { mode: 0o700 }); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') refuse('IMPORT_COLLISION'); throw error; }
    await store.checkpoint('import:mkdir');
    await store.bindImportDirectory(id,batchId);
    const importedAt = new Date().toISOString();
    const receipt: ImportReceipt = { schemaVersion: 1, workspaceId: id, batchId, sequence: previous.receipts.length + 1, importedAt, appVersion: store.appVersion, files: [], rejected: collected.rejected };
    let workspaceBytes = current.documents.reduce((sum, doc) => sum + doc.bytes, 0); let batchBytes = 0;
    for (const candidate of collected.files) {
      if (!alive()) refuse('IMPORT_CANCELLED');
      try {
        if (receipt.files.length >= importLimits.batchFiles ||
            current.documents.length + receipt.files.length >= importLimits.workspaceFiles) refuse('IMPORT_LIMIT');
        const record = await copySource(candidate, destination, importedAt, alive,
          Math.min(importLimits.workspaceBytes - workspaceBytes, importLimits.batchBytes - batchBytes),store.checkpoint);
        batchBytes += record.bytes; workspaceBytes += record.bytes; receipt.files.push(record);
      } catch (error) {
        if (importCode(error) === 'IMPORT_CANCELLED') throw error;
        if (receipt.rejected.length >= importLimits.batchFiles) refuse('IMPORT_LIMIT');
        receipt.rejected.push({ name: displayName(candidate.path), code: importCode(error) });
      }
      await store.checkpoint('import:copy');
    }
    const bytes = JSON.stringify(importReceiptSchema.parse(receipt), null, 2) + '\n';
    if (Buffer.byteLength(bytes) > 256 * 1024) refuse('IMPORT_LIMIT');
    if (!alive()) refuse('IMPORT_CANCELLED');
    await store.businessContext(id); await plainDirectory(destination); await plainDirectory(join(config, 'imports'));
    await atomicWrite(join(config, 'imports', `${batchId}.json`), bytes, 'create',point=>store.checkpoint('import:receipt:'+point));
    await store.checkpoint('import:receipt');
    committed=true;
    // A receipt is the commit point. No result can advertise uncommitted copies.
    return view([...previous.receipts, receipt]);
  } finally { await rmdir(lock);if(committed)await store.finishImport(id); }
  });
}
