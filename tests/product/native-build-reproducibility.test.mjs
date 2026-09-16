import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPathBroker } from '../../tools/windows/build-path-broker.mjs';
import { buildSidecarHost } from '../../tools/windows/build-sidecar-host.mjs';
import { buildMineruHost } from '../../tools/windows/build-mineru-host.mjs';

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// The acceptance evidence binds each native binary by hash, and `pnpm test` recompiles them
// before running the suite. The legacy csc.exe has no /deterministic switch, so without
// pinning the COFF TimeDateStamp and the module MVID every rebuild would invalidate freshly
// written evidence. Compiling into a scratch directory keeps this check from racing other
// tests that hold the installed binaries open.
test('native hosts rebuild byte-identically so binary-bound evidence cannot go stale', { timeout: 300000 }, () => {
  const hosts = [
    ['PathBroker', buildPathBroker],
    ['SidecarHost', buildSidecarHost],
    ['MineruHost', buildMineruHost],
  ];
  const scratch = mkdtempSync(join(tmpdir(), 'native-rebuild-'));
  try {
    for (const [name, build] of hosts) {
      const outDir = join(scratch, name);
      const binary = join(outDir, `${name}.exe`);
      build({ outDir });
      const first = digest(binary);
      build({ outDir });
      assert.equal(digest(binary), first, `${name}.exe: identical sources must compile to identical bytes`);
      const bytes = readFileSync(binary);
      assert.equal(bytes.readUInt32LE(bytes.readUInt32LE(0x3c) + 8), 0, `${name}.exe: compile timestamp must stay pinned`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
