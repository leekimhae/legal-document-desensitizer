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
const inputs = [notice, baseline, 'references/security/T00.3-dependency-security-baseline.json',
  'docs/research/T00.3-依赖与安全审计.md', 'demo/package.json', 'demo/pnpm-lock.yaml'];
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
  const guide = '[readme](README.md)\n';
  await put(directory, 'agents.md', convert(guide + 'x\n'.repeat(100) +
    'x'.repeat(4096 - Buffer.byteLength(guide) - 200)));
  await put(directory, 'README.md', convert('> 当前阶段：P00\n[nav](docs/项目导航.md)\nWB-03 状态：部分完成\n'));
  await put(directory, 'docs/项目导航.md', convert('[rules](../agents.md)\n'));
  await put(directory, 'docs/产品设计与分阶段任务书.md', convert('> 当前阶段：P00\n'));
  // project-navigation.test.mjs:9 lists every project entry file and requires its links to
  // resolve, so a new entry must be laid out here too; otherwise this checkout cannot run it.
  await put(directory, 'docs/WorkBuddy交付收口任务书.md',
    convert('[roadmap](产品设计与分阶段任务书.md)\nWB-03 状态：部分完成\n'));
  for (const path of ['docs/superpowers/specs/2026-10-07-wb05-content-activation-design.md',
    'docs/superpowers/plans/2026-10-07-wb05-generation-store.md'])
    await put(directory, path, convert('[roadmap](../../产品设计与分阶段任务书.md)\n'));
  await put(directory, 'docs/verification/WB-03-收口核验.md',
    convert('**结论：部分完成，整项收口未通过。**\n'));
  return directory;
}

function run(directory, program) {
  return spawnSync(process.execPath, [join(directory, program)], {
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
