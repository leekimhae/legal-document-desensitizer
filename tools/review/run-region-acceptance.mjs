// Acceptance for the image-region review (T06.5).
//
//   node tools/review/run-region-acceptance.mjs
//
// The task's sentence is "show the OCR coordinates, the occlusion boxes and the
// output preview, and forbid changing the text without changing the picture", and
// every clause of it is measured here against something other than the
// implementation that produced it.
//
// **The coordinates are shown** is measured twice over.  The boxes are re-derived
// by the sweep from the recognised text and the findings list rather than read
// out of the plan, and the overlay geometry the panel lays out from is computed
// in both languages from the same rectangles - so a box that is right in Python
// and wrong on screen is a failing check rather than a rendering detail.
//
// **The picture really changed** is measured on the pixels, never on the file.
// The sweep reads the produced pages back with its own reader and requires every
// pixel inside every box to be the fill and nothing outside to have moved, and
// this file requires the same statement to be *enforced* by the shared contract:
// every preview the engine produced has to parse, and a table of falsified
// previews - a box detached from its block, a covered value with no box, a page
// with no box that was re-encoded, an unfinished case that produced a picture -
// has to be refused by it.  A refinement nobody ever feeds a lie is a comment.
//
// **Forbidding the text-only change** is measured as a mutation.  The painter is
// turned into the identity, then into one that fills the whole scanline, and the
// two guard codes that exist for exactly those two mistakes are required to fire
// by name - so "the guard is load-bearing" is an observation rather than a
// promise.  The remaining mutations, each declared in advance with the checks it
// is expected to break, are applied one at a time; the set of failing checks has
// to be *exactly* the one that was named, and one control mutation rewrites a
// comment and must leave the sweep green.  Both kinds of surprise are reported
// rather than absorbed: a mutation that also breaks a check nobody predicted is
// not evidence for the predicted one, and a predicted check that stays green is a
// claim the probe did not actually test.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_REGION_GUARD_CODES, SENSITIVE_REGIONS_VERSION, regionBoxRect,
  regionCoveragePermille, sensitiveRegionContract, sensitiveRegionPreviewSchema,
} from '../../desktop/shared/region-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T06.5');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const PYTHON_ENV = { ...process.env, PYTHONIOENCODING: 'utf-8' };
const ENGINE = 'python-core/desensitizer_core/sensitive/regions.py';
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const harness = (command, input) => spawnSync(PYTHON, ['-B', 'tools/review/region_harness.py', command],
  { cwd: REPO, env: PYTHON_ENV, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
// A subprocess's own last line, with any absolute path taken back out of it.  These
// strings become a check's `detail`, and this artifact is required to leak no path:
// the tools that ran on this machine are not exempt from that rule just because
// they were the ones running it.
const lastLine = (result) => (result.stderr || result.stdout).split('\n')
  .filter(Boolean).slice(-1).join(' ').replace(/[A-Za-z]:[\\/][^\s"')]*/g, '<path>');
// Read as text and hash the text, the way every other acceptance file in this
// repository binds its sources: reading the bytes back as `binary` first would
// hash the byte string instead, which is a different number for every file with
// any non-ASCII in it.
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');

// --- the engine's own unit suite and sweep ---------------------------------
const unit = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
  '-p', 'test_sensitive_regions.py'], { cwd: join(REPO, 'python-core'), env: PYTHON_ENV, encoding: 'utf8' });
record('the-engine-unit-suite-passes', unit.status === 0, lastLine(unit));

const sweepRun = harness('sweep');
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {} };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 28, `${sweep.checks?.length ?? 0} checks`);

// The fixture itself is bound: the corpus the sweep grades is required to be what
// its generator produces, so a picture edited by hand cannot pass as a fixture.
const fixture = spawnSync(process.execPath, ['tools/review/make-region-fixtures.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-fixture-is-what-its-generator-produces', fixture.status === 0, lastLine(fixture));

// --- the two languages, on the same cases ----------------------------------
// Every request carries a case name or explicit materials plus an optional
// damage, so one process answers the whole table and the TypeScript side is
// handed byte-for-byte what the engine produced.
const REQUESTS = [
  { id: 'r1', case: 'r1' }, { id: 'r2', case: 'r2' }, { id: 'r3', case: 'r3' },
  { id: 'r4', case: 'r4' }, { id: 'w', case: 'w' },
  // One per damage, so the whole refusal vocabulary travels rather than being a
  // list both files merely name.
  { id: 'dropped-material', case: 'w', damage: 'drop-a-material' },
  { id: 'tampered-offset', case: 'r1', damage: 'tamper-an-offset' },
  { id: 'relabelled-receipt', case: 'r1', damage: 'relabel-the-receipt' },
  { id: 'claims-resolved', case: 'r1', damage: 'claim-the-case-is-resolved' },
  { id: 'outside-the-basic-plane', case: 'r1', damage: 'use-a-character-outside-the-basic-plane' },
  { id: 'corrupt-image', case: 'r1', damage: 'corrupt-an-image' },
  { id: 'split-value', case: 'split-value', damage: 'split-value' },
];
const answered = harness('regions', JSON.stringify({ requests: REQUESTS }));
if (answered.status !== 0) throw Error(`region harness failed: ${lastLine(answered)}`);
const results = answered.status === 0 ? JSON.parse(answered.stdout).results : [];
const produced = results.filter((result) => result.review !== null);
const refused = results.filter((result) => result.review === null);
const unparseable = [];
for (const result of produced) {
  const parsed = sensitiveRegionPreviewSchema.safeParse(result.review);
  if (!parsed.success)
    unparseable.push(`${result.id}: ${String(parsed.error.issues[0]?.message)}`);
}
record('every-preview-the-engine-produced-satisfies-the-shared-contract',
  produced.length === 5 && unparseable.length === 0,
  unparseable.length ? unparseable.join(' | ')
    : `${produced.length} 份引擎产物逐份通过共享契约；${refused.length} 份具名拒绝：`
      + refused.map((result) => `${result.id}→${result.error}`).join('、'));
Object.assign(MEASUREMENTS, {
  previewsParsed: produced.length, previewsRefused: refused.length,
  refusalCodes: Object.fromEntries(refused.map((result) => [result.id, result.error])),
});

// The refusals, both directions: every code the layer can raise is reached by
// some input above, and the same input is refused by the same name again when
// asked twice - a refusal that is not reproducible is a coin toss.
const AGAIN = harness('regions', JSON.stringify({ requests: REQUESTS }));
if (AGAIN.status !== 0) throw Error(`region harness repeat failed: ${lastLine(AGAIN)}`);
const again = AGAIN.status === 0
  ? Object.fromEntries(JSON.parse(AGAIN.stdout).results.map((result) => [result.id, result.error])) : {};
const stable = Object.fromEntries(results.map((result) => [result.id, result.error]));
record('the-same-input-is-refused-by-the-same-name-twice',
  JSON.stringify(stable) === JSON.stringify(again) && refused.length >= 6,
  Object.entries(stable).filter(([, code]) => code).map(([id, code]) => `${id}→${code}`).join('、'));

// The contract is a rule rather than a description: falsify one identity at a
// time and it has to refuse.  Each entry names the thing it breaks, and carries
// the preview it is applied to - the checks about a page with no box need a
// document that has one, and `r4` has none.
const previews = Object.fromEntries(produced.map((result) => [result.id, result.review]));
const FALSIFIED = [
  ['a covered occurrence with no box', previews.r4, (preview) => { preview.materials[0].pages[0].boxes.pop(); }],
  ['a box detached from its block', previews.r4, (preview) => { preview.materials[0].pages[0].boxes[0].blockId = 'p0001-b0003'; }],
  ['a box where the block is not', previews.r4, (preview) => { preview.materials[0].pages[0].boxes[0].bbox = [9, 20, 96, 32]; }],
  ['a degenerate box', previews.r4, (preview) => { preview.materials[0].pages[0].boxes[0].bbox = [8, 20, 8, 32]; }],
  ['two boxes over the same pixels', previews.r4, (preview) => {
    const page = preview.materials[0].pages[0];
    page.boxes.push(structuredClone(page.boxes[0]));
  }],
  ['coordinates that point beside the value', previews.r4, (preview) => { preview.materials[0].pages[0].occurrences[0].ocrStart += 2; }],
  // The coordinate bridge, in both of its halves.  Reading the block's text with
  // the material's offsets - which the panel did before the block declared where it
  // begins - marks a run that is not the value while every number on screen still
  // looks reasonable, so both halves have to be refused rather than one.
  ['a block that begins somewhere else in the text', previews.r4, (preview) => {
    preview.materials[0].pages[0].blocks[0].textStart += 1;
  }],
  ['a block whose text is not the text at its own place', previews.r4, (preview) => {
    const block = preview.materials[0].pages[0].blocks[0];
    block.text = `${block.text.slice(0, -1)}X`;
  }],
  ['an occurrence that runs past the end of its own block', previews.r4, (preview) => {
    const occurrence = preview.materials[0].pages[0].occurrences[1];
    occurrence.ocrEnd += 2;
    occurrence.text = preview.materials[0].text.slice(occurrence.ocrStart, occurrence.ocrEnd);
  }],
  ['a box over a picture that did not move', previews.r4, (preview) => {
    const page = preview.materials[0].pages[0];
    page.output.outputPixelSha256 = page.output.inputPixelSha256;
  }],
  ['a box that changed no pixel', previews.r4, (preview) => { preview.materials[0].pages[0].output.changedPixelCount = 0; }],
  ['a hitless page that was re-encoded', previews.r3, (preview) => { preview.materials[0].pages[0].output.reencoded = true; }],
  ['a hitless page whose file changed', previews.r3, (preview) => { preview.materials[0].pages[0].output.outputSha256 = 'a'.repeat(64); }],
  ['pixels moved outside the boxes', previews.r4, (preview) => { preview.materials[0].pages[0].output.outsideChangedPixelCount = 1; }],
  ['a fill that only half covers its box', previews.r4, (preview) => { preview.materials[0].pages[0].output.filledPixelCount -= 1; }],
  ['a translucent fill', previews.r4, (preview) => { preview.fill = [0, 0, 0, 128]; }],
  ['a statistic that is not the sum of what it counts', previews.r4, (preview) => { preview.stats.changedPixelCount += 1; }],
  ['an unfinished case that produced a picture anyway', previews.r4, (preview) => {
    preview.publishable = false;
    preview.blockingRowIds = ['r4#r4:43'];
    preview.refusalCode = 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE';
    preview.stats.blockingCount = 1;
  }],
  ['a key the layer does not have', previews.r4, (preview) => { preview.materials[0].pages[0].output.rawValue = '张三'; }],
];
const uncaught = [];
for (const [name, source, falsify] of FALSIFIED) {
  const copy = structuredClone(source);
  falsify(copy);
  if (sensitiveRegionPreviewSchema.safeParse(copy).success) uncaught.push(name);
}
record('the-shared-contract-refuses-every-falsified-preview',
  uncaught.length === 0 && FALSIFIED.length >= 14
  && sensitiveRegionPreviewSchema.safeParse(previews.r4).success
  && sensitiveRegionPreviewSchema.safeParse(previews.r3).success,
  uncaught.length ? `没有被拒：${uncaught.join('、')}`
    : `${FALSIFIED.length} 种被咬坏的产物逐种被共享契约拒绝，同一批诚实产物被接受`);

// The overlay geometry, in both languages.  Python computes the same permille
// with the formula *stated* rather than with its own `round` - bankers' rounding
// would disagree with `Math.round` on a tie, and the panel and the engine have to
// put the box in the same place at every zoom, not merely usually.
const geometry = produced.flatMap((result) => result.review.materials.flatMap((material) =>
  material.pages.flatMap((page) => page.boxes.map((box) => ({ case: result.id,
    width: page.width, height: page.height, bbox: box.bbox })))));
const PERMILLE_SCRIPT = `import json,sys
boxes = json.load(sys.stdin)
print(json.dumps([{'left': int(1000 * b['bbox'][0] / b['width'] + 0.5),
  'top': int(1000 * b['bbox'][1] / b['height'] + 0.5),
  'width': int(1000 * (b['bbox'][2] - b['bbox'][0]) / b['width'] + 0.5),
  'height': int(1000 * (b['bbox'][3] - b['bbox'][1]) / b['height'] + 0.5)} for b in boxes]))`;
const theirs = spawnSync(PYTHON, ['-B', '-c', PERMILLE_SCRIPT],
  { cwd: REPO, env: PYTHON_ENV, encoding: 'utf8', input: JSON.stringify(geometry) });
const ours = geometry.map((entry) => {
  const rect = regionBoxRect(entry.bbox, entry.width, entry.height);
  return { left: rect.leftPermille, top: rect.topPermille,
    width: rect.widthPermille, height: rect.heightPermille };
});
// The two lists are compared as data rather than as text: `json.dumps` puts a
// space after each colon, and a check that went red because two implementations
// format JSON differently would be measuring whitespace instead of geometry.
const theirRects = theirs.status === 0 ? JSON.parse(theirs.stdout) : null;
record('the-overlay-geometry-is-the-same-formula-in-both-languages',
  theirRects !== null && geometry.length >= 8
  && JSON.stringify(ours) === JSON.stringify(theirRects),
  `两个语言对 ${geometry.length} 个框算出同一组千分比矩形（半进位，不交给各语言的 round）`);

const coverage = produced.map((result) =>
  ({ id: result.id, permille: regionCoveragePermille(result.review.materials) }));
Object.assign(MEASUREMENTS, { overlayRects: geometry.length, coveragePermille: coverage });

// --- the checked-in contracts ----------------------------------------------
const pin = JSON.parse(await readFile(join(REPO, 'contracts/review/regions-v1.json'), 'utf8'));
const engineContract = JSON.parse(execFileSync(PYTHON, ['-c',
  'import json,sys; sys.path.insert(0,"python-core");'
  + 'from desensitizer_core.sensitive import regions; print(json.dumps(regions.contract()))',
], { cwd: REPO, env: PYTHON_ENV, encoding: 'utf8' }));
record('the-three-copies-of-the-contract-agree',
  Object.keys(pin).length > 0 && Object.keys(pin).every((key) =>
    JSON.stringify(pin[key]) === JSON.stringify(sensitiveRegionContract[key])
    && JSON.stringify(pin[key]) === JSON.stringify(engineContract[key])),
  `引擎、TypeScript 与 contracts/review/regions-v1.json 在 ${Object.keys(pin).length} 个键上一致`);
record('the-pin-is-the-current-version', pin.regionVersion === SENSITIVE_REGIONS_VERSION,
  `${pin.regionVersion}，填充色 ${JSON.stringify(pin.fill)}（alpha ${pin.fill[3]} 表示值真的从文件里消失）`);
record('the-guards-are-declared-and-are-not-input-refusals',
  JSON.stringify(pin.guardCodes) === JSON.stringify([...SENSITIVE_REGION_GUARD_CODES])
  && pin.guardCodes.every((code) => pin.codes.includes(code)) && pin.guardCodes.length === 2,
  `${pin.guardCodes.length} 类守卫码声明在案，不由输入触发：${pin.guardCodes.join('、')}`);
const exported = spawnSync(process.execPath, ['tools/review/export-region-contracts.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8' });
record('the-checked-in-schemas-are-fresh', exported.status === 0, lastLine(exported));

// --- the declared mutations, one at a time, and one clean control -----------
// Each entry names the checks that must fail and *only* those: a declaration is a
// prediction, and an unspent one is as wrong as a missing one.  The sets below
// were measured once and are recorded here; the acceptance now fails if a later
// change moves them, which is the point - a mutation whose blast radius changed
// is a mutation whose meaning changed.
const MUTATIONS = [
  { id: 'the-painter-becomes-the-identity',
    find: '            pixels[base:base + (x1 - x0) * channels] = row_fill',
    replace: '            pass',
    expect: ['every-corpus-case-produced-a-review', 'the-value-stays-inside-one-block',
      'inside-every-box-every-pixel-is-the-fill', 'outside-the-boxes-nothing-moved',
      'the-text-and-the-picture-redact-the-same-occurrences', 'every-input-refusal-is-producible',
      'no-well-formed-case-raises-a-guard', 'the-measurement-is-not-vacuous'],
    guard: 'SENSITIVE_REGION_IMAGE_UNCHANGED' },
  { id: 'the-painter-paints-the-whole-scanline',
    find: '            pixels[base:base + (x1 - x0) * channels] = row_fill',
    replace: '            pixels[row * stride:(row + 1) * stride] = fill * width',
    expect: ['every-corpus-case-produced-a-review', 'the-value-stays-inside-one-block',
      'inside-every-box-every-pixel-is-the-fill', 'outside-the-boxes-nothing-moved',
      'the-text-and-the-picture-redact-the-same-occurrences', 'every-input-refusal-is-producible',
      'no-well-formed-case-raises-a-guard', 'the-measurement-is-not-vacuous'],
    guard: 'SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED' },
  { id: 'the-boxes-stop-naming-what-they-cover',
    find: "        boxes[block_id]['rowIds'].append(entry['row']['rowId'])",
    replace: '        pass',
    expect: ['the-box-is-the-block-the-occurrence-lives-in',
      'every-occurrence-is-named-by-exactly-one-box',
      'the-text-and-the-picture-redact-the-same-occurrences'] },
  // The invented rectangle lands on a pixel the fixtures happen to have painted
  // black already, so the painter's own guard fires on top of the two geometry
  // checks - which is the measured radius, recorded rather than trimmed to the
  // tidiest subset.
  { id: 'the-box-is-no-longer-the-block',
    find: "                               'bbox': list(entry['block']['bbox']),",
    replace: "                               'bbox': [0, 0, 1, 1],",
    expect: ['every-corpus-case-produced-a-review', 'the-box-is-the-block-the-occurrence-lives-in',
      'the-value-stays-inside-one-block', 'inside-every-box-every-pixel-is-the-fill',
      'outside-the-boxes-nothing-moved', 'the-text-and-the-picture-redact-the-same-occurrences',
      'every-input-refusal-is-producible', 'no-well-formed-case-raises-a-guard',
      'the-measurement-is-not-vacuous'] },
  { id: 'an-unfinished-case-is-published-anyway',
    find: '            if not publishable:',
    replace: '            if False:',
    expect: ['an-unfinished-case-produces-no-output-image'] },
  { id: 'a-value-may-span-two-blocks',
    find: "        if start < block_start or (end > block_end and row['rowId'] not in wrapped_rules):",
    replace: '        if start < block_start:',
    expect: ['the-value-stays-inside-one-block', 'every-input-refusal-is-producible'] },
  { id: 'a-kept-word-may-be-masked-in-its-own-block',
    find: '            if key in protected:',
    replace: '            if False and key in protected:',
    expect: ['a-kept-word-and-mask-in-one-ocr-block-are-refused',
      'every-input-refusal-is-producible'] },
  // The block forgets where it begins.  Nothing about the picture changes and the
  // offsets still point at their values in the material's text - the only thing
  // that breaks is the bridge a screen marks a value with, which is exactly the
  // failure this probe exists to make visible rather than plausible.
  { id: 'the-block-forgets-where-it-begins',
    find: "'textStart': text_start[block['blockId']],",
    replace: "'textStart': text_start[block['blockId']] + 1,",
    expect: ['a-block-and-the-values-inside-it-speak-the-same-offsets'] },
  { id: 'a-comment-is-rewritten-and-nothing-else',
    find: '# The smallest honest PNG codec',
    replace: '# The smallest honest PNG codec.',
    expect: [] },
];
// What each mutation is *for* - the design rule it is trying to break.  Kept
// beside the table rather than inside it so the anchors stay readable, and
// required to be non-empty by the acceptance test.
const MUTATION_INTENTS = {
  'the-painter-becomes-the-identity': '文字改了图片也必须改：画笔恒等是这一条的反面，守卫码 IMAGE_UNCHANGED 就是为它准备的',
  'the-painter-paints-the-whole-scanline': '只许动框内的像素；涂满整行是"顺手把旁边也擦了"的反面，守卫码 PIXELS_OUTSIDE_CHANGED 为它准备',
  'the-boxes-stop-naming-what-they-cover': '每个命中恰被一个框指名，且每个框要说出它盖住的是谁',
  'the-box-is-no-longer-the-block': '框就是持有这个值的那个识别区块的矩形，不是另画的矩形',
  'an-unfinished-case-is-published-anyway': '未完成案件照常给坐标，但绝不产出"图片已干净而草稿还带原值"的输出',
  'a-value-may-span-two-blocks': '一个值必须落在一个区块内：跨块要具名拒绝，而不是画一个盖不住的框',
  'a-kept-word-may-be-masked-in-its-own-block': '同一区块有保留词时不得用整块矩形遮挡，无法可靠细分就具名拒绝',
  'the-block-forgets-where-it-begins': '区块必须说出自己在识别文本中的真实起点：'
  + '偏一个字符，屏幕上高亮的就不是那个值，而所有数字看上去仍然合理',
  'a-comment-is-rewritten-and-nothing-else': '对照组：只改注释，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
for (const mutation of MUTATIONS) {
  const path = join(REPO, mutation.file ?? ENGINE);
  const before = await readFile(path);
  const text = before.toString('utf8');
  const occurrences = text.split(mutation.find).length - 1;
  if (occurrences !== 1) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file ?? ENGINE,
      control: mutation.expect.length === 0, anchorsUnique: false, expectedChecks: [...mutation.expect],
      expectedGuard: mutation.guard ?? null, observedGuards: [], caughtBy: [], unspent: [],
      verdict: 'anchor-not-unique', ok: false, restored: false });
    continue;
  }
  await writeFile(path, text.replace(mutation.find, mutation.replace));
  const mutated = harness('sweep');
  await writeFile(path, before);
  const document = mutated.status === 0 ? JSON.parse(mutated.stdout) : null;
  const failed = document ? document.checks.filter((check) => !check.ok).map((check) => check.id)
    : ['harness-crash'];
  const guards = document ? document.measurements.guardsRaised ?? [] : [];
  for (const guard of guards) observedGuards.add(guard);
  const restoredBytes = await readFile(path);
  const expected = new Set(mutation.expect);
  const unexpected = failed.filter((id) => !expected.has(id));
  const unspent = [...expected].filter((id) => !failed.includes(id));
  const verdict = mutation.expect.length === 0
    ? (failed.length === 0 ? 'clean-control' : 'the-control-was-not-inert')
    : (failed.length === 0 ? 'not-caught'
      : unexpected.length ? 'caught-by-another-check'
        : unspent.length ? 'caught-without-one-of-the-declared-checks' : 'caught-as-declared');
  mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], file: mutation.file ?? ENGINE,
    control: mutation.expect.length === 0, anchorsUnique: true, expectedChecks: [...mutation.expect],
    expectedGuard: mutation.guard ?? null, observedGuards: guards, caughtBy: failed, unspent, verdict,
    ok: verdict === 'caught-as-declared' || verdict === 'clean-control',
    restored: restoredBytes.equals(before) });
}
record('eight-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 8
  && MUTATIONS.filter((mutation) => mutation.expect.length === 0).length === 1
  && mutations.every((mutation) => mutation.verdict !== 'anchor-not-unique'),
  `${MUTATIONS.length} 个变异，其中 ${MUTATIONS.filter((m) => m.expect.length > 0).length} 个声明了失败集`);
record('every-mutation-was-caught-by-the-check-that-named-it',
  mutations.filter((mutation) => !mutation.control).every((mutation) => mutation.ok),
  JSON.stringify(mutations.map((mutation) => `${mutation.id}:${mutation.verdict}`)));
record('the-control-mutation-left-the-sweep-green',
  mutations.filter((mutation) => mutation.control).length === 1
  && mutations.some((mutation) => mutation.verdict === 'clean-control'),
  '只改一处注释的变异没有让任何检查变红');
record('every-mutation-restored-its-file-byte-for-byte',
  mutations.every((mutation) => mutation.restored === true), '引擎逐字节回到原样');
record('every-mutation-declares-why-it-exists',
  mutations.every((mutation) => typeof mutation.intent === 'string' && mutation.intent.trim().length > 0),
  `${mutations.length} 条意图记录在案`);
// The two guards are the task's own prohibition turned into code, so they have to
// be *observed* firing rather than asserted to exist: "the sweep went red" is not
// the same statement as "the guard that exists for this mistake is what fired".
record('the-image-unchanged-guard-is-load-bearing-and-was-observed',
  observedGuards.has('SENSITIVE_REGION_IMAGE_UNCHANGED')
  && mutations.some((mutation) => mutation.expectedGuard === 'SENSITIVE_REGION_IMAGE_UNCHANGED'
    && mutation.observedGuards.includes('SENSITIVE_REGION_IMAGE_UNCHANGED')),
  '画笔恒等时 IMAGE_UNCHANGED（文字已改、图片未改）真的响过');
record('the-outside-pixels-guard-is-load-bearing-and-was-observed',
  observedGuards.has('SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED')
  && mutations.some((mutation) => mutation.expectedGuard === 'SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED'
    && mutation.observedGuards.includes('SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED')),
  '画笔涂满整行时 PIXELS_OUTSIDE_CHANGED（动了框外）真的响过');
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => SENSITIVE_REGION_GUARD_CODES.includes(guard)),
  `变异下观察到守卫码：${[...observedGuards].join('、')}`);
const afterSweep = harness('sweep');
record('the-sweep-is-green-once-the-engine-is-restored',
  afterSweep.status === 0 && JSON.parse(afterSweep.stdout).checks.every((check) => check.ok)
  && (JSON.parse(afterSweep.stdout).measurements.guardsRaised ?? []).length === 0,
  '没有给下一个读者留下红的产物，也没有留下会误响的守卫');

// --- bindings and limits --------------------------------------------------
// The sources the evidence is *about*.  The two JavaScript graders are
// deliberately absent: an evidence file that went stale whenever the way it is
// read was edited would be bound to the wrong thing, and the Python unit suite -
// which is part of what the engine is - stays bound.
const BOUND = [
  'python-core/desensitizer_core/sensitive/regions.py',
  'python-core/tests/test_sensitive_regions.py',
  'desktop/shared/region-contract.ts',
  'tools/review/region_harness.py',
  'tools/review/run-region-acceptance.mjs',
  'tools/review/export-region-contracts.mjs',
  'tools/review/make-region-fixtures.mjs',
  'contracts/review/regions-v1.json',
  'contracts/review/region-preview-v1.json',
  'tests/product/fixtures/region-materials.json',
  'desktop/renderer/src/ImageRegionPanel.tsx',
  'desktop/renderer/src/region.css',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  '本产物是 T06.5 的交付证据：区域版本 ' + SENSITIVE_REGIONS_VERSION
  + '。坐标与遮框由 Python 引擎算出，渲染进程只做词汇、形状与算术校验；它不解码任何图片，也不重算任何摘要。',
  'T06.5 验收台在引擎层验证识别区域的计划与绘制。T06.6 引入人工选词，P06 后的工作台通过 IPC 调用。'
  + '主界面确认及导出安全图片另有产品窗口回归。',
  'PNG 编解码是本层自持的最小实现（8bit RGB/RGBA、非隔行、filter 0-4、逐块 CRC、拒绝未知关键块），'
  + '不是通用解码器：调色板、灰度、16bit 与隔行一律具名拒绝，而不是转换后继续。',
  '「图片真的改了」判据是解码后像素矩阵的摘要，文件摘要是审计记录。重编码会改文件而不动一个像素，'
  + '所以任何用文件摘要代替像素摘要的说法都会把"只重排了字节"读成"擦掉了值"。',
  '框的粒度是一个识别区块：一个区块里有两个值时它们共用一个矩形（因此宁可多遮），'
  + '识别建议跨区块时报 `SPAN_SPLIT`。最终计划按区块遮挡律师全案补录的跨行词，遇到同框保留决定时报冲突。',
  '识别文本里有两套坐标：命中的偏移索引的是**材料**的全文（所以两页文书的第二页起点是任何区块都解释不了的数），'
  + '而每个区块声明自己的起点 `textStart`，两者相减才是值在该区块内的位置——界面高亮用的是后者。'
  + '契约要求区块逐块首尾相接铺满全文，因此这两套坐标不是两张表，而是同一段文字量了两遍。',
  '未完成案件会照常给出坐标与遮框，但逐页具名拒绝输出图片。这个不对称是刻意的：'
  + '一张已经干净的图片旁边的草稿仍然带着原值，比少一张图片更难被发现。',
  '遮框计划绑定在 regionDigest 上（填充色 + 每个材料的文书编号 + 每页的页码/宽高/图片指纹 + 全部框），'
  + '因此同一批像素换一个文件（哪怕只多一个合法的 tEXt 块）也会被 `REGION_STALE` 拒绝。'
  + '摘要由引擎重算，共享契约把摘要当字符串比较。',
  '两个守卫码（IMAGE_UNCHANGED、PIXELS_OUTSIDE_CHANGED）不由输入触发，只能由本层自己的画笔出错触发：'
  + '它们由验收台的变异各证一次，而不是靠编造输入去够。',
  '夹具是合成的坐标与图片（渐变底＋区块暗带），不是真实卷宗的渲染：本层验证的是几何与像素，'
  + '不是 OCR 质量。语料本身由 `make-region-fixtures.mjs` 生成并被 `--check` 绑定。',
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 6,
  `${knownLimitations.length} 条已知限制记录在案`);
record('the-artefact-carries-no-document-text',
  !JSON.stringify({ MEASUREMENTS, mutations }).includes('110101198503050039')
  && !JSON.stringify({ MEASUREMENTS, mutations }).includes('原告李四'),
  '只带计数、指纹、坐标与行号，不带正文');
const artifact = {
  schemaVersion: 1,
  task: 'T06.5',
  generatedAt: new Date().toISOString(),
  regionVersion: SENSITIVE_REGIONS_VERSION,
  resolutionVersion: SENSITIVE_RESOLUTION_VERSION,
  reviewVersion: SENSITIVE_REVIEW_VERSION,
  productionReady: false,
  syntheticOnly: true,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: createHash('sha256').update(JSON.stringify(sensitiveRegionContract)).digest('hex'),
  sourceSha256, knownLimitations,
};
const serialised = JSON.stringify(artifact);
record('the-artefact-leaks-neither-a-path-nor-a-value',
  !/[A-Za-z]:[\\/]/.test(serialised) && !/\.runtime|node_modules/.test(serialised)
  && !serialised.includes('110101198503050039'),
  '相对路径、计数与指纹，没有绝对路径、没有正文、没有当事人号码');

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'region-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
