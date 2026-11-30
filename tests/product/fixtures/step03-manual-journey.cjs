const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');

const source = '[data-review-paper=source]';
const draft = '[data-review-paper=draft]';
const firstDoc = '材料甲.txt', nextDoc = '材料乙.txt';
const phone = '13800138000', edited = '【联系电话77】', custom = '【人名88】';
const word = '[data-review-manual-word]', token = '[data-review-manual-token]';
const toggle = '[data-review-manual-toggle]', add = '[data-review-manual-add]';
const queue = '[data-review-manual-queue]', summary = '[data-review-manual-result]';
// The second selection is an organization's short name, which requires a lawyer's choice.
const typed = { 曾细斌: 'name', 袁剑湘: 'name', 云桥合成法律事务所: 'organization', '99000020000101000X': 'id_card' };
const selected = { 向鸣: 'name', 夏衡: 'organization' };
const expectedCategories = { ...typed, ...selected };
const typedWords = Object.keys(typed), selectedWords = Object.keys(selected), batchWords = Object.keys(expectedCategories);
const tokenLabels = { name: '姓名', organization: '企业', id_card: '身份证' };
const itemCategory = value => '[data-review-manual-item-category="' + value + '"]';
const node = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
const text = selector => node(selector) + '?.textContent';

async function captureSyntheticView(io, selector, filename) {
  if (!process.env.STEP04_EVIDENCE_DIR) return;
  await io.js(node(selector) + ".scrollIntoView({block:'start',behavior:'instant'})");
  await io.js("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))");
  const capture = await io.window.webContents.capturePage();
  assert.ok(!capture.isEmpty());
  await writeFile(join(process.env.STEP04_EVIDENCE_DIR, filename), capture.toPNG());
}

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

async function selectCategory({ js }, selector, value) {
  await js('(' + (function (selector, categoryId) {
    const menu = document.querySelector(selector);
    if (!menu || menu.disabled) throw Error('MANUAL_CATEGORY_UNAVAILABLE');
    menu.value = categoryId;
    menu.dispatchEvent(new Event('change', { bubbles: true }));
  }).toString() + ')(' + JSON.stringify(selector) + ',' + JSON.stringify(value) + ')');
  assert.equal(await js(node(selector) + '.value'), value);
}

async function dragWord({ window, js, wait, mark }, value) {
  mark('wait for manual selection');
  await wait(node(toggle) + '?.disabled === false');
  mark('locate manual glyphs');
  const points = await js('(' + (async function (side, phrase) {
    const pane = document.querySelector(side);
    const frame = () => new Promise(done => requestAnimationFrame(done));
    pane.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    await frame();
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
    for (let fragment; (fragment = walker.nextNode());) {
      const offset = fragment.textContent.indexOf(phrase);
      if (offset < 0) continue;
      const chars = Array.from(phrase);
      const glyph = (start, end) => {
        const range = document.createRange();
        range.setStart(fragment, start);
        range.setEnd(fragment, end);
        return range.getBoundingClientRect();
      };
      const first = () => glyph(offset, offset + chars[0].length);
      const end = offset + phrase.length;
      const last = () => glyph(end - chars.at(-1).length, end);
      const bounds = pane.getBoundingClientRect();
      if (first().top < bounds.top || last().bottom > bounds.bottom) {
        pane.scrollTop += (first().top + last().bottom - bounds.top - bounds.bottom) / 2;
      }
      await frame();
      // First and last glyphs can sit at opposite ends of different lines.
      const a = first(), b = last();
      const points = [[a.left + 1, a.top + a.height / 2], [a.right - 1, a.top + a.height / 2],
        [b.right - 1, b.top + b.height / 2]];
      return points.every(([x, y]) => pane.contains(document.elementFromPoint(x, y))) ? points : null;
    }
  }).toString() + ')(' + JSON.stringify(source) + ',' + JSON.stringify(value) + ')');
  if (!points) throw Error('MANUAL_DRAG_TARGET_UNREACHABLE');
  const [start, middle, finish] = points;
  mark('drag manual glyphs');
  const input = window.webContents.debugger;
  input.attach('1.3');
  try {
    const mouse = (type, [x, y], buttons, button = 'left') => input.sendCommand('Input.dispatchMouseEvent',
      { type, x, y, buttons, button, clickCount: 1 });
    await mouse('mouseMoved', start, 0, 'none');
    await mouse('mousePressed', start, 1);
    await mouse('mouseMoved', middle, 1);
    await mouse('mouseMoved', finish, 1);
    await mouse('mouseReleased', finish, 0);
  } finally { input.detach(); }
  mark('check manual selection');
  const expected = JSON.stringify(value);
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await js(node(word) + '?.value === ' + expected)) return;
    await new Promise(done => setTimeout(done, 25));
  }
  if (!await js('document.getSelection()?.toString() === ' + expected)) throw Error('MANUAL_DRAG_SELECTION_MISMATCH');
  throw Error('MANUAL_DRAG_FORM_UNAVAILABLE');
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

async function readBatchAliases({ js }, words) {
  const readMarks = side => js('Array.from(document.querySelectorAll(' +
    JSON.stringify(side + ' button[data-state=manual]') + '), el => el.textContent)');
  const before = await readMarks(source), after = await readMarks(draft);
  assert.equal(before.length, after.length);
  const draftText = await js(text(draft));
  const aliases = words.map(word => {
    const index = before.indexOf(word);
    assert.ok(index >= 0 && index === before.lastIndexOf(word), 'MISSING_OR_DUPLICATE_MANUAL_MARK');
    assert.ok(!draftText.includes(word), 'MANUAL_ORIGINAL_IN_DRAFT');
    const alias = after[index];
    assert.match(alias, new RegExp('^【' + tokenLabels[expectedCategories[word]] + '\\d+】$', 'u'));
    return alias;
  });
  assert.equal(new Set(aliases).size, words.length);
  return aliases;
}

async function exerciseBatches(io) {
  const { js, click, wait, mark } = io;
  await pickDocument(io, firstDoc);
  mark('type several manual words');
  await click(toggle);
  // The two middle terms have no usable anchor. The last valid word must still be saved.
  const absent = '此词未出现', overlap = '细斌', removed = '移除测试项';
  await typeValue(io, word, [typedWords[0], absent, overlap, ...typedWords.slice(1), removed, typedWords[0]].join('、'));
  assert.equal(await js(node(token) + '?.disabled !== false'), true);
  await click('[data-review-manual-remove="' + removed + '"]');
  assert.ok((await js(text(add))).includes('共 6 项'));
  const catalog = await js("window.caseActions.request({protocolVersion:1,requestId:crypto.randomUUID(),action:'policy.catalog'})");
  assert.ok(catalog.ok);
  const categoryIds = catalog.result.categories.map(item => item.id).sort();
  for (const [value, category] of Object.entries(typed)) {
    const menu = node(itemCategory(value));
    assert.equal(await js(menu + '.value'), category);
    assert.deepEqual(await js('Array.from(' + menu + '.options, option => option.value).sort()'), categoryIds);
  }
  // Uniform edits are explicit. Changing one row afterwards preserves every other row.
  await selectCategory(io, '[data-review-manual-category]', 'address');
  await click('[data-review-manual-apply-category]');
  for (const value of [...typedWords, absent, overlap]) {
    assert.equal(await js(node(itemCategory(value)) + '.value'), 'address');
  }
  for (const [value, category] of Object.entries(typed)) await selectCategory(io, itemCategory(value), category);
  await selectCategory(io, '[data-review-manual-category]', 'name');
  assert.equal(await js(node(itemCategory(absent)) + '.value'), 'address');
  // Keep the three expected category labels together in the scrollable list for the evidence image.
  if (process.env.STEP04_EVIDENCE_DIR) {
    await js(node(itemCategory(typedWords.at(-1))) + ".scrollIntoView({block:'nearest',behavior:'instant'})");
  }
  await captureSyntheticView(io, '.review-manual-form', '步骤03-混合待添加清单.png');
  await js('(' + (function (side, names) {
    const counts = new Set();
    const observer = new MutationObserver(() => {
      const marks = Array.from(document.querySelectorAll(side + ' button[data-state=manual]'), el => el.textContent);
      counts.add(names.filter(term => marks.includes(term)).length);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    window.finishBatchObservation = () => { observer.disconnect(); return [...counts].filter(Boolean); };
  }).toString() + ')(' + JSON.stringify(source) + ',' + JSON.stringify(typedWords) + ')');
  await click(add);
  await wait(text(summary) + "?.startsWith('已批量添加')");
  const partial = await js(text(summary));
  assert.match(partial, /^已批量添加 4 项，共命中 8 处/u);
  assert.deepEqual(await js('window.finishBatchObservation()'), [typedWords.length],
    'The comparison must show every new highlight in a single update');
  assert.match(partial, /此词未出现[^；\n]*全文未命中/u);
  assert.match(partial, /细斌[^；\n]*(?:冲突|重叠|规则|已有)/u);
  assert.ok(!partial.includes(removed));
  const typedAliases = await readBatchAliases(io, typedWords);
  for (const skipped of [absent, overlap]) {
    const chip = '[data-review-manual-remove="' + skipped + '"]';
    if (await js('!!' + node(chip))) await click(chip);
  }

  mark('queue successive manual selections');
  for (const [index, name] of selectedWords.entries()) {
    if (index === 1) {
      await pickDocument(io, nextDoc);
      assert.ok(await js('!!' + node('[data-review-manual-remove="' + selectedWords[0] + '"]')));
    }
    await dragWord(io, name);
    await click(queue);
    await wait(node(word) + "?.value === ''");
    await wait('!!' + node('[data-review-manual-remove="' + name + '"]'));
  }
  assert.ok((await js(text(add))).includes('共 2 项'));
  await selectCategory(io, itemCategory(selectedWords[0]), 'name');
  await selectCategory(io, itemCategory(selectedWords[1]), 'organization');
  await click(add);
  await wait(text(draft) + " && !" + text(draft) + ".includes('夏衡')");
  assert.ok((await js(text(summary))).includes('已批量添加 2 项，共命中 4 处'));
  const aliases = await readBatchAliases(io, batchWords);
  assert.deepEqual(aliases.slice(0, typedWords.length), typedAliases);

  mark('refresh and compare manual aliases');
  await click('[data-review-actions-load]');
  await wait(node('[data-review-actions-load]') + '?.disabled === false');
  for (const label of [firstDoc, nextDoc]) {
    await pickDocument(io, label);
    assert.deepEqual(await readBatchAliases(io, batchWords), aliases);
  }
  return aliases;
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
  await dragWord(io, '梁汉');
  assert.equal(await js(node('[data-review-manual-category]') + '.value'), 'name');
  mark('apply selected manual rule');
  await click(add);
  await wait(text(draft) + " && !" + text(draft) + ".includes('梁汉')");
  mark('verify selected rule across materials');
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
  const batchAliases = await exerciseBatches(io);
  assert.equal(new Set([alias, custom, ...batchAliases]).size, 8);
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
  await captureSyntheticView(io, '[data-review-comparison]', '步骤03-双栏实窗.png');
  return { alias, batchAliases };
}

async function verifyRestored(io, { alias, batchAliases }) {
  io.mark('restored names');
  await checkNames(io, alias);
  for (const label of [firstDoc, nextDoc]) {
    await pickDocument(io, label);
    assert.deepEqual(await readBatchAliases(io, batchWords), batchAliases);
  }
  const state = await io.ask('caseActions', 'manual.state');
  for (const [index, value] of batchWords.entries()) {
    const hits = state.hits.filter(hit => hit.text === value);
    assert.equal(hits.length, 2);
    assert.equal(new Set(hits.map(hit => hit.ruleId)).size, 1);
    const rule = state.rules.find(rule => rule.ruleId === hits[0].ruleId);
    assert.ok(rule?.inForce);
    assert.equal(rule.categoryId, expectedCategories[value]);
    assert.equal(rule.token, batchAliases[index]);
  }
  await pickDocument(io, firstDoc);
  assert.equal(await io.js(text(draft + ' button[data-state=edit]')), edited);
}

module.exports = { exercise, verifyRestored, batchWords };
