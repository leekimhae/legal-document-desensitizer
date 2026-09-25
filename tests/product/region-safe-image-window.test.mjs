import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';

const python = '.runtime/python/python.exe';
const script = `import base64,json,sys
sys.dont_write_bytecode=True
sys.path[:0]=['python-core','python-core/tests']
from test_final_regions import case
from desensitizer_core.sensitive import regions
materials,receipt,decision,manual=case()
plan=regions.plan_final_regions(materials,receipt,decision,manual)
page=regions._materials(materials)[0]['pages'][0]
painted=regions.paint_final_page(page,base64.b64decode(materials[0]['pages'][0]['image']),plan['materials'][0]['pages'][0]['boxes'])
print(json.dumps({'raw':materials[0]['pages'][0]['image'],'safe':painted['image'],
  'page':plan['materials'][0]['pages'][0],'output':painted},ensure_ascii=False))`;

test('the mounted image view receives the painted PNG and the final decision boxes only', {
  skip: !existsSync(python),
}, async () => {
  const root = resolve('.');
  const run = spawnSync(python, ['-B', '-c', script], { cwd: root,
    encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  assert.equal(run.status, 0, run.stderr);
  const sample = JSON.parse(run.stdout);
  assert.notEqual(sample.raw, sample.safe);
  const source = 'desktop/renderer/src/ImageRegionPanel.tsx';
  const url = (path) => pathToFileURL(join(root, path)).href;
  const prepared = (await readFile(join(root, source), 'utf8'))
    .replace(/^import '\.\/region\.css';$/m, '')
    .replaceAll("'../../shared/region-contract.ts'", `'${url('desktop/shared/region-contract.ts')}'`)
    .replaceAll("'../../shared/sensitive-contract.ts'", `'${url('desktop/shared/sensitive-contract.ts')}'`);
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  const out = join(root, 'artifacts', 'WB-03', 'region-panel');
  await mkdir(out, { recursive: true });
  const compiled = join(out, 'ImageRegionSafePage.mjs');
  await writeFile(compiled, code);
  const { VerifiedSafePage } = await import(pathToFileURL(compiled).href);
  const markup = renderToStaticMarkup(createElement(VerifiedSafePage,
    { page: sample.page, output: { ...sample.output, sha256: sample.output.outputSha256 },
      image: sample.safe }));
  assert.match(markup, /data-verified-safe-page="1"/);
  assert.match(markup, /data-safe-picture="1"/);
  assert.ok(markup.includes(`data:image/png;base64,${sample.safe}`));
  assert.ok(!markup.includes(sample.raw));
  for (const box of sample.page.boxes)
    assert.ok(markup.includes(`data-safe-box="${box.blockId}"`));
  assert.match(markup, /框外变化 0 像素/);
});
