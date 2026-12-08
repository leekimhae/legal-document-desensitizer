// The image-region review (`sensitive-regions-v1`) as a contract a renderer can
// trust: where the values are on a page, which rectangle covers each of them, and
// what the render measured about the picture it produced.
//
// The assertions below are deliberately of three kinds.  Some run the engine over
// the corpus and require the *renderer's* copy of the contract to accept every
// document it produced - that is what makes "the panel shows what the engine
// measured" a measurement rather than a comment.  Some feed falsified documents
// to the schema, because an identity that is only ever checked against correct
// input is not known to be enforced at all: `superRefine` would have to be
// *falsified* before anyone could claim it does something.  And some check the
// overlay geometry - the one part of this layer the renderer computes for itself
// - against the coordinates it was handed, in both languages.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  SENSITIVE_REGION_BLOCK_ID_PATTERN, SENSITIVE_REGION_FILL, SENSITIVE_REGION_GUARD_CODES,
  SENSITIVE_REGION_MAX_OUTPUT_BYTES, SENSITIVE_REGIONS_VERSION, SensitiveRegionError,
  regionBoxRect, regionCoveragePermille, sensitiveRegionBlockSchema,
  sensitiveRegionContract, sensitiveRegionContractSchema, sensitiveRegionMessages,
  sensitiveRegionOutputSchema, sensitiveRegionPreviewSchema,
} from '../../desktop/shared/region-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/review/regions-v1.json');

// One call carries every request, so the cross-language comparison costs one
// process rather than one per scenario.
function engine(requests) {
  const result = spawnSync(python, ['-B', 'tools/review/region_harness.py', 'regions'],
    { cwd: root, input: JSON.stringify({ requests }), encoding: 'utf8', windowsHide: true,
      maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).results;
}

function contract() {
  const result = spawnSync(python, ['-B', 'tools/review/region_harness.py', 'contract'],
    { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function sweep() {
  const result = spawnSync(python, ['-B', 'tools/review/region_harness.py', 'sweep'],
    { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

const REQUESTS = [
  { id: 'r1', case: 'r1' }, { id: 'r2', case: 'r2' }, { id: 'r3', case: 'r3' },
  { id: 'r4', case: 'r4' }, { id: 'w', case: 'w' },
  // One per damage, so every refusal code travels between the two languages
  // rather than being a vocabulary both files merely name.
  { id: 'dropped-material', case: 'w', damage: 'drop-a-material' },
  { id: 'tampered-offset', case: 'r1', damage: 'tamper-an-offset' },
  { id: 'relabelled-receipt', case: 'r1', damage: 'relabel-the-receipt' },
  { id: 'claims-resolved', case: 'r1', damage: 'claim-the-case-is-resolved' },
  { id: 'outside-the-basic-plane', case: 'r1', damage: 'use-a-character-outside-the-basic-plane' },
  { id: 'corrupt-image', case: 'r1', damage: 'corrupt-an-image' },
  { id: 'split-value', case: 'split-value', damage: 'split-value' },
];
const ANSWERS = engine(REQUESTS);
const byId = Object.fromEntries(ANSWERS.map((answer) => [answer.id, answer]));
const PREVIEWS = Object.fromEntries(ANSWERS.filter((answer) => answer.review)
  .map((answer) => [answer.id, answer.review]));

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const parsed = sensitiveRegionContractSchema.safeParse(sensitiveRegionContract);
  assert.equal(parsed.success, true, parsed.success ? '' : String(parsed.error.issues[0]?.message));
  assert.deepEqual(pin, JSON.parse(JSON.stringify(sensitiveRegionContract)));
  const theirs = contract();
  for (const key of Object.keys(pin))
    assert.deepEqual(pin[key], theirs[key], `the engine disagrees about ${key}`);
  assert.equal(pin.regionVersion, SENSITIVE_REGIONS_VERSION);
  assert.equal(SENSITIVE_REGION_BLOCK_ID_PATTERN, pin.blockIdPattern,
    'the engine prints Python\'s pattern, and the pin is that literal rather than a tidied one');
  assert.equal(pin.categoryIds.length, 12);
  // The fill's alpha is the load-bearing byte, not decoration.
  assert.equal(SENSITIVE_REGION_FILL[3], 255);
});

test('the pin is a rule, not a description of itself', () => {
  const contract = sensitiveRegionContractSchema.parse(sensitiveRegionContract);
  assert.equal(contract.schemaVersion, 1);
  // Shapes a corrected-looking pin must still be refused for: a missing code, a
  // guard list that is not the declared one, a category resolution does not
  // know, a pattern that drifted while still being a string, and a vocabulary
  // in which every refusal is a guard - which would make "no well-formed case
  // raises one" say nothing at all.
  for (const broken of [
    { ...sensitiveRegionContract, codes: contract.codes.slice(1) },
    { ...sensitiveRegionContract, guardCodes: contract.guardCodes.slice(1) },
    { ...sensitiveRegionContract, guardCodes: [...contract.codes] },
    { ...sensitiveRegionContract, categoryIds: contract.categoryIds.slice(1) },
    { ...sensitiveRegionContract, categoryIds: [...contract.categoryIds, 'passport'] },
    { ...sensitiveRegionContract, blockIdPattern: '^p\\d{4}-b\\d{4}$' },
    { ...sensitiveRegionContract, blockIdPattern: 'p\\d{4}-b\\d{4}' },
    { ...sensitiveRegionContract, fill: [0, 0, 0, 128] },
    { ...sensitiveRegionContract, regionVersion: 'sensitive-regions-v2' },
    { ...sensitiveRegionContract, maxSide: 4096 },
  ]) assert.equal(sensitiveRegionContractSchema.safeParse(broken).success, false,
    `the pin must refuse ${JSON.stringify(broken).slice(0, 60)}`);
  assert.equal(contract.guardCodes.length, 2);
  assert.deepEqual(contract.guardCodes, [...SENSITIVE_REGION_GUARD_CODES]);
});

test('every refusal has a name, and the guards are not input refusals', () => {
  const codes = Object.keys(sensitiveRegionMessages);
  assert.equal(codes.length, 9);
  for (const code of codes) {
    assert.match(code, /^SENSITIVE_REGION_[A-Z_]+$/, code);
    assert.ok(sensitiveRegionMessages[code].trim().length > 0, `${code} must explain itself`);
  }
  for (const guard of SENSITIVE_REGION_GUARD_CODES) assert.ok(codes.includes(guard), guard);
  // The two the task names, in this layer's words: the picture did not change,
  // and the picture changed where it was not allowed to.
  assert.ok(SENSITIVE_REGION_GUARD_CODES.includes('SENSITIVE_REGION_IMAGE_UNCHANGED'));
  assert.ok(SENSITIVE_REGION_GUARD_CODES.includes('SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED'));
  assert.notEqual(sensitiveRegionMessages.SENSITIVE_REGION_IMAGE_UNCHANGED,
    sensitiveRegionMessages.SENSITIVE_REGION_PIXELS_OUTSIDE_CHANGED);
  assert.equal(new SensitiveRegionError().code, 'SENSITIVE_REGION_INPUT_INVALID');
  for (const code of codes) {
    const error = new SensitiveRegionError(code);
    assert.equal(error.code, code);
    assert.equal(error.message, sensitiveRegionMessages[code]);
    assert.equal(error.name, 'SensitiveRegionError');
  }
  // Every code the engine reached in this corpus is a code this layer knows,
  // and the guards are not among them: an input cannot make the painter lie.
  const reached = ANSWERS.map((answer) => answer.error).filter(Boolean);
  assert.ok(reached.length >= 6, `the corpus reached ${reached.length} refusals`);
  for (const code of reached) {
    assert.ok(codes.includes(code), `${code} is not in the vocabulary`);
    assert.equal(SENSITIVE_REGION_GUARD_CODES.includes(code), false,
      `${code} is a guard and no well-formed input may reach it`);
  }
  assert.equal(byId['split-value'].error, 'SENSITIVE_REGION_SPAN_SPLIT',
    'a value across two blocks has no covering rectangle');
  assert.equal(byId['dropped-material'].error, 'SENSITIVE_REGION_DOCUMENT_UNKNOWN');
  assert.equal(byId['tampered-offset'].error, 'SENSITIVE_REGION_TEXT_MISMATCH');
});

test('a kept occurrence and a mask in one OCR block are a producible input refusal', () => {
  const code = 'SENSITIVE_REGION_KEEP_MASK_CONFLICT';
  assert.ok(Object.keys(sensitiveRegionMessages).includes(code));
  assert.ok(contract().codes.includes(code));
  assert.equal(SENSITIVE_REGION_GUARD_CODES.includes(code), false);
  const result = sweep();
  assert.equal(result.measurements.refusals['keep-mask-conflict'], code);
  assert.ok(result.checks.find((check) =>
    check.id === 'a-kept-word-and-mask-in-one-ocr-block-are-refused')?.ok);
  assert.ok(result.checks.find((check) => check.id === 'every-input-refusal-is-producible')?.ok);
});

test('every document the engine produced satisfies the contract', () => {
  assert.equal(Object.keys(PREVIEWS).length, 5, 'five well-formed cases');
  for (const [id, preview] of Object.entries(PREVIEWS)) {
    const parsed = sensitiveRegionPreviewSchema.safeParse(preview);
    assert.equal(parsed.success, true,
      `${id}: ${parsed.success ? '' : String(parsed.error.issues[0]?.message)}`);
    assert.deepEqual(Object.keys(preview).sort(),
      ['blockingRowIds', 'fill', 'materials', 'publishable', 'refusalCode', 'regionDigest',
        'regionVersion', 'resolutionVersion', 'reviewVersion', 'stats']);
    assert.equal(preview.regionVersion, SENSITIVE_REGIONS_VERSION);
    assert.equal(preview.fill.join(), SENSITIVE_REGION_FILL.join());
  }
  // The two shapes the whole board is about really occur, so nothing below is a
  // statement about an empty set: a page with boxes, a page without, a value
  // covered by a box shared with another value, and a case that cannot be
  // published.
  const pages = Object.values(PREVIEWS).flatMap((preview) => preview.materials
    .flatMap((material) => material.pages));
  assert.ok(pages.some((page) => page.boxes.length > 0), 'a painted page');
  assert.ok(pages.some((page) => page.boxes.length === 0), 'a hitless page');
  assert.ok(Object.values(PREVIEWS).some((preview) => preview.materials.some((material) =>
    material.pages.some((page) => page.boxes.some((box) => box.rowIds.length > 1)))),
  'two values sharing one rectangle');
  assert.equal(PREVIEWS.w.publishable, false);
  // The offsets point at the values they describe, in the material's own text -
  // a coordinate system no single block explains, because a two-page document's
  // second page begins at an offset the first page's block knows nothing about.
  for (const preview of Object.values(PREVIEWS))
    for (const material of preview.materials)
      for (const page of material.pages)
        for (const occurrence of page.occurrences)
          assert.equal(material.text.slice(occurrence.ocrStart, occurrence.ocrEnd), occurrence.text,
            `${material.documentId}:${occurrence.mentionId} does not point at its value`);
  // The bridge between the two coordinate systems, on the engine's own documents.
  // A block declares where it begins in the material's text, so an occurrence's
  // material-level offsets become a position inside its own block by subtraction.
  // Both halves are checked, and the second is what a screen lives on: slicing the
  // block's text with the material's offsets marks a run that is not the value at
  // all, while looking entirely plausible.
  let bridges = 0;
  for (const preview of Object.values(PREVIEWS))
    for (const material of preview.materials) {
      let cursor = 0;
      for (const page of material.pages)
        for (const block of page.blocks) {
          assert.equal(block.textStart, cursor, `${material.documentId}/${block.blockId}`);
          assert.equal(material.text.slice(block.textStart, block.textStart + block.text.length),
            block.text, `${material.documentId}/${block.blockId} is not the text at its own place`);
          cursor += block.text.length + 1;
        }
      assert.equal(cursor - 1, material.text.length,
        `${material.documentId}: the blocks do not tile the recognised text`);
      for (const page of material.pages) {
        const owners = new Map(page.blocks.map((block) => [block.blockId, block]));
        for (const occurrence of page.occurrences) {
          const owner = owners.get(occurrence.blockId);
          const start = occurrence.ocrStart - owner.textStart;
          const end = occurrence.ocrEnd - owner.textStart;
          assert.ok(start >= 0 && end <= owner.text.length,
            `${occurrence.rowId} falls outside ${occurrence.blockId}`);
          assert.equal(owner.text.slice(start, end), occurrence.text,
            `${occurrence.rowId}: the value is inside its own block at the offsets shown`);
          bridges += 1;
        }
      }
    }
  assert.ok(bridges >= 8, `the corpus bridges ${bridges} occurrences`);
});

test('the contract refuses a document whose text moved without its picture', () => {
  // Each entry breaks exactly one thing the board exists to state, and the
  // honest document is accepted beside it, so a refusal is about the falsified
  // identity and not about the reading.
  const honest = PREVIEWS.r4;
  const hitless = PREVIEWS.r3;
  assert.equal(sensitiveRegionPreviewSchema.safeParse(honest).success, true);
  const breaks = [
    ['an occurrence with no box', honest, (p) => { p.materials[0].pages[0].boxes.pop(); }],
    ['a box that is not its block', honest, (p) => { p.materials[0].pages[0].boxes[0].bbox = [9, 20, 96, 32]; }],
    ['a box on another block', honest, (p) => { p.materials[0].pages[0].boxes[0].blockId = 'p0001-b0002'; }],
    ['two boxes over one block', honest, (p) => {
      const page = p.materials[0].pages[0];
      page.boxes.push(structuredClone(page.boxes[0]));
    }],
    ['coordinates beside the value', honest, (p) => { p.materials[0].pages[0].occurrences[0].ocrStart += 2; }],
    ['a block that begins somewhere else in the text', honest, (p) => {
      p.materials[0].pages[0].blocks[0].textStart += 1;
    }],
    ['a block whose text is not the text at its own place', honest, (p) => {
      const block = p.materials[0].pages[0].blocks[0];
      block.text = `${block.text.slice(0, -1)}X`;
    }],
    // The offsets still point at what is in the material's text - the value they
    // now describe just runs past the end of the block they are filed under, over
    // the newline and into the next page's block.  This is the document where the
    // two coordinate systems disagree, and neither half notices on its own.
    ['an occurrence that runs past the end of its own block', honest, (p) => {
      const occurrence = p.materials[0].pages[0].occurrences[1];
      occurrence.ocrEnd += 2;
      occurrence.text = p.materials[0].text.slice(occurrence.ocrStart, occurrence.ocrEnd);
    }],
    ['a box whose pixels did not move', honest, (p) => {
      const page = p.materials[0].pages[0];
      page.output.outputPixelSha256 = page.output.inputPixelSha256;
    }],
    ['a box that changed no pixel', honest, (p) => { p.materials[0].pages[0].output.changedPixelCount = 0; }],
    ['a fill that misses a pixel', honest, (p) => { p.materials[0].pages[0].output.filledPixelCount -= 1; }],
    ['pixels moved outside the boxes', honest, (p) => {
      p.materials[0].pages[0].output.outsideChangedPixelCount = 1;
    }],
    ['a hitless page that was re-encoded', hitless, (p) => { p.materials[0].pages[0].output.reencoded = true; }],
    ['a hitless page whose bytes changed', hitless, (p) => {
      p.materials[0].pages[0].output.outputSha256 = 'b'.repeat(64);
    }],
    ['a translucent fill', honest, (p) => { p.fill = [0, 0, 0, 128]; }],
    ['a statistic that is not the sum of its lists', honest, (p) => { p.stats.boxCount += 1; }],
    ['an unpublished case that produced a picture', honest, (p) => {
      p.publishable = false; p.blockingRowIds = ['r4#r4:43'];
      p.refusalCode = 'SENSITIVE_REGION_AGENT_UNPUBLISHABLE'; p.stats.blockingCount = 1;
    }],
    ['an occurrence that says it is placed and carries no token', honest, (p) => {
      p.materials[0].pages[0].occurrences[0].token = null;
    }],
    ['a field the layer does not have', honest, (p) => { p.materials[0].pages[0].output.rawValue = '张三'; }],
    ['a box that does not fit its page', honest, (p) => {
      p.materials[0].pages[0].width -= 16;
    }],
  ];
  for (const [name, source, falsify] of breaks) {
    const copy = structuredClone(source);
    falsify(copy);
    assert.equal(sensitiveRegionPreviewSchema.safeParse(copy).success, false, name);
  }
  assert.ok(breaks.length >= 15);
  // The boundary, stated rather than implied.  This layer can prove that a box
  // lies inside the page it is filed on, and *cannot* prove that the page's
  // declared size is the picture's own, because decoding a PNG is not something
  // the renderer does - that equality belongs to the engine, which compares the
  // declaration against the header.  A document whose width was changed parses
  // here and is refused there, which is the difference between the two layers.
  const resized = structuredClone(honest);
  resized.materials[0].pages[0].width += 8;
  assert.equal(sensitiveRegionPreviewSchema.safeParse(resized).success, true,
    'the renderer can prove a box is inside its page, not that the page is the picture');
});

test('a picture is a picture, before and after', () => {
  // The produced page carries a PNG's own magic, not a placeholder with a
  // promising field name.
  const page = PREVIEWS.r1.materials[0].pages[0];
  assert.equal(page.output.image.startsWith('iVBORw0KGgo'), true);
  assert.equal(page.output.reencoded, true);
  assert.equal(page.output.bytes > 0, true);
  assert.equal(page.output.bytes <= SENSITIVE_REGION_MAX_OUTPUT_BYTES, true);
  for (const bad of ['', 'AAAA', 'not a picture', `iVBORw0KGgo${'\n'.repeat(4)}`]) {
    const output = { ...page.output, image: bad };
    assert.equal(sensitiveRegionOutputSchema.safeParse(output).success, false, bad.slice(0, 12));
  }
  // OCR may keep geometry for a textless block on a verified page.
  assert.equal(sensitiveRegionBlockSchema.safeParse(page.blocks[0]).success, true);
  assert.equal(sensitiveRegionBlockSchema.safeParse({ ...page.blocks[0], text: '' }).success, true);
  for (const bad of [{ ...page.blocks[0], blockId: 'b1' },
    { ...page.blocks[0], bbox: [8, 8, 8, 18] }, { ...page.blocks[0], rowIds: ['nonsense'] },
    // Where the block begins is a shape too, not free text: a negative or
    // fractional start would index nothing in either language.
    { ...page.blocks[0], textStart: -1 }, { ...page.blocks[0], textStart: 1.5 },
    { ...page.blocks[0], textStart: '0' }])
    assert.equal(sensitiveRegionBlockSchema.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 40));
  // The hitless page's output is the caller's own string, byte for byte - which
  // is the difference between "nothing to do" and "re-encoded, nothing to do".
  const quiet = PREVIEWS.r3.materials[0].pages[0];
  assert.equal(quiet.output.reencoded, false);
  assert.equal(quiet.output.outputSha256, quiet.imageSha256);
  assert.equal(quiet.output.inputPixelSha256, quiet.output.outputPixelSha256);
});

test('the overlay rectangle is computed from the coordinates', () => {
  // The panel lays the box out from the page's own numbers, not from a scaled
  // copy of the picture: at any zoom the same box lands in the same place.
  assert.deepEqual(regionBoxRect([8, 20, 96, 32], 104, 72),
    { leftPermille: 77, topPermille: 278, widthPermille: 846, heightPermille: 167 });
  assert.deepEqual(regionBoxRect([0, 0, 1, 1], 1000, 1000),
    { leftPermille: 0, topPermille: 0, widthPermille: 1, heightPermille: 1 });
  assert.deepEqual(regionBoxRect([0, 0, 1000, 1000], 1000, 1000),
    { leftPermille: 0, topPermille: 0, widthPermille: 1000, heightPermille: 1000 });
  // Every box the engine produced plots inside its page, and the rectangle's
  // right and bottom edges are its left and top plus its size.
  let plotted = 0;
  for (const preview of Object.values(PREVIEWS))
    for (const material of preview.materials)
      for (const page of material.pages)
        for (const box of page.boxes) {
          const rect = regionBoxRect(box.bbox, page.width, page.height);
          assert.ok(rect.leftPermille >= 0 && rect.topPermille >= 0, JSON.stringify(box.bbox));
          assert.ok(rect.leftPermille + rect.widthPermille <= 1000
            && rect.topPermille + rect.heightPermille <= 1000, JSON.stringify(box.bbox));
          plotted += 1;
        }
  assert.ok(plotted >= 8, `the corpus plots ${plotted} boxes`);
  // A rectangle has no meaning without a page: a degenerate box, a missing size
  // and a page with no pixels are all refused rather than drawn at zero.
  assert.throws(() => regionBoxRect([8, 8, 8, 18], 96, 64),
    (error) => error instanceof SensitiveRegionError && error.code === 'SENSITIVE_REGION_INPUT_INVALID');
  assert.throws(() => regionBoxRect([8, 8, 60, 18], 0, 64), (error) => error instanceof SensitiveRegionError);
  assert.throws(() => regionBoxRect([8, 8, 60], 96, 64), (error) => error instanceof SensitiveRegionError);
});

test('the covered fraction is derived from the rectangles, not from the pictures', () => {
  assert.equal(regionCoveragePermille([{ pages: [{ width: 100, height: 100,
    boxes: [{ bbox: [0, 0, 50, 100] }] }] }]), 500);
  assert.equal(regionCoveragePermille([{ pages: [{ width: 8, height: 8, boxes: [] }] }]), 0);
  assert.throws(() => regionCoveragePermille([{ pages: [{ width: 0, height: 8, boxes: [] }] }]),
    (error) => error instanceof SensitiveRegionError);
  assert.throws(() => regionCoveragePermille([{ pages: [{ width: 8, height: 8,
    boxes: [{ bbox: [0, 0, 0, 8] }] }] }]), (error) => error instanceof SensitiveRegionError);
  // Same number as the engine's own plan, page for page: the percentage a lawyer
  // is shown as "how much of this page is covered" comes from the same
  // rectangles the boxes are drawn from.
  for (const [id, preview] of Object.entries(PREVIEWS)) {
    const area = preview.materials.flatMap((material) => material.pages)
      .reduce((total, page) => total
        + page.boxes.reduce((sum, box) => sum
          + (box.bbox[2] - box.bbox[0]) * (box.bbox[3] - box.bbox[1]), 0), 0);
    const planned = preview.stats.plannedBoxPixelCount;
    assert.equal(planned, area, `${id}: the plan's area is the boxes' area`);
    assert.ok(preview.stats.boxPixelCount <= planned, `${id}: nothing is painted that was not planned`);
  }
  assert.equal(regionCoveragePermille(PREVIEWS.r3.materials), 0, 'a document with no boxes');
  assert.ok(regionCoveragePermille(PREVIEWS.r1.materials) > 0);
});
