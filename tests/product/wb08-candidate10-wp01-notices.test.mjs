import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import * as P from '../../tools/portable/profile.mjs';
import { instructionsText } from '../../tools/portable/build-portable.mjs';
import { selectRoots } from '../../tools/portable/walk.mjs';

const ROOT = resolve(import.meta.dirname, '../..');

test('WP-01: portable full profile selects root THIRD-PARTY-NOTICES.md, MarkItDown notices, and Paddle model notices', () => {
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
    'references/markitdown/NOTICE.md',
    'references/markitdown/sbom.cdx.json',
    'references/markitdown/licenses/markitdown/LICENSE',
    'references/markitdown/licenses/magika/LICENSE',
    'references/markitdown/licenses/flatbuffers/LICENSE',
    'references/paddle/MODELS-LICENSE-NOTICE.md',
  ]) {
    assert.ok(paths.has(required), `Expected packaged notice/license entry missing: ${required}`);
  }
});

test('WP-01: portable instructions document THIRD-PARTY-NOTICES.md and .NET/VC++ system prerequisites', () => {
  const text = instructionsText(P.profileById('full'), { 'unpacked-bytes': 123, entries: 10 }, { license: 5 });
  assert.match(text, /THIRD-PARTY-NOTICES\.md/);
  assert.match(text, /\.NET Framework 4\.8/);
  assert.match(text, /Visual C\+\+ 2015-2022 Redistributable/);
});
