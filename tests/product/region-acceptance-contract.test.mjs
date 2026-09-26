// The T06.5 evidence file, graded rather than trusted.
//
// The task's sentence is "show the OCR coordinates, the occlusion boxes and the
// output preview, and forbid changing the text without changing the picture", and
// this file asks the artifact the questions a reader would otherwise have to take
// on faith: is `status` nothing but the aggregate of the checks it carries, is the
// mutation table an *attribution* - each tampered engine naming beforehand which
// checks must be the ones that catch it - and are the hashes still the hashes of
// the files on disk, so that a source edited without re-running the acceptance
// cannot pass as evidence.
//
// Two of its assertions are about this board in particular.  The coordinates are
// checked to be *bridged*: the sweep's own check that a block and the values
// inside it speak the same offsets has to be present and green, and the mutation
// aimed at it has to be caught by that check rather than by something incidental -
// because reading a block with the material's offsets marks the wrong words while
// every number on screen still looks reasonable, and no count would notice.  And
// the artifact may carry no case text at all: coordinates, counts and fingerprints
// are evidence, a party's name is not.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  SENSITIVE_REGION_GUARD_CODES, SENSITIVE_REGIONS_VERSION, SENSITIVE_REGION_BLOCK_KEYS,
  sensitiveRegionContract,
} from '../../desktop/shared/region-contract.ts';
import { SENSITIVE_RESOLUTION_VERSION } from '../../desktop/shared/sensitive-contract.ts';
import { SENSITIVE_REVIEW_VERSION } from '../../desktop/shared/review-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const artifactPath = join(root, 'artifacts/T06.5/region-acceptance.json');
const load = async () => JSON.parse(await readFile(artifactPath, 'utf8'));
const digest = (text) => createHash('sha256').update(text.replaceAll('\r\n', '\n'), 'utf8').digest('hex');

test('the T06.5 status is the aggregate of its own checks, never a written-in conclusion', async () => {
  const artifact = await load();
  assert.equal(artifact.task, 'T06.5');
  assert.equal(artifact.schemaVersion, 1);
  assert.equal(artifact.syntheticOnly, true);
  assert.equal(artifact.productionReady, false, 'this layer is not wired to IPC yet');
  assert.equal(artifact.regionVersion, SENSITIVE_REGIONS_VERSION);
  assert.equal(artifact.resolutionVersion, SENSITIVE_RESOLUTION_VERSION);
  assert.equal(artifact.reviewVersion, SENSITIVE_REVIEW_VERSION);
  // The engine's own suite reports one check, the sweep reports its own, and the
  // rest are this file's.  A sweep that quietly stopped running half its invariants
  // would show up here as a shorter check list.
  assert.ok(artifact.checks.length >= 40, 'every individual check must be carried');
  const ids = artifact.checks.map((check) => check.id);
  assert.equal(new Set(ids).size, ids.length, 'check ids must be unique');
  for (const check of artifact.checks) {
    assert.equal(typeof check.ok, 'boolean', check.id);
    assert.match(check.detail, /[^\s]/, `${check.id} must explain itself`);
    assert.equal(check.detail.includes('\n'), false, `${check.id} must be one line`);
    assert.ok(check.detail.length <= 400, `${check.id} must stay a line rather than a report`);
  }
  assert.equal(artifact.status, artifact.checks.every((check) => check.ok) ? 'passed' : 'failed');
  assert.equal(artifact.status, 'passed');
});

test('the sweep is carried whole, and the coordinate bridge is one of its checks', async () => {
  const artifact = await load();
  const ran = artifact.checks.find((check) => check.id === 'the-sweep-ran-every-check');
  assert.equal(ran.ok, true);
  assert.match(ran.detail, /^(\d+) checks$/);
  assert.ok(Number(ran.detail.split(' ')[0]) >= 27, `the sweep ran ${ran.detail}`);
  // The invariants this board exists for, by name, so that removing one is a
  // failing assertion rather than a shorter list nobody counts.
  const required = [
    'the-recognised-text-is-the-blocks-read-in-order',
    'a-block-and-the-values-inside-it-speak-the-same-offsets',
    'the-box-is-the-block-the-occurrence-lives-in',
    'every-occurrence-is-named-by-exactly-one-box',
    'the-boxes-are-disjoint-and-inside-their-page',
    'a-painted-page-really-changed-pixels',
    'inside-every-box-every-pixel-is-the-fill',
    'outside-the-boxes-nothing-moved',
    'a-page-with-no-box-comes-back-byte-identical',
    'the-picture-is-what-changed-not-the-file',
    'the-text-and-the-picture-redact-the-same-occurrences',
    'an-unfinished-case-produces-no-output-image',
    'a-kept-word-and-mask-in-one-ocr-block-are-refused',
    'every-input-refusal-is-producible',
    'no-well-formed-case-raises-a-guard',
  ];
  for (const id of required) {
    const check = artifact.checks.find((entry) => entry.id === id);
    assert.ok(check, `${id} must be carried`);
    assert.equal(check.ok, true, `${id}: ${check.detail}`);
  }
  // The bridge's own detail has to be an observation: how many occurrences it
  // bridged, and what the repeated-text control found.  A check that says only
  // "ok" would be a comment.
  const bridge = artifact.checks.find((check) => check.id === 'a-block-and-the-values-inside-it-speak-the-same-offsets');
  assert.match(bridge.detail, /(\d+) 个命中/);
  assert.ok(Number(bridge.detail.match(/(\d+) 个命中/)[1]) >= 8, bridge.detail);
  assert.match(bridge.detail, /两页同文/, 'the control is named rather than implied');
});

test('the mutation table is an attribution rather than a body count', async () => {
  const artifact = await load();
  assert.ok(artifact.mutations.length >= 8, '每个可证伪方向都应有自己的变异');
  const ids = artifact.mutations.map((mutation) => mutation.id);
  assert.equal(new Set(ids).size, ids.length);
  const controls = artifact.mutations.filter((mutation) => mutation.control);
  assert.equal(controls.length, 1, '需要一个对照组来证明探针不是「总是失败」');
  for (const mutation of artifact.mutations) {
    assert.match(mutation.intent, /[^\s]/, mutation.id);
    assert.equal(mutation.anchorsUnique, true, `${mutation.id} 的锚点必须唯一`);
    assert.equal(mutation.restored, true, `${mutation.id} 必须把源码按字节还原`);
    if (mutation.control) {
      assert.equal(mutation.ok, true, mutation.id);
      assert.deepEqual(mutation.caughtBy, [], '对照组不应触发任何失败');
      assert.equal(mutation.verdict, 'clean-control');
      continue;
    }
    assert.equal(mutation.ok, true, mutation.id);
    assert.ok(mutation.expectedChecks.length > 0, `${mutation.id} 必须事先声明会被哪条检查抓住`);
    assert.ok(mutation.caughtBy.length > 0, `${mutation.id} 必须被某条检查抓住`);
    // Caught exactly where it was predicted.  A mutation that broke an unrelated
    // invariant must not be counted as the probe working, and a check that was
    // named but stayed green is a claim the probe never actually tested - both are
    // mismatches, in opposite directions.
    assert.deepEqual([...mutation.caughtBy].sort(), [...mutation.expectedChecks].sort(),
      `${mutation.id}: 声明与实际失败集必须一致`);
    assert.deepEqual(mutation.unspent, [], `${mutation.id}: 声明的检查必须真的失败`);
    assert.equal(mutation.verdict, 'caught-as-declared');
  }
  // The claims this board rests on have to be the ones that catch the mutations
  // aimed at them - otherwise "it was caught" would be caught by something
  // incidental.
  const caughtBy = (id) => artifact.mutations.find((mutation) => mutation.id === id).caughtBy;
  assert.deepEqual(caughtBy('the-block-forgets-where-it-begins'),
    ['a-block-and-the-values-inside-it-speak-the-same-offsets'],
    '区块谎报起点，必须由坐标桥那条检查抓住，而不是别的');
  assert.deepEqual(caughtBy('an-unfinished-case-is-published-anyway'),
    ['an-unfinished-case-produces-no-output-image'],
    '未完成案件被产出图片，必须由它自己的检查抓住');
  assert.ok(caughtBy('a-value-may-span-two-blocks').includes('the-value-stays-inside-one-block'),
    '跨块的值必须由粒度那条检查抓住');
  assert.ok(caughtBy('the-painter-becomes-the-identity')
    .includes('the-text-and-the-picture-redact-the-same-occurrences'),
  '文字改了图片没改，必须由「文字与图片改的是同一批」那条检查抓住');
  // The two guards are the task's prohibition turned into code, so they have to be
  // observed firing rather than asserted to exist.
  const guardCheck = {
    SENSITIVE_REGION_IMAGE_UNCHANGED: 'the-image-unchanged-guard-is-load-bearing-and-was-observed',
    SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED: 'the-outside-pixels-guard-is-load-bearing-and-was-observed',
  };
  for (const guard of SENSITIVE_REGION_GUARD_CODES) {
    assert.ok(artifact.mutations.some((mutation) => mutation.expectedGuard === guard
      && mutation.observedGuards.includes(guard)), `${guard} must be observed firing`);
    const observed = artifact.checks.find((check) => check.id === guardCheck[guard]);
    assert.ok(observed, `${guard} must have its own observation check`);
    assert.equal(observed.ok, true, `${guard}: ${observed.detail}`);
  }
  // And the engine must have been left exactly as it was found, with the sweep
  // green and no guard left that would fire on honest input.
  for (const id of ['the-sweep-is-green-once-the-engine-is-restored',
    'every-mutation-restored-its-file-byte-for-byte', 'every-mutation-declares-why-it-exists',
    'the-mutated-sweeps-raised-no-other-guard'])
    assert.equal(artifact.checks.find((check) => check.id === id).ok, true, id);
});

test('the evidence is bound to the current engine, contracts, pins and fixture', async () => {
  const artifact = await load();
  assert.ok(Object.keys(artifact.sourceSha256).length >= 12, '每份被测源码都要被绑定');
  for (const [path, value] of Object.entries(artifact.sourceSha256)) {
    assert.match(path, /^[a-z][a-z0-9-]*\/(?!\/)[^\s]+$/, path);
    assert.doesNotMatch(path, /[A-Za-z]:[\\/]/, path);
    assert.equal(digest(await readFile(join(root, path), 'utf8')), value, `stale evidence for ${path}`);
  }
  for (const required of ['python-core/desensitizer_core/sensitive/regions.py',
    'python-core/tests/test_sensitive_regions.py',
    'desktop/shared/region-contract.ts',
    'tools/review/region_harness.py', 'tools/review/run-region-acceptance.mjs',
    'tools/review/export-region-contracts.mjs', 'tools/review/make-region-fixtures.mjs',
    'contracts/review/regions-v1.json', 'contracts/review/region-preview-v1.json',
    'tests/product/fixtures/region-materials.json',
    'desktop/renderer/src/ImageRegionPanel.tsx', 'desktop/renderer/src/region.css'])
    assert.ok(required in artifact.sourceSha256, `${required} must be bound`);
  // The grader binds the engine and the fixtures but never itself or its own
  // sibling: an evidence file that went stale whenever its reading was edited
  // would be bound to the wrong thing.
  for (const notBound of ['tests/product/region-acceptance-contract.test.mjs',
    'tests/product/region-contract.test.mjs', 'tests/product/region-panel.test.mjs'])
    assert.equal(notBound in artifact.sourceSha256, false, `${notBound} must not be bound`);
  // The pins really are the contracts, so a hand-edit of either cannot pass: the
  // vocabulary pin is compared key by key against the module the panel imports.
  const pin = JSON.parse(await readFile(join(root, 'contracts/review/regions-v1.json'), 'utf8'));
  for (const key of Object.keys(pin))
    assert.deepEqual(pin[key], JSON.parse(JSON.stringify(sensitiveRegionContract[key])), key);
  assert.deepEqual(pin.guardCodes, [...SENSITIVE_REGION_GUARD_CODES]);
  assert.equal(pin.fill[3], 255);
  // The shape pin carries the coordinate bridge as a required key, so a block
  // without `textStart` is a document the renderer refuses to read.
  const shape = JSON.parse(await readFile(join(root, 'contracts/review/region-preview-v1.json'), 'utf8'));
  const block = shape.properties.materials.items.properties.pages.items.properties.blocks.items;
  assert.equal(block.additionalProperties, false);
  assert.deepEqual(block.required, [...SENSITIVE_REGION_BLOCK_KEYS]);
  assert.equal(block.properties.textStart.minimum, 0);
  assert.equal(artifact.contractSha256,
    createHash('sha256').update(JSON.stringify(sensitiveRegionContract)).digest('hex'),
    'the artifact must name the contract it was produced under');
});

test('the artifact records its limitations and no case content', async () => {
  const artifact = await load();
  assert.ok(artifact.knownLimitations.length >= 9);
  // The limitations a reader would otherwise mistake for defects: the missing IPC
  // channel, the two text coordinate systems, what the shared layer deliberately
  // cannot check, and why a box is the size of a block.
  assert.ok(artifact.knownLimitations.some((note) => note.includes('IPC')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('textStart')
    || note.includes('两套坐标')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('像素')));
  assert.ok(artifact.knownLimitations.some((note) => note.includes('SPAN_SPLIT')));
  // Work handed to the next boards must be named rather than left implicit.
  for (const token of ['T06.6', 'P06'])
    assert.ok(artifact.knownLimitations.some((note) => note.includes(token)), token);
  const serialized = JSON.stringify(artifact);
  assert.doesNotMatch(serialized, /[A-Za-z]:[\\/]|\.runtime|node_modules/);
  // Evidence is measurements and fingerprints.  The synthetic corpus is still a
  // corpus: a party's name or an identity number in the artifact would be a leak
  // dressed as a measurement.
  const corpus = JSON.parse(await readFile(join(root, 'tests/product/fixtures/region-materials.json'), 'utf8'));
  const texts = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'text' && typeof value === 'string') texts.add(value);
      walk(value);
    }
  };
  walk(corpus);
  const long = [...texts].filter((text) => text.length >= 6);
  assert.ok(long.length >= 10, 'the fixture really carries text to leak');
  for (const text of long) assert.equal(serialized.includes(text), false, `artifact leaked ${text}`);
  assert.match(artifact.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
});
