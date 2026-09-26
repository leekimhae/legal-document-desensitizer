import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { PathError } from './native-broker.ts';

/** Names are derived before the worker can create anything, so a crash before
 * its first reply still leaves an exact, recoverable ACL target set. The engine
 * checks rootKey independently before secure writes; a cross-language mismatch
 * is a refusal, never an invitation to scan arbitrary siblings. */
export interface PublisherPaths {
  rootKey: string; parent: string; journal: string; ledger: string;
  staging: string; version: string; journalNext: string; ledgerNext: string;
}
export async function publisherPaths(root: string, jobId: string, releaseId: string): Promise<PublisherPaths> {
  if (typeof root !== 'string' || !isAbsolute(root)
    || !uuidSchema.safeParse(jobId).success || !uuidSchema.safeParse(releaseId).success)
    throw new PathError('PATH_INVALID');
  const canonical = await realpath(root);
  const normalized = canonical.toLowerCase().replaceAll('\\', '/');
  const rootKey = createHash('sha256').update(normalized, 'utf8').digest('hex');
  const parent = dirname(root);
  const journal = join(parent, `.CaseRedactor.publish-state-${rootKey}.json`);
  const ledger = join(parent, `.CaseRedactor.release-ledger-${rootKey}.json`);
  return { rootKey, parent, journal, ledger,
    staging: join(parent, `.CaseRedactor.publish-staging-${rootKey}-${jobId.toLowerCase()}`),
    version: join(root, 'versions', releaseId.toLowerCase()),
    journalNext: `${journal}.next`, ledgerNext: `${ledger}.next` };
}
