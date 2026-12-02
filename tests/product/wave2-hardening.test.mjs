import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { CaseSessionRegistry } from '../../desktop/electron/case/session-registry.ts';
import { restoreArtifactBatch } from '../../desktop/electron/restore/batch.ts';
import { createProjectHandler } from '../../desktop/electron/workspace/projects-controller.ts';
import { WorkspaceStore } from '../../desktop/electron/workspace/workspace-store.ts';
import { editManualWords, emptyWordList, pendingManualWords } from '../../desktop/renderer/src/manual-word-list.ts';

const REPO = resolve(import.meta.dirname, '..', '..');
const PYTHON = join(REPO, '.runtime', 'paddleocr-cpu', 'python', 'python.exe');

test('P0-9: DOCX w:vanish and HTML CSS-hidden remarks are excluded from extracted text', () => {
  const script = `
import io, sys, zipfile
sys.path.insert(0, r'${join(REPO, 'python-core').replaceAll('\\', '\\\\')}')
from desensitizer_core.docx_ooxml import docx_to_html
from desensitizer_core.paddle_documents import structured_text

buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w') as z:
    z.writestr('[Content_Types].xml', '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>''')
    z.writestr('_rels/.rels', '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>''')
    z.writestr('word/document.xml', '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:r><w:t>公开条款正文</w:t></w:r>
      <w:r><w:rPr><w:vanish/></w:rPr><w:t>绝密内部谈判底价</w:t></w:r>
      <w:r><w:rPr><w:specVanish/></w:rPr><w:t>隐藏批注备忘</w:t></w:r>
    </w:p>
  </w:body>
</w:document>''')

docx_html = docx_to_html(buf.getvalue())
assert '公开条款正文' in docx_html, docx_html
assert '绝密内部谈判底价' not in docx_html, docx_html
assert '隐藏批注备忘' not in docx_html, docx_html

html_bytes = '''<html><body>
  <p>正常合同条款</p>
  <p style="display: none">律师内部隐藏备注A</p>
  <span style="visibility:hidden">律师内部隐藏备注B</span>
  <div style="opacity: 0">律师内部隐藏备注C</div>
  <div style="font-size:0px">律师内部隐藏备注D</div>
</body></html>'''.encode('utf-8')
md = structured_text(html_bytes, 'html')[0]
assert '正常合同条款' in md, md
for secret in ('律师内部隐藏备注A', '律师内部隐藏备注B', '律师内部隐藏备注C', '律师内部隐藏备注D'):
    assert secret not in md, md
print('OK')
`;
  const res = spawnSync(PYTHON, ['-B', '-c', script], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(res.stdout.trim(), 'OK');
});

test('P1-9: CaseSessionRegistry.retryReclaim resets #switching so subsequent switchTo succeeds', async () => {
  const registry = new CaseSessionRegistry();
  let allowReclaim = false;
  registry.join(() => {}, async () => allowReclaim);

  const first = await registry.switchTo('case-a', { prepare: async () => {} });
  assert.equal(first.ok, false);
  assert.equal(first.code, 'ISOLATION_REQUIRED');
  assert.equal(registry.snapshot().state, 'blocked');

  allowReclaim = true;
  const recovered = await registry.retryReclaim();
  assert.equal(recovered, true);
  assert.equal(registry.snapshot().state, 'open');

  const second = await registry.switchTo('case-b', { prepare: async () => {} });
  assert.equal(second.ok, true);
  assert.equal(registry.snapshot().workspaceId, 'case-b');
});

test('P1-4: editManualWords remove-many removes only succeeded words and keeps failed ones with categories', () => {
  let state = editManualWords(emptyWordList, { kind: 'input', value: '张三、甲公司、13800138000' });
  state = editManualWords(state, { kind: 'category', text: '甲公司', categoryId: 'organization' });
  assert.equal(pendingManualWords(state).length, 3);

  const next = editManualWords(state, { kind: 'remove-many', values: ['张三'] });
  const remaining = pendingManualWords(next);
  assert.deepEqual(remaining.map(item => [item.text, item.categoryId]), [
    ['甲公司', 'organization'],
    ['13800138000', 'phone'],
  ]);
});

test('P1-8: restoreArtifactBatch disambiguates same-basename files across subfolders instead of skipping', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wave2-batch-'));
  try {
    const publishRoot = join(root, 'publish');
    const dirA = join(root, 'input', 'a');
    const dirB = join(root, 'input', 'b');
    const outDir = join(root, 'out');
    await mkdir(publishRoot, { recursive: true });
    await mkdir(dirA, { recursive: true });
    await mkdir(dirB, { recursive: true });
    await mkdir(outDir, { recursive: true });
    const fileA = join(dirA, '意见书.txt');
    const fileB = join(dirB, '意见书.txt');
    await writeFile(fileA, '甲方【姓名1】同意', 'utf8');
    await writeFile(fileB, '乙方【姓名1】确认', 'utf8');

    const reports = await restoreArtifactBatch({
      files: [fileA, fileB],
      outputDirectory: outDir,
      publishRoots: [publishRoot],
      installRoot: REPO,
      pairs: [['【姓名1】', '张三']],
      check: () => {},
      confirmMismatch: async () => true,
    });
    assert.equal(reports.length, 2);
    assert.equal(reports[0].status, 'success');
    assert.equal(reports[1].status, 'success');
    assert.equal(reports[0].outputName, '意见书-复敏.txt');
    assert.equal(reports[1].outputName, '意见书 (2)-复敏.txt');
    assert.equal(await readFile(join(outDir, '意见书-复敏.txt'), 'utf8'), '甲方张三同意');
    assert.equal(await readFile(join(outDir, '意见书 (2)-复敏.txt'), 'utf8'), '乙方张三确认');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('P1-5: project copy-directory reports failure when clipboard copy fails', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wave2-copy-'));
  try {
    const internalRoot = join(root, 'internal');
    const publishParent = join(root, 'publish');
    await mkdir(internalRoot, { recursive: true });
    await mkdir(publishParent, { recursive: true });
    const store = new WorkspaceStore(internalRoot, '0.1.0');
    const created = await store.create(publishParent, '复制校验案');
    const handler = createProjectHandler({
      store,
      workspace: {
        cancelActive() {},
        currentWorkspace: () => created,
        clearWorkspace: () => null,
        handle: async () => { throw new Error('unused'); },
      },
      copyText: async () => { throw new Error('CLIPBOARD_WRITE_FAILED'); },
      confirmRemove: async () => false,
    });
    const res = await handler({
      protocolVersion: 1,
      requestId: randomUUID(),
      action: 'copy-directory',
      workspaceId: created.workspaceId,
    });
    assert.equal(res.ok, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('P0-5: portable launcher strips ELECTRON_RENDERER_URL and window locks production trusted origin', async () => {
  const launcher = await readFile(join(REPO, 'tools', 'portable', 'portable-start.mjs'), 'utf8');
  assert.match(launcher, /delete environment\.ELECTRON_RENDERER_URL/);
  assert.match(launcher, /CASE_REDACTOR_PORTABLE:\s*'1'/);
  const windowSrc = await readFile(join(REPO, 'desktop', 'electron', 'window.ts'), 'utf8');
  assert.match(windowSrc, /title:\s*'材料脱敏助手'/u);
  assert.match(windowSrc, /CASE_REDACTOR_PORTABLE/);
  assert.match(windowSrc, /app\.isPackaged/);
});

test('Wave 3 P2 polish: launcher writes missing-runtime Chinese error to stderr, StepGuide matches Step 05 controls, and RecognitionPanel bounds cache', async () => {
  const launcher = await readFile(join(REPO, 'tools', 'portable', 'portable-start.mjs'), 'utf8');
  assert.match(launcher, /process\.stderr\.write\(message\)/);
  const guide = await readFile(join(REPO, 'desktop', 'renderer', 'src', 'StepGuide.tsx'), 'utf8');
  assert.match(guide, /选择多个文件（可多选）/);
  assert.match(guide, /选择产物文件夹/);
  const recognition = await readFile(join(REPO, 'desktop', 'renderer', 'src', 'recognition-cache.ts'), 'utf8');
  assert.match(recognition, /RECOGNITION_CACHE_LIMIT\s*=\s*16/);
  assert.match(recognition, /export function clearRecognitionCache/);
});
