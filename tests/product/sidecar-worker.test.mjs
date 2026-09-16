import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

test('real Python worker framing, identity, log isolation, cancellation and atomic output regressions', {timeout:120000},()=>{
  for(const name of ['test_sidecar_worker.py','test_self_check.py']) {
    const result=spawnSync(resolve('.runtime/python/python.exe'),['-I','-B',resolve('python-core/tests',name)],
      {windowsHide:true,encoding:'utf8',timeout:60000});
    assert.equal(result.status,0,`${name}\n${result.stdout??''}\n${result.stderr??''}`);
    assert.match(result.stderr,/\bOK\b/);
  }
});
