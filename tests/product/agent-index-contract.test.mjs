// The release-index contract (`agent-index-v1`, T07.2), graded rather than
// trusted.
//
// The engine is Python and the callers are TypeScript, and the only thing keeping
// them from disagreeing about what an index *is* is this file and the pin it
// reads.  So the questions asked here are the ones a reader would otherwise have
// to take on faith: is the checked-in pin what the engine actually prints, are the
// schemas rules that refuse a falsified index and a falsified answer rather than
// descriptions that happen to fit the real ones, and - the one that would be
// invisible - is the order the entries are written in the *bytes* of the path?
//
// The last one is why this board is shaped the way it is.  Python sorts strings
// by code point and JavaScript sorts them by UTF-16 code unit, and the two agree
// about every name inside the BMP and disagree about every name above it: a name
// beginning with a high BMP character sorts before an astral one under the bytes
// and after it under the units.  Both orders are *orders*, so an index written in
// the wrong one reads as perfectly normal.  The corpus therefore has to carry one
// name of each kind for the printed rule to be a claim about something, and the
// assertion that it does is written here rather than left to the reader.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  AGENT_INDEX_BOUNDARY_FILES, AGENT_INDEX_CODE_NOT_IN_INDEX, AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE,
  AGENT_INDEX_CODE_REQUEST_INVALID, AGENT_INDEX_CODES, AGENT_INDEX_COUNT_KEYS, AGENT_INDEX_DOCUMENT_SUFFIX,
  AGENT_INDEX_DOCUMENTS_PREFIX, AGENT_INDEX_ENTRY_KINDS, AGENT_INDEX_EXCLUDED_CODES,
  AGENT_INDEX_FACT_KEYS, AGENT_INDEX_FACT_LIST_KEYS, AGENT_INDEX_FACT_VALUE_KEYS, AGENT_INDEX_FACTS_CLOSE,
  AGENT_INDEX_FACTS_OPEN, AGENT_INDEX_GUARD_CODES, AGENT_INDEX_BUILD_CODES, AGENT_INDEX_REQUEST_CODES,
  AGENT_INDEX_VERSION, agentIndexAnswerSchema, agentIndexContract, agentIndexContractSchema,
  agentIndexSchema, compareUtf8, requestShape, verifyAgentInstructions,
} from '../../desktop/shared/agent-index-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/publish/agent-index-v1.json');
const fixturePath = join(root, 'tests/product/fixtures/agent-index-materials.json');
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const harness = (command, input, args = []) => {
  const result = spawnSync(python, ['-B', 'tools/review/agent_index_harness.py', command, ...args],
    { cwd: root, encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `${command} must run: ${result.stderr}`);
  return JSON.parse(result.stdout);
};

const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
const built = harness('index', undefined, ['release']);
const index = built.index;
const note = built.instructions;

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const engine = harness('contract');
  // Compared as data rather than as text: `json.dumps(sort_keys=True)` and
  // `JSON.stringify` disagree about key order, and a check that went red for the
  // printing rather than the content would teach a reader to ignore it.
  assert.deepEqual(Object.keys(pin).sort(), Object.keys(engine).sort(),
    'the engine prints exactly the keys the pin carries');
  for (const key of Object.keys(pin))
    assert.equal(canonical(pin[key]), canonical(engine[key]), `pin and engine disagree about ${key}`);
  // And the pin is the TypeScript contract's own value, so the document a caller
  // reads is not a third opinion.
  assert.equal(canonical(pin), canonical(agentIndexContract),
    'the checked-in pin is the TypeScript contract, printed');
  assert.ok(agentIndexContractSchema.safeParse(pin).success, 'the pin satisfies its own schema');
});

test('the contract states the vocabulary the engine works by', () => {
  // Every code this layer can give is either a refusal a release can be met with
  // or one of the two guards, and never both.  The guards are *in* the printed
  // list on purpose: a guard nobody can see is a guard a later change can delete.
  assert.deepEqual([...AGENT_INDEX_CODES].sort(),
    [...AGENT_INDEX_REQUEST_CODES, ...AGENT_INDEX_BUILD_CODES, ...AGENT_INDEX_GUARD_CODES].sort());
  assert.deepEqual([...AGENT_INDEX_GUARD_CODES].sort(),
    ['SENSITIVE_AGENT_INSTRUCTION_DRIFT', 'SENSITIVE_AGENT_WALK_UNSTABLE']);
  assert.equal(new Set(AGENT_INDEX_CODES).size, AGENT_INDEX_CODES.length, 'no code is listed twice');
  for (const guard of AGENT_INDEX_GUARD_CODES) {
    assert.ok(!AGENT_INDEX_REQUEST_CODES.includes(guard), 'a guard is not a request refusal');
    assert.ok(!AGENT_INDEX_BUILD_CODES.includes(guard), 'a guard is not a build refusal');
  }
  assert.deepEqual(agentIndexContract.guardCodes, [...AGENT_INDEX_GUARD_CODES]);
  assert.equal(Object.keys(agentIndexContract.messages).length, AGENT_INDEX_CODES.length,
    'every code this layer can give carries one reason, guards included');
  // The two rules a language could get wrong quietly are printed rather than left
  // to whichever library happened to be used.
  assert.equal(agentIndexContract.pathOrder, 'utf8-bytes');
  assert.ok(['insensitive', 'sensitive'].includes(agentIndexContract.pathCase));
  assert.equal(agentIndexContract.digestRule, 'sha256-over-bytes-as-they-are-on-disk');
  assert.ok(agentIndexContract.maxEntries > 0 && agentIndexContract.maxFileBytes > 0);
  assert.deepEqual(agentIndexContract.entryKinds, [...AGENT_INDEX_ENTRY_KINDS]);
  assert.deepEqual(agentIndexContract.excludedCodes, [...AGENT_INDEX_EXCLUDED_CODES]);
  assert.deepEqual(agentIndexContract.boundaryFiles.map((item) => [item.path, item.role]),
    [...AGENT_INDEX_BOUNDARY_FILES].map((item) => [item.path, item.role]));
  assert.equal(agentIndexContract.documentsPrefix, AGENT_INDEX_DOCUMENTS_PREFIX);
  assert.equal(agentIndexContract.documentSuffix, AGENT_INDEX_DOCUMENT_SUFFIX);
  assert.equal(AGENT_INDEX_VERSION, 'agent-index-v1');
  // The fact keys are a partition, and the markers are the two lines the note is
  // read by - so a note that lost its markers is a note nobody can check.
  assert.deepEqual([...AGENT_INDEX_FACT_KEYS].sort(),
    [...AGENT_INDEX_FACT_VALUE_KEYS, ...AGENT_INDEX_FACT_LIST_KEYS].sort());
  assert.ok(!AGENT_INDEX_FACTS_OPEN.includes('\n') && !AGENT_INDEX_FACTS_CLOSE.includes('\n'));
  assert.deepEqual([...AGENT_INDEX_FACT_VALUE_KEYS].sort(),
    ['releaseId', 'sourceReportDigest', ...AGENT_INDEX_COUNT_KEYS].sort(),
    'every claim a reader can look up by name is either the release, its report or one of the eight counts');
});

test('the order the contract prints is the order the corpus can refute', () => {
  // `compareUtf8` is the rule; JavaScript's own `<` is the other candidate.  Both
  // are asserted, because asserting both is what proves the two orders disagree.
  const assets = fixture.cases.flatMap((entry) => entry.assets ?? []).map((asset) => asset.path);
  const ligature = assets.find((path) => path.endsWith('ﬁ-legend.png'));
  const astral = assets.find((path) => path.endsWith('🌄-photo.png'));
  assert.ok(ligature && astral,
    'the corpus carries one high-BMP name and one astral name, or the order rule is a claim about nothing');
  assert.ok(compareUtf8(ligature, astral) < 0, 'under the bytes the high-BMP name comes first');
  assert.ok(ligature > astral, 'under UTF-16 code units the astral name comes first');
  // And the engine wrote its entries in the order the contract prints.
  const paths = index.entries.map((entry) => entry.path);
  assert.deepEqual(paths, [...paths].sort(compareUtf8), 'the entries are ordered by the bytes of their paths');
  assert.ok(paths.some((path) => path !== path.toLowerCase()),
    'the corpus carries a name with a case, so the folding rule is measurable too');
});

test('the answer schema is a rule and not a description of itself', () => {
  const honest = { request: 'documents/a.md', outcome: 'ok', path: 'documents/a.md' };
  assert.ok(agentIndexAnswerSchema.safeParse(honest).success, 'an acceptance passes');
  assert.ok(agentIndexAnswerSchema.safeParse({ request: 'x', outcome: AGENT_INDEX_CODE_NOT_IN_INDEX }).success,
    'a refusal with no path passes');
  const lies = [
    ['an acceptance that resolves to nothing', 'names the path it resolves to',
      { request: 'x', outcome: 'ok' }],
    ['a refusal that names a file anyway', 'saying otherwise would name a file',
      { request: 'x', outcome: AGENT_INDEX_CODE_NOT_IN_INDEX, path: 'documents/a.md' }],
    ['a request refused with a fault of the release', 'a reason a request can meet',
      { request: 'x', outcome: AGENT_INDEX_GUARD_CODES[0] }],
    ['an outcome that is not a code of this layer', 'Invalid option',
      { request: 'x', outcome: 'SENSITIVE_AGENT_IMAGINARY' }],
  ];
  for (const [name, why, answer] of lies) {
    const parsed = agentIndexAnswerSchema.safeParse(answer);
    assert.equal(parsed.success, false, `the schema must refuse ${name}`);
    // "It was refused" would leave a rule that fired for an unrelated reason
    // looking tested, so the refusal has to be the one this lie is about.
    assert.ok(parsed.error.issues.some((issue) => issue.message.includes(why)),
      `${name} must be refused for its own reason, got: ${parsed.error.issues.map((i) => i.message).join(' | ')}`);
  }
});

test('the shape of a request is read the same way before any disk is touched', () => {
  const accepted = { ok: true, segments: ['documents', 'a.md'] };
  assert.deepEqual(requestShape('documents/a.md'), accepted);
  assert.deepEqual(requestShape('documents\\a.md'), accepted, 'both separators name the same tree');
  assert.deepEqual(requestShape('assets/../documents/a.md'), accepted,
    'a step that stays inside is not a fault; `..` is not a crime');
  assert.deepEqual(requestShape('assets/./a.md'), { ok: false, code: AGENT_INDEX_CODE_REQUEST_INVALID },
    'one path spelled twice is refused rather than resolved');
  assert.deepEqual(requestShape('../a.md'), { ok: false, code: AGENT_INDEX_CODE_PATH_OUTSIDE_RELEASE },
    'leaving the release is a different fault from being malformed');
  for (const request of ['', 'a//b', 'a/', '/etc/passwd', 'C:/x', 'a b ', 'a.', 5, null])
    assert.deepEqual(requestShape(request), { ok: false, code: AGENT_INDEX_CODE_REQUEST_INVALID },
      `${JSON.stringify(request)} is not a relative path inside the release`);
});

test('the index schema is a rule and not a description of itself', () => {
  assert.ok(agentIndexSchema.safeParse(index).success, 'the engine\u2019s own index passes');
  const lies = [
    ['entries in an order of their own', 'order of their paths\u2019 bytes',
      (copy) => { copy.entries.reverse(); }],
    ['one path naming two materials', 'A path names one material',
      (copy) => { copy.entries[1] = { ...copy.entries[0] }; }],
    ['a path that is both a material and an exclusion', 'not both',
      (copy) => { copy.excluded[0] = { path: copy.entries[0].path, code: copy.excluded[0].code }; }],
    ['a boundary document that is also a material', 'not listed as a material',
      // The name is read off the contract rather than typed out, because a lie
      // about a name no longer in the contract would be refused for being
      // *unknown* rather than for being the boundary - and those are two different
      // clauses, only one of which this line is here to witness.
      (copy) => { copy.entries.push({ path: AGENT_INDEX_BOUNDARY_FILES[0].path, kind: 'asset',
        byteSize: 1, digest: 'a'.repeat(64) }); }],
    ['a count that is not the entries counted', 'entry count is the entries counted',
      (copy) => { copy.counts.entryCount += 1; }],
    ['a byte count that is not the sizes added up', 'byte count is the sizes added up',
      (copy) => { copy.counts.byteCount += 1; }],
    ['an alias group that is not a digest with two names', 'digests with more than one name',
      (copy) => { copy.aliasGroups = []; copy.counts.aliasGroupCount = 0; }],
    ['a field of its own, which could carry the case text', 'Unrecognized key',
      (copy) => { copy.text = '被删掉的那几个字'; }],
    ['a path written with a separator of its own', 'release-relative and uses forward slashes',
      (copy) => { copy.entries[0].path = copy.entries[0].path.replace('/', '\\'); }],
    ['a path with a dotted segment', 'plain name',
      (copy) => { copy.entries[0].path = `assets/../${copy.entries[0].path}`; }],
    ['a digest that is not a digest', 'Invalid string',
      (copy) => { copy.entries[0].digest = 'nowhere-near-a-digest'; }],
  ];
  for (const [name, why, bite] of lies) {
    const copy = structuredClone(index);
    bite(copy);
    const parsed = agentIndexSchema.safeParse(copy);
    assert.equal(parsed.success, false, `the schema must refuse ${name}`);
    assert.ok(parsed.error.issues.some((issue) => issue.message.includes(why)),
      `${name} must be refused for its own reason, got: ${parsed.error.issues.map((i) => i.message).join(' | ')}`);
  }
});

test('the note rule is a rule and not a description of itself', () => {
  const complaints = (text) => verifyAgentInstructions(index, text);
  assert.deepEqual(complaints(note), [], 'the engine\u2019s own note passes the rule it is written to satisfy');
  const bump = (text) => text.replace(/^(entryCount: )(\d+)$/m,
    (_match, head, value) => `${head}${Number(value) + 1}`);
  const lies = [
    ['a count that is not the index\u2019s', (text) => bump(text), 'facts:wrong:entryCount'],
    ['a fact line that is gone', (text) => text.replace(/^sourceReportDigest: .*\n/m, ''),
      `facts:missing:sourceReportDigest: ${index.sourceReportDigest}`],
    ['a fact line stated twice', (text) => text.replace(/^(entryCount: \d+)$/m, '$1\n$1'),
      `facts:repeated:entryCount: ${index.counts.entryCount}`],
    ['a line under a key the layer does not know', (text) => text.replace(/^boundary: /m, 'boundaryy: '),
      'facts:unknown-key:boundaryy'],
    ['a number in the prose', (text) => text.replace('只读副本', '只读副本（2026）'), 'prose:digit:2026'],
    ['a note without its markers', (text) => text.replace(`${AGENT_INDEX_FACTS_OPEN}\n`, ''), 'marker:missing'],
  ];
  for (const [name, bite, wanted] of lies) {
    const found = complaints(bite(note));
    assert.ok(found.includes(wanted),
      `${name} must be named as ${wanted}, got: ${found.join(' | ') || '（什么都没有）'}`);
  }
  assert.deepEqual(complaints(2026), ['text:not-a-string'], 'a note that is not text is refused by kind');
  // The note is bound to the index twice over: by the digest it carries and by the
  // digest the index carries of it.  And the note is written *beside* the report
  // rather than into it, so the write result is keyed by which document was
  // written - a writer that put both under one name would lose one of them and
  // still answer a dictionary.
  const boundaryName = AGENT_INDEX_BOUNDARY_FILES[0].path;
  assert.equal(built.written.index[boundaryName].digest, index.instructions.digest);
  assert.deepEqual(Object.keys(built.written.report), ['safety-report.json'],
    'the report is written under the name the specification gives it');
  assert.equal(index.instructions.path, boundaryName);
});

test('the engine refuses nothing it accepts and reaches no guard', () => {
  const sweep = harness('sweep');
  assert.deepEqual(sweep.measurements.guardsRaised, [],
    'a guard says this layer contradicted itself, and a well-formed release must not provoke one');
  assert.deepEqual(sweep.measurements.crashedWith ?? null, null, 'the probe measured rather than died');
  assert.ok(sweep.checks.every((check) => check.ok),
    `the sweep must be green: ${sweep.checks.filter((check) => !check.ok).map((check) => check.id).join(', ')}`);
  assert.ok(sweep.checks.length >= 31, `a real number of checks, got ${sweep.checks.length}`);
  for (const check of sweep.checks)
    assert.ok(check.detail.trim() && !check.detail.includes('\n') && check.detail.length <= 400,
      `${check.id} must explain itself in one line`);
});
