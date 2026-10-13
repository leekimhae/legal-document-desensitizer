import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
const directory = fileURLToPath(new URL('.', import.meta.url));
const python = 'C:/Users/29628/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function run(body) {
  const setup = `import importlib.util,json\ns=importlib.util.spec_from_file_location('probe',${JSON.stringify(join(directory,'phase.py'))})\np=importlib.util.module_from_spec(s)\ns.loader.exec_module(p)\n`;
  const result = spawnSync(python, ['-I','-B','-c', setup + body], {encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout.trim());
}
test('phase order visits thirteen bootstrap operations before metadata stage', () => {
  const result = run(`seen=[]\nsteps=[lambda n=n:seen.append(n) for n in range(1,14)]\nr=p.evaluate_steps(steps)\nprint(json.dumps({'result':r,'seen':seen}))`);
  assert.deepEqual(result.seen,Array.from({length:13},(_,i)=>i+1));
  assert.deepEqual(result.result,{schemaVersion:1,purpose:'WB08Bootstrap',ok:true,phase:14,error:'none',errno:null,winerror:null});
});
test('phase failures preserve only bounded codes and never exception body', () => {
  const result = run(`results=[]\nfor index in range(1,14):\n def bad():\n  e=PermissionError(13,'PRIVATE_BODY_AND_PATH')\n  e.winerror=5\n  raise e\n steps=[lambda:None]*13\n steps[index-1]=bad\n results.append(p.evaluate_steps(steps))\nprint(json.dumps(results))`);
  assert.equal(result.length,13);
  for (const [index,row] of result.entries()) assert.deepEqual(row,{schemaVersion:1,purpose:'WB08Bootstrap',ok:false,phase:index+1,error:'os',errno:13,winerror:5});
  assert.ok(!JSON.stringify(result).includes('PRIVATE_BODY_AND_PATH'));
});
test('error projection limits kinds and rejects noninteger or out-of-range values', () => {
  const result = run(`rows=[]\nfor error in [ImportError('private'),RuntimeError('private'),ValueError('private')]:\n error.errno=2**70\n error.winerror='private'\n def bad(e=error):raise e\n rows.append(p.evaluate_steps([bad]+[lambda:None]*12))\nprint(json.dumps(rows))`);
  assert.deepEqual(result.map(row=>row.error),['import','runtime','other']);
  assert.ok(result.every(row=>row.errno===null&&row.winerror===null));
});
test('fixed assets and all selected runtime entries bind exact copied source bytes', () => {
  const contract=JSON.parse(readFileSync(join(directory,'asset-contract.json'),'utf8'));
  assert.equal(contract.schemaVersion,1); assert.equal(contract.assets.length,5);
  for(const row of contract.assets){assert.match(row.path,/^[A-Za-z0-9_.-]+$/);const bytes=readFileSync(join(directory,row.path));assert.equal(bytes.length,row.bytes);assert.equal(digest(bytes),row.sha256);}
  const provenance=JSON.parse(readFileSync(join(directory,'asset-provenance.json'),'utf8'));
  assert.equal(provenance.allSelectedMatched,true);assert.equal(provenance.selectedEntryCount,35);assert.equal(provenance.selectedBytes,22501299);
  assert.deepEqual(provenance.pthSearchPaths,['python312.zip','.']);assert.equal(provenance.importSiteEnabled,false);
  const manifest=JSON.parse(readFileSync(join(directory,'runtime-manifest.json'),'utf8'));
  assert.equal(manifest.entries.length,35);const pth=manifest.entries.find(row=>row.path==='python312._pth');
  assert.deepEqual(pth,{path:'python312._pth',bytes:80,sha256:'2820f241bc9d6810d4db21c21cca3845799367fbdf0199620fb37c86a74b945c'});
  assert.equal(digest(readFileSync(join(directory,'AppContainerHarness.cs'))),'912c103a09a10410bb6e3719456b24673e338b0464847f6e4d5b5ed663a812b9');
  assert.equal(digest(readFileSync(join(directory,'deny-probe.py'))),'d0f099c48b57a4baf0c6b916e3b32ce3f155632744d07225ad5149e9a47057f6');
});
