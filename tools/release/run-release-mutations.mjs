// T09.5 mutation attribution: does the release-manifest board actually observe
// what it claims to observe?
//
// A green board is only evidence if it would have gone red.  Each mutation below
// breaks exactly one thing on one of the five surfaces this board is built out
// of - the declaration table, the independent reader of the archive, the
// generator that writes the three deliverables, the board's own reading of the
// archive, and the delivered documents on disk - and this runner records which
// checks turned red.  The judgement is the one this project has used since T06.3:
// **the observed failure set must equal the set declared before the mutation was
// applied**.  An extra red means a check nobody predicted was listening; a
// missing red means the check meant to catch this is not wired to anything.
//
// Two things make this板块 different from T09.3, and both are traps this
// project has already hit once:
//
//   1. A generator mutation cannot be observed by editing the generator alone.
//      The board reads the *documents*, so a mutated generator whose documents
//      are still the old ones is a mutation nobody can see - "the package is
//      older than its source", the same two-layer problem as `desktop/**` versus
//      `out/**`.  The mutations that touch the generator therefore declare a
//      `prepare` step, and this runner regenerates the delivery between the edit
//      and the reading.
//   2. Because of (1) the runner owns more than its edits: it changes the
//      delivered documents as a side effect.  Every document's digest is
//      recorded before the first mutation and re-verified after the last, and
//      the restore is a regeneration followed by that verification.  The
//      generator is byte-deterministic (no timestamp reaches any document, which
//      `--check` reports as zero drift), so "put it back" is a statement this
//      runner can check rather than assert.
//
// Two guards carried over from the T09.3 runner, for the reasons recorded there:
// the artifact is deleted before every harness run so that "it wrote nothing"
// cannot be read as "nothing failed", and every run's check count must equal the
// control's so that a harness reaching only part of its own construction is not
// read as a smaller green board.
//
// Usage: node tools/release/run-release-mutations.mjs
//        node tools/release/run-release-mutations.mjs --preflight
//        (--preflight only proves each mutation's anchor is still unique, which
//         is the one failure that would otherwise be reported as a hole in the
//         board rather than as a mutation that was never installed.)

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const HARNESS = join(ROOT, 'tools/release/run-release-acceptance.mjs');
const GENERATOR = join(ROOT, 'tools/release/build-release-manifest.mjs');
const ARTIFACT = join(ROOT, 'artifacts/T09.5/release-acceptance.json');
const REPORT = join(ROOT, 'artifacts/T09.5/release-mutations.json');

const DECLARATIONS = 'tools/release/manifest.mjs';
const READER = 'tools/release/zip-scan.mjs';
const GEN = 'tools/release/build-release-manifest.mjs';
const BOARD = 'tools/release/run-release-acceptance.mjs';

/** The delivered documents, as named by the pin and the release folders. */
const DELIVERED = [
  'releases/portable/release-core-0.1.0/发布清单.json',
  'releases/portable/release-core-0.1.0/THIRD_PARTY_NOTICES.md',
  'releases/portable/release-core-0.1.0/licenses/索引.json',
  'releases/portable/release-full-0.1.0/发布清单.json',
  'releases/portable/release-full-0.1.0/THIRD_PARTY_NOTICES.md',
  'releases/portable/release-full-0.1.0/licenses/索引.json',
  'contracts/release/portable-delivery-v1.json',
];

/** Each mutation names the checks it must turn red, before it is applied. */
const MUTATIONS = [
  {
    id: 'M1-one-axis-is-renamed-in-the-declaration-table',
    kind: 'declarations',
    what: '把声明表里的验收轴「版本」改名成「版本号」，任务书那一行没有跟着改——'
      + '这是「声明和任务书悄悄对不上」的最小形状，也是改名不当作契约变更时会发生的事',
    edits: [{
      file: DECLARATIONS,
      from: `export const VERIFICATION_AXES = ['压缩包内容', 'SHA-256', '版本', '许可证', '无缓存/测试材料/秘密'];`,
      to: `export const VERIFICATION_AXES = ['压缩包内容', 'SHA-256', '版本号', '许可证', '无缓存/测试材料/秘密'];`,
    }],
    // The declaration no longer restates the row, so:
    //   declarations-restate-the-task-book - the book still says 版本;
    //   delivery-pin-restates-the-declarations - the pin on disk, which was
    //     rendered from the declaration, still says 版本;
    //   every-axis-is-covered-by-a-check - an axis with no bound checks is an
    //     uncovered axis, and the checks that were only bound to it (the version
    //     readings) are now evidence for nothing.
    declared: [
      'declarations-restate-the-task-book',
      'delivery-pin-restates-the-declarations',
      'every-axis-is-covered-by-a-check',
    ],
  },
  {
    id: 'M2-the-reader-digests-pocket-sized-payloads',
    kind: 'reader',
    what: '让走包器把每个条目的摘要算成「少一个字节」的那份载荷：长度正确、形状正确、'
      + '与包内任何一份载荷都不符。这是「拿摘要当证据」时最难被别人看出来的一种假证据',
    edits: [{
      file: READER,
      from: `        record.sha256 = digestHex(data);`,
      to: `        record.sha256 = digestHex(data.subarray(0, Math.max(0, data.length - 1)));`,
    }],
    // The board re-derives every in-archive licence text's digest from its own
    // walk, for both profiles.  Nothing else reads those digests: the archive's
    // own identity is a file-level digest and the residue rules match text.
    declared: [
      'core/license-texts-exist-in-the-archive',
      'full/license-texts-exist-in-the-archive',
    ],
  },
  {
    id: 'M3-the-generator-states-a-size-with-no-digest',
    kind: 'generator',
    what: '把许可证原文那一行的摘要退回成「只有字节数、摘要为空」（本轮真的犯过这个错：'
      + '模型卡是一份 README，不在许可证形状的读集里，于是给了一个看起来像实测、实际什么都没证明的读数）。'
      + '文档要重新生成才看得见，所以这条带 prepare',
    edits: [{
      file: GEN,
      from: `    const entry = readEntryBytes(archive, \`\${PREFIX}\${relative}\`);
    return entry ? { bytes: entry.bytes, sha256: digestHex(entry.data) } : null;`,
      to: `    return { bytes: sizes.get(relative), sha256: null };`,
    }],
    prepare: true,
    // Only the full archive carries the model card; the core selector excludes
    // MinerU entirely, so its licence texts are all license-shaped files and keep
    // their digests.
    declared: ['full/license-texts-exist-in-the-archive'],
  },
  {
    id: 'M4-the-board-scans-one-fewer-rule-than-it-declares',
    kind: 'harness',
    what: '让验收台自己少扫一条内容规则（跳过第一条，私钥块），于是「没找到」和「没去找」'
      + '在读数上长得一模一样——这正是本板块反复踩的那类坑',
    edits: [{
      file: BOARD,
      from: `      for (const rule of CONTENT_SECRET_RULES) {
        if (rule.pattern.test(text)) contentHits.get(rule.id).push(relative);`,
      to: `      for (const rule of CONTENT_SECRET_RULES.slice(1)) {
        if (rule.pattern.test(text)) contentHits.get(rule.id).push(relative);`,
    }],
    // The full archive has two private-key-block hits, both upstream source; the
    // core archive has none, so its readings are unchanged and stay green.
    //   residue-content-rules-hold - the declared two hits are not observed;
    //   named-residue-hits-are-the-declared-ones - seven named hits become five.
    // The attribution check reads the manifest rather than the walk, so it stays
    // green: it is not this mutation's business.
    declared: [
      'full/residue-content-rules-hold',
      'full/named-residue-hits-are-the-declared-ones',
    ],
  },
  {
    id: 'M5-a-delivered-document-is-edited-after-it-was-generated',
    kind: 'documents',
    what: '直接改交付出去的那份 NOTICE（把版本表里的「应用版本」改成「应用版本号」），'
      + '不改任何源码——文档是在生成之后被动过的，交付清单和契约都还记着改之前的那份',
    edits: [
      {
        file: 'releases/portable/release-core-0.1.0/THIRD_PARTY_NOTICES.md',
        from: '| 应用版本 |',
        to: '| 应用版本号 |',
      },
      {
        file: 'releases/portable/release-full-0.1.0/THIRD_PARTY_NOTICES.md',
        from: '| 应用版本 |',
        to: '| 应用版本号 |',
      },
    ],
    //   deliverable-digests-match-disk - the manifest states a NOTICE digest the
    //     file no longer has;
    //   delivery-pin-matches-delivery - the pin states the same digest, and the
    //     version axis's reading of the NOTICE;
    //   version-readings-agree - the board looks for the version in the NOTICE's
    //     own version table, which no longer says what it said.
    declared: [
      'core/deliverable-digests-match-disk',
      'full/deliverable-digests-match-disk',
      'core/delivery-pin-matches-delivery',
      'full/delivery-pin-matches-delivery',
      'core/version-readings-agree',
      'full/version-readings-agree',
    ],
  },
];

// Edits and their restoration work on the raw text, so a file that somehow had
// CRLF endings would be put back as it was; digests are taken line-ending
// normalised, which is the rule the rest of this project binds with.
const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const digest = (file) => createHash('sha256').update(read(file).replaceAll('\r\n', '\n'), 'utf8').digest('hex');

// `--preflight` proves every anchor is unique without building anything.
if (process.argv.includes('--preflight')) {
  let unusable = 0;
  for (const mutation of MUTATIONS) {
    for (const edit of mutation.edits) {
      const occurrences = read(edit.file).split(edit.from).length - 1;
      if (occurrences !== 1) unusable += 1;
      console.log(`${occurrences === 1 ? 'ok  ' : 'FAIL'} ${mutation.id} -> ${edit.file}: anchor occurs ${occurrences} time(s)`);
    }
  }
  console.log(`preflight: ${MUTATIONS.length} mutations over `
    + `${new Set(MUTATIONS.flatMap((m) => m.edits.map((e) => e.file))).size} files, `
    + `${unusable} unusable anchor(s)`);
  process.exit(unusable === 0 ? 0 : 1);
}

/**
 * One child process, with a timeout.
 *
 * Without one, a harness that hangs would take this runner down before its
 * `finally` ran, leaving a mutated source on disk with nothing to put it back -
 * and every later reading would be a reading of the mutation.  A timeout returns
 * instead, which means the restore still happens.
 */
const run = (script) => spawnSync(process.execPath, [script], {
  cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 600000,
});

let expectedCheckCount = null;

/**
 * One board run, with the artifact removed first so that "it wrote nothing"
 * cannot be read as "nothing failed".
 */
function runHarness() {
  rmSync(ARTIFACT, { force: true });
  const outcome = run(HARNESS);
  let artifact = null;
  try {
    artifact = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
  } catch {
    return { outcome, artifact: null, why: 'the board left no artifact, so no reading was taken' };
  }
  if (expectedCheckCount === null) expectedCheckCount = artifact.checks.length;
  if (artifact.checks.length !== expectedCheckCount) {
    return {
      outcome, artifact,
      why: `the board reached only ${artifact.checks.length} of ${expectedCheckCount} checks, so it did not build its whole board`,
    };
  }
  return { outcome, artifact, why: null };
}

/** Regenerate the delivery, which the generator mutations make stale. */
function regenerate(why) {
  const outcome = run(GENERATOR);
  if (outcome.status !== 0) throw Error(`regeneration failed (${why}): ${outcome.stderr?.trim() || outcome.stdout?.trim()}`);
}

const failedChecksOf = (artifact) => (artifact?.failedCheckIds ?? []).slice().sort();

// The documents are this runner's side effect as soon as one generator mutation
// runs, so they are recorded before anything is touched and checked at the end.
const documentDigests = new Map(DELIVERED.map((file) => [file, digest(file)]));

// Control first: on the untouched tree the board has to be green, otherwise a
// red observed later could be the baseline rather than the mutation.  The count
// captured here is the shape every later run must reproduce.
const clean = runHarness();
if (!clean.artifact) throw Error(`${clean.why}; the control run cannot establish a baseline`);
const cleanBefore = failedChecksOf(clean.artifact);

const mutations = [];
const originals = new Map();

for (const mutation of MUTATIONS) {
  const record = {
    id: mutation.id,
    kind: mutation.kind,
    what: mutation.what,
    declared: mutation.declared.slice().sort(),
    observed: [],
    agrees: false,
    unexpected: [],
    unreached: [],
    error: null,
    harnessExitStatus: null,
    observedDetail: {},
  };
  try {
    for (const edit of mutation.edits) {
      if (!originals.has(edit.file)) originals.set(edit.file, read(edit.file));
      const before = read(edit.file);
      const occurrences = before.split(edit.from).length - 1;
      if (occurrences !== 1) throw Error(`${edit.file}: the anchor occurs ${occurrences} times, not once`);
      writeFileSync(join(ROOT, edit.file), before.replace(edit.from, edit.to), 'utf8');
    }
    if (mutation.prepare) regenerate(`before reading ${mutation.id}`);
    const outcome = runHarness();
    record.harnessExitStatus = outcome.outcome.status;
    if (!outcome.artifact) throw Error(outcome.why);
    if (outcome.why) throw Error(outcome.why);
    record.observed = failedChecksOf(outcome.artifact);
    for (const entry of outcome.artifact.checks) {
      if (!entry.ok) record.observedDetail[entry.id] = entry.detail;
    }
  } catch (error) {
    record.error = String(error.message ?? error);
  } finally {
    // The sources first, then the documents: a generator mutation left the
    // delivery rendered by a broken generator, and regeneration is the only
    // restore that also covers files this runner never edited.
    for (const edit of mutation.edits) {
      const file = originals.get(edit.file);
      if (file !== undefined) writeFileSync(join(ROOT, edit.file), file, 'utf8');
    }
    try {
      regenerate(`restoring after ${mutation.id}`);
    } catch (error) {
      record.error = record.error ?? String(error.message ?? error);
    }
  }
  record.agrees = record.error === null
    && record.observed.join('|') === record.declared.join('|');
  record.unexpected = record.observed.filter((id) => !record.declared.includes(id));
  record.unreached = record.declared.filter((id) => !record.observed.includes(id));
  mutations.push(record);
}

// Restoration is checked by content rather than by trusting the writes above.
const unrestored = [...originals.entries()].filter(([file, text]) => read(file) !== text).map(([file]) => file);
const documentsChanged = DELIVERED.filter((file) => digest(file) !== documentDigests.get(file));
const documentsMissing = DELIVERED.filter((file) => !existsSync(join(ROOT, file)));

// One clean reading last.  It is what puts the honest artifact back on disk after
// five mutated readings, and it is the second control.
const after = runHarness();
if (!after.artifact) throw Error(`${after.why}; the tree was not left in a state the board can read`);
const cleanAfter = failedChecksOf(after.artifact);

const disagreements = mutations.filter((entry) => !entry.agrees).map((entry) => entry.id);
const report = {
  schemaVersion: 1,
  task: 'T09.5',
  generatedAt: new Date().toISOString(),
  role: 'mutation-attribution-report',
  control: {
    failedChecksBeforeAnyMutation: cleanBefore,
    failedChecksAfterAllMutations: cleanAfter,
    checkCount: expectedCheckCount,
    clean: cleanBefore.length === 0 && cleanAfter.length === 0,
  },
  mutations,
  disagreements,
  restored: unrestored.length === 0,
  unrestored,
  documents: {
    declaredDigests: Object.fromEntries(DELIVERED.map((file) => [file, documentDigests.get(file)])),
    changed: documentsChanged,
    missing: documentsMissing,
    restored: documentsChanged.length === 0 && documentsMissing.length === 0,
  },
  // The files that took these readings, as they are on disk now - after every
  // mutation was put back and the delivery was regenerated from the restored
  // sources.  A report is never allowed to be the last writer.
  sourceSha256: Object.fromEntries([...originals.keys()].sort()
    .map((file) => [file, digest(file)])),
  status: disagreements.length === 0 && unrestored.length === 0
    && documentsChanged.length === 0 && documentsMissing.length === 0
    && cleanBefore.length === 0 && cleanAfter.length === 0 ? 'passed' : 'failed',
};

writeFileSync(REPORT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

for (const entry of mutations) {
  console.log(`${entry.agrees ? 'ok  ' : 'FAIL'} ${entry.id} [${entry.kind}]`);
  console.log(`      declared: ${entry.declared.join(', ') || '(none)'}`);
  console.log(`      observed: ${entry.observed.join(', ') || '(none)'}`);
  if (entry.unexpected.length) console.log(`      unexpected: ${entry.unexpected.join(', ')}`);
  if (entry.unreached.length) console.log(`      unreached: ${entry.unreached.join(', ')}`);
  if (entry.error) console.log(`      error: ${entry.error}`);
}
console.log(`clean control: before=[${cleanBefore.join(', ')}] after=[${cleanAfter.join(', ')}] over ${expectedCheckCount} checks`);
console.log(`restored: ${report.restored}${unrestored.length ? ` (${unrestored.join(', ')})` : ''}`);
console.log(`documents: ${report.documents.restored ? `逐字节还原（${DELIVERED.length} 份，含 regenerate）` : `未还原 (${[...documentsChanged, ...documentsMissing].join(', ')})`}`);
console.log(`T09.5 mutation attribution: ${report.status} `
  + `(${mutations.length - disagreements.length}/${mutations.length} mutations landed exactly where declared) `
  + `-> artifacts/T09.5/release-mutations.json`);
process.exitCode = report.status === 'passed' ? 0 : 1;
