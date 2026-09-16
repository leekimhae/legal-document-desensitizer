// Build the corpus the release allowlist is measured on.
//
//   node tools/review/make-release-allowlist-fixtures.mjs            # write
//   node tools/review/make-release-allowlist-fixtures.mjs --check    # verify
//
// The corpus is data rather than a directory in the repository, because the two
// shapes this board refuses to be wrong about only exist on a real filesystem: a
// hardlink (`os.path.islink` answers `False` for it, and so does the landing
// test, because a hardlink *is* the file) and a directory junction (`os.path.
// islink` answers `False` for that too, while `os.walk` walks straight into it).
// The harness materialises the tree; what is written down here is the claim.
//
// The assertions below are the reason this file exists as a program rather than
// as a hand-written JSON document.  A vocabulary of thirty-five markers is only
// a vocabulary if each one answers for a name *alone* - a word that only ever
// fires beside another is decoration - and a rule about words rather than
// substrings is only that if an honest name containing the letters is accepted.
// Both are properties of this corpus, checked here, rather than sentences in a
// comment that nobody ever asks a question about.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import {
  RELEASE_PRIVATE_PARTS, RELEASE_PRIVATE_PREFIXES, RELEASE_PRIVATE_SUFFIXES,
  RELEASE_PRIVATE_TOKENS, foldReleaseName, releaseExtensionOf, releaseMatchingMarkers,
} from '../../desktop/shared/release-allowlist-contract.ts';

export const RELEASE_ID = '7f3a1c2e-9b4d-4a61-8c05-2d6e8f1b3a47';
const DOC_A = 'a1b2c3d4-1111-4a11-8a11-111111111111';
const DOC_B = 'a1b2c3d4-2222-4a22-8a22-222222222222';
const ASSET_A = 'b2c3d4e5-6666-4b66-8b66-666666666666';
const PNG = '89504e470d0a1a0a' + '00'.repeat(24);
const MAX_FILE_BYTES = 1_048_576;

const markers = [...RELEASE_PRIVATE_PREFIXES, ...RELEASE_PRIVATE_SUFFIXES,
  ...RELEASE_PRIVATE_TOKENS, ...RELEASE_PRIVATE_PARTS];

// ---------------------------------------------------------------------------
// The marker battery: one name per marker, and the name must hold that marker
// and no other.
// ---------------------------------------------------------------------------
const battery = [
  ...RELEASE_PRIVATE_PREFIXES.map(marker => ({ marker, name: `${marker}附表.md`, directory: 'documents' })),
  ...RELEASE_PRIVATE_SUFFIXES.map(marker => ({ marker, name: `附表${marker}`, directory: 'documents' })),
  ...RELEASE_PRIVATE_TOKENS.map(marker => ({ marker, name: `${marker}-清单.md`, directory: 'documents' })),
  // A Chinese marker gets no delimiter, because Chinese gives none to test
  // against: the name holds the marker in the middle of a longer name.
  ...RELEASE_PRIVATE_PARTS.map(marker => ({ marker, name: `会议${marker}纪要.md`, directory: 'documents' })),
];

// ---------------------------------------------------------------------------
// Honest names that must cross.  Each one is here to make a rule falsifiable:
// the first three hold a marker's letters inside a longer word, and the last two
// share characters with a Chinese marker without holding it.
// ---------------------------------------------------------------------------
const accepted = [
  { name: 'withdrawal-notice.md', directory: 'documents',
    why: '含 raw 的字母，但 raw 不是这个词' },
  { name: '示意图-drawing.png', directory: 'assets',
    why: '含 raw 的字母，但 raw 不是这个词' },
  { name: 'template-附表.png', directory: 'assets',
    why: '含 temp 的字母，但 temp 不是这个词' },
  { name: '原件说明.md', directory: 'documents',
    why: '与 原始 共用「原」字，但不含 原始' },
  { name: '说明.MD', directory: 'documents',
    why: '大写扩展名，落盘后仍是同一份材料' },
  { name: '工资表.md', directory: 'documents',
    why: '词表之外的名字——闭集是写明的限制，不是本轮的遗漏' },
];

for (const entry of battery) {
  const matched = releaseMatchingMarkers(entry.name);
  if (matched.length !== 1 || matched[0] !== entry.marker) {
    throw new Error(`标记 ${entry.marker} 的名字 ${entry.name} 命中 [${matched.join(', ')}]，`
      + '每个标记必须能单独答一次');
  }
}
for (const entry of accepted) {
  const matched = releaseMatchingMarkers(entry.name);
  if (matched.length !== 0) {
    throw new Error(`诚实名字 ${entry.name} 命中了 [${matched.join(', ')}]：拒绝诚实材料是读者绕不过去的失败`);
  }
}
// The two traps, stated as measurements rather than as intentions.
for (const [name, marker] of [['withdrawal-notice.md', 'raw'], ['template-附表.png', 'temp'],
  ['示意图-drawing.png', 'raw']]) {
  const folded = foldReleaseName(name);
  if (!folded.includes(marker)) throw new Error(`${name} 不含 ${marker}，这条对照没有在测任何东西`);
  if (folded.split(/[^0-9a-z]+/).includes(marker)) {
    throw new Error(`${name} 里 ${marker} 是一个整词，这条对照没有在测任何东西`);
  }
}
if (foldReleaseName('原件说明').includes('原始')) {
  throw new Error('原件说明 含 原始，这条对照没有在测任何东西');
}
// The fold is `NFKC` and then `A`-`Z` only, so the two shapes it does reach are
// named here: full-width letters, and capitals.
const fullwidth = RELEASE_PRIVATE_TOKENS[0].split('').map(character =>
  String.fromCharCode(character.charCodeAt(0) + 0xfee0)).join('');
const foldedFullwidth = foldReleaseName(`${fullwidth}-清单.md`);
if (foldedFullwidth !== `${RELEASE_PRIVATE_TOKENS[0]}-清单.md`) {
  throw new Error(`全角写法没有折到 ASCII：${foldedFullwidth}`);
}
if (foldReleaseName('INTERNAL-清单.md') !== 'internal-清单.md') {
  throw new Error('大写没有折到小写，折叠这一半没有在测任何东西');
}
if (releaseExtensionOf('archive.md.bak') !== '.bak') {
  throw new Error('扩展名不是取最后一个点');
}
if (releaseExtensionOf('说明.MD') !== '.md') {
  throw new Error('大写扩展名没有折到小写');
}

// ---------------------------------------------------------------------------
// The cases
// ---------------------------------------------------------------------------
const good = [
  { path: `documents/${DOC_A}.md`, text: '第一份材料的正文' },
  { path: `documents/${DOC_B}.md`, text: '第二份材料的正文' },
  { path: 'documents/鉴定意见-附表.md', text: '鉴定意见附表的正文' },
  { path: 'documents/原件说明.md', text: '原件已交还的说明' },
  { path: 'documents/withdrawal-notice.md', text: '撤诉通知的正文' },
  { path: 'documents/说明.MD', text: '大写扩展名的说明' },
  { path: `assets/${ASSET_A}.png`, bytesHex: PNG },
  { path: 'assets/示意图-drawing.png', bytesHex: PNG },
  { path: 'assets/template-附表.png', bytesHex: PNG },
];
const refused = [
  { path: 'documents/notes.txt', text: '未知扩展名', code: 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED' },
  { path: 'documents/材料', text: '没有扩展名', code: 'SENSITIVE_RELEASE_EXTENSION_NOT_ALLOWED' },
  { path: 'documents/notes.md.bak', text: '双扩展名，最后一个是备份', code: 'SENSITIVE_RELEASE_NAME_IS_PRIVATE' },
  { path: 'documents/内部纪要.md', text: '中文标记', code: 'SENSITIVE_RELEASE_NAME_IS_PRIVATE' },
  { path: 'documents/INTERNAL-清单.md', text: '大写标记', code: 'SENSITIVE_RELEASE_NAME_IS_PRIVATE' },
  { path: 'documents/ｐｒｉｖａｔｅ-附表.md', text: '全角标记', code: 'SENSITIVE_RELEASE_NAME_IS_PRIVATE' },
  { path: '.DS_Store', text: '前导点', code: 'SENSITIVE_RELEASE_NAME_IS_PRIVATE' },
  { path: 'assets/附表.md', text: '扩展名允许但位置不对', code: 'SENSITIVE_RELEASE_MISPLACED_MATERIAL' },
  { path: 'notes.md', text: '根目录下的文件', code: 'SENSITIVE_RELEASE_MISPLACED_MATERIAL' },
];

const cases = [
  {
    caseId: 'release',
    purpose: '一次干净的重建：四个族各有条目被拒，其余逐字节搬过去',
    entries: good.concat(refused).concat([
      { directory: 'documents/子目录.md' },
      { directory: 'drafts' },
      { path: 'drafts/草稿.md', text: '布局之外的目录里的材料' },
    ]),
    expect: {
      copies: good.map(entry => entry.path).sort(),
      refused: Object.fromEntries(refused.concat([
        { path: 'documents/子目录.md', code: 'SENSITIVE_RELEASE_ENTRY_NOT_A_FILE' },
        { path: 'drafts', code: 'SENSITIVE_RELEASE_DIRECTORY_NOT_ALLOWED' },
      ]).map(entry => [entry.path, entry.code])),
      stop: null,
    },
  },
  {
    caseId: 'private',
    purpose: '词表里每一个标记各自答一次，另有五个诚实名字必须照常通过',
    entries: battery.map(entry => ({ path: `${entry.directory}/${entry.name}`, text: '私密名的正文' }))
      .concat(accepted.map(entry => ({ path: `${entry.directory}/${entry.name}`, text: '诚实名字的正文' }))),
    expect: {
      copies: accepted.map(entry => `${entry.directory}/${entry.name}`).sort(),
      refused: Object.fromEntries(battery.map(entry =>
        [`${entry.directory}/${entry.name}`, 'SENSITIVE_RELEASE_NAME_IS_PRIVATE'])),
      stop: null,
    },
  },
  {
    caseId: 'oversize',
    purpose: '一份本身要被复制、却越过字节上限的材料',
    entries: [{ path: `documents/${DOC_A}.md`, size: MAX_FILE_BYTES + 1 }],
    expect: { copies: [], refused: {}, stop: 'SENSITIVE_RELEASE_ENTRY_TOO_LARGE' },
  },
  {
    caseId: 'flood',
    purpose: '条目与排除合计越过上限',
    fill: { directory: 'documents', template: 'filler-%04d.md', count: 513 },
    expect: { copies: [], refused: {}, stop: 'SENSITIVE_RELEASE_TOO_MANY_ENTRIES' },
  },
  {
    caseId: 'hardlink',
    purpose: '一份材料的字节还有别的名字——`os.path.islink` 对硬链接答 False',
    entries: good.concat([
      { path: 'assets/副本.png', link: 'H', target: `assets/${ASSET_A}.png` },
    ]),
    expect: { copies: [], refused: {}, stop: 'SENSITIVE_RELEASE_SOURCE_IS_A_HARDLINK' },
  },
  {
    caseId: 'junction',
    purpose: '一个目录联接落在别处——`os.path.islink` 对目录联接答 False',
    entries: good.concat([
      { path: 'assets/照片归档', link: 'J', target: 'assets' },
    ]),
    expect: { copies: [], refused: {}, stop: 'SENSITIVE_RELEASE_SOURCE_IS_A_LINK' },
  },
  {
    caseId: 'composed',
    purpose: '上一板引擎写出的安全文本当源，重建之后再交给索引那一板',
    documents: {
      [DOC_A]: '第一份材料。参考资料见 [附表](https://example.com/outside) 。\n',
      [DOC_B]: '第二份材料。\n',
    },
    assets: [{ path: `assets/${ASSET_A}.png`, bytesHex: PNG }],
    expect: {
      copies: [`assets/${ASSET_A}.png`, `documents/${DOC_A}.md`, `documents/${DOC_B}.md`].sort(),
      refused: {},
      stop: null,
    },
  },
];

const document = {
  schemaVersion: 1,
  allowlistVersion: 'release-allowlist-v1',
  releaseId: RELEASE_ID,
  maxFileBytes: MAX_FILE_BYTES,
  battery,
  accepted,
  cases,
};
const json = `${JSON.stringify(document, null, 2)}\n`;
const target = new URL('../../tests/product/fixtures/release-allowlist-materials.json', import.meta.url);
if (process.argv.includes('--check')) {
  const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
  if (existing !== json) throw new Error('Release-allowlist fixtures are stale');
} else {
  await writeFile(target, json, 'utf8');
}
const digest = createHash('sha256').update(json.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
console.log(`release-allowlist fixtures: ${cases.length} case(s), ${battery.length} marker name(s), `
  + `${accepted.length} accepted control(s), sha256 ${digest.slice(0, 16)}`);
