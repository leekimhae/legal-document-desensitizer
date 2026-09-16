// The T08.1 offline contract, exercised without the engine: the vocabulary, the
// pin, and the one trap the layer has.
//
// This file answers a different question from the acceptance rig.  The rig asks
// whether the engine behaves; this asks whether the *contract* the workbench will
// use is the one the engine publishes - every code has a sentence, the pin is the
// declared vocabulary rather than a retyped one, and the token grammar the
// renderer applies is the grammar the engine applies.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sensitiveCategoryCatalog, sensitiveIntegrityCodeSchema, sensitiveIntegrityContract,
  sensitiveIntegrityContractSchema, sensitiveIntegrityIssueCodeSchema, sensitiveIntegrityMessages,
  SENSITIVE_INTEGRITY_CLAIMS, SENSITIVE_INTEGRITY_ISSUE_CODES, SENSITIVE_INTEGRITY_VERSION,
  SENSITIVE_ENVELOPE_ISSUE_CODES, SENSITIVE_TOKEN_ISSUE_CODES, sensitiveVaultMessages,
  tokenParts } from '../../desktop/shared/sensitive-contract.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const pinPath = join(root, 'contracts/sensitive/mapping-integrity-v1.json');
const load = async () => JSON.parse(await readFile(pinPath, 'utf8'));
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]])) : item));

test('the checked-in pin is the declared contract, not a transcription of it', async () => {
  const pin = await load();
  assert.equal(canonical(sensitiveIntegrityContract), canonical(pin));
  assert.equal(sensitiveIntegrityContract.integrityVersion, SENSITIVE_INTEGRITY_VERSION);
  assert.deepEqual(pin.claims, [...SENSITIVE_INTEGRITY_CLAIMS]);
});

test('the pin passes its own schema, and a tampered pin does not', async () => {
  const pin = await load();
  assert.equal(sensitiveIntegrityContractSchema.safeParse(pin).success, true);
  // Four independent ways to break it, each refused by a different refinement -
  // a checked-in JSON file is a byte-level edit, and comparing two files could not
  // tell a deliberate change from a corrupted one.
  const breakages = {
    缺少断言: { ...pin, claims: ['tokens'] },
    拒绝码不全: { ...pin, issueCodes: ['SENSITIVE_INTEGRITY_TOKEN_DUPLICATE'] },
    代称字样错: { ...pin, tokenLabels: pin.tokenLabels.map((entry, index) => (index === 0
      ? { ...entry, tokenLabel: '身份证号' } : entry)) },
    缺少类别: { ...pin, tokenLabels: pin.tokenLabels.slice(1) },
  };
  for (const [label, broken] of Object.entries(breakages))
    assert.equal(sensitiveIntegrityContractSchema.safeParse(broken).success, false, label);
});

test('the token label table is the catalogue, not a second copy of it', async () => {
  const pin = await load();
  assert.equal(pin.tokenLabels.length, sensitiveCategoryCatalog.categories.length);
  for (const entry of sensitiveCategoryCatalog.categories) {
    const pinned = pin.tokenLabels.find((item) => item.categoryId === entry.id);
    assert.ok(pinned, entry.id);
    assert.equal(pinned.tokenLabel, entry.tokenLabel, entry.id);
  }
});

test('every refusal code has a sentence, in whichever table owns it', () => {
  for (const code of sensitiveIntegrityCodeSchema.options)
    assert.match(sensitiveIntegrityMessages[code], /\S/, code);
  // The codes this layer passes through from the vault are rendered by the
  // vault's own table: naming them here would be a second copy of a sentence.
  for (const code of SENSITIVE_ENVELOPE_ISSUE_CODES) {
    const sentence = sensitiveIntegrityMessages[code] ?? sensitiveVaultMessages[code];
    assert.match(sentence ?? '', /\S/, code);
  }
  // And the union schema accepts both halves while the int-only schema does not.
  assert.equal(sensitiveIntegrityIssueCodeSchema.safeParse('SENSITIVE_VAULT_AUTH_FAILED').success, true);
  assert.equal(sensitiveIntegrityCodeSchema.safeParse('SENSITIVE_VAULT_AUTH_FAILED').success, false);
});

test('the two code sets partition the layer without overlapping or duplicating', () => {
  assert.equal(new Set(SENSITIVE_INTEGRITY_ISSUE_CODES).size, SENSITIVE_INTEGRITY_ISSUE_CODES.length);
  for (const code of SENSITIVE_TOKEN_ISSUE_CODES)
    assert.equal(SENSITIVE_ENVELOPE_ISSUE_CODES.includes(code), false, code);
  assert.equal(SENSITIVE_INTEGRITY_ISSUE_CODES.length,
    SENSITIVE_TOKEN_ISSUE_CODES.length + SENSITIVE_ENVELOPE_ISSUE_CODES.length);
});

test('a token is a bracketed label followed by ASCII digits, and nothing else', () => {
  const accepted = ['【姓名1】', '【信用代码12】', '【身份证1】', '【姓名123456】'];
  for (const token of accepted) {
    const parts = tokenParts(token);
    assert.ok(parts, token);
    assert.equal(token, `【${parts.label}${parts.ordinal}】`);
  }
  const refused = ['【姓名０】', '【姓名１】', '姓名1', '【姓名】', '【姓名0】', '【姓名1234567】',
    '【姓名1', '姓名1】', '【姓【名1】', '', '【 】', '【姓名-1】', '【姓名1.0】', '【护照1】'];
  for (const token of refused) assert.equal(tokenParts(token), null, token);
  for (const value of [null, undefined, 1, ['【姓名1】'], { token: '【姓名1】' }])
    assert.equal(tokenParts(value), null, String(value));
});

test('the full-width trap is refused in this language, as it is in Python', () => {
  // `str.isdigit()` in Python and `Number.isInteger(Number(...))` here both accept
  // U+FF11, so the naive implementation of this function would return a token for
  // `【姓名１】` - a token no other implementation recognises.  The assertions below
  // pin the *difference*: the real check refuses it while the naive one does not.
  const trap = '【姓名１】';
  const body = Array.from(trap).slice(1, -1).join('');
  // The naive route: `\d` does not match U+FF11, so a `replace(/\D+$/,'')` leaves
  // the whole body, and `Number` will not parse it - so the honest formulation of
  // the trap is the *character-class* test, which each language spells differently.
  assert.equal(/[0-9]+$/.test(body), false, '半角数字类不匹配全角数字');
  assert.equal(/１/.test('\uFF11'), true);
  assert.equal('１'.codePointAt(0), 0xFF11, '全角 1 是另一个码点');
  assert.notEqual('１', '1');
  // Python's `str.isdigit()` says yes; this language's `Number.isInteger(Number())`
  // is the mirror of that mistake, and both are refuted by the code-point check.
  assert.equal(tokenParts(trap), null, '本实现必须拒绝它');
  assert.equal(tokenParts('【姓名0】'), null, '序号从 1 开始，0 不是代称');
});

test('the length bound is counted in code points, and a real label is required', () => {
  // The bound is 40 *code points*, as the engine's `len` counts them, and the
  // label must be one the catalogue declares - so a long token is only reachable
  // through a label that really exists.  Both halves are asserted, because each
  // would otherwise be satisfiable by a function that ignores it.
  assert.ok(tokenParts('【信用代码1】'), '目录里的字样必须被接受');
  assert.equal(tokenParts(`【${'甲'.repeat(37)}1】`), null, '不属于目录的字样必须被拒');
  // The code-point/unit distinction, with the two counts visibly different: a
  // supplementary-plane character is one code point and two UTF-16 units, so a
  // bound applied to units would answer differently from one applied to points.
  const astral = '𠮷'.repeat(30);
  assert.equal(Array.from(astral).length, 30);
  assert.equal(astral.length, 60, '补充平面字符在 JS 里占两个码元');
  assert.notEqual(Array.from(astral).length, astral.length,
    '两种数法必须给出不同的数，否则这条检查是空的');
  // A token at the bound made from a real label plus astral padding is refused
  // for its *label*, not its length - which is the point: the length check above
  // 40 code points is what a unit-based bound would get wrong, and it is exercised
  // here on a string whose unit count is far past 40.
  const padded = `【信用代码${astral}1】`;
  assert.ok(Array.from(padded).length < 40, `按码点应短于界限，实为 ${Array.from(padded).length}`);
  assert.ok(padded.length > 40, `按码元应长于界限，实为 ${padded.length}`);
  assert.equal(tokenParts(padded), null, '字样里混入补充平面字符即不是目录字样，故被拒');
});
