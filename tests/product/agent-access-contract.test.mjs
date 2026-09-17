// The reader-access contract (`agent-access-v1`, T07.5), graded rather than
// trusted.
//
// The engine is Python and the callers are TypeScript, and the only thing keeping
// them from disagreeing about what a *gift of one directory* amounts to is this
// file and the pin it reads.  So the questions asked here are the ones a reader
// would otherwise have to take on faith: is the checked-in pin what the engine
// actually prints, are the schemas rules that refuse a falsified view and a
// falsified answer rather than descriptions that happen to fit the real ones, and
// - the one that would be invisible - is a search coordinate counted in code
// points rather than in UTF-16 code units?
//
// The last one is why this board is shaped the way it is.  Python counts a string
// in code points and JavaScript counts it in UTF-16 code units, and the two agree
// about every character inside the basic plane and disagree by one for each
// character above it.  Both counts are *numbers*, so a hit reported in the wrong
// one reads as perfectly normal, and the needle's own text is still a substring of
// the document it was found in - which is why "the two answers are equal" cannot
// catch it.  The corpus therefore has to carry a character outside the basic plane
// *before* a needle for the printed unit to be a claim about something, and the
// assertion that it does is written here rather than left to the reader.
//
// Two rules are asserted here for a reason that is not obvious: the layer refuses a
// name like `versions` by *name* rather than by *landing*, and it does so before it
// asks the filesystem anything.  Both orders give the same answer for the names in
// the battery - the landing would be refused anyway - so the difference is not
// visible in a pass or fail.  It is visible in *which code* came back, and that is
// what a caller acts on: told `NOT_IN_RELEASE` it learns that listing the version
// directory would make it readable, which is exactly the belief this boundary
// exists to prevent.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  AGENT_ACCESS_CODES, AGENT_ACCESS_GUARD_CODES,
  AGENT_ACCESS_INDEX_NAME, AGENT_ACCESS_INTERNAL_NAMES, AGENT_ACCESS_REPORT_NAME,
  AGENT_ACCESS_INTERNAL_PREFIX, AGENT_ACCESS_MAX_QUERY_LENGTH, AGENT_ACCESS_PROBES,
  AGENT_ACCESS_ROLES, AGENT_ACCESS_STAGES, AGENT_ACCESS_STOP_CODES, AGENT_ACCESS_VERSION,
  caseFold, agentAccessAnswerSchema, agentAccessContract, agentAccessContractSchema,
  agentAccessResultAgainstView, agentAccessResultSchema, agentAccessSchema, foldName,
  isInternalName, paragraphHits, requestShape,
} from '../../desktop/shared/agent-access-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/publish/agent-access-v1.json');
// Compared as data rather than as text: `json.dumps(sort_keys=True)` and
// `JSON.stringify` disagree about key order, and a check that went red for the
// printing rather than the content would teach a reader to ignore it.
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const harness = (command, args = []) => {
  const result = spawnSync(python, ['-B', 'tools/review/agent_access_harness.py', command, ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `${command} must run: ${result.stderr}`);
  return JSON.parse(result.stdout);
};
// The project directory the sweep materialises, which the other subcommands are
// pointed at.  `sweep` is what builds it, so it is run once here - before any test
// body - rather than left to whichever test happened to run first: `node --test`
// may run the bodies in any order, and a file whose first assertion depends on
// another test having already run is a file that fails for the order.
const SWEPT = '.runtime/t075-harness/s1/agent';
const sweepOnce = spawnSync(python, ['-B', 'tools/review/agent_access_harness.py', 'sweep', '--json'],
  { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
assert.equal(sweepOnce.status, 0, `the sweep must build the corpus: ${sweepOnce.stderr}`);
const SWEEP = JSON.parse(sweepOnce.stdout);

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const engine = harness('contract');
  assert.deepEqual(Object.keys(pin).sort(), Object.keys(engine).sort(),
    'the engine prints exactly the keys the pin carries');
  for (const key of Object.keys(pin))
    assert.equal(canonical(pin[key]), canonical(engine[key]), `pin and engine disagree about ${key}`);
  // And the pin is the TypeScript contract's own value, so the document a caller
  // reads is not a third opinion.
  assert.equal(canonical(pin), canonical(agentAccessContract));
  assert.equal(agentAccessContractSchema.safeParse(pin).success, true,
    'the pin passes the shape this file checks the pin against');
  // The key count is stated as a number so that a key added to one side and not the
  // other is a failure here rather than a difference nobody reads.
  assert.ok(Object.keys(pin).length >= 30,
    `the vocabulary really is this board's, and it is ${Object.keys(pin).length} keys`);
});

test('the vocabulary is one vocabulary: the codes, the stages, and the two guards', () => {
  const engine = harness('contract');
  assert.equal(AGENT_ACCESS_VERSION, 'agent-access-v1');
  assert.equal(engine.accessVersion, AGENT_ACCESS_VERSION);
  assert.deepEqual([...AGENT_ACCESS_CODES].sort(), [...engine.codes].sort());
  assert.equal(AGENT_ACCESS_CODES.length, 17, '15 refusals and 2 guards');
  assert.equal(AGENT_ACCESS_STOP_CODES.length, 15);
  assert.equal(AGENT_ACCESS_GUARD_CODES.length, 2);
  // The identity runs both ways: the two lists partition the vocabulary, so a code
  // cannot be added to one without the other failing.
  assert.deepEqual([...AGENT_ACCESS_STOP_CODES, ...AGENT_ACCESS_GUARD_CODES].sort(),
    [...AGENT_ACCESS_CODES].sort());
  assert.deepEqual([...new Set(AGENT_ACCESS_STOP_CODES)].sort(), [...AGENT_ACCESS_STOP_CODES].sort(),
    'no code is in the refusal list twice');
  assert.equal(AGENT_ACCESS_STOP_CODES.some((code) => AGENT_ACCESS_GUARD_CODES.includes(code)), false,
    'a code is a refusal or a guard and never both');
  // The stages are the parts of an exchange, and a guard belongs to none of them:
  // a guard is this layer unable to say where its boundary is, which is not an
  // answer about the caller's request.
  assert.deepEqual([...AGENT_ACCESS_STAGES], ['request', 'resolve']);
  const inStages = AGENT_ACCESS_STAGES.flatMap((stage) => engine.stageCodes[stage]);
  assert.deepEqual([...inStages].sort(), [...AGENT_ACCESS_STOP_CODES].sort(),
    'the stages hold exactly the refusals');
  for (const guard of AGENT_ACCESS_GUARD_CODES)
    assert.equal(inStages.includes(guard), false, `${guard} is a guard and belongs to no stage`);
  assert.deepEqual([...AGENT_ACCESS_GUARD_CODES].sort(), [...engine.guardCodes].sort());
  // Every code has a reason, and the reasons are the engine's own words.
  assert.equal(Object.keys(engine.messages).length, AGENT_ACCESS_CODES.length);
  for (const code of AGENT_ACCESS_CODES)
    assert.ok(typeof engine.messages[code] === 'string' && engine.messages[code].length > 0,
      `${code} has a reason a caller can act on`);
});

test('the probe battery answers every shape of request, and says which code it was written against', () => {
  const engine = harness('contract');
  assert.equal(AGENT_ACCESS_PROBES.length, 25);
  assert.equal(engine.probes.length, 25);
  for (const probe of AGENT_ACCESS_PROBES) {
    assert.match(probe.id, /^[a-z][a-z0-9-]*$/, 'a probe is named in kebab-case');
    assert.ok(AGENT_ACCESS_CODES.includes(probe.code), `${probe.id} names a code of the vocabulary`);
    assert.equal(AGENT_ACCESS_GUARD_CODES.includes(probe.code), false,
      `${probe.id}: a guard cannot be provoked by a request, so it is not in the battery`);
    // The empty request is in the battery on purpose and is not a mistake to be
    // tidied away: "nothing was asked" is a shape of request, and a battery that
    // only held non-empty ones would never ask what this layer does with nothing.
    if (probe.id !== 'empty-request') assert.ok(probe.request.length > 0, probe.id);
  }
  assert.equal(AGENT_ACCESS_PROBES.filter((probe) => probe.request === '').length, 1,
    'exactly one probe asks about the empty request');
  // The battery is not all one code: a battery that answered everything the same
  // way would agree with itself and measure nothing.
  const spread = new Set(AGENT_ACCESS_PROBES.map((probe) => probe.code));
  assert.ok(spread.size >= 5, `the battery uses ${spread.size} distinct codes`);
  assert.ok(spread.has('SENSITIVE_ACCESS_INTERNAL_ENTRY'),
    'the names this layer refuses before asking the filesystem are exercised');
  assert.ok(spread.has('SENSITIVE_ACCESS_REQUEST_INVALID')
    && spread.has('SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT'),
  'both the shape question and the landing question are exercised');
  // And the engine's own table is the TypeScript one, probe for probe and code for
  // code - the battery is not a list this file keeps separately.
  assert.deepEqual(engine.probes.map((probe) => [probe.id, probe.request, probe.code]),
    AGENT_ACCESS_PROBES.map((probe) => [probe.id, probe.request, probe.code]));
});

test('the two folds are two rules, and the pair is measured rather than described', () => {
  const engine = harness('contract');
  assert.equal(engine.nameRule, 'nfkc-then-ascii-lowercase');
  assert.equal(engine.searchCase, 'casefolded');
  // The name rule folds NFKC and then only ASCII A-Z, so `versions` and its
  // full-width spelling are one name and `İ` is left alone.
  assert.equal(foldName('versions'), foldName('Ｖｅｒｓｉｏｎｓ'));
  assert.equal(foldName('versions'), 'versions');
  assert.equal(foldName('İ'), 'İ', 'the name rule does not touch a dotted capital I');
  // The search rule is `casefold`, which maps `İ` to two code points.  One fold used
  // for both would be wrong in one of the two places, and this is the pair of facts
  // that says which is which.
  assert.equal(caseFold('İ'), 'i\u0307');
  assert.equal(caseFold('İ').length, 2);
  assert.equal(caseFold('A'), 'a');
  assert.equal(caseFold('ß'), 'ss');
  // Names are refused as whole names, never as substrings: a name that merely
  // contains a prefix is a name nobody wrote a rule about.
  assert.equal(AGENT_ACCESS_INTERNAL_NAMES.length, 6);
  for (const name of AGENT_ACCESS_INTERNAL_NAMES) assert.equal(isInternalName(name), true);
  assert.equal(isInternalName(AGENT_ACCESS_INTERNAL_PREFIX + 'abc'), true,
    'the staging area is refused by its prefix as well as by its names');
  for (const honest of ['notes/versions-draft.md', 'documents/current.json.md', 'xversions',
    'src-not-a-version', 'work-in-progress.md'])
    assert.equal(isInternalName(honest), false, `${honest} is not a bookkeeping name`);
});

test('the request shape decides what a request spells and never where it lands', () => {
  // Touching no disk is the property being asserted: where a path *lands* is a
  // question only a filesystem can answer, and this function has to be runnable in
  // a language with no release in front of it.
  const shaped = [
    ['documents/a.md', true],
    ['assets/x.png', true],
    ['..', false],
    ['../versions', false],
    ['/etc/passwd', false],
    ['C:/Windows/win.ini', false],
    ['C:win.ini', false],
    ['//server/share/x.md', false],
    ['', false],
    ['.', false],
    ['/', false],
    ['documents//x.md', false],
    // A trailing `..` is answered by the *shape* rule rather than by the landing
    // rule: a path whose last segment names its own parent names no entry, which is
    // a fact about what it spells.
    ['documents/..', false],
  ];
  for (const [request, ok] of shaped) {
    const shape = requestShape(request);
    assert.equal(shape.ok, ok, `${JSON.stringify(request)} is ${ok ? 'a' : 'not a'} relative path`);
    if (!shape.ok) assert.ok(AGENT_ACCESS_CODES.includes(shape.code),
      `${JSON.stringify(request)} is refused with a code of the vocabulary`);
  }
  // `..` in the middle is answered about its landing rather than about its shape: a
  // request that climbs out is a well-formed relative path that lands elsewhere.
  const climbing = ['..', '../versions', 'documents/../../outside.md', '..\\..'];
  for (const request of climbing) {
    const shape = requestShape(request);
    assert.equal(shape.code, 'SENSITIVE_ACCESS_PATH_OUTSIDE_GRANT',
      `${request} is refused for where it lands, not for what it spells`);
  }
  // The folded segments are what the name question is asked of, so a request that
  // climbs out and comes back is the same request as one that never left.
  assert.deepEqual(requestShape('documents/../current.json').segments, ['current.json']);
});

test('the schemas refuse a falsified view rather than describing the real one', () => {
  const view = harness('view', ['--root', SWEPT]);
  assert.equal(agentAccessSchema.safeParse(view).success, true, 'the real view passes');
  // `z.toJSONSchema` drops every refinement, and this board puts its whole point
  // there - so each one is fed a lie rather than trusted.  An honest document that
  // parsed is not evidence about the clause that makes it honest.
  const lies = [
    ['an entry count that is not the list beside it', 'entryCount', view.entryCount + 1],
    ['a document id that is not its own file name', 'documents',
      view.documents.map((document, index) => (index === 0
        ? { ...document, documentId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' } : document))],
    ['an entry list with a bookkeeping name mixed in', 'entries',
      [...view.entries, { path: 'versions', role: 'material', byteSize: 1, digest: '0'.repeat(64) }]
        .sort((left, right) => (left.path < right.path ? -1 : 1))],
    ['an entry list in the wrong order', 'entries', [...view.entries].reverse()],
    ['a battery with one probe missing', 'findings', view.findings.slice(1)],
    ['a probe that is not named in kebab-case', 'findings',
      view.findings.map((finding, index) => (index === 0
        ? { ...finding, probe: 'Version Directory' } : finding))],
    ['a probe carrying a code it was not written against', 'findings',
      view.findings.map((finding, index) => (index === 0 && finding.code
        ? { ...finding, code: 'SENSITIVE_ACCESS_QUERY_INVALID' } : finding))],
    ['a release that is not the one the pointer names', 'releaseId',
      'ffffffff-ffff-4fff-8fff-ffffffffffff'],
    ['a version path that is not derivable from the number', 'releasePath', 'versions/elsewhere'],
  ];
  for (const [name, key, value] of lies)
    assert.equal(agentAccessSchema.safeParse({ ...view, [key]: value }).success, false,
      `${name} must be refused`);
  // The search answer is the same kind of document and gets the same treatment.
  // The search answer is the *result* shape, not the request-answer shape: a search
  // reports hits and a scanned-byte count, and reading it with the wrong schema
  // would have made this file assert that a well-formed result is malformed.
  const found = harness('search', ['--root', SWEPT, '--query', '锚点']);
  assert.equal(agentAccessResultSchema.safeParse(found).success, true, 'the real result passes');
  const wrongHits = [
    ['a column that is not an integer', { ...found.hits[0], column: 1.5 }],
    ['a hit pointing at the wrong document', { ...found.hits[0], paragraphIndex: -2 }],
    ['a hit with no path at all', { ...found.hits[0], path: '' }],
    ['a hit under the release\u2019s own bookkeeping', { ...found.hits[0], path: 'versions/x.md' }],
    ['a hit that is not spelled like a document', { ...found.hits[0], path: 'notes/x.md' }],
  ];
  for (const [name, hit] of wrongHits)
    assert.equal(agentAccessResultSchema.safeParse({ ...found, hits: [hit] }).success, false,
      `${name} must be refused`);
  // And the limit of what one document can say.  `documents/nope.md` is spelled
  // exactly like a document of this release and the result alone cannot tell it
  // from one: the path is well-formed and the shape rules are satisfied.  Asserting
  // that this schema refuses it would be asserting something false, so the two
  // cases are measured side by side - what the standalone schema says, and what the
  // schema given the release says - and the *difference* is the claim.
  const unlisted = { ...found, hits: [{ ...found.hits[0], path: 'documents/nope.md' }] };
  assert.equal(agentAccessResultSchema.safeParse(unlisted).success, true,
    'one document cannot answer whether a path is an entry of the release');
  const againstView = agentAccessResultAgainstView(view);
  assert.equal(againstView.safeParse(found).success, true,
    'the real result passes the schema that is given the release too');
  assert.equal(againstView.safeParse(unlisted).success, false,
    'given the release, a hit that is not one of its entries is refused');
  // The two schemas agree about every hit whose fault the path itself shows, and
  // disagree only about the ones that are well-formed but unlisted.  That set is
  // the whole reason the second schema exists.
  const spelled = [
    ['documents/nope.md', true, false],
    ['documents/sub/deep.md', true, false],
    ['documents/nope.txt', false, false],
    ['versions/x.md', false, false],
    ['notes/x.md', false, false],
    ['AGENT.md', false, false],
    [found.hits[0].path, true, true],
  ];
  for (const [path, alone, paired] of spelled) {
    const lie = { ...found, hits: [{ ...found.hits[0], path }] };
    assert.equal(agentAccessResultSchema.safeParse(lie).success, alone,
      `${path}: the standalone schema says ${alone}`);
    assert.equal(againstView.safeParse(lie).success, paired,
      `${path}: the paired schema says ${paired}`);
  }
  // An entry that is not a document is a hit that reached the instructions or the
  // index: an entry of the release, and still not something a search reads.
  assert.equal(agentAccessResultAgainstView(view).safeParse({ ...found,
    hits: [{ ...found.hits[0], path: 'AGENT.md' }] }).success, false,
  'a hit on a boundary file is refused');
  // A scoped search names the document it was scoped to, and that document is an
  // entry of the release as well - the scope is a path a caller passes, so it is
  // held to the same catalog.
  const scoped = harness('search', ['--root', SWEPT, '--query', '锚点', '--scope', 'documents/nope.md']);
  assert.equal(agentAccessResultAgainstView(view).safeParse(scoped).success, false,
    'a scoped search names an entry of the release');
  // A query longer than the bound is refused, and the bound is the printed one.
  assert.equal(agentAccessResultSchema.safeParse({ ...found,
    query: 'x'.repeat(AGENT_ACCESS_MAX_QUERY_LENGTH + 1) }).success, false);
  // And a truncation flag that disagrees with the hit count is a search that stopped
  // early for a reason nobody can see.
  assert.equal(agentAccessResultSchema.safeParse({ ...found, truncated: true }).success, false,
    'a truncated search reports the ceiling it was cut at');
  // The request-answer shape is a third document and is checked here too, because a
  // caller that resolves one path is the common case.
  const one = harness('read', ['--root', SWEPT, '--request', found.hits[0].path]);
  assert.equal(agentAccessAnswerSchema.safeParse({ request: found.hits[0].path, outcome: 'ok',
    path: found.hits[0].path }).success, true);
  assert.equal(agentAccessAnswerSchema.safeParse({ request: found.hits[0].path,
    outcome: 'SENSITIVE_ACCESS_INTERNAL_ENTRY', path: found.hits[0].path }).success, false,
    'a refusal that names a path would name a file the reader may not open');
  assert.equal(agentAccessAnswerSchema.safeParse({ request: 'versions',
    outcome: 'SENSITIVE_ACCESS_INTERNAL_ENTRY' }).success, true);
  assert.equal(one.read, true);
});

test('a hit is a position counted in code points, and the corpus can tell the two units apart', () => {
  const needle = '锚点';
  const astral = '𠮷';
  const paragraph = `${astral}前面有一个${needle}。`;
  const hits = paragraphHits(paragraph, needle, 0);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].paragraphIndex, 0);
  assert.equal(hits[0].line, 0, 'the first line of the paragraph is line zero');
  // `column` is an offset into the **line**, and `line` says which line - the pair
  // is a coordinate a caller can use.  The line is nine code points long and the
  // needle sits at code-point 6, with one character outside the basic plane before
  // it standing for two UTF-16 code units.  An implementation counting in those
  // units would answer 7, so the number printed here is a measurement rather than
  // two implementations agreeing with each other.
  assert.equal(Array.from(paragraph).length, 9);
  assert.equal(paragraph.length, 10, 'the same string is ten UTF-16 code units');
  assert.equal(hits[0].column, 6, 'counted in code points');
  // Stated as the two candidate answers side by side, both computed here: the
  // reported column, and the column a UTF-16 count would have printed.  They are
  // different numbers, and only a corpus carrying a character outside the basic
  // plane can make them so.
  const unitsBefore = paragraph.indexOf(needle);
  const pointsBefore = Array.from(paragraph.slice(0, unitsBefore)).length;
  assert.equal(unitsBefore, 7, 'a UTF-16 count would have pointed one place past the needle');
  assert.equal(pointsBefore, 6, 'the code-point count lands exactly on the needle');
  assert.equal(hits[0].column, pointsBefore);
  assert.notEqual(hits[0].column, unitsBefore, 'the two units are told apart by this string');
  // On a short line the reported text *is* the line, so the column is an offset
  // into it - but only when both are counted in code points.  Indexing it with
  // JavaScript's own `slice` gives the wrong characters whenever a character
  // outside the basic plane stands earlier in the line, which is the same drift
  // this test exists to catch, reappearing on the caller's side of the boundary.
  assert.equal(hits[0].text, paragraph, 'nothing was trimmed off this short line');
  assert.equal([...hits[0].text].slice(hits[0].column, hits[0].column + needle.length).join(''), needle,
    'the column indexes the reported text when both are counted in code points');
  assert.notEqual(hits[0].text.slice(hits[0].column, hits[0].column + needle.length), needle,
    'and not when the caller indexes it in UTF-16 code units');
  // A long line is reported as a window of twelve code points of context either
  // side, and the column keeps pointing into the *line*: it is 30, not the 12 the
  // needle sits at inside the window.  Both numbers are needed and neither is the
  // other, which is why this is asserted rather than described.
  const long = `${'前'.repeat(30)}${needle}${'后'.repeat(30)}`;
  const windowed = paragraphHits(long, needle, 0);
  assert.equal(windowed.length, 1);
  assert.ok(windowed[0].text.length < long.length, 'a long line is reported as a window');
  assert.equal(windowed[0].text.length, 12 + needle.length + 12, 'twelve either side of the needle');
  assert.equal(windowed[0].column, 30, 'the column is the offset into the line, not into the window');
  assert.equal(windowed[0].text.indexOf(needle), 12, 'inside the window the needle sits at twelve');
  assert.notEqual(windowed[0].column, windowed[0].text.indexOf(needle),
    'the two offsets are different numbers, so using one for the other is visible');
  // The heading is searched too, and its paragraph index says so.
  const inHeading = paragraphHits('# 锚点在这里', '锚点', -1);
  assert.equal(inHeading.length, 1);
  assert.equal(inHeading[0].paragraphIndex, -1);
  // The corpus the scan runs on really does carry a character outside the basic
  // plane before a needle: a corpus without one cannot tell the two units apart, so
  // a mutation that swapped them would stay green.
  const engine = harness('contract');
  assert.equal(engine.columnUnit, 'code-points');
  const sweep = SWEEP;
  assert.ok(sweep.measurements.searchHits >= 5,
    `the corpus really is searched, ${sweep.measurements.searchHits} hits`);
  // The pair of numbers that makes the unit a measurement: for the hit that sits
  // after a character outside the basic plane, the code-point column and the UTF-16
  // column, side by side.  They differ by exactly one, which is what a corpus
  // without such a character could never show.
  const pairs = sweep.measurements.astralColumns ?? [];
  assert.ok(pairs.length >= 1,
    'the scan searched a needle that sits after a character outside the basic plane');
  for (const [points, units] of pairs)
    assert.equal(units - points, 1, `code points ${points} and UTF-16 units ${units} differ by one`);
});

test('the engine refuses nothing it accepts, reaches no guard, and rewrites no disk', () => {
  const sweep = SWEEP;
  assert.deepEqual(sweep.guards ?? [], [],
    'a guard says this layer contradicted itself, and a well-formed release must not provoke one');
  assert.ok(sweep.checks.every((check) => check.ok),
    `the sweep must be green: ${sweep.checks.filter((check) => !check.ok).map((check) => check.id).join(', ')}`);
  assert.ok(sweep.checks.length >= 28, `a real number of checks, got ${sweep.checks.length}`);
  for (const check of sweep.checks)
    assert.ok(check.detail.trim() && !check.detail.includes('\n') && check.detail.length <= 400,
      `${check.id} must explain itself in one line`);
  // No two checks in one table share a name: two measurements under one id is one
  // measurement, because a reader that keys by id keeps the last one.
  assert.equal(new Set(sweep.checks.map((check) => check.id)).size, sweep.checks.length);
});

test('a reader is told the boundary in words it can act on', () => {
  // The two boundary names are part of the vocabulary, because a caller has to be
  // able to ask for them by name and be refused by name.  They are the names the
  // *release* writes, spelled once: this layer reads them rather than re-spelling
  // them, so a rename in the publisher shows up here as a changed constant rather
  // than as a second name for one file.
  assert.equal(AGENT_ACCESS_INDEX_NAME, '案件材料索引.md');
  assert.equal(AGENT_ACCESS_REPORT_NAME, 'safety-report.json');
  // Neither is bookkeeping: the difference a caller acts on is exactly that these
  // two are readable while `versions/` and the publish state files are not.
  for (const name of [AGENT_ACCESS_INDEX_NAME, AGENT_ACCESS_REPORT_NAME])
    assert.ok(!AGENT_ACCESS_INTERNAL_NAMES.includes(name), `${name} is readable, not internal`);
  const engine = harness('contract');
  assert.deepEqual([...AGENT_ACCESS_ROLES].sort(), [...engine.roles].sort());
  assert.deepEqual([...AGENT_ACCESS_ROLES].sort(), ['index', 'material', 'report'],
    'two boundary roles and one material role, and the report is a role of its own');
  assert.equal(engine.grantRule, 'one-whole-version-and-nothing-beside-it');
  assert.equal(engine.boundaryRule, 'landing-compared-by-component-never-by-kind');
  assert.equal(engine.pathOrder, 'utf8-bytes');
  assert.equal(engine.pathCase, 'insensitive');
  assert.equal(engine.paragraphSplit, 'on-empty-lines');
  assert.equal(engine.digestRule, 'sha256-over-bytes-as-they-are-on-disk');
  // An internal name is refused as internal even when its shape also implies it
  // could never be a material.  Both orders give the *same* answer for the battery
  // and a different *code*, which is the thing a caller acts on.
  const answers = harness('names', ['--root', SWEPT, '--context',
    JSON.stringify({ requests: ['versions', 'current.json', 'documents'] })]);
  assert.deepEqual(answers.answers.map((answer) => [answer.request, answer.code]),
    [['versions', 'SENSITIVE_ACCESS_INTERNAL_ENTRY'],
      ['current.json', 'SENSITIVE_ACCESS_INTERNAL_ENTRY'],
      ['documents', 'SENSITIVE_ACCESS_NOT_IN_RELEASE']],
    'a bookkeeping name is answered by its name, and an ordinary directory by its contents');
});
