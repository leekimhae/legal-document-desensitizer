import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { publishedMaterialPath, publicationStatusLabel }
  from '../../desktop/renderer/src/publication-view.ts';
import { generatedAgentInstructionText, renderAgentInstructions }
  from '../../desktop/shared/agent-instructions.ts';

test('material paths match the Python publisher for UTF-8 IDs and separate versions', async () => {
  const releaseId = randomUUID();
  const ids = [randomUUID(), '内部材料-甲🙂'];
  const py = spawnSync('.runtime/python/python.exe', ['-c',
    'import json,sys; sys.path.insert(0,sys.argv[3]); from desensitizer_core.sidecar_worker import _publish_document_id; print(json.dumps([_publish_document_id(sys.argv[1], x) for x in json.loads(sys.argv[2])]))',
    releaseId, JSON.stringify(ids), resolve('python-core')], { encoding: 'utf8' });
  assert.equal(py.status, 0, py.stderr);
  const expected = JSON.parse(py.stdout);
  for (const [index, sourceId] of ids.entries()) {
    const path = await publishedMaterialPath(releaseId, sourceId);
    assert.equal(path, `versions/${releaseId}/documents/${expected[index]}.md`);
    assert.notEqual(path, await publishedMaterialPath(randomUUID(), sourceId));
    assert.notEqual(path, `versions/${releaseId}/documents/${sourceId}.md`);
  }
});

test('only an observed status may affirm a version or no publication', () => {
  const previous = { current: { releaseId: randomUUID() } };
  assert.equal(publicationStatusLabel(previous, 'uncertain'), '当前发布状态待核对');
  assert.equal(publicationStatusLabel(null, 'unread'), '尚未读取发布状态');
  assert.equal(publicationStatusLabel(null, 'uncertain'), '当前发布状态待核对');
  assert.equal(publicationStatusLabel({ current: null }, 'observed'), '尚未发布');
  assert.equal(publicationStatusLabel(previous, 'observed'), previous.current.releaseId);
});

test('generated instructions admit the exact legacy wording without rewriting it', () => {
  const current = renderAgentInstructions();
  const legacy = current.replace(
    '<release-id>、文书与表格的 <artifact-id> 均为小写 UUID v4；PNG 图片名称可为小写 UUID v4 或 64 位小写十六进制 SHA-256。路径、大小写及层级必须严格匹配，不使用原始文件名。',
    '<release-id> 和 <artifact-id> 均为小写 UUID v4；路径、大小写及层级必须严格匹配，不使用原始文件名。');
  assert.notEqual(current, legacy);
  assert.equal(generatedAgentInstructionText(current), current);
  assert.equal(generatedAgentInstructionText(legacy), legacy);
  assert.equal(generatedAgentInstructionText(legacy + '\n'), null);
  assert.equal(generatedAgentInstructionText(current.replace('权限为只读', '权限为写入')), null);
});
