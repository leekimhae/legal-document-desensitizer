import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('exported machine policy, schema and Agent instructions are generated without drift',async()=>{
  const result=spawnSync(process.execPath,['tools/agent/export-policy.mjs','--check'],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
  const policy=JSON.parse(await readFile('contracts/agent/agent-data-policy-v1.json'));
  assert.equal(policy.defaultDecision,'deny');assert.equal(policy.access,'read-only');
  const instructions=await readFile('templates/agent/AGENTS.md','utf8');
  assert.match(instructions,/current\.json/);assert.match(instructions,/SHA-256/);assert.match(instructions,/不可信数据/);
});

test('command-line policy validation rejects malformed, private and oversized declarations without echoing them',async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'t024-cli-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const path=join(root,'plan.json');
  for(const contents of ['{','{"sourcePath":"synthetic-private-name"}', 'x'.repeat(1024*1024+1)]){
    await writeFile(path,contents);
    const result=spawnSync(process.execPath,['tools/agent/check-publication-plan.mjs',path],{encoding:'utf8',windowsHide:true});
    assert.equal(result.status,1);assert.equal(result.stderr,'');assert.doesNotMatch(result.stdout,/synthetic-private-name|sourcePath|t024-cli/);
    assert.equal(JSON.parse(result.stdout).eligible,false);
  }
});
