import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInstalledCase, verifyPublishedScanImage } from '../../tools/macos/verify-macos-dmg-ci.mjs';

async function temporaryDirectory(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), '合成扫描 发布-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('发布的扫描页必须与渲染回执、清单和磁盘字节三者相符', async t => {
  const root = await temporaryDirectory(t);
  const body = Buffer.from('safe page bytes');
  const sha256 = createHash('sha256').update(body).digest('hex');
  const page = { sha256, bytes: body.length };
  const entry = { path: 'assets/' + sha256 + '.png', digest: sha256, byteSize: body.length };
  await mkdir(join(root, 'assets'));
  const file = join(root, entry.path);
  await writeFile(file, body);
  assert.equal(await verifyPublishedScanImage(root, [entry], page), file);
  for (const entries of [[], [entry, entry], [{ ...entry, digest: '0'.repeat(64) }],
    [{ ...entry, byteSize: body.length - 1 }]]) {
    await assert.rejects(verifyPublishedScanImage(root, entries, page), { code: 'SAFE_IMAGE_MISMATCH' });
  }
  await writeFile(file, Buffer.alloc(body.length, 0));
  await assert.rejects(verifyPublishedScanImage(root, [entry], page), { code: 'SAFE_IMAGE_MISMATCH' });
});

test('macOS 安装包从真实合成扫描、区域渲染到发布，再回读文书、图像及 POSIX 权限', {
  skip: (process.platform !== 'darwin' || !process.env.MACOS_TEST_INSTALL_ROOT) &&
    'requires the assembled macOS app in MACOS_TEST_INSTALL_ROOT',
  timeout: 420_000,
}, async t => {
  const scratch = await temporaryDirectory(t);
  const records = new Map();
  const options = { appRoot: await realpath(process.env.MACOS_TEST_INSTALL_ROOT),
    scratch, workspaceRoot: join(scratch, 'Application Support', '案件'),
    evidence: (stage, detail) => records.set(stage, detail) };
  const { workspaceId } = await runInstalledCase({ ...options, mode: 'create' });
  const result = await runInstalledCase({ ...options, mode: 'exercise', workspaceId });
  assert.equal(result.status, undefined, result.observation);
  assert.equal(records.get('合成扫描 PDF').textCharacters, 0);
  assert.equal(records.get('已提交复核决定').readyToPublish, true);
  const image = records.get('区域渲染');
  assert.ok(image.width * image.height > 1_000_000);
  assert.ok(image.changedPixelCount > 0);
  assert.equal(image.outsideChangedPixelCount, 0);
  assert.equal(records.get('发布计划').publishable, true);
  assert.equal(records.get('发布扫描页回读').sha256, image.sha256);
  const { checks } = records.get('导出逐项回读');
  assert.deepEqual(checks.map(item => item.category).sort(), ['email', 'id_card', 'name', 'phone']);
  assert.ok(checks.every(item => item.recognized && item.detected && item.originalAbsent && item.replacementPresent));
  const permissions = records.get('本地输出 POSIX 权限');
  assert.deepEqual(Object.fromEntries(permissions.map(item => [item.label, item.expected])),
    { 案件目录: '0700', 案件配置: '0600', 本地发布版本目录: '0700', 导出文书: '0600', 导出扫描页: '0600' });
  assert.ok(permissions.every(item => item.matches));
});
