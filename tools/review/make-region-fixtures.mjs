// Generate the T06.5 region fixtures: the pictures and the OCR coordinates the
// image-region review is measured against.
//
//   node tools/review/make-region-fixtures.mjs            # write
//   node tools/review/make-region-fixtures.mjs --check    # verify freshness
//
// Why the pictures are written here, by Node, instead of by the engine: the
// engine carries its own PNG reader (`python-core/desensitizer_core/sensitive/
// regions.py`) because the controlled runtime has no imaging library, and a
// decoder proved only against its own encoder is not proved at all.  These files
// are compressed by Node's zlib and their scanlines use **every** filter type
// (0 None, 1 Sub, 2 Up, 3 Average, 4 Paeth), so the Python reader is measured
// against another implementation's bytes and against filters a writer would not
// choose for itself.
//
// The pictures are placeholders, and say so: they are gradients with a darker
// band where each OCR block sits, not renderings of the recognised text.  What
// this board is about is *coordinates* - that a box lands on the block that holds
// the value, that the pixels inside it become the fill and nothing outside it
// moves - and for those four statements to be measurable the page only has to be
// a page.  The text lives in the manifest's blocks, and the engine requires the
// material's text to be exactly those blocks read in order.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';

const root = fileURLToPath(new URL('../..', import.meta.url));
const target = join(root, 'tests/product/fixtures/region-materials.json');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BLOCK_INK = (x) => [24 + (x % 4) * 8, 24, 24];

// The page's pixels: a diagonal gradient everywhere, and a darker band inside each
// recognised block.  Deterministic, so a fixture's sha256 is a fact about this file
// rather than about the day it was generated.
function paintPage(width, height, blocks) {
  const inside = new Uint8Array(width * height);
  for (const block of blocks) {
    const [x0, y0, x1, y1] = block.bbox;
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) inside[y * width + x] = 1;
  }
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      const [red, green, blue] = inside[y * width + x]
        ? BLOCK_INK(x)
        : [(x * 3 + y) & 0xff, (x + y * 2) & 0xff, (x + y) & 0xff];
      pixels[offset] = red; pixels[offset + 1] = green; pixels[offset + 2] = blue;
    }
  }
  return pixels;
}

// One filter per scanline, cycling through all five, so a reader that only
// implements filter 0 cannot pass this fixture by accident.
function filterScanlines(width, height, pixels) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const method = y % 5;
    const base = y * (stride + 1);
    raw[base] = method;
    for (let index = 0; index < stride; index += 1) {
      const value = pixels[y * stride + index];
      const left = index >= 3 ? pixels[y * stride + index - 3] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + index] : 0;
      const corner = y > 0 && index >= 3 ? pixels[(y - 1) * stride + index - 3] : 0;
      let predict = 0;
      if (method === 1) predict = left;
      else if (method === 2) predict = up;
      else if (method === 3) predict = (left + up) >> 1;
      else if (method === 4) {
        const estimate = left + up - corner;
        const da = Math.abs(estimate - left), db = Math.abs(estimate - up), dc = Math.abs(estimate - corner);
        predict = da <= db && da <= dc ? left : (db <= dc ? up : corner);
      }
      raw[base + 1 + index] = (value - predict) & 0xff;
    }
  }
  return raw;
}

function chunk(kind, payload) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length, 0);
  const body = Buffer.concat([Buffer.from(kind, 'latin1'), payload]);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(body) >>> 0, 0);
  return Buffer.concat([length, body, check]);
}

export function encodePng(width, height, blocks) {
  const pixels = paintPage(width, height, blocks);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2; header[10] = 0; header[11] = 0; header[12] = 0;
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(filterScanlines(width, height, pixels), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// The cases.  Five shapes, each existing because some measurement needs it:
//
//   `r1` three blocks, two values in two of them      -> two boxes on one page
//   `r2` one block, two values in it                  -> one box, two occurrences
//   `r3` two pages, nothing to redact                 -> zero boxes, bytes verbatim
//   `r4` two pages, two boxes                         -> boxes on more than one page
//   `w`  three materials, one occurrence unplaceable  -> the output refuses, by name
//
// The names, numbers and identifier are the ones `tests/product/preview-*` and
// the preview harness already use, so a value that resolves one way there cannot
// quietly resolve another way here.
// ---------------------------------------------------------------------------
const CASES = [
  { caseId: 'r1', materials: [{ documentId: 'r1', pages: [
    { page: 1, width: 96, height: 64, blocks: [
      { blockId: 'p0001-b0001', bbox: [8, 8, 60, 18], text: '原告李四，' },
      { blockId: 'p0001-b0002', bbox: [8, 24, 88, 34], text: '身份证号 110101198503050039，' },
      { blockId: 'p0001-b0003', bbox: [8, 40, 48, 50], text: '到庭。' },
    ] },
  ] }] },
  { caseId: 'r2', materials: [{ documentId: 'r2', pages: [
    { page: 1, width: 80, height: 56, blocks: [
      { blockId: 'p0001-b0001', bbox: [6, 18, 74, 30], text: '被告人陈五，身份证号 110101198503050039。' },
    ] },
  ] }] },
  { caseId: 'r3', materials: [{ documentId: 'r3', pages: [
    { page: 1, width: 88, height: 64, blocks: [
      { blockId: 'p0001-b0001', bbox: [6, 10, 82, 22], text: '本院于 2024 年 3 月 5 日公开开庭审理。' },
    ] },
    { page: 2, width: 88, height: 64, blocks: [
      { blockId: 'p0002-b0001', bbox: [6, 12, 60, 24], text: '书记员到庭。' },
    ] },
  ] }] },
  { caseId: 'r4', materials: [{ documentId: 'r4', pages: [
    { page: 1, width: 104, height: 72, blocks: [
      { blockId: 'p0001-b0001', bbox: [8, 20, 96, 32], text: '被告人张三，身份证号 110101198503050039。' },
    ] },
    { page: 2, width: 104, height: 72, blocks: [
      { blockId: 'p0002-b0001', bbox: [8, 20, 100, 32], text: '被害人李四，身份证号为 110101199003070011。' },
    ] },
  ] }] },
  { caseId: 'w', materials: [
    { documentId: 'w1', pages: [{ page: 1, width: 96, height: 64, blocks: [
      { blockId: 'p0001-b0001', bbox: [8, 20, 88, 32], text: '被告人张三，身份证号 110101198503050039。' }] }] },
    { documentId: 'w2', pages: [{ page: 1, width: 96, height: 64, blocks: [
      { blockId: 'p0001-b0001', bbox: [8, 20, 88, 32], text: '被害人张三，身份证号为 110101199003070011。' }] }] },
    { documentId: 'w3', pages: [{ page: 1, width: 80, height: 56, blocks: [
      { blockId: 'p0001-b0001', bbox: [8, 18, 72, 30], text: '另有证人张三到庭陈述。' }] }] },
  ] },
];

function build() {
  const cases = CASES.map((entry) => ({
    caseId: entry.caseId,
    materials: entry.materials.map((material) => {
      const pages = material.pages.map((page) => {
        // A material's text is its blocks read in order, joined by the newline the
        // engine's own mapping uses.  A fixture that disagreed with that rule would
        // be refused before it measured anything.
        page.blocks.forEach((block) => {
          const [x0, y0, x1, y1] = block.bbox;
          if (x0 < 0 || y0 < 0 || x1 > page.width || y1 > page.height || x0 >= x1 || y0 >= y1)
            throw new Error(`${entry.caseId}/${page.page}: block ${block.blockId} is outside its page`);
        });
        for (let a = 0; a < page.blocks.length; a += 1) for (let b = a + 1; b < page.blocks.length; b += 1) {
          const [ax0, ay0, ax1, ay1] = page.blocks[a].bbox, [bx0, by0, bx1, by1] = page.blocks[b].bbox;
          if (ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1)
            throw new Error(`${entry.caseId}/${page.page}: blocks overlap`);
        }
        return { page: page.page, width: page.width, height: page.height,
          image: encodePng(page.width, page.height, page.blocks).toString('base64'),
          blocks: page.blocks };
      });
      return { documentId: material.documentId,
        text: pages.flatMap((page) => page.blocks.map((block) => block.text)).join('\n'),
        pages };
    }),
  }));
  return { regionFixtureVersion: 1, generatedBy: 'tools/review/make-region-fixtures.mjs',
    note: '合成坐标夹具：图片是渐变底＋区块暗带，不是文字的渲染；文字在 blocks 里。',
    cases };
}

const document = `${JSON.stringify(build(), null, 2)}\n`;
const check = process.argv.includes('--check');
if (check) {
  const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
  if (existing !== document) throw new Error(`Region fixtures are stale: ${target}`);
} else {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, document, 'utf8');
}
const cases = build().cases;
const pages = cases.flatMap((entry) => entry.materials.flatMap((material) => material.pages));
const bytes = Buffer.from(document, 'utf8');
const fingerprint = createHash('sha256').update(document.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
console.log(`Region fixtures ${check ? 'verified' : 'exported'}: ${cases.length} cases, `
  + `${pages.length} pages, ${bytes.length} bytes, sha256 ${fingerprint.slice(0, 16)}`);
