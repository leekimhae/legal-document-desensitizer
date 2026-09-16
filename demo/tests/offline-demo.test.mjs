import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const load = () => import('../../tools/demo/build-offline-demo.mjs');

test('offline HTML embeds its assets and authorizes only the exact embedded script', async () => {
  const { assembleOfflineHtml } = await load();
  const html = assembleOfflineHtml('document.title = "离线演示";', 'body { color: #123; }');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const digest = createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes(`script-src 'sha256-${digest}'`));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes('<html lang="zh-CN">'));
  assert.ok(html.includes('<div id="root"></div>'));
  assert.ok(html.includes('<style>body { color: #123; }</style>'));
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|type="module"/);
});

test('literal closing script markup cannot escape the standalone script', async () => {
  const { assembleOfflineHtml } = await load();
  const html = assembleOfflineHtml('const label = "</ScRiPt><script>alert(1)</script>";', 'body{}');
  assert.equal((html.match(/<\/script>/gi) ?? []).length, 1);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.equal(runInNewContext(`${script}; label;`, {}, { timeout: 1000 }), '</ScRiPt><script>alert(1)</script>');
  assert.ok(html.includes(createHash('sha256').update(script).digest('base64')));
});

test('Windows PowerShell packaging preserves Chinese paths with UTF-8 BOM', async () => {
  const script = await readFile(new URL('../../tools/demo/package-offline-demo.ps1', import.meta.url));
  assert.deepEqual([...script.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});

test('offline bundle rejects unresolved stylesheet dependencies and HTML breakouts', async () => {
  const { assembleOfflineHtml } = await load();
  for (const css of ['@import "font.css";', 'a{background:url(https://example.com/a.png)}',
    'a{background:url(./a.png)}', '</style><script>alert(1)</script>']) {
    assert.throws(() => assembleOfflineHtml('void 0;', css), /standalone/i);
  }
  assert.doesNotThrow(() => assembleOfflineHtml('void 0;', 'a{background:url(data:image/png;base64,AA==)}'));
});
