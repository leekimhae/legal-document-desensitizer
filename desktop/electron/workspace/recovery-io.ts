import { lstat, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { NativePathBroker, PathError } from '../paths/native-broker.ts';
import { atomicWrite } from './atomic-file.ts';
import { WorkspaceError, readPlainFile } from './layout.ts';

export const digest = (bytes: string | Buffer): string => createHash('sha256').update(bytes).digest('hex');
export const encode = (value: unknown): string => JSON.stringify(value,null,2)+'\n';
export function recoveryFailed(): never { throw new WorkspaceError('WORKSPACE_RECOVERY'); }
export async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; } catch(error) { if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error; }
}
export async function writeRecord(path: string, payload: unknown, mode: 'create'|'replace' = 'create'): Promise<void> {
  await atomicWrite(path,encode({payload,sha256:digest(JSON.stringify(payload))}),mode);
}
export async function readRecord<T>(path: string, schema: z.ZodType<T>,
  readBytes: (path: string) => Promise<Buffer> = readPlainFile): Promise<T> {
  try {
    const value=z.strictObject({payload:z.unknown(),sha256:z.string().regex(/^[a-f0-9]{64}$/)}).parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readBytes(path))));
    if(digest(JSON.stringify(value.payload))!==value.sha256)recoveryFailed();
    return schema.parse(value.payload);
  } catch { recoveryFailed(); }
}
export async function removeOwned(broker: NativePathBroker, path: string, anchor: string, identity?: string, emptyOnly=true): Promise<void> {
  if(!await exists(path))return;
  const root=await broker.inspect(anchor), item=await broker.inspect(path,{anchor,anchorIdentity:root.identity,...(identity?{identity}:{})});
  await broker.remove(path,{anchor,anchorIdentity:root.identity,identity:item.identity},emptyOnly);
}
export async function cleanAtomicTemps(broker: NativePathBroker, target: string): Promise<void> {
  const directory=dirname(target);if(!await exists(directory))return;
  await broker.inspect(directory);
  const prefix='.'+basename(target)+'.';
  for(const name of await readdir(directory)) {
    if(name.startsWith(prefix) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.tmp$/.test(name.slice(prefix.length))) {
      const path=join(directory,name);if((await broker.inspect(path)).directory)recoveryFailed();
      await removeOwned(broker,path,directory);
    }
  }
}
export async function exclusively<T>(root: string, callback: (broker: NativePathBroker)=>Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  const broker=new NativePathBroker();
  try { await broker.lock(root,'workspace');signal?.throwIfAborted();return await callback(broker); }
  catch(error) { if(error instanceof PathError && error.code==='PATH_BUSY')throw new WorkspaceError('BUSY');throw error; }
  finally { await broker.close(); }
}
