import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// Drive the real panel's handlers and state without starting Electron. The small
// hook adapter is test-only; IPC remains the external boundary controlled below.
const hookAdapter = `
let active;
export function useState(initial) { return active.state(initial); }
export function useRef(initial) { return active.ref(initial); }
export function useEffect(effect, deps) { active.effect(effect, deps); }
export function mount(Component, initialProps) {
  const slots = []; let cursor = 0; let pending = []; let props = initialProps; let alive = true;
  const host = { writesAfterUnmount: 0,
    state(initial) { const index = cursor++; slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, value => { if (!alive) host.writesAfterUnmount++; slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }]; },
    ref(initial) { const index = cursor++; slots[index] ??= { value: { current: initial } }; return slots[index].value; },
    effect(effect, deps) { const index = cursor++; const previous = slots[index];
      if (!previous || !deps || deps.some((value, at) => !Object.is(value, previous.deps?.[at]))) {
        slots[index] = { deps, cleanup: previous?.cleanup }; pending.push(() => {
          slots[index].cleanup?.(); slots[index].cleanup = effect(); }); } },
    render(nextProps = props) { props = nextProps; cursor = 0; active = host;
      const tree = Component(props); active = undefined; const effects = pending; pending = [];
      for (const effect of effects) effect(); return tree; },
    unmount() { if (!alive) return; alive = false; for (const slot of slots) slot?.cleanup?.(); },
  };
  return host;
}
`;

async function prepare(t) {
  const root = resolve('.');
  const parent = join(root, 'artifacts', 'WB-08');
  await mkdir(parent, { recursive: true });
  const temp = await mkdtemp(join(parent, 'mapping-panel-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const hookFile = join(temp, 'hooks.mjs');
  await writeFile(hookFile, hookAdapter);
  const hookUrl = pathToFileURL(hookFile).href;
  const { transformWithEsbuild } = await import('vite');
  const compile = async (name) => {
    const source = `desktop/renderer/src/${name}.tsx`;
    let content = await readFile(join(root, source), 'utf8');
    content = content.replace("from 'react'", `from '${hookUrl}'`)
      .replace(/'\.\.\/\.\.\/shared\/([^']+)'/g,
        (_, file) => `'${pathToFileURL(join(root, 'desktop/shared', file)).href}'`)
      .replace(/'\.\/([^']+\.ts)'/g,
        (_, file) => `'${pathToFileURL(join(root, 'desktop/renderer/src', file)).href}'`)
      .replace("'./MappingVaultPanel.tsx'", `'${pathToFileURL(join(temp, 'MappingVaultPanel.mjs')).href}'`)
      .replace(/^import '\.\/release\.css';$/m, '');
    const { code } = await transformWithEsbuild(content, source,
      { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
    const file = join(temp, `${name}.mjs`);
    await writeFile(file, code);
    return import(pathToFileURL(file).href);
  };
  return { compile, ...(await import(hookUrl)) };
}

function nodes(tree, match) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(item => nodes(item, match));
  return [...(match(tree) ? [tree] : []), ...nodes(tree.props?.children, match)];
}
const words = tree => typeof tree === 'string' || typeof tree === 'number' ? String(tree)
  : Array.isArray(tree) ? tree.map(words).join('') : words(tree?.props?.children ?? '');
const button = (tree, text) => nodes(tree, node => node.type === 'button' && words(node) === text)[0];

test('recovery exposes first mapping creation before integrity verification', async t => {
  const { compile, mount } = await prepare(t);
  await compile('MappingVaultPanel');
  const { ReleasePanel } = await compile('ReleasePanel');
  const panel = mount(ReleasePanel, { workspace: { workspaceId: 'case-one' }, disabled: false,
    onBusyChange() {} });
  button(panel.render(), '恢复').props.onClick();
  const tree = panel.render();
  const sections = nodes(tree, node => typeof node.type === 'function');
  assert.ok(sections.some(node => node.type.name === 'MappingVaultPanel'),
    '恢复页必须包含独立的首次加密映射创建入口');
  const recovery = nodes(tree, node => node.props?.['data-release-tab'] === 'recover')[0];
  assert.equal(recovery.props.children[0].type.name, 'MappingVaultPanel');
});

const digestA = 'a'.repeat(64);
const digestB = 'b'.repeat(64);
const receipt = caseId => ({ schemaVersion: 1, vaultVersion: 'sensitive-vault-v1',
  kdfVersion: 'vault-kdf-v1', cipherVersion: 'vault-cipher-v1', caseId, kind: 'mapping',
  recordCount: 1, valueCount: 1, plaintextBytes: 20, ciphertextBytes: 20,
  saltBytes: 16, nonceBytes: 12, tagBytes: 16, saltSha256: 'c'.repeat(64),
  nonceSha256: 'd'.repeat(64), envelopeSha256: 'e'.repeat(64) });
const success = (input, result) => ({ protocolVersion: 1, requestId: input.requestId, ok: true, result });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('entering export checks once, explains blockers and refreshes before publishing the displayed safe files', async t => {
  const { compile, mount } = await prepare(t);
  await compile('MappingVaultPanel');
  const { ReleasePanel } = await compile('ReleasePanel');
  const previous = globalThis.window;
  const releaseId = '11111111-2222-4333-8444-555555555555';
  const file = 'documents/33333333-2222-4333-8444-555555555555.md';
  const calls = [];
  let blockers = ['OCR_SOURCE_CHANGED', 'PREVIEW_NOT_CONFIRMED', 'IMAGE_NOT_RENDERED'];
  let published = false;
  globalThis.window = { confirm: () => true, caseActions: { request: async input => {
    calls.push(input.action);
    return success(input, { ready: !blockers.length, contextDigest: digestA, previewDigest: digestB,
      renderDigest: blockers.length ? null : digestA, blockers });
  } }, caseRelease: { request: async input => {
    calls.push(input.action);
    if (input.action === 'release.copy-publish-root') {
      assert.deepEqual(Object.keys(input).sort(), ['action', 'protocolVersion', 'requestId', 'workspaceId']);
      return success(input, { copied: true });
    }
    const current = { releaseId, manifestSha256: digestA };
    if (input.action === 'release.status') {
      if (published) throw new Error('Status refresh unavailable after confirmed export');
      return success(input, { current: null, versions: [], unclaimed: [], issues: [] });
    }
    if (input.action === 'release.plan') {
      assert.equal(input.expectedPreviewDigest, digestB);
      return success(input, { publishable: !blockers.length, releaseId: blockers.length ? null : releaseId,
        planDigest: blockers.length ? null : digestA, blockers, materialFiles: blockers.length ? undefined : [file] });
    }
    assert.equal(input.action, 'release.publish');
    assert.equal(input.expectedPreviewDigest, digestB); assert.equal(input.planDigest, digestA);
    assert.equal(input.reviewer, 'lawyer-001'); published = true;
    return success(input, { current });
  } } };
  t.after(() => { globalThis.window = previous; });
  const props = { workspace: { workspaceId: 'case-one', publishRootName: '2026-11-29_23-06' }, disabled: true, onBusyChange() {} };
  const panel = mount(ReleasePanel, props);
  panel.render(); await new Promise(done => setImmediate(done));
  assert.deepEqual(calls, []);
  panel.render({ ...props, disabled: false }); await new Promise(done => setImmediate(done));
  let tree = panel.render();
  assert.deepEqual(calls, ['release.status', 'review.readiness', 'release.plan']);
  for (const code of blockers) assert.doesNotMatch(words(tree), new RegExp(code));
  assert.match(words(tree), /返回复核结果/);
  assert.equal(button(tree, '导出已确认材料').props.disabled, true);
  blockers = [];
  await button(tree, '刷新状态').props.onClick();
  tree = panel.render();
  assert.equal(button(tree, '导出已确认材料').props.disabled, false);
  assert.ok(words(tree).includes(file));
  await button(tree, '导出已确认材料').props.onClick();
  tree = panel.render();
  assert.ok(words(tree).includes('导出成功')); assert.ok(words(tree).includes(file));
  assert.ok(words(tree).includes('2026-11-29_23-06/versions/' + releaseId));
  await button(tree, '一键复制发布目录').props.onClick();
  assert.match(words(panel.render()), /已复制发布目录路径，可直接粘贴到 Agent 作为工作空间/u);
  assert.equal(button(tree, '导出已确认材料').props.disabled, true);
});

async function drive(t, request) {
  const { compile, mount } = await prepare(t);
  const { MappingVaultPanel } = await compile('MappingVaultPanel');
  const previous = globalThis.window;
  globalThis.window = { caseActions: { request } };
  t.after(() => { globalThis.window = previous; });
  const events = [];
  const props = { workspaceId: 'case-one', disabled: false, onBusyChange: busy => events.push(busy) };
  const panel = mount(MappingVaultPanel, props);
  panel.render();
  t.after(() => panel.unmount());
  return { panel, props, events };
}

test('mapping status is explicit and missing grouping blocks creation', async t => {
  const requests = [];
  const { panel } = await drive(t, async input => {
    requests.push(input); return success(input, { state: 'missing', resolutionDigest: null });
  });
  let tree = panel.render();
  assert.equal(button(tree, '创建加密映射').props.disabled, true);
  assert.equal(requests.length, 0, 'mounting must not read or write automatically');
  await button(tree, '读取映射状态').props.onClick();
  tree = panel.render();
  assert.match(words(tree), /尚未创建/);
  assert.match(words(tree), /分组/);
  assert.equal(button(tree, '创建加密映射').props.disabled, true);
  assert.deepEqual(Object.keys(requests[0]).sort(), ['action', 'protocolVersion', 'requestId', 'workspaceId']);
  assert.equal(requests[0].action, 'vault.status');
});

test('first creation sends a bound create-only request and never verifies or decrypts automatically', async t => {
  const requests = [];
  const { panel, events } = await drive(t, async input => {
    requests.push(input);
    return success(input, input.action === 'vault.status'
      ? { state: 'missing', resolutionDigest: digestA } : receipt(input.workspaceId));
  });
  await button(panel.render(), '读取映射状态').props.onClick();
  let tree = panel.render();
  assert.equal(button(tree, '创建加密映射').props.disabled, false);
  assert.match(words(tree), /两次本机口令窗口/);
  assert.match(words(tree), /记住/);
  assert.equal(nodes(tree, node => node.type === 'input').length, 0);
  await button(tree, '创建加密映射').props.onClick();
  tree = panel.render();
  assert.match(words(tree), /已创建/);
  assert.equal(button(tree, '创建加密映射').props.disabled, true);
  assert.deepEqual(requests.map(input => input.action), ['vault.status', 'vault.seal']);
  const request = requests[1];
  assert.deepEqual(Object.keys(request).sort(), ['action', 'clientToken', 'createOnly', 'protocolVersion',
    'requestId', 'resolutionDigest', 'workspaceId']);
  assert.equal(request.createOnly, true);
  assert.equal(request.resolutionDigest, digestA);
  assert.equal(request.workspaceId, 'case-one');
  assert.match(request.clientToken, /^[0-9a-f-]{36}$/);
  assert.deepEqual(events, [true, false, true, false]);
});

for (const state of ['ready', 'invalid']) test(`${state} mapping cannot be re-created`, async t => {
  const requests = [];
  const { panel } = await drive(t, async input => {
    requests.push(input); return success(input, { state, resolutionDigest: digestA });
  });
  await button(panel.render(), '读取映射状态').props.onClick();
  const tree = panel.render();
  assert.equal(button(tree, '创建加密映射').props.disabled, true);
  await button(tree, '创建加密映射').props.onClick();
  assert.equal(requests.length, 1, 'the event handler enforces the same gate as its button');
  assert.match(words(tree), state === 'ready' ? /已创建/ : /异常.*恢复/);
});

test('malformed and mismatched replies never enable mapping creation or reveal extra fields', async t => {
  const badReplies = [
    input => ({ ...success(input, { state: 'missing', resolutionDigest: digestA }), requestId: '11111111-2222-4333-8444-555555555555' }),
    input => success(input, { state: 'missing', resolutionDigest: digestA, secret: 'PRIVATE-VALUE' }),
    input => success(input, { state: 'missing', resolutionDigest: 'wrong' }),
  ];
  for (const answer of badReplies) {
    const { panel } = await drive(t, async input => answer(input));
    await button(panel.render(), '读取映射状态').props.onClick();
    const tree = panel.render();
    assert.equal(button(tree, '创建加密映射').props.disabled, true);
    assert.match(words(tree), /INVALID_RESPONSE/);
    assert.doesNotMatch(words(tree), /PRIVATE-VALUE/);
    panel.unmount();
  }
});

test('uncertain creation retries retain their token only for the same workspace and grouping', async t => {
  let digest = digestA;
  const writes = [];
  const { panel, props } = await drive(t, async input => {
    if (input.action === 'vault.status') return success(input, { state: 'missing', resolutionDigest: digest });
    writes.push(input); throw new Error('transport detail PRIVATE-VALUE');
  });
  await button(panel.render(), '读取映射状态').props.onClick();
  await button(panel.render(), '创建加密映射').props.onClick();
  assert.match(words(panel.render()), /未确认/);
  assert.doesNotMatch(words(panel.render()), /PRIVATE-VALUE/);
  await button(panel.render(), '创建加密映射').props.onClick();
  assert.equal(writes[0].clientToken, writes[1].clientToken);
  assert.notEqual(writes[0].requestId, writes[1].requestId);
  digest = digestB;
  await button(panel.render(), '读取映射状态').props.onClick();
  await button(panel.render(), '创建加密映射').props.onClick();
  assert.notEqual(writes[1].clientToken, writes[2].clientToken);
  panel.render({ ...props, workspaceId: 'case-two' });
  await button(panel.render(), '读取映射状态').props.onClick();
  await button(panel.render(), '创建加密映射').props.onClick();
  assert.notEqual(writes[2].clientToken, writes[3].clientToken);
  assert.equal(writes[3].workspaceId, 'case-two');
});

test('own busy feedback cannot cancel success and repeated clicks cannot start duplicate requests', async t => {
  const pending = deferred();
  const requests = [];
  const { panel, props, events } = await drive(t, async input => {
    requests.push(input);
    if (input.action === 'vault.status') return success(input, { state: 'missing', resolutionDigest: digestA });
    return pending.promise;
  });
  await button(panel.render(), '读取映射状态').props.onClick();
  const create = button(panel.render(), '创建加密映射');
  const first = create.props.onClick();
  await create.props.onClick();
  const busyTree = panel.render({ ...props, disabled: true });
  assert.equal(button(busyTree, '读取映射状态').props.disabled, true);
  assert.equal(requests.length, 2);
  pending.resolve(success(requests[1], receipt('case-one')));
  await first;
  assert.match(words(panel.render()), /已创建/);
  assert.deepEqual(events, [true, false, true, false]);
});

test('a late response cannot restore mapping state after workspace changes or clear a newer operation busy state', async t => {
  const first = deferred(); const second = deferred(); const inputs = [];
  const { panel, props, events } = await drive(t, input => {
    inputs.push(input); return inputs.length === 1 ? first.promise : second.promise;
  });
  const old = button(panel.render(), '读取映射状态').props.onClick();
  panel.render({ ...props, workspaceId: 'case-two' });
  const newer = button(panel.render(), '读取映射状态').props.onClick();
  first.resolve(success(inputs[0], { state: 'missing', resolutionDigest: digestA }));
  await old;
  assert.equal(events.at(-1), true, 'settling the old request cannot unlock a new operation');
  assert.equal(button(panel.render(), '创建加密映射').props.disabled, true);
  second.resolve(success(inputs[1], { state: 'invalid', resolutionDigest: digestB }));
  await newer;
  const tree = panel.render();
  assert.match(words(tree), /异常/);
  assert.equal(button(tree, '创建加密映射').props.disabled, true);
});

test('unmount releases busy once and ignores the pending result', async t => {
  const pending = deferred(); let input;
  const { panel, events } = await drive(t, request => { input = request; return pending.promise; });
  const loading = button(panel.render(), '读取映射状态').props.onClick();
  panel.unmount();
  pending.resolve(success(input, { state: 'ready', resolutionDigest: digestA }));
  await loading;
  assert.deepEqual(events, [true, false]);
  assert.equal(panel.writesAfterUnmount, 0);
});


test('release tab switches preserve mapping retry state and mapping work locks sibling recovery actions', async t => {
  const { compile, mount } = await prepare(t);
  await compile('MappingVaultPanel');
  const { ReleasePanel } = await compile('ReleasePanel');
  const events = [];
  const panel = mount(ReleasePanel, { workspace: { workspaceId: 'case-one' }, disabled: false,
    onBusyChange: busy => events.push(busy) });
  let tree = panel.render();
  let recovery = nodes(tree, node => node.props?.['data-release-tab'] === 'recover')[0];
  assert.ok(recovery, 'keep the recovery tree mounted so an uncertain retry keeps its token');
  assert.equal(recovery.props.hidden, true);
  assert.equal(recovery.props.style.display, 'none');
  button(tree, '恢复').props.onClick();
  tree = panel.render();
  recovery = nodes(tree, node => node.props?.['data-release-tab'] === 'recover')[0];
  assert.equal(recovery.props.hidden, false);
  const mapping = nodes(recovery, node => node.type?.name === 'MappingVaultPanel')[0];
  mapping.props.onBusyChange(true);
  tree = panel.render();
  assert.equal(button(tree, '读取审计记录').props.disabled, true);
  assert.equal(button(tree, '检查待处置版本').props.disabled, true);
  button(tree, '发布').props.onClick();
  tree = panel.render();
  assert.ok(nodes(tree, node => node.type?.name === 'MappingVaultPanel').length);
  mapping.props.onBusyChange(false);
  panel.render();
  assert.deepEqual(events, [true, false]);
});

test('a receipt from another workspace cannot mark the current mapping ready', async t => {
  const { panel } = await drive(t, async input => success(input, input.action === 'vault.status'
    ? { state: 'missing', resolutionDigest: digestA } : receipt('another-case')));
  await button(panel.render(), '读取映射状态').props.onClick();
  await button(panel.render(), '创建加密映射').props.onClick();
  assert.match(words(panel.render()), /INVALID_RESPONSE/);
  assert.match(words(panel.render()), /尚未创建/);
});

test('returning to a workspace cannot accept its previous mounted generation response', async t => {
  const pending = deferred(); let oldInput;
  const { panel, props } = await drive(t, input => {
    if (!oldInput) { oldInput = input; return pending.promise; }
    return Promise.resolve(success(input, { state: 'invalid', resolutionDigest: digestB }));
  });
  const old = button(panel.render(), '读取映射状态').props.onClick();
  panel.render({ ...props, workspaceId: 'case-two' });
  panel.render(props);
  await button(panel.render(), '读取映射状态').props.onClick();
  pending.resolve(success(oldInput, { state: 'missing', resolutionDigest: digestA }));
  await old;
  assert.match(words(panel.render()), /异常/);
  assert.equal(button(panel.render(), '创建加密映射').props.disabled, true);
});

test('starting mapping work clears the previous integrity result without clearing publication state', async t => {
  const { compile, mount } = await prepare(t);
  await compile('MappingVaultPanel');
  const { ReleasePanel } = await compile('ReleasePanel');
  const previous = globalThis.window;
  globalThis.window = { caseRelease: { request: async input => success(input,
    input.action === 'audit.verify'
      ? { ok: true, claims: { tokens: true, envelope: true, binding: true }, issues: [] }
      : { current: { releaseId: '11111111-2222-4333-8444-555555555555', manifestSha256: digestA },
        versions: ['11111111-2222-4333-8444-555555555555'], unclaimed: [], issues: [] }) } };
  t.after(() => { globalThis.window = previous; });
  const panel = mount(ReleasePanel, { workspace: { workspaceId: 'case-one' }, disabled: false,
    onBusyChange() {} });
  button(panel.render(), '读取发布状态').props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  button(panel.render(), '恢复').props.onClick();
  await button(panel.render(), '校验映射三项完整性').props.onClick();
  let tree = panel.render();
  assert.match(words(tree), /代称与实体引用通过/);
  const mapping = nodes(tree, node => node.type?.name === 'MappingVaultPanel')[0];
  mapping.props.onBusyChange(true);
  tree = panel.render();
  assert.doesNotMatch(words(tree), /代称与实体引用/);
  assert.doesNotMatch(words(tree), /已读取当前发布状态/);
  assert.match(words(tree), /11111111-2222-4333-8444-555555555555/);
  mapping.props.onBusyChange(false);
});

test('uncertain mapping creation uses the same token after a release tab round trip', async t => {
  const { compile, mount } = await prepare(t);
  const { MappingVaultPanel } = await compile('MappingVaultPanel');
  const { ReleasePanel } = await compile('ReleasePanel');
  const previous = globalThis.window;
  const requests = [];
  globalThis.window = { caseActions: { request: async input => {
    requests.push(input);
    if (input.action === 'vault.status') return success(input, { state: 'missing', resolutionDigest: digestA });
    throw new Error('transport');
  } } };
  t.after(() => { globalThis.window = previous; });
  const parent = mount(ReleasePanel, { workspace: { workspaceId: 'case-one' }, disabled: false,
    onBusyChange() {} });
  button(parent.render(), '恢复').props.onClick();
  const mappingProps = () => nodes(parent.render(), node => node.type?.name === 'MappingVaultPanel')[0]?.props;
  const child = mount(MappingVaultPanel, mappingProps());
  child.render();
  t.after(() => child.unmount());
  await button(child.render(), '读取映射状态').props.onClick();
  await button(child.render(mappingProps()), '创建加密映射').props.onClick();
  button(parent.render(), '发布').props.onClick();
  assert.ok(mappingProps(), 'the mapping component must remain mounted while its tab is hidden');
  child.render(mappingProps());
  button(parent.render(), '恢复').props.onClick();
  assert.equal(requests.length, 2, 'tab switching cannot read, verify or create automatically');
  await button(child.render(mappingProps()), '创建加密映射').props.onClick();
  assert.equal(requests[1].clientToken, requests[2].clientToken);
  assert.notEqual(requests[1].requestId, requests[2].requestId);
});
