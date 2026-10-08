// Acceptance for the atomic release publisher (T07.4).
//
//   node tools/review/run-atomic-release-acceptance.mjs
//
// The task's sentence is "stage outside the Agent root on the same volume, make an
// immutable version, then move `current.json` with a single file-replace; recover
// from an interruption and go back without overwriting the release that was safe",
// and every clause of it is measured against something other than the code that
// says it:
//
// **"Interrupted" means a process that stops existing.**  Eight children are
// spawned, each told to `os._exit(70)` at one of the eight points the contract
// prints, and each is really killed there.  A raised exception would run the
// `finally` blocks and the destination cleanup of whatever was on the stack; a
// process that ends without unwinding does not, and only the second is what a
// power cut does.  The killing and the recovery are two more processes again,
// because a caller that recovers from a condition it arranged in its own memory is
// not recovering from one it found.
//
// **The pointer is a byte string, not a document that parses.**  After every
// interruption the bytes of `current.json` are compared with the bytes the
// previous release left and with the bytes a completed publish writes: it has to
// be one of the two, exactly.  "It still parses as JSON" would pass on a truncated
// pointer about as often as it failed, which is the kind of check that reports the
// weather.  Both answers have to be *met* somewhere in the matrix, or the check
// would pass on a layer that never moved the pointer at all.
//
// **Two languages have to agree about something that looks like nothing.**  The
// manifest lists its entries in `utf8-bytes` order, and the corpus holds two names
// a naive UTF-16 sort would put the other way round - so "the order agrees" is a
// measurement rather than two sorts agreeing with themselves.  The `contentDigest`
// is recomputed here, in JavaScript, from the files on disk: a third
// implementation of a quantity two boards already compute, and the only one that
// does not share the engine's own walk.
//
// **Both guards are the layer contradicting itself**, so each is proved by a
// mutation rather than by an input.  One of them is reachable by arranging for a
// candidate to move between two of the layer's own steps - and that arrangement is
// a scenario here, measured in both directions so it cannot pass on an engine
// whose guard fires always.  The other cannot be reached by anything, so the
// mutation that makes it fire is the only evidence it exists.  Every mutation
// declares, before it is applied, the checks it must break: the failing set has to
// be *exactly* the one named, so a check that happened to fail for another reason
// is reported as the wrong attribution it is.  One control mutation rewrites a
// sentence of a docstring and must leave the sweep green.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ATOMIC_RELEASE_VERSION, PUBLISH_CHECKPOINTS, PUBLISH_CODES, PUBLISH_GUARD_CODES,
  PUBLISH_MANIFEST_NAME, PUBLISH_STAGES, PUBLISH_STOP_CODES,
  atomicReleaseContract, publishExtensionOf, publishPlacement, publishReleaseIdRefusal,
  releaseJournalSchema, releaseManifestSchema, releasePointerSchema,
} from '../../desktop/shared/atomic-release-contract.ts';

const REPO = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ARTIFACTS = join(REPO, 'artifacts', 'T07.4');
const PYTHON = join(REPO, '.runtime', 'python', 'python.exe');
const ENGINE = 'python-core/desensitizer_core/publish/atomic_release.py';
const HARNESS = 'tools/review/atomic_release_harness.py';
const FIXTURE = 'tests/product/fixtures/atomic-release-cases.json';
// Where the sweep leaves the release area it published.  Read once, at the top,
// while the engine is untouched: everything the JavaScript side says about a
// published version is said about these bytes, and a later mutation phase must not
// be able to change the answer.
const SWEPT = join(REPO, '.runtime', 't074-harness');
const ACCEPT = join(REPO, '.runtime', 't074-acceptance');
// A Windows drive path is a *single* letter at a token boundary.  Written this way
// rather than as `[A-Za-z]:[\\/]`, which also matches the `p://` inside `http://` -
// and a "leaks no path" check that went red because a limitation mentioned a URL
// would be a check a reader learns to ignore.
const DRIVE_LIKE = /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/;
const REPO_NAME = REPO.split(/[\\/]/).filter(Boolean).pop();
const CHECKS = [];
const MEASUREMENTS = {};

const record = (id, ok, detail = '') => CHECKS.push({ id, ok: Boolean(ok), detail: String(detail).slice(0, 400) });
// A phase line per step, on the clock, written *before* the step rather than
// after it.  The table is printed once at the very end, so without these a run
// that is merely slow and a run that is wedged are the same thing from outside:
// a log that stopped growing.  `stderr`, because `stdout` belongs to the table.
//
// Local wall-clock on purpose.  A reader uses these lines *while the run is
// live*, by comparing them with their own clock; a bare UTC stamp reads as
// eight hours stale in +08:00, which is the one reading that would make a
// healthy long run look like a log left over from last night.
const stage = (what) => process.stderr.write(`[${new Date().toTimeString().slice(0, 8)}] ${what}\n`);
// A child that overruns its budget is killed by `spawnSync` itself, which returns
// control to the mutation loop and therefore to the write-back that puts the
// engine back.  That is the whole point of the number: it is a restore guarantee,
// not a verdict about the product - an overrun is recorded as a missing
// measurement, never as a pass.  Sized from this machine rather than guessed: one
// sweep measured 39s and the engine's own suite 4s, so these leave two orders of
// magnitude of room for a loaded machine and still bound the run.
const HARNESS_BUDGET_MS = 15 * 60 * 1000;
const UNIT_BUDGET_MS = 5 * 60 * 1000;
const harness = (command, args = [], env = {}) => spawnSync(PYTHON, ['-B', HARNESS, command, ...args],
  { cwd: REPO, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: HARNESS_BUDGET_MS,
    env: { ...process.env, ...env } });
const lastLine = (result) => (result.stderr || result.stdout).split('\n')
  .filter(Boolean).slice(-1).join(' ').replace(/[A-Za-z]:[\\/][^\s"')]*/g, '<path>');
const parsed = (result) => { try { return JSON.parse(result.stdout); } catch { return null; } };
const digestOf = async (path) => createHash('sha256')
  .update((await readFile(join(REPO, path), 'utf8')).replaceAll('\r\n', '\n'), 'utf8').digest('hex');
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const sha256Bytes = (buffer) => createHash('sha256').update(buffer).digest('hex');
// One spelling for a value, so two objects are compared as *data* rather than as
// text.  This is `json.dumps(sort_keys=True, separators=(',', ':'), ensure_ascii=False)`
// written in the other language - which is why it is also the form the
// `contentDigest` is recomputed over below, rather than a comparison of two
// printings of one value.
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
stage('the engine unit suite (test_atomic_release.py)');
const unit = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
  '-p', 'test_atomic_release.py'],
  { cwd: join(REPO, 'python-core'), encoding: 'utf8', timeout: UNIT_BUDGET_MS });
// The runner's verdict is one word ("OK"), and a word is not a measurement: the
// count it prints for itself is what tells a reader the suite was not empty.  Read
// from its output rather than written here, so a suite that lost its cases cannot
// keep this line looking healthy.
const unitLines = `${unit.stdout}\n${unit.stderr}`.split('\n').map((line) => line.trim())
  .filter(Boolean).map((line) => line.replace(/[A-Za-z]:[\\/][^\s"')]*/g, '<path>'));
const ranLine = unitLines.find((line) => /^Ran \d+ tests? in /.test(line));
record('the-engine-unit-suite-passes', unit.status === 0,
  `${ranLine ?? '未报出用例数'}；判定 ${unitLines.slice(-1).join(' ') || '无输出'}`);

stage('the sweep, on the unrestored engine');
const sweepRun = harness('sweep', ['--json']);
if (sweepRun.status !== 0) record('the-sweep-runs', false, lastLine(sweepRun));
const sweep = sweepRun.status === 0 ? JSON.parse(sweepRun.stdout) : { checks: [], measurements: {}, guards: [] };
Object.assign(MEASUREMENTS, { engine: sweep.measurements ?? {} });
for (const check of sweep.checks ?? []) record(check.id, check.ok, check.detail);
record('the-sweep-ran-every-check', (sweep.checks?.length ?? 0) >= 37, `${sweep.checks?.length ?? 0} 条检查`);
record('the-sweep-tripped-over-no-guard-of-its-own-accord', (sweep.guards ?? []).length === 0,
  `一次干净扫描里本层没有自相矛盾（未预料的守卫 ${(sweep.guards ?? []).length} 个）`);

const fixture = JSON.parse(await readFile(join(REPO, FIXTURE), 'utf8'));
stage('the fixture and the contract pins, asked of their own generators');
const fixtureRun = spawnSync(process.execPath, ['tools/review/make-atomic-release-fixtures.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8', timeout: UNIT_BUDGET_MS });
record('the-fixture-is-what-its-generator-produces', fixtureRun.status === 0, lastLine(fixtureRun));
const pinRun = spawnSync(process.execPath, ['tools/review/export-atomic-release-contracts.mjs', '--check'],
  { cwd: REPO, encoding: 'utf8', timeout: UNIT_BUDGET_MS });
record('the-checked-in-contracts-are-what-their-generator-produces', pinRun.status === 0, lastLine(pinRun));

// The published area, captured now and read from memory afterwards.  `s1` is the
// sweep's own first case: one release, published by the three boards below this
// one, killed at nothing.
const RELEASE_A = fixture.releases[0].releaseId;
const RELEASE_B = fixture.releases[1].releaseId;
const VERSION_A = join(SWEPT, 's1', 'agent', 'versions', RELEASE_A);
const pointerText = readFileSync(join(SWEPT, 's1', 'agent', atomicReleaseContract.pointerName), 'utf8');
const manifestText = readFileSync(join(VERSION_A, atomicReleaseContract.manifestName), 'utf8');
const canonicalRoot = realpathSync(join(SWEPT, 's1', 'agent'));
const rootKey = createHash('sha256').update((process.platform === 'win32'
  ? canonicalRoot.toLowerCase() : canonicalRoot).replaceAll('\\', '/'), 'utf8').digest('hex');
const journalText = readFileSync(join(SWEPT, 's1',
  `${atomicReleaseContract.journalName.slice(0, -5)}-${rootKey}.json`), 'utf8');
const pointer = JSON.parse(pointerText);
const manifest = JSON.parse(manifestText);
const journal = JSON.parse(journalText);

// --- (A) the pin, the engine and the renderer print one vocabulary ---------
const pinned = JSON.parse(await readFile(join(REPO, 'contracts/publish/atomic-release-v1.json'), 'utf8'));
const engineContractRun = harness('contract');
const engineContract = engineContractRun.status === 0 ? parsed(engineContractRun) : null;
const vocabDiffer = engineContract
  ? [...new Set([...Object.keys(pinned), ...Object.keys(atomicReleaseContract), ...Object.keys(engineContract)])]
    .filter((key) => canonical(pinned[key]) !== canonical(atomicReleaseContract[key])
      || canonical(pinned[key]) !== canonical(engineContract[key]))
  : ['（引擎契约无法读取）'];
record('the-pin-the-engine-and-the-renderer-print-one-vocabulary',
  Boolean(engineContract) && vocabDiffer.length === 0,
  vocabDiffer.length === 0 && engineContract
    ? `${Object.keys(pinned).length} 个契约键逐一比对：Python 引擎、TypeScript 契约与签入的 pin 三方一致`
      + `（${pinned.stopCodes.length} 个停码分在 ${pinned.stages.length} 个阶段、${pinned.guardCodes.length} 个守卫、`
      + `${pinned.checkpoints.length} 个检查点）`
    : `不一致：${vocabDiffer.slice(0, 3).join('、') || '（引擎契约无法读取）'}`);

// The enumeration identity, both ways round: a stop belongs to exactly one stage
// and the stages account for all of them; a guard is in the code list and in no
// stage at all.  A one-way test would pass on a code that belonged to two stages,
// and a stage list that had quietly lost an entry would still look like a list.
const stageOf = (code) => PUBLISH_STAGES.filter((stage) => atomicReleaseContract.stageCodes[stage].includes(code));
const twiceStaged = PUBLISH_STOP_CODES.filter((code) => stageOf(code).length !== 1);
const stagesMissAStop = PUBLISH_STAGES.filter((stage) => atomicReleaseContract.stageCodes[stage]
  .some((code) => !PUBLISH_STOP_CODES.includes(code)));
const unaccounted = PUBLISH_STAGES.flatMap((stage) => atomicReleaseContract.stageCodes[stage]);
record('every-stop-is-answered-at-exactly-one-stage-and-every-guard-at-none',
  twiceStaged.length === 0 && stagesMissAStop.length === 0
  && unaccounted.length === PUBLISH_STOP_CODES.length
  && PUBLISH_GUARD_CODES.every((code) => stageOf(code).length === 0 && PUBLISH_CODES.includes(code)),
  `${PUBLISH_STOP_CODES.length} 个停码各自恰好属于一个阶段，四个阶段的并集与停码表逐条相同；`
  + `${PUBLISH_GUARD_CODES.length} 个守卫在码表里但不属于任何阶段`);
record('the-checkpoints-are-the-eight-names-the-contract-prints-in-that-order',
  canonical(PUBLISH_CHECKPOINTS) === canonical(engineContract?.checkpoints)
  && canonical(PUBLISH_CHECKPOINTS) === canonical(pinned.checkpoints),
  `八个检查点：${PUBLISH_CHECKPOINTS.join('、')}`);

// --- (B) one name and one version number, answered in both languages -------
// The battery is the vocabulary's own shapes, each one on a name of its own; a
// fold that only ever ran against one corpus has been compared with itself.
const namesRun = parsed(harness('names'));
const nameAnswers = namesRun?.names ?? [];
const nameMismatch = nameAnswers.map((answer) => {
  const mine = { extension: publishExtensionOf(answer.name),
    extensions: [...(publishPlacement(answer.directory) ?? [])] };
  return canonical(mine) === canonical({ extension: answer.extension, extensions: answer.extensions })
    ? null : { name: answer.name, directory: answer.directory, mine, theirs: answer };
}).filter(Boolean);
record('the-engine-and-this-file-answer-one-name-the-same-way',
  nameAnswers.length >= 12 && nameMismatch.length === 0,
  nameMismatch.length ? `不一致：${nameMismatch.slice(0, 3).map((item) => `${item.name}／${item.directory}`).join('、')}`
    : `${nameAnswers.length} 个名字的扩展名与所在目录，两种语言逐条给出同一个答案`);
const idAnswers = namesRun?.releaseIds ?? [];
const idMismatch = idAnswers.map((answer) => {
  const refused = publishReleaseIdRefusal(answer.releaseId) !== null;
  return refused === answer.refused ? null : { releaseId: answer.releaseId, mine: refused, theirs: answer.refused };
}).filter(Boolean);
record('the-engine-and-this-file-answer-one-version-number-the-same-way',
  idAnswers.length >= 16 && idMismatch.length === 0,
  idMismatch.length ? `不一致：${idMismatch.slice(0, 3).map((item) => JSON.stringify(item.releaseId)).join('、')}`
    : `${idAnswers.length} 个版本号形状，两种语言逐条给出同一个接受／拒绝（拒了 `
      + `${idAnswers.filter((answer) => answer.refused).length} 个）`);

// --- (C) the published version, read from JavaScript -----------------------
// The version's files, walked here rather than taken from the manifest: the
// manifest is the claim, and a claim read back from itself is not a check.
const ownEntries = (directory) => {
  const found = [];
  for (const name of readdirSync(directory).sort(byBytes)) {
    const full = join(directory, name);
    if (statSync(full).isDirectory()) {
      const extensions = publishPlacement(name);
      if (extensions === null) continue;
      for (const leaf of readdirSync(full).sort(byBytes)) {
        if (!extensions.includes(publishExtensionOf(leaf))) continue;
        const bytes = readFileSync(join(full, leaf));
        found.push({ path: `${name}/${leaf}`, byteSize: bytes.length, digest: sha256Bytes(bytes) });
      }
    } else if (name === PUBLISH_MANIFEST_NAME) {
      continue;
    } else if (atomicReleaseContract.rootFiles.includes(name)) {
      const bytes = readFileSync(full);
      found.push({ path: name, byteSize: bytes.length, digest: sha256Bytes(bytes) });
    }
  }
  return found.sort((left, right) => byBytes(left.path, right.path));
};
const walked = ownEntries(VERSION_A);
const listed = manifest.entries.map((entry) => entry.path);
const naive = [...listed].sort();
record('the-entries-are-listed-in-the-order-the-contract-prints',
  canonical(listed) === canonical(walked.map((entry) => entry.path))
  && canonical(listed) === canonical([...listed].sort(byBytes)),
  `${listed.length} 个条目按 utf-8 字节序排列；同样的名字按码元排会变成另一种顺序（`
  + `${canonical(naive) === canonical(listed) ? '这次恰好相同' : '两条规则在这批名字上确实分歧'}）`);
// The trap itself, narrowed to the two names the fixture put in the corpus for
// exactly this: if both orders agreed about them, this check would be a sentence.
const pair = listed.filter((path) => path.startsWith('assets/')
  && fixture.orderNames.some((name) => path === `assets/${name}`));
record('the-corpus-holds-two-names-the-two-order-rules-disagree-about',
  pair.length === 2 && canonical([...pair].sort(byBytes)) !== canonical(naive.filter((path) => pair.includes(path))),
  `\`${pair.map((path) => path.split('/').pop().split('').map((character) => character.charCodeAt(0) > 127
    ? `U+${character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`
    : character).join('')).join('、')}\` 按字节排与按码元排的前后关系相反`);
// A third implementation of the digest two boards already compute, and the only
// one that does not share the engine's walk.
const recomputedDigest = sha256(canonical(walked.map((entry) => ({
  path: entry.path, byteSize: entry.byteSize, digest: entry.digest,
}))));
record('a-second-language-recomputes-the-content-digest-from-the-files',
  recomputedDigest === manifest.contentDigest && walked.length === manifest.counts.entryCount
  && manifest.counts.byteCount === walked.reduce((total, entry) => total + entry.byteSize, 0),
  `在 JavaScript 里重新走盘得到 ${walked.length} 个条目、`
  + `${walked.reduce((total, entry) => total + entry.byteSize, 0)} 字节，内容摘要与清单里的 `
  + `${manifest.contentDigest.slice(0, 16)}… 逐位相同`);

// The three documents are shapes, and a shape with no call site is a comment.
const shapeVerdict = (schema, document) => {
  try { schema.parse(document); return null; } catch { return 'refused'; }
};
const shapeOk = shapeVerdict(releasePointerSchema, pointer) === null
  && shapeVerdict(releaseManifestSchema, manifest) === null
  && shapeVerdict(releaseJournalSchema, journal) === null;
record('the-three-documents-on-disk-are-the-shapes-the-pin-declares', shapeOk,
  `盘上的指针（${Object.keys(pointer).length} 个键）、清单（${Object.keys(manifest).length} 个）`
  + `与日志（${Object.keys(journal).length} 个）各自通过它自己那份 schema`);

// `z.toJSONSchema` drops `superRefine`, and every point of these three shapes is
// in the refinement - so each one is fed a lie rather than trusted.  An honest
// document that parsed is not evidence about the clause that makes it honest.
const LIES = [
  ['指针的版本路径不是它的编号蕴含的那一条', releasePointerSchema,
    { ...pointer, versionPath: 'versions/somebody-elses-directory' }],
  ['指针说自己是自己的上一版', releasePointerSchema,
    { ...pointer, previousReleaseId: pointer.releaseId }],
  ['清单的计数不是它所数的东西', releaseManifestSchema,
    { ...manifest, counts: { ...manifest.counts, entryCount: manifest.counts.entryCount + 1 } }],
  ['清单的条目不是按路径字节序排的', releaseManifestSchema,
    { ...manifest, entries: [...manifest.entries].reverse() }],
  ['清单把自己也描述进去了', releaseManifestSchema,
    { ...manifest, entries: [...manifest.entries, { path: PUBLISH_MANIFEST_NAME, byteSize: 1,
      digest: '0'.repeat(64) }].sort((left, right) => byBytes(left.path, right.path)) }],
  ['日志说自己闲着，却报着一个版本号', releaseJournalSchema,
    { ...journal, state: 'idle', releaseId: RELEASE_A, staging: null }],
  ['日志说候选已经就位，却报不出是哪个版本', releaseJournalSchema,
    { ...journal, state: 'committed', releaseId: null, staging: null }],
  ['日志说正在暂存，候选名却不是本层的前缀', releaseJournalSchema,
    { ...journal, state: 'staging', releaseId: null, staging: 'somebody-elses-directory' }],
];
const believed = LIES.filter(([, schema, document]) => shapeVerdict(schema, document) === null);
record('every-lie-the-shapes-are-written-against-is-actually-refused',
  believed.length === 0 && LIES.length === 8,
  believed.length ? `这些谎被当成了真的：${believed.map(([label]) => label).join('、')}`
    : `${LIES.length} 条谎各被它那一份 schema 拒掉（三条形状的判据都在 \`superRefine\` 里，`
      + '而 `toJSONSchema` 会把它丢掉，所以只能喂它一条谎来问）');

// --- (D) the interruption, killed from here -------------------------------
stage('(D) eight interrupted publishes, each killed at one checkpoint');
const seed = async (area, releaseIds) => {
  await mkdir(join(area, 'agent'), { recursive: true });
  const root = join(area, 'agent');
  const work = join(area, 'work');
  for (const releaseId of releaseIds) {
    const run = harness('publish', ['--root', root, '--release', releaseId, '--work', work]);
    if (run.status !== 0) return { ok: false, why: lastLine(run) };
  }
  return { ok: true, root, work };
};
await rm(ACCEPT, { recursive: true, force: true });
const reference = await seed(join(ACCEPT, 'reference'), [RELEASE_A, RELEASE_B]);
const pointerAfterTwo = reference.ok ? readFileSync(join(reference.root, atomicReleaseContract.pointerName)) : null;
const crashes = [];
for (const checkpoint of PUBLISH_CHECKPOINTS) {
  const area = join(ACCEPT, checkpoint);
  stage('(D) checkpoint ' + checkpoint);
  const seeded = await seed(area, [RELEASE_A]);
  if (!seeded.ok) { crashes.push({ checkpoint, seeded: false, why: seeded.why }); continue; }
  const before = parsed(harness('state', ['--root', seeded.root]));
  const oldPointer = readFileSync(join(seeded.root, atomicReleaseContract.pointerName));
  const killed = harness('crash', ['--root', seeded.root, '--release', RELEASE_B, '--work', seeded.work],
    { T074_CHECKPOINT: checkpoint });
  const interrupted = parsed(harness('state', ['--root', seeded.root]));
  const reached = (() => {
    try { return readFileSync(join(seeded.root, atomicReleaseContract.pointerName)); } catch { return null; }
  })();
  const recovered = parsed(harness('recover', ['--root', seeded.root]));
  const after = parsed(harness('state', ['--root', seeded.root]));
  const same = (left, right) => Boolean(left) && Boolean(right) && left.equals(right);
  crashes.push({ checkpoint, seeded: true, exit: killed.status,
    pointer: reached === null ? 'absent' : same(reached, oldPointer) ? 'previous'
      : same(reached, pointerAfterTwo) ? 'new' : 'neither',
    oldPointerByteCount: oldPointer.length,
    stagingOutside: interrupted?.staging ?? [], stagingInside: interrupted?.stagingInsideRoot ?? [],
    journalState: interrupted?.journal?.state ?? null,
    versionBefore: before?.versions?.find((entry) => entry.releaseId === RELEASE_A),
    versionAfterInterruption: interrupted?.versions?.find((entry) => entry.releaseId === RELEASE_A),
    versionAfterRecovery: after?.versions?.find((entry) => entry.releaseId === RELEASE_A),
    recovered, after });
}
const answered = crashes.filter((entry) => entry.seeded);
record('a-release-can-be-seeded-to-interrupt', answered.length === PUBLISH_CHECKPOINTS.length,
  answered.length === PUBLISH_CHECKPOINTS.length
    ? `${answered.length} 个检查点各播出了一个待中断的发布`
    : `${answered.length}/${PUBLISH_CHECKPOINTS.length} 个检查点完成了播种`);
record('eight-killed-children-exit-at-the-points-they-were-told-to',
  answered.length === PUBLISH_CHECKPOINTS.length && answered.every((entry) => entry.exit === 70),
  `${answered.filter((entry) => entry.exit === 70).length}/${PUBLISH_CHECKPOINTS.length} 个子进程在指定检查点以 70 退出`
  + '（不是异常展开，是进程直接消失）');
const kinds = new Set(answered.map((entry) => entry.pointer));
record('every-interruption-leaves-the-pointer-either-the-old-bytes-or-the-new-ones',  answered.every((entry) => entry.pointer === 'previous' || entry.pointer === 'new')
  && kinds.size === 2,
  `八处中断后 \`${atomicReleaseContract.pointerName}\` 的字节：`
  + `${answered.map((entry) => `${entry.checkpoint}=${entry.pointer}`).join('、')}`
  + `（旧版 ${answered[0]?.oldPointerByteCount ?? 0} 字节；两种答案都被遇到，没有一个是别的什么）`);
record('no-interruption-leaves-a-candidate-inside-the-release-root',
  answered.every((entry) => entry.stagingInside.length === 0 && entry.after.stagingInsideRoot.length === 0)
  && answered.slice(0, 3).every((entry) => entry.stagingOutside.length >= 1),
  '八处中断后发布根里都没有候选；前三个检查点上候选留在发布根的父目录里'
  + `（各为 ${answered.slice(0, 3).map((entry) => entry.stagingOutside.length).join('/')} 个），`
  + '恢复之后父目录里也没有了');
record('no-interruption-changes-the-release-that-was-current',
  answered.every((entry) => entry.versionAfterInterruption?.treeDigest === entry.versionBefore?.treeDigest
    && entry.versionAfterInterruption?.manifestDigest === entry.versionBefore?.manifestDigest
    && entry.versionAfterRecovery?.treeDigest === entry.versionBefore?.treeDigest),
  `上一版 \`${RELEASE_A}\` 的清单摘要与逐条目树摘要在八处中断之后、以及恢复之后都与中断前相同`
  + `（树摘要 ${answered[0]?.versionBefore?.treeDigest?.slice(0, 16) ?? '？'}…）`);
record('an-interruption-leaves-a-record-of-the-publish-that-was-in-flight',
  answered.every((entry) => (entry.checkpoint === 'done' ? entry.journalState === 'idle'
    : entry.journalState !== null && entry.journalState !== 'idle')),
  '八处中断留下的日志状态：'
  + `${answered.map((entry) => `${entry.checkpoint}=${entry.journalState ?? '无'}`).join('、')}`);
record('recovery-after-every-interruption-leaves-one-whole-version-current',
  answered.every((entry) => entry.recovered?.ok === true
    && entry.after.staging.length === 0 && entry.after.strays.length === 0 && entry.after.journalStray === false
    && entry.after.pointerStandsBehind.length === 1 && entry.after.versions.every((version) => version.whole)
    && entry.after.journal?.state === 'idle'),
  `八处恢复之后：候选与半成品为 0、指针各指向一个逐字节完整的版本（`
  + `${answered.map((entry) => entry.after.pointerStandsBehind[0]?.slice(0, 8) ?? '？').join('、')}）、`
  + '日志都停在 idle 且自检一致');
record('recovery-reports-the-publish-that-was-in-flight',
  answered.every((entry) => (entry.checkpoint === 'done'
    ? entry.recovered?.pending === null : entry.recovered?.pending?.state !== undefined)),
  `恢复报出的待办：${answered.map((entry) => `${entry.checkpoint}=`
    + `${entry.recovered?.pending?.state ?? '无'}`).join('、')}`);
Object.assign(MEASUREMENTS, { crashes });

// --- mutations ------------------------------------------------------------
const MUTATIONS = [
  { id: 'the-candidate-is-staged-inside-the-release-root',
    find: "    parent = os.path.dirname(root)\n    if _volume(parent) != _volume(_landmark(root)):",
    replace: "    parent = root\n    if _volume(parent) != _volume(_landmark(root)):",
    expect: ['the-candidate-is-a-sibling-of-the-root-on-the-same-volume',
      'an-interruption-does-not-put-a-candidate-inside-the-release-root',
      'the-engine-unit-suite-passes'] },
  { id: 'a-taken-version-number-is-not-asked-about',
    find: '        if existing == release_id or _fold(existing) == _fold(release_id):',
    replace: '        if False:',
    expect: ['a-number-that-is-taken-is-refused-having-written-nothing',
      'the-same-number-in-another-case-is-the-same-number',
      'the-engine-unit-suite-passes'] },
  { id: 'the-pointer-is-written-in-place',
    find: "    temporary = target + '.next'",
    replace: '    temporary = target',
    and: [{ find: '            checked_io.promote(temporary, target, identity, _digest_bytes(data))',
      replace: '            pass  # written in place' }],
    expect: ['the-pointer-is-written-beside-its-name-and-replaced-in-one-step',
      'a-version-that-was-committed-but-not-pointed-at-is-kept-and-not-deleted',
      'the-engine-unit-suite-passes'] },
  { id: 'the-candidate-drift-guard-is-removed',
    find: '    if fresh != manifest_digest:',
    replace: '    if False:',
    expect: ['the-guard-that-says-the-candidate-moved-fires-and-only-then',
      'the-engine-unit-suite-passes'] },
  { id: 'the-candidate-drift-guard-fires-on-every-commit',
    find: '    if fresh != manifest_digest:',
    replace: '    if fresh == manifest_digest:',
    expect: ['the-first-release-is-published-at-all',
      'a-release-can-be-seeded-to-interrupt',
      'two-releases-can-be-seeded-to-recover-around',
      'two-releases-can-be-seeded-to-go-back-between',
      'the-guard-that-says-the-candidate-moved-fires-and-only-then',
      'the-engine-unit-suite-passes'],
    guard: 'SENSITIVE_PUBLISH_CANDIDATE_DRIFT' },
  { id: 'the-pointer-drift-guard-fires-on-every-switch',
    find: '    if read_back != pointer:',
    replace: '    if read_back == pointer:',
    expect: ['the-first-release-is-published-at-all',
      'a-release-can-be-seeded-to-interrupt',
      'two-releases-can-be-seeded-to-recover-around',
      'two-releases-can-be-seeded-to-go-back-between',
      'the-guard-that-says-the-candidate-moved-fires-and-only-then',
      'the-engine-unit-suite-passes'],
    guard: 'SENSITIVE_PUBLISH_POINTER_DRIFT' },
  { id: 'recovery-picks-a-version-when-there-is-more-than-one',
    find: '        if len(versions) > 1:',
    replace: '        if False:',
    expect: ['recovery-refuses-to-guess-between-two-candidates',
      'the-engine-unit-suite-passes'] },
  { id: 'the-ledger-does-not-remember-where-the-release-came-from',
    find: "        'previousReleaseId': previous,",
    replace: "        'previousReleaseId': None,",
    expect: ['the-ledger-remembers-where-the-release-came-from'] },
  { id: 'a-sentence-of-a-docstring-is-rewritten-and-nothing-else',
    find: 'Nothing here decides whether a case may be published',
    replace: 'Nothing here decides whether a case may be released',
    expect: [] },
];
const MUTATION_INTENTS = {
  'the-candidate-is-staged-inside-the-release-root':
    '候选必须落在阅读者说不出名字的地方。把暂存区挪到发布根里面，发布照样会成功——'
    + '版本、指针、日志都对——只有"候选在根外、与根同级、同一个卷"这三件事同时为假，'
    + '而它们正是"半个版本住不进被授予的那个名字里"的全部内容。'
    + '单元测试一起红，说明那条几何断言是载重的。',
  'a-taken-version-number-is-not-asked-about':
    '版本号必须先问、且要在写任何东西之前问。撤掉这道折叠比较，"重发同一个编号"'
    + '仍然会被拒——但拒它的是提交那一步的最后一道 `os.path.exists`，'
    + '而那时整个候选已经建好了：**结果一样，代价不一样**，'
    + '被具名失败的两条检查量的正是这个代价（暂存区里剩着候选、树变了）。',
  'the-pointer-is-written-in-place':
    '指针只能被替换，不能被截断。就地写会让活指针在一瞬间是半截的：'
    + '第一次发布时它甚至会在"写完"那一刻就已经是新文档，于是"写完还没换"这个中间态不存在了。'
    + '被具名失败的一条量的是这个中间态，另一条量的是恢复对它的判断——'
    + '把"版本已就位而指针未换"那两处的中断读成了指针已经换过。',
  'the-candidate-drift-guard-is-removed':
    '守卫 `CANDIDATE_DRIFT` 说的是一件调用方够得到的事：两次看同一棵候选之间它动了。'
    + '撤掉它，那份被改过的清单会被照发不误——版本仍在，摘要却是在描述另一棵树。'
    + '被具名失败的场景量的是两半：没被动过的候选提交得成、被动过的候选被按名字抓住。',
  'the-candidate-drift-guard-fires-on-every-commit':
    '让守卫永远响：这证明它存在、载重、且扫描台按名字认出它而不是崩成 harness-crash。'
    + '凡是需要播出一个版本才能往下走的场景都停了，所以被具名失败的是四条种子检查——'
    + '**它们的存在正是为了在这种时候说一句人话，而不是让扫描台以 `FileNotFoundError` 收场**。',
  'the-pointer-drift-guard-fires-on-every-switch':
    '守卫 `POINTER_DRIFT` 不由任何输入触发：它说的是写出去的指针与读回来的不是同一份，'
    + '而这两者只有在模块自己出错时才会不同。所以让它在每次切换时响，是它唯一能被观测到的办法。',
  'recovery-picks-a-version-when-there-is-more-than-one':
    '指针不在而盘上有两个版本时，"哪一个是当前版本"是猜的，而把猜出来的版本交给阅读者'
    + '比拒绝更糟。替掉这条弃权规则，恢复会挑第一个——并且**一个字节都不改**这条也随之作废。',
  'the-ledger-does-not-remember-where-the-release-came-from':
    '版本之间的来源关系从指针里搬进了台账（D3-A：记录留在内部区，不进 Agent 发布目录），'
    + '于是这条变异攻击的对象也跟着搬了家——名字改掉，是因为它现在真的不再碰指针。'
    + '把台账里的"上一版"写成空：所有版本都还在、都完整、指针也仍然只有一个当前版本，'
    + '**没有任何东西会损坏**，只是"这一版是从哪一版来的"这句话没了着落。'
    + '实测的失败集只有 `the-ledger-remembers-where-the-release-came-from` 一条，'
    + '**引擎的单元套件保持全绿**——也就是说，版本关系这件事目前只有本台在守，'
    + '单元测试没有一处断言它（这是实测边界，不是设计意图）。'
    + '点名回退（`rollback(target)`）仍可用，因为那条路要的是目标版本号而不是来源路标。',
  'a-sentence-of-a-docstring-is-rewritten-and-nothing-else': '对照组：只改一句文档字符串，扫描必须保持全绿',
};
const mutations = [];
const observedGuards = new Set();
// A mutation writes a broken engine and puts the bytes back afterwards.  If this
// process is killed in between - a timeout, a closed window, Ctrl-C - the broken
// engine stays on disk and the next reader gets a tree whose publishes fail for a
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
for (const [index, mutation] of MUTATIONS.entries()) {
  stage('mutation ' + (index + 1) + '/' + MUTATIONS.length + ' ' + mutation.id + ': applying');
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
  stage('mutation ' + (index + 1) + ': engine written, sweeping under it');
  PRISTINE.set(path, before);
  await writeFile(path, ending === '\n' ? mutated : mutated.replaceAll('\n', '\r\n'));
  const run = harness('sweep', ['--json']);
  // The engine's own unit suite runs under the mutation too, under the same check
  // id it carries everywhere else: a claim about a decision is a claim about the
  // tests that decision is written down in, and a claim about a test suite nobody
  // re-ran is prose.
  stage('mutation ' + (index + 1) + ': unit suite under the mutation');
  const unitUnder = spawnSync(PYTHON, ['-B', '-m', 'unittest', 'discover', '-s', 'tests',
    '-p', 'test_atomic_release.py'],
    { cwd: join(REPO, 'python-core'), encoding: 'utf8', timeout: UNIT_BUDGET_MS });
  await writeFile(path, before);
  PRISTINE.delete(path);
  stage('mutation ' + (index + 1) + ': restored');
  const document = run.status === 0 ? JSON.parse(run.stdout) : null;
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
for (const [code, when] of [['SENSITIVE_PUBLISH_CANDIDATE_DRIFT', '校验过的候选与提交时的候选不是同一棵树'],
  ['SENSITIVE_PUBLISH_POINTER_DRIFT', '写出去的指针与读回来的不是同一份']]) {
  record(`the-${code.replace('SENSITIVE_PUBLISH_', '').toLowerCase().replaceAll('_', '-')}`
    + '-guard-is-load-bearing-and-was-observed',
  observedGuards.has(code) && mutations.some((mutation) => mutation.expectedGuard === code
    && mutation.observedGuards.includes(code)),
  `${when}时 ${code} 真的响过（按名字认出，而不是崩成 harness-crash）`);
}
record('the-mutated-sweeps-raised-no-other-guard',
  [...observedGuards].every((guard) => PUBLISH_GUARD_CODES.includes(guard)),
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
  'python-core/desensitizer_core/publish/atomic_release.py',
  'python-core/desensitizer_core/publish/__init__.py',
  'python-core/tests/test_atomic_release.py',
  'desktop/shared/atomic-release-contract.ts',
  'tools/review/atomic_release_harness.py',
  'tools/review/export-atomic-release-contracts.mjs',
  'tools/review/make-atomic-release-fixtures.mjs',
  'contracts/publish/atomic-release-v1.json',
  'contracts/publish/release-pointer-v1.json',
  'contracts/publish/release-manifest-v1.json',
  'contracts/publish/release-journal-v1.json',
  'tests/product/fixtures/atomic-release-cases.json',
];
const sourceSha256 = {};
for (const path of BOUND) sourceSha256[path] = await digestOf(path);

const knownLimitations = [
  `本产物是 T07.4 的交付证据：原子版本发布版本 ${ATOMIC_RELEASE_VERSION}。`
  + '同卷暂存、一次重命名出不覆盖的版本、单文件替换指针、崩溃恢复、回退，全部由 Python 引擎算出；'
  + 'TypeScript 侧只做词汇、名字判决、形状校验与这次在 JavaScript 里重算的内容摘要，它不读盘。',
  '本层尚未接入 IPC，也没有把发布目录交给任何真实 Agent 读取：`begin`/`prepare`/`commit`/`switch` '
  + '是四个步骤而非一条命令，`publish` 把它们串起来，`recover` 是唯一会删除东西的那一个。'
  + '真实 Agent 的读取验证、并发发布会话、多进程争用**都没有被这份语料测到**。',
  '**跨卷暂存只测了一次**：语料建了一处另一个卷上的目录，用一个目录联接把版本目录引过去，'
  + '让"暂存区与版本目录不在同一个卷上"这条被实地触发。'
  + '本机沙箱不允许创建文件符号链接（`WinError 14007`），'
  + '所以**符号链接形态的跨卷、以及别的平台上的挂载点都没有被测**——判据比的是卷号（`st_dev`），'
  + '而 `st_dev` 在别的平台上的语义没有被这份语料问到。',
  'Windows 目录联接不被 `os.path.islink` 报告（实测 False）而 `os.walk` 照样进去，'
  + '只在 **junction 的 `st_dev` 报的是落点卷**（实测）这一条上被用到：'
  + '它让"同卷"这个问题先于"落点"这个问题被问。'
  + '**别的操作系统上的联接／绑定挂载没有被测**。',
  '崩溃注入用的是 `os._exit(70)`：它跳过解释器退出时的清理，但不跳过内核已经做完的写。'
  + '**断电、磁盘写缓存丢失、以及文件系统自身的顺序保证都没有被测**——'
  + '本层依赖的是"一次文件替换是原子的"与"一次重命名是原子的"这两条平台承诺，'
  + '它们被当作给定的前提，而不是被这份语料证明的东西。',
  '`fsync` 只对指针同伴文件与清单调用（暂存区目录本身、以及版本目录的元数据没有 fsync）。'
  + '**"每次写入都落盘"没有被测到**：语料测的是"活指针要么是旧文档要么是新文档"，'
  + '而不是"新文档在崩溃时一定还在"。',
  '弃权规则是"只有一个候选才回退"。这条规则连同八个检查点一起被测，'
  + '但**三个以上候选、以及指针与版本都被外部编辑过的组合没有被测**——'
  + '语料里最多两个版本。',
  '折叠规则被印进 pin（`nameRule` 为 `nfkc-then-ascii-lowercase`），与 T07.3 是同一条规则，'
  + '而本层**没有复用那个模块**（扫描台独立实现、契约各自生成）：'
  + '两条规则今天一致，是靠 pin 与语料里全角／大写两种形状测出来的，不是靠共享代码保证的。',
  '路径顺序被印进 pin（`pathOrder` 为 `utf8-bytes`）：语料里**两个资产名按字节排与按码元排前后相反**，'
  + '所以"两边顺序一致"是一次测量。但排名只覆盖了"清单里的条目顺序"这一处用法；'
  + '**别的语言里任何一处自己排路径的地方都没有被测**。',
  '两个守卫码（`CANDIDATE_DRIFT`、`POINTER_DRIFT`）不由普通输入触发：'
  + '前者要有人把候选在两步之间挪动，后者连那种办法都没有。'
  + '它们各由一个变异证一次，而不是靠编造输入去够；'
  + '扫描台按名字认出守卫并继续，所以守卫响起时被具名失败的是具体那几条检查，不是一次崩溃。',
  '夹具是合成的三个版本（一次发布、一次并排发布、一次回退）加十二个名字与十六个版本号形状，'
  + '不是真实卷宗：本层验证的是发布的时点与恢复的分寸，不是脱敏质量。'
  + `语料由 \`make-atomic-release-fixtures.mjs\` 生成并被 \`--check\` 绑定。`,
  '变异探针结束时引擎被逐字节还原，但验收台本身不跑全量产品套件；全量归因在验证文档里单独报告。',
];
record('the-limits-are-stated-rather-than-implied', knownLimitations.length >= 8,
  `${knownLimitations.length} 条已知限制记录在案`);

const artifact = {
  schemaVersion: 1,
  task: 'T07.4',
  generatedAt: new Date().toISOString(),
  releaseVersion: ATOMIC_RELEASE_VERSION,
  productionReady: false,
  syntheticOnly: true,
  ipcConnected: false,
  checks: CHECKS,
  measurements: MEASUREMENTS,
  mutations,
  contractSha256: sha256(canonical(atomicReleaseContract)),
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
  CHECKS.length + 1 >= 70 && shapeless.length === 0,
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
stage('the table');
const failed = CHECKS.filter((check) => !check.ok);
const status = failed.length ? 'failed' : 'passed';
await mkdir(ARTIFACTS, { recursive: true });
await writeFile(join(ARTIFACTS, 'atomic-release-acceptance.json'),
  `${JSON.stringify({ ...artifact, status }, null, 2)}\n`);
console.log(`${status}: ${CHECKS.length - failed.length}/${CHECKS.length} checks, `
  + `${mutations.filter((mutation) => mutation.verdict === 'caught-as-declared').length} caught-as-declared, `
  + `${mutations.filter((mutation) => mutation.verdict === 'clean-control').length} clean-control, `
  + `guards observed: ${[...observedGuards].join(',') || 'none'}`);
for (const check of failed) console.log(`  FAILED ${check.id}: ${check.detail}`);
process.exitCode = failed.length ? 1 : 0;
