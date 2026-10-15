import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from './asset-model.mjs';

/** Read-only preflight. A later tests/docs/evidence commit may be HEAD, while
 * the payload continues to bind its original product checkpoint and all pins. */
export function assertSourceBinding({ git, root, sourceCommit, head, finalize, sourceSnapshot }) {
  if (finalize) {
    assert.match(sourceCommit, /^[a-f0-9]{40}$/);
    assert.match(head, /^[a-f0-9]{40}$/);
    const committed = git('rev-parse', '--verify', `${sourceCommit}^{commit}`).toString().trim();
    assert.equal(committed, sourceCommit, 'productSourceCommit must resolve to a commit');
    git('merge-base', '--is-ancestor', sourceCommit, head);
  }
  for (const pin of sourceSnapshot) {
    const raw = readFileSync(resolve(root, pin.path));
    assert.equal(hash(raw), pin.sha256, `source changed after private build: ${pin.path}`);
    if (finalize) {
      const committed = git('show', `${sourceCommit}:${pin.path}`).toString('utf8').replaceAll('\r\n', '\n');
      assert.equal(hash(Buffer.from(committed)), pin.lfSha256, `source commit does not bind ${pin.path}`);
      git('diff', '--quiet', sourceCommit, '--', pin.path);
    }
  }
}
