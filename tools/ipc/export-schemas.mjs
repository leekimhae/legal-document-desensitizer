import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { statusRequestSchema, statusResponseSchema, cancelRequestSchema, cancelResponseSchema } from '../../desktop/shared/ipc-contract.ts';
import { sidecarMessageSchema } from '../../desktop/shared/sidecar-contract.ts';
import { workspaceRequestSchema, workspaceResponseSchema } from '../../desktop/shared/workspace-contract.ts';
import { projectRequestSchema, projectResponseSchema } from '../../desktop/shared/project-contract.ts';
import { configurationManifestSchema, configurationPointerSchema, unpublishedPointerSchema } from '../../desktop/electron/workspace/workspace-store.ts';
import { importReceiptSchema } from '../../desktop/shared/import-contract.ts';
import { caseRequestSchema, caseResponseSchema } from '../../desktop/shared/case-contract.ts';
import { releaseRequestSchema, releaseResponseSchema } from '../../desktop/shared/release-contract.ts';
import { artifactRestoreRequestSchema, artifactRestoreResponseSchema } from '../../desktop/shared/artifact-restore-contract.ts';

const output = new URL('../../contracts/ipc/', import.meta.url);
const schemas = {
  'renderer-request-v1': statusRequestSchema,
  'renderer-response-v1': statusResponseSchema,
  'renderer-cancel-v1': cancelRequestSchema,
  'renderer-cancel-response-v1': cancelResponseSchema,
  'sidecar-message-v1': sidecarMessageSchema,
  'workspace-request-v1': workspaceRequestSchema,
  'workspace-response-v1': workspaceResponseSchema,
  'project-request-v1': projectRequestSchema,
  'project-response-v1': projectResponseSchema,
  'workspace-manifest-v1': configurationManifestSchema,
  'workspace-pointer-v1': configurationPointerSchema,
  'unpublished-pointer-v1': unpublishedPointerSchema,
  'import-receipt-v1': importReceiptSchema,
  'case-request-v1': caseRequestSchema,
  'case-response-v1': caseResponseSchema,
  'release-request-v1': releaseRequestSchema,
  'release-response-v1': releaseResponseSchema,
  'artifact-restore-request-v1': artifactRestoreRequestSchema,
  'artifact-restore-response-v1': artifactRestoreResponseSchema,
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, schema] of Object.entries(schemas)) {
  const json = `${JSON.stringify(z.toJSONSchema(schema), null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Schema export is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
console.log(`IPC JSON Schemas ${check ? 'verified' : 'exported'}: ${Object.keys(schemas).length} (${fileURLToPath(output)})`);
