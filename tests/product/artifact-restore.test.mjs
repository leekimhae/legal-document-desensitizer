import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertRestoreDestination, defaultRestorePath, readArtifact, restoreArtifactText, restoreErrorCode,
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
    assert.throws(() => assertRestoreDestination(scope,target), /AGENT_DIRECTORY/);
  const out = join(parent,'结果.txt');
  await saveRestoredText(scope,out,'一\r\n二', () => {});
  assert.equal(await readFile(out,'utf8'),'一\r\n二');
  await assert.rejects(saveRestoredText(scope,out,'覆盖', () => {}), { code: 'OUTPUT_EXISTS' });
  await assert.rejects(saveRestoredText(scope,join(nested,'秘密.txt'),'禁止', () => {}), /AGENT_DIRECTORY/);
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
  await saveRestoredText(publishRoot, output, result.restoredText, () => {});
  assert.equal(await readFile(output, 'utf8'), 'Agent 草拟的测试公司。\r\n');
  assert.deepEqual(await readFile(source), bytes);
});

test('the save suggestion is in the private parent, with a safe fallback for a nested Agent tree', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'restore-default-'));
  const publishRoot = join(parent, '02_Agent脱敏材料');
  const documents = join(parent, '我的文档');
  const name = '草稿-复敏.md';
  assert.equal(defaultRestorePath(publishRoot, name, documents), join(parent, name));
  const nested = join(publishRoot, '其他案件', '02_Agent脱敏材料');
  assert.equal(defaultRestorePath(nested, name, documents), join(documents, name));
  assert.throws(() => defaultRestorePath(nested, name, publishRoot), { code: 'AGENT_DIRECTORY' });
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
  await assert.rejects(saveRestoredText(publishRoot, join(parent, '缺少的目录', '输出.txt'), '测试', () => {}), { code: 'OUTPUT_WRITE' });
  assert.match(artifactRestoreMessages.AGENT_DIRECTORY, /真实信息.*02_Agent脱敏材料.*私有目录/u);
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
