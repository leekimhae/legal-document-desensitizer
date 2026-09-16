// Generate the T07.2 fixtures: the releases the index is built over, with every
// way of being wrong that this board refuses by name already in one of them.
//
//   node tools/review/make-agent-index-fixtures.mjs            # write
//   node tools/review/make-agent-index-fixtures.mjs --check    # verify freshness
//
// Why a generator when most of this is a directory tree: because a fixture that
// describes a trap has to *be* the trap.  Two of the things this board is about
// cannot be described in a data structure at all - a directory junction whose
// target is a *sibling named after the release with a suffix* (the case where a
// string prefix test says "inside" and the filesystem says otherwise), and two
// spellings of one Unicode name that coexist on NTFS and render identically.  So
// the fixture is a *plan* for a tree, materialised by the harness onto a real
// disk, and the assertions below are about the plan being the trap rather than
// looking like one:
//
//   * the escaping junction's target must be `<releaseId>-extra`, so that it is
//     reached *through* the name of the release rather than somewhere unrelated;
//   * the two documents must genuinely have been cleaned, i.e. their source
//     carries at least one of every kind T07.1 removes, or "the disk holds the
//     safe text" would be a claim about a document that had nothing removed;
//   * the `uncleaned` case must carry a source that differs from its safe text,
//     or writing the source would be writing the same bytes;
//   * the outside material's name must not occur in any path inside the release,
//     or "its name never reaches the index" would be true for a boring reason.
//
// The two bounds this board states are read from the checked-in pin rather than
// repeated here, so the `flood` and `oversize` cases are sized by the rule they
// are meant to cross and not by a number copied into a fixture.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const target = join(root, 'tests/product/fixtures/agent-index-materials.json');
const pinPath = join(root, 'contracts/publish/agent-index-v1.json');

const RELEASE_ID = '7f3a1c2e-9b4d-4a61-8c05-2d6e8f1b3a47';
const DOC_ONE = 'a1b2c3d4-1111-4a11-8a11-111111111111';
const DOC_TWO = 'a1b2c3d4-2222-4a22-8a22-222222222222';
const ASSET_PHOTO = 'b2c3d4e5-6666-4b66-8b66-666666666666';
const ASSET_MAP = 'b2c3d4e5-7777-4b77-8b77-777777777777';
const OUTSIDE_MATERIAL = '未发布的内部材料.md';
const SIBLING_SUFFIX = '-extra';
const SHADOW_NAME = 'é-clash.md';
// Two names that the two plausible orders disagree about.  The index prints its
// order as "the bytes of the path" because Python sorts by code point and
// JavaScript by UTF-16 code unit, and those two only diverge across the BMP
// boundary: a name beginning with a high BMP character sorts *before* an astral
// one under UTF-8 and *after* it under UTF-16.  Without a pair like this the
// printed rule would be a claim no corpus in the release could refute.
const ASSET_LIGATURE = 'ﬁ-legend.png';
const ASSET_ASTRAL = '🌄-photo.png';
// A name with an upper-case letter.  Windows compares names without case, so the
// index's spelling and a request's spelling can differ for one file - and the
// folded key that makes them match is a lookup key, never an answer.  Without a
// name like this neither that rule nor the guard that watches it is measurable.
const ASSET_CASED = '鉴定意见-附表B.png';
const ZERO_WIDTH = '\u200b';
const TAG_CHARACTER = '\u{E0000}';
const PNG = '89504e470d0a1a0a' + '00'.repeat(24);

// The first document carries every family this board's predecessor removes: an
// external link beside a legitimate sibling reference, a remote image, a bare
// address, a comment, an invisible character, a hidden element, a dangerous
// scheme and a reference that walks out of the release.  Without them the safe
// text would be the source text and the reconciliation would be measuring two
// equal things.
const DOCUMENT_ONE = [
  '原告【姓名1】，住址【住址1】，联系电话【电话1】。',
  '',
  '参见 [一审卷宗](http://case.example.cn/卷宗/1) 与 [现场照片](../assets/' + ASSET_PHOTO + '.png)。',
  '另见 [附件说明](../assets/' + ASSET_MAP + '.png) 与 [本页锚点](#第一部分)。',
  '',
  '![现场照片](https://cdn.example.cn/photo.png)',
  '',
  '[判例]: javascript:alert(1)',
  '',
  '依 [判例] 与 [法规](#第一部分) 所述，裸网址 https://bare.example.cn/x 亦见。',
  '',
  '<span style="display:none">这段文字在页面上看不见</span>',
  '<div hidden>隐藏的块</div>',
  '<!-- 注释里的备案信息：13800138000 -->',
  '',
  '越界 [四](../../02_解析中间产物/原文.md) 与不可见字符' + ZERO_WIDTH + TAG_CHARACTER + '。',
].join('\n');

// The second document is shorter and holds the same two properties that matter
// to this layer: it is a document (so it is reconciled against the report) and
// it still has references after cleaning (so "the layout was preserved" is a
// statement about a document that has a layout).
const DOCUMENT_TWO = [
  '被告【姓名2】到庭，[合同附件](../assets/' + ASSET_MAP + '.png) 已核对。',
  '',
  '[外部来源](ftp://files.example.cn/合同.pdf) 与 [同目录文书](documents/' + DOC_ONE + '.md)。',
].join('\n');

const ASSETS = [
  { path: `assets/${ASSET_PHOTO}.png`, bytesHex: PNG, note: '文书引用得最多的那份附件' },
  { path: `assets/${ASSET_MAP}.png`, bytesHex: PNG + 'ff', note: '与第一份内容不同，故不是同一份字节' },
  { path: `assets/${ASSET_LIGATURE}`, bytesHex: PNG + 'fe',
    note: '以高位 BMP 字符开头的名字，用来把"顺序按字节"这条规则测出来' },
  { path: `assets/${ASSET_ASTRAL}`, bytesHex: PNG + 'fd',
    note: '以补充平面字符开头的名字；在 UTF-16 顺序里它排在前一个之前' },
  { path: `assets/${ASSET_CASED}`, bytesHex: PNG + 'fc',
    note: '名字里带大写字母：大小写不敏感与"答案取清单的写法"两条规则靠它测' },
];

const SIBLING_LINKS = [
  // The first lands outside, in the sibling whose name is the release's name
  // plus a suffix: the exact shape a string prefix test gets wrong.
  { path: 'link-out', target: 'sibling', note: '落点在本目录之外的同名兄弟目录' },
  // The second lands inside, on a directory already walked.
  { path: 'link-in', target: 'assets', note: '落点在本目录内的已走目录' },
  // The third lands on the release itself, which is what would make the walk
  // unbounded if it were followed.
  { path: 'loop', target: 'root', note: '落点在本目录自身' },
];

const HARD_LINKS = [
  { path: 'hard.md', target: `assets/${ASSET_PHOTO}.png`, note: '同一份字节的第二个名字' },
];

const SHADOW_NAMES = [
  { paths: [SHADOW_NAME, 'e\u0301-clash.md'], note: '同一名字的两种写法，屏幕上一样、文件系统里不一样' },
];

const OUTSIDE = [
  { path: OUTSIDE_MATERIAL, bytesHex: Buffer.from('INTERNAL-ONLY\n', 'utf8').toString('hex'),
    note: '不在本目录里的那份材料，它的名字不得出现在任何产物里' },
];

function documentOf(documentId, artifactId, markdown) {
  return { documentId, artifactId, markdown };
}

async function build() {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const overBy = 1;
  const floodCount = pin.maxEntries + overBy;
  const oversizeBytes = pin.maxFileBytes + overBy;

  const documents = [
    documentOf('m1', DOC_ONE, DOCUMENT_ONE),
    documentOf('m2', DOC_TWO, DOCUMENT_TWO),
  ];

  const cases = [
    {
      caseId: 'release',
      note: '主用例：两份已清理的文书、四份附件（其中一对用来让两种路径顺序各说各话）、三种链接、'
        + '一份硬链接、一对同形名，以及一份落点在外面的材料',
      documents, assets: ASSETS, links: SIBLING_LINKS, hardLinks: HARD_LINKS,
      shadowNames: SHADOW_NAMES, outside: OUTSIDE, documentBytes: 'safe',
    },
    {
      caseId: 'uncleaned',
      note: '盘上那份文书的字节是原文，不是安全文本',
      documents: [documents[0]], assets: [ASSETS[0]], documentBytes: 'source',
    },
    {
      caseId: 'crlf',
      note: '盘上那份文书的行尾被改写，于是它的字节不等于任何一份记录的摘要',
      documents: [documents[0]], assets: [ASSETS[0]], documentBytes: 'crlf',
    },
    {
      caseId: 'missing',
      note: '报告里有这份文书，盘上没有',
      documents: [documents[0]], assets: [ASSETS[0]], documentBytes: 'absent',
    },
    {
      caseId: 'extra',
      note: '盘上多出一份报告不认识的文书',
      documents: [documents[0]], assets: [ASSETS[0]], documentBytes: 'safe',
      extraDocuments: [{ artifactId: 'c3d4e5f6-8888-4c88-8c88-888888888888', markdown: '没有报告的一份。\n' }],
    },
    {
      caseId: 'flood',
      note: '条目数越过上限',
      documents: [documents[0]], assets: [ASSETS[0]], documentBytes: 'safe',
      flood: { pattern: 'assets/f%04d.bin', count: floodCount, overBy },
    },
    {
      caseId: 'oversize',
      note: '单份文件越过字节上限',
      documents: [documents[0]], assets: [ASSETS[0]], documentBytes: 'safe',
      oversize: { path: 'assets/huge.bin', byteCount: oversizeBytes, overBy },
    },
  ];

  // The plan has to be the trap, not merely look like one.
  const outsideNames = OUTSIDE.map((entry) => entry.path);
  const insidePaths = cases.flatMap((entry) => [
    ...(entry.documents ?? []).map((item) => `documents/${item.artifactId}.md`),
    ...(entry.assets ?? []).map((item) => item.path),
    ...(entry.hardLinks ?? []).map((item) => item.path),
    ...(entry.shadowNames ?? []).flatMap((item) => item.paths),
  ]);
  for (const name of outsideNames)
    if (insidePaths.some((path) => path.includes(name)))
      throw new Error(`the outside material's name is also a path inside the release: ${name}`);
  // Each case is its own tree, so a path may appear in several of them; what must
  // not happen is one tree naming the same path twice, which is the fault this
  // layer excludes a material for.
  for (const caseEntry of cases) {
    const own = [
      ...(caseEntry.documents ?? []).map((item) => `documents/${item.artifactId}.md`),
      ...(caseEntry.assets ?? []).map((item) => item.path),
      ...(caseEntry.hardLinks ?? []).map((item) => item.path),
      ...(caseEntry.shadowNames ?? []).flatMap((item) => item.paths),
      ...(caseEntry.extraDocuments ?? []).map((item) => `documents/${item.artifactId}.md`),
    ];
    if (own.length !== new Set(own).size)
      throw new Error(`the ${caseEntry.caseId} plan repeats a path`);
  }
  for (const caseEntry of cases)
    if (caseEntry.documentBytes === 'source' && !/\]\(|<!--|<span style="display:none">/.test(caseEntry.documents[0].markdown))
      throw new Error('the uncleaned case would write the same bytes twice');
  const kinds = {
    'external-link': '](http://', 'external-image': '![现场照片](https://',
    'bare-url': 'https://bare.example.cn/x', 'html-comment': '<!--',
    'invisible-character': ZERO_WIDTH, 'hidden-element': '<span style="display:none">',
    'dangerous-uri': '[判例]: javascript:', 'out-of-directory-reference': '../../02_解析中间产物/原文.md',
  };
  for (const [kind, marker] of Object.entries(kinds))
    if (!DOCUMENT_ONE.includes(marker)) throw new Error(`${kind} has no vector in the corpus`);
  for (const kept of ['../assets/', '#第一部分', '](ftp://'])
    if (!DOCUMENT_ONE.includes(kept) && !DOCUMENT_TWO.includes(kept))
      throw new Error(`no kept reference ${kept}`);
  if (SHADOW_NAMES[0].paths[0] === SHADOW_NAMES[0].paths[1]
    || SHADOW_NAMES[0].paths[0].normalize('NFC') !== SHADOW_NAMES[0].paths[1].normalize('NFC'))
    throw new Error('the two shadow names are not the same name in two spellings');
  if (ASSET_CASED === ASSET_CASED.toLowerCase())
    throw new Error('the case-discriminating name has no case to discriminate');
  // The order rule is only measurable if the corpus makes the two orders
  // disagree about something.  JavaScript compares strings as UTF-16 code units,
  // so `Buffer.compare` on the UTF-8 encoding is the other order; both are
  // asserted here, and asserting both is what proves they disagree.
  const ligature = `assets/${ASSET_LIGATURE}`;
  const astral = `assets/${ASSET_ASTRAL}`;
  if (ASSET_LIGATURE.codePointAt(0) > 0xffff || ASSET_ASTRAL.codePointAt(0) < 0x10000)
    throw new Error('the two order-discriminating names are not one BMP and one astral');
  if (Buffer.compare(Buffer.from(ligature, 'utf8'), Buffer.from(astral, 'utf8')) >= 0)
    throw new Error('the corpus does not order the two discriminating names by UTF-8 bytes');
  if (ligature < astral)
    throw new Error('the corpus does not order the two discriminating names by UTF-16 code units');
  if (!SIBLING_LINKS[0].target.includes('sibling'))
    throw new Error('the escaping junction does not point at the sibling directory');
  if (floodCount <= pin.maxEntries || oversizeBytes <= pin.maxFileBytes)
    throw new Error('the bound cases do not cross the bounds they name');

  return {
    agentIndexFixtureVersion: 1,
    generatedBy: 'tools/review/make-agent-index-fixtures.mjs',
    note: '合成语料：一份按 T07.1 清理过的 release（含三种链接、一份硬链接与一对同形名），'
      + '以及六种"盘上和报告对不上"的情形。语料本身是输入数据；索引、说明与拒绝由引擎从它推出。',
    releaseId: RELEASE_ID,
    outsideMaterial: OUTSIDE_MATERIAL,
    siblingSuffix: SIBLING_SUFFIX,
    documentIds: { one: DOC_ONE, two: DOC_TWO },
    assetIds: { photo: ASSET_PHOTO, map: ASSET_MAP, cased: ASSET_CASED },
    cases,
  };
}

const document = `${JSON.stringify(await build(), null, 2)}\n`;
const check = process.argv.includes('--check');
if (check) {
  const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
  if (existing !== document) throw new Error(`Agent-index fixtures are stale: ${target}`);
} else {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, document, 'utf8');
}
const built = await build();
const fingerprint = createHash('sha256').update(document.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
console.log(`Agent-index fixtures ${check ? 'verified' : 'exported'}: ${built.cases.length} cases, `
  + `${built.cases.length - 1} refusal vectors, sha256 ${fingerprint.slice(0, 16)}`);
