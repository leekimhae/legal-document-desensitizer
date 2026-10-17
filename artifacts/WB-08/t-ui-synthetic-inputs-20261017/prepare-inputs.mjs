import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureBuffer, writeArchive } from '../../../tools/portable/zip-write.mjs';
import { readCentralDirectory, readEntry } from '../../../tools/portable/zip-read.mjs';

const base = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(base, '../../..');
const content = join(base, 'package');
const archiveRoot = 'WB08-T独立合成材料-20261017';
const archiveName = `${archiveRoot}.zip`;
const archive = join(base, archiveName);
const first = '01-首轮正例-仅这4件';
const later = '02-后续候选-待验证勿混入首轮';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const encodeJson = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
assert.equal(existsSync(content), false, 'refuse to replace a previously prepared material tree');
assert.equal(existsSync(archive), false, 'refuse to overwrite a previous input ZIP');

const files = [];
async function put(path, bytes) {
  const destination = join(content, path);
  await mkdir(dirname(destination), { recursive:true });
  await writeFile(destination, bytes, { flag:'wx' });
}
for (const item of [
  { name:'synthetic-small-scan.pdf', source:'tests/fixtures/WB-04/synthetic-small-scan.pdf',
    pin:'120ef7e503b72a68b9b9ccfb464853c45136fcd85c96052787da2d4b13c82828',
    purpose:'现成两页合成扫描件，供独立案真实OCR、图片复核和混合来源发布；不是OCR通过声明' },
  { name:'txt-utf8.txt', source:'tests/fixtures/T03.3/txt-utf8.txt',
    pin:'0a209987c85512318bb549a2a211e649588d853cb2a3202186ebff67344786ff',
    purpose:'无显式Markdown标题、多段及Unicode字符；按原字节保留' },
]) {
  const bytes = await readFile(join(repo, item.source));
  assert.equal(sha(bytes), item.pin, `source fixture drift: ${item.source}`);
  const path = `${first}/${item.name}`;
  await put(path, bytes);
  files.push({ path, stage:'firstRound', bytes:bytes.length, sha256:sha(bytes), purpose:item.purpose,
    source:{ kind:'repository-fixture-raw-copy', repositoryPath:item.source, bytes:bytes.length, sha256:sha(bytes) } });
}
for (const item of [
  { path:`${first}/UI-真实标题与重复.txt`, stage:'firstRound',
    text:'# 合成标题\n\n第一段正文。\n\n自然重复段。\n\n自然重复段。\n',
    purpose:'真实标题和自然重复两段均保留；禁止正文全局去重' },
  { path:`${first}/UI-标题首段同文.txt`, stage:'firstRound',
    text:'# 同文核对\n\n同文核对\n\n第二段正文。\n',
    purpose:'真实标题与首段同文，实际两处均须保留' },
  { path:`${later}/UI-清理后空内容.txt`, stage:'laterCandidate',
    text:'<!-- WB08 synthetic empty display control -->',
    purpose:'仅HTML注释；清理后空显示为待验证推导，不混入首轮成功签署正例' },
]) {
  const bytes = Buffer.from(item.text, 'utf8');
  await put(item.path, bytes);
  files.push({ path:item.path, stage:item.stage, bytes:bytes.length, sha256:sha(bytes), purpose:item.purpose,
    source:{ kind:'explicit-synthetic-utf8-no-bom', bytes:bytes.length, sha256:sha(bytes),
      encoding:'UTF-8 without BOM', lineEndings:item.stage === 'laterCandidate' ? 'no newline' : 'LF' } });
}

const acceptance = { tInputRound:'NOT_RUN', functionalAcceptance:false, formalAcceptance:false,
  cleanEnvironmentVerified:false, distributionAllowed:false, productionReady:false, powerLossTested:false };
const manifest = {
  schemaVersion:1, kind:'wb08-synthetic-inputs-only', preparedOn:'2026-10-17',
  preparedAgainstRepositoryHead:'c7443a297c08d0388ae3736670db7d8ec4154041',
  preparationHeadMeaning:'本地材料准备上下文，不是运行包源码或任何验收绑定',
  containsRuntimeOrProductFiles:false,
  intendedFullCandidateReference:{ sourceCommit:'a6979c1e475bf694e4bff40d9d1fceec12364bc0',
    archiveSha256:'a10182ad97e099b6aff6b904870df2b8dbfa5f7eb3f6a5ea73b5e63720437721',
    meaning:'已存在候选的参考身份；本数据ZIP不替换、重建或重新验收该候选' },
  stages:{ firstRound:{ path:first, fileCount:4, status:'PREPARED_NOT_EXECUTED_ON_T' },
    laterCandidate:{ path:later, fileCount:1, status:'NOT_VERIFIED_ON_T', importInFirstRound:false } },
  acceptance, files,
};
await put('manifest.json', encodeJson(manifest));
await put('说明.txt', Buffer.from([
  'WB08 T电脑独立合成材料：数据包，不是软件运行包。',
  '',
  '首轮只导入“01-首轮正例-仅这4件”内四件。不要选择本包根目录进行整目录导入。',
  'manifest.json、说明.txt和“02-后续候选-待验证勿混入首轮”均不在首轮导入范围。',
  '后续候选仅HTML注释，其清理后空显示尚未在T验证；普通空白TXT可能解析拒绝。',
  '',
  '在独立新案操作，保留原案和旧回执，不重建、恢复或重新发布原案。',
  '现成扫描PDF和txt-utf8.txt原字节复制；新增TXT使用UTF-8无BOM。',
  '真标题、首段代作标题、多段和自然重复以实际输入为准，不做正文全局去重。',
  '无外链输入只用于减少拒签干扰；发布、签署、读取、恢复均须真实操作验证。',
  '按当前聊天指导合并简单步骤，无需每点击一个按钮都截图；关键结果、失败和身份按指导回报。',
  '准备和ZIP完整性检查不是T测试、干净机、正式、分发、生产或断电验收。',
  '不发送口令、真实材料或含明文恢复内容的文件。',
  '',
].join('\n'), 'utf8'));

const relatives = [...files.map((item) => item.path), 'manifest.json', '说明.txt'].sort();
const entries = [];
for (const path of relatives) {
  const bytes = await readFile(join(content, path));
  entries.push({ name:`${archiveRoot}/${path}`, ...measureBuffer(bytes, 'deflate') });
}
const written = await writeArchive(archive, entries);
const listing = readCentralDirectory(archive);
assert.deepEqual(listing.map((item) => item.name).sort(), relatives.map((path) => `${archiveRoot}/${path}`).sort());
assert.equal(new Set(listing.map((item) => item.name)).size, 7);
const verifiedMembers = [];
for (const path of relatives) {
  const actual = readEntry(archive, `${archiveRoot}/${path}`);
  const expected = await readFile(join(content, path));
  assert.equal(actual.crcAgrees, true, path);
  assert.equal(actual.sizeAgrees, true, path);
  assert.equal(actual.sha256, sha(expected), path);
  assert.deepEqual(actual.data, expected, path);
  verifiedMembers.push({ path, bytes:actual.bytes, sha256:actual.sha256, crcAndSizeMatch:true, exactBytesMatch:true });
}
const archiveSha256 = sha(await readFile(archive));
await writeFile(join(base, 'SHA256.txt'), `${archiveSha256} *${archiveName}\n`, { flag:'wx', encoding:'utf8' });
await writeFile(join(base, 'verification-receipt.json'), encodeJson({
  schemaVersion:1, scope:'synthetic-input-package-integrity-only',
  status:'integrity-verified', archive:archiveName, archiveBytes:written.bytes, archiveSha256,
  memberCount:listing.length, allMembersCrcSizeShaAndBytesMatch:true, verifiedMembers,
  tExecutionPerformed:false, runtimePackageRebuilt:false, originalFixturesChanged:false,
  acceptance,
}), { flag:'wx' });
console.log(JSON.stringify({ archive, archiveBytes:written.bytes, archiveSha256,
  memberCount:listing.length, scope:'synthetic-input-package-integrity-only' }));
