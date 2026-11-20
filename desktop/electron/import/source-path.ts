/* eslint-disable no-control-regex -- Intentionally reject control characters in untrusted local paths. */
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve, relative } from 'node:path';
import type { BigIntStats } from 'node:fs';
import type { ImportCode } from '../../shared/import-contract.ts';
import { withNativePaths, PathError, type NativePathBroker } from '../paths/native-broker.ts';

export class ImportError extends Error {
  readonly code: ImportCode;
  constructor(code: ImportCode) { super(code); this.code = code; }
}
export function refuse(code: ImportCode): never { throw new ImportError(code); }
export function importCode(error: unknown): ImportCode { return error instanceof ImportError ? error.code : 'IMPORT_IO'; }
export function displayName(path: string): string {
  return (path.split(/[\\/]/).filter(Boolean).at(-1) ?? '所选材料').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 255) || '所选材料';
}
export function validateLocalPath(path: string): void {
  if (typeof path !== 'string' || path.length > 1024 || !isAbsolute(path) || /[\x00-\x1f\x7f]/.test(path)) refuse('IMPORT_PATH');
  const root = parse(path).root;
  if (process.platform === 'win32' && !/^[a-z]:[\\/]$/i.test(root)) refuse('IMPORT_PATH');
  for (const part of path.slice(root.length).split(/[\\/]/)) {
    if (!part || part === '.' || part === '..' || /[<>:"|?*]|[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)) refuse('IMPORT_PATH');
  }
}
export async function inspectSource(path: string, broker?: NativePathBroker): Promise<BigIntStats> {
  validateLocalPath(path);
  const absolute = resolve(path); const root = parse(absolute).root; let current = root;
  const parts = absolute.slice(root.length).split(/[\\/]/);
  let stat: BigIntStats | undefined;
  for (const [index, part] of parts.entries()) {
    current = join(current, part); stat = await lstat(current, { bigint: true });
    if (stat.isSymbolicLink()) refuse('IMPORT_LINK');
    if (index < parts.length - 1 && !stat.isDirectory()) refuse('IMPORT_PATH');
  }
  if (!stat || (!stat.isFile() && !stat.isDirectory())) refuse('IMPORT_PATH');
  if (stat.isFile() && stat.nlink !== 1n) refuse('IMPORT_LINK');
  const canonical = await realpath(path);
  const equal = process.platform === 'win32' ? canonical.toLowerCase() === absolute.toLowerCase() : canonical === absolute;
  if (!equal) refuse('IMPORT_LINK');
  try {
    const info = broker ? await broker.inspect(path) : await withNativePaths(native => native.inspect(path));
    if (info.identity.split(':')[1] !== stat.ino.toString(16).padStart(16,'0')) refuse('IMPORT_CHANGED');
  } catch (error) {
    if (error instanceof PathError) refuse(error.code === 'PATH_LINK' ? 'IMPORT_LINK' : error.code === 'PATH_CHANGED' ? 'IMPORT_CHANGED' : 'IMPORT_IO');
    throw error;
  }
  return stat;
}
export function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && b.nlink === 1n;
}
export function within(root: string, path: string): boolean {
  const rel = relative(root, path); return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..\\') && !rel.startsWith('../'));
}
