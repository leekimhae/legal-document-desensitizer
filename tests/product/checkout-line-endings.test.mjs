import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const notice = 'THIRD_PARTY_NOTICES.DRAFT.md';
const baseline = 'references/licenses/T00.2-license-baseline.json';
const prerequisites = ['business-remaining.md', 'formal-prerequisites.md']
  .map(name => `artifacts/WB-08/final-closeout-20261112/${name}`);
const inputs = [notice, baseline, 'references/security/T00.3-dependency-security-baseline.json',
  'docs/research/T00.3-依赖与安全审计.md', 'demo/package.json', 'demo/pnpm-lock.yaml',
  '.gitignore', ...prerequisites];
const programs = ['tools/verify-license-baseline.mjs', 'tools/verify-security-baseline.mjs',
  'tests/product/project-navigation.test.mjs'];
const lf = text => text.replaceAll('\r\n', '\n');
const endings = {
  LF: lf,
  CRLF: text => lf(text).replaceAll('\n', '\r\n'),
  mixed: text => lf(text).split('\n').map((line, index, lines) =>
    line + (index === lines.length - 1 ? '' : index % 2 ? '\n' : '\r\n')).join(''),
};

async function put(directory, path, text) {
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), text, 'utf8');
}

async function checkout(t, convert) {
  const directory = await mkdtemp(join(tmpdir(), 'checkout-newlines-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const path of [...inputs, ...programs])
    await put(directory, path, convert(await readFile(join(root, path), 'utf8')));
  // Exactly the LF reading budget, but over budget on a Windows CRLF checkout.
  const guide = '[readme](README.md)\n' + prerequisites.map(path => `[prerequisite](${path})\n`).join('');
  await put(directory, 'agents.md', convert(guide + 'x\n'.repeat(100) +
    'x'.repeat(4096 - Buffer.byteLength(guide) - 200)));
  const author = '金桥百信（深圳）律师事务所 李金海';
  await put(directory, 'package.json', JSON.stringify({ author }));
  await put(directory, 'desktop/renderer/src/shell-model.ts', convert("export const stages = [{ id: 'import', label: '添加材料' }];\n"));
  await put(directory, 'README.md', convert('# 材料脱敏助手\n\n署名：金桥百信深圳办公室 LEEKIMHAE\n\n' +
    '1. **添加材料** 选择文件。\n> 当前阶段：P00\n[nav](docs/项目导航.md)\nWB-03 状态：部分完成\n'));
  await put(directory, 'docs/项目导航.md', convert('[rules](../agents.md)\n'));
  for (const page of ['docs/记录索引.md', 'docs/模块索引.md'])
    await put(directory, page, convert('[导航](项目导航.md)\n'));
  await put(directory, 'docs/产品设计与分阶段任务书.md', convert('> 当前阶段：P00\n' +
    'WB08-UI-01 UI 美化；WB08-UI-02 布局漂移修复。两项均为待办，等 WB-08 本轮测试结束后统一修改。\n'));
  // project-navigation.test.mjs:9 lists every project entry file and requires its links to
  // resolve, so a new entry must be laid out here too; otherwise this checkout cannot run it.
  // Keep the simulated checkout small while giving the real navigation checker
  // the current pending-work and freeze semantics it now reads in all endings.
  const followUps = '- [ ] WB08-UI-01：UI 美化。状态：待办。\n' +
    '- [ ] WB08-UI-02：布局漂移修复。状态：待办。\n' +
    '执行顺序：WB-08 本轮测试结束 → 两项待办统一修改 → 本地提交并重建受影响包 → ' +
    '相关测试及干净机受影响界面与关键流程复验通过 → WB-09 冻结。\n' +
    '本轮测试结束不等同于 WB-08 功能验收通过。两项待办未完成或复验未通过，不得进行 WB-09 冻结。\n' +
    '`functionalAcceptance=false`\n';
  await put(directory, 'docs/WorkBuddy交付收口任务书.md', convert(
    '[roadmap](产品设计与分阶段任务书.md)\nWB-03 状态：部分完成\n' +
    '### WB-08：生产操作验收\n' + followUps +
    '### WB-09：候选冻结\n依赖：WB-08 功能链通过，且 WB08-UI-01 / WB08-UI-02 完成并复验通过。\n' +
    '## 4. 交接\n'));
  await put(directory, 'docs/verification/WB-08-验收.md', convert(followUps));
  for (const path of ['docs/superpowers/specs/2026-10-07-wb05-content-activation-design.md',
    'docs/superpowers/plans/2026-10-07-wb05-generation-store.md'])
    await put(directory, path, convert('[roadmap](../../产品设计与分阶段任务书.md)\n'));
  await put(directory, 'docs/verification/WB-03-收口核验.md',
    convert('**结论：部分完成，整项收口未通过。**\n'));
  // The navigation contract also checks ignore rules and tracked prerequisites.
  // Give this synthetic checkout its own index; never use the owning repository's.
  for (const args of [['init', '--quiet'], ['add', '--force', '--', ...prerequisites]]) {
    const result = spawnSync('git', args, { cwd: directory, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, `fixture git ${args[0]}: ${result.stderr}`);
  }
  return directory;
}

function run(directory, program) {
  // The synthetic checkout models the entry documents and their prerequisites.
  // The full repository run also checks the archived evidence for each round.
  const entryTests = ['project entry links', 'reader guide follows', 'README current stage',
    'initial project guidance', 'Git ignores new root-level', 'WB-08 reported UI follow-ups'];
  const args = program === programs[2]
    ? ['--test-name-pattern', `^(${entryTests.join('|')})`, join(directory, program)]
    : [join(directory, program)];
  return spawnSync(process.execPath, args, {
    cwd: directory, encoding: 'utf8', timeout: 30_000, windowsHide: true,
  });
}

for (const [name, convert] of Object.entries(endings)) {
  for (const program of programs) {
    test(`fresh ${name} checkout passes ${program}`, async t => {
      const directory = await checkout(t, convert);
      const result = run(directory, program);
      assert.equal(result.status, 0, `${program}: ${result.stderr}\n${result.stdout}`);
    });
  }
}

test('CRLF normalization still rejects content edits and genuine reading-budget overflow', async t => {
  const directory = await checkout(t, endings.CRLF);
  for (const [path, program, expected] of [
    [notice, programs[0], /NOTICE content does not match/],
    ['demo/package.json', programs[1], /no longer matches the audited dependency snapshot/],
    ['demo/pnpm-lock.yaml', programs[1], /no longer matches the audited dependency snapshot/],
    ['agents.md', programs[2], /exceeds its startup reading budget/],
  ]) {
    const original = await readFile(join(directory, path), 'utf8');
    // Even one extra trailing space must not be trimmed away by normalization.
    await put(directory, path, original + ' ');
    const result = run(directory, program);
    assert.notEqual(result.status, 0, path);
    assert.match(result.stderr + result.stdout, expected);
    await put(directory, path, original);
  }
});

test('the simulated checkout rejects missing pending work and an incomplete WB-09 freeze dependency', async t => {
  const directory = await checkout(t, endings.CRLF);
  assert.equal(run(directory, programs[2]).status, 0, 'the complete fixture must first pass the real navigation checker');
  for (const [path, before, after] of [
    ['docs/verification/WB-08-验收.md', '- [ ] WB08-UI-01：UI 美化。状态：待办。',
      '- [x] WB08-UI-01：UI 美化。状态：已完成。'],
    ['docs/WorkBuddy交付收口任务书.md',
      '依赖：WB-08 功能链通过，且 WB08-UI-01 / WB08-UI-02 完成并复验通过。', '依赖：WB-08 功能链通过。'],
  ]) {
    const original = await readFile(join(directory, path), 'utf8');
    assert.equal(original.split(before).length, 2, 'the mutation must target exactly one semantic requirement');
    await writeFile(join(directory, path), original.replace(before, after), 'utf8');
    try {
      const result = run(directory, programs[2]);
      assert.notEqual(result.status, 0, `${path}: removing the requirement must fail the real checker`);
    } finally {
      await writeFile(join(directory, path), original, 'utf8');
    }
    assert.equal(run(directory, programs[2]).status, 0, 'restoring the requirement must restore acceptance');
  }
});

test('WB05 bound logs and receipts preserve their exact bytes through Git staging and checkout', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wb05-evidence-bytes-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: directory, windowsHide: true, timeout: 30_000 });
    assert.equal(result.status, 0, result.stderr.toString());
    return result.stdout;
  };
  git('init', '--quiet');
  git('config', 'core.autocrlf', 'true');
  git('config', 'core.safecrlf', 'false');
  await writeFile(join(directory, '.gitattributes'), await readFile(join(root, '.gitattributes')));
  const files = new Map([
    ['artifacts/WB-05/test/raw.log', Buffer.from('native frame\r\n    \r\nexit 0\r\n')],
    ['artifacts/WB-05/test/receipt.json', Buffer.from('{"status":"passed"}\n')],
  ]);
  for (const [path, bytes] of files) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), bytes);
  }
  git('add', '--', '.gitattributes', ...files.keys());
  for (const [path, bytes] of files) {
    assert.deepEqual(git('show', `:${path}`), bytes, `${path}: staged bytes changed`);
    await rm(join(directory, path));
  }
  git('checkout-index', '--force', '--', ...files.keys());
  for (const [path, bytes] of files)
    assert.deepEqual(await readFile(join(directory, path)), bytes, `${path}: checkout bytes changed`);
});
