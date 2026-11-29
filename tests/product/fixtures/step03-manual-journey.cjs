const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const source = '[data-review-paper=source]';
const draft = '[data-review-paper=draft]';
const firstDoc = '材料甲.txt', nextDoc = '材料乙.txt';
const phone = '13800138000', edited = '【联系电话77】', custom = '【人名88】';
const word = '[data-review-manual-word]', token = '[data-review-manual-token]';
const toggle = '[data-review-manual-toggle]', add = '[data-review-manual-add]';
const node = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const text = selector => node(selector) + '?.textContent';

async function pickDocument({ js, wait }, label) {
  const button = "[...document.querySelectorAll('.comparison-documents button')].find(b => b.textContent.trim() === " +
    JSON.stringify(label) + ')';
  await wait(button + '?.disabled === false');
  await js(button + '.click()');
  await wait(button + "?.getAttribute('aria-pressed') === 'true'");
  await wait(text(source) + '?.includes(' + JSON.stringify(label === firstDoc ? phone : '13900139000') + ')');
}

async function typeValue({ js, wait }, selector, value) {
  await wait(node(selector) + '?.disabled === false');
  await js("(()=>{const el=" + node(selector) + ";Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')" +
    '.set.call(el,' + JSON.stringify(value) + ");el.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await wait(node(selector) + '?.value === ' + JSON.stringify(value));
}

async function dragWord({ window, js }, value) {
  // Locate the edges of the actual glyphs. Only real Chromium pointer events
  // change the selection, which also exercises the product's mouse-up handler.
  const point = await js('(' + function (side, phrase) {
    const pane = document.querySelector(side);
    pane.scrollIntoView({ block: 'center' });
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    for (let fragment; (fragment = walker.nextNode());) {
      const offset = fragment.textContent.indexOf(phrase);
      if (offset < 0) continue;
      const range = document.createRange();
      range.setStart(fragment, offset);
      range.setEnd(fragment, offset + phrase.length);
      const rect = range.getBoundingClientRect();
      return [rect.left + 1, rect.right - 1, rect.top + rect.height / 2];
    }
  }.toString() + ')(' + JSON.stringify(source) + ',' + JSON.stringify(value) + ')');
  assert.ok(point);
  const [left, right, y] = point;
  const input = window.webContents.debugger;
  input.attach('1.3');
  try {
    const mouse = (type, x, buttons) => input.sendCommand('Input.dispatchMouseEvent',
      { type, x, y, buttons, button: 'left', clickCount: 1 });
    await mouse('mousePressed', left, 1);
    await mouse('mouseMoved', (left + right) / 2, 1);
    await mouse('mouseMoved', right, 1);
    await mouse('mouseReleased', right, 0);
  } finally { input.detach(); }
}


async function checkNames(io, alias) {
  for (const label of [firstDoc, nextDoc]) {
    await pickDocument(io, label);
    const normalized = text(draft) + "?.replace(/\\s+/gu,'')";
    await io.wait(normalized + '?.includes(' + JSON.stringify(alias) + ')');
    await io.wait(normalized + '?.includes(' + JSON.stringify(custom) + ')');
    assert.equal(await io.js(normalized + ".includes('梁汉') || " + normalized + ".includes('卢愿光')"), false);
    const original = await io.js(text(source));
    assert.ok(original.includes('梁汉') && original.replace(/\s+/gu, '').includes('卢愿光'));
  }
}

async function typeSecondName(io) {
  await io.click(toggle);
  await typeValue(io, word, '卢愿光');
  await typeValue(io, token, custom);
  await io.click(add);
}

async function exercise(io) {
  const { js, click, wait, mark, ask } = io;
  mark('pending alias');
  await pickDocument(io, firstDoc);
  const target = "[...document.querySelectorAll('" + source + " button')].find(b => b.textContent === '" + phone + "')";
  await wait(target + "?.dataset.state === 'undecided'");
  await js(target + '.click()');
  const chosen = draft + ' button[aria-pressed=true]';
  const suggestion = await js(text(chosen));
  assert.match(suggestion, /^【.+\d+】$/u);
  const title = await js(node(chosen) + '.title');
  assert.ok(title.includes(phone) && title.includes('待确认'));
  await click(chosen);
  assert.equal(await js(target + ".getAttribute('aria-pressed')"), 'true');
  assert.equal(await js(node('[data-review-confirmation] button') + '.disabled'), true);
  const { decision, listing } = await ask('caseActions', 'review.snapshot');
  const phoneRow = listing.rows.find(row => row.text === phone);
  assert.ok(phoneRow);
  assert.equal(decision.entries.find(entry => entry.rowId === phoneRow.rowId).state, 'undecided');
  assert.equal(decision.stats.readyToPublish, false);
  mark('keep and replace');
  await click('.comparison-decisions button:nth-child(2)');
  await wait(text(draft + ' button[data-state=keep]') + ' === ' + JSON.stringify(phone));
  await click('.comparison-decisions button:nth-child(1)');
  await wait(text(draft + ' button[data-state=confirm]') + ' === ' + JSON.stringify(suggestion));
  await click('.comparison-alias summary');
  await typeValue(io, '.comparison-alias input', edited);
  await click('.comparison-alias button');
  await wait(text(draft + ' button[data-state=edit]') + ' === ' + JSON.stringify(edited));
  mark('drag name');
  await dragWord(io, '梁汉');
  await wait(node(word) + "?.value === '梁汉'");
  assert.equal(await js(node('[data-review-manual-category]') + '.value'), 'name');
  await click(add);
  await wait(text(draft) + " && !" + text(draft) + ".includes('梁汉')");
  const firstRule = await ask('caseActions', 'manual.state');
  assert.equal(firstRule.stats.hitCount, 2);
  const alias = firstRule.rules.find(rule => rule.inForce).token;
  assert.match(alias, /^【.+\d+】$/u);
  assert.notEqual(alias, custom);
  await pickDocument(io, nextDoc);
  assert.ok((await js(text(draft))).includes(alias));
  mark('keep and restore manual rule');
  const manualMark = "[...document.querySelectorAll('" + draft + " button')].find(b => b.textContent === ";
  await js(manualMark + JSON.stringify(alias) + ').click()');
  await click('[data-review-manual-keep]');
  await wait(text(draft + ' button[data-state=keep]') + " === '梁汉'");
  await pickDocument(io, firstDoc);
  await wait(text(draft + ' button[data-state=keep]') + " === '梁汉'");
  await js(manualMark + "'梁汉').click()");
  await click('[data-review-manual-restore]');
  await wait(text(draft + ' button[data-state=manual]') + ' === ' + JSON.stringify(alias));
  await pickDocument(io, nextDoc);
  mark('type name');
  await typeSecondName(io);
  await checkNames(io, alias);
  mark('revoke manual rule');
  await js(manualMark + JSON.stringify(custom) + ').click()');
  await click('[data-review-manual-revoke]');
  for (const label of [firstDoc, nextDoc]) {
    await pickDocument(io, label);
    await wait(text(draft) + "?.replace(/\\s+/gu,'').includes('卢愿光')");
    assert.ok(!(await js(text(draft))).includes(custom));
  }
  await typeSecondName(io);
  await checkNames(io, alias);
  if (process.env.STEP04_EVIDENCE_DIR) {
    // This scenario creates only the two synthetic TXT inputs in its parent test.
    await js(node('[data-review-comparison]') + ".scrollIntoView({block:'start'})");
    await js("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))");
    const capture = await io.window.webContents.capturePage();
    assert.ok(!capture.isEmpty());
    await writeFile(join(process.env.STEP04_EVIDENCE_DIR, '步骤03-双栏实窗.png'), capture.toPNG());
  }
  return alias;
}

async function verifyRestored(io, alias) {
  io.mark('restored names');
  await checkNames(io, alias);
  await pickDocument(io, firstDoc);
  assert.equal(await io.js(text(draft + ' button[data-state=edit]')), edited);
}

module.exports = { exercise, verifyRestored };
