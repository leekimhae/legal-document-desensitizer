import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { writeStreamZip } from '../../tools/portable/stream-zip.mjs';
import { measureBuffer } from '../../tools/portable/zip-write.mjs';

const script = fileURLToPath(new URL('../../tools/wb08/verify-final-retest-archive.ps1', import.meta.url));
test('independent .NET reader streams correct archives and rejects missing, changed and extra pins', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'wb08-final-zip-verify-'));
  const entries = [['完整/中文.txt', '合成正文'], ['app/data.bin', 'runtime fixture']]
    .map(([name, text]) => { const data = Buffer.from(text); return { name, data, ...measureBuffer(data, 'store') }; });
  const archive = join(folder, 'fixture.zip');
  await writeStreamZip({ output: archive, entries });
  const pins = entries.map(({ name, bytes, sha256 }) => ({ name, bytes, sha256 }));
  const variants = [pins, pins.slice(1), pins.map((pin, i) => i ? pin : { ...pin, sha256: '0'.repeat(64) }),
    [...pins, { name: 'missing.txt', bytes: 0, sha256: '0'.repeat(64) }]];
  for (const [i, variant] of variants.entries()) {
    const expected = join(folder, `pins-${i}.json`), report = join(folder, `report-${i}.json`);
    writeFileSync(expected, JSON.stringify(variant));
    const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script,
      '-Archive', archive, '-Expected', expected, '-Report', report], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, i ? 1 : 0, run.stderr + run.stdout);
    const actual = JSON.parse(readFileSync(report));
    assert.equal(actual.status, i ? 'FAIL' : 'PASS_ARCHIVE_BYTES_ONLY');
    assert.equal(actual.targetBusinessAcceptance, false);
    if (!i) assert.equal(actual.verifiedEntries, 2);
  }
});
