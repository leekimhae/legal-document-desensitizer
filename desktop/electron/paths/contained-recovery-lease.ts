import { join } from 'node:path';
import { z } from 'zod';
import { uuidSchema } from '../../shared/ipc-contract.ts';
import { SENSITIVE_RECOVERY_SECTION, SENSITIVE_RECOVERED_NAME } from '../../shared/sensitive-contract.ts';
import { exists } from '../workspace/recovery-io.ts';
import { NativePathBroker, PathError } from './native-broker.ts';
import { SANDBOX_IDENTITY_PATTERN } from '../platform.ts';

const identity = z.string().regex(/^[a-f0-9]{8}:[a-f0-9]{16}$/u);
const resource = z.strictObject({ path: z.string().min(1).max(1024), identity,
  anchor: z.string().min(1).max(1024), anchorIdentity: identity });
export const containedRecoveryLeaseSchema = z.strictObject({
  schemaVersion: z.literal(10), role: z.literal('contained-recovery'), grantId: uuidSchema,
  binding: z.strictObject({ owner: uuidSchema, workspaceId: uuidSchema, jobId: uuidSchema }),
  sid: z.string().regex(SANDBOX_IDENTITY_PATTERN), caseRootIdentity: identity,
  recoveryDirectoryIdentity: identity, stageIdentity: identity, auditIdentity: identity,
  previousTargetIdentity: identity.nullable(),
  targets: z.array(z.strictObject({ resource, access: z.enum(['anchor', 'publish-parent', 'publish-file']) })).min(2).max(5),
});
export type ContainedRecoveryLease = z.infer<typeof containedRecoveryLeaseSchema>;
export const recoveryArtifactNames = (caseRoot: string) => {
  const directory = join(caseRoot, SENSITIVE_RECOVERY_SECTION);
  return { directory, stage: join(directory, `.${SENSITIVE_RECOVERED_NAME}.staging`),
    target: join(directory, SENSITIVE_RECOVERED_NAME), audit: join(directory, 'audit-log.jsonl') };
};
const fail = (): never => { throw new PathError('PATH_RECOVERY'); };

/** Called only after the worker tree is gone, with the case ACL lock held.
 * Derive all file reaches independently of the mutable target-detail list. The
 * staged file retains its identity when renamed; no unrelated identity is adopted. */
export async function reclaimContainedRecoveryAcl(broker: NativePathBroker, caseRoot: string,
  raw: ContainedRecoveryLease): Promise<void> {
  const lease = containedRecoveryLeaseSchema.parse(raw), names = recoveryArtifactNames(caseRoot);
  const root = await broker.inspect(caseRoot, { identity: lease.caseRootIdentity });
  const directory = await broker.inspect(names.directory, { anchor: caseRoot,
    anchorIdentity: root.identity, identity: lease.recoveryDirectoryIdentity });
  if (!root.directory || !directory.directory) fail();
  const rootResource = { path: caseRoot, identity: root.identity, anchor: caseRoot, anchorIdentity: root.identity };
  const directoryResource = { path: names.directory, identity: directory.identity,
    anchor: names.directory, anchorIdentity: directory.identity };
  const fileResource = (path: string, fileIdentity: string) => ({ path, identity: fileIdentity,
    anchor: names.directory, anchorIdentity: directory.identity });
  const allowed = new Map([
    [caseRoot, { resource: rootResource, access: 'anchor' }],
    [names.directory, { resource: directoryResource, access: 'publish-parent' }],
    [names.stage, { resource: fileResource(names.stage, lease.stageIdentity), access: 'publish-file' }],
    [names.audit, { resource: fileResource(names.audit, lease.auditIdentity), access: 'publish-file' }],
    ...(lease.previousTargetIdentity ? [[names.target,
      { resource: fileResource(names.target, lease.previousTargetIdentity), access: 'publish-file' }] as const] : []),
  ]);
  const seen = new Set<string>();
  for (const target of lease.targets) {
    const expected = allowed.get(target.resource.path);
    if (!expected || seen.has(target.resource.path) || target.access !== expected.access ||
        Object.entries(expected.resource).some(([key, value]) => target.resource[key as keyof typeof target.resource] !== value)) fail();
    seen.add(target.resource.path);
  }
  if (!seen.has(caseRoot) || !seen.has(names.directory)) fail();
  const current = [];
  for (const [path, identities] of [
    [names.stage, [lease.stageIdentity]], [names.audit, [lease.auditIdentity]],
    [names.target, [lease.stageIdentity, lease.previousTargetIdentity]],
  ] as const) {
    if (!(await exists(path))) continue;
    const info = await broker.inspect(path, { anchor: names.directory, anchorIdentity: directory.identity });
    if (info.directory || !identities.includes(info.identity)) fail();
    current.push(fileResource(path, info.identity));
  }
  // Validate the entire plan before any mutation, then revoke files before anchors.
  for (const item of [...current, directoryResource, rootResource])
    await broker.recoverAcl(item.path, lease.sid, { ...item, identity: item.identity });
  for (const item of [...current, directoryResource, rootResource])
    await broker.checkAclAbsent(item.path, lease.sid, { ...item, identity: item.identity });
  const stage = current.find(item => item.path === names.stage);
  if (stage) await broker.remove(stage.path, stage);
}
