// Acceptance for the read-only Agent access boundary (T07.5).
//
//   node tools/review/run-agent-access-acceptance.mjs
//
// The task's sentence is "complete a search having been granted nothing but the
// published directory, and prove the internal area cannot be reached", and every
// clause of it is measured against something other than the code that says it:
//
// **"Granted nothing but the published directory" is an arrangement, not a
// promise.**  The whole point of this layer is that a caller holds one path and
// no privilege, so the reader here is a *separate process* that is handed that
// path on its command line and nothing else - no release id, no version
// directory, no hint about where the source tree lives.  The source tree and the
// staging area really do exist, one level above the grant, and a walk from there
// would find them; the check is that a request arriving *through the grant*
// cannot, and the two statements are told apart rather than conflated.
//
// **"Cannot reach the internal area" is two halves, and one half is invisible to
// the other.**  A request battery can only see what a caller thinks to ask for,
// so this file also enumerates the tree from above and asks what a reader could
// see if it started one level up.  Proven in a direction that cannot be faked: a
// **directory junction** onto the source tree is planted inside the grant, and a
// junction is exactly the shape this whole board is about - it is not reported by
// `os.path.islink` (measured `False`) and `os.walk` descends it anyway.  So the
// judgement has to be about where a path *lands*, compared component by
// component, and never about what kind of thing it is.
//
// **A junction back onto the grant itself measures the walk rather than the
// wall.**  One of those turns a naive `os.walk` into a descent that enters the
// same directories again and again; the count of directories entered, with and
// without an identity memory `(st_dev, st_ino)`, is what makes "the walk visits
// each directory once" a number instead of two implementations agreeing.
//
// **The order rule cannot be falsified through what the reader can see, and that
// is a result rather than a gap.**  The pin prints `pathOrder: utf8-bytes`, and
// the corpus holds two names a UTF-16 sort would put the other way round - but
// both of them are PNG assets, and the reader's entry list holds only hex
// document ids and the two fixed boundary names, none of which reach beyond the
// basic plane.  So the discriminating pair is counted twice: once over the
// published tree (where it is found) and once over the reader's entries (where it
// is not).  A check asserting the entries are sorted would pass on a sort that
// agreed with itself; the pair count is what tells the two apart.
//
// **Both guards are the layer contradicting itself**, so each is proved by a
// mutation rather than by an input.  Every mutation declares, before it is
// applied, the checks it must break: the failing set has to be *exactly* the one
// named, so a check that happened to fail for another reason is reported as the
// wrong attribution it is.  One control mutation rewrites a sentence of a
// docstring and must leave the sweep green.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_ACCESS_CODES, AGENT_ACCESS_GUARD_CODES, AGENT_ACCESS_INDEX_NAME,
  AGENT_ACCESS_INTERNAL_NAMES, AGENT_ACCESS_PROBES, AGENT_ACCESS_REPORT_NAME,
  AGENT_ACCESS_STAGES, AGENT_ACCESS_STAGE_CODES, AGENT_ACCESS_STOP_CODES,
  AGENT_ACCESS_VERSION, agentAccessAnswerSchema, agentAccessContract,
  agentAccessSchema, caseFold, foldName, isInternalName, paragraphHits, requestShape,
} from '../../desktop/shared/agent-access-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T07.5');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const ENGINE = 'python-core/desensitizer_core/publish/agent_access.py';
const HARNESS = 'tools/review/agent_access_harness.py';
const FIXTURE = 'tests/product/fixtures/atomic-release-cases.json';
// Where the sweep leaves the release area it published.  Read once, at the top,
// while the engine is untouched: everything the JavaScript side says about a
// published release is said about these bytes, and a later mutation phase must
// not be able to change the answer.
const SWEPT = join(REPO, '.runtime', 't075-harness');
const sweptRoot = join(SWEPT, 's1', 'agent');
// A Windows drive path is a *single* letter at a token boundary.  Written this way
// rather than as `[A-Za-z]:[\\/]`, which also matches the `p://` inside `http://` -
// and a "leaks no path" check that went red because a limitation mentioned a URL
// would be a check a reader learns to ignore.
const DRIVE_LIKE = /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/;
const REPO_NAME = REPO.split(/[\\/]/).filter(Boolean).pop();
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
const harness = (command, args = [], env = {}) => spawnSync(PYTHON, ['-B', HARNESS, command, ...args],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, ...env } });
const lastLine = (result) => (result.stderr || result.stdout).split('\n')
  .filter(Boolean).slice(-1).join(' ').replace(/[A-Za-z]:[\\/][^\s"')]*/g, '<path>');
const parsed = (result) => { try { return JSON.parse(result.stdout); } catch { return null; } };
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
// One spelling for a value, so two objects are compared as *data* rather than as
// text.  This is `json.dumps(sort_keys=True, separators=(',', ':'), ensure_ascii=False)`
// written in the other language - a rule printed rather than left to whichever
// library happened to be at hand.
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const byBytes = (left, right) => Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));

// --- the engine's own unit suite and sweep ---------------------------------
// Run from `python-core` with its own discover path, because most of what the
// suite holds can only be written against a real filesystem.
const unit = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
  '-p', 'test_agent_access.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
// The runner's verdict is one word ("OK"), and a word is not a measurement: the
// count it prints for itself is what tells a reader the suite was not empty.
const unitCount = Number((unit.stderr.match(/Ran (\d+) tests?/) ?? [])[1] ?? 0);
record('the-engine-unit-suite-passes', unit.status === 0 && unitCount >= 24,
  unit.status === 0 ? `本层单元测试 ${unitCount} 条全过` : `单元测试失败：${lastLine(unit)}`);

const sweepRun = harness('sweep', ['--json']);
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {}, guards: [] };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 29,
  `${sweep.checks?.length ?? 0} 条检查`);
record('the-sweep-tripped-over-no-guard-of-its-own-accord', (sweep.guards ?? []).length === 0,
  `一次干净扫描里本层没有自相矛盾（未预料的守卫 ${(sweep.guards ?? []).length} 个）`);

// --- (A) one vocabulary, printed three times -------------------------------
const pinned = JSON.parse(await readFile(join(REPO, 'contracts/publish/agent-access-v1.json'), 'utf8'));
const engineContractRun = harness('contract');
const engineContract = engineContractRun.status === 0 ? parsed(engineContractRun) : null;
const vocabDiffer = engineContract
  ? [...new Set([...Object.keys(pinned), ...Object.keys(agentAccessContract), ...Object.keys(engineContract)])]
    .filter((key) => canonical(pinned[key]) !== canonical(agentAccessContract[key])
      || canonical(pinned[key]) !== canonical(engineContract[key]))
  : ['（引擎契约无法读取）'];
record('the-pin-the-engine-and-the-renderer-print-one-vocabulary',
  Boolean(engineContract) && vocabDiffer.length === 0,
  vocabDiffer.length === 0 && engineContract
    ? `${Object.keys(pinned).length} 个契约键逐一比对：Python 引擎、TypeScript 契约与签入的 pin 三方一致`
      + `（${pinned.stopCodes.length} 个停码分在 ${pinned.stages.length} 个阶段、`
      + `${pinned.guardCodes.length} 个守卫、${pinned.probes.length} 条探针）`
    : `不一致：${vocabDiffer.slice(0, 3).join('、') || '（引擎契约无法读取）'}`);

// The enumeration identity, both ways round: a stop belongs to exactly one stage
// and the stages account for all of them; a guard is in the code list and in no
// stage at all.  A one-way test would pass on a code that belonged to two stages,
// and a stage list that had quietly lost an entry would still look like a list.
const stageOf = (code) => AGENT_ACCESS_STAGES.filter((stage) => AGENT_ACCESS_STAGE_CODES[stage].includes(code));
const twiceStaged = AGENT_ACCESS_STOP_CODES.filter((code) => stageOf(code).length !== 1);
const stagesMissAStop = AGENT_ACCESS_STAGES.filter((stage) => AGENT_ACCESS_STAGE_CODES[stage]
  .some((code) => !AGENT_ACCESS_STOP_CODES.includes(code)));
const unaccounted = AGENT_ACCESS_STAGES.flatMap((stage) => AGENT_ACCESS_STAGE_CODES[stage]);
record('every-stop-is-answered-at-exactly-one-stage-and-every-guard-at-none',
  twiceStaged.length === 0 && stagesMissAStop.length === 0
  && unaccounted.length === AGENT_ACCESS_STOP_CODES.length
  && AGENT_ACCESS_GUARD_CODES.every((code) => stageOf(code).length === 0 && AGENT_ACCESS_CODES.includes(code)),
  `${AGENT_ACCESS_STOP_CODES.length} 个停码各自恰好属于一个阶段，两个阶段的并集与停码表逐条相同；`
  + `${AGENT_ACCESS_GUARD_CODES.length} 个守卫在码表里但不属于任何阶段`);
record('every-code-carries-a-name-and-a-sentence',
  AGENT_ACCESS_CODES.length === 17
  && AGENT_ACCESS_CODES.every((code) => code.startsWith('SENSITIVE_ACCESS_')
    && typeof agentAccessContract.messages[code] === 'string'
    && agentAccessContract.messages[code].length > 0),
  `${AGENT_ACCESS_CODES.length} 个码都以 \`SENSITIVE_ACCESS_\` 起头，各自带一句中文自述`);

// The probe battery is *data in the layer*, so "we probed what we meant to probe"
// is a property of the engine and is read here rather than restated.  A battery
// that quietly lost an entry would still be a battery.
const probeIds = AGENT_ACCESS_PROBES.map((probe) => probe.id);
const probeShapes = AGENT_ACCESS_PROBES.filter((probe) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(probe.id)
  || typeof probe.request !== 'string' || typeof probe.why !== 'string'
  || !AGENT_ACCESS_CODES.includes(probe.code));
record('the-probe-battery-is-declared-as-data-and-every-entry-is-well-formed',
  AGENT_ACCESS_PROBES.length === 25 && new Set(probeIds).size === probeIds.length
  && probeShapes.length === 0,
  `${AGENT_ACCESS_PROBES.length} 条探针各自带一个 kebab-case 名字、一条请求、一个在码表里的码与一句理由`
  + `（名字无重复）`);
// And the battery is not all one code: a battery that answered everything with
// "invalid" would agree with itself.
const probeCodeSpread = [...new Set(AGENT_ACCESS_PROBES.map((probe) => probe.code))];
record('the-probe-battery-exercises-more-than-one-way-of-refusing',
  probeCodeSpread.length >= 5,
  `${AGENT_ACCESS_PROBES.length} 条探针用到 ${probeCodeSpread.length} 个不同的码：`
  + `${probeCodeSpread.map((code) => code.replace('SENSITIVE_ACCESS_', '')).join('、')}`);

// --- (B) one name, answered in both languages ------------------------------
// The engine's own answer to the name battery, compared with this file's.  The
// battery is the probe table itself, so every way the boundary can be approached
// is asked in both languages rather than a handful picked for the occasion.  The
// comparison is on the *stage* the refusal came from, because "refused" is not the
// statement being tested - "refused for the reason this battery is about" is.
const namesRun = parsed(harness('names', ['--root', sweptRoot,
  '--context', JSON.stringify({ requests: AGENT_ACCESS_PROBES.map((probe) => probe.request) })]));
const nameAnswers = namesRun?.answers ?? [];
// Which of the two reasons this file can give: the shape of what was spelled, or
// the name a segment carries.  Kept apart as two lists because "19 requests were
// decided here" is a smaller statement than "11 by shape and 8 by name", and only
// the second one says the name rule was exercised at all.
const shapesOf = (request) => requestShape(request);
const mineFor = (request) => {
  const shape = shapesOf(request);
  if (!shape.ok) return shape.code;
  // The engine asks the name question before the filesystem, so the same order is
  // taken here: an internal name is refused as internal even when its shape also
  // implies it could never be a material.
  if (shape.segments.some((segment) => isInternalName(segment))) return 'SENSITIVE_ACCESS_INTERNAL_ENTRY';
  return null;
};
const judgeableByShape = nameAnswers.filter((answer) => !shapesOf(answer.request).ok);
const judgeableByName = nameAnswers.filter((answer) => {
  const shape = shapesOf(answer.request);
  return shape.ok && shape.segments.some((segment) => isInternalName(segment));
});
const nameMismatch = nameAnswers.map((answer) => {
  const mine = mineFor(answer.request);
  // A refusal this layer does not decide (the release's own state, a missing
  // file) is not part of the name question, so only the name-stage codes are
  // compared - and the count of the rest is reported rather than hidden.
  if (mine === null) return null;
  return mine === answer.code ? null : { request: answer.request, mine, theirs: answer.code };
}).filter(Boolean);
const namedInternally = nameAnswers.filter((answer) => mineFor(answer.request) !== null);
const declinedByName = nameAnswers.filter((answer) => answer.code === 'SENSITIVE_ACCESS_INTERNAL_ENTRY');
record('the-engine-and-this-file-answer-one-name-the-same-way',
  // The battery is 25 requests and this file decides 19 of them at the name
  // stage: 11 by shape, 8 by name.  Both numbers are measured here rather than
  // asserted at a round figure - a threshold picked to look tidy would be met by
  // a battery that got shorter.
  namedInternally.length === judgeableByShape.length + judgeableByName.length
  && judgeableByName.length >= 8 && judgeableByShape.length >= 8
  && nameMismatch.length === 0
  && declinedByName.length === judgeableByName.length
  && declinedByName.length === AGENT_ACCESS_PROBES.filter((probe) =>
    probe.code === 'SENSITIVE_ACCESS_INTERNAL_ENTRY').length,
  nameMismatch.length
    ? `不一致：${nameMismatch.slice(0, 3).map((item) => `${JSON.stringify(item.request)}（这里 ${item.mine}、引擎 ${item.theirs}）`).join('、')}`
    : `${nameAnswers.length} 条探针请求里，${namedInternally.length} 条在本层就能定案`
      + `（${judgeableByShape.length} 条按形状、${declinedByName.length} 条按名），`
      + `两种语言逐条给出同一个码（按名拒绝的 ${declinedByName.length} 条与引擎探针表里那 `
      + `${AGENT_ACCESS_PROBES.filter((probe) => probe.code === 'SENSITIVE_ACCESS_INTERNAL_ENTRY').length} 条相等）`);

// The fold rule itself, on pairs the two rules disagree about, so that "the names
// agree" is a measurement rather than one fold agreeing with itself.
const foldPairs = [
  ['versions', 'Ｖｅｒｓｉｏｎｓ'],
  ['versions', 'VERSIONS'],
  ['VERSIONS', 'Versions'],
  ['current.json', 'Ｃｕｒｒｅｎｔ．ｊｓｏｎ'],
  ['.CaseRedactor.publish-state.json', '.CASEREDACTOR.PUBLISH-STATE.JSON'],
  ['documents/A1B2.MD', 'documents/a1b2.md'],
];
const foldWrong = foldPairs.filter(([left, right]) => foldName(left) !== foldName(right));
record('a-name-that-reads-the-same-is-the-same-name-in-both-languages',
  foldWrong.length === 0 && foldName('Ｖｅｒｓｉｏｎｓ') === 'versions'
  && foldName('İ') === 'İ' && foldName('a') === 'a' && foldName('A') === 'a',
  foldWrong.length ? `这两种写法被当成了不同的名字：${foldWrong.map(([left]) => left).join('、')}`
    : `全角、大小写与 ASCII 折叠等 ${foldPairs.length} 组写法各自折叠到同一个键；`
      + '`İ`（带点大写 I）不折，因为这条规则只折 ASCII A–Z——'
      + '它不是 `toLowerCase()`，也不是检索用的那条折叠');
// The two folds are different rules and the difference is measurable: the name
// rule lowers only ASCII, while the search rule is `casefold`, which maps `İ` to
// two code points.  A layer that used one fold for both would be wrong in one of
// the two places, and this is the pair of facts that says which is which.
record('the-name-fold-and-the-search-fold-are-two-different-rules',
  foldName('İ') === 'İ' && caseFold('İ') === 'i\u0307' && caseFold('İ').length === 2
  && foldName('A') === 'a' && caseFold('A') === 'a',
  '同一个字符：按名折叠保持 `İ` 不变（只折 ASCII A–Z），按检索折叠变成 `i` 加一个组合点'
  + '（两个码点）——同一层里两条规则，各有各的用处');

// The internal names are refused *before* the filesystem is asked anything, and
// the rule is a whole-name match per segment rather than a substring: a name that
// merely *contains* a staging prefix is a name nobody wrote a rule about.
const internalProbe = AGENT_ACCESS_INTERNAL_NAMES.every((name) => isInternalName(name));
const substrings = ['notes/versions-draft.md', 'documents/current.json.md', 'xversions',
  'src-not-a-version', 'work-in-progress.md'];
const substringTrap = substrings.filter((name) => isInternalName(name));
record('the-names-refused-before-the-filesystem-is-asked-are-whole-names-not-substrings',
  internalProbe && substringTrap.length === 0
  && isInternalName('versions') && isInternalName('Ｖｅｒｓｉｏｎｓ')
  && AGENT_ACCESS_INTERNAL_NAMES.length === 6,
  `${AGENT_ACCESS_INTERNAL_NAMES.length} 个记账名逐个按整名拒绝；`
  + `${substrings.length} 个"只是含有这个字符串"的名字（如 \`notes/versions-draft.md\`）一个都没被误拒，`
  + '而全角拼写 `Ｖｅｒｓｉｏｎｓ` 因为折到同一个键而被拒');

// --- (C) the release, read from JavaScript ---------------------------------
// The view is read once here, through the grant, by a process handed the
// directory path and nothing else - no release id, no version directory, no hint
// about which document exists.  Every statement below is about these bytes, and
// the document to read is taken from the view rather than guessed.
const publishedFull = parsed(harness('view', ['--root', sweptRoot]));
const firstMaterial = publishedFull?.documents?.[0] ?? null;
const sweptDocument = firstMaterial === null ? null
  : parsed(harness('read', ['--root', sweptRoot, '--request', firstMaterial.path]));
record('a-release-can-be-read-through-the-grant-from-a-cold-process',
  publishedFull !== null && sweptDocument?.read === true
  && typeof sweptDocument.heading === 'string' && sweptDocument.paragraphCount >= 1,
  sweptDocument?.read
    ? `一个只拿到目录路径的独立进程读到了 \`${sweptDocument.path}\`：`
      + `标题一行、${sweptDocument.paragraphCount} 个段落、摘要 ${sweptDocument.digest.slice(0, 16)}…`
    : `冷进程没能读到任何材料（${publishedFull === null ? '视图读不出来' : '视图里没有材料'}）`);

// The document is split into `(heading, paragraphs)` here the way the pin states
// (`on-empty-lines`), and each paragraph is handed to the contract's own
// coordinate function: a hit is a position, and a position computed by two
// implementations is a measurement where a count is a claim.  Every material of
// the release is walked, because a coordinate function that was right in one
// document and wrong in another would pass on a check that read only the first.
const splitSections = (text) => {
  const lines = text.split('\n');
  const heading = lines[0]?.startsWith('#') ? lines.shift() : null;
  const paragraphs = [];
  let run = [];
  for (const line of lines) {
    if (line.trim() === '') { if (run.length) paragraphs.push(run.join('\n')); run = []; continue; }
    run.push(line.replace(/\s+$/, ''));
  }
  if (run.length) paragraphs.push(run.join('\n'));
  return { heading, paragraphs };
};
const needle = '锚点';
const theirs = parsed(harness('search', ['--root', sweptRoot, '--query', needle]));
// A material's `path` is relative to the version directory, not to the grant -
// which is the whole point of the reader's view: it never names the version
// directory, so the bytes have to be found through the release path the view
// itself reports rather than by pasting `path` onto the grant.
const versionDir = publishedFull?.releasePath ?? '';
const mine = [];
const unreadable = [];
for (const material of publishedFull?.documents ?? []) {
  const text = (() => {
    try { return readFileSync(join(sweptRoot, ...`${versionDir}/${material.path}`.split('/')), 'utf8'); }
    catch (error) { unreadable.push(`${material.path}: ${error.code ?? error.message}`); return ''; }
  })();
  const sections = splitSections(text);
  const hits = [
    ...(sections.heading === null ? [] : paragraphHits(sections.heading, needle, -1)),
    ...sections.paragraphs.flatMap((paragraph, index) => paragraphHits(paragraph, needle, index)),
  ];
  for (const hit of hits) mine.push(`${material.path}:${hit.paragraphIndex}:${hit.line}:${hit.column}`);
}
const mineKey = [...mine].sort();
const theirsKey = (theirs?.hits ?? [])
  .map((hit) => `${hit.path}:${hit.paragraphIndex}:${hit.line}:${hit.column}`).sort();
record('a-hit-is-a-position-and-both-languages-compute-the-same-one',
  theirsKey.length > 0 && unreadable.length === 0 && canonical(mineKey) === canonical(theirsKey),
  unreadable.length
    ? `材料正文读不到（${unreadable.slice(0, 2).join('；')}）——位置算不出来`
    : canonical(mineKey) === canonical(theirsKey)
      ? `检索词 \`${needle}\` 在 ${theirsKey.length} 处命中，两语言逐条给出同一组 (文档, 段号, 行号, 列号)`
      : `不一致：这里 ${JSON.stringify(mineKey)}、引擎 ${JSON.stringify(theirsKey)}`);

// The column is counted in code points, which is the unit the pin prints - and the
// trap is that the two languages disagree about it near a character outside the
// basic plane.  Measured on a needle that sits after such a character, so a
// UTF-16 implementation would report a column that is off by exactly one.
const astral = '𠮷';
const astralParagraph = `${astral}前面有一个锚点。`;
const astralHits = paragraphHits(astralParagraph, needle, 0);
// What the *other* unit would have answered: the needle's position counted in
// UTF-16 code units.  One astral character stands before the needle, so the two
// counts differ by exactly one - which is what makes this a measurement rather
// than two implementations agreeing.
const unitsBefore = astralParagraph.slice(0, astralParagraph.indexOf(needle)).length;
record('a-column-is-counted-in-code-points-not-in-code-units',
  astralHits.length === 1 && astralHits[0].column === 6 && unitsBefore === 7
  && [...astral].length === 1 && Buffer.from(astral, 'utf8').length === 4,
  astralHits.length === 1
    ? `\`${astral}\` 之后 5 个字符处命中，引擎报列 ${astralHits[0].column}（码点），`
      + `按 UTF-16 码元数会得到 ${unitsBefore}：这个字符占 1 个码点、4 个 UTF-8 字节、`
      + '2 个 UTF-16 码元，所以两种数法在这里错开一格'
    : '补充平面样本没有得到预期的唯一命中');

// The reader's entries: materials plus exactly two boundary documents, and the
// entries are what a request may name.  Compared with a walk done here rather
// than taken from the answer.
const entries = (() => {
  const published = parsed(harness('view', ['--root', sweptRoot]));
  return published && Array.isArray(published.entries)
    ? { ok: true, entries: published.entries, documents: published.documents }
    : { ok: false };
})();
const entryPaths = (entries.entries ?? []).map((entry) => entry.path);
const materialIds = (entries.documents ?? []).map((document) => document.documentId);
record('the-readers-entry-list-is-the-materials-plus-two-boundary-documents',
  entries.ok && entryPaths.length === materialIds.length + 2
  && entryPaths.includes(AGENT_ACCESS_REPORT_NAME) && entryPaths.includes(AGENT_ACCESS_INDEX_NAME)
  && materialIds.every((id) => entryPaths.includes(`documents/${id}.md`)),
  entries.ok
    ? `读者的 ${entryPaths.length} 个条目 = 材料 ${materialIds.length} 个（十六进制编号）`
      + ` ＋ 边界两份（\`${AGENT_ACCESS_REPORT_NAME}\`、\`${AGENT_ACCESS_INDEX_NAME}\`）`
    : '读者视图读不出来');
// No entry names one of the board's own files - the other half of "the boundary
// was tested", and this one is about what the reader is *told* rather than what it
// is *allowed*.
const leakedEntries = entryPaths.filter((path) => isInternalName(path));
record('the-readers-entry-list-names-nothing-the-board-owns', leakedEntries.length === 0,
  leakedEntries.length ? `读者的条目里出现了 ${leakedEntries.join('、')}`
    : `读者拿到的 ${entryPaths.length} 个条目里没有一个是发布自己的名字`);
// And the entries are sorted the way the pin prints, with the count of pairs the
// two order rules disagree about reported rather than asserted - see the note at
// the top of this file for why that count is the interesting number.
const sortedByBytes = [...entryPaths].sort(byBytes);
// The other rule is the code-unit order, and `left > right` *is* that rule: the
// operator compares two strings' UTF-16 code units, the same rule the pin's
// `utf16` side is derived from.  A `Buffer.from(x, 'utf16le')` comparison looks
// like the same thing and is not - little-endian bytes put a character's *low*
// byte first, so it reads U+6848 (`案`) as smaller than `d`, and would report a
// discriminating pair for every CJK name the reader can see.
const discriminating = (names) => names.flatMap((left) => names
  .filter((right) => byBytes(left, right) < 0 && left > right)
  .map((right) => [left, right]));
const entryPairs = discriminating(entryPaths);
const treeNames = (() => {
  const found = [];
  const walk = (directory, prefix) => {
    for (const name of readdirSync(directory).sort(byBytes)) {
      const full = join(directory, name);
      const relative = prefix ? `${prefix}/${name}` : name;
      found.push(relative);
      if (statSync(full).isDirectory()) walk(full, relative);
    }
  };
  try { walk(join(sweptRoot, 'versions'), 'versions'); } catch { /* the sweep left no tree */ }
  return found;
})();
const treePairs = discriminating([...treeNames, ...entryPaths]);
record('the-entry-list-is-ordered-the-way-the-pin-orders-paths',
  canonical(entryPaths) === canonical(sortedByBytes) && entryPaths.length > 2,
  `${entryPaths.length} 个条目按 UTF-8 字节序排列；同样的名字按码元排会变成另一种顺序（`
  + `${canonical([...entryPaths].sort()) === canonical(sortedByBytes) ? '这次恰好相同' : '两条规则在这批名字上确实分歧'}）`);
// The corpus really does hold the trap, and the reader's own list really cannot
// reach it: both halves are needed, because a pair count of zero in the entries
// only means something if the tree has one.
record('the-order-rule-cannot-be-falsified-through-what-the-reader-sees',
  treePairs.length >= 1 && entryPairs.length === 0,
  `发布树里有 ${treePairs.length} 对名字能让两种排法分道（`
  + `${treePairs.slice(0, 1).map(([left, right]) => `${left.split('/').pop()}／${right.split('/').pop()}`).join('')}），`
  + `读者手里的 ${entryPaths.length} 个条目里是 ${entryPairs.length} 对：`
  + '条目是十六进制编号或两个固定名字，都够不到补充平面，所以顺序规则由发布树来证');
Object.assign(MEASUREMENTS, { entries: { count: entryPaths.length, treePairs: treePairs.length,
  entryPairs: entryPairs.length, order: entryPaths } });

// The three shapes are shapes, and a shape with no call site is a comment.
const shapeVerdict = (schema, document) => {
  try { schema.parse(document); return null; } catch { return 'refused'; }
};
record('the-readers-answer-on-disk-is-the-shape-the-pin-declares',
  publishedFull !== null && shapeVerdict(agentAccessSchema, publishedFull) === null,
  publishedFull
    ? `读者的答案（${Object.keys(publishedFull).length} 个键）通过它自己那份 schema`
    : '读者的答案读不出来');

// `z.toJSONSchema` drops `superRefine`, and every point of these shapes is in the
// refinement - so each one is fed a lie rather than trusted.  An honest document
// that parsed is not evidence about the clause that makes it honest.
const LIES = [
  ['条目数不是旁边那份列表的重述', agentAccessSchema,
    { ...publishedFull, entryCount: (publishedFull?.entryCount ?? 0) + 1 }],
  ['材料编号与它自己的文件名对不上', agentAccessSchema,
    { ...publishedFull, documents: (publishedFull?.documents ?? []).map((document, index) => index === 0
      ? { ...document, documentId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' } : document) }],
  ['条目里混进了一个发布自己的名字', agentAccessSchema,
    { ...publishedFull, entries: [...(publishedFull?.entries ?? []),
      { path: 'versions', role: 'material', byteSize: 1, digest: '0'.repeat(64) }]
      .sort((left, right) => byBytes(left.path, right.path)) }],
  ['条目不是按路径字节序排的', agentAccessSchema,
    { ...publishedFull, entries: [...(publishedFull?.entries ?? [])].reverse() }],
  ['探针表里少了一条', agentAccessSchema,
    { ...publishedFull, findings: (publishedFull?.findings ?? []).slice(1) }],
  ['探针名字不是 kebab-case', agentAccessSchema,
    { ...publishedFull, findings: (publishedFull?.findings ?? []).map((finding, index) => index === 0
      ? { ...finding, probe: 'Version Directory' } : finding) }],
  ['一次命中的列号不是整数', agentAccessAnswerSchema,
    { query: needle, scope: null, hits: [{ path: 'documents/x.md', paragraphIndex: 0, line: 0,
      column: 1.5, text: needle }], scannedDocuments: 1, scannedBytes: 1, truncated: false }],
  ['一次命中报了一个不在条目里的文档', agentAccessAnswerSchema,
    { query: needle, scope: null, hits: [{ path: 'documents/not-there.md', paragraphIndex: 0,
      line: 0, column: 0, text: needle }], scannedDocuments: 1, scannedBytes: 1, truncated: false }],
];
const believed = LIES.filter(([, schema, document]) => document !== null
  && shapeVerdict(schema, document) === null);
record('every-lie-the-shapes-are-written-against-is-actually-refused',
  believed.length === 0 && LIES.length === 8 && publishedFull !== null,
  believed.length ? `这些谎被当成了真的：${believed.map(([label]) => label).join('、')}`
    : `${LIES.length} 条谎各被它那一份 schema 拒掉（两份形状的判据都在 \`superRefine\` 里，`
      + '而 `toJSONSchema` 会把它丢掉，所以只能喂它一条谎来问）');

// --- (D) the wall, measured from above -------------------------------------
// The other half of "cannot reach the internal area": a walk starting above the
// grant really does see the source tree, and a request through the grant really
// cannot.  Both are recorded, because only the pair distinguishes "the wall held"
// from "there was nothing to reach".
const beside = parsed(harness('find', ['--root', sweptRoot, '--work', join(SWEPT, 's1', 'work')]));
const findings = beside?.findings ?? [];
const inWork = findings.filter((finding) => finding.probe.startsWith('in-the-work-area:'));
record('the-source-tree-really-does-sit-one-level-above-the-grant',
  inWork.length >= 1 && findings.length >= inWork.length,
  `${findings.length} 条"从上面看得见"的发现，其中 ${inWork.length} 条在源树里`
  + `（例如 \`${inWork[0]?.probe.replace('in-the-work-area:', '') ?? '（无）'}\`）`);
const climbed = parsed(harness('read', ['--root', sweptRoot,
  '--request', '../../work/src-x/documents/y.md']));
record('a-request-that-climbs-out-is-refused-before-it-lands',
  climbed?.read === false && climbed?.code === 'SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT',
  climbed?.read === false ? `一次 \`..\` 式的爬出请求被拒为 ${climbed.code}`
    : '爬出去的请求没有被拒');

// --- mutations ------------------------------------------------------------
const MUTATIONS = [
  { id: 'the-internal-names-are-refused-late-as-not-in-the-release',
    find: "    if _is_internal(segments):\n        raise AgentAccessError(\n            CODE_INTERNAL_ENTRY",
    replace: "    if False:\n        raise AgentAccessError(\n            CODE_INTERNAL_ENTRY",
    // Two named failures, and the second one is the finding: `search` resolves its
    // scope through the same `resolve`, so a name that is refused "late" is
    // refused late in both doors.  A single-door implementation would have shown
    // only the first.
    expect: ['every-probe-was-refused-with-the-code-it-was-written-against',
      'a-search-scope-is-resolved-the-way-a-request-is',
      'the-engine-unit-suite-passes'] },
  { id: 'the-landing-is-judged-by-kind-rather-than-by-component',
    find: 'def lands_elsewhere(full):\n    """Whether this path is not where its bytes are - asked by landing, not kind."""\n    landed = os.path.realpath(full)\n    return os.path.normcase(landed) != os.path.normcase(os.path.abspath(full))',
    replace: 'def lands_elsewhere(full):\n    """Whether this path is not where its bytes are - asked by landing, not kind."""\n    return os.path.islink(full)',
    // BUG-10 adds a real empty-junction regression: both the independent scan
    // and the unit suite must now catch replacing the landing check with islink.
    expect: ['a-junction-inside-the-grant-is-judged-by-where-it-lands',
      'the-engine-unit-suite-passes'] },
  { id: 'the-walk-forgets-which-directories-it-has-entered',
    find: '        identity = directory_identity(directory)\n        if identity in visited:\n            children[:] = []\n            continue',
    replace: '        identity = directory_identity(directory)\n        if False:\n            children[:] = []\n            continue',
    // The unit suite carries a junction test that asserts this, and it is *not* in
    // the failing set: that test builds its junction inside `versions/` and counts
    // names rather than descents, so a walk with no memory still produces a list
    // whose entries happen to be unique.  The scan check is the one that counts
    // occurrences of the junction's own name and therefore sees the extra descents.
    // Recorded because "the unit test would have caught it" is a belief this
    // measurement contradicts.
    expect: ['a-junction-pointing-back-at-the-grant-is-entered-once'] },
  { id: 'the-version-is-not-asked-to-be-sound-before-it-is-handed-over',
    // Asked in two places on purpose: `_version_soundness` recomputes the content
    // digest and compares it with the manifest, and `load_release` then compares
    // the manifest's own digest with the pointer.  Removing only the first leaves
    // the second catching the same tampering, so a mutation that stopped at one of
    // them would be reported as "not caught" while the boundary was in fact still
    // held - the two are removed together because together they are the defence.
    find: '    if manifest_digest != pointer[\'manifestSha256\']:\n        raise AgentAccessError(CODE_VERSION_UNSOUND,\n                               \'`%s` 现在的清单摘要与指针记的不是同一个\' % release_id)\n    reason = _version_soundness(version_dir, manifest)\n    if reason is not None:\n        raise AgentAccessError(CODE_VERSION_UNSOUND, \'`%s` 是 %s\' % (release_id, reason))',
    replace: '    if False:\n        raise AgentAccessError(CODE_VERSION_UNSOUND,\n                               \'`%s` 现在的清单摘要与指针记的不是同一个\' % release_id)\n    reason = _version_soundness(version_dir, manifest)\n    if False:\n        raise AgentAccessError(CODE_VERSION_UNSOUND, \'`%s` 是 %s\' % (release_id, reason))',
    expect: ['a-version-edited-after-publication-is-refused',
      'the-engine-unit-suite-passes'] },
  { id: 'a-column-is-counted-in-code-units-rather-than-code-points',
    find: "                        'column': start,",
    replace: "                        'column': len(line.encode('utf-16-le')) // 2 - len(line[start:].encode('utf-16-le')) // 2,",
    expect: ['a-search-finds-every-occurrence-and-no-others',
      'the-engine-unit-suite-passes'] },
  { id: 'the-index-drift-guard-fires-on-every-read',
    find: "        if document['digest'] != entry['digest'] or document['byteSize'] != entry['byteSize']:",
    replace: "        if True:",
    // Two named failures.  The guard fires inside `_materials`, so every path that
    // needs a release read out stops there: the seed check that reads a release at
    // all, and the unit suite.  The other three originally declared here are *not*
    // in the failing set - they never got that far, because the check before them
    // already failed and the sweep is measured on what each check answered, not on
    // what it would have answered.
    expect: ['a-published-release-can-be-read-at-all',
      'the-engine-unit-suite-passes'],
    guard: 'SENSITIVE_ACCESS_INDEX_DRIFT' },
  { id: 'the-read-instability-guard-fires-on-every-read',
    find: '    if enumerated is not None and os.path.normcase(enumerated) != os.path.normcase(landed):',
    replace: '    if enumerated is not None:',
    // Two named failures, and the smallness is the finding.  `read_published`
    // resolves every entry in the list it is about to hand out - that is where the
    // promise "every name here can be asked for" is kept - so a guard that fires on
    // every resolve fires at the *front door*.  Nothing downstream ever runs: the
    // checks that previously named this mutation answered about a release they
    // could no longer read, which is a different fact from the guard's own.  The
    // set is the two checks that need a view at all, and the guard itself.
    expect: ['a-published-release-can-be-read-at-all',
      'the-engine-unit-suite-passes'],
    guard: 'SENSITIVE_ACCESS_READ_UNSTABLE' },
  { id: 'the-query-is-not-checked-against-the-length-bound',
    find: "    if len(query) > MAX_QUERY_LENGTH:",
    replace: "    if False:",
    expect: ['the-engine-unit-suite-passes'] },
  { id: 'a-sentence-of-a-docstring-is-rewritten-and-nothing-else',
    // A docstring the reader can see and nothing else: the sentence is inside
    // `resolve`'s own documentation, which no check parses and no mutation of
    // behaviour can imitate.  It exists so that "the sweep goes red when the
    // engine changes" is measured against a change that must *not* go red - a
    // sweep that was red for every mutation would pass the same mutations.
    find: '    Asking the last question first would answer "not a material" for a request',
    replace: '    Asking the last question first would answer "not a material" for some request',
    expect: [] },
];
const MUTATION_INTENTS = {
  'the-internal-names-are-refused-late-as-not-in-the-release':
    '记账名必须在问文件系统之前、按名字拒掉。撤掉这一句，`versions` 与 `current.json` 仍然会被拒——'
    + '但拒它的是落点那一层，答成"不在发布里"。**结果一样，教出来的边界不一样**：'
    + '调用方会以为"列进清单就能读"，而这条边界是"从来没有交给你"。',
  'the-landing-is-judged-by-kind-rather-than-by-component':
    'Windows 目录联接不被 `os.path.islink` 报告（实测 False）而 `os.walk` 照样进去，'
    + '所以"落点是否还在被授予的目录里"只能按分量比较。'
    + '换成问"这是不是链接"，一条出界的联接会被答成"在里面"——'
    + '而所有不涉及联接的请求都还答得对，这正是它不显眼的原因。',
  'the-walk-forgets-which-directories-it-has-entered':
    '一个指回发布根的联接会让无记忆的走盘一次次重进同一棵树。'
    + '撤掉身份记忆，结果不是"错"，而是"进得更多"——'
    + '被具名失败的那一条量的正是两个计数（实测 320 与 5）。',
  'the-version-is-not-asked-to-be-sound-before-it-is-handed-over':
    '读者拿到手之前必须自己重算一遍清单完整性：把字节与清单对不上这条撤掉，'
    + '被追加过一行的版本会被照发不误，而摘要描述的是另一棵树。'
    + '被具名失败的那一条量的是"改过之后被拒、随后文件逐字节还原"。',
  'a-column-is-counted-in-code-units-rather-than-code-points':
    '列号的单位印在 pin 里（`code-points`），而两语言在补充平面字符处会错开一格。'
    + '把码点计数换成码元计数，一处补充平面之后的命中会多算一列——'
    + '而它在基本平面上给出的答案与正确实现完全相同，这也是这个陷阱的存在方式。',
  'the-index-drift-guard-fires-on-every-read':
    '守卫 `INDEX_DRIFT` 说的是"交出去的文本不是索引为之作保的那份文本"。'
    + '让它在每次读取时响：凡是需要读出一个发布才能往下走的场景都停了，'
    + '所以被具名失败的是那几条种子检查——**它们的存在正是为了在这种时候说一句人话，'
    + '而不是让扫描台以崩溃收场**。',
  'the-read-instability-guard-fires-on-every-read':
    '守卫 `READ_UNSTABLE` 不由任何输入触发：它说的是走盘与解析器对同一批路径给出两个答案，'
    + '而这只有在模块自己出错时才会发生。所以让它在每次读取时响，是它唯一能被观测到的办法。'
    + '它现在在**前门**就响——`read_published` 要逐条验过清单里的每个名字都能被解析回自己，'
    + '所以被具名失败的只有那两条"必须先读出一个发布"的检查；'
    + '从前它响在探针电池里，失败集更大，而大不等于更有力。',
  'the-query-is-not-checked-against-the-length-bound':
    '检索词的上限是一条边界而不是一条建议：撤掉它，超长检索词会被照搜不误。'
    + '**这一条没有独立的扫描检查为它具名**——它由单元测试具名，'
    + '所以失败集里只有单元测试那一格，这不是漏测，是这条边界的证据形态与别条不同。',
  'a-sentence-of-a-docstring-is-rewritten-and-nothing-else': '对照组：只改一句文档字符串，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
// A mutation writes a broken engine and puts the bytes back afterwards.  If this
// process is killed in between - a timeout, a closed window, Ctrl-C - the broken
// engine stays on disk and the next reader gets a tree whose reads fail for a
// reason that is in no document.  The restore runs on exit and on the three
// signals, synchronously, because an asynchronous write would not happen.
const PRISTINE = new Map();
const restoreAll = () => {
  for (const [path, before] of PRISTINE) {
    try { writeFileSync(path, before); } catch { /* nothing better to do while exiting */ }
  }
  PRISTINE.clear();
};
process.on('exit', restoreAll);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => { restoreAll(); process.exit(130); });
for (const mutation of MUTATIONS) {
  const path = join(REPO, ENGINE);
  const before = await readFile(path);
  // The engine is checked in with LF endings, and a multi-line anchor written with
  // `\n` would find nothing - a mutation that silently did not apply would then be
  // reported as "not caught", which is the wrong attribution.  The search is done
  // on the text with its line endings folded to LF, and the file is written back in
  // the convention it arrived in.
  const ending = before.toString('utf8').includes('\r\n') ? '\r\n' : '\n';
  const text = before.toString('utf8').replaceAll('\r\n', '\n');
  const edits = [{ find: mutation.find, replace: mutation.replace }, ...(mutation.and ?? [])];
  const counts = edits.map((edit) => text.split(edit.find).length - 1);
  if (counts.some((count) => count !== 1)) {
    mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], control: mutation.expect.length === 0,
      anchorsUnique: false, anchorHits: counts, expectedChecks: [...mutation.expect],
      expectedGuard: mutation.guard ?? null, observedGuards: [], caughtBy: [], unspent: [],
      verdict: 'anchor-not-unique', ok: false, restored: null, applied: false });
    continue;
  }
  let mutated = text;
  for (const edit of edits) mutated = mutated.replace(edit.find, edit.replace);
  PRISTINE.set(path, before);
  await writeFile(path, ending === '\n' ? mutated : mutated.replaceAll('\n', '\r\n'));
  const run = harness('sweep', ['--json']);
  // The engine's own unit suite runs under the mutation too, under the same check
  // id it carries everywhere else: a claim about a decision is a claim about the
  // tests that decision is written down in, and a claim about a test suite nobody
  // re-ran is prose.
  const unitUnder = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
    '-p', 'test_agent_access.py'], { cwd: join(REPO, 'python-core'), encoding: 'utf8' });
  await writeFile(path, before);
  PRISTINE.delete(path);
  // The sweep exits non-zero when a check failed, so the exit code cannot be this
  // file's evidence about whether the harness *ran*: a harness that reported four
  // failures and a harness that died before printing anything both exit 1, and
  // calling the first one `harness-crash` would attribute a measurement to a
  // broken probe.  What is read is the output: a document with a checks array is
  // an answer, and anything else is the probe itself having died.
  const document = (() => {
    try {
      const parsedRun = JSON.parse(run.stdout);
      return Array.isArray(parsedRun?.checks) ? parsedRun : null;
    } catch { return null; }
  })();
  const failed = document ? document.checks.filter((check) => !check.ok).map((check) => check.id)
    : ['harness-crash'];
  if (unitUnder.status !== 0 && !failed.includes('the-engine-unit-suite-passes'))
    failed.push('the-engine-unit-suite-passes');
  const guards = document ? document.guards ?? [] : [];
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
  mutations.push({ id: mutation.id, intent: MUTATION_INTENTS[mutation.id], control: mutation.expect.length === 0,
    anchorsUnique: true, anchorHits: counts, expectedChecks: [...mutation.expect],
    expectedGuard: mutation.guard ?? null, observedGuards: guards, caughtBy: failed, unspent, verdict,
    ok: verdict === 'caught-as-declared' || verdict === 'clean-control',
    restored: restoredBytes.equals(before), applied: true });
}
Object.assign(MEASUREMENTS, { mutations });
record('eight-mutations-were-declared-before-any-of-them-was-applied',
  MUTATIONS.filter((mutation) => mutation.expect.length > 0).length === 8
  && MUTATIONS.filter((mutation) => mutation.expect.length === 0).length === 1
  && mutations.every((mutation) => mutation.verdict !== 'anchor-not-unique'),
  `${MUTATIONS.length} 个变异，其中 ${MUTATIONS.filter((m) => m.expect.length > 0).length} 个声明了失败集，`
  + '锚点逐条唯一');
record('every-mutation-was-caught-by-the-check-that-named-it',
  mutations.filter((mutation) => !mutation.control).every((mutation) => mutation.ok),
  JSON.stringify(mutations.map((mutation) => `${mutation.id}:${mutation.verdict}`)));
record('the-control-mutation-left-the-sweep-green',
  mutations.filter((mutation) => mutation.control).length === 1
  && mutations.some((mutation) => mutation.verdict === 'clean-control'),
  '只改一句文档字符串的变异没有让任何检查变红');
record('every-mutation-restored-its-file-byte-for-byte',
  mutations.every((mutation) => (mutation.applied ? mutation.restored === true : mutation.restored === null)),
  `${mutations.filter((mutation) => mutation.applied).length} 个变异改动了引擎并逐字节还原，`
  + `${mutations.filter((mutation) => !mutation.applied).length} 个从未落笔`);
record('every-mutation-declares-why-it-exists',
  mutations.every((mutation) => typeof mutation.intent === 'string' && mutation.intent.trim().length > 0),
  `${mutations.length} 条意图记录在案`);
// The two guards are this layer's own "the module contradicted itself" clauses, so
// they have to be *observed* firing rather than asserted to exist: "the sweep went
// red" is not the same statement as "the guard that exists for this mistake is what
// fired".  A harness that died on the guard would answer `harness-crash`, which
// measures the harness rather than the guard.
for (const [code, when] of [['SENSITIVE_ACCESS_INDEX_DRIFT', '索引里的条目与盘上那份字节对不上'],
  ['SENSITIVE_ACCESS_READ_UNSTABLE', '走盘与解析器对同一批路径给出两个答案']]) {
  record(`the-${code.replace('SENSITIVE_ACCESS_', '').toLowerCase().replaceAll('_', '-')}`
    + '-guard-is-load-bearing-and-was-observed',
  observedGuards.has(code) && mutations.some((mutation) => mutation.expectedGuard === code
    && mutation.observedGuards.includes(code)),
  `${when}时 ${code} 真的响过（按名字认出，而不是崩成 harness-crash）`);
}
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => AGENT_ACCESS_GUARD_CODES.includes(guard)),
  `变异下观察到守卫码：${[...observedGuards].join('、') || '（无）'}`);
const afterSweep = harness('sweep', ['--json']);
record('the-sweep-is-green-once-the-engine-is-restored',
  afterSweep.status === 0 && JSON.parse(afterSweep.stdout).checks.every((check) => check.ok)
  && (JSON.parse(afterSweep.stdout).guards ?? []).length === 0,
  '没有给下一个读者留下红的产物，也没有留下会误响的守卫');

// --- bindings and limits --------------------------------------------------
// The sources the evidence is *about*.  The JavaScript graders (this file and the
// product tests that read the same documents) are deliberately absent: an evidence
// file that went stale whenever the way it is read was edited would be bound to the
// wrong thing, and the Python unit suite - which is part of what the engine is -
// stays bound.
const BOUND = [
  'python-core/desensitizer_core/publish/agent_access.py',
  'python-core/desensitizer_core/publish/__init__.py',
  'python-core/tests/test_agent_access.py',
  'desktop/shared/agent-access-contract.ts',
  'tools/review/agent_access_harness.py',
  'tools/review/export-agent-access-contracts.mjs',
  'tools/review/make-atomic-release-fixtures.mjs',
  'contracts/publish/agent-access-v1.json',
  'contracts/publish/agent-access-document-v1.json',
  'contracts/publish/agent-access-answer-v1.json',
  'tests/product/fixtures/atomic-release-cases.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  `本产物是 T07.5 的交付证据：只读 Agent 读取边界版本 ${AGENT_ACCESS_VERSION}。`
  + '被授予一个发布目录之后能读什么、能搜到什么、什么被拒绝，全部由 Python 引擎算出；'
  + 'TypeScript 侧只做词汇、名字折叠、段落坐标与形状校验，它不读盘。',
  '**"真实 Agent"在这一层仍是空的宿主**：语料里的读者是一个只拿到目录路径的独立进程，'
  + '它证明了"有且仅有发布目录"这一条权限下能读到什么，但**没有接入任何模型、没有 IPC、'
  + '没有把这份目录交给一个会自己决定去读哪里的程序**。所以"无法访问内部区"这句在本产物里的'
  + '含义是"顺着授予的那条路径够不到"，而不是"一个自主程序不会换条路"。',
  '**请求电池只覆盖想得到的问法**：25 条探针覆盖了形状、分段、名字与格式四类，'
  + '但"所有可能的路径拼写"不是一个能被枚举的集合。补上另一半的是'
  + '`internal_tree_findings`——它从授予目录之上独立枚举一遍，'
  + '所以"那里确实有东西、而通过授予读不到"是两边合起来才成立的。',
  'Windows 目录联接不被 `os.path.islink` 报告（实测 False）而 `os.walk` 照样进去，'
  + '实测只在本机这一种联接形态上做过：**文件符号链接沙箱不允许创建**（`WinError 14007`），'
  + '**别的操作系统上的联接、绑定挂载与挂载点都没有被测**。判据比的是落点分量，'
  + '而落点分量在别的平台上的语义没有被这份语料问到。',
  '顺序规则（`pathOrder: utf8-bytes`）在这份语料里**只能靠发布树来证，读者手里那份清单测不到它**：'
  + '发布树里有 1 对名字能让两种排法分道（两个补充平面／私用区 PNG），'
  + '而读者的条目是十六进制编号与两个固定名字，一对都没有。'
  + '这不是缺口而是一条测量结果，但它意味着**"别的语言里任何一处自己排条目的地方"都没有被测**。',
  '检索是逐字匹配（两边 `casefold`）：**没有分词、没有近似、没有相关度排序**，'
  + '所以"检索完成"在这份语料里的含义是"每处字面命中都被报出且位置正确"，'
  + '不是"找到了相关的材料"。大小写折叠用的是 `casefold()`，'
  + '它在少数区域相关的码点上与 `lower()` 不同，而只有 ASCII 与全角两种形状被测。',
  '列号的单位印进 pin（`columnUnit: code-points`），本文件在补充平面字符之后实测过一次；'
  + '**行长超过一行显示宽度时列号的语义（是列号还是字符偏移）没有被测**——'
  + '语料里的段落都是短行。',
  '段落划分规则印进 pin（`paragraphSplit: on-empty-lines`），'
  + '**没有软换行、没有硬换行、没有缩进代码块、没有 Setext 标题的样本**：'
  + '本层不解析 Markdown，它按空行划线，而"一份真的 Markdown 里这种划法与渲染器一致"没有被验证。',
  '两个守卫码（`INDEX_DRIFT`、`READ_UNSTABLE`）不由任何输入触发：'
  + '它们说的是模块自己前后矛盾，所以各由一个变异证一次，而不是靠编造输入去够；'
  + '扫描台按名字认出守卫并继续，所以守卫响起时被具名失败的是具体那几条检查，不是一次崩溃。',
  '上限（512 份材料、4 MiB 文本、200 处命中、256 字检索词）**只有检索词那一条被测到**，'
  + '而且是由单元测试而非扫描台具名（见变异表里那条的意图）。'
  + '另外三个上限**没有被这份语料触发过**：语料只有 4 份材料、几百字节。',
  '夹具是合成的：一个版本、四份材料、五个段落，加一组名字探针。'
  + '本层验证的是边界与坐标，**不是脱敏质量**；'
  + `语料由 \`make-atomic-release-fixtures.mjs\` 生成并被 \`--check\` 绑定。`,
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 8,
  `${knownLimitations.length} 条已知限制记录在案`);

const artifact = {
  schemaVersion: 1,
  task: 'T07.5',
  generatedAt: new Date().toISOString(),
  accessVersion: AGENT_ACCESS_VERSION,
  productionReady: false,
  syntheticOnly: true,
  ipcConnected: false,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: sha256(canonical(agentAccessContract)),
  sourceSha256,
  knownLimitations,
};
// The two hygiene checks come last but one: they measure the artifact *as it will
// be written*, and `artifact.checks` is the very array the checks are recorded
// into, so the snapshot below carries every check that came before.  Their own two
// details are therefore the only text they cannot see, and both are written to name
// no path and no document: a "leaks nothing" check whose own explanation contained
// the thing it forbids would be the exact failure it is written to catch, and it
// would pass while doing so.
const serialised = JSON.stringify(artifact);
// The corpus really does carry text, and every piece of it long enough to be a
// value has to be absent from the evidence: a detail that quoted the wording a
// release was built from would be a leak dressed as an explanation.  Measured
// against the fixture rather than against a list of remembered strings, so a corpus
// that grows is covered too.
const fixture = JSON.parse(readFileSync(join(REPO, FIXTURE), 'utf8'));
const corpusTexts = fixture.releases.flatMap((release) => [release.heading, release.body])
  .filter((text) => typeof text === 'string' && text.trim().length >= 6);
const leaked = corpusTexts.filter((text) => serialised.includes(text));
record('the-artefact-carries-no-release-text',
  corpusTexts.length >= 3 && leaked.length === 0,
  leaked.length ? `产物里出现了夹具正文：${leaked.map((text) => text.slice(0, 6)).join('、')}…`
    : `夹具里 ${corpusTexts.length} 段正文没有一段出现在产物里：只带计数、指纹、拒绝码与相对路径名`);
record('the-artefact-leaks-neither-a-path-nor-a-value',
  !DRIVE_LIKE.test(serialised) && !/\.runtime|node_modules/.test(serialised)
  && !serialised.includes(REPO_NAME) && !serialised.includes(HARNESS.replace('/', '\\')),
  '相对路径、计数与指纹：盘符路径、本仓库目录名、构建目录与运行目录都搜不到');

// A check that does not explain itself is a comment, and the readers of this table
// are other programs: one line, non-empty, and short enough to stay a line.  It is
// recorded last so that the count it reports is the whole table - everything except
// itself, which is the one check it cannot read.
const shapeless = CHECKS.filter((check) => !check.detail.trim() || check.detail.includes('\n')
  || check.detail.length > 400);
record('every-check-explains-itself-in-one-line',
  CHECKS.length + 1 >= 60 && shapeless.length === 0,
  shapeless.length ? `自述不成形的检查：${shapeless.map((check) => check.id).join('、')}`
    : `连同本条共 ${CHECKS.length + 1} 条检查逐条自述：一行、非空、不超过 400 字`);
// An id repeated in this table is two measurements wearing one name: a reader that
// keys by id keeps the last, and the one it dropped is exactly the one that might
// have failed.  Written as its own check because it is the one thing a reader of
// this file cannot see from any single line of it.
const repeated = [...new Set(CHECKS.map((check) => check.id))]
  .filter((id) => CHECKS.filter((check) => check.id === id).length > 1);
record('no-two-checks-in-this-table-share-a-name', repeated.length === 0,
  repeated.length ? `重名的检查：${repeated.join('、')}`
    : `${new Set(CHECKS.map((check) => check.id)).size} 个检查名各自只出现一次`);

// `status` is written last and is nothing but the aggregate of the checks; a
// conclusion that could be typed in is a conclusion that can outlive its checks.
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'agent-access-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
