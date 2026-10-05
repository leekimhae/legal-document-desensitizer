import { open, rename, unlink } from 'node:fs/promises';
import { withNativePaths } from '../paths/native-broker.ts';
import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

// Callers own path validation and serialization. Never truncate the live target.
export async function atomicWrite(target: string, contents: string, mode: 'create' | 'replace', checkpoint: (point:string)=>Promise<void> = async()=>{}): Promise<void> {
  const temporary = join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(contents, 'utf8');
    await handle.sync();
  } catch (error) {
    await handle.close();
    await unlink(temporary);
    throw error;
  }
  await handle.close();
  try {
    await checkpoint('flushed');
    if (mode === 'create') {
      // One name only, including after a crash: a hard-link promotion could leave
      // two names and make the committed file fail the no-hardlinks boundary.
      await withNativePaths((broker) => broker.moveNew(temporary,target));
    } else {
      for (let attempt = 0; ; attempt++) {
        try { await rename(temporary, target); break; } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '') || attempt >= 5) throw error;
          await delay(10 * (attempt + 1));
        }
      }
    }
    await checkpoint('promoted');
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error; });
  }
}
