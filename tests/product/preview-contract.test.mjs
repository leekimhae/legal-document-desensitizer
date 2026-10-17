// The side-by-side preview (`sensitive-preview-v1`) as a contract a renderer can
// trust: one document with two coordinates, four identities that make the two
// panes the same document, and an Agent side with no field able to carry a fact
// that may not leave the machine.
//
// The assertions below are deliberately of two kinds.  Some compile a preview
// and require the *renderer's* copy to be byte-for-byte the engine's on the same
// input, refusals included - that is what makes "mirror" a measurement rather
// than a comment.  The rest take a preview the engine produced and damage it,
// because an identity that is only ever checked against correct input is not
// known to be enforced at all: `superRefine` would have to be *falsified* before
// anyone could claim it does something.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  buildSensitivePreview, sensitivePreviewContract, sensitivePreviewContractSchema,
  sensitivePreviewMessages, sensitivePreviewSchema, SENSITIVE_PREVIEW_AGENT_PANE,
  SENSITIVE_PREVIEW_LAYOUT_NAMES, SENSITIVE_PREVIEW_LAYOUT_PANES, SENSITIVE_PREVIEW_PANE_AUDIENCES,
  SENSITIVE_PREVIEW_PANE_IDS, SENSITIVE_PREVIEW_READING_PANES, SENSITIVE_PREVIEW_VERSION,
} from '../../desktop/shared/preview-contract.ts';
import { previewBlockedDocuments, previewClearedDocuments } from './fixtures/preview-case.mjs';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/review/preview-v1.json');

// One call carries every request, so the cross-language comparison costs one
// process rather than one per scenario.
function engine(requests) {
  const result = spawnSync(python, ['-B', 'tools/review/preview_harness.py', 'preview'],
    { cwd: root, input: JSON.stringify({ requests }), encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).results;
}

function contract() {
  const result = spawnSync(python, ['-B', 'tools/review/preview_harness.py', 'contract'],
    { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

// The renderer's answer to the same request: either the preview or the code the
// engine gave.
function render(request, answer) {
  try {
    return { preview: buildSensitivePreview(answer.documents, answer.receipt,
      request.layout ?? undefined), error: null };
  } catch (error) { return { preview: null, error: error.code }; }
}

const REQUESTS = [
  { id: 'cleared/full', documents: previewClearedDocuments, layout: 'full' },
  { id: 'cleared/focused', documents: previewClearedDocuments, layout: 'focused' },
  { id: 'blocked/full', documents: previewBlockedDocuments, layout: 'full' },
  { id: 'blocked/focused', documents: previewBlockedDocuments, layout: 'focused' },
  // One per damage, so every refusal code travels between the two languages
  // rather than being a vocabulary both files merely name.
  { id: 'blocked/dropped-file', documents: previewBlockedDocuments, layout: 'full', damage: 'drop-a-document' },
  { id: 'blocked/offset-tampered', documents: previewBlockedDocuments, layout: 'full', damage: 'tamper-an-offset' },
  { id: 'blocked/claims-resolved', documents: previewBlockedDocuments, layout: 'full', damage: 'claim-the-case-is-resolved' },
  { id: 'cleared/relabelled-receipt', documents: previewClearedDocuments, layout: 'full', damage: 'relabel-the-receipt' },
  { id: 'cleared/astral-current-source', documents: previewClearedDocuments, layout: 'full', damage: 'use-a-character-outside-the-basic-plane' },
  { id: 'cleared/lone-surrogate', documents: previewClearedDocuments, layout: 'full', damage: 'use-a-lone-surrogate' },
  { id: 'cleared/unknown-layout', documents: previewClearedDocuments, layout: 'sideways' },
  { id: 'probe/unfinished', case: 'unplaced-name', layout: 'full' },
  { id: 'probe/finished', case: 'cleared-name', layout: 'focused' },
  { id: 'probe/demoted', case: 'demoted-card', layout: 'full' },
];

const ANSWERS = engine(REQUESTS);
const byId = Object.fromEntries(ANSWERS.map((answer) => [answer.id, answer]));

test('the checked-in pin is what both implementations print', async () => {
  const pin = JSON.parse(await readFile(pinPath, 'utf8'));
  const parsed = sensitivePreviewContractSchema.safeParse(sensitivePreviewContract);
  assert.equal(parsed.success, true, parsed.success ? '' : String(parsed.error.issues[0]?.message));
  assert.deepEqual(pin, JSON.parse(JSON.stringify(sensitivePreviewContract)));
  // The same document, or the pin is a promise only one side keeps.
  assert.deepEqual(pin, contract());
  assert.equal(pin.previewVersion, SENSITIVE_PREVIEW_VERSION);
});

test('the renderer and the engine produce the same document on the same input', () => {
  for (const request of REQUESTS) {
    const answer = byId[request.id];
    assert.ok(answer, `${request.id} was not answered`);
    if (answer.refused) continue;
    const rendered = render(request, answer);
    assert.equal(rendered.error, answer.error, `${request.id}: the two languages disagree about whether it is refused`);
    assert.deepEqual(rendered.preview, answer.preview, `${request.id}: the two implementations disagree`);
  }
  // The comparison is worthless if every scenario took the same branch, so both
  // branches are required to have been taken for real.
  const refused = ANSWERS.filter((answer) => answer.error !== null);
  const rendered = ANSWERS.filter((answer) => answer.preview !== null);
  assert.equal(refused.length, 6, JSON.stringify(refused.map((answer) => [answer.id, answer.error])));
  assert.ok(rendered.length >= 6);
  assert.ok(rendered.some((answer) => answer.preview.publishable));
  assert.ok(rendered.some((answer) => !answer.preview.publishable));
});

test('the Agent side has no field able to carry an internal fact', () => {
  const preview = buildSensitivePreview(previewClearedDocuments, byId['cleared/full'].receipt, 'full');
  assert.equal(preview.publishable, true);
  for (const document of preview.documents) {
    assert.ok(document.agent, 'a publishable case has an Agent side for every document');
    // Exactly three keys, and they are the text, its length, and the offsets
    // needed to bring both panes to the same occurrence.  Nothing here could
    // hold a raw value, a category or a confidence even if someone tried.
    assert.deepEqual(Object.keys(document.agent).sort(), ['length', 'spans', 'text']);
    for (const span of document.agent.spans) assert.deepEqual(Object.keys(span).sort(), ['end', 'rowId', 'start']);
    // The positive control for the same claim: the internal side is *not*
    // restricted this way, and does carry the values.
    assert.ok(Object.keys(document.source).includes('occurrences'));
    for (const occurrence of document.source.occurrences) {
      assert.ok(occurrence.text.length > 0);
      assert.equal(document.source.text.slice(occurrence.start, occurrence.end), occurrence.text);
    }
  }
  // A record that tried to smuggle one in is refused by the schema rather than
  // ignored, which is the difference between a shape and a convention.
  const tampered = structuredClone(preview);
  tampered.documents[0].agent.text = 'x';
  assert.equal(sensitivePreviewSchema.safeParse(tampered).success, false);
  const smuggled = structuredClone(preview);
  smuggled.documents[0].agent.confidencePermille = 970;
  assert.equal(sensitivePreviewSchema.safeParse(smuggled).success, false);
});

test('the two panes are one document, and the schema refuses them if they drift', () => {
  const preview = buildSensitivePreview(previewClearedDocuments, byId['cleared/full'].receipt, 'full');
  assert.equal(sensitivePreviewSchema.safeParse(preview).success, true);
  for (const document of preview.documents) {
    const occurrences = document.source.occurrences;
    let removed = 0;
    for (const [index, occurrence] of occurrences.entries()) {
      const span = document.agent.spans[index];
      // The same occurrence, named the same way, holding its own token.
      assert.equal(span.rowId, occurrence.rowId);
      assert.equal(document.agent.text.slice(span.start, span.end), occurrence.token);
      // And the Agent coordinate is the source coordinate minus exactly what the
      // substitutions before it removed - recomputed here rather than compared
      // with the number the implementation already had.  (The first occurrence
      // of a document therefore does *not* move, which is why "the coordinates
      // differ" would have been the wrong assertion to make.)
      assert.equal(span.start, occurrence.start - removed, occurrence.rowId);
      removed += occurrence.text.length - occurrence.token.length;
    }
  }
  // The shift is real somewhere, or the case is not worth this test.
  const shifting = preview.documents.flatMap((document) => document.source.occurrences
    .map((occurrence, index) => document.agent.spans[index].start - occurrence.start));
  assert.ok(shifting.some((delta) => delta !== 0));
  // Swapping two spans keeps every count right and points both panes at the
  // wrong occurrence: the alignment is what has to catch it.
  const swapped = structuredClone(preview);
  const spans = swapped.documents[0].agent.spans;
  [spans[0], spans[1]] = [spans[1], spans[0]];
  assert.equal(sensitivePreviewSchema.safeParse(swapped).success, false);
  // Editing text the redaction did not touch breaks the same identity from the
  // other side: two panes that are no longer the same document.
  const edited = structuredClone(preview);
  edited.documents[0].agent.text = `${edited.documents[0].agent.text} 附记`;
  edited.documents[0].agent.length = edited.documents[0].agent.text.length;
  assert.equal(sensitivePreviewSchema.safeParse(edited).success, false);
  // Dropping a span leaves an occurrence located in one pane only.
  const short = structuredClone(preview);
  short.documents[0].agent.spans.pop();
  assert.equal(sensitivePreviewSchema.safeParse(short).success, false);
});

test('the boundary itself cannot be relabelled or removed', () => {
  const preview = buildSensitivePreview(previewClearedDocuments, byId['cleared/full'].receipt, 'full');
  const relabelled = structuredClone(preview);
  relabelled.panes[2].audience = 'internal';
  assert.equal(sensitivePreviewSchema.safeParse(relabelled).success, false);
  // A layout may drop the list; a preview that dropped a reading pane is a
  // different screen, and the panes are the layout that was asked for.
  const withoutAgent = structuredClone(preview);
  withoutAgent.panes = [withoutAgent.panes[0], withoutAgent.panes[1]];
  withoutAgent.columns = 2;
  assert.equal(sensitivePreviewSchema.safeParse(withoutAgent).success, false);
  const extra = structuredClone(preview);
  extra.panes.push(extra.panes[1]);
  assert.equal(sensitivePreviewSchema.safeParse(extra).success, false);
  const lied = structuredClone(preview);
  lied.publishable = false;
  assert.equal(sensitivePreviewSchema.safeParse(lied).success, false);
  // Both layouts keep the comparison, and they are genuinely different screens.
  assert.deepEqual(SENSITIVE_PREVIEW_LAYOUT_PANES.focused, ['source', 'redacted']);
  assert.equal(SENSITIVE_PREVIEW_LAYOUT_PANES.full.length, 3);
  for (const layout of SENSITIVE_PREVIEW_LAYOUT_NAMES)
    for (const pane of SENSITIVE_PREVIEW_READING_PANES)
      assert.ok(SENSITIVE_PREVIEW_LAYOUT_PANES[layout].includes(pane), `${layout} dropped ${pane}`);
  assert.equal(SENSITIVE_PREVIEW_PANE_AUDIENCES[SENSITIVE_PREVIEW_AGENT_PANE], 'agent');
});

test('an unfinished case refuses the Agent pane and takes nothing else away', async () => {
  const receipt = JSON.parse(await readFile(join(root, 'tests/product/fixtures/preview-blocked-receipt.json'), 'utf8'));
  const preview = buildSensitivePreview(previewBlockedDocuments, receipt, 'full');
  assert.equal(preview.publishable, false);
  const agent = preview.panes.find((pane) => pane.paneId === SENSITIVE_PREVIEW_AGENT_PANE);
  assert.equal(agent.state, 'refused');
  assert.equal(agent.refusalCode, 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE');
  // It names what blocks it, and it is the same set the documents carry: a
  // refusal that listed the wrong rows would send the lawyer to the wrong place.
  const blocking = preview.documents.flatMap((document) => document.source.occurrences)
    .filter((occurrence) => occurrence.token === null).map((occurrence) => occurrence.rowId);
  assert.ok(blocking.length > 0);
  assert.deepEqual(agent.blockingRowIds, blocking);
  assert.deepEqual(preview.panes.find((pane) => pane.paneId === 'source').state, 'rendered');
  // No draft anywhere in the document - not in the pane, not per file.  A draft
  // with the undecided occurrence left in clear text is exactly what a pane
  // labelled "Agent" must never show.
  for (const document of preview.documents) {
    assert.equal(document.agent, null);
    assert.ok(document.source.occurrences.length > 0, 'the internal side keeps rendering');
  }
  // Removing the evidence of what blocks it is refused too, so the refusal
  // cannot be reduced to a bare code.
  const muted = structuredClone(preview);
  muted.panes[2].blockingRowIds = [];
  assert.equal(sensitivePreviewSchema.safeParse(muted).success, false);
});

test('every refusal code is reachable from this language', () => {
  const cleared = byId['cleared/full'];
  const blocked = byId['blocked/full'];
  const codes = {};
  const attempt = (label, run) => { try { run(); codes[label] = null; } catch (error) { codes[label] = error.code; } };
  attempt('unknown-layout', () => buildSensitivePreview(previewClearedDocuments, cleared.receipt, 'sideways'));
  attempt('unreadable-receipt', () => buildSensitivePreview(previewClearedDocuments, { resolutionVersion: 'nope' }, 'full'));
  attempt('empty-documents', () => buildSensitivePreview([], cleared.receipt, 'full'));
  attempt('not-a-document-list', () => buildSensitivePreview({}, cleared.receipt, 'full'));
  // The receipt and the file set describing different cases.
  attempt('missing-file', () => buildSensitivePreview(previewClearedDocuments.slice(0, 2), cleared.receipt, 'full'));
  // The receipt and the file disagreeing about what sits at an offset.
  const shifted = structuredClone(previewClearedDocuments);
  shifted[0].text = `　${shifted[0].text}`;
  attempt('offset-mismatch', () => buildSensitivePreview(shifted, cleared.receipt, 'full'));
  // A case whose rows are all placed while the receipt says otherwise: the two
  // ways of saying "nothing awaits a decision" have to agree.
  const lying = structuredClone(blocked.receipt);
  lying.resolved = !lying.resolved;
  attempt('resolved-contradicts-the-rows', () => buildSensitivePreview(previewBlockedDocuments, lying, 'full'));
  assert.equal(codes['unknown-layout'], 'SENSITIVE_PREVIEW_LAYOUT_INVALID');
  assert.equal(codes['missing-file'], 'SENSITIVE_PREVIEW_DOCUMENT_UNKNOWN');
  for (const label of ['unreadable-receipt', 'empty-documents', 'not-a-document-list', 'offset-mismatch',
    'resolved-contradicts-the-rows'])
    assert.equal(codes[label], 'SENSITIVE_PREVIEW_INPUT_INVALID', label);
  // The fourth code is not an exception: the preview is produced and the Agent
  // pane refuses inside it.  Reachable here as well as in the engine.
  const preview = buildSensitivePreview(previewBlockedDocuments, blocked.receipt, 'focused');
  assert.equal(preview.panes[1].refusalCode, 'SENSITIVE_PREVIEW_AGENT_UNPUBLISHABLE');
  for (const [code, message] of Object.entries(sensitivePreviewMessages)) {
    assert.match(message, /\S/, code);
    assert.match(code, /^SENSITIVE_PREVIEW_/);
  }
  assert.equal(new Set(Object.values(codes)).size, 3);
  assert.deepEqual([...SENSITIVE_PREVIEW_PANE_IDS], ['findings', 'source', 'redacted']);
});

test('a current non-BMP source is supported while lone surrogates remain refused', () => {
  const answer = byId['cleared/astral-current-source'];
  assert.equal(answer.error, null);
  const preview = buildSensitivePreview(answer.documents, answer.receipt);
  assert.deepEqual(preview, answer.preview);
  const malformed = byId['cleared/lone-surrogate'];
  assert.ok(malformed.documents.at(-1).text.endsWith('\uD800'));
  assert.equal(malformed.error, 'SENSITIVE_PREVIEW_INPUT_INVALID');
  const damaged = structuredClone(preview);
  damaged.documents[0].source.text += '\uD800';
  assert.equal(sensitivePreviewSchema.safeParse(damaged).success, false);
});
