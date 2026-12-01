import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { prepareWordFile, prepareWordText, renderWord, saveWord } from '../../desktop/electron/restore/word.ts';
import { preflightArtifactText } from '../../desktop/electron/restore/artifact.ts';
import { restoreArtifactBatch, restoredFileName } from '../../desktop/electron/restore/batch.ts';
import { artifactRestoreRequestSchema } from '../../desktop/shared/artifact-restore-contract.ts';
const root = process.cwd();
const pairs = [['【人名1】', '虚构王𠮷甲'], ['【企业1】', 'Example 合成公司'], ['【客户1】', '甲'], ['【客户1】', '乙']];
export const sample = '# 合成法律意见 Legal Memo\n\n## 一、事实 Facts\n**委托人**：【人名1】\n\n1. 第一项 【企业1】\n2. 第二项\n\n- 核对证据\n- 待核 【客户1】 / 【人名99】\n\n| 项目 | 内容 |\n| --- | --- |\n| 姓名 | 【人名1】 |\n| Company | 【企业1】 |\n';
function inspect(path) {
  return JSON.parse(execFileSync(resolve('.runtime/python/python.exe'), ['-I', '-X', 'utf8', '-B', '-c',
    'import sys,zipfile,json,xml.etree.ElementTree as E;z=zipfile.ZipFile(sys.argv[1]);d=E.fromstring(z.read("word/document.xml"));w="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}";print(json.dumps(dict(parts=z.namelist(),xml=z.read("word/document.xml").decode(),text="".join(d.itertext()),paragraphs=len(d.findall(".//"+w+"p")),tables=len(d.findall(".//"+w+"tbl")),cells=len(d.findall(".//"+w+"tc")),bold=len(d.findall(".//"+w+"b")),lists=len(d.findall(".//"+w+"numPr")),styles=z.read("word/styles.xml").decode()),ensure_ascii=False))', path], { encoding: 'utf8' }));
}

test('Word requests are opt-in at the protocol boundary and old requests remain unchanged', () => {
  const base = { protocolVersion: 1, requestId: crypto.randomUUID(), workspaceId: crypto.randomUUID() };
  for (const action of ['file', 'batch-files', 'batch-folder', 'save-text']) {
    const req = { ...base, action, ...(action === 'save-text' ? { text: sample } : {}) };
    assert.equal(artifactRestoreRequestSchema.parse(req).outputFormat, undefined);
    for (const outputFormat of ['docx', 'original']) assert.equal(artifactRestoreRequestSchema.parse({ ...req, outputFormat }).outputFormat, outputFormat);
    assert.equal(artifactRestoreRequestSchema.safeParse({ ...req, outputFormat: 'pdf' }).success, false);
  }
  assert.equal(restoredFileName('稿.docx'), '稿-复敏.md');
  assert.equal(restoredFileName('稿.md', 'docx'), '稿-复敏.docx');
});

test('pasted Markdown produces real editable headings, strong, lists and tables with preflight-exact restoration', async () => {
  const dir = resolve('artifacts/candidate-11-guide-word/samples'); await mkdir(dir, { recursive: true });
  const model = await prepareWordText(sample, 'md', root);
  const { result } = preflightArtifactText(model.text, pairs);
  assert.equal(result.count, 4); assert.deepEqual(result.ambiguous, ['【客户1】']); assert.deepEqual(result.unmatched, ['【人名99】']);
  const bytes = await renderWord(model, pairs, result.restoredText, root);
  const output = join(dir, '虚构法律意见-复敏.docx'); await writeFile(output, bytes);
  const data = inspect(output);
  assert.match(data.xml, /Heading1/); assert.match(data.xml, /Heading2/);
  assert.equal(data.tables, 1); assert.equal(data.cells, 6); assert.equal(data.lists, 4); assert.ok(data.bold > 0);
  assert.match(data.styles, /宋体/); assert.match(data.xml, /pgMar/);
  assert.match(data.text, /虚构王𠮷甲/); assert.doesNotMatch(data.text, /【人名1】|\*\*|^# /u);
  assert.match(data.text, /【客户1】/); assert.match(data.text, /【人名99】/);
  assert.equal((await prepareWordFile(output, root)).text, result.restoredText);
  await assert.rejects(renderWord(model, pairs, '错误的预检结果', root), { code: 'INPUT_FORMAT' });
  await writeFile(join(dir, '虚构法律意见-含代称.md'), sample);
});

test('DOCX split-run tokens retain basic character formatting, paragraphs and editable table; no foreign relationships copied', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'word-split-'));
  const model = await prepareWordText(sample, 'md', root);
  model.xml = model.xml.replace('【人名1】', '【人</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>名1】');
  const source = join(dir, '拆分.docx');
  await writeFile(source, await renderWord(model, [], model.text, root));
  const parsed = await prepareWordFile(source, root);
  const result = preflightArtifactText(parsed.text, pairs).result;
  const dest = resolve('artifacts/candidate-11-guide-word/samples/虚构拆分Word-复敏.docx');
  await writeFile(dest, await renderWord(parsed, pairs, result.restoredText, root));
  const data = inspect(dest);
  assert.equal(data.tables, 1); assert.equal(data.lists, 4); assert.match(data.xml, /<w:i/);
  assert.match(data.text, /虚构王𠮷甲/); assert.doesNotMatch(data.xml, /hyperlink|drawing|object|instrText|TargetMode/);
  assert.equal((await prepareWordFile(dest, root)).text, result.restoredText);
});

test('TXT paragraphs, Word batch collisions, publication/internal guards, cancellation and old text path remain safe', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'word-batch-'));
  const pub = join(dir, '02_Agent脱敏材料'), out = join(dir, '私存'), internal = join(dir, 'internal');
  for (const path of [pub, out, internal]) await mkdir(path);
  const files = [join(pub, '正文.md'), join(pub, '正文.txt'), join(pub, '别案.txt')];
  await writeFile(files[0], sample); await writeFile(files[1], '# 非标题\r\n第一段【人名1】\r\n\r\n第二段'); await writeFile(files[2], '【人名99】');
  const inputBytes = await Promise.all(files.map(f => readFile(f)));
  let warningCount = 0;
  const options = { files, outputDirectory: out, publishRoots: [pub, internal], pairs, installRoot: root, check() {}, async confirmMismatch() { warningCount++; return false; } };
  const rows = await restoreArtifactBatch({ ...options, outputFormat: 'docx' });
  assert.deepEqual(rows.map(r => r.status), ['success', 'success', 'skipped']); assert.equal(warningCount, 1);
  assert.deepEqual(rows.map(r => r.count), [4, 1, 0]);
  assert.deepEqual(rows.map(r => r.outputName), ['正文-复敏.docx', '正文 (2)-复敏.docx', null]);
  const txt = inspect(join(out, rows[1].outputName)); assert.match(txt.text, /# 非标题/); assert.ok(txt.paragraphs >= 4);
  const again = await restoreArtifactBatch({ ...options, outputFormat: 'docx' }); assert.equal(again[0].code, 'OUTPUT_EXISTS');
  const old = await restoreArtifactBatch({ ...options, files: [files[1]] }); assert.equal(old[0].outputName, '正文-复敏.txt');
  assert.equal(await readFile(join(out, '正文-复敏.txt'), 'utf8'), '# 非标题\r\n第一段虚构王𠮷甲\r\n\r\n第二段');
  for (const target of [pub, internal]) await assert.rejects(restoreArtifactBatch({ ...options, outputDirectory: target, outputFormat: 'docx' }), { code: 'AGENT_DIRECTORY' });
  const bytes = await readFile(join(out, rows[0].outputName));
  await assert.rejects(saveWord([pub, internal], join(out, rows[0].outputName), bytes, () => {}), { code: 'OUTPUT_EXISTS' });
  await assert.rejects(saveWord([pub], join(out, 'wrong.txt'), bytes, () => {}), { code: 'OUTPUT_WRITE' });
  const abort = new AbortController(); abort.abort();
  await assert.rejects(prepareWordFile(files[0], root, abort.signal), { code: 'CASE_CHANGED' });
  assert.deepEqual(await Promise.all(files.map(f => readFile(f))), inputBytes);
});
