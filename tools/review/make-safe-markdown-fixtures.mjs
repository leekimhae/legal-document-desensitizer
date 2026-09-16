// Generate the T07.1 fixtures: the reviewed Markdown a release is built from,
// with every vector this board exists for already in it.
//
//   node tools/review/make-safe-markdown-fixtures.mjs            # write
//   node tools/review/make-safe-markdown-fixtures.mjs --check    # verify freshness
//
// Why a generator when the fixture is only text: because the corpus has to
// *contain* what the checks claim to measure.  "No external link survives" is a
// statement about an empty set if no document ever held one, and "a disguised
// scheme is read through" is about an empty set unless a document spells one.
// So the vectors are named constants below and asserted present, and the two
// cases whose whole point is a boundary - the document that needs more than one
// pass, and the two that never close - are asserted to be exactly that:
//
//   * removing the empty hidden element from the `rounds` case must *join* two
//     halves of a URL, or the fixed point would be reached in one pass and the
//     claim that it is a fixed point would be untested;
//   * an unterminated construct must have neither a closing comment marker nor a
//     closing tag, or the fail-closed removal would be measuring nothing.
//
// Nothing here reads the engine: this is input data, and what the engine derives
// from it is derived by whoever needs it.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const target = join(root, 'tests/product/fixtures/safe-markdown-materials.json');

// The release this fixture belongs to, and the artifact ids the documents and
// assets are addressed by.  Written as constants because the document's own path
// is what a relative reference is resolved against, and a path edited in one
// place without the other is exactly the drift this generator exists to catch.
const RELEASE_ID = '7f3a1c2e-9b4d-4a61-8c05-2d6e8f1b3a47';
const DOC_VECTORS = 'a1b2c3d4-1111-4a11-8a11-111111111111';
const DOC_ROUNDS = 'a1b2c3d4-2222-4a22-8a22-222222222222';
const DOC_CLEAN = 'a1b2c3d4-3333-4a33-8a33-333333333333';
const DOC_UNTERMINATED_COMMENT = 'a1b2c3d4-4444-4a44-8a44-444444444444';
const DOC_UNTERMINATED_ELEMENT = 'a1b2c3d4-5555-4a55-8a55-555555555555';
const DOC_DEEP = 'a1b2c3d4-6666-4a66-8a66-666666666666';
const ASSET_SIBLING = 'b2c3d4e5-6666-4b66-8b66-666666666666';
const ASSET_OTHER = 'b2c3d4e5-7777-4b77-8b77-777777777777';

// The two characters a redaction can hide behind.  Spelled once so the corpus
// and the assertion below cannot disagree about which ones they are.
const ZERO_WIDTH = '\u200b';
const SOFT_HYPHEN = '\u00ad';
const WORD_JOINER = '\u2060';
const BIDI_OVERRIDE = '\u202e';
const TAG_CHARACTER = '\u{E0000}';

// The one document that carries every vector.  The order is the order a reader
// meets them: an egress link beside a legitimate sibling reference, then a
// remote image, then the definition forms, then hidden data, then the disguised
// and out-of-directory spellings, then the bare ones.
const VECTORS = [
  '原告【姓名1】，住址【住址1】，联系电话【电话1】。',
  '',
  '参见 [一审卷宗](http://case.example.cn/卷宗/1) 与 [证据附件](../assets/' + ASSET_SIBLING + '.png)。',
  '也可以是 [同一目录的文档](documents/' + DOC_CLEAN + '.md) 与 [本页锚点](#第一部分)。',
  '',
  '![现场照片](https://cdn.example.cn/photo.png)',
  '',
  '[判例]: javascript:alert(1)',
  '[法规]: ../assets/' + ASSET_OTHER + '.png',
  '',
  '依 [判例] 与 [法规] 所述，另见 [伪装脚本](java&#x73;cript:alert(2))。',
  '',
  '<span style="display:none">这段文字在页面上看不见</span>',
  '<div hidden>隐藏的块</div>',
  '<script>fetch("https://steal.example.cn")</script>',
  '<b>粗体保留</b>',
  '<img src="../assets/' + ASSET_SIBLING + '.png" alt="附件">',
  '<img src="https://cdn.example.cn/raw.png">',
  '<!-- 注释里的备案信息：13800138000 -->',
  '',
  '编码外链 [一](%68%74%74%70://encoded.example.cn/a) 与实体外链 [二](&#104;ttp://entity.example.cn/b)',
  '以及零宽外链 [三](htt' + ZERO_WIDTH + 'p://zero.example.cn/c)。',
  '',
  '越界 [四](../../02_解析中间产物/原文.md) 与绝对 [五](/etc/passwd)',
  '与盘符 [六](C:\\Windows\\win.ini) 与共享 [七](\\\\server\\share\\x.png)',
  '与未知扩展名 [八](../assets/' + ASSET_OTHER + '.exe)。',
  '',
  '裸网址 https://bare.example.cn/x 与 www.bare.example.cn/y。',
  '',
  '不可见字符：' + ZERO_WIDTH + SOFT_HYPHEN + WORD_JOINER + BIDI_OVERRIDE + TAG_CHARACTER + '。',
].join('\n');

// A document whose honest reading needs more than one pass: the hidden element
// sits *inside* what will be a URL once it is gone, so the first pass removes the
// element and the second removes the URL it was splitting.
const ROUNDS_SPLIT = ['命令 ht', '<span hidden></span>', 'tp://joined.example.cn/x 在此。'];
const ROUNDS = ROUNDS_SPLIT.join('');

// And a document with nothing wrong with it, which is what makes "the safe text
// is shorter than the source" a statement about removal rather than about
// rewriting: here the two lengths are equal.
const CLEAN = [
  '本院认为，[证据附件](../assets/' + ASSET_SIBLING + '.png) 与 [一审卷宗](documents/' + DOC_CLEAN + '.md) 均已核对。',
  '',
  '参见 [第一部分](#第一部分) 与 <img src="../assets/' + ASSET_OTHER + '.png" alt="附件">。',
].join('\n');

// Two constructs that never close.  Each is alone in its own document, because
// an unterminated one is removed to the end of the text and would otherwise hide
// the second from the scan.
const UNTERMINATED_COMMENT = [
  '前文。',
  '<!-- 这段注释没有结束',
  '它把后面的一切都吃掉，包括这一行 13800138000。',
].join('\n');
const UNTERMINATED_ELEMENT = [
  '<div hidden>没有闭合标签',
  '后面还有一句，同样读不到。',
].join('\n');

// Eight refusals inside eight refusals.  A refused link keeps its label, so each
// pass refuses the next layer in and leaves one fewer - which means this document
// needs one pass per layer and would still be changing after the last pass the
// engine allows.  A document it cannot finish is refused rather than handed back
// half-cleaned, and this is the case that proves the refusal is reachable.
const DEEP_LAYERS = 8;
const DEEP = (() => {
  let text = 'Y';
  for (let level = 1; level <= DEEP_LAYERS; level += 1) text = `[${text}](javascript:${level})`;
  return text;
})();

function documentOf(caseId, documentId, artifactId, markdown) {
  return {
    documentId,
    artifactId,
    path: `versions/${RELEASE_ID}/documents/${artifactId}.md`,
    markdown,
  };
}

function build() {
  const vectors = documentOf('vectors', 'm1', DOC_VECTORS, VECTORS);
  const rounds = documentOf('rounds', 'm2', DOC_ROUNDS, ROUNDS);
  const clean = documentOf('clean', 'm3', DOC_CLEAN, CLEAN);
  const unterminatedComment = documentOf('unterminated-comment', 'm4',
    DOC_UNTERMINATED_COMMENT, UNTERMINATED_COMMENT);
  const unterminatedElement = documentOf('unterminated-element', 'm5',
    DOC_UNTERMINATED_ELEMENT, UNTERMINATED_ELEMENT);
  const deep = documentOf('deep', 'm6', DOC_DEEP, DEEP);

  // Every kind this board removes has to be somewhere in the corpus, or the
  // corresponding check is about an empty set.  The markers are strings a reader
  // can find in the document rather than the engine's opinion of it.
  const markers = {
    'external-link': '](http://',
    'external-image': '![现场照片](https://',
    'bare-url': 'https://bare.example.cn/x',
    'html-comment': '<!--',
    'invisible-character': ZERO_WIDTH,
    'hidden-element': '<span style="display:none">',
    'dangerous-uri': '[判例]: javascript:',
    'out-of-directory-reference': '../../02_解析中间产物/原文.md',
  };
  for (const [kind, marker] of Object.entries(markers)) {
    if (!vectors.markdown.includes(marker)) throw new Error(`${kind} has no vector in the corpus`);
  }
  // The kept references, without which "a reference inside the release is kept"
  // would be a claim about a document that has no references at all.
  for (const kept of [`../assets/${ASSET_SIBLING}.png`, '#第一部分'])
    if (!vectors.markdown.includes(kept)) throw new Error(`no kept reference ${kept}`);
  // The disguises, named one by one: a corpus that spelled only the plain forms
  // would let a scanner that skipped de-obfuscation pass.
  for (const disguise of ['%68%74%74%70', '&#104;ttp', 'htt' + ZERO_WIDTH + 'p', 'java&#x73;cript'])
    if (!vectors.markdown.includes(disguise)) throw new Error(`no disguised destination ${disguise}`);

  // The escaping reference carries a perfectly ordinary extension on purpose: an
  // escaping path ending in `.md` is the case that shows the extension check is not
  // what is protecting the release, and it is why the reason table below can tell
  // "it walked out" apart from "the publisher would not rebuild it".
  if (!vectors.markdown.includes('../../02_解析中间产物/原文.md'))
    throw new Error('the escaping reference does not carry an allowed extension');
  // The two boundary cases, asserted rather than described.
  const joined = rounds.markdown.replaceAll('<span hidden></span>', '');
  if (!joined.includes('http://joined.example.cn/x'))
    throw new Error('the rounds case does not need a second pass');
  if (!clean.markdown.includes('../assets/') || clean.markdown.includes('<!--')
    || clean.markdown.includes('javascript:'))
    throw new Error('the clean case is not clean');
  for (const [name, entry] of [['comment', unterminatedComment], ['element', unterminatedElement]]) {
    if (name === 'comment' && entry.markdown.includes('-->'))
      throw new Error('the unterminated comment is terminated');
    if (name === 'element' && entry.markdown.includes('</'))
      throw new Error('the unterminated element is terminated');
  }
  // The deep case has to be deeper than the engine's pass limit, and every layer
  // has to be a refusal, or it would converge and the refusal would be unreachable.
  const layers = (DEEP.match(/\]\(javascript:/g) ?? []).length;
  if (layers !== DEEP_LAYERS) throw new Error(`the deep case has ${layers} layers`);
  if (DEEP_LAYERS + 1 <= 8) throw new Error('the deep case would converge inside the pass limit');
  if (!DEEP.endsWith(')') || DEEP.includes('](http')) throw new Error('the deep case is not eight refusals');

  return {
    safeMarkdownFixtureVersion: 1,
    generatedBy: 'tools/review/make-safe-markdown-fixtures.mjs',
    note: '合成语料：四面族八类向量各至少一处（外链、远程图片、裸网址、HTML 注释、不可见字符、'
      + '隐藏/可执行元素、危险 URI、目录外引用），另有同一 release 内的合法引用与一份完全干净的文书。'
      + '语料本身是输入数据，安全文本与报告由引擎从它推出。',
    releaseId: RELEASE_ID,
    cases: [
      { caseId: 'vectors', documents: [vectors] },
      { caseId: 'rounds', documents: [rounds] },
      { caseId: 'clean', documents: [clean] },
      { caseId: 'unterminated-comment', documents: [unterminatedComment] },
      { caseId: 'unterminated-element', documents: [unterminatedElement] },
      { caseId: 'deep', documents: [deep] },
    ],
  };
}

const document = `${JSON.stringify(build(), null, 2)}\n`;
const check = process.argv.includes('--check');
if (check) {
  const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
  if (existing !== document) throw new Error(`Safe-markdown fixtures are stale: ${target}`);
} else {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, document, 'utf8');
}
const built = build();
const documents = built.cases.flatMap((entry) => entry.documents);
const fingerprint = createHash('sha256').update(document.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
console.log(`Safe-markdown fixtures ${check ? 'verified' : 'exported'}: ${built.cases.length} cases, `
  + `${documents.length} documents, ${documents.reduce((total, entry) => total + entry.markdown.length, 0)} characters, `
  + `sha256 ${fingerprint.slice(0, 16)}`);
