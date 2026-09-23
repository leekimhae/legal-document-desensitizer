import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

test('native broker reads only a pinned header from a page larger than its full-read limit', {
  skip: process.platform !== 'win32',
}, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wb03-prefix-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'page.png');
  const image = Buffer.alloc(1_100_000);
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(image);
  image.writeUInt32BE(2400, 16);
  image.writeUInt32BE(2400, 20);
  image[24] = 8; image[25] = 2;
  await writeFile(path, image);
  const broker = new NativePathBroker();
  try {
    const info = await broker.inspect(path);
    const prefix = await broker.readPrefix(path, 26, { identity: info.identity });
    assert.deepEqual(prefix, image.subarray(0, 26));
    await assert.rejects(broker.readPrefix(path, 26, { identity: '00000000:0000000000000000' }),
      { code: 'PATH_CHANGED' });
  } finally { await broker.close(); }
});
