import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { mineruHandoffSchema, type MineruHandoff } from '../../shared/pdf-routing-contract.ts';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { strictJson } from '../ipc/strict-json.ts';
import { importedInputs } from '../import/import-store.ts';
import { NativePathBroker } from '../paths/native-broker.ts';
import type { WorkspaceStore } from '../workspace/workspace-store.ts';
import { SidecarError } from './supervisor.ts';

export function validateMineruHandoff(bytes: Buffer, expected: {workspaceId:string;materialId:string;jobId:string;sourceSha256:string}): MineruHandoff {
  try {
    const record = mineruHandoffSchema.parse(strictJson(new TextDecoder('utf-8', {fatal:true}).decode(bytes)));
    for (const key of ['workspaceId', 'materialId', 'jobId', 'sourceSha256'] as const) if (record[key] !== expected[key]) throw Error();
    if (record.quality.pages.length !== record.quality.pageCount || record.quality.pages.some((page,index) =>
      page.page !== index + 1 || page.badChars > page.chars) ||
      record.quality.totalChars !== record.quality.pages.reduce((sum,page) => sum + page.chars, 0)) throw Error();
    return record;
  } catch { throw new SidecarError('INVALID_RESPONSE'); }
}

// Durable internal inbox for the future pinned P04 consumer; no OCR success is implied.
// Only committed, source-bound requests survive enumeration after recovery.
export async function pendingMineruRequests(store: WorkspaceStore, workspaceId: string): Promise<MineruHandoff[]> {
  try {
    uuidSchema.parse(workspaceId);
    const inputs = await importedInputs(store, workspaceId);
    return await store.transaction(workspaceId, async ({caseRoot}) => {
      const broker = new NativePathBroker();
      try {
        const directory = join(caseRoot, '02_解析中间产物'); await broker.inspect(directory);
        const jobs = await readdir(directory); if (jobs.length > 1024) throw Error();
        const pending: MineruHandoff[] = [];
        for (const jobId of jobs.sort()) {
          if (!uuidSchema.safeParse(jobId).success) throw Error();
          const job = join(directory, jobId), info = await broker.inspect(job);
          if (!info.directory) throw Error();
          const names = await readdir(job);
          if (!names.includes('mineru-request.json')) continue;
          // A crash leaving a temporary file or competing Markdown never yields a ready request.
          if (names.length !== 1) throw Error();
          const bytes = await broker.read(join(job, 'mineru-request.json'), {anchor:job,anchorIdentity:info.identity});
          const record = mineruHandoffSchema.parse(strictJson(new TextDecoder('utf-8', {fatal:true}).decode(bytes)));
          const material = inputs.find((input) => input.materialId === record.materialId);
          if (!material || !material.path.endsWith('.pdf')) throw Error();
          pending.push(validateMineruHandoff(bytes, {workspaceId,jobId,materialId:material.materialId,sourceSha256:material.sha256}));
        }
        return pending;
      } finally { await broker.close(); }
    });
  } catch { throw new SidecarError('INVALID_RESPONSE'); }
}
