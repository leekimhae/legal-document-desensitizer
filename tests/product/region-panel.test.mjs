// The T06.5 image-region screen as markup: the engine's own previews, rendered
// through the real panel and graded from the markup it produced.
//
// This board's screen is graded statically rather than in an Electron window, and
// the reason is the claim being made.  The panel cannot paint a picture - it has
// no decoder - so what it contributes is *where it puts things*: the overlay
// rectangle it computes from a box, the offsets it highlights in a block's text,
// the four pixel counts it prints beside the page, and the fact that a document it
// cannot vouch for produces no screen at all.  All four are properties of the
// markup, so the markup is what is measured - and unlike a screenshot, a
// percentage that came out wrong is a failing assertion rather than a picture
// somebody has to notice.
//
// The panel is compiled here with the same JSX transform the application uses,
// against the source file, so the test fails if the panel stops compiling rather
// than only if it stops agreeing.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { regionBoxRect, sensitiveRegionPreviewSchema } from '../../desktop/shared/region-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const PANEL = 'desktop/renderer/src/ImageRegionPanel.tsx';
const OUT = join(root, 'artifacts', 'T06.5', 'panel');

function engine(requests) {
  const result = spawnSync(python, ['-B', 'tools/review/region_harness.py', 'regions'],
    { cwd: root, input: JSON.stringify({ requests }), encoding: 'utf8', windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
  assert.equal(result.status, 0, result.stderr);
  return Object.fromEntries(JSON.parse(result.stdout).results.map((answer) => [answer.id, answer]));
}

// The panel as the application compiles it: the stylesheet import is the only
// thing removed (a stylesheet is not part of a markup claim), and the shared
// imports are pointed at the real sources so the panel is rendered by the code
// that ships rather than by a copy of it.
async function compile() {
  const source = 'desktop/renderer/src/ImageRegionPanel.tsx';
  const url = (path) => pathToFileURL(join(root, path)).href;
  const prepared = (await readFile(join(root, source), 'utf8'))
    .replace(/^import '\.\/region\.css';$/m, '')
    .replaceAll("'../../shared/region-contract.ts'", `'${url('desktop/shared/region-contract.ts')}'`)
    .replaceAll("'../../shared/sensitive-contract.ts'", `'${url('desktop/shared/sensitive-contract.ts')}'`);
  assert.equal(prepared.includes("import './region.css'"), false);
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, source,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  await mkdir(OUT, { recursive: true });
  const written = join(OUT, 'ImageRegionPanel.mjs');
  await writeFile(written, code);
  return (await import(pathToFileURL(written).href)).ImageRegionPanel;
}

const answers = engine([
  { id: 'r1', case: 'r1' }, { id: 'r2', case: 'r2' }, { id: 'r3', case: 'r3' },
  { id: 'r4', case: 'r4' }, { id: 'w', case: 'w' },
]);
const previews = Object.fromEntries(Object.entries(answers)
  .filter(([, answer]) => answer.review).map(([id, answer]) => [id, answer.review]));
const panel = await compile();
const draw = (preview) => renderToStaticMarkup(createElement(panel, { preview }));

// The attributes a block of markup carries, without a DOM: the tests below read
// the panel's output the way a stylesheet would.
//
// `elementsWith` is handed a fragment that is already regex-ready, so the same
// helper serves "every element carrying this attribute" (`data-box-page`) and
// "the one element carrying this attribute with this value"
// (`data-block-id="p0001-b0001"`).  The trailing `=` belongs to the caller's
// fragment; adding one here would silently look for `attr="v"=` and find
// nothing, which is the failure mode this helper had on its first run.
const attributes = (markup, name) => [...markup.matchAll(new RegExp(`${name}="([^"]*)"`, 'g'))]
  .map((match) => match[1]);
const elementsWith = (markup, fragment) => [...markup.matchAll(new RegExp(`<[^>]*${fragment}[^>]*>`, 'g'))]
  .map((match) => match[0]);
// The text a rendered element contains, undone from React's text-node escaping,
// so a value can be compared with the string the engine measured.
const unescape = (text) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>')
  .replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
const highlighted = (markup, rowId) => {
  const needle = rowId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cut = new RegExp(`<mark[^>]*data-row-id="${needle}"[^>]*>([\\s\\S]*?)</mark>`).exec(markup);
  return cut ? unescape(cut[1]) : null;
};
// The text of the element carrying an attribute fragment, for the labels the
// screen prints rather than for the attributes themselves.
const labelled = (markup, fragment) => {
  const cut = new RegExp(`<[a-z]+[^>]*${fragment}[^>]*>([^<]*)</[a-z]+>`).exec(markup);
  return cut ? unescape(cut[1]) : null;
};
test('the panel draws the coordinates it was handed, page by page', () => {
  const markup = draw(previews.r1);
  assert.match(markup, /data-region-panel="preview"/);
  assert.match(markup, /data-region-version="sensitive-regions-v1"/);
  assert.match(markup, /data-region-fill="0,0,0,255"/);
  assert.equal(attributes(markup, 'data-region-publishable').join(), 'true');
  // The digest of what was shown travels with the screen, so the screen can be
  // tied back to the plan it came from.
  assert.equal(attributes(markup, 'data-region-digest')[0], previews.r1.regionDigest);
  const page = previews.r1.materials[0].pages[0];
  for (const block of page.blocks) {
    const drawn = elementsWith(markup, `data-block-id="${block.blockId}"`);
    assert.equal(drawn.length, 1, block.blockId);
    assert.match(drawn[0], new RegExp(`data-block-bbox="${block.bbox.join(',')}"`));
    assert.match(drawn[0], new RegExp(`data-block-covered="${block.rowIds.length}"`));
    // Where the block sits in the material's text: the other half of the
    // coordinate bridge, printed for the reader rather than kept in the arithmetic.
    assert.match(drawn[0], new RegExp(`data-block-text-start="${block.textStart}"`));
    assert.equal(labelled(markup, `data-block-span="${block.blockId}"`),
      `材料文本 [${block.textStart}, ${block.textStart + block.text.length})`);
  }
  // Every occurrence is offered with the offsets the engine measured, and the
  // value is in the block's own text at those offsets - which is what makes the
  // coordinates checkable by a reader rather than merely plausible.
  for (const occurrence of page.occurrences) {
    const block = page.blocks.find((entry) => entry.blockId === occurrence.blockId);
    const button = elementsWith(markup, `data-offset-row="${occurrence.rowId}"`);
    assert.equal(button.length, 1, occurrence.rowId);
    assert.match(button[0], new RegExp(`data-offset-ocr="${occurrence.ocrStart}-${occurrence.ocrEnd}"`));
    assert.match(button[0], new RegExp(`data-offset-bbox="${occurrence.bbox.join(',')}"`));
    assert.equal(markup.includes(occurrence.text), true, `${occurrence.rowId} shows its value`);
    // The offsets are not printed beside the text and left at that: the block's
    // own text is cut at exactly those offsets, so "偏移 11–29" and the highlighted
    // run are the same span of the same block, and a reader can check one against
    // the other instead of taking the number on trust.
    //
    // The two pairs of numbers are not the same numbers, and the assertion is what
    // keeps them apart.  `ocrStart`/`ocrEnd` index the material's text; the cut is
    // at `ocrStart - textStart`.  Reading the block with the material's offsets -
    // the panel's first version - marked `198503050039，` where the value was
    // `110101198503050039`, and produced a screen that looked entirely plausible.
    const marks = elementsWith(markup, `data-row-id="${occurrence.rowId}"`);
    assert.equal(marks.length, 1, `${occurrence.rowId} is highlighted once`);
    assert.match(marks[0], new RegExp(`data-ocr-start="${occurrence.ocrStart}"`));
    assert.match(marks[0], new RegExp(`data-ocr-end="${occurrence.ocrEnd}"`));
    assert.match(marks[0], new RegExp(`data-block-start="${occurrence.ocrStart - block.textStart}"`));
    assert.match(marks[0], new RegExp(`data-block-end="${occurrence.ocrEnd - block.textStart}"`));
    assert.equal(highlighted(markup, occurrence.rowId), occurrence.text,
      `${occurrence.rowId}: the highlighted run is the value at those offsets`);
    // And the subtraction lands inside the block, so the highlight is a span of
    // this block that exists - not a range that ran off the end of a short block.
    assert.ok(occurrence.ocrStart - block.textStart >= 0
      && occurrence.ocrEnd - block.textStart <= block.text.length,
    `${occurrence.rowId} fits inside ${block.blockId}`);
  }
  // The block with no occurrence is drawn and says so, rather than being dropped.
  const uncovered = page.blocks.filter((block) => block.rowIds.length === 0);
  assert.equal(uncovered.length, 1);
  assert.match(markup, /未被命中/);
});

test('the overlay rectangle is the coordinate, computed and not guessed', () => {
  for (const id of ['r1', 'r2', 'r4']) {
    const markup = draw(previews[id]);
    for (const material of previews[id].materials)
      for (const page of material.pages)
        for (const box of page.boxes) {
          const drawn = elementsWith(markup, `data-box-block="${box.blockId}"`);
          assert.ok(drawn.length >= 1, `${id}/${box.blockId}`);
          const rect = regionBoxRect(box.bbox, page.width, page.height);
          const element = drawn.find((candidate) => candidate.includes(`data-box-bbox="${box.bbox.join(',')}"`));
          assert.ok(element, `${id}: a box is drawn for every box measured`);
          for (const [side, permille] of [['left', rect.leftPermille], ['top', rect.topPermille],
            ['width', rect.widthPermille], ['height', rect.heightPermille]])
            // The rectangle is written as inline percentages of the page, so the
            // stylesheet cannot be the thing that decided where the box went.
            assert.match(element, new RegExp(`${side}:${permille / 10}%`),
              `${id}/${box.blockId} ${side}`);
          assert.match(element, new RegExp(`data-box-row-ids="${box.rowIds.join(' ')}"`));
        }
  }
  // The hitless page has no rectangle at all, and its picture is the page itself
  // rather than an overlay on nothing.
  const quiet = draw(previews.r3);
  assert.equal(elementsWith(quiet, 'data-box-page').length, 0);
  assert.equal(elementsWith(quiet, 'data-page-picture').length, 2, 'both pages are shown');
  assert.match(quiet, /data-page-moved="false"/);
  assert.equal(attributes(quiet, 'data-page-moved').join(), 'false,false');
});

test('the page is shown with the four counts that make "it really changed" checkable', () => {
  const markup = draw(previews.r1);
  const page = previews.r1.materials[0].pages[0];
  assert.match(markup, /data-page-verdict="pixels-changed"/);
  for (const [measure, value] of [['boxCount', page.output.boxCount],
    ['boxPixelCount', page.output.boxPixelCount], ['changedPixelCount', page.output.changedPixelCount],
    ['filledPixelCount', page.output.filledPixelCount],
    ['outsideChangedPixelCount', page.output.outsideChangedPixelCount],
    ['bytes', page.output.bytes]])
    assert.match(markup, new RegExp(`data-measure="${measure}">${value}<`), measure);
  assert.match(markup, /data-measure="reencoded">是</);
  // The digests are printed as a comparison, so "the picture moved" is something
  // the reader can see rather than something the panel asserts.  The file digest
  // is printed beside them and labelled as a record, not as the criterion.
  assert.match(markup, new RegExp(page.output.inputPixelSha256.slice(0, 12)));
  assert.match(markup, new RegExp(page.output.outputPixelSha256.slice(0, 12)));
  assert.match(markup, /判据是像素/);
  assert.match(markup, /src="data:image\/png;base64,/);
  // The fill's alpha is on screen: a translucent box would leave the value
  // readable, and the legend says which one this is.
  assert.match(markup, /alpha 255/);
});

test('an unfinished case lists its coordinates and shows no picture at all', () => {
  const markup = draw(previews.w);
  assert.match(markup, /data-region-publishable="false"/);
  assert.match(markup, /data-region-blocking="1"/);
  // The asymmetry, on screen.  The panel shows one material at a time, so the
  // evidence that nothing was dropped is the document's own account of itself:
  // every material, every page and every box is still counted, and the plan still
  // says how many pixels it intended to cover - 2688 planned, 0 changed, because
  // a case with an undecided row publishes no picture rather than a half-covered
  // one.
  const totals = previews.w.stats;
  assert.match(markup, new RegExp(`${totals.materialCount} 份材料 · ${totals.pageCount} 页 · `
    + `${totals.blockCount} 个识别区块 · ${totals.occurrenceCount} 处命中 · ${totals.boxCount} 个遮框 · `
    + `计划遮盖 ${totals.plannedBoxPixelCount} 个像素，实际改动 ${totals.changedPixelCount} 个`));
  assert.equal(attributes(markup, 'data-region-document').length, 3);
  // Each material is named with its own page and box count, so the two that are
  // not on screen are still on the screen's account.
  for (const material of previews.w.materials)
    assert.equal(markup.includes(`${material.pages.length} 页 · `
      + `${material.pages.reduce((sum, page) => sum + page.boxes.length, 0)} 个遮框`), true,
    material.documentId);
  // ...and the material that is on screen still carries its box and its offsets.
  const shown = previews.w.materials[0];
  const page = shown.pages[0];
  assert.equal(attributes(markup, 'data-box-block').length, page.boxes.length);
  assert.equal(attributes(markup, 'data-box-row-ids').join(),
    page.boxes.map((box) => box.rowIds.join(' ')).join());
  for (const occurrence of page.occurrences) {
    assert.equal(elementsWith(markup, `data-offset-row="${occurrence.rowId}"`).length, 1, occurrence.rowId);
    assert.equal(highlighted(markup, occurrence.rowId), occurrence.text);
  }
  // ...and not one page of it has a picture.
  assert.equal(elementsWith(markup, 'data-page-picture').length, 0);
  assert.equal(elementsWith(markup, 'data-page-withheld').length, shown.pages.length);
  assert.equal(attributes(markup, 'data-page-moved').join(), new Array(shown.pages.length).fill('false').join());
  assert.equal(attributes(markup, 'data-page-refusal').join(), 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE');
  // The row that is still undecided is named on screen, and it is a row of a
  // material other than the one being shown - which is why the refusal is the
  // document's and not the page's.
  assert.match(markup, /未定论/);
  assert.equal(shown.documentId === 'w3', false);
  assert.equal(previews.w.blockingRowIds.some((rowId) => rowId.startsWith('w1#')), false);
});

test('a document the panel cannot vouch for produces no screen, not half of one', () => {
  // One falsified identity is enough: a box that is no longer its block's
  // rectangle.  The refusal is the layer's own word for it, and the markup
  // carries no page, no count and no value - a refusal that quoted what it
  // refused to draw would be showing it.
  const broken = structuredClone(previews.r4);
  broken.materials[0].pages[0].boxes[0].bbox = [9, 20, 96, 32];
  assert.equal(sensitiveRegionPreviewSchema.safeParse(broken).success, false);
  const markup = draw(broken);
  assert.match(markup, /data-region-panel="refused"/);
  assert.match(markup, /data-region-refusal="SENSITIVE_REGION_INPUT_INVALID"/);
  assert.equal(elementsWith(markup, 'data-page-picture').length, 0);
  assert.equal(elementsWith(markup, 'data-box-block').length, 0);
  assert.equal(elementsWith(markup, 'data-offset-row').length, 0);
  for (const occurrence of previews.r4.materials[0].pages[0].occurrences)
    assert.equal(markup.includes(occurrence.text), false, 'a refusal does not quote what it refused');
  for (const input of [null, undefined, {}, 'nonsense', []])
    assert.match(draw(input), /data-region-panel="refused"/, JSON.stringify(input));
});

test('the screen says what it is and what it is not', () => {
  const markup = draw(previews.r4);
  // The reader is told that the original page is not in this document, so nobody
  // reads the overlay on the produced page as an overlay on the original.
  assert.match(markup, /原文图片不随本文件下发/);
  assert.match(markup, /遮框画在引擎产出的那一页上/);
  // And that this layer does not decide anything: the acts live elsewhere.
  assert.match(markup, /本面板不代为处置/);
  // The coverage percentage comes from the rectangles, and the numbers on screen
  // are the document's own statistics rather than the panel's arithmetic.
  assert.equal(attributes(markup, 'data-region-coverage').length, 1);
  const coverage = Number(attributes(markup, 'data-region-coverage')[0]);
  const areas = previews.r4.materials.flatMap((material) => material.pages)
    .reduce((total, page) => total
      + page.boxes.reduce((sum, box) => sum
        + (box.bbox[2] - box.bbox[0]) * (box.bbox[3] - box.bbox[1]), 0), 0);
  const pixels = previews.r4.materials.flatMap((material) => material.pages)
    .reduce((total, page) => total + page.width * page.height, 0);
  assert.equal(coverage, Math.round(1000 * areas / pixels));
  // A document selector: the panel shows one material at a time, and says which
  // ones there are.
  assert.equal(attributes(markup, 'data-region-document').length, previews.r4.materials.length);
  const wide = draw(previews.w);
  assert.equal(attributes(wide, 'data-region-document').length, 3);
});
