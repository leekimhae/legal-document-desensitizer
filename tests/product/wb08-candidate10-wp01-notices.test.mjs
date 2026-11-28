import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as P from '../../tools/portable/profile.mjs';
import { instructionsText } from '../../tools/portable/build-portable.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';
import { readCentralDirectory } from '../../tools/portable/zip-read.mjs';

const ROOT = resolve(import.meta.dirname, '../..');

test('Candidate 11 full profile selects notices for the shipped parser and models', () => {
  assert.equal(P.NOTICE_NAME, 'THIRD-PARTY-NOTICES.md');
  assert.ok(P.REQUIRED_ENTRIES.includes(P.NOTICE_NAME));

  const fullRoots = P.profileById('full').roots;
  const licenseAndBasisRoots = fullRoots.filter((r) => r.role === 'license' || r.from === 'references/paddle');
  const { selected } = selectRoots(licenseAndBasisRoots, { rootDir: ROOT, exclusions: P.EXCLUSIONS });
  const paths = new Set(selected.map((row) => row.path));

  for (const required of [
    'THIRD-PARTY-NOTICES.md',
    'references/licenses/THIRD-PARTY-NOTICES.md',
    'references/licenses/supplemental/bce-python-sdk-APACHE-2.0.txt',
    'references/paddle/MODELS-LICENSE-NOTICE.md',
  ]) {
    assert.ok(paths.has(required), `Expected packaged notice/license entry missing: ${required}`);
  }
  assert.ok([...paths].every(path => !/markitdown|CANDIDATE-09-DRAFT/i.test(path)));
  assert.doesNotMatch(readFileSync(resolve(ROOT, 'references/licenses', P.NOTICE_NAME), 'utf8'), /markitdown|mammoth/i);
});

test('frozen Candidate 10 retains the license inventory for its two parser runtimes', t => {
  const archive = resolve(ROOT, 'releases/candidate-10/PaddleOCR-offline-candidate-10.zip');
  if (!existsSync(archive)) return t.skip('Frozen archive absent in this checkout');
  const members = new Set(readCentralDirectory(archive).map(entry => entry.name));
  for (const path of [P.NOTICE_NAME, 'references/markitdown/NOTICE.md', 'references/markitdown/sbom.cdx.json',
    'references/markitdown/licenses/markitdown/LICENSE', 'references/markitdown/licenses/magika/LICENSE',
    'references/markitdown/licenses/flatbuffers/LICENSE', 'references/paddle/MODELS-LICENSE-NOTICE.md']) {
    assert.ok(members.has('CaseRedactor-Paddle/' + path), path);
  }
});

test('WP-01: portable instructions document THIRD-PARTY-NOTICES.md and .NET/VC++ system prerequisites', () => {
  const text = instructionsText(P.profileById('full'), { 'unpacked-bytes': 123, entries: 10 }, { license: 5 });
  assert.match(text, /THIRD-PARTY-NOTICES\.md/);
  assert.match(text, /\.NET Framework 4\.8/);
  assert.match(text, /Visual C\+\+ 2015-2022 Redistributable/);
});
