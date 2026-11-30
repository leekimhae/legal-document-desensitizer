import type { ImportedDocument } from '../../shared/import-contract.ts';
import type { RouteSummary } from '../../shared/routing-contract.ts';

export const RECOGNITION_CACHE_LIMIT = 16;
const RETRY_LIMIT = 1024;
type Entry = { documents: ImportedDocument[]; routes: RouteSummary[] };
// Keep related state under one workspace key: eviction/removal must purge both.
const entries = new Map<string, Entry & { retries: Map<string, string> }>();
export function clearRecognitionCache(workspaceId?: string): void {
  if (workspaceId === undefined) entries.clear(); else entries.delete(workspaceId);
}
export function cachedRecognition(workspaceId: string): Entry | undefined {
  return entries.get(workspaceId);
}
export function rememberRecognitionCache(workspaceId: string, entry: Entry): void {
  const retries = entries.get(workspaceId)?.retries ?? new Map<string, string>();
  entries.delete(workspaceId);
  entries.set(workspaceId, { ...entry, retries });
  if (entries.size > RECOGNITION_CACHE_LIMIT) entries.delete(entries.keys().next().value!);
}
export function rememberSingleRetry(workspaceId: string, materialId: string, batchId: string): void {
  const retries = entries.get(workspaceId)?.retries;
  if (!retries) return;
  retries.delete(materialId);
  retries.set(materialId, batchId);
  if (retries.size > RETRY_LIMIT) retries.delete(retries.keys().next().value!);
}
export function singleRetryBatch(workspaceId: string, materialId: string): string | undefined {
  return entries.get(workspaceId)?.retries.get(materialId);
}
