import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = path => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');
const entries = ['agents.md', 'README.md', 'docs/项目导航.md', 'docs/WorkBuddy交付收口任务书.md',
  'docs/superpowers/specs/2026-10-07-wb05-content-activation-design.md',
  'docs/superpowers/plans/2026-10-07-wb05-generation-store.md'];

test('project entry links resolve inside this checkout without requiring local runtime assets', () => {
  for (const entry of entries) {
    assert.ok(existsSync(resolve(root, entry)), `Missing entry: ${entry}`);
    const links = [...read(entry).matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)];
    assert.ok(links.length > 0, `No navigation links: ${entry}`);
    for (const [, destination] of links) {
      if (/^https?:\/\//.test(destination)) continue;
      const target = resolve(root, dirname(entry), decodeURIComponent(destination.split('#')[0]));
      const path = relative(root, target).replaceAll('\\', '/');
      assert.ok(path !== '..' && !path.startsWith('../') && !isAbsolute(path), `Escaping link: ${destination}`);
      assert.ok(existsSync(target), `Broken link in ${entry}: ${destination}`);
      assert.doesNotMatch(path, /(^|\/)(?:node_modules|\.runtime|\.pnpm-store|\.git|releases|out)(\/|$)/,
        `Entry navigation depends on generated assets: ${destination}`);
    }
  }
});

test('README current stage matches the authoritative roadmap instead of a historical handoff', () => {
  const stage = text => text.match(/^> 当前阶段：(.+)$/m)?.[1].trim();
  const authoritative = stage(read('docs/产品设计与分阶段任务书.md'));
  assert.ok(authoritative, 'Roadmap has no current stage');
  assert.equal(stage(read('README.md')), authoritative);
  const verdict = read('docs/verification/WB-03-收口核验.md')
    .match(/^\*\*结论：(部分完成|已完成)/m)?.[1];
  assert.ok(verdict, 'WB-03 closeout has no explicit verdict');
  for (const path of ['README.md', 'docs/WorkBuddy交付收口任务书.md']) {
    const entry = read(path);
    assert.equal(entry.match(/WB-03 状态：(部分完成|已完成)/)?.[1], verdict, `${path}: stale WB-03 status`);
    assert.doesNotMatch(entry, /WB-03 未开展/, `${path}: obsolete pre-work status`);
  }
});

test('initial project guidance remains bounded as historical records accumulate', () => {
  for (const [entry, bytes] of [['agents.md', 4096], ['README.md', 6144], ['docs/项目导航.md', 8192]]) {
    assert.ok(existsSync(resolve(root, entry)), `Missing entry: ${entry}`);
    assert.ok(Buffer.byteLength(read(entry)) <= bytes, `${entry} exceeds its startup reading budget (${bytes} bytes)`);
  }
});
