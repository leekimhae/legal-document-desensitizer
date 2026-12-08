import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PUBLISH_MAX_ENTRIES, PUBLISH_MAX_MANIFEST_BYTES } from '../../shared/publication-limits.ts';
import { importLimits } from '../../shared/import-contract.ts';
import { CASE_CONTAINER_MAX_BYTES } from '../../shared/case-storage-limits.ts';
import { isSupportedPlatform, isWindows, resolveMinimalChildEnv, resolveNativeBinaryFromModule } from '../platform.ts';

const ordinaryFrameBytes = 2 * 1024 * 1024;
const brokerFrameBytes = 12 * 1024 * 1024;
const ordinaryReadBytes = 32 * 1024 * 1024;
const chunkBytes = 1024 * 1024;
const boundedDataSchema = z.strictObject({ data: z.string().max(1398104).regex(/^[A-Za-z0-9+/]*={0,2}$/u) });
// Large source jobs can include reads from old and new copies on slow disks.
function sourceIoTimeout(bytes: number, passes = 1): number {
  if (bytes <= ordinaryReadBytes) return 15000;
  const boundedBytes = Math.min(bytes, 2 * importLimits.workspaceBytes);
  return 15000 + passes * Math.ceil(boundedBytes / (8 * 1024 * 1024)) * 1000;
}

export const pathCodes = ['PATH_INVALID','PATH_DENIED','PATH_LINK','PATH_CHANGED','PATH_COLLISION','PATH_LIMIT','PATH_BUSY','PATH_IO','PATH_PROTOCOL','PATH_EXPIRED','PATH_REVOKED','PATH_RECOVERY'] as const;
export class PathError extends Error { readonly code: typeof pathCodes[number]; constructor(code: typeof pathCodes[number]) { super(code); this.code = code; } }
export const nativeInfoSchema = z.strictObject({ identity: z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/), directory: z.boolean(), readonly: z.boolean(), bytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) });
export type NativeInfo = z.infer<typeof nativeInfoSchema>;
export interface PathCheck { identity?: string; anchor?: string; anchorIdentity?: string; maxBytes?: number }
const heldFileSchema = z.strictObject({ leaseId: z.uuid(), identity: nativeInfoSchema.shape.identity,
  bytes: z.number().int().min(0).max(CASE_CONTAINER_MAX_BYTES), sha256: z.string().regex(/^[a-f0-9]{64}$/) });
export type HeldFile = z.infer<typeof heldFileSchema>;
const heldStatsSchema=z.strictObject({leases:z.number().int().min(0).max(20480),handles:z.number().int().nonnegative(),
  privateBytes:z.number().int().nonnegative(),workingSet:z.number().int().nonnegative(),peakWorkingSet:z.number().int().nonnegative()});
export interface PublicationCopyCheck extends RootCheck {
  sourceAnchor: string; sourceAnchorIdentity: string;
  files: Array<{relative:string;path:string;identity:string;bytes:number;sha256:string}>;
  manifest: Buffer; activation: Buffer; activationPath: string; operationPath: string; leases: string[];
}
type RootCheck = Required<Pick<PathCheck, 'anchor' | 'anchorIdentity'>>;
type HeldReadCheck = RootCheck & { identity?: string; maxBytes?: number };
// WB-02.  Appending needs the two readings taken when the file was read, because
// identity binding answers "is this still the object I opened", never "did its
// content change while I was deciding" - an in-place append leaves the file index
// alone.  `expectedDigest` is the line-ending-normalised SHA-256 the Python and
// C# sides both define; `expectedBytes` is the raw length, which is what notices
// an editor that rewrote LF as CRLF.
export interface AppendCheck extends PathCheck { expectedBytes: number; expectedDigest: string }
const replySchema = z.discriminatedUnion('ok', [z.strictObject({ id: z.uuid(), ok: z.literal(true), result: z.unknown() }), z.strictObject({ id: z.uuid(), ok: z.literal(false), code: z.enum(pathCodes) })]);
function binaryPath(): string {
  return resolveNativeBinaryFromModule(import.meta.url, 'paths', 'PathBroker');
}
export class NativePathBroker {
  private child?: ChildProcessWithoutNullStreams;
  private readonly sourceLeaseBytes = new Map<string, number>();
  private pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: PathError) => void; timer: NodeJS.Timeout }>();
  private buffer = ''; private closed = false;
  private readonly inspectionSignal?: AbortSignal;
  // An abortable broker is reserved for read-only recovery path validation.
  constructor(inspectionSignal?: AbortSignal) { this.inspectionSignal = inspectionSignal; }
  private readonly abortInspection = () => {
    this.fail();
    const child = this.child;
    if (child) {
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
    }
  };
  private start(): void {
    this.inspectionSignal?.throwIfAborted();
    if (this.child) return;
    if (this.closed || !isSupportedPlatform()) throw new PathError('PATH_IO');
    const env = isWindows() ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : resolveMinimalChildEnv();
    const child = spawn(binaryPath(), [], { windowsHide: true, stdio: 'pipe', env }); this.child = child;
    child.stdout.setEncoding('utf8'); child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk; if (this.buffer.length > brokerFrameBytes) { this.fail(); return; }
      let end: number; while ((end = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0,end); this.buffer = this.buffer.slice(end + 1);
        try {
          const response = replySchema.parse(JSON.parse(line)); const pending = this.pending.get(response.id);
          if (!pending) throw Error('Unknown reply'); this.pending.delete(response.id); clearTimeout(pending.timer);
          if (response.ok) pending.resolve(response.result); else pending.reject(new PathError(response.code));
        } catch { this.fail(); return; }
      }
    });
    child.stderr.on('data', () => this.fail()); child.on('error', () => this.fail()); child.on('exit', () => this.fail());
    this.inspectionSignal?.addEventListener('abort', this.abortInspection, { once: true });
    child.once('close', () => this.inspectionSignal?.removeEventListener('abort', this.abortInspection));
  }
  private fail(): void {
    this.closed = true; this.child?.kill();
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(new PathError('PATH_IO')); } this.pending.clear();
  }
  private async request(op: string, path: string, options: Record<string, unknown> = {}, timeoutMs = 15000): Promise<unknown> {
    if (this.closed) throw new PathError('PATH_IO'); if (this.pending.size >= 32) throw new PathError('PATH_LIMIT'); this.start();
    const id = randomUUID(); const data = JSON.stringify({ id, op, path, ...options }) + '\n'; if (Buffer.byteLength(data) > (op === 'commit-publication-held' ? brokerFrameBytes : ordinaryFrameBytes)) throw new PathError('PATH_LIMIT');
    return new Promise((resolve, reject) => { const timer = setTimeout(() => this.fail(), timeoutMs); this.pending.set(id, { resolve, reject, timer }); this.child!.stdin.write(data, (error) => { if (error) this.fail(); }); });
  }
  async inspect(path: string, check: PathCheck = {}): Promise<NativeInfo> { return nativeInfoSchema.parse(await this.request('inspect', path, { ...check })); }
  async listNames(path:string,check:PathCheck):Promise<string[]> {
    return z.strictObject({names:z.array(z.string().min(1).max(255)).max(8192)})
      .parse(await this.request('list-names',path,{...check})).names;
  }
  async heldStats():Promise<{leases:number;handles:number;privateBytes:number;workingSet:number;peakWorkingSet:number}> {
    return heldStatsSchema
      .parse(await this.request('held-stats',''));
  }
  async read(path: string, check: PathCheck = {}): Promise<Buffer> {
    const result = z.strictObject({ data: z.string().max(1398104).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) }).parse(await this.request('read', path, { maxBytes: 1048576, ...check })); return Buffer.from(result.data,'base64');
  }
  async readChunk(path: string, offset: number, chunkBytes: number, check: PathCheck): Promise<Buffer> {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(chunkBytes)
        || chunkBytes < 1 || chunkBytes > 1048576) throw new PathError('PATH_LIMIT');
    const result = z.strictObject({ data: z.string().max(1398104).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) })
      .parse(await this.request('read-chunk', path, { ...check, offset, chunkBytes }));
    const bytes = Buffer.from(result.data, 'base64');
    if (bytes.length !== chunkBytes) throw new PathError('PATH_PROTOCOL');
    return bytes;
  }
  async readBounded(path: string, check: PathCheck & { maxBytes: number }): Promise<Buffer> {
    const info = await this.inspect(path, check);
    if (info.directory || info.bytes > check.maxBytes) throw new PathError('PATH_LIMIT');
    const binding = { ...check, identity: info.identity };
    if (info.bytes <= chunkBytes) {
      const bytes = await this.read(path, { ...binding, maxBytes: Math.min(check.maxBytes, chunkBytes) });
      if (bytes.length !== info.bytes) throw new PathError('PATH_CHANGED');
      return bytes;
    }
    const bytes = Buffer.alloc(info.bytes);
    for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
      const part = await this.readChunk(path, offset, Math.min(chunkBytes, bytes.length - offset), binding);
      part.copy(bytes, offset);
    }
    if (await this.hash(path, binding) !== createHash('sha256').update(bytes).digest('hex'))
      throw new PathError('PATH_CHANGED');
    return bytes;
  }
  async readPrefix(path: string, bytes: number, check: PathCheck = {}): Promise<Buffer> {
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > 1024) throw new PathError('PATH_LIMIT');
    const result = z.strictObject({ data: z.string().max(1368).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) }).parse(await this.request('read', path,
      { maxBytes: ordinaryReadBytes, ...check, prefixBytes: bytes }));
    const prefix = Buffer.from(result.data, 'base64');
    if (prefix.length !== bytes) throw new PathError('PATH_PROTOCOL');
    return prefix;
  }
  async hash(path: string, check: PathCheck = {}): Promise<string> {
    const maxBytes = check.maxBytes ?? ordinaryReadBytes;
    const timeout = /[\\/]ocr\.json$/u.test(path) ? undefined : sourceIoTimeout(maxBytes);
    return z.strictObject({ sha256: z.string().regex(/^[a-f0-9]{64}$/) })
      .parse(await this.request('hash', path, { ...check, maxBytes }, timeout)).sha256;
  }
  async writeNew(path: string, bytes: Buffer, check: PathCheck = {}): Promise<void> {
    if (bytes.length > 1048576) throw new PathError('PATH_LIMIT'); z.strictObject({ bytes: z.literal(bytes.length) }).parse(await this.request('write', path, { ...check, data: bytes.toString('base64') }));
  }
  /** Session-local protection, kept until release/close. These primitives do not elect a resource head. */
  async holdFile(path: string, check: RootCheck & { identity: string; expectedBytes: number; expectedSha256: string }): Promise<HeldFile> {
    return heldFileSchema.parse(await this.request('hold-file', path, { ...check }));
  }
  /** Migration originals may be larger; their bytes stay off the generation JSON pipe. */
  async holdSourceFile(path: string, check: RootCheck & { identity: string; expectedBytes: number; expectedSha256: string }): Promise<HeldFile> {
    if (!Number.isSafeInteger(check.expectedBytes) || check.expectedBytes < 0 || check.expectedBytes > importLimits.fileBytes)
      throw new PathError('PATH_LIMIT');
    const held = heldFileSchema.extend({ bytes: z.literal(check.expectedBytes) })
      .parse(await this.request('hold-source-file', path, { ...check }, sourceIoTimeout(check.expectedBytes)));
    this.sourceLeaseBytes.set(held.leaseId, held.bytes);
    return held;
  }
  async createHeldFile(path: string, bytes: Buffer, check: RootCheck & { maxBytes?: number }): Promise<HeldFile> {
    const { maxBytes = chunkBytes, ...root } = check;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > CASE_CONTAINER_MAX_BYTES || bytes.length > maxBytes)
      throw new PathError('PATH_LIMIT');
    if (bytes.length > chunkBytes) return this.createLargeHeldFile(path, bytes, root);
    return heldFileSchema.extend({ bytes: z.literal(bytes.length) })
      .parse(await this.request('create-held-file', path, { ...root, data: bytes.toString('base64') }));
  }
  private async createLargeHeldFile(path: string, bytes: Buffer, check: RootCheck): Promise<HeldFile> {
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const { leaseId } = z.strictObject({ leaseId: z.uuid() }).parse(await this.request('begin-held-upload', path,
      { ...check, expectedBytes: bytes.length, expectedSha256: sha256 }));
    try {
      for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
        const part = bytes.subarray(offset, offset + chunkBytes);
        z.strictObject({ bytes: z.literal(offset + part.length) }).parse(await this.request('write-held-upload', '',
          { leaseId, offset, data: part.toString('base64') }));
      }
      return heldFileSchema.extend({ bytes: z.literal(bytes.length), sha256: z.literal(sha256) })
        .parse(await this.request('finish-held-upload', '', { leaseId }, sourceIoTimeout(bytes.length, 3)));
    } catch (error) {
      try { await this.request('cancel-held-upload', '', { leaseId }); } catch { /* Preserve the original failure. */ }
      throw error;
    }
  }
  async tryReadHeldFile(path: string, check: HeldReadCheck): Promise<
    { present: false } | { present: true; file: HeldFile; data: Buffer }
  > {
    if (check.maxBytes !== undefined) {
      const opened = await this.tryOpenHeldFile(path, { ...check, maxBytes: check.maxBytes });
      if (!opened.present) return opened;
      const { file } = opened;
      try {
        return { present: true, file, data: await this.readHeldChunks(file) };
      } catch (error) {
        await this.releaseHeld(file.leaseId);
        throw error;
      }
    }
    const result = z.discriminatedUnion('present', [z.strictObject({ present: z.literal(false) }),
      heldFileSchema.extend({ present: z.literal(true), data: boundedDataSchema.shape.data })])
      .parse(await this.request('read-held-file', path, { ...check }));
    if (!result.present) return result;
    const { present, data, ...file } = result;
    const bytes = Buffer.from(data, 'base64');
    if (bytes.length !== file.bytes || bytes.toString('base64') !== data) throw new PathError('PATH_PROTOCOL');
    return { present, file, data: bytes };
  }
  async tryOpenHeldFile(path: string, check: HeldReadCheck & { maxBytes: number }): Promise<
    { present: false } | { present: true; file: HeldFile }
  > {
    if (!Number.isSafeInteger(check.maxBytes) || check.maxBytes < 1 || check.maxBytes > CASE_CONTAINER_MAX_BYTES)
      throw new PathError('PATH_LIMIT');
    const result = z.discriminatedUnion('present', [z.strictObject({ present: z.literal(false) }),
      heldFileSchema.extend({ present: z.literal(true), bytes: z.number().int().min(0).max(check.maxBytes) })])
      .parse(await this.request('open-held-file', path, { ...check }, sourceIoTimeout(check.maxBytes, 2)));
    if (!result.present) return result;
    const { present, ...file } = result;
    return { present, file };
  }
  async activateHeld(path: string, record: Buffer, check: RootCheck & { leases: string[] }): Promise<HeldFile> {
    if (record.length === 0 || record.length > 4096) throw new PathError('PATH_LIMIT');
    const sourceBytes = check.leases.reduce((sum, id) => sum + (this.sourceLeaseBytes.get(id) ?? 0), 0);
    return heldFileSchema.extend({ bytes: z.literal(record.length) })
      .parse(await this.request('activate-held', path, { ...check, data: record.toString('base64') }, sourceIoTimeout(sourceBytes)));
  }
  async releaseHeld(leaseId: string): Promise<void> {
    z.strictObject({ applied: z.literal(true) }).parse(await this.request('release-held', '', { leaseId }));
    this.sourceLeaseBytes.delete(leaseId);
  }
  async deleteHeld(leaseId:string):Promise<void>{
    z.strictObject({applied:z.literal(true)}).parse(await this.request('delete-held','',{leaseId}));
  }
  async holdOwnedFile(path:string,check:RootCheck&{identity:string;expectedBytes:number;expectedSha256:string}):Promise<HeldFile>{
    return heldFileSchema.parse(await this.request('hold-owned-file',path,{...check}));
  }
  private async readHeldChunks(file: HeldFile): Promise<Buffer> {
    const bytes = Buffer.alloc(file.bytes);
    const digest = createHash('sha256');
    for (let offset = 0; offset < file.bytes; offset += chunkBytes) {
      const count = Math.min(chunkBytes, file.bytes - offset);
      const { data } = boundedDataSchema.parse(await this.request('read-held-chunk', '',
        { leaseId: file.leaseId, offset, chunkBytes: count }));
      const part = Buffer.from(data, 'base64');
      if (part.length !== count || part.toString('base64') !== data) throw new PathError('PATH_PROTOCOL');
      part.copy(bytes, offset);
      digest.update(part);
    }
    if (digest.digest('hex') !== file.sha256) throw new PathError('PATH_CHANGED');
    return bytes;
  }
  async readHeldFile(leaseId:string, file?: HeldFile):Promise<Buffer>{
    if (file && file.leaseId !== leaseId) throw new PathError('PATH_CHANGED');
    if (file && file.bytes > chunkBytes) return this.readHeldChunks(file);
    const result=z.strictObject({data:z.string().max(1398104).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u)})
      .parse(await this.request('read-held-bytes','',{leaseId}));return Buffer.from(result.data,'base64');
  }
  async commitPublicationHeld(path: string, check: PublicationCopyCheck): Promise<{
    leases: string[]; materials: Array<HeldFile & {relative:string}>;
    manifest: HeldFile; activation: HeldFile; ownership: HeldFile;
    resources:z.infer<typeof heldStatsSchema>;
  }> {
    if(check.files.length<1||check.files.length>PUBLISH_MAX_ENTRIES||check.manifest.length>PUBLISH_MAX_MANIFEST_BYTES||
      check.activation.length<1||check.activation.length>4096)throw new PathError('PATH_LIMIT');
    const {manifest,activation,...options}=check;
    return z.strictObject({leases:z.array(z.uuid()).max(2 * PUBLISH_MAX_ENTRIES + 4),
      materials:z.array(heldFileSchema.extend({relative:z.string()})).max(PUBLISH_MAX_ENTRIES),
      manifest:heldFileSchema,activation:heldFileSchema,ownership:heldFileSchema,resources:heldStatsSchema}).parse(
        await this.request('commit-publication-held',path,{...options,
          manifestData:manifest.toString('base64'),activationData:activation.toString('base64')}, sourceIoTimeout(check.files.reduce((sum, file) => sum + file.bytes, 0), 8) + 120000));
  }
  /** Atomic publication through a pinned parent, after checking the previous target. */
  async atomicWrite(path: string, bytes: Buffer, check: Pick<PathCheck, 'anchor' | 'anchorIdentity'> & (
    { mode: 'create' } | { mode: 'replace'; identity: string; expectedBytes: number; expectedSha256: string }
  )): Promise<void> {
    if (bytes.length > 1048576) throw new PathError('PATH_LIMIT');
    const { mode, ...binding } = check;
    z.strictObject({ bytes: z.literal(bytes.length), identity: z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/) })
      .parse(await this.request('atomic-write', path, { ...binding, access: mode, data: bytes.toString('base64') }));
  }
  /** Copy a checked source into a new checked child without putting image bytes
   *  on the JSON pipe. The source handle rejects writers for the entire copy. */
  async copyNew(source: string, destination: string, check: PathCheck & {
    destinationAnchor: string; destinationAnchorIdentity: string;
    expectedSha256: string; maxBytes: number;
  }): Promise<{ bytes: number; sha256: string; identity: string }> {
    return z.strictObject({ bytes: z.number().int().positive().max(check.maxBytes),
      sha256: z.literal(check.expectedSha256), identity: z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/) })
      .parse(await this.request('copy-new', source, { ...check, destination }));
  }
  async copySourceNew(source: string, destination: string, check: RootCheck & {
    identity: string; destinationAnchor: string; destinationAnchorIdentity: string; expectedSha256: string; maxBytes?: number;
  }): Promise<{ bytes: number; sha256: string; identity: string }> {
    const maxBytes = check.maxBytes ?? importLimits.fileBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > importLimits.fileBytes) throw new PathError('PATH_LIMIT');
    return z.strictObject({ bytes: z.number().int().nonnegative().max(maxBytes),
      sha256: z.literal(check.expectedSha256), identity: nativeInfoSchema.shape.identity })
      .parse(await this.request('copy-source-new', source, { ...check, maxBytes, destination }, sourceIoTimeout(maxBytes, 3)));
  }
  /** Appends through the handle that was validated, after the two CAS readings
   *  agree.  Returns the identity so a caller can keep using it without a second
   *  inspect - and so the value it holds is one the broker observed. */
  async append(path: string, bytes: Buffer, check: AppendCheck): Promise<NativeInfo> {
    if (bytes.length > 1048576) throw new PathError('PATH_LIMIT');
    const result = z.strictObject({ bytes: z.literal(bytes.length),
      identity: z.string().regex(/^[0-9a-f]{8}:[0-9a-f]{16}$/) }).parse(await this.request('append', path,
      { ...check, data: bytes.toString('base64') }));
    return { identity: result.identity, directory: false, readonly: false, bytes: check.expectedBytes + bytes.length };
  }
  async mkdir(path: string, check: PathCheck = {}): Promise<NativeInfo> { return nativeInfoSchema.parse(await this.request('mkdir', path, { ...check })); }
  /** `anchor` is the third level: the directory itself (read attributes, traverse),
   *  and deliberately nothing under it. It is what a job is given on the case root
   *  so it can be opened and passed through without the whole tree becoming
   *  readable - which is what `read` would do, since `read` on a directory adds
   *  inheritable rules. */
  async acl(path: string, sid: string, access: 'read' | 'output' | 'anchor' | 'publish-parent' | 'publish-list' | 'publish-file' | 'publish-staging-remove', revoke: boolean, check: PathCheck): Promise<void> {
    z.strictObject({ applied: z.literal(true) }).parse(await this.request(revoke ? 'acl-revoke' : 'acl-grant', path, { ...check, sid, access }));
  }
  async lock(path: string, scope: 'workspace' | 'creation' | 'acl', release = false): Promise<void> {
    z.strictObject({ applied: z.literal(true) }).parse(await this.request(release ? 'unlock' : 'lock',path,{access:scope}));
  }
  async moveNew(path: string, destination: string, check: PathCheck | AppendCheck = {}): Promise<void> {
    z.strictObject({ applied: z.literal(true) }).parse(await this.request('move-new',path,{...check,destination}));
  }
  async remove(path: string, check: Required<Pick<PathCheck,'identity'|'anchor'|'anchorIdentity'>>, emptyOnly=false): Promise<void> {
    z.strictObject({ applied: z.literal(true) }).parse(await this.request(emptyOnly?'remove-empty':'remove',path,{...check}));
  }
  // Main's recovery validator must derive every target from the fixed workspace
  // layout and committed receipts before calling this with the ACL mutex held.
  async recoverAcl(path: string, sid: string, check: PathCheck): Promise<void> {
    z.strictObject({ applied: z.literal(true) }).parse(await this.request('acl-recover',path,{...check,sid}));
  }
  async checkAclAbsent(path:string,sid:string,check:PathCheck):Promise<void> {
    z.strictObject({applied:z.literal(true)}).parse(await this.request('acl-check',path,{...check,sid}));
  }
  async close(): Promise<void> {
    this.closed = true;
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode !== null || this.inspectionSignal?.aborted) return;
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        child.removeListener('exit', done);
        this.inspectionSignal?.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(() => child.kill(), 2000);
      timer.unref();
      child.once('exit', done);
      this.inspectionSignal?.addEventListener('abort', done, { once: true });
      child.stdin.end();
    });
  }
}

let shared: NativePathBroker | undefined; let users = 0; let idle: NodeJS.Timeout | undefined;
export async function withNativePaths<T>(operation: (broker: NativePathBroker) => Promise<T>): Promise<T> {
  if (idle) clearTimeout(idle); shared ??= new NativePathBroker(); const broker = shared; users++;
  try { return await operation(broker); }
  finally {
    users--;
    if (!users) idle = setTimeout(() => { shared = undefined; void broker.close(); }, 100);
  }
}
