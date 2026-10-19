import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../..', import.meta.url));
const folder = 'docs/superpowers/plans/';
const names = ['2026-10-19-wb07-docx-worker.md', '2026-10-19-wb07-mineru-profile.md',
  '2026-10-19-wb07-pdfium-evidence.md'];
const read = path => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');

test('WB07 implementation handoff links are local, readable and independent of generated assets', () => {
  for (const name of names) {
    const source = folder + name;
    assert.ok(existsSync(resolve(root, source)), `Missing plan: ${source}`);
    for (const [, link] of read(source).matchAll(/\[[^\]\n]+\]\(([^)\n]+)\)/g)) {
      assert.doesNotMatch(link, /^https?:/, 'Plan handoff must use the frozen local design');
      const [destination, anchor] = link.split('#');
      const target = resolve(root, dirname(source), decodeURIComponent(destination));
      const path = relative(root, target).replaceAll('\\', '/');
      assert.ok(path !== '..' && !path.startsWith('../') && !isAbsolute(path), `Escaping link: ${link}`);
      assert.ok(existsSync(target), `Broken link: ${source}: ${link}`);
      assert.doesNotMatch(path, /(^|\/)(?:\.runtime|node_modules|releases|out|\.git)(\/|$)/);
      if (anchor) assert.ok(readFileSync(target, 'utf8').includes(`<a id="${anchor}"></a>`), `Missing anchor: ${link}`);
    }
  }
});

test('WB07 release checkpoint has a complete, acyclic dependency graph and one owner per task', () => {
  const main = read(folder + names[0]);
  const rows = [...main.matchAll(/^\| ((?:PDF|JS|OCR|REL)-\d{2}) \| ([^|]+) \| \[\1\]\(([^)]+)\) \|$/gm)];
  const graph = new Map(rows.map(([, id, deps]) => [id, deps.trim() === 'none' ? [] : deps.trim().split(', ')]));
  assert.equal(graph.size, rows.length, 'Duplicate task ID');
  assert.deepEqual([...graph.keys()].sort(), ['JS-01', 'JS-02', 'JS-03', 'OCR-01', 'OCR-02', 'PDF-01', 'PDF-02', 'REL-01']);
  const all = names.map(name => read(folder + name)).join('\n');
  for (const [id, deps] of graph) {
    assert.equal([...all.matchAll(new RegExp(`^### ${id}：`, 'gm'))].length, 1, `Task owner: ${id}`);
    for (const dep of deps) assert.ok(graph.has(dep), `Missing prerequisite: ${dep}`);
  }
  const visiting = new Set();
  const done = new Set();
  const visit = id => {
    assert.ok(!visiting.has(id), `Dependency cycle at ${id}`);
    if (done.has(id)) return;
    visiting.add(id);
    graph.get(id).forEach(visit);
    visiting.delete(id);
    done.add(id);
  };
  graph.forEach((_, id) => visit(id));
  assert.deepEqual(graph.get('REL-01'), ['PDF-02', 'JS-03', 'OCR-02']);
  for (const [, id, , destination] of rows) {
    const [path] = destination.split('#');
    assert.match(read(folder + path), new RegExp(`^### ${id}：`, 'm'));
  }
});

test('WB07 plans keep proposed verification distinct from actual acceptance and design approval', () => {
  for (const name of names) {
    const plan = read(folder + name);
    for (const flag of ['functionalAcceptance', 'formalAcceptance', 'distributionAllowed', 'productionReady']) {
      assert.ok(plan.includes(`${flag}=false`), `${name}: missing current gate ${flag}`);
      assert.doesNotMatch(plan, new RegExp(`${flag}=true`), `${name}: plan cannot grant acceptance`);
    }
    assert.match(plan, /状态：计划待审阅，生产实施未开始/);
    assert.match(plan, /## Global Constraints/);
    assert.match(plan, /## Review Focus/);
  }
  assert.match(read('docs/superpowers/specs/2026-10-19-wb07-dependency-exit-design.md'), /状态：用户已批准设计并授权细化实施计划/);
});
