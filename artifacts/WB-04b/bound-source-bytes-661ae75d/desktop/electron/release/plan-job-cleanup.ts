import { basename, dirname, isAbsolute, join } from 'node:path';
import type { NativePathBroker } from '../paths/native-broker.ts';
import type { SafeTextPackageReference } from './safe-text-package.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export class ReleasePlanCleanupError extends Error {
  readonly code = 'ISOLATION_REQUIRED';
  constructor() { super('ISOLATION_REQUIRED'); }
}

/** A plan's safe text is a temporary derived product, never a case record.
 * The planner grant has already been revoked when this is called. Remove only
 * its exact internal job tree through the native identity-checked broker. */
export async function cleanupReleasePlanJob(
  broker: Pick<NativePathBroker, 'inspect' | 'remove'>, caseRoot: string,
  reference: Pick<SafeTextPackageReference, 'packagePath' | 'jobIdentity'>,
): Promise<void> {
  const job = dirname(reference.packagePath);
  const parent = join(caseRoot, '02_解析中间产物');
  if (!isAbsolute(caseRoot) || !isAbsolute(reference.packagePath) ||
      basename(reference.packagePath) !== 'publish-safe-text' ||
      dirname(job) !== parent || !UUID.test(basename(job)))
    throw new ReleasePlanCleanupError();
  try {
    const caseInfo = await broker.inspect(caseRoot);
    const jobInfo = await broker.inspect(job, {
      anchor: caseRoot, anchorIdentity: caseInfo.identity,
      identity: reference.jobIdentity,
    });
    if (!caseInfo.directory || !jobInfo.directory ||
        jobInfo.identity !== reference.jobIdentity)
      throw new ReleasePlanCleanupError();
    await broker.remove(job, { anchor: caseRoot,
      anchorIdentity: caseInfo.identity, identity: jobInfo.identity });
  } catch { throw new ReleasePlanCleanupError(); }
}

/** A case job can return successfully before its sealed package is accepted.
 * If verification then fails, reclaim the exact output tree while the caller
 * still holds the case lock. A cleanup failure takes precedence over the
 * original refusal because the derived files may remain on disk. */
export async function verifyReleasePlanJob<T>(
  broker: Pick<NativePathBroker, 'inspect' | 'remove'>, caseRoot: string,
  job: { outputDirectory: string; outputIdentity: string },
  verify: () => Promise<T>,
): Promise<T> {
  try { return await verify(); }
  catch (error) {
    await cleanupReleasePlanJob(broker, caseRoot, {
      packagePath: join(job.outputDirectory, 'publish-safe-text'),
      jobIdentity: job.outputIdentity,
    });
    throw error;
  }
}
