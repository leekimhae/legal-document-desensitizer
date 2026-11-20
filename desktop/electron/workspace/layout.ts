import { lstat, mkdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, parse, relative, resolve } from 'node:path';
import { NativePathBroker, withNativePaths } from '../paths/native-broker.ts';
import type { WorkspaceErrorCode } from '../../shared/workspace-contract.ts';

export const internalDirectories = Object.freeze([
  '00_任务配置', '01_原始材料', '02_解析中间产物', '03_实体与映射', '04_审计与恢复', '05_发布暂存',
]);
export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode;
  constructor(code: WorkspaceErrorCode) { super(code); this.code = code; }
}
export function invalid(): never { throw new WorkspaceError('WORKSPACE_INVALID'); }
export function assertDisjoint(a: string, b: string): void {
  const inside = (root: string, path: string) => { const rel = relative(root, path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)); };
  if (inside(a, b) || inside(b, a)) invalid();
}
export async function plainDirectory(path: string, create = false, signal?: AbortSignal, broker?: NativePathBroker): Promise<string> {
  signal?.throwIfAborted();
  if (!isAbsolute(path) || path.includes('\0') || path.split(/[\\/]/).some((part) => part === '..' || part === '.')) invalid();
  const absolute = resolve(path); const root = parse(absolute).root;
  // UNC/device namespaces are outside the initial local workspace implementation.
  if (process.platform === 'win32' && !/^[a-z]:\\$/i.test(root)) invalid();
  let current = root;
  for (const part of absolute.slice(root.length).split(/[\\/]/).filter(Boolean)) {
    signal?.throwIfAborted();
    if (process.platform === 'win32' && /[:. ]$|:/.test(part)) invalid();
    current = join(current, part);
    if (create) await mkdir(current, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) invalid();
  }
  const canonical = await realpath(absolute);
  // Check the requested path before using its canonical form, so resolving a
  // reparse target cannot erase the original path's security-relevant segments.
  const inspect = (broker: NativePathBroker) => broker.inspect(absolute);
  const info = broker ? await inspect(broker) : signal ? await inspectForRecovery() : await withNativePaths(inspect);
  if (!info.directory) invalid();
  return canonical;
  async function inspectForRecovery() {
    const broker = new NativePathBroker(signal);
    try { return await inspect(broker); }
    finally { await broker.close(); }
  }
}
export async function readPlainFile(path: string, broker?: NativePathBroker): Promise<Buffer> {
  const read = (native:NativePathBroker) => native.read(path, {maxBytes:256 * 1024});
  try { return broker ? await read(broker) : await withNativePaths(read); }
  catch { invalid(); }
}
