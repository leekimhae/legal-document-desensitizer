import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, appendFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

/** Pure-controller broker substitute. Actual Native locks/CAS are separately
 * exercised by the official Main acceptance. Every read/write here is fenced. */
export async function releaseIntentFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wb04-intent-'));
  const cleanup = async () => {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.match(basename(root), /^wb04-intent-[A-Za-z0-9]+$/);
    await rm(root, { recursive: true, force: true });
  };
  if (t) t.after(cleanup);
  const caseRoot = join(root, 'case');
  const publishRoot = join(caseRoot, '06_Agent读取');
  await mkdir(join(caseRoot, '04_审计与恢复'), { recursive: true });
  await mkdir(join(publishRoot, 'versions'), { recursive: true });
  const sha = b => createHash('sha256').update(b).digest('hex');
  const checked = check => {
    assert.ok(check.anchor === caseRoot || check.anchor === publishRoot ||
      check.anchor === caseRoot + '/06_Agent读取' || check.anchor === caseRoot);
    assert.equal(check.anchorIdentity, '00000001:0000000000000001');
  };
  const broker = {
    async inspect(path, check) {
      if (check?.anchor) checked(check);
      const s = await stat(path);
      return { identity: '00000001:0000000000000001', directory: s.isDirectory(),
        readonly: false, bytes: s.size };
    },
    async read(path, check) { checked(check); const b = await readFile(path);
      assert.ok(b.length <= check.maxBytes); return b; },
    async writeNew(path, bytes, check) { checked(check); await writeFile(path, bytes, { flag: 'wx' }); },
    async append(path, bytes, check) {
      checked(check); const b = await readFile(path);
      assert.equal(check.expectedBytes, b.length);
      assert.equal(check.expectedDigest, sha(Buffer.from(b.toString('utf8').replace(/\r\n?/g, '\n'))));
      await appendFile(path, bytes);
    },
  };
  return { root, caseRoot, publishRoot, broker, sha,
    store: { importContext: async () => ({ caseRoot, publishRoot }) },
    cleanup,
  };
}
