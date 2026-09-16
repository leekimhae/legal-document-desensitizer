// Generate the T06.6 manual-rule fixtures: the materials a lawyer selects words
// out of, and the page maps that say which page a hit landed on.
//
//   node tools/review/make-manual-fixtures.mjs            # write
//   node tools/review/make-manual-fixtures.mjs --check    # verify freshness
//
// Why a generator at all, when the fixture is only text: the text is not the
// point.  What this board measures is *coordinates* - where a selection begins and
// ends in the material's own text, which paragraph each part of it falls in, and
// which page a hit sits on - and all three of those are functions of the exact
// character count of every line.  A fixture whose page spans were computed by hand
// once and then edited would keep every offset looking plausible while the page map
// stopped partitioning the text, and the engine would refuse it for a reason
// nobody could see.  So the spans are computed here, from the same paragraph
// constants the offsets are, and the invariants those measurements depend on are
// asserted rather than hoped for:
//
//   * a paragraph that is empty is a paragraph, so a selection can never have a
//     hole in the middle of it (see `blankParagraph` below);
//   * the case has to contain a phrase that occurs inside itself, and a value the
//     engine already found, or two of the refusals this board exists for would be
//     statements about an empty set;
//   * the page map has to cover the text exactly once, because a hit reported as
//     being on no page is the sort of number that looks fine on screen.
//
// The values are the ones `tests/product/preview-*` and the earlier harnesses
// already use - a name, a resident ID, one phone number repeated in three
// materials - so a value that resolves one way there cannot quietly resolve
// another way here.  Nothing in this file reads the engine: it is input data, and
// the listing the engine derives from it is derived by whoever needs it.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const target = join(root, 'tests/product/fixtures/manual-materials.json');

// The paragraphs of the main case.  Kept as named constants because the offsets
// the harnesses use are computed from them, and a paragraph edited in one place
// without the other is exactly the drift this generator exists to catch.
const M1 = [
  '原告李四，男，身份证号 110101198503050039。',
  '电话 13800138000，备用电话 13800138000。',
  '',                                   // the empty paragraph, deliberately
  '被告张三，电话 13800138000。',
];
const M2 = '被告张三辩称：联系电话 13800138000。';
const M3 = '证人张三称：其手机号为 13800138000。';
// A phrase that occurs inside itself: `aa` starts at 0 and at 1.  A rule that
// reached both occurrences would have two readings of the same words, which is
// why the engine refuses rather than inventing an order.
const OVERLAP = '序号 aaa 已核对。';
// Three paragraphs with no value in them, so the cross-paragraph selection is
// measured on a material where nothing else could be going on.
const CROSSING = ['本院认为，', '被告应于本判决生效之日起十日内履行。', '诉讼费由被告负担。'];

const ID = '110101198503050039';
const PHONE = '13800138000';

// Walk a list of paragraphs the way the engine does - split on newlines, empty
// ones included - so the page map and the offsets come from one reading of the
// text rather than from two.
function split(text) {
  const spans = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      spans.push({ start, length: index - start });
      start = index + 1;
    }
  }
  spans.push({ start, length: text.length - start });
  return spans;
}

function occurrences(text, needle) {
  const found = [];
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) found.push(at);
  return found;
}

function caseOf(caseId, materials) {
  return { caseId, materials };
}

function build() {
  // The page map is a partition of the text: page 1 is the first two paragraphs,
  // page 2 is the empty one and the last.  Both halves are non-empty (the empty
  // paragraph contributes nothing, so page 2 is its newline plus paragraph 3), and
  // the requirement that they tile the text is asserted below rather than assumed.
  const text1 = M1.join('\n');
  const spans1 = split(text1);
  const pageBreak = spans1[1].start + spans1[1].length + 1;
  const pages = [
    { page: 1, start: 0, end: pageBreak },
    { page: 2, start: pageBreak, end: text1.length },
  ];
  if (pages[1].start !== pages[0].end || pages.at(-1).end !== text1.length || pages[0].start !== 0)
    throw new Error('the page map does not partition the text');

  const materials = [
    { documentId: 'm1', text: text1, pages },
    { documentId: 'm2', text: M2 },
    { documentId: 'm3', text: M3 },
  ];

  // The statements two checks would otherwise be vacuous about.
  if (spans1.length !== M1.length) throw new Error('the main case has the wrong paragraph count');
  if (spans1[2].length !== 0) throw new Error('the main case has no empty paragraph');
  if (occurrences(text1, PHONE).length !== 3)
    throw new Error('the phone number no longer occurs three times on m1');
  if (occurrences(text1, ID).length !== 1)
    throw new Error('the resident ID no longer occurs exactly once on m1');
  if (occurrences(OVERLAP, 'aa').length !== 2)
    throw new Error('the overlap probe no longer contains a phrase inside itself');
  // A hit has to land on both pages, or "which page is this on" is a claim about
  // one page and would pass with the other missing.
  const onPage = [1, 2].map((number) => pages[number - 1])
    .map((page) => occurrences(text1, PHONE)
      .filter((at) => page.start <= at && at + PHONE.length <= page.end).length);
  if (onPage[0] === 0 || onPage[1] === 0)
    throw new Error('the phone number does not occur on both pages');

  const crossing = CROSSING.join('\n');
  if (split(crossing).length !== 3) throw new Error('the crossing case has the wrong paragraph count');

  return {
    manualFixtureVersion: 1,
    generatedBy: 'tools/review/make-manual-fixtures.mjs',
    note: '合成语料：姓名、身份证号与三个材料里重复出现的电话；含空段落、自重叠词组与两句点分页。'
      + '语料本身是输入数据，清单（findings list）由引擎从它推出。',
    cases: [
      caseOf('m1', materials),
      caseOf('overlap', [{ documentId: 'o1', text: OVERLAP }]),
      caseOf('crossing', [{ documentId: 'c1', text: crossing }]),
    ],
  };
}

const document = `${JSON.stringify(build(), null, 2)}\n`;
const check = process.argv.includes('--check');
if (check) {
  const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
  if (existing !== document) throw new Error(`Manual fixtures are stale: ${target}`);
} else {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, document, 'utf8');
}
const built = build();
const materials = built.cases.flatMap((entry) => entry.materials);
const fingerprint = createHash('sha256').update(document.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
console.log(`Manual fixtures ${check ? 'verified' : 'exported'}: ${built.cases.length} cases, `
  + `${materials.length} materials, ${materials.reduce((total, m) => total + m.text.length, 0)} characters, `
  + `sha256 ${fingerprint.slice(0, 16)}`);
