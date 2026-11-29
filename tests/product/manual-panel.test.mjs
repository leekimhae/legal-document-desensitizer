// The T06.6 hand-written-rule screen as markup: the engine's own plans and drafts,
// rendered through the real panel and graded from the markup it produced.
//
// Graded statically rather than in an Electron window, for the reason the T06.5
// board gives: what this screen contributes is *where it puts things* - which
// paragraph a selection is cut out of, which piece of the draft became a token,
// which rule reached how much - and every one of those is a property of the
// markup.  Unlike a screenshot, a coordinate that came out wrong is a failing
// assertion rather than a picture somebody has to notice.
//
// The two things this file is careful *not* to do:
//
//   * It does not re-derive the paragraph map with the panel's own function.  The
//     expected paragraphs come from the **material text itself** (`join('\n')` must
//     give it back) and the expected segments come from the **engine's** plan
//     (Python's `segments`, which the panel never sees).  The panel computes its own
//     `manualHitSegments`; that the two agree is the check, and calling the panel's
//     function here would make it a tautology.
//   * It does not read the engine through a second implementation.  The plans and
//     drafts are the harness's, and the harness has its own oracle.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { sensitiveManualDraftSchema, sensitiveManualPlanSchema } from '../../desktop/shared/manual-contract.ts';

const root = resolve('.');
const python = join(root, '.runtime/python/python.exe');
const SOURCE = 'desktop/renderer/src/ManualRulePanel.tsx';
const OUT = join(root, 'artifacts', 'T06.6', 'panel');
const FIXTURE = join(root, 'tests', 'product', 'fixtures', 'manual-materials.json');

const fixture = JSON.parse(await readFile(FIXTURE, 'utf8'));
const materialOf = (caseId, documentId) => fixture.cases
  .find((entry) => entry.caseId === caseId).materials
  .find((material) => material.documentId === documentId);

// A locator for *making* a request, not for reading a material: the offsets have to
// come from somewhere, and stepping one character at a time is how the harness finds
// them too.  Nothing in the panel is allowed to locate by search - that is the
// difference being tested, and this helper lives on the requesting side of it.
function occurrences(text, needle) {
  const found = [];
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) found.push(at);
  return found;
}
const span = (text, needle, index = 0) => {
  const at = occurrences(text, needle)[index];
  assert.notEqual(at, undefined, `${needle} #${index} occurs in the material`);
  return { start: at, end: at + needle.length };
};
const request = (documentId, range, categoryId, scope, token = null) => ({
  documentId, start: range.start, end: range.end, categoryId, scope, token,
});
const ALL = 'every-material';
const THIS = 'this-occurrence';

const m1 = materialOf('m1', 'm1').text;
const c1 = materialOf('crossing', 'c1').text;
const PHONE = span(m1, '13800138000', 0);
const ZHANG = span(m1, '张三', 0);
const CROSSED = { start: 4, end: 8 };

function engine(requests) {
  const result = spawnSync(python, ['-B', 'tools/review/manual_harness.py', 'plans'],
    { cwd: root, input: JSON.stringify({ requests }), encoding: 'utf8', windowsHide: true,
      maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(result.status, 0, result.stderr);
  return Object.fromEntries(JSON.parse(result.stdout).results.map((answer) => [answer.id, answer]));
}

// The selection whose words already carry a token is *chosen by finding such a row*
// rather than hardcoded: the claim being tested is "the panel offers that token
// because the engine did", and a hardcoded offset would keep passing if the engine
// stopped offering it for a different reason.  The row carries the coordinates the
// engine found, so the request is built from what the engine says it saw.
const rows = engine([{ id: 'rows', case: 'm1', steps: [] }]).rows.rows
  .filter((row) => row.documentId === 'm1' && row.suggestedToken !== null
    && occurrences(m1, row.text).length === 1)
  .sort((left, right) => left.start - right.start);
assert.ok(rows.length >= 1, 'the case has a row that could be selected by its own words');
const WHICH = rows[0];
const TOKEN_OF_WHICH = WHICH.suggestedToken;

const answers = engine([
  // A rule reaching the same phone number in three materials, added and composed.
  { id: 'phones', case: 'm1',
    steps: [{ op: 'plan', request: request('m1', PHONE, 'phone', ALL) },
      { op: 'add', request: request('m1', PHONE, 'phone', ALL) },
      { op: 'draft' }] },
  // A selection that begins in one paragraph and ends in the next one.
  { id: 'crossed', case: 'crossing',
    steps: [{ op: 'plan', request: request('c1', CROSSED, 'name', THIS) },
      { op: 'add', request: request('c1', CROSSED, 'name', THIS) },
      { op: 'draft' }] },
  // A selection whose words already carry a token in this case.
  { id: 'existing', case: 'm1',
    steps: [{ op: 'plan', request: request('m1', WHICH, WHICH.categoryId, THIS) },
      { op: 'add', request: request('m1', WHICH, WHICH.categoryId, THIS) },
      { op: 'draft' }] },
  // Two rules; the first is withdrawn.  The second's words must stay gone.
  { id: 'withdrawn', case: 'm1',
    steps: [{ op: 'add', request: request('m1', ZHANG, 'name', ALL) },
      { op: 'plan', request: request('m1', span(m1, '原告李四'), 'name', THIS) },
      { op: 'add', request: request('m1', span(m1, '原告李四'), 'name', THIS) },
      { op: 'revoke', ruleId: 'rule-000001' },
      { op: 'draft' }, { op: 'encode' }] },
]);

const resultOf = (id, op) => answers[id].results.find((step) => step.op === op);
const planOf = (id) => resultOf(id, 'plan').plan;
const draftOf = (id) => resultOf(id, 'draft').draft;
const stateOf = (id) => resultOf(id, 'encode').journal;

// The panel as the application compiles it: the stylesheet import is the only thing
// removed, and the shared imports point at the real sources, so the panel is rendered
// by the code that ships rather than by a copy of it.
async function compile() {
  const url = (path) => pathToFileURL(join(root, path)).href;
  const prepared = (await readFile(join(root, SOURCE), 'utf8'))
    .replace(/^import '\.\/manual\.css';$/m, '')
    .replaceAll("'../../shared/manual-contract.ts'", `'${url('desktop/shared/manual-contract.ts')}'`)
    .replaceAll("'../../shared/sensitive-contract.ts'", `'${url('desktop/shared/sensitive-contract.ts')}'`)
    .replaceAll("'../../shared/unicode-text.ts'", `'${url('desktop/shared/unicode-text.ts')}'`);
  assert.equal(prepared.includes("import './manual.css'"), false);
  const { transformWithEsbuild } = await import('vite');
  const { code } = await transformWithEsbuild(prepared, SOURCE,
    { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
  await mkdir(OUT, { recursive: true });
  const written = join(OUT, 'ManualRulePanel.mjs');
  await writeFile(written, code);
  return (await import(pathToFileURL(written).href)).ManualRulePanel;
}

const panel = await compile();
const draw = (props) => renderToStaticMarkup(createElement(panel, props));

// Markup readers, without a DOM.  `attributes` takes a fragment that is already
// regex-ready, so the same helper serves "every element with this attribute" and
// "the one element with this attribute and this value".
const attributes = (markup, name) => [...markup.matchAll(new RegExp(`${name}="([^"]*)"`, 'g'))]
  .map((match) => match[1]);
const elementsWith = (markup, fragment) => [...markup.matchAll(new RegExp(`<[^>]*${fragment}[^>]*>`, 'g'))]
  .map((match) => match[0]);
// The text an element contains with its child tags dropped - the words as a reader
// sees them, which is what has to match the material.
const flatten = (html) => unescape(html.replace(/<[^>]*>/g, ''));
// The whole element - opening tag and content - for the shapes that carry something
// inside them.  A mark's own span and the words under it are two claims that only
// make sense together, so the tests read them off one element rather than off the
// markup at large.  A mark drawn inside another one still matches: the capture stops
// at the first closing tag of its own name, which is the end of its own words.
const blocksWith = (markup, fragment) => [...markup.matchAll(
  new RegExp(`<([a-z]+)[^>]*${fragment}[^>]*>([\\s\\S]*?)<\\/\\1>`, 'g'))]
  .map((match) => ({ open: match[0].slice(0, match[0].indexOf('>') + 1),
    content: match[2], text: flatten(match[2]) }));
const unescape = (text) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>')
  .replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
const textOf = (markup, fragment) => {
  const cut = new RegExp(`<[a-z]+[^>]*${fragment}[^>]*>([^<]*)</[a-z]+>`).exec(markup);
  return cut ? unescape(cut[1]) : null;
};
const interiorOf = (markup, opening) => {
  const cut = new RegExp(`<([a-z]+)[^>]*${opening}[^>]*>([\\s\\S]*?)<\\/\\1>`).exec(markup);
  return cut ? cut[2] : null;
};
// Every paragraph of a material's map, in order, as the reader sees it.  Empty ones
// flatten to '' because the placeholder is markup, not text.
function paragraphsOf(markup, label) {
  const pane = interiorOf(markup, `data-manual-text="${label}"`);
  assert.ok(pane !== null, `${label} has a paragraph map`);
  return [...pane.matchAll(/<p class="manual-paragraph"[^>]*data-paragraph="(\d+)"[^>]*>([\s\S]*?)<\/p>/g)]
    .map((match) => ({ index: Number(match[1]),
      empty: match[0].includes('data-paragraph-empty="true"'),
      inner: match[2],
      // An empty paragraph has no words, so it flattens to nothing - the placeholder
      // is markup, and the identity being tested is about the text.
      text: match[0].includes('data-paragraph-empty="true"') ? '' : flatten(match[2]) }));
}
// The block of markup one paragraph element occupies, so "this mark is in that
// paragraph" is answerable without a DOM.
function paragraphBlock(markup, index) {
  const cut = new RegExp(`<p class="manual-paragraph"[^>]*data-paragraph="${index}"[^>]*>[\\s\\S]*?<\\/p>`)
    .exec(markup);
  return cut ? cut[0] : null;
}
function draftTextOf(markup, label) {
  const cut = new RegExp(`<p class="manual-draft-text"[^>]*data-draft-text="${label}"[^>]*>([\\s\\S]*?)<\\/p>`)
    .exec(markup);
  assert.ok(cut, `${label} has a draft pane`);
  return flatten(cut[1]);
}
// The rules section alone, so "the rule list carries no words" is a statement about
// the rule list rather than about the screen.
function rulesSection(markup) {
  const start = markup.indexOf('<section class="manual-rules"');
  assert.notEqual(start, -1);
  return markup.slice(start, markup.indexOf('</section>', start));
}

test('the selection is drawn in the material\'s coordinates, paragraph by paragraph', () => {
  const plan = planOf('phones');
  const markup = draw({ plan, draft: draftOf('phones') });
  assert.match(markup, /data-manual-panel="draft"/);
  assert.match(markup, /data-manual-version="sensitive-manual-v1"/);
  const selection = plan.selection;
  for (const [name, value] of [['data-selection-document', selection.documentId],
    ['data-selection-span', `${selection.start}-${selection.end}`],
    ['data-selection-length', String(selection.length)],
    ['data-selection-paragraphs', String(selection.paragraphCount)],
    ['data-selection-pages', selection.pages.join(',')]])
    assert.equal(attributes(markup, name).join(), value, name);
  assert.equal(textOf(markup, 'data-selection-text'), selection.text);
  assert.equal(textOf(markup, 'data-selection-coordinates'),
    `[${selection.start}, ${selection.end})`);
  // The headline identity of this board, measured on the markup: the paragraphs
  // drawn are the material's text split on its newlines, so joining them puts the
  // material back exactly.  A map that dropped the empty paragraph, or numbered one
  // out of order, fails here rather than on a screenshot somebody has to notice.
  const material = plan.materials.find((entry) => entry.documentId === selection.documentId);
  const paragraphs = paragraphsOf(markup, selection.documentId);
  assert.equal(paragraphs.length, material.paragraphs.length);
  paragraphs.forEach((paragraph, index) => assert.equal(paragraph.index, index));
  assert.equal(paragraphs.map((paragraph) => paragraph.text).join('\n'), material.text);
  assert.equal(paragraphs.some((paragraph) => paragraph.empty), true,
    'the empty paragraph is drawn as a paragraph');
  assert.equal(paragraphs.find((paragraph) => paragraph.empty).text, '');
  // Every paragraph says where it begins and ends in the material, and those spans
  // are the paragraph list's own - consecutive, and reaching the end of the text.
  let cursor = 0;
  for (const paragraph of material.paragraphs) {
    assert.equal(paragraph.textStart, cursor);
    cursor = paragraph.textStart + paragraph.length + 1;
  }
  assert.equal(cursor - 1, material.text.length);
  // The selection's pieces are cut out of the material text at the **engine's** own
  // segment offsets, and each one is drawn inside the paragraph it is named for.
  const marked = blocksWith(markup, 'data-mark-kind="selection"');
  assert.equal(marked.length, selection.paragraphCount);
  const cuts = [...material.paragraphs].flatMap((paragraph, index) => {
    const low = Math.max(selection.start, paragraph.textStart);
    const high = Math.min(selection.end, paragraph.textStart + paragraph.length);
    return low < high ? [{ index, low, high }] : [];
  });
  assert.equal(cuts.length, marked.length);
  cuts.forEach((cut, position) => {
    const element = marked[position];
    assert.match(element.open, new RegExp(`data-segment-paragraph="${cut.index}"`));
    assert.match(element.open, new RegExp(`data-segment-span="${cut.low}-${cut.high}"`));
    // The words under the mark are the material's words at those coordinates - not
    // the paragraph's, and not a search result.
    assert.equal(element.text, material.text.slice(cut.low, cut.high));
    // ...and they sit inside the paragraph element they claim to be in.
    const block = paragraphBlock(markup, cut.index);
    assert.ok(block.includes(element.open), `the mark is inside paragraph ${cut.index}`);
  });
  // A selection that does not begin at a paragraph's start is drawn at its own
  // offset rather than at the paragraph's, which is what makes the printed
  // coordinates checkable against the highlight instead of merely plausible.
  assert.ok(marked.some((element) => /data-segment-span="([0-9]+)-/.exec(element.open)[1] !== '0'));
  // Two claims can cover the same characters - here the selection and the hit it
  // became are the same span - and both are drawn, the hit inside the selection,
  // rather than the second being dropped while the paragraph still counts it.  The
  // outer element's content is read for the inner one because a mark drawn inside
  // another is not a separate element of the markup scan.
  const outer = blocksWith(markup, 'data-mark-kind="selection"');
  assert.equal(outer.length, selection.paragraphCount);
  for (const element of outer) {
    assert.match(element.open, new RegExp(`data-mark-span="${selection.start}-${selection.end}"`));
    assert.equal(element.content.includes('data-mark-kind="hit"'), true,
      'the hit this selection became is drawn, inside it');
    assert.equal(element.content.includes('data-mark-rule=""'), true,
      'the selection itself belongs to no rule yet');
  }
});

test('the token, the scope choices and the reach are printed before the rule is made', () => {
  const markup = draw({ plan: planOf('existing'), draft: draftOf('existing') });
  const plan = planOf('existing');
  // The words already carry a token in this case, so the suggestion is that token
  // rather than a freshly minted name - and the screen says which of the two it did.
  // The token is compared with the row the selection was chosen from, not with a
  // literal, so "the same value is not renamed twice" is the thing being checked.
  assert.equal(plan.token.suggested, TOKEN_OF_WHICH);
  assert.equal(plan.token.effective, TOKEN_OF_WHICH);
  assert.equal(plan.selection.text, WHICH.text);
  assert.equal(attributes(markup, 'data-token-from').join(), 'existing');
  assert.equal(attributes(markup, 'data-token-effective').join(), plan.token.effective);
  assert.equal(attributes(markup, 'data-token-suggested').join(), plan.token.suggested);
  assert.equal(attributes(markup, 'data-token-source').join(), plan.token.source);
  assert.match(markup, /已有代称，沿用它/);
  // The other branch, on the other selection: no row carries these words, so a token
  // is minted from the category's label - and the screen says that instead.
  const minted = planOf('withdrawn');
  assert.equal(minted.token.suggestedFrom, 'minted');
  assert.notEqual(minted.token.suggested, TOKEN_OF_WHICH);
  const mintedMarkup = draw({ plan: minted, draft: draftOf('withdrawn') });
  assert.equal(attributes(mintedMarkup, 'data-token-from').join(), 'minted');
  assert.match(mintedMarkup, /按类别标签铸造了最低未占用的序号/);
  // Every scope is named, and exactly the one in force is marked.
  const options = elementsWith(markup, 'data-scope-option');
  assert.equal(options.length, 4);
  assert.equal(attributes(markup, 'data-scope-option').join(),
    'this-occurrence,from-here-on,every-material,every-unmarked');
  const scopes = ['this-occurrence', 'from-here-on', 'every-material', 'every-unmarked'];
  assert.equal(attributes(markup, 'data-scope-active').join(),
    scopes.map((scope) => (scope === plan.scope ? 'true' : 'false')).join());
  for (const label of ['仅本处', '当前位置及后文', '全部材料', '全案未识别处'])
    assert.match(markup, new RegExp(label));
  assert.equal(attributes(markup, 'data-plan-scope').join(), plan.scope);
  // The reach, counted from the enumeration, next to the engine's own statistic.
  const reach = plan.materials.flatMap((material) => material.hits)
    .reduce((total, hit) => total + (hit.end - hit.start), 0);
  assert.equal(attributes(markup, 'data-reach-characters').join(), String(reach));
  assert.equal(attributes(markup, 'data-reach-characters-engine').join(),
    String(plan.stats.redactedCharacterCount));
  assert.equal(attributes(markup, 'data-reach-hits').join(), String(plan.hitCount));
  assert.equal(Number(attributes(markup, 'data-reach-characters')[0]),
    Number(attributes(markup, 'data-reach-characters-engine')[0]));
});

test('a rule that crosses materials says so, and counts each material separately', () => {
  const plan = planOf('phones');
  const markup = draw({ plan, draft: draftOf('phones') });
  // One phone number, three materials: the impact is not a single number, because
  // the lawyer's question is "what else does this touch".
  assert.equal(plan.affectedMaterialCount, 3);
  assert.ok(plan.hitCount > 3);
  assert.equal(attributes(markup, 'data-plan-cross-material').join(), 'true');
  assert.equal(attributes(markup, 'data-plan-hits').join(), String(plan.hitCount));
  assert.equal(attributes(markup, 'data-plan-cross-material-hits').join(),
    String(plan.crossMaterialHitCount));
  const rows = elementsWith(markup, 'data-plan-material=');
  assert.equal(rows.length, plan.byMaterial.length);
  let counted = 0;
  for (const entry of plan.byMaterial) {
    const row = elementsWith(markup, `data-plan-material="${entry.documentId}"`);
    assert.equal(row.length, 1, entry.documentId);
    assert.match(row[0], new RegExp(`data-plan-material-hits="${entry.hitCount}"`));
    assert.match(row[0], new RegExp(`data-plan-material-characters="${entry.redactedCharacterCount}"`));
    counted += entry.hitCount;
  }
  assert.equal(counted, plan.hitCount, 'the per-material counts are the enumeration');
  // Every hit is listed with its own coordinates, and those coordinates really hold
  // those words in the material the row names.
  for (const material of plan.materials) {
    const listed = elementsWith(markup, `data-hit-document="${material.documentId}"`);
    assert.equal(listed.length, material.hits.length, material.documentId);
    material.hits.forEach((hit, position) => {
      assert.match(listed[position], new RegExp(`data-hit-span="${hit.start}-${hit.end}"`));
      assert.match(listed[position], new RegExp(`data-hit-segments="${hit.segments.length}"`));
      assert.equal(material.text.slice(hit.start, hit.end), hit.text);
    });
  }
  // The existing occurrences the rule swallowed whole are named, not counted as
  // something the lawyer added.
  assert.ok(plan.subsumed.length >= 1);
  assert.equal(attributes(markup, 'data-manual-subsumed').join(), String(plan.subsumed.length));
  assert.equal(elementsWith(markup, 'data-subsumed-row=').length, plan.subsumed.length);
  assert.match(markup, /只盖住一半的不在这个名单上/);
});

test('a selection across a paragraph break is one hit, drawn as the pieces it is', () => {
  const plan = planOf('crossed');
  const material = plan.materials[0];
  const hit = material.hits[0];
  assert.equal(hit.segments.length, 2, 'the engine read this selection as two pieces');
  assert.equal(hit.firstParagraph, 0);
  assert.equal(hit.lastParagraph, 1);
  const markup = draw({ plan, draft: draftOf('crossed') });
  assert.equal(attributes(markup, 'data-hit-segments').join(), '2');
  assert.equal(attributes(markup, 'data-hit-paragraphs').join(), '0-1');
  const marked = blocksWith(markup, 'data-mark-kind="hit"');
  assert.equal(marked.length, 2, 'one hit, two marks');
  const drawn = marked.map((element) => ({
    paragraph: Number(/data-segment-paragraph="(\d+)"/.exec(element.open)[1]),
    span: /data-segment-span="([0-9]+-[0-9]+)"/.exec(element.open)[1],
    text: element.text,
    whole: /data-mark-span="([0-9]+-[0-9]+)"/.exec(element.open)[1],
  }));
  // The engine's segments, not the panel's: both marks are the hit's own pieces, at
  // the hit's own coordinates.
  hit.segments.forEach((segment, position) => {
    assert.equal(drawn[position].paragraph, segment.paragraphIndex);
    assert.equal(drawn[position].span, `${segment.start}-${segment.end}`);
    assert.equal(drawn[position].text, material.text.slice(segment.start, segment.end));
  });
  // And the pieces rejoin to the hit through the newline between them - which is the
  // whole reading of "segments", on screen.
  assert.equal(drawn.map((mark) => mark.text).join('\n'), hit.text);
  // ...and that text is the material's own characters at the selection's coordinates,
  // read from the fixture rather than from the plan: a panel that reconstructed the
  // highlight from its own arithmetic could agree with the engine and still be wrong.
  assert.equal(hit.text, c1.slice(CROSSED.start, CROSSED.end));
  // Both marks carry the hit's whole span, so two marks cannot be read as two hits.
  assert.equal(new Set(drawn.map((mark) => mark.whole)).size, 1);
  assert.equal(drawn[0].whole, `${hit.start}-${hit.end}`);
  // Each piece is inside the paragraph it is named for.
  for (const mark of drawn)
    assert.ok(paragraphBlock(markup, mark.paragraph)
      .includes(`data-segment-span="${mark.span}"`));
});

test('the rules stay listed after a withdrawal, and the draft shows what it redacts', () => {
  const draft = draftOf('withdrawn');
  const markup = draw({ plan: null, draft, state: stateOf('withdrawn') });
  assert.equal(draft.rules.length, 2);
  assert.equal(draft.stats.inForceCount, 1);
  assert.equal(attributes(markup, 'data-manual-rules').join(), '2');
  assert.equal(attributes(markup, 'data-manual-in-force').join(), '1');
  assert.equal(attributes(markup, 'data-manual-revoked').join(), '1');
  // The withdrawn rule is still listed, struck through, and names the record that
  // withdrew it - a withdrawal is a new record, not an erasure.
  const [first, second] = [...draft.rules].sort((left, right) => left.seq - right.seq);
  const rows = blocksWith(markup, 'data-manual-rule=');
  assert.equal(rows.length, 2);
  assert.match(rows[0].open, new RegExp(`data-manual-rule="${first.ruleId}"`));
  assert.match(rows[0].open, /data-rule-in-force="false"/);
  assert.match(rows[0].open, new RegExp(`data-rule-revoked-by="${first.revokedBy}"`));
  assert.equal(markup.includes(`data-rule-withdrawn="${first.ruleId}"`), true);
  assert.match(rows[0].text, /已撤销/);
  assert.match(rows[1].open, /data-rule-in-force="true"/);
  assert.match(rows[1].open, /data-rule-revoked-by=""/);
  assert.equal(rows[1].text.includes('已撤销'), false);
  // Only the rule in force can be withdrawn, and only once.
  assert.equal(attributes(markup, 'data-revoke-rule').join(), second.ruleId);
  // The rule list carries coordinates and a digest, and no words: the selected
  // values are named by a salted digest, so this block is safe to keep beside the
  // screen.  Read against the draft, which does carry the hits' words.
  const rules = rulesSection(markup);
  for (const word of ['13800138000', '原告李四', '张三']) assert.equal(rules.includes(word), false, word);
  for (const rule of draft.rules)
    assert.equal(rules.includes(rule.valueDigest), true, rule.ruleId);
  assert.equal(draft.hits.some((hit) => hit.text === '原告李四'), true);
  // The draft is drawn piece by piece, and the pieces are the document's own: the
  // plain stretches joined with the tokens give back exactly the draft text.
  for (const document of draft.documents) {
    assert.equal(draftTextOf(markup, document.documentId), document.text);
    assert.equal(attributes(markup, `data-draft-length`).length, draft.documents.length);
  }
  const pieces = blocksWith(markup, 'data-piece-kind="token"');
  assert.equal(pieces.length, draft.stats.tokenCount);
  assert.equal(pieces.length, draft.stats.hitCount, 'one token per hit, one hit per token');
  // Every token piece names the rule that produced it and carries that rule's token.
  const tokenOf = Object.fromEntries(draft.rules.map((rule) => [rule.ruleId, rule.token]));
  for (const piece of pieces) {
    const ruleId = /data-piece-rule="([^"]+)"/.exec(piece.open)[1];
    assert.equal(piece.text, tokenOf[ruleId]);
  }
  // The demonstration this board exists for: the first rule was withdrawn, so its
  // words are back - and the second rule's words, covered all along, are still gone.
  // Nothing was "un-replaced"; the draft was rebuilt from the source and the rules
  // in force.
  const m1Draft = draftTextOf(markup, 'm1');
  assert.equal(m1Draft.includes('张三'), true, 'the withdrawn rule\'s words are back');
  assert.equal(m1Draft.includes('原告李四'), false, 'the rule still in force still redacts');
  assert.equal(draft.stats.hitCount, 1);
  // The session is one string, and the panel keeps no state of its own: handing it
  // the same two documents twice produces the same screen, which is what makes
  // switching steps and coming back a non-event.
  const state = stateOf('withdrawn');
  assert.equal(Number(attributes(markup, 'data-manual-state')[0]), state.length);
  assert.equal(draw({ plan: null, draft, state }), markup);
});

test('a plan or a draft the panel cannot vouch for is refused by name, never half-drawn', () => {
  const draft = draftOf('phones');
  // A draft whose token pieces no longer correspond to its hits: the words a rule
  // claims are gone are still there, which is the headline failure of this board.
  const broken = structuredClone(draft);
  broken.documents[0].pieces = broken.documents[0].pieces
    .filter((piece) => piece.ruleId === null);
  broken.documents[0].text = broken.documents[0].pieces.map((piece) => piece.text).join('');
  assert.equal(sensitiveManualDraftSchema.safeParse(broken).success, false);
  const refused = draw({ plan: planOf('phones'), draft: broken });
  assert.match(refused, /data-manual-panel="refused"/);
  assert.match(refused, /data-manual-refusal="SENSITIVE_MANUAL_INPUT_INVALID"/);
  assert.equal(elementsWith(refused, 'data-manual-rule=').length, 0);
  assert.equal(elementsWith(refused, 'data-draft-document=').length, 0);
  assert.equal(refused.includes('13800138000'), false, 'a refusal does not quote what it refused');
  for (const input of [null, undefined, {}, 'nonsense', []])
    assert.match(draw({ draft: input }), /data-manual-panel="refused"/, JSON.stringify(input));
  // A plan that cannot be vouched for is refused in its own block, by name, while the
  // rules the panel *can* read are still shown - what the selection would do is
  // unknown, but what has already been decided is not.
  const badPlan = structuredClone(planOf('phones'));
  badPlan.selection.length = badPlan.selection.length + 1;
  assert.equal(sensitiveManualPlanSchema.safeParse(badPlan).success, false);
  const partial = draw({ plan: badPlan, draft });
  assert.match(partial, /data-manual-plan="refused"/);
  assert.match(partial, /data-manual-plan-refusal="SENSITIVE_MANUAL_INPUT_INVALID"/);
  assert.equal(attributes(partial, 'data-manual-rules').join(), String(draft.rules.length));
  assert.equal(elementsWith(partial, 'data-mark-kind="selection"').length, 0);
  // A falsified hit - words that are not the material's at those coordinates - is
  // caught too: the panel renders the map from the material's own text, and a plan
  // whose hit disagrees with it is a plan the reader would have believed.
  const badHit = structuredClone(planOf('phones'));
  badHit.materials[0].hits[0].text = '13800138001';
  assert.equal(sensitiveManualPlanSchema.safeParse(badHit).success, false);
  // With no selection yet there is simply nothing to propose, and that is not a
  // refusal: the rules and the draft are shown with a line saying what to do.
  const empty = draw({ plan: null, draft });
  assert.match(empty, /data-manual-plan="none"/);
  assert.match(empty, /框选一段文字/);
  assert.equal(attributes(empty, 'data-manual-rules').join(), String(draft.rules.length));
});

test('the manual rule list distinguishes kept originals from a withdrawn rule', () => {
  const draft = structuredClone(draftOf('withdrawn'));
  const active = engine([{ id: 'active', case: 'm1', steps: [
    { op: 'add', request: request('m1', ZHANG, 'name', ALL) }, { op: 'draft' },
  ] }]).active.results.find(step => step.op === 'draft').draft;
  draft.keptHits = active.hits;
  const markup = draw({ plan: null, draft });
  assert.match(markup, /保留原文 1、已撤销 0/);
  assert.ok(markup.includes(`data-rule-kept="${draft.rules[0].ruleId}"`));
});

test('the screen explains review and scope choices', async () => {
  const draft = draftOf('phones');
  const markup = draw({ plan: planOf('phones'), draft, onRevoke: undefined });
  // All scopes are named in the legend whether or not a plan is on screen, so
  // the vocabulary is on the screen and not only in the plan's own block.
  assert.equal(elementsWith(markup, 'data-legend-scope=').length, 4);
  // The two facts a reader must not have to infer from a missing button.
  assert.match(markup, /撤销是追加一条记录/);
  assert.match(markup, /在原文与脱敏件对照中点选/);
  // The draft's own account of itself, rather than the panel's arithmetic.
  assert.equal(attributes(markup, 'data-manual-hits').join(), String(draft.stats.hitCount));
  assert.equal(attributes(markup, 'data-manual-tokens').join(), String(draft.stats.tokenCount));
  assert.equal(attributes(markup, 'data-manual-draft-length').join(), String(draft.stats.draftLength));
  assert.equal(attributes(markup, 'data-manual-source-length').join(), String(draft.stats.sourceLength));
  assert.equal(elementsWith(markup, 'data-draft-document=').length, draft.documents.length);
  // The undecided rows are reported when there are any, and not invented when there
  // are none - the count is the engine's, and the sentence says whose question it is.
  const unplaced = elementsWith(markup, 'data-manual-unplaced=');
  assert.equal(unplaced.length, draft.stats.unplacedRowCount > 0 ? 1 : 0);
  if (unplaced.length)
    assert.match(unplaced[0], new RegExp(`data-manual-unplaced="${draft.stats.unplacedRowCount}"`));
  // The panel holds no state: what it shows is what it was handed, recomputed from
  // the source by the engine rather than carried over from a previous screen.  That
  // is why switching steps and coming back cannot lose a rule.
  const source = await readFile(join(root, SOURCE), 'utf8');
  assert.equal(/useState\s*\(/.test(source), false);
  assert.equal(/import\s*\{[^}]*useState/.test(source), false);
  assert.equal(/useReducer\s*\(/.test(source), false);
  assert.equal(draw({ plan: planOf('phones'), draft }), markup);
});
