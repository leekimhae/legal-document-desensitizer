import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { readFile } from 'node:fs/promises';
const subject = await import('../../tools/portable/journey/ui-controls.mjs').catch((error) => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; return {};
});

function renderer(element) {
  class Element { constructor() { this.disabled = false; this.tagName = 'BUTTON'; this.textContent = '发布当前计划'; this.events = []; }
    click() { this.events.push('click'); } dispatchEvent(e) { this.events.push(e.type); } }
  class Input extends Element { set value(value) { this.actualValue = value; } get value() { return this.actualValue; } }
  class Select extends Input { set value(value) { this.actualValue = value; } get value() { return this.actualValue; } }
  const item = element === 'input' ? new Input() : element === 'select' ? new Select() : new Element();
  if (element !== 'button') item.tagName = element.toUpperCase();
  const context = { document: { querySelector: () => item, querySelectorAll: () => [item] },
    location: { hash: '#publish' }, HTMLElement: Element, HTMLButtonElement: Element,
    HTMLInputElement: Input, HTMLSelectElement: Select, Event: class { constructor(type) { this.type = type; } } };
  return { item, evaluate: async (script) => runInNewContext(script, context) };
}

test('critical controls perform real click and React-compatible input/change with DOM receipts', async () => {
  assert.equal(typeof subject.controlScript, 'function');
  const click = renderer('button');
  const clicked = await click.evaluate(subject.controlScript({ kind: 'click', selector: '[data-release-tab="publish"] button', label: '发布当前计划' }));
  assert.deepEqual(click.item.events, ['click']); assert.equal(clicked.before.found, true);
  assert.equal(clicked.before.enabled, true); assert.equal(clicked.before.hash, '#publish');
  const input = renderer('input');
  await input.evaluate(subject.controlScript({ kind: 'input', selector: 'input', value: 'synthetic-reviewer' }));
  assert.equal(input.item.value, 'synthetic-reviewer'); assert.deepEqual(input.item.events, ['input', 'change']);
  const select = renderer('select');
  await select.evaluate(subject.controlScript({ kind: 'change', selector: 'select', value: 'versions/real/documents/real.md' }));
  assert.equal(select.item.value, 'versions/real/documents/real.md'); assert.deepEqual(select.item.events, ['change']);
});

test('disabled or absent controls cannot produce a success receipt', async () => {
  assert.equal(typeof subject.controlScript, 'function');
  const fake = renderer('button'); fake.item.disabled = true;
  assert.equal(await fake.evaluate(subject.controlScript({ kind: 'click', selector: 'button', label: '发布当前计划' })), false);
  assert.deepEqual(fake.item.events, []);
});

test('UI wait gives success priority, retains named real refusal, and respects true timeout', async () => {
  assert.equal(typeof subject.waitForDeliveredUi, 'function');
  let tick = 0;
  const options = { now: () => tick, wait: async () => { tick += 100; }, budgetMs: 200, stage: 'publish' };
  const refused = async (script) => script === 'ready' ? false : '明确拒绝（ISOLATION_REQUIRED）：实际原因';
  await assert.rejects(subject.waitForDeliveredUi('ready', { ...options, evaluate: refused }), (error) =>
    error.code === 'ISOLATION_REQUIRED' && error.uiMessage.includes('实际原因'));
  assert.equal(await subject.waitForDeliveredUi('ready', { ...options, evaluate: async (script) => script === 'ready' ? true : 'stale error' }), true);
  await assert.rejects(subject.waitForDeliveredUi('ready', { ...options, evaluate: async () => false }), /UI timeout publish/u);
  assert.equal(tick, 200);
});

test('revocation wait reads shared status outside the access tab and rejects unrelated text', async () => {
  const source = await readFile('tools/portable/journey/release-ui-main.mjs', 'utf8');
  const block = source.slice(source.indexOf("await click('revoke-access'"), source.indexOf('const revokedDom'));
  const literal = block.match(/await until\((.+)\);/u)?.[1];
  assert.ok(literal, 'the delivered revocation journey must wait for its UI result');
  const expression = runInNewContext(literal);
  for (const fixture of [
    { status: '授权已撤销。', ready: true },
    { status: '已读取这一版的授权材料。', ready: false },
    { status: null, ready: false },
  ]) {
    let tick = 0;
    const document = {
      querySelector(selector) {
        if (selector === '[data-release-tab="access"]') return { textContent: '授权读取当前版本' };
        if (selector === '[data-release-panel] [role="status"]')
          return fixture.status === null ? null : { textContent: fixture.status };
        throw new Error(`unexpected UI selector ${selector}`);
      },
      querySelectorAll: () => [],
    };
    const result = subject.waitForDeliveredUi(expression, {
      evaluate: async (script) => runInNewContext(script, { document }),
      stage: 'revoke-access', budgetMs: 200,
      now: () => tick, wait: async () => { tick += 100; },
    });
    if (fixture.ready) {
      assert.equal(await result, true);
      assert.equal(tick, 0, 'a completed revocation must not consume the timeout');
    } else {
      await assert.rejects(result, /UI timeout revoke-access/u);
      assert.equal(tick, 200);
    }
  }
});

test('revocation evidence includes shared status while proving the read control is absent', async () => {
  const source = await readFile('tools/portable/journey/release-ui-main.mjs', 'utf8');
  const body = source.slice(source.indexOf('async function snapshot('), source.indexOf('async function ask('));
  const call = source.match(/const revokedDom = await (snapshot\('revoked', [^\n]+?\));/u)?.[1];
  assert.ok(call);
  const access = { textContent: '授权读取当前版本', querySelector: () => null, querySelectorAll: () => [] };
  const panel = { ...access, textContent: '授权已撤销。 授权读取当前版本' };
  const document = { querySelector: (selector) => selector === '[data-release-panel]' ? panel : access };
  const transcript = { dom: {} };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const revoked = await new AsyncFunction('transcript', 'evaluate', 'flush', `${body};return await ${call};`)(
    transcript, async (script) => runInNewContext(script, { document, location: { hash: '#publish' } }), async () => {});
  assert.ok(revoked.visibleText.includes('授权已撤销。'), 'the evidence must include the visible shared status');
  assert.equal(revoked.readControlPresent, false);
});

test('final publication snapshot records actual workspace card fields rather than expected strings', async () => {
  const source = await readFile('tools/portable/journey/release-ui-main.mjs', 'utf8');
  const body = source.slice(source.indexOf('async function snapshot('), source.indexOf('async function ask('));
  const call = source.match(/await showPublication\(\);\s*await (snapshot\('workspacePublication', '\.workspace-panel'\));/u)?.[1];
  assert.ok(call, 'both journey sessions must capture the actual workspace card after the final publication status');
  const badgeText = '  来自 DOM 的工作区标记  ', publicationHintText = ' 发布状态：来自 DOM 的提示 ',
    workspaceIdText = '工作区编号：dom-case-id', visibleText = `真实卡片 ${badgeText}${publicationHintText}${workspaceIdText}`;
  const panel = {
    textContent: visibleText,
    querySelector(selector) {
      if (selector === '.task-badge') return { textContent: badgeText };
      if (selector === '.workspace-summary > small') return { textContent: workspaceIdText };
      if (selector === '.release-read-result') return null;
      throw new Error(`unexpected workspace field selector ${selector}`);
    },
    querySelectorAll(selector) {
      if (selector === '.workspace-summary > span') return [{ textContent: '内部区：6 个固定分区' }, { textContent: publicationHintText }];
      if (selector === 'button') return [];
      throw new Error(`unexpected workspace list selector ${selector}`);
    },
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  for (const element of [panel, null]) {
    const transcript = { dom: {} }, document = { querySelector: (selector) => {
      assert.equal(selector, '.workspace-panel'); return element;
    } };
    const dom = await new AsyncFunction('transcript', 'evaluate', 'flush', `${body};return await ${call};`)(
      transcript, async (script) => runInNewContext(script, { document, location: { hash: '#publish' } }), async () => {});
    assert.equal(dom.panelPresent, element !== null); assert.equal(dom.hash, '#publish');
    assert.equal(dom.visibleText, element ? visibleText : '');
    assert.equal(dom.badgeText, element ? badgeText : null);
    assert.equal(dom.publicationHintText, element ? publicationHintText : null);
    assert.equal(dom.workspaceIdText, element ? workspaceIdText : null);
    assert.equal(transcript.dom.workspacePublication, dom);
  }
});

test('repeated status controls wait for this click rather than reuse an earlier successful reply', async () => {
  const source = await readFile('tools/portable/journey/release-ui-main.mjs', 'utf8');
  const body = source.slice(source.indexOf('async function response('), source.indexOf('async function snapshot('));
  assert.ok(body.includes('s.origin.seq === sequence'));
  const transcript = { controls: [{ id: 'read-status', seq: 1 }, { id: 'read-status', seq: 2 }],
    steps: [{ origin: { id: 'read-status', seq: 1 }, action: 'release.status', response: { ok: true, result: 'old' } }] };
  const actual = { origin: { id: 'read-status', seq: 2 }, action: 'release.status', response: { ok: true, result: 'this-click' } };
  const waitForDeliveredUi = async (expression, options) => {
    assert.equal(await options.evaluate(expression), undefined);
    transcript.steps.push(actual); return options.evaluate(expression);
  };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const reply = await new AsyncFunction('assert', 'transcript', 'waitForDeliveredUi', 'evaluate', 'flush',
    `${body};return response('read-status','release.status');`)(assert, transcript, waitForDeliveredUi,
    () => { throw new Error('unexpected renderer evaluation'); }, async () => {});
  assert.equal(reply, actual.response);
});

test('native confirmation shim approves only the actual publication prompt and records its answer', async () => {
  const source = await readFile('tools/portable/journey/release-ui-main.mjs', 'utf8');
  const body = source.slice(source.indexOf('function confirmDialog('), source.indexOf('dialog.showMessageBoxSync'));
  const transcript = { dialogs: [] }, currentOrigin = { seq: 8, id: 'publish', kind: 'click' };
  const confirm = new Function('assert', 'transcript', 'currentOrigin', `${body};return confirmDialog;`)(assert, transcript, currentOrigin);
  assert.throws(() => confirm({ message: 'unrelated confirmation', buttons: ['OK', 'Cancel'] }));
  assert.equal(transcript.dialogs.length, 0);
  const message = '确认发布当前已复核的安全材料？发布后 Agent 可按授权读取。';
  assert.equal(confirm({ message, buttons: ['OK', 'Cancel'] }), 0);
  assert.equal(transcript.dialogs[0].message, message); assert.equal(transcript.dialogs[0].confirmed, true);
  assert.equal(transcript.dialogs[0].origin.seq, 8);
});
