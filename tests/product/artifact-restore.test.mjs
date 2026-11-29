import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { restoreArtifactText, assertRestoreDestination, saveRestoredText, verifiedRecoveredPairs } from '../../desktop/electron/restore/artifact.ts';
import { artifactRestoreChannel, artifactRestoreRequestSchema, createArtifactRestoreBridge } from '../../desktop/shared/artifact-restore-contract.ts';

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
  await assert.rejects(saveRestoredText(scope,out,'覆盖', () => {}));
  await assert.rejects(saveRestoredText(scope,join(nested,'秘密.txt'),'禁止', () => {}), /AGENT_DIRECTORY/);
  await assert.rejects(readFile(join(nested,'秘密.txt')),{code:'ENOENT'});
  assert.equal(await readFile(out,'utf8'),'一\r\n二');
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
