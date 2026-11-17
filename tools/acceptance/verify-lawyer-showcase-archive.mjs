import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { defaultArchivePath, entryName, folderName, requiredFiles, root, screenshotNames, sourceDir } from '../demo/build-lawyer-showcase.mjs';

const python = process.env.SHOWCASE_PYTHON || 'python';
const work = join(root, '.task-work');
await mkdir(work, { recursive: true });
const extracted = await mkdtemp(join(work, '最终解压 中文空格-'));
const zipCheck = [
  'import json, pathlib, sys, zipfile',
  'with zipfile.ZipFile(sys.argv[1]) as archive:',
  ' assert archive.testzip() is None',
  ' assert all(not (item.flag_bits & 1) for item in archive.infolist()), "Password-protected entry"',
  ' assert all(not pathlib.PurePosixPath(item.filename).is_absolute() and ".." not in pathlib.PurePosixPath(item.filename).parts for item in archive.infolist())',
  ' archive.extractall(sys.argv[2])',
  ' print(json.dumps({"entries": len(archive.infolist()), "noPassword": True}))',
].join('\n');
const zip = JSON.parse(execFileSync(python, ['-c', zipCheck, defaultArchivePath, extracted], { windowsHide: true, encoding: 'utf8', timeout: 30000 }));
const directory = join(extracted, folderName);
const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
const expected = [...requiredFiles, ...screenshotNames.map(name => `截图备份/${name}`)];
assert.deepEqual(manifest.files.map(file => file.name).sort(), expected.sort());
const actual = [];
const walk = async dir => {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) await walk(path);
    else actual.push(relative(directory, path).replaceAll('\\', '/'));
  }
};
await walk(directory);
assert.deepEqual(actual.sort(), [...expected, 'manifest.json'].sort());
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
for (const item of manifest.files) {
  const bytes = await readFile(join(directory, item.name));
  assert.equal(bytes.length, item.bytes);
  assert.equal(sha256(bytes), item.sha256);
}
for (const [name, pin] of Object.entries(manifest.sourceSha256)) assert.equal(sha256(await readFile(join(sourceDir, name))), pin);
for (const [name, pin] of Object.entries(manifest.uiBasisSha256)) assert.equal(sha256(await readFile(join(root, name))), pin);
const acceptance = JSON.parse(await readFile(join(root, 'artifacts/lawyer-showcase-20261117/acceptance.json'), 'utf8'));
assert.equal(acceptance.status, 'passed');
assert.equal(manifest.files.find(file => file.name === entryName).sha256, acceptance.entrySha256, 'Final ZIP must retain the exact browser-tested HTML.');
assert.deepEqual(manifest.sourceSha256, acceptance.sourceSha256);
assert.deepEqual(manifest.uiBasisSha256, acceptance.uiBasisSha256);
const bytes = await readFile(defaultArchivePath);
const digest = sha256(bytes);
assert.ok((await readFile(defaultArchivePath + '.sha256.txt', 'utf8')).startsWith(digest));
const receipt = {
  task: 'OFFLINE-LAWYER-DEMO-01', status: 'passed', archive: relative(root, defaultArchivePath).replaceAll('\\', '/'),
  bytes: bytes.length, sha256: digest, files: actual.length, ...zip,
  extractedIntoChinesePathWithSpaces: true, allFileHashesVerified: true,
  exactBrowserTestedHtmlRetained: true, sourcePinsMatch: true,
  currentDesktopUiBasisVerified: true,
};
await writeFile(join(root, 'artifacts/lawyer-showcase-20261117/delivery-verification.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
