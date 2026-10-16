import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPreviewTampering } from '../../tools/acceptance/preview-tampering.mjs';

const mutation = { id:'the-agent-pane-is-not-marked-as-the-agent-side',
  from:'data-pane-audience={pane.audience}\n  data-document-id={id}',
  to:'data-pane-audience="internal"\n  data-document-id={id}' };

for (const ending of ['\n', '\r\n']) test(`preview tampering changes the actual target in ${JSON.stringify(ending)} bytes`, () => {
  const prefix = Buffer.from([0xff, 0x00, 0x24]);
  const body = Buffer.from(`中文前缀${ending}${mutation.from.replaceAll('\n', ending)}${ending}after`);
  const original = Buffer.concat([prefix, body]), before = Buffer.from(original);
  const patched = applyPreviewTampering(original, mutation);
  const expected = Buffer.concat([prefix, Buffer.from(`中文前缀${ending}${mutation.to.replaceAll('\n', ending)}${ending}after`)]);
  assert.deepEqual(patched, expected);
  assert.deepEqual(original, before, 'the original byte snapshot remains available for exact restoration');
  assert.equal(patched.equals(original), false);
});

test('a multiline target uses its own CRLF even when unrelated source lines use LF', () => {
  const original = Buffer.from(`before\n${mutation.from.replaceAll('\n', '\r\n')}\nend`);
  assert.deepEqual(applyPreviewTampering(original, mutation),
    Buffer.from(`before\n${mutation.to.replaceAll('\n', '\r\n')}\nend`));
});

test('a missing target cannot pass merely because CRLF bytes could be normalized', () => {
  const original = Buffer.from('unrelated\r\nsource\r\n'), before = Buffer.from(original);
  assert.throws(() => applyPreviewTampering(original, mutation),
    /tampering did not apply: the-agent-pane-is-not-marked-as-the-agent-side/u);
  assert.deepEqual(original, before);
});

test('semantically unchanged replacements remain a failed tampering in both checkout endings', () => {
  for (const ending of ['\n', '\r\n']) {
    const original = Buffer.from(mutation.from.replaceAll('\n', ending));
    assert.throws(() => applyPreviewTampering(original, { ...mutation, to:mutation.from }),
      /tampering did not apply/u);
  }
});

test('changing only mixed target line endings cannot masquerade as an applied mutation', () => {
  const original = Buffer.from('first\r\nsecond\nthird');
  assert.throws(() => applyPreviewTampering(original,
    { id:'newline-only', from:'first\nsecond\nthird', to:'first\nsecond\nthird' }),
  /tampering did not apply: newline-only/u);
});

test('replacement text is literal and only the first actual target changes', () => {
  const original = Buffer.from('target\r\ntarget\r\n');
  assert.deepEqual(applyPreviewTampering(original, { id:'literal', from:'target', to:'$& $1 $$' }),
    Buffer.from('$& $1 $$\r\ntarget\r\n'));
});

test('the control appends its comment without changing preexisting bytes or checkout ending', () => {
  for (const ending of ['\n', '\r\n']) {
    const original = Buffer.from(`const unchanged = true;${ending}`), before = Buffer.from(original);
    const patched = applyPreviewTampering(original, { id:'control-no-op', from:null, append:'// control' });
    assert.deepEqual(patched, Buffer.concat([original, Buffer.from(`${ending}// control${ending}`)]));
    assert.deepEqual(original, before);
  }
});
