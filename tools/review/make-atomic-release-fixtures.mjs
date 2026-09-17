// Build the corpus the atomic release publisher is measured on.
//
//   node tools/review/make-atomic-release-fixtures.mjs            # write
//   node tools/review/make-atomic-release-fixtures.mjs --check    # verify
//
// The corpus is data rather than a directory in the repository, because every
// question this board asks is a question about a real filesystem at a real
// instant - two directories on one device, a rename onto a name that does not
// exist, a single file-replace - and none of those can be checked in as bytes.
// What is written down here is the claim; the harness materialises it, and the
// acceptance then *kills a process* at each point a publish can be interrupted.
//
// The assertions below are the reason this file is a program rather than a
// hand-written JSON document.  Three of this layer's rules are rules that a
// reader would otherwise have to take on faith:
//
//   * which extension a name has, and whether its directory is one of the two in
//     the layout.  Asked of the *same* fold the layer below prints (`nameRule`),
//     so that a publisher stricter than the builder - which would refuse the
//     output of the layer it exists to publish - is a difference the corpus can
//     see.  The battery holds a full-width name and a two-dot name so that the
//     normalisation and the "last dot" half each answer for a name of their own.
//   * which release numbers this layer would create a directory for.  The
//     battery holds one number per way the rule can fail, and - more importantly
//     - honest numbers that a substring or prefix rule would refuse.
//   * that the material this corpus declares is material the allowlist below will
//     actually let through, or the corpus would be measuring a publish of nothing.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import {
  ATOMIC_RELEASE_VERSION, PUBLISH_LAYOUT, PUBLISH_ROOT_FILES,
  publishExtensionOf, publishPlacement, publishReleaseIdRefusal,
} from '../../desktop/shared/atomic-release-contract.ts';
// The fold is deliberately taken from the layer below, where the builder prints
// it, rather than from a re-export here: this corpus exists to notice the case
// where the publisher is stricter about names than the builder that feeds it.
import { foldReleaseName } from '../../desktop/shared/release-allowlist-contract.ts';

// Three releases, each with one document of its own, so that "the version that was
// published before" is a different tree rather than a different name for one tree.
const RELEASE_A = '5b1f0a34-7c62-4d51-9e83-1a2b3c4d5e6f';
const RELEASE_B = '6c2e1b45-8d73-4e62-af94-2b3c4d5e6f70';
const RELEASE_C = '7d3f2c56-9e84-4f73-b0a5-3c4d5e6f7081';
const DOCUMENT_A = 'a1b2c3d4-1111-4a11-8a11-111111111111';
const DOCUMENT_B = 'b2c3d4e5-2222-4b22-8b22-222222222222';
const DOCUMENT_C = 'c3d4e5f6-3333-4c33-8c33-333333333333';

const ASSET_NAME = '附图.png';
const ASSET_HEX = '89504e470d0a1a0a' + '00'.repeat(24);
// A name the allowlist below refuses, so the release and the source tree are
// genuinely different trees: a publisher that copied its input would still satisfy
// every count in this corpus.
const EXCLUDED_NAME = 'internal-notes.md';
// Two asset names whose relative order is decided differently by the two rules a
// language could use for a path: UTF-8 bytes, which this layer's contract prints
// as `pathOrder`, and the UTF-16 code units a naive JavaScript sort compares.  A
// corpus without a pair like this cannot see the difference at all - both orders
// look sorted - so the manifest's entry order would be pinned by nothing.
const ORDER_NAMES = ['\ue000.png', '\u{20bb7}.png'];

const releases = [
  { releaseId: RELEASE_A, documentId: DOCUMENT_A, heading: '# 第一版',
    body: '这一段里有一处 [外链](https://example.invalid/one)，它会被上游删掉。' },
  { releaseId: RELEASE_B, documentId: DOCUMENT_B, heading: '# 第二版',
    body: '这一段的行文与第一版不同，所以两版的摘要不同。' },
  { releaseId: RELEASE_C, documentId: DOCUMENT_C, heading: '# 第三版',
    body: '第三版用来确认旧版本在它之后仍然逐字节没变。' },
];

// ---------------------------------------------------------------------------
// The name battery: one extension and one placement question each, plus the
// honest names that a rule with the wrong shape would refuse.
// ---------------------------------------------------------------------------
const nameBattery = [
  { name: `${DOCUMENT_A}.md`, directory: 'documents', why: '一份普通的文书' },
  { name: `${DOCUMENT_A}.MD`, directory: 'documents', why: '大写扩展名：折叠之后是同一个' },
  { name: 'Ａ.ＭＤ', directory: 'documents', why: '全角字母：NFKC 之后是同一个扩展名' },
  { name: `${DOCUMENT_A}.md.bak`, directory: 'documents', why: '最后一个点才是扩展名' },
  { name: 'md', directory: 'documents', why: '没有点就没有扩展名' },
  { name: '.md', directory: 'documents', why: '整个名字就是点加扩展名，点前没有东西' },
  { name: `${DOCUMENT_A}.md`, directory: 'Documents', why: '目录名大小写不同仍是同一个目录' },
  { name: `${DOCUMENT_A}.md`, directory: 'ＡＳＳＥＴＳ', why: '全角目录名：NFKC 之后是布局里的资产目录，所以是布局内错位而不是布局外' },
  { name: `${DOCUMENT_A}.png`, directory: 'documents', why: '资产扩展名出现在材料目录里' },
  { name: `${DOCUMENT_A}.md`, directory: 'assets', why: '文书扩展名出现在资产目录里' },
  // `scratch` rather than `tables`: the spec's layout gained a `tables/`
  // directory this round, and a battery that had named it as the outside would
  // have gone on reporting "a directory outside the layout" while asking about
  // one inside it.
  { name: `${DOCUMENT_A}.md`, directory: 'scratch', why: '布局之外的目录' },
  { name: '附表.md', directory: 'assets', why: '普通中文名落在资产目录里：折叠不动它，是扩展名把它挡住' },
];

// ---------------------------------------------------------------------------
// The release-number battery: one number per way the rule can fail, and honest
// numbers that a prefix or substring rule would refuse.
// ---------------------------------------------------------------------------
const releaseIdBattery = [
  { releaseId: RELEASE_A, why: '一个 v4 UUID：正常的版本号' },
  { releaseId: '2026-09-13T21-47-39', why: '日期式版本号：点、横线、冒号里只有冒号不行' },
  { releaseId: '2026-09-13.1', why: '带点的版本号是允许的' },
  { releaseId: 'release_2026-09', why: '下划线是允许的' },
  { releaseId: '9f3a', why: '以数字开头是允许的' },
  { releaseId: '..', why: '只有点' },
  { releaseId: '../escape', why: '想离开目录' },
  { releaseId: 'a/b', why: '正斜杠' },
  { releaseId: 'a\\b', why: '反斜杠' },
  { releaseId: 'a:b', why: '冒号是盘符的一截' },
  { releaseId: '附表', why: '非 ASCII：一个跨语言的规则说不清它' },
  { releaseId: 'con', why: 'Windows 设备名' },
  { releaseId: 'COM1', why: 'Windows 设备名，大写' },
  { releaseId: 'nul.txt', why: '点前面是设备名' },
  { releaseId: '', why: '空名字' },
  { releaseId: 'x'.repeat(65), why: '超过长度上限' },
];

// Every name in the battery is asked the two questions this layer asks about a
// name, and both answers are written down: what extension the name has, and
// whether that extension is one the directory it sits in holds.  Derived from the
// rule rather than typed in, so that a rule that changed would change the corpus.
const canonicalDirectory = name => {
  const folded = foldReleaseName(name);
  const entry = PUBLISH_LAYOUT.find(item => foldReleaseName(item.directory) === folded);
  return entry ? entry.directory : null;
};

for (const entry of nameBattery) {
  entry.extension = publishExtensionOf(entry.name);
  const extensions = publishPlacement(entry.directory);
  entry.canonicalDirectory = canonicalDirectory(entry.directory);
  entry.allowedExtensions = extensions === null ? [] : [...extensions];
  entry.crosses = extensions !== null && extensions.includes(entry.extension);
}

// The battery has to hold both answers of both questions, or "the two languages
// agree" would be a statement about a corpus where nothing was ever decided.
const fullWidth = nameBattery.find(entry => entry.name === 'Ａ.ＭＤ');
if (fullWidth.extension !== '.md' || fullWidth.canonicalDirectory !== 'documents') {
  throw new Error('the full-width name does not fold onto the layout');
}
const twoDots = nameBattery.find(entry => entry.name.endsWith('.md.bak'));
if (twoDots.extension !== '.bak') throw new Error('the extension is not the last dot');
const noDot = nameBattery.find(entry => entry.name === 'md');
if (noDot.extension !== '') throw new Error('a name with no dot has an extension');
const leadingDot = nameBattery.find(entry => entry.name === '.md');
if (leadingDot.extension !== '') throw new Error('`.md` is not a file with an extension');
const foldedDirectory = nameBattery.find(entry => entry.directory === 'Documents');
if (foldedDirectory.canonicalDirectory !== 'documents') {
  throw new Error('the directory is not folded');
}
if (!nameBattery.some(entry => entry.canonicalDirectory === null)) {
  throw new Error('no name in the battery is outside the layout');
}
if (!nameBattery.some(entry => entry.canonicalDirectory !== null && !entry.crosses)) {
  throw new Error('no name in the battery is misplaced inside the layout');
}
if (!nameBattery.some(entry => entry.crosses)) {
  throw new Error('no name in the battery actually crosses');
}
// The two-dot name is asked the question the "last dot" rule exists for: its
// extension is not one either directory in the layout holds.
if (nameBattery.some(entry => entry.extension === '.bak' && entry.crosses)) {
  throw new Error('a `.bak` name was placed inside the layout');
}

const allowedNumbers = [];
const refusedNumbers = [];
for (const entry of releaseIdBattery) {
  entry.refused = publishReleaseIdRefusal(entry.releaseId) !== null;
  (entry.refused ? refusedNumbers : allowedNumbers).push(entry.releaseId);
}
if (refusedNumbers.length < 8) {
  throw new Error(`the number battery refuses only ${refusedNumbers.length} shapes`);
}
if (allowedNumbers.length < 4) {
  throw new Error(`the number battery allows only ${allowedNumbers.length} shapes`);
}
// Every honest number has to survive: a rule that refused these would refuse the
// release numbers this product actually writes, and a fixture that only held bad
// numbers would never notice.
for (const needed of [RELEASE_A, '2026-09-13.1', 'release_2026-09', '9f3a']) {
  if (!allowedNumbers.includes(needed)) throw new Error(`an honest number is refused: ${needed}`);
}
for (const needed of ['..', '../escape', 'a/b', 'a\\b', 'con', 'nul.txt', '']) {
  if (!refusedNumbers.includes(needed)) {
    throw new Error(`a number the rule exists for is allowed: ${needed}`);
  }
}

// The two order rules, written out, and asserted to disagree on this pair.  If a
// future edit made them agree, the corpus would still pass and the pin would
// still print `utf8-bytes`, which is exactly the kind of silence this file exists
// to break.
const byBytes = [...ORDER_NAMES].sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
const byUnits = [...ORDER_NAMES].sort((a, b) => {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a.charCodeAt(index) || 0;
    const right = b.charCodeAt(index) || 0;
    if (left !== right) return left - right;
  }
  return 0;
});
if (byBytes.join('\u0000') !== ORDER_NAMES.join('\u0000')) {
  throw new Error('the ordering pair is not in the order the contract prints');
}
if (byBytes.join('\u0000') === byUnits.join('\u0000')) {
  throw new Error('the two order rules agree, so nothing in this corpus can tell them apart');
}

const fixture = {
  schemaVersion: 1,
  releaseVersion: ATOMIC_RELEASE_VERSION,
  rootFiles: [...PUBLISH_ROOT_FILES],
  releases,
  assetName: ASSET_NAME,
  assetHex: ASSET_HEX,
  orderNames: ORDER_NAMES,
  excludedName: EXCLUDED_NAME,
  names: nameBattery,
  releaseIds: releaseIdBattery,
};

const output = new URL('../../tests/product/fixtures/atomic-release-cases.json', import.meta.url);
const json = `${JSON.stringify(fixture, null, 2)}\n`;
if (process.argv.includes('--check')) {
  const existing = (await readFile(output, 'utf8')).replace(/\r\n/g, '\n');
  if (existing !== json) throw new Error('Atomic-release fixture is stale');
} else await writeFile(output, json, 'utf8');
const digest = createHash('sha256').update(Buffer.from(json, 'utf8')).digest('hex');
console.log(`atomic-release fixture: ${releases.length} release(s), ${nameBattery.length} name(s), `
  + `${releaseIdBattery.length} release-number shape(s), sha256 ${digest.slice(0, 16)}`);
