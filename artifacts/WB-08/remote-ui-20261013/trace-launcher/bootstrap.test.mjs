import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { startTrace } from './bootstrap.mjs';
const digest = (s) => createHash('sha256').update(s).digest('hex');
test('entry validates target identity before import, observes without changing environment, and saves metadata to a fresh file', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb08-entry-'));
  try {
    const install = join(root, '安装'), output = join(root, '诊断');
    mkdirSync(join(install, 'out', 'main'), { recursive: true }); mkdirSync(output);
    const identity = { name: 'fixture', version: '0.1.0', productName: 'fixture app', type: 'module', main: './out/main/index.js' };
    const manifest = JSON.stringify(identity), main = 'fixture product';
    writeFileSync(join(install, 'package.json'), manifest); writeFileSync(join(install, 'out', 'main', 'index.js'), main);
    const config = { installRoot: install, packageManifestSha256: digest(manifest), entrySha256: digest(main) };
    const app = new EventEmitter(); app.getVersion = () => '0.1.0'; app.getName = () => 'fixture';
    const beforeEnv = digest(JSON.stringify({ ...process.env })), order = []; let disposed = false;
    const trace = startTrace({ app, config, identity, outputDirectory: output,
      observe: ({ onEvent }) => { order.push('observe'); onEvent({ source: 'host', event: 'exited', exitCode: 2 }); return () => { disposed = true; }; },
      importProduct: async (url) => { order.push('import'); assert.ok(url.endsWith('/out/main/index.js')); } });
    await trace.loaded; trace.stop();
    assert.deepEqual(order, ['observe', 'import']); assert.equal(disposed, true);
    assert.equal(digest(JSON.stringify({ ...process.env })), beforeEnv, 'environment snapshot digest must remain unchanged');
    const rows = readFileSync(trace.path, 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(rows[0].functionalAcceptance, false);
    assert.ok(rows.some((row) => row.event === 'exited' && row.exitCode === 2));
    assert.equal(rows.at(-1).event, 'observer-stopped');
    assert.equal(readFileSync(join(install, 'out', 'main', 'index.js'), 'utf8'), main);
    assert.equal(readdirSync(output).length, 1);
    let imported = false;
    assert.throws(() => startTrace({ app, config: { ...config, entrySha256: '0'.repeat(64) }, identity, outputDirectory: output,
      observe: () => { throw Error('must not observe'); }, importProduct: () => { imported = true; } }), /TARGET_IDENTITY/);
    assert.equal(imported, false);
  } finally { assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep)); rmSync(root, { recursive: true, force: true }); }
});
