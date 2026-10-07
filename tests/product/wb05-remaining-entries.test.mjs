import test from 'node:test';
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureReviewSalt, newReviewSaltRecord, readReviewSalt, reviewSaltText,
  REVIEW_SALT_RELATIVE, REVIEW_SALT_SECTION } from '../../desktop/electron/case/review-salt.ts';
import { NativePathBroker } from '../../desktop/electron/paths/native-broker.ts';

test('review salt refuses an external hardlink without adopting its valid content', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-review-salt-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, REVIEW_SALT_SECTION));
  const external = join(root, 'outside-salt.json');
  const bytes = Buffer.from(reviewSaltText(newReviewSaltRecord()));
  await writeFile(external, bytes);
  await link(external, join(root, ...REVIEW_SALT_RELATIVE.split('/')));
  assert.equal((await readReviewSalt(root)).kind, 'damaged');
  assert.equal((await ensureReviewSalt(root, { hasTrail: false })).kind, 'refused');
  assert.deepEqual(await readFile(external), bytes);
});

test('review salt refuses a regular-file identity swap after inspection', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-review-salt-'));
  const inspect = NativePathBroker.prototype.inspect;
  t.after(async () => { NativePathBroker.prototype.inspect = inspect; await rm(root, { recursive: true, force: true }); });
  await mkdir(join(root, REVIEW_SALT_SECTION));
  const path = join(root, ...REVIEW_SALT_RELATIVE.split('/'));
  await writeFile(path, reviewSaltText(newReviewSaltRecord()));
  let replaced = false;
  NativePathBroker.prototype.inspect = async function(candidate, ...args) {
    const result = await inspect.call(this, candidate, ...args);
    if (candidate === path && !replaced) {
      await rename(path, `${path}.retired`);
      await writeFile(path, reviewSaltText(newReviewSaltRecord()));
      replaced = true;
    }
    return result;
  };
  assert.equal((await readReviewSalt(root)).kind, 'damaged');
  assert.equal(replaced, true);
});

test('review salt creation refuses a junction inserted before native write without external temporaries', async t => {
  const root = await mkdtemp(join(tmpdir(), 'wb05-review-salt-'));
  const write = NativePathBroker.prototype.atomicWrite;
  t.after(async () => { NativePathBroker.prototype.atomicWrite = write; await rm(root, { recursive: true, force: true }); });
  const section = join(root, REVIEW_SALT_SECTION), outside = join(root, 'outside');
  await mkdir(section); await mkdir(outside);
  let replaced = false;
  NativePathBroker.prototype.atomicWrite = async function(path, ...args) {
    await rename(section, `${section}.retired`);
    await symlink(outside, section, 'junction');
    replaced = true;
    return write.call(this, path, ...args);
  };
  await assert.rejects(ensureReviewSalt(root, { hasTrail: false }), { code: 'PATH_LINK' });
  assert.equal(replaced, true);
  assert.deepEqual(await readdir(outside), []);
});
