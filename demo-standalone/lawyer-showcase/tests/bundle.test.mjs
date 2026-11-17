import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const load = async () => {
  const module = await import('../../../tools/demo/build-lawyer-showcase.mjs').catch(() => ({}));
  assert.equal(typeof module.assembleShowcaseHtml, 'function', 'The showcase assembler must exist.');
  return module;
};
const template = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><!-- SHOWCASE_STYLE --></head><body><div id="app"></div><!-- SHOWCASE_SCRIPT --></body></html>';

test('delivered HTML embeds its assets and blocks outgoing connections with a pinned script', async () => {
  const { assembleShowcaseHtml } = await load();
  const html = assembleShowcaseHtml(template, 'globalThis.demo = "虚构案例";', 'body{color:#003452}');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const digest = createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes(`script-src 'sha256-${digest}'`));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("default-src 'none'"));
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|type="module"|SHOWCASE_STYLE|SHOWCASE_SCRIPT/);
  assert.ok(html.includes('<style>body{color:#003452}</style>'));
});

test('the build CLI runs from the user workspace path even when it is a directory junction', () => {
  const output = execFileSync(process.execPath, [join(process.cwd(), 'tools/demo/build-lawyer-showcase.mjs'), '--help'], { encoding: 'utf8', windowsHide: true });
  assert.match(output, /build-lawyer-showcase/);
});

test('synthetic case text cannot terminate the inline script and preserves its literal value', async () => {
  const { assembleShowcaseHtml } = await load();
  const html = assembleShowcaseHtml(template, 'globalThis.sample = "</ScRiPt><script>window.bad=1</script>";', 'body{}');
  assert.equal((html.match(/<\/script>/gi) ?? []).length, 1);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const context = {};
  runInNewContext(script, context, { timeout: 1000 });
  assert.equal(context.sample, '</ScRiPt><script>window.bad=1</script>');
});

test('assembler refuses unresolved resources, CSS HTML breakouts and ambiguous templates', async () => {
  const { assembleShowcaseHtml } = await load();
  for (const css of ['@import "font.css";', 'p{background:url(https://example.com/x.png)}', 'p{background:url(./x.png)}', '</style><script>bad()</script>']) {
    assert.throws(() => assembleShowcaseHtml(template, 'void 0;', css));
  }
  assert.throws(() => assembleShowcaseHtml(template.replace('<!-- SHOWCASE_SCRIPT -->', ''), 'void 0;', ''));
  assert.throws(() => assembleShowcaseHtml(template + '<!-- SHOWCASE_SCRIPT -->', 'void 0;', ''));
  assert.doesNotThrow(() => assembleShowcaseHtml(template, 'void 0;', 'p{background:url(data:image/png;base64,AA==)}'));
});

test('delivery rejects unexpected files instead of including private residue in the ZIP', async () => {
  const { refreshManifest } = await load();
  const outputDir = await mkdtemp(join(tmpdir(), 'lawyer-residue-'));
  try {
    await writeFile(join(outputDir, 'private-notes.txt'), 'must never ship');
    await assert.rejects(refreshManifest(outputDir), /Unexpected delivery file/);
    await rm(join(outputDir, 'private-notes.txt'));
    await mkdir(join(outputDir, '截图备份'));
    await writeFile(join(outputDir, '截图备份', 'personal.png'), 'must never ship');
    await assert.rejects(refreshManifest(outputDir), /Unexpected delivery file/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('an empty delivery cannot receive a valid manifest or be packaged', async () => {
  const { refreshManifest } = await load();
  const outputDir = await mkdtemp(join(tmpdir(), 'lawyer-missing-entry-'));
  try {
    await assert.rejects(refreshManifest(outputDir), /Missing delivery file/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('a directory containing only a foreign manifest is refused before building', async () => {
  const { buildShowcase } = await load();
  const outputDir = await mkdtemp(join(tmpdir(), 'lawyer-foreign-manifest-'));
  try {
    await writeFile(join(outputDir, 'manifest.json'), JSON.stringify({ task: 'OTHER-TASK' }));
    await assert.rejects(buildShowcase({ outputDir }), /foreign delivery/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('production build is standalone with honest instructions, current synthetic output and verified hashes', async () => {
  const { buildShowcase, entryName } = await load();
  assert.equal(typeof buildShowcase, 'function');
  const outputDir = await mkdtemp(join(tmpdir(), '律师 离线展示构建-'));
  try {
    await buildShowcase({ outputDir });
    const html = await readFile(join(outputDir, entryName), 'utf8');
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|type="module"|https?:\/\//);
    assert.match(html, /虚构/);
    assert.match(html, /app-shell soft-cards-shell/, 'The showcase must use the current desktop shell.');
    const manifest = JSON.parse(await readFile(join(outputDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.realCaseProcessing, false);
    assert.equal(manifest.entry, entryName);
    for (const name of ['desktop/renderer/src/App.tsx', 'desktop/renderer/src/styles.css', 'desktop/renderer/src/shell-model.ts']) {
      const bytes = await readFile(fileURLToPath(new URL(`../../../${name}`, import.meta.url)));
      assert.equal(manifest.uiBasisSha256?.[name], createHash('sha256').update(bytes).digest('hex'), 'The UI basis must be bound to the actual desktop source.');
    }
    assert.ok(manifest.files.length >= 5);
    for (const item of manifest.files) {
      assert.ok(!item.name.includes('..'));
      const bytes = await readFile(join(outputDir, item.name));
      assert.equal(bytes.length, item.bytes);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256);
    }
    const instructions = await readFile(join(outputDir, '使用说明.txt'), 'utf8');
    assert.match(instructions, /解压/);
    assert.match(instructions, /虚构/);
    assert.match(instructions, /模拟/);
    const sample = await readFile(join(outputDir, '示例成果', '虚构案件_脱敏稿示例.txt'), 'utf8');
    assert.match(sample, /虚构/);
    assert.doesNotMatch(sample, /周明/);
    assert.ok((await readdir(outputDir)).includes(entryName));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('packaging refuses source drift instead of relabelling an old HTML build', async () => {
  const { buildShowcase, refreshManifest } = await load();
  const temp = await mkdtemp(join(tmpdir(), 'lawyer-source-drift-'));
  const sourceDirectory = join(temp, 'source');
  const outputDir = join(temp, 'delivery');
  try {
    await mkdir(sourceDirectory);
    for (const name of ['index.html', 'styles.css', 'model.mjs', 'app.mjs']) {
      const source = fileURLToPath(new URL(`../${name}`, import.meta.url));
      await writeFile(join(sourceDirectory, name), await readFile(source));
    }
    await buildShowcase({ outputDir, sourceDirectory });
    const stylesheet = await readFile(join(sourceDirectory, 'styles.css'), 'utf8');
    await writeFile(join(sourceDirectory, 'styles.css'), stylesheet + '\n/* changed after build */');
    await assert.rejects(refreshManifest(outputDir, { sourceDirectory }), /Source changed after build/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
