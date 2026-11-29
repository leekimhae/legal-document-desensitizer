import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { collectArtifactFolder, restoreArtifactBatch } from '../../desktop/electron/restore/batch.ts';
import { assertRestoreDestination, defaultRestorePath, preflightArtifactText, readArtifact, restoreArtifactText, restoreErrorCode,
  saveRestoredText, verifiedRecoveredPairs } from '../../desktop/electron/restore/artifact.ts';
import { artifactRestoreChannel, artifactRestoreMessages, artifactRestoreRequestSchema, createArtifactRestoreBridge } from '../../desktop/shared/artifact-restore-contract.ts';

test('exact original-input substitution, ambiguity and unknown tokens are separate', () => {
  const pairs = [['【人名1】','【企业10】'],['【企业10】','星城设计公司'],['【企业1】','星城'],
    ['【企业1】','星城公司'],['【企业10】','星城设计公司']];
  assert.deepEqual(restoreArtifactText('【标题】\r\n【人名1】【企业10】【企业1】【人名99】【企业10】', pairs),
    { restoredText:'【标题】\r\n【企业10】星城设计公司【企业1】【人名99】星城设计公司',
      count:3, unmatched:['【人名99】'], ambiguous:['【企业1】'] });
});

test('trusted writer creates a new file and rejects agent roots, including a different case', async () => {
  const parent = await mkdtemp(join(tmpdir(),'restore-files-')), scope = join(parent,'02_Agent脱敏材料');
  const nested = join(scope,'versions');
  await mkdir(nested,{recursive:true});
  for (const target of [join(scope,'bad.txt'),join(nested,'bad.md'),join(parent,'other','02_Agent脱敏材料','bad.txt')])
    await assert.rejects(assertRestoreDestination([scope],target), /AGENT_DIRECTORY/);
  const out = join(parent,'结果.txt');
  await saveRestoredText([scope],out,'一\r\n二', () => {});
  assert.equal(await readFile(out,'utf8'),'一\r\n二');
  await assert.rejects(saveRestoredText([scope],out,'覆盖', () => {}), { code: 'OUTPUT_EXISTS' });
  await assert.rejects(saveRestoredText([scope],join(nested,'秘密.txt'),'禁止', () => {}), /AGENT_DIRECTORY/);
  await assert.rejects(readFile(join(nested,'秘密.txt')),{code:'ENOENT'});
  assert.equal(await readFile(out,'utf8'),'一\r\n二');
});

test('a file selected from the Agent publication root is readable and stays byte-identical', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'restore-source-'));
  const publishRoot = join(parent, '02_Agent脱敏材料');
  await mkdir(publishRoot);
  const source = join(publishRoot, 'Agent草稿.md');
  const bytes = Buffer.from('Agent 草拟的【企业1】。\r\n', 'utf8');
  await writeFile(source, bytes);
  const text = await readArtifact(source, process.cwd());
  assert.equal(text, bytes.toString('utf8'));
  const result = restoreArtifactText(text, [['【企业1】', '测试公司']]);
  const output = join(parent, '已复敏.md');
  await saveRestoredText([publishRoot], output, result.restoredText, () => {});
  assert.equal(await readFile(output, 'utf8'), 'Agent 草拟的测试公司。\r\n');
  assert.deepEqual(await readFile(source), bytes);
});

test('the save suggestion is in the private parent, with a safe fallback for a nested Agent tree', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'restore-default-'));
  const publishRoot = join(parent, '02_Agent脱敏材料');
  const documents = join(parent, '我的文档');
  const name = '草稿-复敏.md';
  assert.equal(await defaultRestorePath([publishRoot], name, documents), join(parent, name));
  const nested = join(publishRoot, '其他案件', '02_Agent脱敏材料');
  assert.equal(await defaultRestorePath([nested], name, documents), join(documents, name));
  await assert.rejects(defaultRestorePath([nested], name, publishRoot), { code: 'AGENT_DIRECTORY' });
});

test('file and workspace failures give distinct guidance without echoing selected paths or text', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'restore-errors-'));
  const publishRoot = join(parent, '02_Agent脱敏材料');
  await mkdir(publishRoot);
  const source = join(publishRoot, '保密草稿.txt');
  await assert.rejects(readArtifact(source, process.cwd()), { code: 'INPUT_READ' });
  await writeFile(source, Buffer.from([0, 1]));
  await assert.rejects(readArtifact(source, process.cwd()), { code: 'INPUT_FORMAT' });
  await assert.rejects(readArtifact(join(publishRoot, '保密草稿.pdf'), process.cwd()), { code: 'INPUT_FORMAT' });
  await assert.rejects(saveRestoredText([publishRoot], join(parent, '缺少的目录', '输出.txt'), '测试', () => {}), { code: 'OUTPUT_WRITE' });
  assert.match(artifactRestoreMessages.AGENT_DIRECTORY, /真实信息.*发布目录.*私有目录/u);
  assert.equal(restoreErrorCode({ code: 'WORKSPACE_RECOVERY' }), 'CASE_UNAVAILABLE');
  assert.equal(restoreErrorCode({ code: 'WORKSPACE_INVALID' }), 'CASE_UNAVAILABLE');
  const request = { protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: crypto.randomUUID(), action: 'file' };
  const bridge = createArtifactRestoreBridge(async () => ({ protocolVersion: 1, requestId: request.requestId,
    ok: false, error: { code: 'INPUT_READ', message: source } }));
  const response = await bridge.request(request);
  assert.equal(response.error.code, 'INPUT_READ');
  assert.equal(response.error.message, artifactRestoreMessages.INPUT_READ);
  assert.doesNotMatch(response.error.message, /保密草稿/u);
});

test('renderer can submit content but can never provide a path, mapping or recovered file', () => {
  const base={protocolVersion:1,requestId:crypto.randomUUID(),workspaceId:crypto.randomUUID(),action:'file'};
  assert.ok(artifactRestoreRequestSchema.safeParse(base).success);
  for (const extra of [{path:'C:/x'},{mapping:[]},{savedPath:'C:/x'},{text:'注入'}])
    assert.equal(artifactRestoreRequestSchema.safeParse({...base,...extra}).success,false);
});

test('the restore bridge checks the request ID and keeps file replies separate from pasted text', async () => {
  const envelope = { protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: crypto.randomUUID() };
  const request = { ...envelope, action: 'text', text: '【人名1】' };
  const result = { restoredText: '示例甲', savedPath: null, count: 1, unmatched: [], ambiguous: [] };
  let answer = { protocolVersion: 1, requestId: request.requestId, ok: true, result };
  const bridge = createArtifactRestoreBridge(async (channel, input) => {
    assert.equal(channel, artifactRestoreChannel);
    assert.equal(input.workspaceId, request.workspaceId);
    return answer;
  });
  assert.deepEqual((await bridge.request(request)).result, result);
  answer = { ...answer, requestId: crypto.randomUUID() };
  assert.equal((await bridge.request(request)).error.code, 'INVALID_RESPONSE');
  answer = { ...answer, requestId: request.requestId };
  assert.equal((await bridge.request({ ...envelope, action: 'file' })).error.code, 'INVALID_RESPONSE');
  answer = { ...answer, result: { ...result, restoredText: null, savedPath: '已复敏.txt' } };
  assert.equal((await bridge.request(request)).error.code, 'INVALID_RESPONSE');
  assert.deepEqual((await bridge.request({ ...request, action: 'save-text' })).result, answer.result);
});

test('encrypted-only case needs existing passphrase recovery and cannot use a loose map', async () => {
  const parent=await mkdtemp(join(tmpdir(),'restore-case-'));
  await mkdir(join(parent,'04_审计与恢复'));
  const workspaceId=crypto.randomUUID();
  const { NativePathBroker }=await import('../../desktop/electron/paths/native-broker.ts');
  const broker=new NativePathBroker();
  try {
    await assert.rejects(verifiedRecoveredPairs(broker,parent,workspaceId,'a'.repeat(64),[]), /UNLOCK_REQUIRED/);
    await writeFile(join(parent,'04_审计与恢复','recovered-mapping.json'),JSON.stringify({caseId:workspaceId,records:[]}));
    await assert.rejects(verifiedRecoveredPairs(broker,parent,workspaceId,'a'.repeat(64),[]));
  } finally { await broker.close(); }
});

test('the wrong-case threshold uses token kinds and never includes the originals in warnings', () => {
  const pairs = [['【人名1】', '样例已匹配姓名'], ['【企业1】', '样例企业甲'], ['【企业1】', '样例企业乙']];
  function warning(text) { return preflightArtifactText(text, pairs).warning; }
  assert.match(warning('【人名2】【人名2】'), /1 种.*均未命中.*选错/u);
  const highMiss = warning('【人名1】'.repeat(16) + '【人名2】【人名3】【人名4】【人名5】');
  assert.match(highMiss, /5 种.*4 种.*选错/u);
  assert.doesNotMatch(highMiss, /样例|【/u);
  assert.equal(warning('【人名1】【人名2】【人名3】【人名4】'), null);
  assert.equal(warning('【企业1】【人名1】'), null);
  assert.equal(warning('普通正文【标题】'), null);
});

async function batchFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'step05-batch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const publishRoot = join(root, '02_Agent脱敏材料'), input = join(publishRoot, 'output', 'stage3');
  const outputDirectory = join(root, '律师私存');
  await mkdir(input, { recursive: true });
  await mkdir(outputDirectory);
  const pairs = [['【人名1】', '合成姓名甲'], ['【客户1】', '合成客户一'], ['【客户1】', '合成客户二']];
  const options = { files: [], publishRoots: [publishRoot], outputDirectory, installRoot: process.cwd(), pairs, check() {},
    async confirmMismatch() { throw new Error('Unexpected mismatch prompt'); } };
  return { root, input, options };
}

function writeWordFixture(path) {
  const script = [
    'import sys, zipfile',
    'with zipfile.ZipFile(sys.argv[1], "w") as archive:',
    '    archive.writestr("[Content_Types].xml", "<Types/>")',
    '    archive.writestr("_rels/.rels", "<Relationships/>")',
    '    archive.writestr("word/document.xml", \'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word：【人</w:t></w:r><w:r><w:t>名1】、【客户1】</w:t></w:r></w:p></w:body></w:document>\')',
  ].join('\n');
  execFileSync(join(process.cwd(), '.runtime', 'python', 'python.exe'), ['-I', '-B', '-c', script, path], { windowsHide: true });
}

test('batch reads three formats, continues past bad files, and only writes private new files', async t => {
  const { root, input, options } = await batchFixture(t);
  const files = [join(input, '建议.md'), join(root, '记录.txt'), join(input, '表单.docx'),
    join(input, '坏文件.docx'), join(root, '已有.txt'), join(input, '别案.txt')];
  await writeFile(files[0], '# 【人名1】\r\n【客户1】【客户1】【人名77】\r\n');
  await writeFile(files[1], 'TXT：【人名1】/【人名1】');
  writeWordFixture(files[2]);
  await writeFile(files[3], 'bad docx');
  await writeFile(files[4], '保持【人名1】');
  await writeFile(files[5], '这是另一起案件的【异名99】和【案件88】。');
  const existing = join(options.outputDirectory, '已有-复敏.txt');
  await writeFile(existing, '保留已有文件');
  const before = await Promise.all(files.map(file => readFile(file)));
  const warnings = [];
  const rows = await restoreArtifactBatch({ ...options, files, async confirmMismatch(name, message) {
    warnings.push({ name, message }); return false;
  } });
  assert.deepEqual(rows.map(row => row.sourceName), files.map(file => basename(file)));
  assert.deepEqual(rows.map(row => [row.status, row.code, row.count, row.ambiguousCount, row.unmatchedCount]), [
    ['success', null, 1, 1, 1], ['success', null, 2, 0, 0], ['success', null, 1, 1, 0],
    ['failed', 'INPUT_FORMAT', 0, 0, 0], ['skipped', 'OUTPUT_EXISTS', 0, 0, 0], ['skipped', 'MATCH_WARNING', 0, 0, 2],
  ]);
  const expected = ['# 合成姓名甲\r\n【客户1】【客户1】【人名77】\r\n', 'TXT：合成姓名甲/合成姓名甲', 'Word：合成姓名甲、【客户1】'];
  for (const [index, row] of rows.slice(0, 3).entries()) {
    assert.ok(row.outputName);
    assert.equal(await readFile(join(options.outputDirectory, row.outputName), 'utf8'), expected[index]);
  }
  assert.equal(rows[2].outputName, '表单-复敏.md');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].name, '别案.txt');
  assert.match(warnings[0].message, /2 种.*均未命中.*选错/u);
  assert.doesNotMatch(JSON.stringify([rows, warnings]), /合成姓名甲|合成客户|另一起案件|【异名/u);
  assert.deepEqual(await Promise.all(files.map(file => readFile(file))), before);
  assert.equal(await readFile(existing, 'utf8'), '保留已有文件');
  assert.equal((await readdir(options.outputDirectory)).length, 4);
  let confirmations = 0;
  const [confirmed] = await restoreArtifactBatch({ ...options, files: [files[5]], async confirmMismatch(name) {
    assert.equal(name, basename(files[5])); confirmations++; return true;
  } });
  assert.equal(confirmations, 1);
  assert.equal(confirmed.status, 'success');
  assert.equal(confirmed.count, 0);
  assert.equal(confirmed.unmatchedCount, 2);
  assert.deepEqual(await readFile(join(options.outputDirectory, confirmed.outputName)), before[5]);
});

test('folder collection refuses linked roots and omits unsupported or linked descendants', async t => {
  const { input, root, options } = await batchFixture(t);
  const nested = join(input, '深一层'), outside = join(root, '独立目录'), link = join(input, '链接');
  await mkdir(nested); await mkdir(outside);
  await writeFile(join(nested, '可选.MD'), '【人名1】');
  await writeFile(join(input, '可选.txt'), '【人名1】');
  await writeFile(join(input, '档案.pdf'), '忽略');
  await writeFile(join(outside, '链接目标.txt'), '外部内容');
  await symlink(outside, link, 'junction');
  assert.deepEqual(await collectArtifactFolder(input), [join(nested, '可选.MD'), join(input, '可选.txt')].sort());
  await assert.rejects(collectArtifactFolder(link));
  const rows = await restoreArtifactBatch({ ...options, files: [join(link, '链接目标.txt')] });
  assert.equal(rows[0].status, 'failed');
  assert.deepEqual(await readdir(options.outputDirectory), []);
  await symlink(options.outputDirectory, join(root, '链接输出'), 'junction');
  await assert.rejects(restoreArtifactBatch({ ...options, outputDirectory: join(root, '链接输出'), files: [join(input, '可选.txt')] }));
  assert.deepEqual(await readdir(options.outputDirectory), []);
});

test('forbidden output at the root or below another case writes zero files', async t => {
  const { input, root, options } = await batchFixture(t);
  const files = [join(root, '合成.txt')];
  await writeFile(files[0], '【人名1】');
  const legacy = join(root, '旧案', '02_aGeNt脱敏材料');
  const detached = join(root, '已注册但缺标记', '2026-05-01_08-05');
  const marked = join(root, '未注册但有标记', '2026-05-02');
  for (const dir of [legacy, detached, marked]) await mkdir(join(dir, 'output'), { recursive: true });
  await writeFile(join(marked, 'publication-format.v2.json'), 'damaged marker');
  const publishRoots = [...options.publishRoots, detached];
  for (const destination of [options.publishRoots[0], input, legacy, detached, marked,
    ...[legacy, detached, marked].map(dir => join(dir, 'output'))]) {
    const before = await readdir(destination);
    await assert.rejects(restoreArtifactBatch({ ...options, publishRoots, files, outputDirectory: destination }), { code: 'AGENT_DIRECTORY' });
    await assert.rejects(saveRestoredText(publishRoots, join(destination, '复敏.txt'), '秘密', () => {}), { code: 'AGENT_DIRECTORY' });
    assert.deepEqual(await readdir(destination), before);
  }
  const privateDate = join(root, '2026-05-03');
  await mkdir(privateDate);
  const [safe] = await restoreArtifactBatch({ ...options, publishRoots, files, outputDirectory: privateDate });
  assert.equal(safe.status, 'success');
  assert.deepEqual(await readdir(privateDate), [safe.outputName]);
  await assert.rejects(restoreArtifactBatch({ ...options, files: Array(65).fill(files[0]) }), { code: 'BATCH_LIMIT' });
  assert.deepEqual(await readdir(options.outputDirectory), []);
});

test('case-list and batch IPC accept only safe metadata and do not accept paths from the renderer', async () => {
  const envelope = { protocolVersion: 1, requestId: crypto.randomUUID() }, workspaceId = crypto.randomUUID();
  const list = { ...envelope, action: 'list-cases' }, batch = { ...envelope, workspaceId, action: 'batch-folder' };
  const now = new Date().toISOString();
  const summary = { workspaceId, caseLabel: '甲案', updatedAt: now, createdAt: now, status: 'ready', tokenCount: 3 };
  const report = { sourceName: '合成.txt', outputName: '合成-复敏.txt', count: 2, ambiguousCount: 0, unmatchedCount: 1,
    status: 'success', code: null };
  let result = { cases: [summary] };
  const bridge = createArtifactRestoreBridge(async () => ({ ...envelope, ok: true, result }));
  assert.deepEqual((await bridge.request(list)).result, result);
  for (const invalid of [{ ...summary, caseRoot: 'C:/private/case' }, { ...summary, caseLabel: 'C:/private' },
    { ...summary, original: 'synthetic-private-source' }]) {
    result = { cases: [invalid] };
    assert.equal((await bridge.request(list)).error.code, 'INVALID_RESPONSE');
  }
  result = { files: [report] };
  assert.deepEqual((await bridge.request(batch)).result, result);
  assert.equal((await bridge.request(list)).error.code, 'INVALID_RESPONSE');
  for (const invalid of [{ ...report, outputName: 'C:/private/file.txt' }, { ...report, sourceName: '/source/file.md' },
    { ...report, restoredText: 'synthetic-private-source' }]) {
    result = { files: [invalid] };
    assert.equal((await bridge.request(batch)).error.code, 'INVALID_RESPONSE');
  }
  for (const action of ['batch-files', 'batch-folder']) {
    for (const extra of [{ files: ['C:/private'] }, { outputDirectory: 'C:/private' }, { pairs: [] }])
      assert.equal(artifactRestoreRequestSchema.safeParse({ ...batch, action, ...extra }).success, false);
  }
});
