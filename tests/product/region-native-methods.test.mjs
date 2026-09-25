import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CASE_ENGINE_METHODS } from '../../desktop/electron/case/engine-session.ts';

test('native SidecarHost admits every Main WB-03 region engine method', async () => {
  const source = await readFile('desktop/native/SidecarHost.cs', 'utf8');
  const allowed = source.match(/static bool IsCaseMethod\(string method\)\{return ([^}]+)\}/)?.[1] ?? '';
  for (const action of ['region.plan', 'region.final-plan', 'region.render'])
    assert.ok(allowed.includes(`method=="${CASE_ENGINE_METHODS[action]}"`), action);
});
